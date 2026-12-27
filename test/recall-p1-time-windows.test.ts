/**
 * P1 (2026-12-10, from the BEAM loss read, OM8): time windows in recall that
 * opened where nothing was asked, or cut what was. Through the MCP `recall`
 * door (facts mode, the only reader of `readTimeAsk`), each with a plain,
 * no-benchmark question beside the bench's shape.
 *
 *   a. a generic noun is no event anchor ("during our chats", "the recent period");
 *   b. a bare clock time is a time of day, not today ("after 9 PM");
 *   c. a range keeps both ends; a list of dates spans them all;
 *   d. in "how long after / between" a time is a landmark, not a fence;
 *   e. a window that leaves almost nothing ranks normally, its own matches first.
 *
 * Hermetic: every test makes its own temp store and removes it.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { McpServer } from "../src/adapters/mcp/index.js";
import type { ToolResult } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import { OPEN_START, readTimeAsk } from "../src/core/recall/index.js";
import { findable } from "./store-fixture.js";

const ZONE = "America/Los_Angeles";
/** 2026-10-03, 15:00 local (a Saturday). */
const NOW = Date.parse("2026-10-03T22:00:00Z");
const SESSION = "aaaaaaaa-1111-2222-3333-444444444444";
const clock = { now: NOW, zone: ZONE };

let dir: string;
const open: Counterpart[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-p1-"));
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

/** The ids of the numbered results, in order: not the before-block's (TW1) or the title tail's. */
const results = (answer: string): string[] =>
  (answer.split(/\nnext \d+, titles only/)[0] ?? "")
    .split("\n")
    .filter((l) => /^\d+\. /.test(l))
    .map((l) => /· (mem_[0-9a-f]+|epi_[0-9a-f]+)/.exec(l)?.[1] ?? "");

describe("a. a generic noun is no event anchor", () => {
  test("the reader: our chats, the recent period, the upcoming things, the past few months; a real event still anchors", () => {
    for (const q of [
      "Can you walk me through the order in which I brought up different safety features during our chats, in order?",
      "How many interviews have I secured for executive producer roles during the recent period?",
      "how my preparations have developed around the upcoming opportunities and challenges I've been discussing",
      "what came up during our conversations",
    ]) {
      expect(readTimeAsk(q, clock)?.anchor ?? null).toBeNull();
    }
    // A stretch the months reader knows, once it is not taken for an event.
    expect(readTimeAsk("what did we discuss during the past few months?", clock)?.said).toEqual({ from: "2026-07-03", to: "2026-10-03" });
    expect(readTimeAsk("what happened during the release?", clock)?.anchor).toEqual({ kind: "event", phrase: "release" });
    // A topic may name a real span: the anchor searches the topic (coordinator's review).
    expect(readTimeAsk("what did we decide during our chats about the move?", clock)?.anchor).toEqual({ kind: "event", phrase: "move" });
    expect(readTimeAsk("what happened during the upcoming launch", clock)?.anchor).toEqual({ kind: "event", phrase: "upcoming launch" });
    expect(readTimeAsk("around the cut-over what did we decide?", clock)?.anchor).toEqual({ kind: "event", phrase: "cut-over" });
  });

  test("through the tool: \"during our chats\" filters nothing, though a memory names chats", async () => {
    const c = brain();
    seed(c);
    const ids = [
      c.store.put({ type: "memory", kind: "fact", body: "Zqsneaker grip on wet floors mattered most to Mike.", occurredOn: "2026-03-02" }),
      c.store.put({ type: "memory", kind: "fact", body: "Zqsneaker heel padding for the long walks to work.", occurredOn: "2026-05-14" }),
      c.store.put({ type: "memory", kind: "fact", body: "Zqsneaker reflective strips for running after dark.", occurredOn: "2026-08-20" }),
    ];
    // On master this was the anchor: "chats" found it, and the window sat on its day.
    c.store.put({ type: "memory", kind: "fact", body: "Our weekly chats moved to Friday afternoons.", occurredOn: "2026-06-30" });
    const s = server(c);
    for (const q of ["Which zqsneaker features did I bring up during our chats?", "what zqsneaker things did we settle during our conversations?"]) {
      const got = await facts(s, q);
      expect(timeLine(got.answer)).toBe("");
      for (const id of ids) expect(got.ids).toContain(id);
    }
  });
});

test("a. through the tool: \"during our chats about the zqmove\" anchors on the move, and the move's words still rank", async () => {
  const c = brain();
  seed(c);
  const move = c.store.put({ type: "memory", kind: "fact", body: "Decided the zqmove to Portland happens in spring.", occurredOn: "2026-08-10" });
  // Same days, other topics: inside the anchor's window, but not about the move.
  c.store.put({ type: "memory", kind: "fact", body: "Decided the dentist visit can wait a month.", occurredOn: "2026-08-10" });
  c.store.put({ type: "memory", kind: "fact", body: "Decided to repaint the porch blue.", occurredOn: "2026-08-11" });
  const s = server(c);
  const got = await facts(s, "what did we decide during our chats about the zqmove?");
  expect(timeLine(got.answer)).toContain("zqmove → 08-10");
  expect(results(got.answer)).toEqual([move]);
});

describe("b. a bare clock time is today's, widened when today holds nothing then", () => {
  test("the reader: a clock alone is today's window, marked bareClock, its words kept; a clock with a day is that day", () => {
    const bare = readTimeAsk("what did I decide after 9 PM?", clock);
    expect(bare?.said).toEqual({ from: "2026-10-03", to: "2026-10-03" });
    expect(bare?.bareClock).toBe(true);
    expect(bare?.rest).toBe("what did I decide after 9 PM?");
    const yesterday = readTimeAsk("what did I do yesterday at 3pm?", clock);
    expect(yesterday?.said).toEqual({ from: "2026-10-02", to: "2026-10-02" });
    expect(yesterday?.clock).toEqual({ from: "2026-10-02 14:00", to: "2026-10-02 16:00" });
    expect(yesterday?.bareClock).toBeUndefined();
    expect(readTimeAsk("the deploy this morning", clock)?.clock).toEqual({ from: "2026-10-03 05:00", to: "2026-10-03 11:59" });
  });

  test("through the tool: \"what did I decide after 9 PM?\" with nothing tonight finds other evenings, and says it widened", async () => {
    const c = brain();
    seed(c);
    const a = c.store.put({ type: "memory", kind: "fact", body: "Decided after 9 PM to zqstop answering work email in the evenings.", occurredOn: "2026-09-12" });
    const b = c.store.put({ type: "memory", kind: "fact", body: "Late one night I decided the zqstop rule covers Slack too.", occurredOn: "2026-09-20" });
    const s = server(c);
    const got = await facts(s, "what did I decide about zqstop after 9 PM?");
    // Master read it as today 20:00-22:00 and cut both, saying nothing matched.
    expect(timeLine(got.answer)).toBe("time: a clock time → 10-03, 20:00–22:00 — nothing matched inside it and 2 outside, so nothing was filtered by date");
    expect(got.answer).toContain("nothing inside the time asked; outside it, ranked by match:");
    expect(results(got.answer).sort()).toEqual([a, b].sort());
  });

  test("through the tool: \"what did I say at 3 PM?\" with a match today at that time stays today's", async () => {
    const c = brain();
    seed(c);
    c.store.put({ type: "memory", kind: "fact", body: "Said the zqpaint for the hall should be sage green.", occurredOn: "2026-09-12" });
    // Learned now, 15:00 today.
    const today = c.store.put({ type: "memory", kind: "fact", body: "Said the zqpaint for the hall is off-white after all." });
    const s = server(c);
    const got = await facts(s, "what did I say about the zqpaint at 3 PM?");
    expect(results(got.answer)).toEqual([today]);
    expect(timeLine(got.answer)).toContain("1 more match outside it");
  });
});

describe("c. a range keeps both ends; a list spans every item", () => {
  test("the reader: a part of a month as an end, an M-D end, \"through\" a month, lists", () => {
    // Asked 2026-10-03.
    const said = (q: string): unknown => readTimeAsk(q, clock)?.said;
    expect(said("Summarize my key actions and decisions between March and early May regarding my patent")).toEqual({ from: "2026-03-01", to: "2026-05-10" });
    expect(said("from early March to the end of May what changed")).toEqual({ from: "2026-03-01", to: "2026-05-31" });
    expect(said("between mid March and late May")).toEqual({ from: "2026-03-11", to: "2026-05-31" });
    expect(readTimeAsk("between March and early May regarding my patent", clock)?.rest).toBe("regarding my patent");
    // TW1's live read: an M-D end.
    expect(said("my dreams and reflections between 09-02 and 09-08")).toEqual({ from: "2026-09-02", to: "2026-09-08" });
    expect(said("from 9-2 to 9-8 what happened")).toEqual({ from: "2026-09-02", to: "2026-09-08" });
    // Still two days of October, and still an amount.
    expect(said("12-18 October trip")).toEqual({ from: "2026-10-12", to: "2026-10-18" });
    expect(said("between 3-4 hours and 5")).toBeUndefined();
    // S2's shape is unchanged.
    expect(said("Summarize my milestones from July through September 2024 as I prepared the filing")).toEqual({ from: "2024-07-01", to: "2024-09-30" });
    // "through" a month or a date is every day up to and including it.
    expect(said("what are my plans through March 2027?")).toEqual({ from: OPEN_START, to: "2027-03-31" });
    expect(said("what did I decide through September?")).toEqual({ from: OPEN_START, to: "2026-09-30" });
    expect(said("what did I do through 9/21")).toEqual({ from: OPEN_START, to: "2026-09-21" });
    expect(said("until early May")).toEqual({ from: OPEN_START, to: "2026-05-10" });
    expect(said("what happened before May")).toEqual({ from: OPEN_START, to: "2026-04-30" });
    expect(said("what happened after June")).toEqual({ from: "2026-07-01", to: "9999-12-31" });
    // Asked about the past, "by" a part of a month is the one that has begun (review of #985: it was next year's).
    expect(said("what did we ship by early June")).toEqual({ from: OPEN_START, to: "2026-06-10" });
    // Past tense with "was" too: this year's March, not the coming one (fix round of #985).
    expect(said("what was the plan by the end of March?")).toEqual({ from: OPEN_START, to: "2026-03-31" });
    // "January through March" is a range without "from"; "March to May" alone still isn't read (S2).
    expect(said("what did I do January through March")).toEqual({ from: "2026-01-01", to: "2026-03-31" });
    // "by" after a past participle names who did it (fix round of #985): no window, as on master.
    for (const q of ["what was said by April about the budget?", "what was sent by Jan", "what was decided by June and Anna", "what was written by May"]) {
      expect(readTimeAsk(q, clock)).toBeNull();
    }
    expect(said("what did I finish by June?")).toEqual({ from: OPEN_START, to: "2026-06-30" });
    // Bare number pairs join a list only when each reads as a date alone.
    expect(said("3-4 and 5-6")).toEqual({ from: "2026-03-04", to: "2026-03-04" });
    // A list rolled past today, asked about the past: the one just gone (asked 10-03).
    expect(said("what happened in September and October")).toEqual({ from: "2026-09-01", to: "2026-10-31" });
    expect(said("what happened in December and January")).toEqual({ from: "2025-12-01", to: "2026-01-31" });
    const december = { now: Date.parse("2026-12-10T19:00:00Z"), zone: ZONE };
    expect(readTimeAsk("what happened in December and January", december)?.said).toEqual({ from: "2025-12-01", to: "2026-01-31" });
    expect(readTimeAsk("what's on in December and January", december)?.said).toEqual({ from: "2026-12-01", to: "2027-01-31" });
    // "Made it through" and "pulled through" are the month.
    expect(said("how I made it through February")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    // "As of <month>" is every day through it, as "as of" a date is (TW1; LoCoMo 5:59 "as of November 2023").
    expect(said("How long has it been since Andrew adopted his first pet, as of November 2023?")).toEqual({ from: OPEN_START, to: "2023-11-30" });
    expect(said("What is Christopher Anderson's middle name as of April 2027?")).toEqual({ from: OPEN_START, to: "2027-04-30" });
    expect(said("the plan as of March")).toEqual({ from: OPEN_START, to: "2026-03-31" });
    // A bare month that a verb follows is a name, not a time (review of #985): no window, as on master.
    expect(readTimeAsk("what did Jan say after April left", clock)).toBeNull();
    expect(readTimeAsk("before May arrived what happened", clock)).toBeNull();
    expect(said("after April I moved house")).toEqual({ from: "2026-05-01", to: "9999-12-31" });
    // ... but a verb of going over it asks about that time itself, and so does "halfway through".
    expect(said("halfway through September I changed plans")).toEqual({ from: "2026-09-01", to: "2026-09-30" });
    expect(said("walk me through September")).toEqual({ from: "2026-09-01", to: "2026-09-30" });
    expect(said("go through 9/21 with me")).toEqual({ from: "2026-09-21", to: "2026-09-21" });
    // Lists: one window from the first item to the last.
    expect(said("How many unique movies, considering the titles I mentioned for April 6-7 and April 8?")).toEqual({ from: "2026-04-06", to: "2026-04-08" });
    expect(said("the decision 9-16 and 9-27")).toEqual({ from: "2026-09-16", to: "2026-09-27" });
    expect(said("what happened in August and September")).toEqual({ from: "2026-08-01", to: "2026-09-30" });
    expect(said("what did we do between Jan 5, Feb 3, and Mar 1?")).toEqual({ from: "2026-01-05", to: "2026-03-01" });
    expect(readTimeAsk("what did we do between Jan 5, Feb 3, and Mar 1?", clock)?.rest).toBe("what did we do ?");
    expect(said("the plan for April 6-7, 2025 and April 8")).toEqual({ from: "2025-04-06", to: "2025-04-08" });
    // Not a list: a count after "and", a cutoff first.
    expect(said("on 9/21 and 3 people came")).toEqual({ from: "2026-09-21", to: "2026-09-21" });
    expect(said("before 9/21 and 9/25")).toEqual({ from: OPEN_START, to: "2026-09-20" });
  });

  async function rangeStore(dated: readonly (readonly [string, string])[]): Promise<{ s: McpServer; ids: Map<string, string> }> {
    const c = brain();
    seed(c);
    const ids = new Map<string, string>();
    for (const [on, body] of dated) ids.set(on, c.store.put({ type: "memory", kind: "fact", body, occurredOn: on }));
    return { s: server(c), ids };
  }

  test("through the tool: \"what was said by April about the zqbudget?\" opens no window (April is who said it)", async () => {
    const c = brain();
    seed(c);
    const said = c.store.put({ type: "memory", kind: "fact", body: "April said the zqbudget for the offsite is $4,000.", occurredOn: "2026-08-14" });
    const s = server(c);
    const got = await facts(s, "what was said by April about the zqbudget?");
    expect(timeLine(got.answer)).toBe("");
    expect(results(got.answer)).toEqual([said]);
  });

  test("through the tool: \"as of September 2026\" is every day through September: the latest state before it leads", async () => {
    const c = brain();
    seed(c);
    const two = c.store.put({ type: "memory", kind: "fact", body: "Zqandrew has two zqpets now, both rescue dogs.", occurredOn: "2026-06-12" });
    const three = c.store.put({ type: "memory", kind: "fact", body: "Zqandrew adopted a third zqpets companion in late September.", occurredOn: "2026-09-25" });
    const later = c.store.put({ type: "memory", kind: "fact", body: "Zqandrew's zqpets count went to four after October's adoption day.", occurredOn: "2026-10-02" });
    const s = server(c);
    const got = await facts(s, "How many zqpets did Zqandrew have, as of September 2026?");
    expect(timeLine(got.answer)).toBe("time: as of September 2026 → through 09-30 · 1 more match outside it");
    expect(results(got.answer).sort()).toEqual([two, three].sort());
    expect(results(got.answer)).not.toContain(later);
  });

  test("through the tool: a month that is a person's name opens no window", async () => {
    const c = brain();
    seed(c);
    const left = c.store.put({ type: "memory", kind: "fact", body: "Jan said the zqshop felt empty after April left for Lisbon.", occurredOn: "2026-02-10" });
    const s = server(c);
    const got = await facts(s, "what did Jan say about the zqshop after April left?");
    expect(timeLine(got.answer)).toBe("");
    expect(results(got.answer)).toEqual([left]);
  });

  test("through the tool: \"between March and early May\" keeps March and April", async () => {
    const { s, ids } = await rangeStore([
      ["2026-03-10", "Drafted the zqpatent claims with the attorney."],
      ["2026-04-15", "Filed the provisional zqpatent application."],
      ["2026-05-05", "Answered the zqpatent examiner's first question."],
      ["2026-06-20", "Chose a zqpatent illustrator for the drawings."],
    ]);
    const got = await facts(s, "Summarize my key actions between March and early May regarding my zqpatent application.");
    expect(timeLine(got.answer)).toContain("between March and early May → 03-01..05-10");
    for (const on of ["2026-03-10", "2026-04-15", "2026-05-05"]) expect(got.ids).toContain(ids.get(on) as string);
    expect(got.ids).not.toContain(ids.get("2026-06-20") as string);
  });

  test("through the tool: \"through September\" is every day up to its end; \"between 09-02 and 09-08\" both ends; a list both items", async () => {
    const { s, ids } = await rangeStore([
      ["2026-07-15", "Decided the zqroof gets slate, not tile."],
      ["2026-09-02", "Picked the zqroof contractor after three quotes."],
      ["2026-09-08", "Moved the zqroof start to after the rains."],
      ["2026-09-20", "Decided the zqroof gutters are copper."],
      ["2026-10-01", "Paid the zqroof deposit."],
    ]);
    const through = await facts(s, "what did I decide about the zqroof through September?");
    expect(timeLine(through.answer)).toContain("through September → through 09-30");
    for (const on of ["2026-07-15", "2026-09-02", "2026-09-20"]) expect(through.ids).toContain(ids.get(on) as string);
    expect(through.ids).not.toContain(ids.get("2026-10-01") as string);

    const between = await facts(s, "what happened with the zqroof between 09-02 and 09-08?");
    expect(between.ids).toContain(ids.get("2026-09-02") as string);
    expect(between.ids).toContain(ids.get("2026-09-08") as string);
    expect(between.ids).not.toContain(ids.get("2026-09-20") as string);

    const list = await facts(s, "what did I say about the zqroof on Sep 2 and Sep 20?");
    expect(timeLine(list.answer)).toContain("Sep 2 and Sep 20 → 09-02..09-20");
    expect(results(list.answer)).toContain(ids.get("2026-09-02") as string);
    expect(results(list.answer)).toContain(ids.get("2026-09-20") as string);
    expect(results(list.answer)).not.toContain(ids.get("2026-07-15") as string);
  });

  test("the reader: a list of bare M-D dates with no leading zero spans every item, joined by \"and\", a comma or \"or\" (POLISH 12-17)", () => {
    // The 12-16 live read: "12-12 and 12-13" was 12-12 alone, as "12-12, 12-13" and "12-12 or 12-13" were.
    const december = { now: Date.parse("2026-12-16T19:00:00Z"), zone: ZONE };
    const dec = (q: string): unknown => readTimeAsk(q, december)?.said;
    expect(dec("what happened 12-12 and 12-13: the deploy and the letters")).toEqual({ from: "2026-12-12", to: "2026-12-13" });
    expect(dec("what happened 12-12, 12-13")).toEqual({ from: "2026-12-12", to: "2026-12-13" });
    expect(dec("what happened 12-12 or 12-13")).toEqual({ from: "2026-12-12", to: "2026-12-13" });
    // Neither reads as a date alone, same month: still a list.
    expect(dec("what happened 12-10 and 12-11")).toEqual({ from: "2026-12-10", to: "2026-12-11" });
    // Three items.
    expect(dec("what did we do 12-10, 12-11 and 12-12")).toEqual({ from: "2026-12-10", to: "2026-12-12" });
    // Asked 10-03: the same in September.
    const said = (q: string): unknown => readTimeAsk(q, clock)?.said;
    expect(said("what happened 9-10 and 9-11")).toEqual({ from: "2026-09-10", to: "2026-09-11" });
    expect(said("what happened 9-10, 9-11 and 9-12")).toEqual({ from: "2026-09-10", to: "2026-09-12" });
    // Not lists, unchanged.
    expect(dec("what happened 12-12 and then what?")).toEqual({ from: "2026-12-12", to: "2026-12-12" });
    expect(said("what happened between 12 and 18 Oct")).toEqual({ from: "2026-10-12", to: "2026-10-18" });
    expect(said("3-4 and 5-6")).toEqual({ from: "2026-03-04", to: "2026-03-04" });
  });

  test("through the tool: \"9-10 and 9-11\" finds both days, not the first alone (POLISH 12-17)", async () => {
    const { s, ids } = await rangeStore([
      ["2026-09-05", "Measured the zqshed floor for the new boards."],
      ["2026-09-10", "Bought the zqshed boards at the lumber yard."],
      ["2026-09-11", "Laid the zqshed floor with Theo."],
      ["2026-09-20", "Painted the zqshed door green."],
    ]);
    for (const q of ["what happened with the zqshed 9-10 and 9-11?", "what happened with the zqshed 9-10, 9-11?"]) {
      const got = await facts(s, q);
      expect(timeLine(got.answer)).toContain("→ 09-10..09-11");
      expect(results(got.answer)).toContain(ids.get("2026-09-10") as string);
      expect(results(got.answer)).toContain(ids.get("2026-09-11") as string);
      expect(results(got.answer)).not.toContain(ids.get("2026-09-20") as string);
    }
  });
});

describe("d. in a question about the time between two things, a time is a landmark", () => {
  test("the reader: \"how long after … by early June\" and \"how many days passed between\" are soft; \"how long … last week\" still fences", () => {
    expect(readTimeAsk("How long did it take me to reach my full emergency fund goal after I had saved $1,200 by early June?", clock)?.soft).toBe(true);
    expect(readTimeAsk("How many days passed between the Sep 3 kickoff and the launch?", clock)?.soft).toBe(true);
    expect(readTimeAsk("how many weeks since I started the diet in March?", clock)?.soft).toBe(true);
    expect(readTimeAsk("how long did I run last week", clock)?.soft).toBeUndefined();
    // A window still to come keeps its reading (it reads reminder dates).
    expect(readTimeAsk("how many days until my dentist appointment next week?", clock)?.soft).toBeUndefined();
    expect(readTimeAsk("what did I save by early June?", clock)?.soft).toBeUndefined();
    // One event and a time: a fence, as ever (coordinator's review).
    expect(readTimeAsk("What did I decide before early June?", clock)?.soft).toBeUndefined();
    expect(readTimeAsk("What did I decide before early June?", clock)?.said).toEqual({ from: OPEN_START, to: "2026-05-31" });
    expect(readTimeAsk("what did I do after the 9/3 kickoff?", clock)?.soft).toBeUndefined();
  });

  test("through the tool: the later event outside the landmark's days is still found, the landmark's first", async () => {
    const c = brain();
    seed(c);
    const saved = c.store.put({ type: "memory", kind: "fact", body: "Had saved $1,200 toward the zqfund emergency goal.", occurredOn: "2026-06-05" });
    const reached = c.store.put({ type: "memory", kind: "fact", body: "Reached the full $2,000 zqfund emergency goal at last.", occurredOn: "2026-08-30" });
    const kickoff = c.store.put({ type: "memory", kind: "fact", body: "The zqdeck project kickoff happened today.", occurredOn: "2026-09-03" });
    const launch = c.store.put({ type: "memory", kind: "fact", body: "The zqdeck launch went out to customers.", occurredOn: "2026-09-24" });
    const s = server(c);
    const fund = await facts(s, "How long did it take me to reach my full zqfund goal after I had saved $1,200 by early June?");
    expect(timeLine(fund.answer)).toContain("nothing filtered by date");
    expect(results(fund.answer)).toContain(saved);
    expect(results(fund.answer)).toContain(reached);
    const deck = await facts(s, "How many days passed between the zqdeck kickoff on Sep 3 and the zqdeck launch?");
    expect(results(deck.answer)[0]).toBe(kickoff);
    expect(results(deck.answer)).toContain(launch);
    // A plain time question about one thing still fences.
    const plain = await facts(s, "what happened with zqdeck on Sep 3?");
    expect(results(plain.answer)).toEqual([kickoff]);
    const plan = c.store.put({ type: "memory", kind: "fact", body: "Decided to put $200 a month into the zqfund.", occurredOn: "2026-05-10" });
    const before = await facts(s, "What did I decide about the zqfund before early June?");
    expect(results(before.answer)).toEqual([plan]);
    expect(timeLine(before.answer)).toContain("2 more match outside it");
  });
});

describe("e. a window that leaves almost nothing filters nothing", () => {
  const TOPICS = [
    "the hedge along the north fence", "tomato cages from the hardware store", "a rain barrel by the shed",
    "mulch for the rose beds", "the compost bin lid", "drip lines for the berries", "a new hose reel",
    "bulbs for the spring border", "the gravel path edging", "netting over the cherries", "a trellis for the beans",
  ];

  /** One zqgarden decision on each of `TOPICS.length` days from 2026-06-01, a week apart, and one on `inside`. */
  function gardenStore(inside: string): { s: McpServer; c: Counterpart; insideId: string; others: string[] } {
    const c = brain();
    seed(c);
    const others: string[] = [];
    TOPICS.forEach((topic, i) => {
      const day = new Date(Date.UTC(2026, 5, 1 + 7 * i)).toISOString().slice(0, 10);
      others.push(c.store.put({ type: "memory", kind: "fact", body: `Decided on ${topic} for the zqgarden.`, occurredOn: day }));
    });
    const insideId = c.store.put({ type: "memory", kind: "fact", body: "Decided the zqgarden gate gets a latch that children can't open.", occurredOn: inside });
    return { s: server(c), c, insideId, others };
  }

  test("through the tool: a month or a week the person stated stays their fence, as on master (fix round of #985)", async () => {
    const { s, insideId } = gardenStore("2026-09-05");
    const month = await facts(s, "what did I decide about the zqgarden in September?");
    expect(results(month.answer)).toEqual([insideId]);
    expect(timeLine(month.answer)).toContain("11 more match outside it");
    expect(month.answer).not.toContain("nothing was filtered by date");
    // Nothing inside last week (09-21..09-27, asked 10-03): "nothing", and the best few from before it.
    const week = await facts(s, "what did I decide about the zqgarden last week?");
    expect(results(week.answer)).toEqual([]);
    expect(week.answer).toContain("Nothing matched inside the time asked.");
    expect(week.answer).toContain("outside the window, from before it");
    expect(week.answer).not.toContain("nothing was filtered by date");
  });

  test("through the tool: an event anchor that leaves one match ranks the rest too (8q17's \"1 shown, 99 outside\")", async () => {
    const { s, c, others } = gardenStore("2026-09-05");
    const gala = c.store.put({ type: "memory", kind: "fact", body: "The zqgala fundraiser at the town hall raised enough for the playground.", occurredOn: "2026-06-16" });
    const got = await facts(s, "what zqgarden decisions did I make around the zqgala?");
    expect(timeLine(got.answer)).toContain(`zqgala → 06-16 (${gala}), window 06-14..06-18 — only 1 match inside it`);
    expect(timeLine(got.answer)).toContain("so nothing was filtered by date");
    // The 06-15 decision leads, the rest follow.
    expect(results(got.answer)[0]).toBe(others[2] as string);
    expect(results(got.answer).length).toBe(10);
    // A line where the window's own matches end: the rest are not taken for its days.
    const lines = got.answer.split("\n");
    const mark = lines.indexOf("nothing more inside the time asked; outside it, ranked by match:");
    expect(mark).toBeGreaterThan(lines.findIndex((l) => l.startsWith("1. ")));
    expect(mark).toBeLessThan(lines.findIndex((l) => l.startsWith("2. ")));
    for (const id of others) expect(got.answer).toContain(id);
    expect(got.answer).not.toContain("outside the window, from before it");
  });

  test("through the tool: an exact day the person stated stays their fence, however thin (review of #985)", async () => {
    const { s, insideId } = gardenStore("2026-09-05");
    const got = await facts(s, "what did I decide about the zqgarden on Sep 5?");
    expect(results(got.answer)).toEqual([insideId]);
    expect(timeLine(got.answer)).toBe("time: Sep 5 → 09-05 · 11 more match outside it; ask again without the time to see them");
  });

  test("through the tool: still a filter with two inside, under a cutoff with an open start, or with few outside", async () => {
    const two = gardenStore("2026-06-08");
    const both = await facts(two.s, "what did I decide about the zqgarden on Jun 8?");
    expect(results(both.answer).sort()).toEqual([two.insideId, two.others[1] as string].sort());
    expect(timeLine(both.answer)).toContain("10 more match outside it");

    const asOf = await facts(two.s, "what had I decided about the zqgarden as of Jun 1?");
    expect(results(asOf.answer)).toEqual([two.others[0] as string]);
    expect(timeLine(asOf.answer)).not.toContain("nothing was filtered");
  });
});
