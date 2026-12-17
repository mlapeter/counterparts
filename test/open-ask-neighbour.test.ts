/**
 * AS1 (2026-12-09): an answer is offered the open ask it answers. A 12-07
 * memory ended "Ask how Miles's first ski day went."; the answer, saved
 * without `updates`, was shown three closer neighbours and not the ask, so the
 * ask stayed live and a sibling session asked again. The write-time neighbour
 * list now puts a same-subject memory that carries an open ask first, with a
 * plain line on it. Real path: `remember` and `session_end` through MCP.
 * Narrowed (POLISH 12-17, the 12-16 live read: 86% of flags were not
 * answers): only a `status: done` write is read as an answer (owner-said alone
 * no longer), and `session_end` entries carry no line.
 * Hermetic: every test makes its own temp store and removes it.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer, ToolResult } from "../src/adapters/mcp/index.js";
import { openStaticEmbedder } from "../src/adapters/claude-code/embed-client.js";
import { OPEN_ASK_DATED_NOTE, OPEN_ASK_NOTE } from "../src/core/reconsolidation.js";

const ENV = "COUNTERPARTS_DATA_DIR";

let dir: string;
let priorEnv: string | undefined;
const open: { close(): void }[] = [];

beforeEach(() => {
  priorEnv = process.env[ENV];
  dir = mkdtempSync(join(tmpdir(), "counterparts-open-ask-"));
  process.env[ENV] = dir;
});

afterEach(() => {
  for (const c of open.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  if (priorEnv === undefined) delete process.env[ENV];
  else process.env[ENV] = priorEnv;
  rmSync(dir, { recursive: true, force: true });
});

function server(session: string, opts: Partial<Parameters<typeof openServer>[0]> = {}): McpServer {
  const s = openServer({ dir, session, scope: "/scope/one", ...opts });
  open.push(s.counterpart);
  return s;
}

function body(r: ToolResult): Record<string, unknown> {
  return r.structuredContent;
}

async function remember(s: McpServer, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const out = body(await s.call("remember", args));
  expect(typeof out["id"]).toBe("string");
  return out;
}

/**
 * The incident's shape, from an EARLIER session: the ask is one line at the
 * end of a longer memory, and several closer memories on the same subject sit
 * beside it (each of which would outrank it on similarity alone).
 */
async function seed(): Promise<{ ask: string; unrelated: string }> {
  const s = server("sess_earlier");
  const store = s.counterpart.store;
  for (const d of ["2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07"]) store.advanceClock(d);
  const ask = (
    await remember(s, {
      title: "Miles ski school weekend",
      text:
        "Miles starts ski school this weekend with his class at the mountain. Mike packed his rental boots, goggles and the lift ticket on Friday night; the bus leaves the school at seven and comes back by four. Ask how Miles's first ski day went.",
      saidBy: "owner",
    })
  )["id"] as string;
  await remember(s, { title: "Miles first ski day nerves", text: "Miles was nervous about his first ski day and the ski lift." });
  await remember(s, { title: "Miles first ski day gear", text: "Miles's first ski day gear: helmet, goggles, rental skis from the ski shop." });
  await remember(s, { title: "Miles ski day friends", text: "Miles's friends Theo and Ana go on the ski day too, first ski day for all three." });
  const unrelated = (
    await remember(s, { title: "Dentist follow-up", text: "Mike's dentist appointment is booked. Ask whether the crown still hurts after the cleaning." })
  )["id"] as string;
  s.counterpart.close();
  open.splice(open.indexOf(s.counterpart), 1);
  return { ask, unrelated };
}

/** Write `before` in an earlier session (one id per key), then `write` from a later one; its neighbours. */
async function after(before: Record<string, Record<string, unknown>>, write: Record<string, unknown>): Promise<{ ids: Record<string, string>; out: Record<string, unknown>; flagged: string[] }> {
  const embedder = openStaticEmbedder();
  const s = server("sess_earlier", { embedder });
  for (const d of ["2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07"]) s.counterpart.store.advanceClock(d);
  const ids: Record<string, string> = {};
  for (const [k, a] of Object.entries(before)) ids[k] = (await remember(s, a))["id"] as string;
  s.counterpart.close();
  open.splice(0);
  const later = server("sess_later", { embedder });
  later.counterpart.store.advanceClock("2026-12-09");
  const out = await remember(later, write);
  const flagged = (((out["neighbours"] as Record<string, unknown>[] | undefined) ?? []).filter((n) => n["openAsk"] !== undefined)).map((n) => n["id"] as string);
  return { ids, out, flagged };
}

const ANSWER = {
  title: "Miles's first ski day",
  text: "Mike said Miles loved his first ski day: he fell a few times on the ski lift, then made it down the green run by lunch.",
  saidBy: "owner",
  status: "done",
};

describe("AS1: an answer is offered the open ask it answers", () => {
  test("remember: the ask is listed first, with the plain line, and the unrelated ask is not", async () => {
    const { ask, unrelated } = await seed();
    const s = server("sess_later");
    const out = await remember(s, ANSWER);
    const neighbours = out["neighbours"] as Record<string, unknown>[];
    expect(Array.isArray(neighbours)).toBe(true);
    expect(neighbours[0]?.["id"]).toBe(ask);
    expect(neighbours[0]?.["openAsk"]).toBe(OPEN_ASK_NOTE);
    expect(OPEN_ASK_NOTE).toContain("This looks like the answer to an open ask. If this answers it, close it: remember with only settle {");
    expect(neighbours.map((n) => n["id"])).not.toContain(unrelated);
    // Only the ask carries the line.
    expect(neighbours.slice(1).every((n) => n["openAsk"] === undefined)).toBe(true);
  });

  test("session_end: a done entry beside the ask lists it as a neighbour, with no open-ask line (POLISH 12-17, option c)", async () => {
    const { ask } = await seed();
    const s = server("sess_later");
    const r = body(await s.call("session_end", { memories: [{ title: ANSWER.title, content: ANSWER.text, saidBy: "owner", status: "done" }] }));
    const outcomes = r["outcomes"] as Record<string, unknown>[];
    expect(outcomes[0]?.["stored"]).toBe(true);
    const neighbours = (outcomes[0]?.["neighbours"] as Record<string, unknown>[] | undefined) ?? [];
    expect(neighbours.some((n) => n["openAsk"] !== undefined)).toBe(false);
    expect(JSON.stringify(r)).not.toContain(OPEN_ASK_NOTE);
    // The same entry through remember is flagged: the cut is session_end's alone.
    const out = await remember(s, { ...ANSWER, title: "Miles's first ski day, again", text: `${ANSWER.text} Mike said it twice.` });
    const again = (out["neighbours"] as Record<string, unknown>[] | undefined) ?? [];
    expect(again[0]?.["id"]).toBe(ask);
    expect(again[0]?.["openAsk"]).toBe(OPEN_ASK_NOTE);
  });

  test("remember: an owner-said write without done is not told it answers the ask (POLISH 12-17, option a)", async () => {
    const { ask } = await seed();
    const s = server("sess_later");
    const { status: _done, ...ownerSaid } = ANSWER;
    void _done;
    const out = await remember(s, ownerSaid);
    const neighbours = (out["neighbours"] as Record<string, unknown>[] | undefined) ?? [];
    expect(neighbours.some((n) => n["openAsk"] !== undefined)).toBe(false);
    expect(JSON.stringify(out)).not.toContain(OPEN_ASK_NOTE);
    // The control: the same write with done is flagged, the ask first.
    const done = await remember(s, { ...ANSWER, title: "Miles's first ski day, done", text: `${ANSWER.text} Asked and answered.` });
    const flagged = (done["neighbours"] as Record<string, unknown>[] | undefined) ?? [];
    expect(flagged[0]?.["id"]).toBe(ask);
    expect(flagged[0]?.["openAsk"]).toBe(OPEN_ASK_NOTE);
  });

  test("followed through MCP, the close holds: a later write on the subject is not offered the ask again", async () => {
    const { ask } = await seed();
    const s = server("sess_later");
    const answer = (await remember(s, ANSWER))["id"] as string;
    // The route the line names: the answer is already stored, so settle alone.
    const settled = body(await s.call("remember", { settle: { holds: answer, over: ask, how: "changed", why: "answered" } }));
    expect((settled["settle"] as Record<string, unknown>)["ok"]).toBe(true);
    const later = await remember(s, { title: "Miles ski day photos", text: "Mike shared photos of Miles's first ski day on the green run.", status: "done" });
    const neighbours = (later["neighbours"] as Record<string, unknown>[] | undefined) ?? [];
    expect(neighbours.some((n) => n["openAsk"] !== undefined)).toBe(false);
  });

  test("followed by updates (with unresolved: false, or status: done), the close holds too", async () => {
    for (const close of [{ unresolved: false }, { status: "done" }]) {
      const { ask } = await seed();
      const s = server("sess_later");
      const out = await remember(s, { ...ANSWER, updates: ask, ...close });
      expect(((out["neighbours"] as Record<string, unknown>[] | undefined) ?? []).some((n) => n["openAsk"] !== undefined)).toBe(false);
      const later = await remember(s, { title: "Miles ski day photos", text: "Mike shared photos of Miles's first ski day on the green run.", status: "done" });
      const neighbours = (later["neighbours"] as Record<string, unknown>[] | undefined) ?? [];
      expect(neighbours.some((n) => n["openAsk"] !== undefined)).toBe(false);
      s.counterpart.close();
      open.splice(0);
      rmSync(dir, { recursive: true, force: true });
      dir = mkdtempSync(join(tmpdir(), "counterparts-open-ask-"));
      process.env[ENV] = dir;
    }
  });

  for (const [name, fields] of [
    ["status: asked", { status: "asked" }],
    ["status: planned", { status: "planned" }],
    ["unresolved: true", { unresolved: true }],
  ] as const) {
    test(`an ask carried by ${name} alone (no "Ask" sentence) is offered first`, async () => {
      const s = server("sess_earlier");
      for (const d of ["2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07"]) s.counterpart.store.advanceClock(d);
      const ask = (await remember(s, { title: "Miles first ski day: how it went", text: "Find out from Mike how Miles's first ski day went.", ...fields }))["id"] as string;
      await remember(s, { title: "Miles first ski day nerves", text: "Miles was nervous about his first ski day and the ski lift." });
      await remember(s, { title: "Miles first ski day gear", text: "Miles's first ski day gear: helmet, goggles, rental skis from the ski shop." });
      await remember(s, { title: "Miles ski day friends", text: "Miles's friends Theo and Ana go on the ski day too, first ski day for all three." });
      s.counterpart.close();
      open.splice(0);
      const later = server("sess_later");
      const neighbours = (await remember(later, ANSWER))["neighbours"] as Record<string, unknown>[];
      expect(neighbours[0]?.["id"]).toBe(ask);
      expect(neighbours[0]?.["openAsk"]).toBe(OPEN_ASK_NOTE);
    });
  }

  test("a long memory whose only tie to the answer is its \"Ask …\" sentence is still offered", async () => {
    const s = server("sess_earlier");
    for (const d of ["2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07"]) s.counterpart.store.advanceClock(d);
    const ask = (
      await remember(s, {
        title: "Saturday errands and the week ahead",
        text:
          "Saturday: Mike picked up the dry cleaning, returned the library books, bought groceries for the week (oat milk, apples, rice, coffee beans), took the recycling to the depot, booked the car service for Tuesday morning, called the plumber about the kitchen tap, paid the electricity bill, and planned dinners through Wednesday. Ask how Miles's first ski day went.",
      })
    )["id"] as string;
    s.counterpart.close();
    open.splice(0);
    const later = server("sess_later");
    const neighbours = ((await remember(later, ANSWER))["neighbours"] as Record<string, unknown>[] | undefined) ?? [];
    expect(neighbours[0]?.["id"]).toBe(ask);
    expect(neighbours[0]?.["openAsk"]).toBe(OPEN_ASK_NOTE);
  });

  test("a protected memory is never offered as an open ask (its settle would be refused)", async () => {
    const { ask } = await seed();
    const s = server("sess_later");
    s.counterpart.store.updatePhysics(ask, { protected: true });
    const neighbours = ((await remember(s, ANSWER))["neighbours"] as Record<string, unknown>[] | undefined) ?? [];
    expect(neighbours.some((n) => n["openAsk"] !== undefined)).toBe(false);
  });

  test("a write that is itself an ask is not told it answers one", async () => {
    const { ask } = await seed();
    const s = server("sess_later");
    const out = await remember(s, { title: "Miles ski day again", text: "Ask Miles whether he wants a second ski day after his first ski day.", status: "asked" });
    const neighbours = (out["neighbours"] as Record<string, unknown>[] | undefined) ?? [];
    expect(neighbours.some((n) => n["openAsk"] !== undefined)).toBe(false);
    void ask;
  });
});

describe("AS1 fix round: what is not an answer, and what is not an open ask", () => {
  test("a progress note on a plan is not told it answers the plan", async () => {
    const { ids, out, flagged } = await after(
      { plan: { title: "Counterparts 0.4.5 release", text: "Counterparts 0.4.5 release planned for Thursday, after PR #909 merges; Mike publishes to npm.", status: "planned" } },
      { title: "PR #909 merged", text: "PR #909 merged; the 0.4.5 release notes are drafted and the release is still Thursday." },
    );
    expect(((out["neighbours"] as Record<string, unknown>[] | undefined) ?? []).map((n) => n["id"])).toContain(ids["plan"]);
    expect(flagged).toEqual([]);
  });

  test("a progress note on a waiting item is not told it answers it", async () => {
    const { ids, out, flagged } = await after(
      { wait: { title: "Waiting on Railway support", text: "Waiting on Railway support about the hosted outage on 12-06; they have not replied yet.", unresolved: true } },
      { title: "Railway support replied", text: "Railway support replied about the hosted outage asking for deploy logs; we sent them and wait again." },
    );
    expect(((out["neighbours"] as Record<string, unknown>[] | undefined) ?? []).map((n) => n["id"])).toContain(ids["wait"]);
    expect(flagged).toEqual([]);
  });

  test("a standing rule with \"ask … before\" in it is not an open ask, even beside an owner-said write", async () => {
    const { ids, out, flagged } = await after(
      { rule: { title: "Release rule", text: "Release rule: ask Mike before any npm publish; he runs the publish with his login.", saidBy: "owner" } },
      { title: "Publish flow", text: "Mike ran npm publish for 0.4.4 himself with his login, as usual.", saidBy: "owner", status: "done" },
    );
    expect(((out["neighbours"] as Record<string, unknown>[] | undefined) ?? []).map((n) => n["id"])).toContain(ids["rule"]);
    expect(flagged).toEqual([]);
  });

  test("when the real ask is taken as the slot, another ask on the subject is not flagged in its place", async () => {
    const { ids, out, flagged } = await after(
      {
        ski: { title: "Miles ski school weekend", text: "Miles starts ski school this weekend with his class. The bus leaves the school at seven and comes back by four. Ask how Miles's first ski day went.", saidBy: "owner" },
        season: { title: "Ski school for the whole season?", text: "Ask Mike whether Miles should do ski school for the whole season.", status: "asked" },
      },
      { title: "Ski school all season", text: "Mike decided Miles does ski school for the whole season.", saidBy: "owner", status: "done" },
    );
    const slot = out["slot"] as Record<string, unknown> | undefined;
    if (slot !== undefined) expect(slot["over"]).toBe(ids["season"]);
    expect(flagged.filter((id) => id !== ids["season"])).toEqual([]);
  });

  test("a closed row that still has an \"Ask …\" sentence is not offered", async () => {
    const s = server("sess_earlier");
    for (const d of ["2026-12-04", "2026-12-05"]) s.counterpart.store.advanceClock(d);
    const night = (await remember(s, { title: "Ski day thread", text: "Miles's first ski day is Saturday. Ask how Miles's first ski day went.", unresolved: true }))["id"] as string;
    s.counterpart.store.revise(night, { meta: { unresolved: false, threadClosedBy: { by: "night", day: 1 } }, reason: "thread-closed" });
    const done = (await remember(s, { title: "Ski day asked", text: "Asked Mike about Miles's first ski day. Ask how Miles's first ski day went next time too.", status: "done" }))["id"] as string;
    s.counterpart.close();
    open.splice(0);
    const later = server("sess_later");
    later.counterpart.store.advanceClock("2026-12-09");
    const out = await remember(later, ANSWER);
    const neighbours = (out["neighbours"] as Record<string, unknown>[] | undefined) ?? [];
    expect(neighbours.map((n) => n["id"])).toEqual(expect.arrayContaining([night, done]));
    expect(neighbours.some((n) => n["openAsk"] !== undefined)).toBe(false);
  });

  test("at most one neighbour is flagged", async () => {
    const { ids, out, flagged } = await after(
      {
        a: { title: "Miles first ski day", text: "Ask how Miles's first ski day went.", status: "asked" },
        b: { title: "Miles first ski day, again", text: "Find out how Miles's first ski day went on the green run.", unresolved: true },
        c: { title: "Miles ski day question", text: "Ask Mike whether Miles liked his first ski day and the green run.", status: "asked" },
      },
      ANSWER,
    );
    const listed = ((out["neighbours"] as Record<string, unknown>[] | undefined) ?? []).map((n) => n["id"]);
    // Two or more open asks listed (one may be taken as the slot), one flagged, and first.
    expect(listed.filter((id) => [ids["a"], ids["b"], ids["c"]].includes(id as string)).length).toBeGreaterThanOrEqual(2);
    expect(flagged.length).toBe(1);
    expect(listed[0]).toBe(flagged[0]);
  });

  test("a one-off dated ask gets the dated line, and closed as it says, it is closed", async () => {
    const { ids, out } = await after(
      { dated: { title: "Miles first ski day", text: "Ask how Miles's first ski day went.", status: "asked", eventDate: "2026-12-08" } },
      ANSWER,
    );
    const first = (out["neighbours"] as Record<string, unknown>[])[0];
    expect(first?.["id"]).toBe(ids["dated"]);
    expect(first?.["openAsk"]).toBe(OPEN_ASK_DATED_NOTE);
    expect(OPEN_ASK_DATED_NOTE).not.toContain("eventDate");
    const s = server("sess_close");
    await remember(s, { text: "Asked and answered: Miles loved his first ski day.", updates: ids["dated"], status: "done", saidBy: "owner" });
    expect(s.counterpart.store.row(ids["dated"] as string)?.event_date ?? null).toBeNull();
    const later = await remember(s, { title: "Miles ski day photos", text: "Mike shared photos of Miles's first ski day on the green run.", saidBy: "owner", status: "done" });
    expect(((later["neighbours"] as Record<string, unknown>[] | undefined) ?? []).some((n) => n["openAsk"] !== undefined)).toBe(false);
  });

  test("a repeating dated ask closed as the dated line says still comes round next week", async () => {
    const { ids, out } = await after(
      { weekly: { title: "Weekly backup check", text: "Ask Mike whether the weekly hosted backup ran.", status: "asked", eventDate: "2026-12-08", recurring: "weekly" } },
      { title: "Backup ran", text: "Mike said the weekly hosted backup ran fine.", saidBy: "owner", status: "done" },
    );
    const first = (out["neighbours"] as Record<string, unknown>[])[0];
    expect(first?.["id"]).toBe(ids["weekly"]);
    expect(first?.["openAsk"]).toBe(OPEN_ASK_DATED_NOTE);
    // The door's clock pinned to noon of 12-09, local, in the 12-08 occurrence's week: the done's day comes from the
    // server's clock, and from wall-clock 12-12 on (Kiritimati first) it would close the 12-15 occurrence early instead.
    const s = server("sess_close", { now: () => new Date(2026, 11, 9, 12).getTime() });
    await remember(s, { text: "Answered: the weekly hosted backup ran fine.", updates: ids["weekly"], status: "done", saidBy: "owner" });
    const next = s.counterpart.prospective.doneOccurrence(ids["weekly"] as string, "2026-12-15");
    expect(next?.occurrence).toBe("2026-12-15");
    expect(next?.closed).toBe(false);
  });

  test("a thread the night closed and then reopened is an open ask again", async () => {
    const s = server("sess_earlier");
    for (const d of ["2026-12-04", "2026-12-05"]) s.counterpart.store.advanceClock(d);
    const id = (await remember(s, { title: "Ski day waiting", text: "Waiting to hear how Miles's first ski day went.", unresolved: true }))["id"] as string;
    s.counterpart.store.revise(id, { meta: { unresolved: false, threadClosedBy: { by: "night", day: 1 } }, reason: "thread-closed" });
    s.counterpart.store.revise(id, { meta: { unresolved: true, threadReopenedBy: { by: "night", day: 2 }, threadClosedBy: null }, reason: "thread-reopened" });
    s.counterpart.close();
    open.splice(0);
    const later = server("sess_later");
    later.counterpart.store.advanceClock("2026-12-09");
    const neighbours = (await remember(later, ANSWER))["neighbours"] as Record<string, unknown>[];
    expect(neighbours[0]?.["id"]).toBe(id);
    expect(neighbours[0]?.["openAsk"]).toBe(OPEN_ASK_NOTE);
  });

  test("a 16-memory store, 16 writes (the review's probe): no wrong flags", async () => {
    const embedder = openStaticEmbedder();
    const seedRows: [string, Record<string, unknown>][] = [
      ["A_ski_ask", { title: "Miles ski school weekend", text: "Miles starts ski school this weekend with his class. The bus leaves the school at seven and comes back by four. Ask how Miles's first ski day went.", saidBy: "owner" }],
      ["A_season_asked", { title: "Ski school for the whole season?", text: "Ask Mike whether Miles should do ski school for the whole season.", status: "asked" }],
      ["P_paint", { title: "Repaint Miles's bedroom", text: "Mike plans to repaint Miles's bedroom blue in January, after the holidays.", status: "planned" }],
      ["P_release", { title: "Counterparts 0.4.5 release", text: "Counterparts 0.4.5 release planned for Thursday, after PR #909 merges; Mike publishes to npm.", status: "planned" }],
      ["P_dentist", { title: "Miles dentist checkup", text: "Miles has a dentist checkup on 12-15 at 3pm with Dr. Lee.", status: "planned", eventDate: "2026-12-15" }],
      ["P_backup", { title: "Hosted database backup drill", text: "Run the hosted database backup restore drill on Railway next week.", status: "planned" }],
      ["U_railway", { title: "Waiting on Railway support", text: "Waiting on Railway support about the hosted outage on 12-06; they have not replied yet.", unresolved: true }],
      ["U_letta", { title: "Letta and FrontierMemory", text: "Undecided whether to put the FrontierMemory score on our own page if Letta stays silent.", unresolved: true }],
      ["U_funnel", { title: "Hosted signup funnel drop", text: "Hosted signups drop at the passphrase step; the cause is still unknown.", unresolved: true }],
      ["R_questions", { title: "Mike's question preference", text: "Mike prefers short answers in chat. Ask one question at a time, never a list of needs.", saidBy: "owner" }],
      ["R_publish", { title: "Release rule", text: "Release rule: ask Mike before any npm publish; he runs the publish with his login.", saidBy: "owner" }],
      ["F_miles_school", { title: "Miles's school", text: "Miles is in second grade at Lincoln school; his teacher is Ms. Park." }],
      ["F_miles_ski", { title: "Miles likes skiing", text: "Miles loves skiing and wants to ski every weekend this winter." }],
      ["F_044", { title: "Counterparts 0.4.4 released", text: "Counterparts 0.4.4 was published to npm on 12-03 with the hosted fixes.", status: "done" }],
      ["F_railway", { title: "Hosted runs on Railway", text: "The hosted Counterparts server runs on Railway with a Postgres database and nightly backups." }],
      ["F_letta", { title: "Letta contact", text: "We wrote to Letta about FrontierMemory on 12-04, friendly, no score shared." }],
    ];
    // Each write may be flagged only with these (a dated plan moved is allowed, not required).
    const writes: [string[], Record<string, unknown>][] = [
      [[], { title: "Miles lost a tooth", text: "Miles lost his first tooth tonight; Mike put it under the pillow." }],
      [[], { title: "Paint samples", text: "Mike bought three blue paint samples for Miles's bedroom." }],
      [[], { title: "PR #909 merged", text: "PR #909 merged; the 0.4.5 release notes are drafted and the release is still Thursday." }],
      [[], { title: "Railway support replied", text: "Railway support replied about the hosted outage asking for deploy logs; we sent them and wait again." }],
      [["A_ski_ask"], { title: "Miles's first ski day", text: "Mike said Miles loved his first ski day; he fell a few times then made it down the green run.", saidBy: "owner", status: "done" }],
      [["A_season_asked"], { title: "Ski school all season", text: "Mike decided Miles does ski school for the whole season.", saidBy: "owner", status: "done" }],
      [["P_dentist"], { title: "Dentist moved", text: "Miles's dentist checkup with Dr. Lee moved to 12-18." }],
      [[], { title: "Fewer questions", text: "Mike asked again for fewer questions in briefs: one question at a time in chat.", saidBy: "owner" }],
      [[], { title: "Funnel today", text: "Hosted signups today: four, two stopped at the passphrase step again." }],
      [["P_release"], { title: "0.4.5 published", text: "Counterparts 0.4.5 was published to npm by Mike.", status: "done" }],
      [[], { title: "Ski bus next week", text: "The ski school bus leaves the school at seven again next Saturday for Miles's class." }],
      [[], { title: "Hallway painted", text: "Mike repainted the hallway blue this weekend; Miles helped." }],
      [[], { title: "Letta thinking", text: "Talked about Letta and FrontierMemory again; still no reply from Letta." }],
      [[], { title: "Backup drill date", text: "The hosted database backup drill on Railway is set for Tuesday." }],
      [[], { title: "Ms. Park note", text: "Ms. Park sent a note: Miles is doing well in second grade at school." }],
      [[], { title: "Publish flow", text: "Mike ran npm publish for 0.4.4 himself with his login, as usual." }],
    ];
    const names = new Map<string, string>();
    const s = server("sess_seed", { embedder });
    for (const d of ["2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07"]) s.counterpart.store.advanceClock(d);
    for (const [k, a] of seedRows) names.set((await remember(s, a))["id"] as string, k);
    s.counterpart.close();
    open.splice(0);
    const wrong: string[] = [];
    let right = 0;
    let i = 0;
    for (const [allowed, a] of writes) {
      const w = server(`sess_w${i++}`, { embedder });
      w.counterpart.store.advanceClock("2026-12-09");
      const out = await remember(w, a);
      names.set(out["id"] as string, `W${i}`);
      for (const n of (out["neighbours"] as Record<string, unknown>[] | undefined) ?? []) {
        if (n["openAsk"] === undefined) continue;
        const k = names.get(n["id"] as string) ?? "?";
        if (allowed.includes(k)) right += 1;
        else wrong.push(`W${i}:${k}`);
      }
      w.counterpart.close();
      open.splice(0);
    }
    expect(wrong).toEqual([]);
    expect(right).toBeGreaterThanOrEqual(1);
  });
});
