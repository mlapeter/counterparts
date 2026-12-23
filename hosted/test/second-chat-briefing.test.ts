/**
 * A SECOND CHAT THE SAME DAY KNOWS WHAT THE FIRST ONE SAVED (2026-12-22). Through the hosted server's real /mcp socket,
 * a temp root per test, invented words:
 *   - a small store's wake renders a briefing a write put behind, so a chat opened seconds later has it;
 *   - a larger store's never does: the worker that follows a write (`src/refresh.ts`) has it ready;
 *   - an unchanged store does nothing more; what was deleted doesn't come back; a paused place starts nothing;
 *   - a refresh cut off by a restart is done after it;
 *   - a store with a wake budget, and a local host, do none of this.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { openServer } from "../../src/adapters/mcp/index.js";
import { DESKTOP_HOST } from "../../src/adapters/hosts.js";
import { WAKE_CATCH_UP_MAX_MEMORIES } from "../../src/core/counterpart.js";
import { wakeBehind } from "../../src/core/self/index.js";
import { RefreshQueue } from "../src/refresh.js";
import { createHostedServer } from "../src/server.js";
import type { Caller } from "../src/server.js";
import { REFRESH_MARKER, Tenants, tenantDir, workerPool } from "../src/tenants.js";
import type { TenantsOptions } from "../src/tenants.js";
import { listen, rpc, storeId, tempRoot } from "./helpers.js";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("second-chat");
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
  tenants: Tenants;
  id: string;
  /** Each worker child's exit code, in the order they started. */
  exits: Promise<number | null>[];
  call: (name: string, args?: Record<string, unknown>) => Promise<{ text: string; out: Record<string, unknown> }>;
  /** No worker running, none owed; every one so far ended well. */
  idle: () => Promise<void>;
  close: () => Promise<void>;
}

/** The hosted door over one person's store, with the REAL worker child behind the hosted pool. */
async function rig(opts: Partial<TenantsOptions> = {}, id = storeId()): Promise<Rig> {
  const exits: Promise<number | null>[] = [];
  const pool = workerPool({
    max: 2,
    run: (plan, env) => {
      const child = spawn(plan.command, [...plan.args], { stdio: "ignore", env, timeout: plan.timeoutMs });
      exits.push(new Promise((done) => child.once("exit", (code) => done(code))));
      return child;
    },
  });
  // The quiet is long unless a test shortens it: what a wake has then, it has from its own render.
  const tenants = new Tenants({ root: join(tmp.root, "tenants"), embedder: null, spawner: pool, refresh: { quietMs: 3_600_000, maxMs: 3_600_000 }, ...opts });
  const caller: Caller = { personId: "person-a", storeId: id, timeZone: "UTC" };
  const token = randomBytes(24).toString("base64url");
  const door = await listen(createHostedServer({ tenants, publicOrigin: "https://app.counterparts.ai", authenticate: async (t) => (t === token ? caller : null) }));
  const close = async (): Promise<void> => {
    await door.close();
    await tenants.closeAll();
    await Promise.all(exits);
  };
  closers.push(close);
  const call: Rig["call"] = async (name, args = {}) => {
    const a = await rpc(`${door.base}/mcp`, "tools/call", { name, arguments: args }, { authorization: `Bearer ${token}` });
    const result = a.body["result"] as { content: { text: string }[]; structuredContent: Record<string, unknown> };
    assert.ok(result !== undefined, JSON.stringify(a.body));
    return { text: result.content.map((c) => c.text).join("\n"), out: result.structuredContent };
  };
  const idle = async (): Promise<void> => {
    await until("the workers", () => pool.running().length === 0 && pool.pending().length === 0);
    assert.ok((await Promise.all(exits)).every((code) => code === 0));
  };
  return { tenants, id, exits, call, idle, close };
}

/** The first chat of a store: its wake, and the worker that wake starts, done. Returns its session. */
async function firstChat(r: Rig): Promise<string> {
  const woke = await r.call("wake");
  await r.idle();
  return String(woke.out["session"]);
}

async function save(r: Rig, session: string, text: string, more: Record<string, unknown> = {}): Promise<string> {
  const kept = await r.call("remember", { session, text, about: "owner", ...more });
  assert.equal(kept.out["stored"], true, kept.text);
  return String(kept.out["id"]);
}

const count = (r: Rig, event: string): Promise<number> => r.tenants.withTenant(r.id, {}, async (_t, s) => s.events(event).length);
const behind = (r: Rig): Promise<boolean> => r.tenants.withTenant(r.id, {}, async (_t, s) => wakeBehind(s.counterpart.store) !== null);
const marker = (id: string): string => join(tenantDir(join(tmp.root, "tenants"), id), REFRESH_MARKER);

async function until(what: string, ok: () => boolean | Promise<boolean>): Promise<void> {
  for (const end = Date.now() + 30_000; !(await ok()); await new Promise((res) => setTimeout(res, 25))) assert.ok(Date.now() < end, `not in time: ${what}`);
}

/** Enough other memories that no wake renders for a write. */
async function grow(r: Rig): Promise<void> {
  await r.tenants.withTenant(r.id, {}, async (_t, s) => {
    const store = s.counterpart.store;
    const day = store.livedDay();
    for (let i = 0; i <= WAKE_CATCH_UP_MAX_MEMORIES; i += 1) store.put({ type: "memory", kind: "fact", body: `Garden note ${String(i)}: the beans by fence post ${String(i)} need string.`, salience: { relevance: 0.1, emotional: 0, predictive: 0.1 }, physics: { birthDay: day, lastUsedDay: day } });
  });
}

describe("a small store: the wake sees to it", () => {
  test("a newcomer saves in chat one and opens chat two at once: the briefing has all of it; a third chat renders nothing", async () => {
    const r = await rig();
    const s = await firstChat(r);
    await save(r, s, "Their daughter Priya is learning the cello.");
    await save(r, s, "They run a small bakery with two ovens.");
    await save(r, s, "They wonder whether to hire a second baker before spring.", { unresolved: true });
    const two = await r.call("wake");
    for (const word of ["cello", "two ovens", "second baker"]) assert.ok(two.text.includes(word), `${word}\n${two.text}`);
    assert.equal(await count(r, "mcp.wake.caught-up"), 1);
    assert.equal(await behind(r), false);
    const three = await r.call("wake");
    assert.ok(three.text.includes("cello"));
    assert.equal(await count(r, "mcp.wake.caught-up"), 1, "nothing changed: nothing rendered");
  });

  test("two chats opened at once: both have it, one renders; a save in one leaves the other's session as it was", async () => {
    const r = await rig();
    const s = await firstChat(r);
    await save(r, s, "Their daughter Priya is learning the cello.");
    const [a, b] = await Promise.all([r.call("wake"), r.call("wake")]);
    assert.ok(a.text.includes("cello") && b.text.includes("cello"));
    assert.notEqual(a.out["session"], b.out["session"]);
    assert.equal(await count(r, "mcp.wake.caught-up"), 1);
    // Both save at once; both sessions go on, and nothing is lost.
    await Promise.all([save(r, String(a.out["session"]), "They keep bees behind the shed."), save(r, String(b.out["session"]), "They play chess on Thursdays with Omar.")]);
    await r.idle();
    const c = await r.call("wake");
    for (const word of ["cello", "bees", "chess"]) assert.ok(c.text.includes(word), `${word}\n${c.text}`);
    await save(r, String(a.out["session"]), "Their kettle is older than the house.");
  });

  test("deleted: gone from the next briefing, with a save beside it; brought back by undo", async () => {
    const r = await rig();
    const s = await firstChat(r);
    const id = await save(r, s, "They keep a spare key under the blue pot.");
    assert.ok((await r.call("wake")).text.includes("blue pot"));
    await r.call("recall", { ids: [id], session: s });
    const gone = await r.call("delete_memory", { id, session: s });
    assert.equal(gone.out["ok"], true, gone.text);
    await save(r, s, "They run a small bakery with two ovens.");
    const next = await r.call("wake");
    assert.ok(next.text.includes("two ovens") && !next.text.includes("blue pot"), next.text);
    const undone = await r.call("delete_memory", { id, undo: true, session: s });
    assert.equal(undone.out["ok"], true, undone.text);
    assert.ok((await r.call("wake")).text.includes("blue pot"));
  });

  test("corrected without a new memory: the settled one leaves the next briefing", async () => {
    const r = await rig();
    const s = await firstChat(r);
    const over = await save(r, s, "Their dog is called Biscuit and sleeps in the hall.");
    const holds = await save(r, s, "Brisket is what they call the dog, asleep by the door.");
    assert.ok((await r.call("wake")).text.includes("Biscuit"));
    const settled = await r.call("remember", { session: s, settle: { holds, over, how: "corrected", why: "they said the name again" } });
    assert.equal((settled.out["settle"] as { ok?: boolean } | undefined)?.ok ?? settled.out["ok"], true, settled.text);
    const next = await r.call("wake");
    assert.ok(next.text.includes("Brisket") && !next.text.includes("Biscuit"), next.text);
  });
});

describe("a larger store: the worker after a write", () => {
  test("a wake right after a save takes the stored briefing; once the store is quiet, one worker, and the next chat has it", async () => {
    const r = await rig({ refresh: { quietMs: 1_500 } });
    await r.call("wake");
    await grow(r);
    const s = await firstChat(r);
    const runs = r.exits.length;
    await save(r, s, "They wonder whether to hire a second baker before spring.", { unresolved: true });
    await save(r, s, "They plan to paint the bakery door green.", { unresolved: true });
    assert.ok(existsSync(marker(r.id)));
    await until("the refresh", async () => !existsSync(marker(r.id)));
    assert.equal(r.exits.length, runs + 1, "one worker for the burst");
    assert.equal(await behind(r), false);
    const next = await r.call("wake");
    for (const word of ["second baker", "door green"]) assert.ok(next.text.includes(word), `${word}\n${next.text}`);
    assert.equal(await count(r, "mcp.wake.caught-up"), 0, "no wake rendered");
  });

  test("a stop between the save and the refresh: the next start does it, in the person's zone", async () => {
    const r = await rig();
    await r.call("wake");
    await grow(r);
    const s = await firstChat(r);
    await save(r, s, "They wonder whether to hire a second baker before spring.", { unresolved: true });
    await r.close();
    assert.ok(existsSync(marker(r.id)), "left for the next start");
    const again = await rig({ refresh: { quietMs: 20 } }, r.id);
    const zones: string[] = [];
    assert.equal(
      again.tenants.resumeRefreshes([storeId(), r.id], (id) => {
        zones.push(id);
        return { timeZone: "UTC" };
      }),
      1,
    );
    assert.deepEqual(zones, [r.id]);
    await until("the refresh", () => !existsSync(marker(r.id)));
    assert.deepEqual(await Promise.all(again.exits), [0]);
    assert.ok((await again.call("wake")).text.includes("second baker"));
    assert.equal(await count(again, "mcp.wake.caught-up"), 0);
  });

  test("a worker that fails: the mark and the marker stay, and it isn't started over and over", async () => {
    let starts = 0;
    const failing = workerPool({ max: 2, run: () => spawn(process.execPath, ["-e", `process.exit(${String((starts += 1))})`], { stdio: "ignore" }) });
    const r = await rig({ spawner: failing, refresh: { quietMs: 20 } });
    const woke = await r.call("wake");
    await until("the wake's worker", () => failing.running().length === 0);
    await save(r, String(woke.out["session"]), "They keep bees behind the shed.");
    await until("the refresh", () => starts === 2 && failing.running().length === 0);
    await r.call("recall", { question: "what is behind the shed", mode: "facts" });
    await new Promise((res) => setTimeout(res, 300));
    assert.equal(starts, 2);
    assert.equal(await behind(r), true);
    assert.ok(existsSync(marker(r.id)));
  });

  test("the day turned over first: no worker, so no day is opened that the person wasn't here for", async () => {
    const clock = { at: Date.parse("2026-12-18T23:59:50Z") };
    let starts = 0;
    const r = await rig({ refresh: { quietMs: 200 }, storeClock: () => clock.at, spawner: () => ({ pid: (starts += 1) }) });
    const woke = await r.call("wake");
    await save(r, String(woke.out["session"]), "They keep bees behind the shed.");
    clock.at += 60_000;
    await new Promise((res) => setTimeout(res, 600));
    assert.equal(starts, 1, "the wake's own");
  });

  test("a place that was paused starts no worker", async () => {
    let starts = 0;
    const r = await rig({ refresh: { quietMs: 200 }, spawner: () => ({ pid: (starts += 1) }) });
    const woke = await r.call("wake");
    await save(r, String(woke.out["session"]), "They keep bees behind the shed.");
    await r.tenants.withTenant(r.id, {}, async (_t, s) => {
      (s as unknown as { scopeVerdict: () => unknown }).scopeVerdict = () => ({ mode: "paused", matched: null, entry: null });
    });
    await new Promise((res) => setTimeout(res, 600));
    assert.equal(starts, 1);
  });

  test("a store whose account goes: its refresh is forgotten", async () => {
    let starts = 0;
    const r = await rig({ refresh: { quietMs: 200 }, spawner: () => ({ pid: (starts += 1) }) });
    const woke = await r.call("wake");
    await save(r, String(woke.out["session"]), "They keep bees behind the shed.");
    r.tenants.retire(r.id);
    await r.tenants.close(r.id);
    assert.equal(existsSync(marker(r.id)), false);
    await new Promise((res) => setTimeout(res, 500));
    assert.equal(starts, 1);
  });
});

describe("RefreshQueue", () => {
  test("a burst is one run after its last write; a store that never goes quiet waits no longer than the most", async () => {
    const runs: { id: string; at: number }[] = [];
    const q = new RefreshQueue({ quietMs: 150, maxMs: 400, run: async (id) => void runs.push({ id, at: performance.now() }) });
    closers.push(() => q.stop());
    const t0 = performance.now();
    for (let i = 0; i < 3; i += 1) {
      q.note("burst");
      await new Promise((res) => setTimeout(res, 50));
    }
    await until("the burst's run", () => runs.length === 1);
    assert.ok(runs[0]!.at - t0 >= 240, String(runs[0]!.at - t0));
    const t1 = performance.now();
    while (runs.length === 1 && performance.now() - t1 < 5_000) {
      q.note("busy");
      await new Promise((res) => setTimeout(res, 40));
    }
    assert.equal(runs[1]!.id, "busy");
    assert.ok(runs[1]!.at - t1 >= 390, String(runs[1]!.at - t1));
  });

  test("one at a time over all stores, each once; a run that throws stops nobody; nothing starts after stop", async () => {
    let now = 0;
    let most = 0;
    const done: string[] = [];
    const q = new RefreshQueue({
      quietMs: 5,
      run: async (id) => {
        most = Math.max(most, (now += 1));
        await new Promise((res) => setTimeout(res, 15));
        now -= 1;
        done.push(id);
        if (id === "b") throw new Error("invented");
      },
    });
    for (const id of ["a", "b", "c", "d"]) q.note(id);
    await until("all four", () => done.length === 4);
    assert.equal(most, 1);
    assert.deepEqual(done, ["a", "b", "c", "d"]);
    q.stop();
    q.note("e");
    await new Promise((res) => setTimeout(res, 50));
    assert.equal(done.length, 4);
  });
});

describe("everyone else is left as they were", () => {
  test("a store with a wake budget: no catch-up, no refresh", async () => {
    const r = await rig({ wakeBudgetBytes: 9_000, refresh: { quietMs: 20 } });
    const s = await firstChat(r);
    const runs = r.exits.length;
    await save(r, s, "They keep bees behind the shed.");
    await new Promise((res) => setTimeout(res, 300));
    assert.equal(r.exits.length, runs);
    assert.equal(existsSync(marker(r.id)), false);
    await r.call("wake");
    assert.equal(await count(r, "mcp.wake.caught-up"), 0);
  });

  test("a local chat host with no budget: a wake after a save renders nothing, and a settle leaves no mark", async () => {
    const server = openServer({ dir: join(tmp.root, "local", "store"), host: DESKTOP_HOST, env: {}, embedder: null, lifecycle: { config: { dataDir: join(tmp.root, "local", "store") }, spawner: () => ({ pid: 1 }) } });
    closers.push(() => server.counterpart.close());
    const store = server.counterpart.store;
    const call = async (name: string, args: Record<string, unknown> = {}): Promise<Record<string, unknown>> => ((await server.call(name, args)) as { structuredContent: Record<string, unknown> }).structuredContent;
    const session = (await call("wake"))["session"];
    // Published as its worker publishes it: the budget is that process's, not this one's.
    const publish = (): void => {
      server.counterpart.rebrief({ budgetBytes: 9_000, at: store.today() });
      (server.counterpart as unknown as { reportedBudget: number | null }).reportedBudget = null;
    };
    const ids: unknown[] = [];
    for (const text of ["Their dog is called Biscuit and sleeps in the hall.", "Brisket is what they call the dog, asleep by the door."]) ids.push((await call("remember", { session, text }))["id"]);
    publish();
    const before = store.getMeta("self.briefing");
    await call("remember", { session, settle: { holds: ids[1], over: ids[0], how: "corrected", why: "they said the name again" } });
    assert.equal(store.contradictionBetween(String(ids[1]), String(ids[0]))?.state, "settled");
    assert.equal(wakeBehind(store), null);
    await call("remember", { session, text: "They keep bees behind the shed." });
    await call("wake");
    assert.equal(store.getMeta("self.briefing"), before);
    assert.equal(server.events("mcp.wake.caught-up").length, 0);
  });
});
