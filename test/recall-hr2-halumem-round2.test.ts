/**
 * HR2 (2026-12-10, from the OM10 HaluMem loss read and its review): recall's
 * time windows, round 2. Through the MCP `recall` door (facts mode, the only
 * reader of `readTimeAsk`), each with a plain, no-benchmark question:
 *
 *   A2. an open end ("after D", "since D"): the before-block keeps TW1's picks
 *       and adds what lies nearest the edge, by a blend of match and nearness;
 *   P-B. inside "as of D": of comparable matches, the one nearest D leads (order only);
 *   P-D. a stated date inside an event phrase is the time; "from D, YYYY, to D, YYYY" is a range;
 *   P-E. a stated time before anything remembered says so and shows the best few after it.
 *
 * Guards beside each: a one-day or stated window keeps TW1's block, a much
 * stronger old match still leads, a question that is only time stays empty.
 *
 * Hermetic: every test makes its own temp store and removes it.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { factsRecall, renderFactsShown } from "../src/adapters/mcp/facts.js";
import type { FactsResult } from "../src/adapters/mcp/facts.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import type { ToolResult } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import { readTimeAsk } from "../src/core/recall/index.js";
import { RECALL_RESULT_CHARS } from "../src/adapters/mcp/deliberate.js";
import { findable } from "./store-fixture.js";

const ZONE = "America/Los_Angeles";
/** 2026-10-03, 15:00 local (a Saturday). */
const NOW = Date.parse("2026-10-03T22:00:00Z");
const SESSION = "aaaaaaaa-1111-2222-3333-444444444444";
const clock = { now: NOW, zone: ZONE };

let dir: string;
const open: Counterpart[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-hr2-"));
});

afterEach(() => {
  for (const c of open.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(dir, { recursive: true, force: true });
});

function brain(): Counterpart {
  const c = Counterpart.open({ dir: join(dir, "store"), now: () => NOW, timeZone: ZONE });
  findable(c.store);
  open.push(c);
  return c;
}

const FILLER = [
  "Ran the morning loop around the reservoir before breakfast.",
  "The tax filing deadline moved to October this year.",
  "The garage door opener needs a new battery soon.",
  "The neighbour's cat sits on the fence every evening.",
  "The library closes early on Sundays now.",
];

function seed(c: Counterpart): void {
  for (const body of FILLER) c.store.put({ type: "memory", kind: "fact", body });
}

function server(c: Counterpart): McpServer {
  return new McpServer({ counterpart: c, session: SESSION, scope: "/scope/one", registryDir: join(dir, "store"), now: () => NOW });
}

async function facts(s: McpServer, question: string): Promise<{ answer: string; ids: string[] }> {
  const r: ToolResult = await s.call("recall", { question, mode: "facts" });
  const b = r.structuredContent;
  return { answer: String(b["answer"]), ids: (b["ids"] as string[] | undefined) ?? [] };
}

const timeLine = (answer: string): string => answer.split("\n").find((l) => l.startsWith("time:")) ?? "";

/** The ids of the numbered results, in order: not the before-block's or the title tail's. */
const results = (answer: string): string[] =>
  (answer.split(/\nnext \d+, titles only/)[0] ?? "")
    .split("\n")
    .filter((l) => /^\d+\. /.test(l))
    .map((l) => /· (mem_[0-9a-f]+|epi_[0-9a-f]+)/.exec(l)?.[1] ?? "");

/** The ids of the before-block (`- ` lines), in order. */
const block = (answer: string): string[] =>
  answer
    .split("\n")
    .filter((l) => l.startsWith("- "))
    .map((l) => /· (mem_[0-9a-f]+|epi_[0-9a-f]+)/.exec(l)?.[1] ?? "");

/**
 * A store for the open-end cases: three matches inside "after 09-10", all on
 * 09-20; before it, one old stated preference that outscores them (TW1's
 * pick), three old weaker ones, and what was said on the edge day itself,
 * which matches a little less than the window's third best (so TW1's bar kept
 * it out).
 */
function edgeStore(): { s: McpServer; old: string; edge: string; weaker: string[]; inside: string[] } {
  const c = brain();
  seed(c);
  const put = (body: string, occurredOn: string): string => c.store.put({ type: "memory", kind: "fact", body, occurredOn });
  const inside = [
    put("Zqmia zqgift zqwish: a zqpottery class voucher.", "2026-09-20"),
    put("Zqmia zqgift zqwish: zqpottery glaze paints.", "2026-09-20"),
    put("Zqmia zqgift zqwish: a zqpottery apron.", "2026-09-20"),
  ];
  const old = put("Zqmia zqgift zqpottery zqhiking: anything for the trail or the wheel, she said.", "2024-05-01");
  const weaker = [
    put("Zqmia went zqhiking in the hills over the 2024 holidays.", "2024-12-20"),
    put("Zqmia zqhiking trip to the coast, early 2025.", "2025-02-14"),
    put("Zqmia zqhiking with her sister last spring.", "2025-04-02"),
  ];
  const edge = put("Zqmia said on moving day that a zqgift for zqhiking, new boots, is what she wants next.", "2026-09-10");
  return { s: server(c), old, edge, weaker, inside };
}

const ASK = "What zqgift might Zqmia enjoy for zqpottery or zqhiking";

describe("A2. an open end: the before-block keeps TW1's picks and adds what lies nearest the edge", () => {
  test("through the tool: \"after Sep 10\" shows what was said on the 10th, and the old stated preference stays first", async () => {
    const { s, old, edge, weaker, inside } = edgeStore();
    const got = await facts(s, `${ASK} after Sep 10, 2026?`);
    expect(timeLine(got.answer)).toContain("after Sep 10, 2026 → 09-11 onward");
    expect(results(got.answer).sort()).toEqual([...inside].sort());
    const b = block(got.answer);
    // On master the block was the old preference alone: the 10th's matched less than the window's third best.
    expect(b[0]).toBe(old);
    expect(b).toContain(edge);
    expect(b.length).toBe(5);
    // Nearer the edge first among those added: the 10th before the older, weaker wishes.
    for (const w of weaker) expect(b.indexOf(edge)).toBeLessThan(b.indexOf(w));
    expect(got.answer).toContain("outside the window, from before it (the best 5 of 5; not in the time asked):");
    // Shown with its words, so it is in the answer's ids.
    expect(got.ids).toContain(edge);
  });

  test("through the tool: \"since Sep 11\" reads the same edge", async () => {
    const { s, edge, old } = edgeStore();
    const got = await facts(s, `${ASK} since Sep 11, 2026?`);
    expect(timeLine(got.answer)).toContain("since Sep 11, 2026 → 09-11..10-03");
    const b = block(got.answer);
    expect(b[0]).toBe(old);
    expect(b).toContain(edge);
  });

  test("guard: a one-day window keeps TW1's block (the old preference alone)", async () => {
    const { s, old } = edgeStore();
    const got = await facts(s, `${ASK} on Sep 20, 2026?`);
    expect(timeLine(got.answer)).toContain("Sep 20, 2026 → 09-20");
    expect(block(got.answer)).toEqual([old]);
  });

  test("guard: a stated range keeps TW1's block too", async () => {
    const { s, old } = edgeStore();
    const got = await facts(s, `${ASK} between Sep 14 and Sep 26, 2026?`);
    expect(timeLine(got.answer)).toContain("09-14..09-26");
    expect(block(got.answer)).toEqual([old]);
  });
});

test("A2, room: what the open end adds never steps a result back from 700 when the answer fits without it (review of #987, after LC1)", () => {
  const c = brain();
  seed(c);
  const long = (tag: string, i: number): string => Array.from({ length: 80 }, (_, k) => `${tag}${String(i)}w${String(k)}`).join(" ");
  // Ten results inside "after 6/1", each about 600 characters: whole at 700, cut at 300.
  for (let i = 0; i < 10; i++) c.store.put({ type: "memory", kind: "fact", body: `Zqoak zqacorn ${long("in", i)}`, occurredOn: "2026-07-01" });
  // TW1's picks (they outscore the window's third best) and the edge's (weaker, near the edge), long too.
  for (let i = 0; i < 3; i++) c.store.put({ type: "memory", kind: "fact", body: `Zqoak zqacorn zqbark ${long("old", i)}`, occurredOn: "2025-01-01" });
  for (let i = 0; i < 2; i++) c.store.put({ type: "memory", kind: "fact", body: `Zqbark ${long("edge", i)}`, occurredOn: "2026-05-31" });
  const r = factsRecall({ counterpart: c, sessionId: SESSION, vector: null, semantic: "embedder-off" }, "zqoak zqacorn zqbark after 6/1/2026");
  const items = r.fromBefore?.items ?? [];
  expect(items.length).toBe(5);
  expect(items.filter((m) => m.edge === true).length).toBe(2);
  const without = (x: FactsResult): FactsResult => ({ ...x, fromBefore: { ...(x.fromBefore as NonNullable<FactsResult["fromBefore"]>), items: items.filter((m) => m.edge !== true) } });
  const whole = (text: string, x: FactsResult): boolean[] => x.memories.map((m) => text.includes(m.body));
  let dropped = false;
  // Lengthen the results step by step: the results read the same with or without what the open end added.
  for (let n = 0; n <= 1_500; n += 25) {
    const padded: FactsResult = { ...r, memories: r.memories.map((m) => ({ ...m, line: `${m.line}${"p".repeat(n)}` })) };
    const shown = renderFactsShown(padded);
    const base = renderFactsShown(without(padded));
    expect(shown.text.length).toBeLessThanOrEqual(RECALL_RESULT_CHARS);
    expect(whole(shown.text, padded)).toEqual(whole(base.text, padded));
    // What the text shows is what the ids carry.
    for (const m of items) expect(shown.fromBeforeIds.includes(m.id)).toBe(shown.text.includes(m.id));
    if (shown.fromBeforeIds.length === 3 && base.fromBeforeIds.length === 3) dropped = true;
  }
  // Some length dropped the added two and kept TW1's three at 700.
  expect(dropped).toBe(true);
  // Shown, the added ones are at 300: never their whole 600 characters.
  const first = renderFactsShown(r);
  for (const m of items.filter((x) => x.edge === true)) expect(first.text.includes(m.body)).toBe(false);
});

describe("P-B. inside \"as of D\", the nearest comparable match leads", () => {
  test("through the tool: of two near-equal matches, the one nearer D leads; the older follows", async () => {
    const c = brain();
    seed(c);
    // The older is a hair stronger (a shorter body ranks higher within the word); the newer is nearer D.
    const older = c.store.put({ type: "memory", kind: "fact", body: "Zqraj zqjob: teacher.", occurredOn: "2026-03-01" });
    const newer = c.store.put({ type: "memory", kind: "fact", body: "Zqraj zqjob changed: he now flies as a regional pilot.", occurredOn: "2026-09-28" });
    const later = c.store.put({ type: "memory", kind: "fact", body: "Zqraj zqjob: chief pilot from October on.", occurredOn: "2026-10-02" });
    const s = server(c);
    const got = await facts(s, "What is Zqraj's zqjob as of Sep 30, 2026?");
    expect(timeLine(got.answer)).toContain("as of Sep 30, 2026 → through 09-30");
    // On master the older led (higher score; the later-happened rule breaks exact ties only).
    expect(results(got.answer)).toEqual([newer, older]);
    expect(got.ids).not.toContain(later);
  });

  test("through the tool: \"as of <Month YYYY>\" (every day through the month) leads with the nearest too", async () => {
    const c = brain();
    seed(c);
    const older = c.store.put({ type: "memory", kind: "fact", body: "Zqraj zqjob: teacher.", occurredOn: "2026-03-01" });
    const newer = c.store.put({ type: "memory", kind: "fact", body: "Zqraj zqjob changed: he now flies as a regional pilot.", occurredOn: "2026-09-28" });
    const s = server(c);
    const got = await facts(s, "What is Zqraj's zqjob as of September 2026?");
    expect(timeLine(got.answer)).toContain("as of September 2026 → through 09-30");
    expect(results(got.answer)).toEqual([newer, older]);
  });

  test("guard: a much stronger older match still leads", async () => {
    const c = brain();
    seed(c);
    const strong = c.store.put({ type: "memory", kind: "fact", body: "Zqraj zqjob zqcareer zqschool: teacher at the zqschool, his zqcareer.", occurredOn: "2026-03-01" });
    const near = c.store.put({ type: "memory", kind: "fact", body: "Zqraj mentioned the zqjob fair.", occurredOn: "2026-09-29" });
    const s = server(c);
    const got = await facts(s, "What zqjob and zqcareer did Zqraj have at the zqschool as of Sep 30, 2026?");
    expect(results(got.answer)).toEqual([strong, near]);
  });

  test("guard: \"by D\" keeps its order (P-B is for \"as of\")", async () => {
    const c = brain();
    seed(c);
    const older = c.store.put({ type: "memory", kind: "fact", body: "Zqraj zqjob: teacher.", occurredOn: "2026-03-01" });
    const newer = c.store.put({ type: "memory", kind: "fact", body: "Zqraj zqjob changed: he now flies as a regional pilot.", occurredOn: "2026-09-28" });
    const s = server(c);
    const got = await facts(s, "What was Zqraj's zqjob by Sep 30, 2026?");
    expect(timeLine(got.answer)).toContain("by Sep 30, 2026 → through 09-30");
    expect(results(got.answer)).toEqual([older, newer]);
  });
});

describe("P-D. a stated date is never swallowed; a range with commas is a range", () => {
  test("the reader: \"during the review on 11-08\" is 11-08, its words still searched; no number, still an event", () => {
    const a = readTimeAsk("what did Mike say during the review on 11-08?", clock);
    expect(a?.anchor).toBeNull();
    expect(a?.window).toEqual({ from: "2025-11-08", to: "2025-11-08" });
    expect(a?.rest).toContain("review");
    const b = readTimeAsk("what did we discuss during the workshop on December 15, 2027?", clock);
    expect(b?.window).toEqual({ from: "2027-12-15", to: "2027-12-15" });
    expect(readTimeAsk("what happened during the move?", clock)?.anchor).toEqual({ kind: "event", phrase: "move" });
    expect(readTimeAsk("what happened during the March retreat?", clock)?.anchor).toEqual({ kind: "event", phrase: "March retreat" });
    // A day read from outside the phrase is not the phrase's: the anchor stands.
    expect(readTimeAsk("what did I say yesterday during the Q3 review?", clock)?.anchor).toEqual({ kind: "event", phrase: "Q3 review" });
    // A date the phrase names as a thing is the event's: the review is searched, no fence on 12-02 (review of #987).
    expect(readTimeAsk("what did we decide during the review of the 12-02 handoff?", clock)?.anchor).toEqual({ kind: "event", phrase: "review of the 12-02 handoff" });
    // The phrase's own time, after "by" or ending it, is read.
    expect(readTimeAsk("what role did the network play during the financial crisis by Oct 15, 2034?", clock)?.window).toEqual({ from: "0001-01-01", to: "2034-10-15" });
    // A clock time is not a stated date: the meeting is still the anchor.
    expect(readTimeAsk("what did we decide during the meeting at 3 PM?", clock)?.anchor).toEqual({ kind: "event", phrase: "meeting at 3 PM" });
  });

  test("the reader: a stated date past the sixth word of the phrase is still read (DB4)", () => {
    const short = readTimeAsk("What happened during the audit on April 30?", clock);
    expect(short?.anchor).toBeNull();
    expect(short?.window).toEqual({ from: "2026-04-30", to: "2026-04-30" });
    // Was event "bias audit initiated on April", the 30 cut off.
    const cut = readTimeAsk("What steps were taken during the bias audit initiated on April 30?", clock);
    expect(cut?.anchor).toBeNull();
    expect(cut?.window).toEqual({ from: "2026-04-30", to: "2026-04-30" });
    expect(cut?.rest).toContain("audit");
    // Was event "long quarterly budget review meeting", the date dropped entirely.
    const long = readTimeAsk("What did we decide during the long quarterly budget review meeting on April 30?", clock);
    expect(long?.anchor).toBeNull();
    expect(long?.window).toEqual({ from: "2026-04-30", to: "2026-04-30" });
    expect(long?.rest).toContain("budget");
    // The phrase's own name stays the event's (#987), and a long phrase with no number is still an anchor, its search words capped.
    expect(readTimeAsk("what did we decide during the review of the 12-02 handoff?", clock)?.anchor).toEqual({ kind: "event", phrase: "review of the 12-02 handoff" });
    expect(readTimeAsk("what did we decide during the long quarterly budget review meeting with finance?", clock)?.anchor).toEqual({ kind: "event", phrase: "long quarterly budget review meeting" });
  });

  test("the reader: \"from Nov 3, 2026, to Nov 9, 2026\" is a range (was Nov 3 alone)", () => {
    expect(readTimeAsk("what happened from Nov 3, 2026, to Nov 9, 2026?", clock)?.window).toEqual({ from: "2026-11-03", to: "2026-11-09" });
    expect(readTimeAsk("what happened from Nov 3, 2026 to Nov 9, 2026?", clock)?.window).toEqual({ from: "2026-11-03", to: "2026-11-09" });
  });

  test("through the tool: \"what did Zqmike say during the zqreview on 09-08?\" filters to 09-08, not an anchor's date", async () => {
    const c = brain();
    seed(c);
    const onDay = c.store.put({ type: "memory", kind: "fact", body: "Zqmike said the launch slips a week.", occurredOn: "2026-09-08" });
    // A memory that names the review on another day: the anchor would have resolved to it.
    const other = c.store.put({ type: "memory", kind: "fact", body: "Zqreview on 09-08 is booked; Zqmike will present.", occurredOn: "2026-07-01" });
    const s = server(c);
    const got = await facts(s, "what did Zqmike say during the zqreview on 09-08?");
    expect(timeLine(got.answer)).toContain("09-08 → 09-08");
    expect(results(got.answer)).toEqual([onDay]);
    expect(results(got.answer)).not.toContain(other);
  });

  test("through the tool: a range with commas keeps both ends", async () => {
    const c = brain();
    seed(c);
    const first = c.store.put({ type: "memory", kind: "fact", body: "Zqkaren zqmotivation: wants to lead the zqteam.", occurredOn: "2026-03-03" });
    const last = c.store.put({ type: "memory", kind: "fact", body: "Zqkaren zqmotivation: now mentoring the zqteam.", occurredOn: "2026-03-09" });
    const s = server(c);
    const got = await facts(s, "How did Zqkaren's zqmotivation with the zqteam evolve from Mar 3, 2026, to Mar 9, 2026?");
    expect(timeLine(got.answer)).toContain("03-03..03-09");
    expect(results(got.answer).sort()).toEqual([first, last].sort());
  });
});

describe("P-E. a stated time before anything remembered", () => {
  test("through the tool: \"Is Zqana's birth date 1982-10-08?\" says nothing is dated that early and shows the best match outside it", async () => {
    const c = brain();
    seed(c);
    const born = c.store.put({ type: "memory", kind: "fact", body: "Zqana's birth date is 1984-03-02; she was born in Porto." });
    // A year-only date is never the store's first day.
    c.store.put({ type: "memory", kind: "fact", body: "Zqana moved to Lisbon as a child.", occurredOn: "1990" });
    const s = server(c);
    const got = await facts(s, "Is Zqana's birth date 1982-10-08?");
    expect(timeLine(got.answer)).toContain("1982-10-08 → 1982-10-08");
    // On master: "Nothing matched." and no ids.
    expect(got.answer).not.toContain("Nothing matched.");
    expect(got.answer).toContain("Nothing matched inside the time asked.");
    expect(got.answer).toContain("nothing is dated that early (the first dated is 10-03); the best 2 of 2 outside the window:");
    expect(block(got.answer)[0]).toBe(born);
    expect(got.ids).toContain(born);
    // The recall event says which: `time: "early"`.
    const row = JSON.parse(c.store.eventLog({ name: "mcp.recall", order: "desc", limit: 1 })[0]?.payload ?? "{}") as Record<string, unknown>;
    expect(row["time"]).toBe("early");
  });

  test("guard: a question that is only time stays empty (\"what happened on 2019-03-05?\")", async () => {
    const c = brain();
    seed(c);
    c.store.put({ type: "memory", kind: "fact", body: "Zqana's birth date is 1984-03-02." });
    const s = server(c);
    const got = await facts(s, "what happened on 2019-03-05?");
    expect(timeLine(got.answer)).toContain("2019-03-05 → 2019-03-05");
    expect(got.ids).toEqual([]);
    expect(got.answer).not.toContain("nothing is dated that early");
  });

  test("through the tool: a yearly reminder anchored on the asked day is no memory from then (\"was Zqana born on 1990-05-02?\")", async () => {
    const c = brain();
    seed(c);
    const s = server(c);
    const made = (await s.call("remember", { title: "Zqana's zqbirthday", text: "Zqana's zqbirthday, every year.", eventDate: "1990-05-02", recurring: "yearly" })).structuredContent["id"] as string;
    const got = await facts(s, "Was Zqana's zqbirthday on 1990-05-02?");
    expect(timeLine(got.answer)).toContain("1990-05-02 → 1990-05-02");
    expect(got.answer).toContain("nothing is dated that early");
    expect(got.ids).toContain(made);
  });

  test("guard: a window inside the store's time that holds nothing keeps TW1's answer (no early line)", async () => {
    const c = brain();
    seed(c);
    c.store.put({ type: "memory", kind: "fact", body: "Zqana zqtrip to Porto.", occurredOn: "2026-05-01" });
    c.store.put({ type: "memory", kind: "fact", body: "Zqana zqtrip to Madrid.", occurredOn: "2026-09-01" });
    const s = server(c);
    const got = await facts(s, "Where did Zqana go on her zqtrip on Jun 15, 2026?");
    expect(got.answer).not.toContain("nothing is dated that early");
    expect(got.answer).toContain("outside the window, from before it");
  });
});
