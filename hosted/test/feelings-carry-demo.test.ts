/**
 * FEELINGS ACROSS A REVISION, AS THE /try/ PANEL SHOWS THEM (2026-12-21, core `server.ts#carryFeelings`): the demo
 * frame's own update shape (`updates`, the whole new text, no `feelings`) keeps the feeling on the newest kept item.
 * Through the real doors (`/demo/turn`) with a scripted model and the real engine.
 *
 * Hermetic: a temp root per test, removed after; a stub spawner; every word is invented.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { createApp } from "../src/app.js";
import type { App } from "../src/app.js";
import { solveProof } from "../src/demo.js";
import { memoryMailer } from "../src/egress.js";
import { ScriptedModel } from "../src/model.js";
import type { ModelRequest } from "../src/model.js";
import { listen, tempRoot } from "./helpers.js";

const SITE = "https://counterparts.ai";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("feelcarry");
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) {
    try {
      await c();
    } catch {
      /* closed */
    }
  }
  tmp.remove();
});

interface Rig {
  app: App;
  base: string;
  model: ScriptedModel;
  clock: { at: number };
  root: string;
}

async function rig(): Promise<Rig> {
  const clock = { at: Date.UTC(2026, 11, 21, 18) };
  const model = new ScriptedModel();
  const dataRoot = join(tmp.root, "data");
  const app = createApp({
    dataRoot,
    publicOrigin: "http://127.0.0.1:1",
    mailer: memoryMailer(),
    embedder: null,
    spawner: () => ({ pid: 4242 }),
    now: () => clock.at,
    storeClock: () => clock.at,
    alerts: { to: "ops@example.test", volume: () => ({ total: 1e12, used: 1 }) },
    demo: { model, minSolveMs: 0, safetyModel: null },
  });
  closers.push(() => app.close());
  await app.start();
  const { base, close } = await listen(app.server);
  closers.push(close);
  return { app, base, model, clock, root: dataRoot };
}

class Visitor {
  cookie: string | null = null;
  private readonly r: Rig;
  constructor(r: Rig) {
    this.r = r;
  }

  async go(path: string, body?: Record<string, unknown>): Promise<{ status: number; body: Record<string, unknown> }> {
    const headers: Record<string, string> = { origin: SITE };
    if (this.cookie !== null) headers["cookie"] = this.cookie;
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(`${this.r.base}${path}`, { method: body === undefined ? "GET" : "POST", headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(20_000) });
    const set = res.headers.get("set-cookie");
    if (set !== null) {
      const m = /^(cp_demo)=([^;]*)/.exec(set);
      if (m !== null) this.cookie = m[2] === "" ? null : `${m[1]!}=${m[2]!}`;
    }
    const text = await res.text();
    return { status: res.status, body: text.length === 0 ? {} : (JSON.parse(text) as Record<string, unknown>) };
  }

  async say(text: string): Promise<{ status: number; body: Record<string, unknown> }> {
    if (this.cookie !== null) return this.go("/demo/turn", { text });
    const c = await this.go("/demo/challenge");
    const token = c.body["token"] as string;
    return this.go("/demo/turn", { text, proof: { token, nonce: solveProof(token, c.body["bits"] as number) } });
  }
}

type Kept = { id: string; text: string; state?: string };
type Script = (req: ModelRequest) => { text?: string; tool?: { name: string; input: Record<string, unknown> } };
const remember = (input: Record<string, unknown> | (() => Record<string, unknown>)): Script => () => ({ tool: { name: "remember", input: { about: "owner", ...(typeof input === "function" ? input() : input) } } });
const reply = (text: string): Script => () => ({ text });
const kept = (b: Record<string, unknown>): Kept[] => b["kept"] as Kept[];

describe("the /try/ panel: an update with no feelings keeps the feeling", () => {
  test("remember with a feeling, then the frame's own update shape (updates, whole new text, no feelings)", async () => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(remember({ text: "Their choir concert is on Saturday at the town hall.", feelings: ["owner: hopeful (mild)"] }), reply("Good luck."));
    const one = await v.say("Choir concert Saturday, town hall.");
    const first = kept(one.body)[0]! as Kept & { feelings?: string[] };
    assert.ok((first.feelings ?? []).some((f) => f.includes("hopeful")), JSON.stringify(first));
    r.model.push(remember(() => ({ text: "Their choir concert is on Sunday at the town hall, not Saturday.", updates: first.id })), reply("Sunday, then."));
    const two = await v.say("Sorry, Sunday.");
    const newest = kept(two.body).find((k) => k.text.includes("Sunday"))! as Kept & { feelings?: string[] };
    assert.ok((newest.feelings ?? []).some((f) => f.includes("hopeful")), JSON.stringify(newest));
  });
});

