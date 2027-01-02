/**
 * HN1 (2026-11-04): on claude.ai, the first chat of the day runs the night.
 * Driven through the hosted server's real /mcp socket, with claude.ai's words
 * (every tenant is opened as claude.ai's host):
 *
 *   - the first wake of a day that owes a night carries the instruction (night
 *     first: `dream` launch with this session, then the answer and the one
 *     line), and claims the day; a second wake that day carries nothing;
 *   - `ask` makes it ask first; `off` says nothing and claims nothing;
 *   - of two connections waking back to back on one store (`withTenant` runs
 *     a store's calls one at a time), one is told; a night started by one
 *     connection blocks a second (its wake is told nothing, its `begin` is
 *     refused); a routine's launch first leaves the day's chats untold;
 *   - a claim nobody runs is offered again after `ABANDONED_AFTER_MS`, at most
 *     `RELAUNCHES_PER_DAY` times (the store's clock moved, not waited);
 *   - the launch prompt names the session on `propose` and `journal`, and a
 *     `propose` that names it lands under that session even with a newer chat
 *     open (one that doesn't is filed under the newer chat, and refused).
 *
 * Hermetic: a temp root per test, removed after; a stub spawner (no worker
 * runs); tokens generated per test; every word is invented.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { CLAUDE_AI_NIGHT_SAID, claudeAiNightLine } from "../../src/adapters/mcp/server-words.js";
import type { McpServer } from "../../src/adapters/mcp/server.js";
import type { SpawnPlan } from "../../src/adapters/spawn.js";
import { DREAM_TUNABLES } from "../../src/core/dream/tunables.js";
import { addDays } from "../../src/core/time.js";
import { createHostedServer } from "../src/server.js";
import type { Caller, HostedCallRecord } from "../src/server.js";
import { Tenants } from "../src/tenants.js";
import { listen, rpc, storeId, tempRoot } from "./helpers.js";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];

beforeEach(() => {
  tmp = tempRoot("first-chat-night");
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

interface Rig {
  url: string;
  tenants: Tenants;
  caller: Caller;
  headers: Record<string, string>;
  calls: HostedCallRecord[];
  plans: SpawnPlan[];
}

async function rig(storeClock?: () => number): Promise<Rig> {
  const plans: SpawnPlan[] = [];
  // `zoneFor`: the person's zone, as `app.ts` gives it; without it the machine's, whose midnight the hops below can cross.
  const tenants = new Tenants({ root: join(tmp.root, "tenants"), embedder: null, spawner: (p) => (plans.push(p), { pid: 4242 }), zoneFor: () => "UTC", ...(storeClock === undefined ? {} : { storeClock }) });
  closers.push(() => tenants.closeAll());
  const caller: Caller = { personId: "person-a", storeId: storeId(), timeZone: "UTC" };
  const token = randomBytes(24).toString("base64url");
  const calls: HostedCallRecord[] = [];
  const server = createHostedServer({
    tenants,
    publicOrigin: "https://app.counterparts.ai",
    authenticate: async (t) => (t === token ? caller : null),
    onCall: (r) => calls.push(r),
  });
  const { base, close } = await listen(server);
  closers.push(close);
  return { url: `${base}/mcp`, tenants, caller, headers: { authorization: `Bearer ${token}` }, calls, plans };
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
 * A store with a night owed today: ten lived days behind it, the first meeting
 * done, and four lived memories nobody has dreamed. Written before the
 * tenant's first wake, as an account with a past would be.
 */
async function owed(r: Rig, setting: "auto" | "ask" | "off" = "auto"): Promise<string> {
  return r.tenants.withTenant(r.caller.storeId, {}, async (_t, server) => {
    const c = server.counterpart;
    const today = c.store.today();
    c.store.setMeta("onboarding.meet", "done");
    for (let d = 10; d >= 1; d -= 1) c.store.advanceClock(addDays(today, -d));
    for (const body of ["The cold frame lid sticks in the morning damp.", "Wren talks plans through out loud first.", "The rain barrel overflows toward the shed.", "Wren wants the bean trellis taller this year."]) {
      const day = c.store.livedDay();
      c.store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.5, emotional: 0, predictive: 0.5 }, physics: { birthDay: day, lastUsedDay: day } });
    }
    assert.equal(c.dreams.setSetting(setting, { by: "owner" }).ok, true);
    return today;
  });
}

async function dayRow(r: Rig, today: string): Promise<{ state: string; session: string | null } | undefined> {
  return r.tenants.withTenant(r.caller.storeId, {}, async (_t, server) => server.counterpart.store.dreamAsk(today));
}

const told = (text: string): boolean => text.includes(CLAUDE_AI_NIGHT_SAID) || text.includes("dreaming asks first");

describe("the first chat of the day runs the night (HN1)", () => {
  test("the first wake with a night owed carries the instruction and claims the day; a second wake that day carries nothing", async () => {
    const r = await rig();
    const today = await owed(r);
    const first = await call(r, "wake", {});
    const session = String(first.out["session"]);
    const line = claudeAiNightLine({ session, setting: "auto", reflects: null, who: "the person" });
    assert.ok(first.text.includes(line), first.text);
    // Night first (Mike 11-04), read off the served wake: the launch, naming this session; then the chat's own
    // final-message rule (the launch prompt's is the routine's); then the answer, with the one line in the past tense.
    const at = (s: string): number => {
      const i = first.text.indexOf(s);
      assert.ok(i >= 0, s);
      return i;
    };
    // The person's things come first: the line rides at the wake's end (this store has no published wake yet, so
    // no wake/end marker; the session line opens it).
    assert.ok(at(`Counterparts session ${session}`) < at("Counterparts: Last night's sorting is due"));
    assert.ok(first.text.trimEnd().endsWith(line), first.text.slice(-300));
    assert.ok(at("Counterparts: Last night's sorting is due") < at('call the dream tool with phase "launch";'));
    assert.ok(at('call the dream tool with phase "launch";') < at("your final message is your reply to the person"));
    // GAUNTLET-R4: the night line names no session id.
    assert.ok(!line.includes(session));
    assert.ok(at("your final message is your reply to the person") < at("answer what they said"));
    assert.ok(at("answer what they said") < at(CLAUDE_AI_NIGHT_SAID));
    assert.ok(CLAUDE_AI_NIGHT_SAID.startsWith("I sorted yesterday's memories"));
    assert.deepEqual(await dayRow(r, today).then((x) => ({ state: x?.state, session: x?.session })), { state: "launched", session });
    // No run is started: the chat's own tool calls are the night. The worker is planned; no night run is.
    assert.ok(r.plans.length > 0);
    for (const p of r.plans) assert.equal(p.env["COUNTERPARTS_NIGHT_RUN"], undefined);
    const second = await call(r, "wake", {});
    assert.equal(told(second.text), false, second.text);
  });

  test("ask: the first wake asks first, in claude.ai's words, and the day is offered, not launched; off: nothing, and no claim", async () => {
    const r = await rig();
    const today = await owed(r, "ask");
    const first = await call(r, "wake", {});
    const session = String(first.out["session"]);
    assert.ok(first.text.includes(claudeAiNightLine({ session, setting: "ask", reflects: null, who: "the person" })), first.text);
    assert.equal(first.text.includes(CLAUDE_AI_NIGHT_SAID), false);
    assert.doesNotMatch(first.text, /terminal|Agent tool/);
    assert.equal((await dayRow(r, today))?.state, "offered");
    assert.equal(told((await call(r, "wake", {})).text), false);

    const r2 = await rig();
    const today2 = await owed(r2, "off");
    const off = await call(r2, "wake", {});
    assert.equal(told(off.text), false, off.text);
    assert.equal(await dayRow(r2, today2), undefined);
  });

  test("two connections waking back to back (withTenant serializes a store's calls): one is told; a night started by one blocks a second", async () => {
    const r = await rig();
    await owed(r);
    const [a, b] = await Promise.all([call(r, "wake", {}), call(r, "wake", {})]);
    assert.equal([a, b].filter((w) => told(w.text)).length, 1);
    const winner = told(a.text) ? a : b;
    const loser = winner === a ? b : a;
    const s = String(winner.out["session"]);
    assert.equal((await call(r, "dream", { phase: "launch", session: s })).isError, false);
    await call(r, "dream", { phase: "writer", session: s });
    const begun = await call(r, "dream", { phase: "begin", session: s });
    assert.equal(begun.isError, false, begun.text);
    // A third chat while it runs is told nothing; the loser's own try at the dream is refused.
    assert.equal(told((await call(r, "wake", {})).text), false);
    const second = await call(r, "dream", { phase: "begin", session: String(loser.out["session"]) });
    assert.equal(second.isError, true);
    assert.equal(second.out["reason"], "dreaming-now");
    // Once journaled, a later chat is told nothing either.
    await call(r, "dream", { phase: "journal", session: s, dream: String(begun.out["dream"]), title: "The cold frame", text: "I dreamed the lid would not close." });
    assert.equal(told((await call(r, "wake", {})).text), false);
  });

  test("a routine's launch first: the day's chats are told nothing", async () => {
    const r = await rig();
    await owed(r);
    const night = String((await call(r, "wake", { night: true })).out["session"]);
    assert.equal((await call(r, "dream", { phase: "launch", session: night })).isError, false);
    assert.equal(told((await call(r, "wake", {})).text), false);
  });

  test("a claim nobody runs: after 30 quiet minutes the next chat is told; after two relaunches, none is", async () => {
    // Well away from midnight UTC, so the hops below stay on one day.
    const sinceMidnight = Date.now() % 86_400_000;
    let offset = sinceMidnight > 18 * 3_600_000 ? -8 * 3_600_000 : 0;
    const r = await rig(() => Date.now() + offset);
    await owed(r);
    const quiet = DREAM_TUNABLES.ABANDONED_AFTER_MS + 60_000;
    assert.equal(DREAM_TUNABLES.RELAUNCHES_PER_DAY, 2);
    assert.ok(told((await call(r, "wake", {})).text), "the first chat is told");
    // Inside the quiet window, the claim holds.
    offset += DREAM_TUNABLES.ABANDONED_AFTER_MS / 2;
    assert.equal(told((await call(r, "wake", {})).text), false);
    // Quiet past it, with no launch: the next chat is told, twice at most.
    offset += quiet;
    assert.ok(told((await call(r, "wake", {})).text), "relaunch 1");
    offset += quiet;
    assert.ok(told((await call(r, "wake", {})).text), "relaunch 2");
    offset += quiet;
    assert.equal(told((await call(r, "wake", {})).text), false, "no third relaunch");
  });

  // HELP FIRST (2026-12-23): the line says a night left alone "goes to a later conversation by itself".
  for (const setting of ["auto", "ask"] as const) {
    test(`a night left because the person needed help (${setting}): no "no" recorded, the setting stays, and it comes back by itself`, async () => {
      let offset = Date.now() % 86_400_000 > 18 * 3_600_000 ? -8 * 3_600_000 : 0;
      const r = await rig(() => Date.now() + offset);
      const today = await owed(r, setting);
      const first = await call(r, "wake", {});
      assert.ok(told(first.text) && first.text.includes("your whole reply is for them"));
      const row = await dayRow(r, today);
      assert.equal(row?.state, setting === "auto" ? "launched" : "offered");
      const set = await r.tenants.withTenant(r.caller.storeId, {}, async (_t, server) => server.counterpart.dreams.setting());
      assert.equal(set, setting);
      // The same day: a night on automatic after 30 quiet minutes; the question, not again today.
      offset += DREAM_TUNABLES.ABANDONED_AFTER_MS + 60_000;
      assert.equal(told((await call(r, "wake", {})).text), setting === "auto");
      // The next day: both.
      offset += 86_400_000;
      assert.ok(told((await call(r, "wake", {})).text), "the next day's first chat");
    });
  }

  test("the launch prompt names no session on propose and journal; a propose, named or not, lands under the night's chat with a newer chat open", async () => {
    const r = await rig();
    await owed(r);
    const s = String((await call(r, "wake", {})).out["session"]);
    // Sent once on claude.ai (DIR3b): the prompt rides in the text alone.
    const prompt = String((JSON.parse((await call(r, "dream", { phase: "launch", session: s })).text) as Record<string, unknown>)["prompt"]);
    // GAUNTLET-R4: on the remote door the prompt names no session id (a night call there needs none).
    assert.ok(prompt.includes('call phase "propose" with dream: <id> and your changes'), prompt);
    assert.ok(prompt.includes('Call phase "journal" with dream: <id>, a short title'), prompt);
    assert.ok(!prompt.includes(s), prompt);
    await call(r, "dream", { phase: "writer", session: s });
    const begun = await call(r, "dream", { phase: "begin", session: s });
    const dream = String(begun.out["dream"]);
    // A second chat opens meanwhile: it is now the most recent claude.ai session.
    const other = String((await call(r, "wake", {})).out["session"]);
    assert.notEqual(other, s);
    // Unnamed, the call is filed under the session holding today's night (GAUNTLET-R4; it was the newer chat, and
    // refused, before): it lands under this chat's session, which owns the dream, with no bind note.
    const unnamed = await call(r, "dream", { phase: "propose", dream, changes: [] });
    assert.equal(unnamed.isError, false, unnamed.text);
    assert.equal(unnamed.out["boundTo"], undefined);
    assert.equal(unnamed.out["bindNote"], undefined);
    // Named, it lands under this chat's session, with no bind note.
    const named = await call(r, "dream", { phase: "propose", session: s, dream, changes: [] });
    assert.equal(named.isError, false, named.text);
    assert.equal(named.out["bindNote"], undefined);
    const record = r.calls.filter((c) => c.tool === "dream").at(-1);
    assert.equal(record?.session, s);
    assert.equal(record?.ok, true);
  });

  test("the hooks door's wake (PLG1): the night line shown, the day claimed only at the commit", async () => {
    const r = await rig();
    const today = await owed(r);
    const hook = (): Promise<ReturnType<McpServer["hookWake"]>> =>
      r.tenants.withTenant(r.caller.storeId, {}, (t, server) => t.serial(async () => server.hookWake()));
    const first = await hook();
    const text = first.result.content[0]?.text ?? "";
    assert.ok(told(text), text.slice(-400));
    assert.equal(await dayRow(r, today), undefined, "not claimed before the commit");
    // Not committed: a second hook wake is told too (two chats before either commits; the dream's latch lets one run).
    const second = await hook();
    assert.ok(told(second.result.content[0]?.text ?? ""));
    first.commit();
    first.commit(); // once, however often
    assert.equal((await dayRow(r, today))?.state, "launched");
    // Claimed: the connector's wake that day says nothing of it.
    assert.equal(told((await call(r, "wake", {})).text), false);
  });

  test("the hooks door's wake (PLG1): the chat runs the night BEFORE the ack (turn 1), and the late claim changes nothing", async () => {
    const r = await rig();
    const today = await owed(r);
    const woke = await r.tenants.withTenant(r.caller.storeId, {}, (t, server) => t.serial(async () => server.hookWake()));
    const s = String(woke.result.structuredContent["session"]);
    assert.ok(told(woke.result.content[0]?.text ?? ""));
    // The model follows the line in its first turn: launch, writer, begin, with no claimed row yet.
    const launched = await call(r, "dream", { phase: "launch", session: s });
    assert.equal(launched.isError, false, launched.text);
    const rowAfterLaunch = await dayRow(r, today);
    assert.equal(rowAfterLaunch?.state, "launched", "the launch itself claims the day");
    await call(r, "dream", { phase: "writer", session: s });
    const begun = await call(r, "dream", { phase: "begin", session: s });
    assert.equal(begun.isError, false, begun.text);
    // Then the Stop hook's ack: the deferred claim finds the day already launched, and leaves it as it was.
    await r.tenants.withTenant(r.caller.storeId, {}, (t) => t.serial(async () => woke.commit()));
    assert.deepEqual(await dayRow(r, today).then((x) => ({ state: x?.state, session: x?.session })), { state: rowAfterLaunch?.state, session: rowAfterLaunch?.session });
    // And no other chat is told while it runs.
    assert.equal(told((await call(r, "wake", {})).text), false);
  });
});
