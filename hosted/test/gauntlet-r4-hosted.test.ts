/**
 * GAUNTLET-R4 hosted (2026-12-20). Through the hosted server's real /mcp socket, a temp root per test, invented words:
 *   - item D: the first wake of a day on a store with no wake budget (every claude.ai and ChatGPT store) served the
 *     bundle the last boundary published, yesterday's, so "Coming up" said "none due today" with a plan due today.
 *     That wake now renders the bundle again for today first, under the published room; a second wake that day does
 *     not. The wake budget stays opt-in.
 *   - item E: the door's 401s are logged with this process's count, why, and the client's name, never the token.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { addDays } from "../../src/core/time.js";
import { eventLine } from "../src/main.js";
import { clientWord, createHostedServer } from "../src/server.js";
import type { Caller } from "../src/server.js";
import { Tenants } from "../src/tenants.js";
import { listen, rpc, storeId, tempRoot } from "./helpers.js";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("gauntlet-r4-hosted");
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
  url: string;
  tenants: Tenants;
  caller: Caller;
  headers: Record<string, string>;
  clock: { at: number };
}

async function rig(opts: { wakeBudgetBytes?: number } = {}): Promise<Rig> {
  const clock = { at: Date.parse("2026-12-18T15:00:00Z") };
  const tenants = new Tenants({ root: join(tmp.root, "tenants"), embedder: null, spawner: () => ({ pid: 4242 }), storeClock: () => clock.at, ...opts });
  closers.push(() => tenants.closeAll());
  const caller: Caller = { personId: "person-a", storeId: storeId(), timeZone: "UTC" };
  const token = randomBytes(24).toString("base64url");
  const server = createHostedServer({ tenants, publicOrigin: "https://app.counterparts.ai", authenticate: async (t) => (t === token ? caller : null) });
  const { base, close } = await listen(server);
  closers.push(close);
  return { url: `${base}/mcp`, tenants, caller, headers: { authorization: `Bearer ${token}` }, clock };
}

async function call(r: Rig, name: string, args: Record<string, unknown>): Promise<{ isError: boolean; text: string; out: Record<string, unknown> }> {
  const a = await rpc(r.url, "tools/call", { name, arguments: args }, r.headers);
  assert.equal(a.status, 200);
  const result = a.body["result"] as { isError?: boolean; content: { text: string }[]; structuredContent: Record<string, unknown> };
  assert.ok(result !== undefined, JSON.stringify(a.body));
  return { isError: result.isError === true, text: result.content.map((c) => c.text).join("\n"), out: result.structuredContent };
}

/**
 * The bundle as the turn-end worker publishes it, at its default 9,000 bytes, for the store's date then: a separate
 * process in production, so the server's own reported budget is left as it was (none).
 */
async function publish(r: Rig): Promise<void> {
  await r.tenants.withTenant(r.caller.storeId, {}, async (_t, server) => {
    const c = server.counterpart;
    const before = (c as unknown as { reportedBudget: number | null }).reportedBudget;
    const out = c.rebrief({ budgetBytes: 9_000, at: c.store.today() });
    assert.equal(out.published, true, JSON.stringify(out));
    (c as unknown as { reportedBudget: number | null }).reportedBudget = before;
  });
}

const comingUp = (text: string): string => text.split("\n").find((l) => l.startsWith("Coming up:")) ?? "";

/** How many times this store's server caught its wake up to the day. */
async function caughtUp(r: Rig): Promise<number> {
  return r.tenants.withTenant(r.caller.storeId, {}, async (_t, server) => server.events("mcp.wake.day-caught-up").length);
}

/** Yesterday: a chat keeps a plan for today (and, when asked, `filler` other memories); the worker publishes. */
async function yesterdayWithPlan(r: Rig, filler = 0): Promise<void> {
  const first = await call(r, "wake", {});
  const s1 = String(first.out["session"]);
  const saved = await call(r, "remember", { session: s1, text: "Robin plans to collect the bee suit from the post office.", eventDate: "2026-12-19", status: "planned" });
  assert.equal(saved.isError, false, saved.text);
  if (filler > 0) {
    await r.tenants.withTenant(r.caller.storeId, {}, async (_t, server) => {
      const c = server.counterpart;
      for (let i = 0; i < filler; i += 1) {
        const day = c.store.livedDay();
        c.store.put({ type: "memory", kind: "fact", body: `Garden note ${String(i)}: the row of beans by the fence number ${String(i)} needs string.`, salience: { relevance: 0.5, emotional: 0, predictive: 0.5 }, physics: { birthDay: day, lastUsedDay: day } });
      }
    });
  }
  await publish(r);
  await r.tenants.withTenant(r.caller.storeId, {}, async (_t, server) => assert.equal(server.counterpart.store.today(), "2026-12-18"));
}

describe("GAUNTLET-R4 item D: the first wake of a day reads today", () => {
  test("a bundle published yesterday, a plan due today: the first wake today lists it as due today; the next wake renders nothing", async () => {
    const r = await rig();
    await yesterdayWithPlan(r);
    // Yesterday's bundle, read yesterday: the plan is tomorrow's, so not listed as due.
    const before = await call(r, "wake", {});
    assert.match(comingUp(before.text), /none due today/, "the bug's shape: yesterday's bundle");
    assert.equal(await caughtUp(r), 0, "the bundle is today's (yesterday's) already: nothing to catch up");
    // Today, the first wake.
    r.clock.at = Date.parse("2026-12-19T09:00:00Z");
    const woke = await call(r, "wake", {});
    const line = comingUp(woke.text);
    const after = woke.text.slice(woke.text.indexOf(line));
    assert.doesNotMatch(line, /none due today/, line);
    assert.ok(after.split("\n").slice(0, 4).some((l) => l.includes("bee suit")), after.slice(0, 400));
    assert.equal(await caughtUp(r), 1);
    // The second wake today: the bundle is today's now; nothing is rendered again.
    const again = await call(r, "wake", {});
    assert.doesNotMatch(comingUp(again.text), /none due today/);
    assert.equal(await caughtUp(r), 1);
  });

  test("the wake budget stays opt-in: a store with one assembles as before and is not caught up; a store with no bundle neither", async () => {
    const r = await rig({ wakeBudgetBytes: 9_000 });
    await yesterdayWithPlan(r);
    r.clock.at = Date.parse("2026-12-19T09:00:00Z");
    const woke = await call(r, "wake", {});
    assert.ok(woke.text.includes("bee suit"));
    assert.equal(await caughtUp(r), 0);
    const fresh = await rig();
    await call(fresh, "wake", {});
    assert.equal(await caughtUp(fresh), 0, "nothing published yet: nothing to catch up");
  });

  test("first-wake latency, a store of 400 memories (printed for the PR)", async () => {
    const r = await rig();
    await yesterdayWithPlan(r, 400);
    r.clock.at = Date.parse("2026-12-19T09:00:00Z");
    const t0 = performance.now();
    const woke = await call(r, "wake", {});
    const firstMs = performance.now() - t0;
    const t1 = performance.now();
    await call(r, "wake", {});
    const secondMs = performance.now() - t1;
    console.log(`GAUNTLET-R4 D latency (400 memories): first wake ${firstMs.toFixed(1)} ms, second ${secondMs.toFixed(1)} ms; ${comingUp(woke.text)}`);
  });
});

describe("GAUNTLET-R4 item E: the door's 401s, counted, with the client's name and never the token", () => {
  test("no token, a bad token (a User-Agent, then a known connection): one line each, counted; no token in any of it", async () => {
    const tenants = new Tenants({ root: join(tmp.root, "tenants"), embedder: null, spawner: () => ({ pid: 4242 }) });
    closers.push(() => tenants.closeAll());
    const caller: Caller = { personId: "person-a", storeId: storeId(), timeZone: "UTC" };
    const token = randomBytes(24).toString("base64url");
    const events: { name: string; store: string; detail?: string }[] = [];
    const server = createHostedServer({
      tenants,
      publicOrigin: "https://app.counterparts.ai",
      authenticate: async (t) => (t === token ? caller : null),
      onEvent: (name, store, detail) => events.push({ name, store, ...(detail === undefined ? {} : { detail }) }),
    });
    const { base, close } = await listen(server);
    closers.push(close);
    const url = `${base}/mcp`;
    const bad = `${randomBytes(24).toString("base64url")}-expired`;
    assert.equal((await rpc(url, "tools/list", {}, {})).status, 401);
    assert.equal((await rpc(url, "tools/list", {}, { authorization: `Bearer ${bad}`, "user-agent": "openai-mcp/1.0 (linux; x64)" })).status, 401);
    // A connection the door met with a good token: its 401 later names the client its initialize gave.
    const init = await rpc(url, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude-ai", version: "0.1.0" } }, { authorization: `Bearer ${token}` });
    assert.equal(init.status, 200);
    const conn = String(init.headers.get("mcp-session-id"));
    assert.equal((await rpc(url, "tools/list", {}, { authorization: `Bearer ${bad}`, "mcp-session-id": conn, "user-agent": "something-else" })).status, 401);
    const door = events.filter((e) => e.name === "door.unauthorized");
    // The first sent fetch's own User-Agent (bun's or node's): its product word.
    assert.match(String(door[0]?.detail), /^n=1 why=no-token client=[\w.-]{1,40}$/);
    assert.deepEqual(door.slice(1).map((e) => e.detail), ["n=2 why=bad-token client=openai-mcp", "n=3 why=bad-token client=claude-ai"]);
    for (const e of door) assert.equal(e.store, "none");
    const lines = door.map((e) => eventLine(e.name, e.store, e.detail)).join("");
    assert.match(lines, /\[hosted\] door\.unauthorized n=2 why=bad-token client=openai-mcp: a \/mcp call was answered 401/);
    // Never the token, nor any piece of it.
    for (const t of [bad, token]) {
      assert.ok(!JSON.stringify(events).includes(t.slice(0, 12)));
      assert.ok(!lines.includes(t.slice(0, 12)));
    }
  });

  test("clientWord: the product word only, plain, short", () => {
    assert.equal(clientWord("openai-mcp/1.0 (linux)"), "openai-mcp");
    assert.equal(clientWord("Claude-User"), "Claude-User");
    assert.equal(clientWord("evil\nline token=abc"), "evil");
    assert.equal(clientWord("a=b;c"), "abc");
    assert.equal(clientWord("x".repeat(90)).length, 40);
    assert.equal(clientWord(""), "unknown");
    assert.equal(clientWord(undefined), "unknown");
    assert.equal(clientWord(null), "unknown");
  });
});
