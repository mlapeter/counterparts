/**
 * One new person's store behind the hosted server's real /mcp socket, for the "Coming up" tests
 * (`coming-up-recall.test.ts`, `coming-up-ahead.test.ts`): a temp root per test, the real worker, the clock moved by hand.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { afterEach, beforeEach } from "node:test";

import { createHostedServer } from "../src/server.js";
import { Tenants, workerPool } from "../src/tenants.js";
import { listen, rpc, storeId, tempRoot } from "./helpers.js";

export const DAY = 86_400_000;
export const TODAY = "2026-03-02";
export let tmp: { root: string; remove: () => void };
const closers: (() => Promise<unknown>)[] = [];
/**
 * A temp root for each test. Every test file calls this itself: bun loads this module once for all files, so hooks set
 * while loading held only for the first, and the others shared one folder.
 */
export function eachTest(): void {
  beforeEach(() => {
    tmp = tempRoot("coming-up");
  });
  afterEach(async () => {
    for (const c of closers.splice(0).reverse()) await c().catch(() => undefined);
    tmp.remove();
  });
}

export type Answer = { text: string; out: Record<string, unknown> };
export interface Rig {
  tenants: Tenants;
  id: string;
  clock: { at: number };
  session: string;
  call: (name: string, args?: Record<string, unknown>) => Promise<Answer>;
  /** No worker running or owed. */
  idle: () => Promise<void>;
  /** The first chat saves; returns the id. */
  save: (text: string, more?: Record<string, unknown>) => Promise<string>;
}

/** One new person's store behind the hosted door, its first chat open and its first briefing published by the real
 * worker. No refresh follows a save: what a later wake has beyond that, it read or rendered itself. */
export async function rig(timeZone = "UTC", at = Date.UTC(2026, 2, 2, 12)): Promise<Rig> {
  const clock = { at };
  const exits: Promise<unknown>[] = [];
  const pool = workerPool({
    max: 1,
    run: (plan, env) => {
      const child = spawn(plan.command, [...plan.args], { stdio: "ignore", env, timeout: plan.timeoutMs });
      exits.push(new Promise((done) => child.once("exit", done)));
      return child;
    },
  });
  const idle = async (): Promise<void> => {
    for (const end = Date.now() + 20_000; pool.running().length + pool.pending().length > 0; await new Promise((res) => setTimeout(res, 20))) assert.ok(Date.now() < end, "the worker, in time");
  };
  const id = storeId();
  const tenants = new Tenants({ root: join(tmp.root, "tenants"), embedder: null, spawner: pool, refresh: { quietMs: 3_600_000, maxMs: 3_600_000 }, storeClock: () => clock.at });
  const token = randomBytes(24).toString("base64url");
  const door = await listen(createHostedServer({ tenants, publicOrigin: "https://app.counterparts.ai", authenticate: async (t) => (t === token ? { personId: "person-a", storeId: id, timeZone } : null) }));
  closers.push(async () => {
    await idle();
    await door.close();
    await tenants.closeAll();
    await Promise.all(exits);
  });
  const call: Rig["call"] = async (name, args = {}) => {
    const a = await rpc(`${door.base}/mcp`, "tools/call", { name, arguments: args }, { authorization: `Bearer ${token}` });
    const result = a.body["result"] as { content: { text: string }[]; structuredContent: Record<string, unknown> };
    assert.ok(result !== undefined, JSON.stringify(a.body));
    return { text: result.content.map((c) => c.text).join("\n"), out: result.structuredContent };
  };
  const session = String((await call("wake")).out["session"]);
  await idle();
  const save: Rig["save"] = async (text, more = {}) => {
    const kept = await call("remember", { session, text, about: "owner", saidBy: "owner", ...more });
    assert.equal(kept.out["stored"], true, kept.text);
    return String(kept.out["id"]);
  };
  return { tenants, id, clock, session, call, idle, save };
}


/** What `recall "coming up"` lists after today, and what `still open` lists as coming up. */
export const later = async (r: Rig): Promise<{ title: string; due: string }[]> => (await r.call("recall", { handle: "coming up", session: r.session })).out["later"] as { title: string; due: string }[];
export const doorLists = async (r: Rig): Promise<{ title: string; due: string }[]> => ((await r.call("recall", { handle: "still open", session: r.session })).out["comingUp"] ?? []) as { title: string; due: string }[];
export const VISIT = "Their sister Odile visits.";
