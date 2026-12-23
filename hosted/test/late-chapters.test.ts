/**
 * LATE CHAPTERS (2026-12-23): coming back to a claude.ai or ChatGPT chat after more than four quiet hours. Through the
 * hosted server's real /mcp socket, two accounts on one server, the stores' clock moved and never waited:
 *   - a chat that names its own id is served after 5 hours and after 2 days, and its record is awake again; past a
 *     week it is told so, and to call `wake`;
 *   - a chapter or session_end naming none is filed only when one chat could be meant; otherwise it asks for the id,
 *     writes nothing and names no other chat;
 *   - another account's id reads exactly as an unknown one, and that account is untouched;
 *   - a chapter the morning after a night: headed the day it was written, and the night isn't owed again;
 *   - refusals and most-recent filings are counted by tool and reason, and nothing else.
 * Hermetic: a temp root per test; a stub spawner; invented people and words.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import type { McpServer } from "../../src/adapters/mcp/server.js";
import { listSessions, readSession } from "../../src/adapters/sessions.js";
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

async function rig(): Promise<Rig> {
  const clock = { at: noon() };
  const tenants = new Tenants({ root: join(tmp.root, "tenants"), embedder: null, spawner: () => ({ pid: 4242 }), storeClock: () => clock.at });
  closers.push(() => tenants.closeAll());
  const byToken = new Map<string, Caller>();
  const account = (personId: string): Account => {
    const token = randomBytes(24).toString("base64url");
    const caller: Caller = { personId, storeId: storeId(), timeZone: "UTC" };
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

describe("a chapter or session_end that names no chat", () => {
  const nameless: readonly (readonly [string, Record<string, unknown>])[] = [
    ["chapter", { text: "Robin and I sorted the glazes." }],
    ["session_end", { memories: [{ content: "Robin keeps the green glaze apart." }], handoff: "label the glazes" }],
  ];

  test("one live chat and no other: filed there, and says so, as before", async () => {
    const r = await rig();
    const only = await wake(r, r.robin);
    for (const [name, args] of nameless) {
      const out = await call(r, r.robin, name, args);
      assert.equal(out.isError, false, out.text);
      assert.equal(out.out["boundTo"], only, name);
      assert.equal(out.out["boundBy"], "most-recent", name);
    }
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
      for (const [name, args] of nameless) {
        const out = await call(r, r.robin, name, args);
        assert.equal(out.isError, true, `${name}: ${out.text}`);
        assert.equal(out.out["reason"], "session-ambiguous", name);
        assert.match(String(out.out["detail"]), /the id `wake` returned/);
        assert.match(String(out.out["detail"]), /Nothing was saved/);
        assert.ok(!out.text.includes(first) && !out.text.includes(second), out.text);
        assert.doesNotMatch(out.text, /claude/i);
      }
      assert.deepEqual(await journal(r, r.robin), []);
      assert.equal(await inStore(r, r.robin, (s) => s.counterpart.store.list({ type: "memory" }).filter((id) => /glaze/.test(s.counterpart.store.row(id)?.body ?? "")).length), 0);
      for (const [name, args] of nameless) assert.equal((await call(r, r.robin, name, { session: first, ...args })).isError, false, name);
      assert.deepEqual((await journal(r, r.robin)).map((e) => e.session), [first]);
    });
  }

  test("the only chat, gone quiet: asked for its id too", async () => {
    const r = await rig();
    const only = await wake(r, r.robin);
    r.clock.at += 5 * HOUR;
    const out = await call(r, r.robin, "chapter", { text: "Robin and I sorted the glazes." });
    assert.equal(out.out["reason"], "session-ambiguous", out.text);
    assert.equal((await call(r, r.robin, "chapter", { session: only, text: "Robin and I sorted the glazes." })).isError, false);
  });

  test("an ordinary save that names none is still kept, under the most recent chat, and says so", async () => {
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

  test("a chat with a chapter from yesterday continues that one, as it does inside four hours; last night isn't owed again", async () => {
    // What a chat host does today (no Stop ask opens a second chapter there). Pinned so a change to it is on purpose.
    const r = await rig();
    const { evening, yesterday, today } = await eveningThenNight(r, true);
    const before = await nightState(r, yesterday);
    const out = await call(r, r.robin, "chapter", { session: evening, text: "And this morning Robin ordered a new shelf." });
    assert.equal(out.isError, false, out.text);
    const days = await inStore(r, r.robin, (s) => ({ yesterday: chaptersOn(s.counterpart.store, yesterday).length, today: chaptersOn(s.counterpart.store, today).length }));
    assert.deepEqual(days, { yesterday: 1, today: 0 });
    assert.deepEqual(await nightState(r, yesterday), before);
    assert.ok(!(await call(r, r.robin, "wake", {})).text.includes("Last night's sorting is due"));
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
