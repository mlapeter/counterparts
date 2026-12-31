/**
 * LATE CHAPTERS (2026-12-23): coming back to a claude.ai or ChatGPT chat after more than four quiet hours. Through the
 * hosted server's real /mcp socket, two accounts on one server, the stores' clock moved and never waited:
 *   - a chat that names its own id is served after 5 hours and after 2 days, and its record is awake again; past a
 *     week it is told so, and to call `wake`;
 *   - a chapter naming none is filed only when one chat could be meant; otherwise it asks for the id, writes nothing
 *     and names no other chat; a session_end naming none always keeps its memories, and sent again saves them once;
 *   - another account's id reads exactly as an unknown one, and that account is untouched;
 *   - a chapter the morning after a night: headed the day it was written, a second one if yesterday has one already,
 *     and the night isn't owed again; a new entry if the person deleted the chat's; every reader of the journal takes two chapters of one chat;
 *   - refusals and most-recent filings are counted by tool and reason, and nothing else.
 * Hermetic: a temp root per test; a stub spawner; invented people and words.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import type { McpServer } from "../../src/adapters/mcp/server.js";
import { exportStore } from "../../src/adapters/cli/export.js";
import { sweepHeldRemovals } from "../../src/adapters/cli/removal.js";
import { sourceOf } from "../../src/adapters/dashboard/source.js";
import { mindView } from "../../src/adapters/dashboard/web/views/mind.js";
import { listSessions, readSession } from "../../src/adapters/sessions.js";
import { Counterpart } from "../../src/core/counterpart.js";
import { chaptersOn } from "../../src/core/handoff/last-here.js";
import { addDays } from "../../src/core/time.js";
import { createHostedServer } from "../src/server.js";
import type { Caller } from "../src/server.js";
import { Tenants } from "../src/tenants.js";
import { listen, rpc, storeId, tempRoot } from "./helpers.js";

const HOUR = 3600_000;
const DAY = 24 * HOUR;

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("late-chapters");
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

interface Account {
  readonly caller: Caller;
  readonly headers: Record<string, string>;
}
interface Rig {
  readonly url: string;
  readonly tenants: Tenants;
  readonly clock: { at: number };
  readonly robin: Account;
  readonly wren: Account;
}
interface Answer {
  readonly isError: boolean;
  readonly text: string;
  readonly out: Record<string, unknown>;
}

/** Noon UTC on the day of the run, so "five hours later" stays the same day. */
function noon(): number {
  return Math.floor(Date.now() / DAY) * DAY + 12 * HOUR;
}

async function rig(timeZone = "UTC"): Promise<Rig> {
  const clock = { at: noon() };
  const tenants = new Tenants({ root: join(tmp.root, "tenants"), embedder: null, spawner: () => ({ pid: 4242 }), storeClock: () => clock.at });
  closers.push(() => tenants.closeAll());
  const byToken = new Map<string, Caller>();
  const account = (personId: string): Account => {
    const token = randomBytes(24).toString("base64url");
    const caller: Caller = { personId, storeId: storeId(), timeZone };
    byToken.set(token, caller);
    return { caller, headers: { authorization: `Bearer ${token}` } };
  };
  const robin = account("person-robin");
  const wren = account("person-wren");
  const server = createHostedServer({ tenants, publicOrigin: "https://app.counterparts.ai", authenticate: async (t) => byToken.get(t) ?? null });
  const { base, close } = await listen(server);
  closers.push(close);
  return { url: `${base}/mcp`, tenants, clock, robin, wren };
}

async function call(r: Rig, who: Account, name: string, args: Record<string, unknown>): Promise<Answer> {
  const a = await rpc(r.url, "tools/call", { name, arguments: args }, who.headers);
  assert.equal(a.status, 200);
  const result = a.body["result"] as { isError?: boolean; content: { text: string }[]; structuredContent: Record<string, unknown> };
  assert.ok(result !== undefined, JSON.stringify(a.body));
  return { isError: result.isError === true, text: result.content.map((c) => c.text).join("\n"), out: result.structuredContent };
}

const wake = async (r: Rig, who: Account): Promise<string> => {
  const out = await call(r, who, "wake", {});
  assert.equal(out.isError, false, out.text);
  return String(out.out["session"]);
};

const inStore = <T>(r: Rig, who: Account, read: (s: McpServer) => T): Promise<T> => r.tenants.withTenant(who.caller.storeId, {}, async (_t, s) => read(s));

/** Every episode of the store: which session wrote it, and its text. */
const journal = (r: Rig, who: Account): Promise<{ session: string; body: string }[]> =>
  inStore(r, who, (s) => {
    const st = s.counterpart.store;
    return st.list({ type: "episode" }).map((id) => ({ session: String(st.readProse(id).meta["sessionId"]), body: st.readProse(id).body }));
  });

const counts = (r: Rig, who: Account): Promise<Record<string, unknown>> => inStore(r, who, (s) => JSON.parse(s.counterpart.store.getMeta("adapter.chat.binds") ?? "{}") as Record<string, unknown>);

describe("a chat that names its own id, after four quiet hours", () => {
  for (const [label, quiet] of [["5 hours", 5 * HOUR], ["2 days", 2 * DAY]] as const) {
    test(`${label}: chapter, session_end and remember are its own, though a newer chat is live, and its record is awake again`, async () => {
      for (const first of ["chapter", "session_end", "remember"]) {
        const r = await rig();
        const old = await wake(r, r.robin);
        r.clock.at += quiet;
        const newer = await wake(r, r.robin);
        const args: Record<string, Record<string, unknown>> = {
          chapter: { text: "Robin and I planned the pottery shelf." },
          session_end: { memories: [{ content: "Robin wants the pottery shelf by the window." }], handoff: "measure the window" },
          remember: { text: "Robin's kiln runs on Sundays." },
        };
        // Whichever comes first is the call that finds the record quiet.
        for (const name of [first, ...Object.keys(args).filter((n) => n !== first)]) {
          const out = await call(r, r.robin, name, { session: old, ...args[name] });
          assert.equal(out.isError, false, `${name}: ${out.text}`);
          assert.equal(out.out["sessionRefused"], undefined, name);
          assert.equal(out.out["boundBy"], undefined, name);
        }
        assert.deepEqual((await journal(r, r.robin)).map((e) => e.session), [old]);
        const said = await inStore(r, r.robin, (s) => {
          const st = s.counterpart.store;
          const rows = st.list({ type: "memory" }).map((id) => st.row(id)).filter((x) => /kiln|shelf by the window/.test(x?.body ?? ""));
          return { sessions: rows.map((x) => x?.origin_session), last: readSession(st.dir, old)?.lastBoundaryAt };
        });
        assert.deepEqual(said.sessions, [old, old]);
        assert.equal(said.last, r.clock.at);
        assert.notEqual(old, newer);
      }
    });
  }

  test("and the rest: each other tool naming the quiet chat's id runs as that chat", async () => {
    const tools: readonly (readonly [string, Record<string, unknown>])[] = [
      ["status", {}],
      ["recall", { question: "Where is the kiln?", mode: "facts" }],
      ["self_page", { body: "## Lately\nThe kiln is warm.\n", reason: "Robin asked" }],
      ["dream", { phase: "launch" }],
      ["reflect", { phase: "begin" }],
      ["meet", {}],
    ];
    for (const [name, args] of tools) {
      const r = await rig();
      const old = await wake(r, r.robin);
      r.clock.at += 5 * HOUR;
      await wake(r, r.robin);
      const out = await call(r, r.robin, name, { session: old, ...args });
      assert.equal(out.out["sessionRefused"], undefined, `${name}: ${out.text.slice(0, 300)}`);
      assert.ok(!/^session-/.test(String(out.out["reason"] ?? "")), `${name}: ${String(out.out["reason"])}`);
      assert.equal(await inStore(r, r.robin, (s) => readSession(s.counterpart.store.dir, old)?.lastBoundaryAt), r.clock.at, name);
    }
  });

  test("past a week: refused, says so plainly, and says to call wake", async () => {
    const r = await rig();
    const old = await wake(r, r.robin);
    r.clock.at += 8 * DAY;
    const out = await call(r, r.robin, "chapter", { session: old, text: "Robin and I planned the shelf." });
    assert.equal(out.out["reason"], "session-not-live", out.text);
    assert.match(String(out.out["detail"]), /more than a week/);
    assert.match(String(out.out["detail"]), /`wake`/);
    assert.deepEqual(await journal(r, r.robin), []);
  });

  test("a session that was ended stays ended", async () => {
    const r = await rig();
    const old = await wake(r, r.robin);
    await inStore(r, r.robin, (s) => s.residentSessionEnd(old));
    const out = await call(r, r.robin, "chapter", { session: old, text: "Robin and I planned the shelf." });
    assert.equal(out.out["reason"], "session-not-live", out.text);
    assert.deepEqual(await journal(r, r.robin), []);
  });
});

describe("a chapter that names no chat", () => {
  const CHAPTER = { text: "Robin and I sorted the glazes." };

  test("one live chat and no other: filed there, and says so, as before", async () => {
    const r = await rig();
    const only = await wake(r, r.robin);
    const out = await call(r, r.robin, "chapter", CHAPTER);
    assert.equal(out.isError, false, out.text);
    assert.deepEqual([out.out["boundTo"], out.out["boundBy"]], [only, "most-recent"]);
  });

  for (const [label, gap, after] of [
    ["two live chats", 60_000, 0],
    ["a live chat and a quiet one", 5 * HOUR, 0],
    ["two quiet chats and none live", 60_000, 5 * HOUR],
  ] as const) {
    test(`${label}: asks for the id, writes nothing, names no chat; with the id it lands`, async () => {
      const r = await rig();
      const first = await wake(r, r.robin);
      r.clock.at += gap;
      const second = await wake(r, r.robin);
      r.clock.at += after;
      const out = await call(r, r.robin, "chapter", CHAPTER);
      assert.equal(out.isError, true, out.text);
      assert.equal(out.out["reason"], "session-ambiguous");
      assert.match(String(out.out["detail"]), /the id `wake` returned/);
      assert.match(String(out.out["detail"]), /isn't saved yet/);
      assert.ok(!out.text.includes(first) && !out.text.includes(second), out.text);
      assert.doesNotMatch(out.text, /claude/i);
      assert.deepEqual(await journal(r, r.robin), []);
      assert.equal((await call(r, r.robin, "chapter", { session: first, ...CHAPTER })).isError, false);
      assert.deepEqual((await journal(r, r.robin)).map((e) => e.session), [first]);
    });
  }

  test("the only chat, gone quiet: asked for its id too", async () => {
    const r = await rig();
    await wake(r, r.robin);
    r.clock.at += 5 * HOUR;
    assert.equal((await call(r, r.robin, "chapter", CHAPTER)).out["reason"], "session-ambiguous");
  });
});

describe("a session_end that names no chat keeps its memories", () => {
  const SENT = {
    memories: [{ content: "Robin keeps the green glaze apart." }, { content: "Robin fires the glaze tests on Fridays.", feelings: ["owner: content"] }],
    handoff: "Robin still has to label the green glaze jars.",
    drewOn: ["mem_none"],
    rated: [{ id: "mem_none", score: 1 }],
  };
  const glazes = (r: Rig): Promise<(string | null)[]> =>
    inStore(r, r.robin, (s) => {
      const st = s.counterpart.store;
      return st.list({ type: "memory" }).map((id) => st.row(id)).filter((x) => /glaze/.test(x?.body ?? "")).map((x) => x?.origin_session ?? null);
    });
  const handoffs = (r: Rig): Promise<number> => inStore(r, r.robin, (s) => s.counterpart.handoffsHere(s.scope).length);

  for (const [label, chats, after] of [
    ["one live chat", 1, 0],
    ["two live chats", 2, 0],
    ["two quiet chats and none live", 2, 5 * HOUR],
    ["no chat at all", 0, 0],
  ] as const) {
    test(`${label}: kept, and says how; only the handoff needs the id; the whole call sent again with one saves nothing twice`, async () => {
      const r = await rig();
      const ids: string[] = [];
      for (let i = 0; i < chats; i += 1) {
        ids.push(await wake(r, r.robin));
        r.clock.at += 60_000;
      }
      r.clock.at += after;
      const out = await call(r, r.robin, "session_end", SENT);
      assert.equal(out.isError, false, out.text);
      assert.equal(out.out["deposited"], 2, out.text);
      assert.match(String(out.out["savedNote"]), /don't send them again/);
      assert.equal((out.out["handoff"] as Record<string, unknown>)["reason"], "session-unnamed");
      assert.equal((out.out["drewOn"] as Record<string, unknown>)["reason"], "session-unnamed");
      assert.equal((out.out["rated"] as Record<string, unknown>)["reason"], "session-unnamed");
      assert.doesNotMatch(out.text, /claude/i);
      // Filed as `remember` files one: under the most recent live chat, or under none.
      const live = chats > 0 && after === 0 ? ids.at(-1)! : null;
      if (live === null) assert.equal(out.out["sessionRefused"], "session-required", out.text);
      else assert.equal(out.out["boundTo"], live);
      assert.deepEqual(await glazes(r), [live ?? "mcp", live ?? "mcp"]);
      assert.equal(await handoffs(r), 0);
      const mine = ids[0] ?? (await wake(r, r.robin));
      const again = await call(r, r.robin, "session_end", { session: mine, ...SENT });
      assert.equal(again.isError, false, again.text);
      assert.equal(again.out["deposited"], 0, again.text);
      assert.equal((again.out["handoff"] as Record<string, unknown>)["written"], true, again.text);
      assert.equal((await glazes(r)).length, 2);
      assert.equal(await inStore(r, r.robin, (s) => s.counterpart.store.list({ type: "memory" }).reduce((n, id) => n + s.counterpart.store.feelingsFor(id).length, 0)), 1);
      assert.equal(await handoffs(r), 1);
    });
  }

  test("nothing to keep, no live chat: asked for the id, as before; a wrong id is refused by name, as before", async () => {
    const r = await rig();
    assert.equal((await call(r, r.robin, "session_end", { memories: [], handoff: "Robin still has to label the green glaze jars." })).out["reason"], "session-required");
    assert.equal((await call(r, r.robin, "session_end", { session: "not-a-chat", ...SENT })).out["reason"], "session-unknown");
    assert.deepEqual(await glazes(r), []);
  });

  test("a remember that names none is as it was", async () => {
    const r = await rig();
    await wake(r, r.robin);
    r.clock.at += 60_000;
    const newer = await wake(r, r.robin);
    const out = await call(r, r.robin, "remember", { text: "Robin's kiln runs on Sundays." });
    assert.equal(out.isError, false, out.text);
    assert.equal(out.out["boundTo"], newer);
  });
});

describe("an id that isn't this account's", () => {
  test("another account's id, live or quiet, answers exactly as an unknown one, and reaches nothing", async () => {
    const r = await rig();
    await wake(r, r.robin);
    const theirs = await wake(r, r.wren);
    assert.equal((await call(r, r.wren, "chapter", { session: theirs, text: "Wren told me about the choir." })).isError, false);
    const before = await inStore(r, r.wren, (s) => JSON.stringify(listSessions(s.counterpart.store.dir)));
    const unknown = "00000000-0000-4000-8000-000000000000";
    for (const quiet of [0, 5 * HOUR, 2 * DAY]) {
      r.clock.at += quiet;
      for (const [name, args] of [["chapter", { text: "Robin and I sorted the glazes." }], ["session_end", { memories: [{ content: "Robin keeps the green glaze apart." }] }]] as const) {
        const other = await call(r, r.robin, name, { session: theirs, ...args });
        const none = await call(r, r.robin, name, { session: unknown, ...args });
        assert.equal(other.out["reason"], "session-unknown", other.text);
        assert.deepEqual(other.out, none.out, name);
      }
      // `remember` runs with no chat behind it, in Robin's own store.
      const saved = await call(r, r.robin, "remember", { session: theirs, text: `Robin counted ${String(quiet / HOUR)} jars of slip.` });
      assert.equal(saved.out["sessionRefused"], "session-unknown", saved.text);
    }
    assert.deepEqual(await journal(r, r.robin), []);
    const wrens = await journal(r, r.wren);
    assert.equal(wrens.length, 1);
    assert.ok(wrens[0]!.body.includes("choir") && !wrens[0]!.body.includes("glazes"));
    const after = await inStore(r, r.wren, (s) => ({
      sessions: JSON.stringify(listSessions(s.counterpart.store.dir)),
      robins: s.counterpart.store.list({ type: "memory" }).filter((id) => /Robin/.test(s.counterpart.store.row(id)?.body ?? "")).length,
    }));
    assert.equal(after.sessions, before, "their record wasn't touched");
    assert.equal(after.robins, 0);
  });
});

describe("the morning after, with a night in between", () => {
  /** An evening chat yesterday on a store with a past, then this morning's first chat running the whole night, naming no session. */
  async function eveningThenNight(r: Rig, eveningChapter: boolean): Promise<{ evening: string; yesterday: string; today: string }> {
    const now = r.clock.at;
    r.clock.at = now - 16 * HOUR; // 20:00 yesterday
    await inStore(r, r.robin, (s) => {
      const c = s.counterpart;
      const day = c.store.today();
      c.store.setMeta("onboarding.meet", "done");
      for (let d = 10; d >= 1; d -= 1) c.store.advanceClock(addDays(day, -d));
      assert.equal(c.dreams.setSetting("off", { by: "owner" }).ok, true);
    });
    const evening = await wake(r, r.robin);
    for (const text of ["The kiln shelf cracked along the back edge.", "Robin talks a glaze through out loud first.", "The clay bin leaks toward the door.", "Robin wants the wheel nearer the light."]) {
      assert.equal((await call(r, r.robin, "remember", { session: evening, text })).isError, false);
    }
    if (eveningChapter) assert.equal((await call(r, r.robin, "chapter", { session: evening, text: "An evening on the kiln shelf." })).isError, false);
    const yesterday = await inStore(r, r.robin, (s) => s.counterpart.store.today());
    r.clock.at = now - 4 * HOUR; // 08:00
    await inStore(r, r.robin, (s) => assert.equal(s.counterpart.dreams.setSetting("auto", { by: "owner" }).ok, true));
    const morning = await call(r, r.robin, "wake", {});
    const night = String(morning.out["session"]);
    assert.ok(morning.text.includes("Last night's sorting is due"), morning.text);
    const run = async (name: string, args: Record<string, unknown>): Promise<Answer> => {
      const out = await call(r, r.robin, name, args);
      assert.equal(out.isError, false, `${name} ${String(args["phase"])}: ${out.text}`);
      return out;
    };
    await run("dream", { phase: "launch" });
    const writer = await run("dream", { phase: "writer" });
    assert.equal(writer.out["about"], yesterday);
    await run("self_page", { body: "## Lately\nThe kiln shelf cracked.\n", reason: "day's end", ifVersion: writer.out["ifVersion"], summary: "An evening on the kiln shelf with Robin." });
    const dream = String((await run("dream", { phase: "begin" })).out["dream"]);
    await run("dream", { phase: "propose", dream, changes: [] });
    await run("dream", { phase: "journal", dream, title: "The shelf", text: "I dreamed the shelf held." });
    const reflection = String((await run("reflect", { phase: "begin", dream })).out["reflection"]);
    await run("reflect", { phase: "finish", reflection, entry: "A quiet night." });
    const rows = await inStore(r, r.robin, (s) => ({ dream: s.counterpart.store.dream(dream)?.session, reflection: s.counterpart.store.reflection(reflection)?.session }));
    assert.deepEqual(rows, { dream: night, reflection: night }, "the night's nameless calls went with the chat that claimed it, the quiet chat beside it");
    r.clock.at = now - 2 * HOUR;
    return { evening, yesterday, today: await inStore(r, r.robin, (s) => s.counterpart.store.today()) };
  }

  const nightState = (r: Rig, about: string): Promise<unknown> =>
    inStore(r, r.robin, (s) => {
      const c = s.counterpart;
      return { ask: c.store.dreamAsk(c.store.today()), runs: c.pageWriterRuns({ about }), page: c.self.page()?.version };
    });

  test("its first chapter is headed today, the day it was written; last night stays as it was and isn't owed again", async () => {
    const r = await rig();
    const { evening, yesterday, today } = await eveningThenNight(r, false);
    const before = await nightState(r, yesterday);
    const out = await call(r, r.robin, "chapter", { session: evening, text: "Finishing what Robin and I began last evening." });
    assert.equal(out.isError, false, out.text);
    const days = await inStore(r, r.robin, (s) => ({ yesterday: chaptersOn(s.counterpart.store, yesterday).length, today: chaptersOn(s.counterpart.store, today).length }));
    assert.deepEqual(days, { yesterday: 0, today: 1 });
    assert.deepEqual(await nightState(r, yesterday), before);
    assert.ok(!(await call(r, r.robin, "wake", {})).text.includes("Last night's sorting is due"));
  });

  test("a chat with a chapter from yesterday opens a second one, headed today; yesterday's stays as it was, and tonight's run is shown the new one", async () => {
    const r = await rig();
    const { evening, yesterday, today } = await eveningThenNight(r, true);
    const before = await nightState(r, yesterday);
    const [was] = await journal(r, r.robin);
    const out = await call(r, r.robin, "chapter", { session: evening, text: "This morning Robin ordered a new shelf.", summary: "Robin ordered a new shelf." });
    assert.equal(out.isError, false, out.text);
    assert.equal(out.out["chapter"], 2);
    assert.match(String(out.out["next"]), /only what's new/);
    assert.equal((await call(r, r.robin, "chapter", { session: evening, text: "And Robin chose a tin of beeswax for the shelf." })).out["chapter"], 2, "the same day continues it");
    const [now, ...more] = await journal(r, r.robin);
    assert.equal(more.length, 0, "one journal row for the chat");
    assert.ok(now!.body.startsWith(was!.body), "yesterday's chapter, byte for byte");
    const days = await inStore(r, r.robin, (s) => ({ yesterday: chaptersOn(s.counterpart.store, yesterday).map((c) => c.chapters), today: chaptersOn(s.counterpart.store, today).map((c) => c.chapters) }));
    assert.deepEqual(days, { yesterday: [1], today: [1] });
    assert.deepEqual(await nightState(r, yesterday), before);
    const next = await call(r, r.robin, "wake", {});
    assert.ok(!next.text.includes("Last night's sorting is due"));
    // Tomorrow's run: about today, and handed the new chapter, not the old one.
    for (const text of ["Robin's cat slept on the wedging table.", "Robin swapped the kiln elements.", "Robin fired the blue bowls.", "Robin sold two jugs at the fair."]) await call(r, r.robin, "remember", { session: String(next.out["session"]), text });
    r.clock.at += DAY;
    assert.ok((await call(r, r.robin, "wake", {})).text.includes("Last night's sorting is due"));
    await call(r, r.robin, "dream", { phase: "launch" });
    const writer = await call(r, r.robin, "dream", { phase: "writer" });
    assert.equal(writer.out["about"], today);
    assert.ok(writer.text.includes("ordered a new shelf") && !writer.text.includes("An evening on the kiln shelf."), writer.text);
    const begun = await call(r, r.robin, "dream", { phase: "begin" });
    assert.ok(begun.text.includes("ordered a new shelf"), begun.text);
  });
});

describe("two chapters of one chat", () => {
  /** 23:50 and 00:20 by the store's clock, no wake between. */
  async function overMidnight(r: Rig): Promise<{ session: string; episode: string; first: string; second: string; summary: string }> {
    r.clock.at = noon() + 11 * HOUR + 50 * 60_000;
    const session = await wake(r, r.robin);
    const one = await call(r, r.robin, "chapter", { session, title: "The kiln shelf", text: "Late on, Robin and I drew the kiln shelf.", summary: "Robin and I drew the kiln shelf late in the evening." });
    assert.equal(one.isError, false, one.text);
    const first = await inStore(r, r.robin, (s) => s.counterpart.store.today());
    r.clock.at += 30 * 60_000;
    const two = await call(r, r.robin, "chapter", { session, text: "Past midnight Robin chose cedar over pine for the shelf.", summary: "Past midnight, Robin chose cedar for the kiln shelf." });
    assert.equal(two.isError, false, two.text);
    assert.deepEqual([one.out["chapter"], two.out["chapter"]], [1, 2]);
    assert.equal(two.out["episodeId"], one.out["episodeId"]);
    return { session, episode: String(one.out["episodeId"]), first, second: await inStore(r, r.robin, (s) => s.counterpart.store.today()), summary: String((two.out["summary"] as Record<string, unknown>)["memoryId"]) };
  }

  test("23:50 then 00:20: the day turns at the person's midnight, so the second is the next day's", async () => {
    const r = await rig();
    const { first, second } = await overMidnight(r);
    assert.equal(second, addDays(first, 1));
    const on = await inStore(r, r.robin, (s) => [first, second].map((d) => chaptersOn(s.counterpart.store, d).map((c) => c.chapters)));
    assert.deepEqual(on, [[1], [1]]);
  });

  test("and it is the person's midnight, not UTC's: in Phoenix (UTC-7), UTC's midnight continues the chapter and theirs opens one", async () => {
    const r = await rig("America/Phoenix");
    r.clock.at = noon() + 11 * HOUR + 50 * 60_000; // 23:50 UTC, 16:50 there
    const session = await wake(r, r.robin);
    const say = async (text: string): Promise<unknown> => {
      const out = await call(r, r.robin, "chapter", { session, text });
      assert.equal(out.isError, false, out.text);
      return out.out["chapter"];
    };
    assert.equal(await say("In the afternoon Robin and I drew the kiln shelf."), 1);
    r.clock.at += 30 * 60_000; // 00:20 UTC, 17:20 there
    assert.equal(await say("Then Robin measured the wall behind the kiln."), 1);
    r.clock.at += 6.5 * HOUR; // 06:50 UTC, 23:50 there
    assert.equal(await say("Late on, Robin priced the cedar boards."), 1);
    r.clock.at += 30 * 60_000; // 07:20 UTC, 00:20 there
    assert.equal(await say("Past midnight Robin chose cedar over pine."), 2);
  });

  test("recall, Yesterday, the dashboard and the readable export each show both", async () => {
    const r = await rig();
    const { episode, first, second } = await overMidnight(r);
    const whole = await call(r, r.robin, "recall", { ids: [episode] });
    assert.ok(whole.text.includes("drew the kiln shelf") && whole.text.includes("chose cedar over"), whole.text);
    const part = await call(r, r.robin, "recall", { ids: [`${episode}#2`] });
    assert.ok(part.text.includes("chose cedar over") && !part.text.includes("Late on"), part.text);
    // "Yesterday here", read on each of the two next days.
    const yesterday = (): Promise<string[]> => inStore(r, r.robin, (s) => s.counterpart.sinceNewestHere(s.scope).yesterday.map((c) => c.id));
    assert.deepEqual(await yesterday(), [episode]);
    r.clock.at += DAY;
    assert.deepEqual(await yesterday(), [episode]);
    r.clock.at += DAY;
    assert.deepEqual(await yesterday(), []);
    const dir = await inStore(r, r.robin, (s) => s.counterpart.store.dir);
    const out = await inStore(r, r.robin, (s) => exportStore(s.counterpart.store, { target: join(tmp.root, "out"), markdown: true, plaintext: true }));
    assert.equal(out.ok, true, out.reason);
    const files = readdirSync(join(tmp.root, "out"), { recursive: true }).map(String).filter((f) => /journal\/.*\.md$/.test(f));
    assert.equal(files.length, 1, files.join());
    const text = readFileSync(join(tmp.root, "out", files[0]!), "utf8");
    assert.ok(text.includes("## chapter 1 — ") && text.includes("## chapter 2 — ") && text.includes("chose cedar over"), text);
    await r.tenants.closeAll();
    const c = Counterpart.open({ dir, observer: true, timeZone: "UTC", now: () => r.clock.at });
    try {
      const shown = mindView(sourceOf(c)).journal.flatMap((d) => d.chapters.map((x) => ({ n: x.chapter, text: x.text, day: d.iso })));
      assert.deepEqual(shown.map((x) => [x.n, x.day]), [[2, second], [1, first]]);
    } finally {
      c.close();
    }
  });

  test("deleting the second one's summary leaves the first's; deleting the journal entry takes both", async () => {
    const r = await rig();
    const { session, episode, summary } = await overMidnight(r);
    await call(r, r.robin, "recall", { session, ids: [summary, episode] });
    const one = await call(r, r.robin, "delete_memory", { session, id: summary, now: true });
    assert.equal(one.isError, false, one.text);
    const read = (): Promise<{ first: number; body: string }> =>
      inStore(r, r.robin, (s) => {
        const st = s.counterpart.store;
        const denied = new Set(st.deniedIds());
        return { first: st.list({ type: "memory" }).filter((id) => !denied.has(id) && /I drew the kiln shelf late in/.test(st.row(id)?.body ?? "")).length, body: st.row(episode)?.body ?? "" };
      });
    const after = await read();
    assert.equal(after.first, 1);
    assert.ok(after.body.includes("Late on, Robin and I drew the kiln shelf."), after.body);
    const both = await call(r, r.robin, "delete_memory", { session, id: episode });
    assert.equal(both.out["reason"], "held", both.text);
    for (const id of [episode, `${episode}#1`, `${episode}#2`]) {
      const gone = await call(r, r.robin, "recall", { session, ids: [id] });
      assert.ok(!gone.text.includes("Late on") && !gone.text.includes("cedar over pine"), gone.text);
    }
  });
});

describe("a chat whose journal entry was deleted", () => {
  /** An entry with a title, a summary and words of its own, deleted in its chat. */
  async function deleted(r: Rig): Promise<{ session: string; episode: string }> {
    const session = await wake(r, r.robin);
    const one = await call(r, r.robin, "chapter", { session, title: "The kiln shelf", text: "Robin and I drew the kiln shelf in cedar.", summary: "Robin and I drew the kiln shelf together that day." });
    assert.equal(one.isError, false, one.text);
    const episode = String(one.out["episodeId"]);
    await call(r, r.robin, "recall", { session, ids: [episode] });
    const gone = await call(r, r.robin, "delete_memory", { session, id: episode });
    assert.equal(gone.out["reason"], "held", gone.text);
    return { session, episode };
  }
  const sweep = (r: Rig): Promise<number> => inStore(r, r.robin, (s) => sweepHeldRemovals(s.counterpart.store, { now: r.clock.at }).erased.length);
  const NEW = { text: "Robin glazed six blue bowls this time.", summary: "Robin glazed six blue bowls while we talked." };

  for (const [label, wait, erased] of [
    ["an hour on, still in its 24-hour hold", HOUR, 0],
    ["five hours on, still in its hold", 5 * HOUR, 0],
    ["26 hours on, erased", 26 * HOUR, 1],
    ["26 hours on, not yet swept", 26 * HOUR, null],
  ] as const) {
    test(`${label}: the chapter starts a new entry, today's, with nothing of the old one`, async () => {
      const r = await rig();
      const { session, episode } = await deleted(r);
      r.clock.at += wait;
      if (erased !== null) assert.equal(await sweep(r), erased);
      const out = await call(r, r.robin, "chapter", { session, ...NEW });
      assert.equal(out.isError, false, out.text);
      assert.deepEqual([out.out["chapter"], out.out["created"]], [1, true]);
      const fresh = String(out.out["episodeId"]);
      assert.notEqual(fresh, episode);
      const summary = String((out.out["summary"] as Record<string, unknown>)["memoryId"]);
      const kept = await inStore(r, r.robin, (s) => {
        const st = s.counterpart.store;
        return { rows: JSON.stringify([st.row(fresh), st.row(summary)]), state: String(st.getMeta(`self.episode.${session}`)), today: chaptersOn(st, st.today()).map((c) => c.id) };
      });
      for (const part of [out.text, kept.rows, kept.state]) assert.ok(!part.includes(episode) && !/kiln shelf|cedar/i.test(part), part);
      assert.ok(kept.today.includes(fresh));
      // The next one continues the new entry, and the write-up works too.
      assert.equal((await call(r, r.robin, "chapter", { session, text: "And then Robin washed the brushes." })).out["episodeId"], fresh);
      const end = await call(r, r.robin, "session_end", { session, memories: [{ content: "Robin washes brushes after glazing." }] });
      assert.equal(end.isError, false, end.text);
      // Swept late, the erase leaves the new entry alone.
      if (erased === null) {
        assert.equal(await sweep(r), 1);
        assert.match(await inStore(r, r.robin, (s) => s.counterpart.store.row(fresh)?.body ?? ""), /blue bowls/);
      }
    });
  }

  test("undone before the next chapter: that entry is continued, as if nothing was deleted", async () => {
    const r = await rig();
    const { session, episode } = await deleted(r);
    const back = await call(r, r.robin, "delete_memory", { session, id: episode, undo: true });
    assert.equal(back.isError, false, back.text);
    const out = await call(r, r.robin, "chapter", { session, ...NEW });
    assert.equal(out.out["episodeId"], episode, out.text);
    assert.match(await inStore(r, r.robin, (s) => s.counterpart.store.row(episode)?.body ?? ""), /in cedar[\s\S]*blue bowls/);
  });

  test("undone after a new entry was begun: the old one is back as it was, and the chat goes on in the new one", async () => {
    const r = await rig();
    const { session, episode } = await deleted(r);
    const fresh = String((await call(r, r.robin, "chapter", { session, ...NEW })).out["episodeId"]);
    assert.notEqual(fresh, episode);
    assert.equal((await call(r, r.robin, "delete_memory", { session, id: episode, undo: true })).isError, false);
    assert.equal((await call(r, r.robin, "chapter", { session, text: "And then Robin washed the brushes." })).out["episodeId"], fresh);
    const [old, now] = await inStore(r, r.robin, (s) => [episode, fresh].map((id) => s.counterpart.store.row(id)?.body ?? ""));
    assert.ok(/in cedar/.test(old!) && !/blue bowls|brushes/.test(old!), String(old));
    assert.ok(/blue bowls[\s\S]*brushes/.test(now!) && !/cedar/.test(now!), String(now));
  });
});

describe("what is counted", () => {
  test("refusals and most-recent filings, by tool and reason: no id, no text", async () => {
    const r = await rig();
    const first = await wake(r, r.robin);
    const second = await wake(r, r.robin);
    await call(r, r.robin, "chapter", { text: "Robin and I sorted the glazes." });
    await call(r, r.robin, "chapter", { text: "Robin and I sorted the glazes." });
    await call(r, r.robin, "remember", { text: "Robin's kiln runs on Sundays." });
    await call(r, r.robin, "remember", { session: "not-a-chat", text: "Robin's wheel is by the door." });
    for (const args of [{}, { session: "not-a-chat" }]) await call(r, r.robin, "status", args); // read-only: not counted
    await call(r, r.robin, "remember", { session: first, text: "Robin's apron is blue." });
    const { since, ...rest } = await counts(r, r.robin);
    assert.match(String(since), /^\d{4}-\d{2}-\d{2}$/);
    assert.deepEqual(rest, { "chapter session-ambiguous": 2, "remember most-recent": 1, "remember session-unknown": 1 });
    assert.ok(second.length > 0);
    assert.deepEqual(await counts(r, r.wren), {});
  });
});
