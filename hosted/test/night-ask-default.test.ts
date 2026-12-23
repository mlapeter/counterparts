/**
 * DIR2 (2026-12-01, the directory policy pass's O7; Mike's yes 19:37): a NEW
 * hosted account starts with dreaming on `ask`, so the night runs only after
 * the person says yes. Day two for a new person, through the hosted server's
 * real /mcp socket, with nothing written behind the door:
 *
 *   - a fresh account, woken on a later day, is ASKED (one plain question; since
 *     2026-12-23 the one that settles it, `night-settle.test.ts`), never told to run the night; the day is offered,
 *     not launched; a wake past the quiet window that relaunches an unrun
 *     `auto` claim asks nothing again that day;
 *   - after a yes, the night runs as it does today: launch, writer, begin,
 *     journal, the day's row launched under this chat;
 *   - "just do it each day" (setting `auto`) makes the next day's first chat
 *     run it, with the `auto` line;
 *   - the person's routine runs on `ask` without a yes;
 *   - an EXISTING account on `auto` (the meta every account got before DIR2)
 *     is untouched by reopening and still runs the night first, as before.
 *
 * Hermetic: a temp root per test, removed after; a stub spawner (no worker
 * runs); the store's clock moved, never waited on; every word is invented.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { CLAUDE_AI_NIGHT_SAID, claudeAiKeepLine, claudeAiNightLine, claudeAiSettleLine } from "../../src/adapters/mcp/server-words.js";
import { DREAM_TUNABLES } from "../../src/core/dream/tunables.js";
import { createHostedServer } from "../src/server.js";
import type { Caller } from "../src/server.js";
import { Tenants } from "../src/tenants.js";
import { listen, rpc, storeId, tempRoot } from "./helpers.js";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];

beforeEach(() => {
  tmp = tempRoot("night-ask-default");
});

afterEach(async () => {
  for (const c of closers.splice(0).reverse()) {
    try {
      await c();
    } catch {
      /* already closed */
    }
  }
  tmp.remove();
});

const DAY = 86_400_000;

interface Rig {
  url: string;
  tenants: Tenants;
  caller: Caller;
  headers: Record<string, string>;
  /** Moves the store's clock forward (ms). */
  later: (ms: number) => void;
}

/**
 * THE WORKER'S PART, done here: the sleep cycle a wake's worker runs moves the
 * store's lived day to the calendar's (`sleep/cycle.ts`). The stub spawner runs
 * no worker, so this is the one write made behind the door, and it is the
 * worker's own.
 */
async function workerRuns(r: Rig): Promise<void> {
  await r.tenants.withTenant(r.caller.storeId, {}, async (_t, server) => {
    server.counterpart.store.advanceClock(server.counterpart.store.today());
  });
}

/** The next day: the store's clock moved a day, and the worker's boundary run. */
async function nextDay(r: Rig): Promise<void> {
  r.later(DAY);
  await workerRuns(r);
}

async function rig(): Promise<Rig> {
  // Well away from midnight UTC, so an hour's hops stay on one day.
  const sinceMidnight = Date.now() % DAY;
  let offset = sinceMidnight > 18 * 3_600_000 ? -8 * 3_600_000 : sinceMidnight < 2 * 3_600_000 ? 4 * 3_600_000 : 0;
  const tenants = new Tenants({ root: join(tmp.root, "tenants"), embedder: null, spawner: () => ({ pid: 4242 }), storeClock: () => Date.now() + offset });
  closers.push(() => tenants.closeAll());
  const caller: Caller = { personId: "person-a", storeId: storeId(), timeZone: "UTC" };
  const token = randomBytes(24).toString("base64url");
  const server = createHostedServer({ tenants, publicOrigin: "https://app.counterparts.ai", authenticate: async (t) => (t === token ? caller : null) });
  const { base, close } = await listen(server);
  closers.push(close);
  return { url: `${base}/mcp`, tenants, caller, headers: { authorization: `Bearer ${token}` }, later: (ms) => void (offset += ms) };
}

interface Answer {
  isError: boolean;
  text: string;
  out: Record<string, unknown>;
}

async function call(r: Rig, name: string, args: Record<string, unknown>): Promise<Answer> {
  const a = await rpc(r.url, "tools/call", { name, arguments: args }, r.headers);
  assert.equal(a.status, 200);
  const result = a.body["result"] as { isError?: boolean; content: { text: string }[]; structuredContent: Record<string, unknown> };
  assert.ok(result !== undefined, JSON.stringify(a.body));
  return { isError: result.isError === true, text: result.content[0]?.text ?? "", out: result.structuredContent };
}

/**
 * A new person's first day, all through the door: the first wake makes the store (and its worker runs); with
 * `met`, the first meeting is held and finished; a few things are remembered. A later chat that day is told
 * nothing about a night: a first day owes none.
 */
async function firstDay(r: Rig, opts: { met?: boolean } = {}): Promise<void> {
  const session = String((await call(r, "wake", {})).out["session"]);
  await workerRuns(r);
  if (opts.met === true) {
    assert.equal((await call(r, "meet", { session })).isError, false);
    assert.equal((await call(r, "meet", { session, step: "name", answer: "Wren" })).isError, false);
    assert.equal((await call(r, "meet", { session, step: "work", answer: "Wren is building a cold frame for the seedlings." })).isError, false);
    assert.equal((await call(r, "meet", { session, step: "done" })).isError, false);
    assert.equal(await meta(r, "onboarding.meet"), "done");
  }
  for (const text of ["Wren keeps the seed trays on the porch until the frost is past.", "Wren wants the bean trellis taller this year.", "The rain barrel overflows toward the shed after a storm."]) {
    const saved = await call(r, "remember", { session, text });
    assert.equal(saved.isError, false, saved.text);
  }
  const again = await call(r, "wake", {});
  await workerRuns(r);
  assert.doesNotMatch(again.text, /haven't decided yet|dreaming asks first|Run it now, before you reply/);
}

async function meta(r: Rig, key: string): Promise<string | undefined> {
  return r.tenants.withTenant(r.caller.storeId, {}, async (_t, server) => server.counterpart.store.getMeta(key));
}

async function dayRow(r: Rig): Promise<{ state: string; session: string | null } | undefined> {
  return r.tenants.withTenant(r.caller.storeId, {}, async (_t, server) => server.counterpart.store.dreamAsk(server.counterpart.store.today()));
}

/** The run-the-night instruction (`auto`'s line) and the ask (`ask`'s), by words each alone carries. */
const RUNS = /Run it now, before you reply/;
const ASKS = /which they haven't decided yet: may you sort each day's memories by yourself from now on\?/;

describe("DIR2: a new hosted account starts on dreaming ask", () => {
  for (const met of [false, true]) {
  test(`day two (${met ? "met on day one" : "never met"}): the first wake asks one plain question, once, and never says to run the night; the day is offered, not launched`, async () => {
    const r = await rig();
    await firstDay(r, { met });
    assert.equal(await meta(r, "dream.setting"), undefined);
    await nextDay(r);
    const woke = await call(r, "wake", {});
    assert.ok(woke.text.includes(claudeAiSettleLine({ who: "the person" })), woke.text);
    assert.match(woke.text, ASKS);
    assert.doesNotMatch(woke.text, RUNS);
    assert.equal(woke.text.includes(CLAUDE_AI_NIGHT_SAID), false);
    // One question: the ask line is said once in the wake.
    assert.equal(woke.text.split("ask them once, in one plain sentence").length - 1, 1);
    assert.equal((await dayRow(r))?.state, "offered");
    // Once per night: a second chat that day is asked nothing, nor one after the quiet window that relaunches an
    // unrun `auto` claim (an ask nobody answered is not asked again).
    assert.doesNotMatch((await call(r, "wake", {})).text, ASKS);
    r.later(DREAM_TUNABLES.ABANDONED_AFTER_MS + 60_000);
    const quiet = await call(r, "wake", {});
    assert.doesNotMatch(quiet.text, ASKS);
    assert.doesNotMatch(quiet.text, RUNS);
    // Nothing rewrote the setting.
    assert.equal(await meta(r, "dream.setting"), undefined);
  });
  }

  test("after a yes, the night runs as it does today: launch, writer, begin, journal, under this chat", async () => {
    const r = await rig();
    await firstDay(r);
    await nextDay(r);
    const s = String((await call(r, "wake", {})).out["session"]);
    const launch = await call(r, "dream", { phase: "launch", session: s });
    assert.equal(launch.isError, false, launch.text);
    // The prompt rides in the text (DIR3b sends it there alone to a connection that names its client: `dir3b-hosted.test.ts`).
    assert.match(String((JSON.parse(launch.text) as Record<string, unknown>)["prompt"]), /^⟦counterparts:dream launch⟧ You are asleep/);
    assert.equal((await call(r, "dream", { phase: "writer", session: s })).isError, false);
    const begun = await call(r, "dream", { phase: "begin", session: s });
    assert.equal(begun.isError, false, begun.text);
    const journaled = await call(r, "dream", { phase: "journal", session: s, dream: String(begun.out["dream"]), title: "The seed trays", text: "I dreamed the porch was a greenhouse." });
    assert.equal(journaled.isError, false, journaled.text);
    assert.deepEqual(await dayRow(r).then((x) => ({ state: x?.state, session: x?.session })), { state: "launched", session: s });
    // A later chat that day is asked nothing.
    const after = await call(r, "wake", {});
    assert.doesNotMatch(after.text, ASKS);
    assert.doesNotMatch(after.text, RUNS);
  });

  test('"just do it each day": setting auto through the door; the next day\'s first chat runs the night, with the auto line', async () => {
    const r = await rig();
    await firstDay(r);
    await nextDay(r);
    const s = String((await call(r, "wake", {})).out["session"]);
    const set = await call(r, "dream", { phase: "setting", session: s, value: "auto" });
    assert.equal(set.isError, false, set.text);
    assert.equal(await meta(r, "dream.setting"), "auto");
    // "then run it the same way", as the ask line says: today's night, run here.
    assert.equal((await call(r, "dream", { phase: "launch", session: s })).isError, false);
    await call(r, "dream", { phase: "writer", session: s });
    const begun = await call(r, "dream", { phase: "begin", session: s });
    assert.equal(begun.isError, false, begun.text);
    await call(r, "dream", { phase: "journal", session: s, dream: String(begun.out["dream"]), title: "The porch", text: "I dreamed the trays grew legs." });
    // The rest of the day's memories, then the next day.
    for (const text of ["Wren moved the seed trays inside for the cold snap.", "The shed door swells shut when it rains.", "Wren is trying pole beans against the south fence."]) {
      assert.equal((await call(r, "remember", { session: s, text })).isError, false);
    }
    await nextDay(r);
    const next = await call(r, "wake", {});
    const session = String(next.out["session"]);
    assert.ok(next.text.includes(claudeAiNightLine({ session, setting: "auto", reflects: null, who: "the person" })), next.text);
    assert.equal(await meta(r, "dream.setting"), "auto");
  });

  test("the person's routine runs on ask without a yes", async () => {
    const r = await rig();
    await firstDay(r);
    await nextDay(r);
    const night = String((await call(r, "wake", { night: true })).out["session"]);
    const launch = await call(r, "dream", { phase: "launch", session: night });
    assert.equal(launch.isError, false, launch.text);
    assert.equal((await call(r, "dream", { phase: "writer", session: night })).isError, false);
    assert.equal((await call(r, "dream", { phase: "begin", session: night })).isError, false);
  });

  test("an existing account on auto (the meta every account got before DIR2) is untouched by reopening and still runs the night first", async () => {
    const r = await rig();
    await firstDay(r);
    // As startNewStore wrote it before DIR2 (`beginNewInstall`'s auto pair).
    await r.tenants.withTenant(r.caller.storeId, {}, async (_t, server) => {
      server.counterpart.store.setMetaMany([
        ["dream.setting", "auto"],
        ["dream.setting.headless-reset", "chosen"],
      ]);
    });
    await r.tenants.close(r.caller.storeId);
    await nextDay(r);
    const woke = await call(r, "wake", {});
    const session = String(woke.out["session"]);
    // With no choice on record, the first chat asks whether to keep it (`night-keep.test.ts`); the next runs the night as before.
    assert.ok(woke.text.includes(claudeAiKeepLine({ who: "the person" })), woke.text);
    const again = await call(r, "wake", {});
    assert.ok(again.text.includes(claudeAiNightLine({ setting: "auto", reflects: null, who: "the person" })), again.text);
    assert.match(again.text, RUNS);
    assert.equal((await dayRow(r))?.state, "launched");
    assert.equal(await meta(r, "dream.setting"), "auto");
    assert.equal(await meta(r, "dream.setting.headless-reset"), "chosen");
    assert.equal((await call(r, "dream", { phase: "launch", session })).isError, false);
  });
});
