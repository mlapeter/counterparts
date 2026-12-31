/**
 * RANGES, LOOK-AHEAD AND REMINDER DATES IN FACTS MODE (2026-11-13, the wren
 * findings' P1, P2 and P5; `src/core/recall/time-ask.ts`,
 * `src/adapters/mcp/facts.ts`).
 *
 *   - a range of days ("between 12 and 18 October") is one window, not its
 *     last day;
 *   - the forward words ("tomorrow", "next week", "next month", "this
 *     weekend", "the coming week") are read, and a window still to come is
 *     exact;
 *   - a window reaching past today takes a memory by its reminder date too
 *     (`dueIn`), a repeat by its occurrence, a closed or done one not; a
 *     window wholly in the past is read as before;
 *   - a memory's line says `due <date>` where it said "no event date".
 *
 * Hermetic: every test makes its own temp store and removes it.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { McpServer } from "../src/adapters/mcp/index.js";
import type { ToolResult } from "../src/adapters/mcp/index.js";
import { factsRecall, renderFacts } from "../src/adapters/mcp/facts.js";
import type { FactsResult } from "../src/adapters/mcp/facts.js";
import { Counterpart } from "../src/core/counterpart.js";
import { settle } from "../src/core/reconsolidation.js";
import { OPEN_END, OPEN_START, readTimeAsk } from "../src/core/recall/index.js";
import { findable } from "./store-fixture.js";

const ZONE = "America/Los_Angeles";
/** Saturday 2026-10-03, 15:00 local. */
const NOW = Date.parse("2026-10-03T22:00:00Z");
const SESSION = "aaaaaaaa-1111-2222-3333-444444444444";

let dir: string;
const open: Counterpart[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-time-ahead-"));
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

function brain(now = NOW): Counterpart {
  const c = Counterpart.open({ dir: join(dir, "store"), now: () => now, timeZone: ZONE });
  findable(c.store);
  open.push(c);
  return c;
}

function ask(c: Counterpart, question: string): FactsResult {
  return factsRecall({ counterpart: c, sessionId: SESSION, vector: null, semantic: "embedder-off" }, question);
}

const FILLER = [
  "Ran the morning loop around the reservoir before breakfast.",
  "Prefers dense espresso over filter coffee at home.",
  "The garage door opener needs a new battery soon.",
  "The neighbour's cat sits on the fence every evening.",
];

function seed(c: Counterpart): void {
  for (const body of FILLER) c.store.put({ type: "memory", kind: "fact", body });
}

const clockAt = (iso: string): { now: number; zone: string } => ({ now: Date.parse(iso), zone: ZONE });
const clock = { now: NOW, zone: ZONE };

describe("a range of days is one window (time-ask.ts)", () => {
  test("the two recorded questions: \"between 12 and 18 October\" and \"from 12 October to 18 October\"", () => {
    const between = readTimeAsk("what happened between 12 and 18 October", clock);
    expect(between?.said).toEqual({ from: "2026-10-12", to: "2026-10-18" });
    expect(between?.window).toEqual({ from: "2026-10-12", to: "2026-10-18" });
    expect(between?.stretch).toBe(0);
    expect(between?.cue).toBe("between 12 and 18 October");
    expect(between?.rest).toBe("what happened");
    const from = readTimeAsk("from 12 October to 18 October", clock);
    expect(from?.said).toEqual({ from: "2026-10-12", to: "2026-10-18" });
    expect(from?.rest).toBe("");
    // The model's own words in the wren run (beat d14-q-week).
    const recorded = readTimeAsk("appointments, meetings, deliveries, fittings or other non-movie events between 12 and 18 October", clock);
    expect(recorded?.said).toEqual({ from: "2026-10-12", to: "2026-10-18" });
    expect(recorded?.rest).toBe("appointments, meetings, deliveries, fittings or other non-movie events");
  });

  test("every shape of an end, a shared month on either side, and the whole phrase out of the question", () => {
    const week = { from: "2026-10-12", to: "2026-10-18" };
    for (const q of [
      "between 12 October and 18 October",
      "from 12 to 18 October",
      "12 October to 18 October",
      "October 12 through 18",
      "Oct 12-18",
      "12-18 October",
      "12–18 October",
      "the 12th to the 18th of October",
      "between 2026-10-12 and 2026-10-18",
      "10/12 to 10/18",
      "from Oct 12 until Oct 18",
    ]) {
      const r = readTimeAsk(`gym ${q}`, clock);
      expect({ q, said: r?.said, rest: r?.rest }).toEqual({ q, said: week, rest: "gym" });
    }
    expect(readTimeAsk("between 1 and 5 October", clock)?.said).toEqual({ from: "2026-10-01", to: "2026-10-05" });
    // "between 3 and 5 May": a capital May is the month.
    expect(readTimeAsk("between 3 and 5 May", clock)?.said).toEqual({ from: "2026-05-03", to: "2026-05-05" });
  });

  test("yearless across the year end: the first end's year as a date alone, the second the next time it comes round", () => {
    const dec30 = clockAt("2026-12-30T18:00:00Z");
    expect(readTimeAsk("between 28 December and 3 January", dec30)?.said).toEqual({ from: "2026-12-28", to: "2027-01-03" });
    const jan2 = clockAt("2027-01-02T18:00:00Z");
    expect(readTimeAsk("between 28 December and 3 January", jan2)?.said).toEqual({ from: "2026-12-28", to: "2027-01-03" });
    // A year on one end sets the other's, so the range runs forward.
    expect(readTimeAsk("28 December to 3 January 2027", clock)?.said).toEqual({ from: "2026-12-28", to: "2027-01-03" });
    expect(readTimeAsk("from 28 December 2025 to 3 January", clock)?.said).toEqual({ from: "2025-12-28", to: "2026-01-03" });
    // With none, a month not yet begun is last year's, as a date alone ("on 5 December" asked in October).
    expect(readTimeAsk("between 1 and 5 December", clock)?.said).toEqual({ from: "2025-12-01", to: "2025-12-05" });
  });

  test("not a range: an amount or a clock after a bare day, two bare days alone, a lowercase may", () => {
    expect(readTimeAsk("October 5 to 7 people", clock)?.said).toEqual({ from: "2026-10-05", to: "2026-10-05" });
    expect(readTimeAsk("Oct 5 - 7:30", clock)?.said).toEqual({ from: "2026-10-05", to: "2026-10-05" });
    expect(readTimeAsk("from 3 to 5", clock)).toBeNull();
    expect(readTimeAsk("between 3 and 5 may be", clock)?.said).not.toEqual({ from: "2026-05-03", to: "2026-05-05" });
    // Two dates joined by "and" without "between" are a list: one window spans both (P1, 2026-12-10; it was the first alone).
    expect(readTimeAsk("12 October and 18 October", clock)?.said).toEqual({ from: "2026-10-12", to: "2026-10-18" });
    // One month, the second day before the first: no range, and no year rolled.
    expect(readTimeAsk("October 20 - 3 things to do", clock)?.said).toEqual({ from: "2026-10-20", to: "2026-10-20" });
    expect(readTimeAsk("between 18 and 12 October", clock)?.said).toEqual({ from: "2026-10-12", to: "2026-10-12" });
  });

  // Review of #815: each of these is the single date master read, not a range.
  test("a dash and a number after a date is an amount, not a range; a long year roll is none; a day after the second end starts its own date", () => {
    const one = (q: string): { from: string; to: string } | null | undefined => readTimeAsk(q, clock)?.said;
    expect(one("Nov 1 - 5 tasks left")).toEqual({ from: "2025-11-01", to: "2025-11-01" });
    expect(one("Oct 5 - 12 attendees")).toEqual({ from: "2026-10-05", to: "2026-10-05" });
    expect(one("October 12 - 14 attendees")).toEqual({ from: "2026-10-12", to: "2026-10-12" });
    expect(one("sets of 8 - 12 Oct 3")).toEqual({ from: "2026-10-12", to: "2026-10-12" });
    expect(one("between 3/4 and 1/2")).toEqual({ from: "2026-03-04", to: "2026-03-04" });
    // Still ranges: the text ends, or punctuation follows.
    expect(one("what's on Oct 12-18")).toEqual({ from: "2026-10-12", to: "2026-10-18" });
    expect(one("Oct 12-18?")).toEqual({ from: "2026-10-12", to: "2026-10-18" });
  });

  test("a bare second day before a word that goes on with the question is a range; before a noun or an amount it is not", () => {
    const week = { from: "2026-10-12", to: "2026-10-18" };
    for (const q of ["what did we do Oct 12-18 at the cabin", "Oct 12-18 with the kids", "from Oct 12 to 18 with the kids", "October 12 through 18 in Denver"]) {
      expect({ q, said: readTimeAsk(q, clock)?.said }).toEqual({ q, said: week });
    }
    expect(readTimeAsk("Nov 1 - 5 tasks left", clock)?.said).toEqual({ from: "2025-11-01", to: "2025-11-01" });
    expect(readTimeAsk("Oct 5 - 12 attendees", clock)?.said).toEqual({ from: "2026-10-05", to: "2026-10-05" });
    expect(readTimeAsk("October 12 - 14 attendees", clock)?.said).toEqual({ from: "2026-10-12", to: "2026-10-12" });
  });

  test("a year after a bare second day is both ends' year", () => {
    for (const q of ["Oct 12-18 2025", "Oct 12 - 18, 2025", "October 12 through 18, 2025"]) {
      const r = readTimeAsk(q, clock);
      expect({ q, said: r?.said, rest: r?.rest }).toEqual({ q, said: { from: "2025-10-12", to: "2025-10-18" }, rest: "" });
    }
  });

  test("a bound word in front of a range bounds the range: through its last day, before its first, after its last, since its first", () => {
    const by = readTimeAsk("by 10/12-10/18", clock);
    expect(by?.said).toEqual({ from: OPEN_START, to: "2026-10-18" });
    expect(by?.rest).toBe("");
    const until = readTimeAsk("what's due until 12 to 18 October", clock);
    expect(until?.said).toEqual({ from: OPEN_START, to: "2026-10-18" });
    expect(until?.rest).toBe("what's due");
    expect(readTimeAsk("before 12 to 18 October", clock)?.said).toEqual({ from: OPEN_START, to: "2026-10-11" });
    // "After" a range not yet come this year is last year's too, as "after 10/25" asked on 10-03 is.
    expect(readTimeAsk("after Oct 12-18", clock)?.said).toEqual({ from: "2025-10-19", to: OPEN_END });
    expect(readTimeAsk("after Oct 12-18 2026", clock)?.said).toEqual({ from: "2026-10-19", to: OPEN_END });
    // "since" a range not yet come this year is last year's, as for one date.
    expect(readTimeAsk("since Oct 12-18", clock)?.said).toEqual({ from: "2025-10-12", to: "2026-10-03" });
  });

  // S2 (2026-12-03, the HaluMem "between" read): each was one day or one month on master.
  test("a comma before \"and\" keeps the range", () => {
    const r = readTimeAsk("what happened between Dec 01, 2025, and Mar 15, 2026", clock);
    expect(r?.said).toEqual({ from: "2025-12-01", to: "2026-03-15" });
    expect(r?.stretch).toBe(0);
    expect(r?.cue).toBe("between Dec 01, 2025, and Mar 15, 2026");
    expect(r?.rest).toBe("what happened");
    expect(readTimeAsk("between Dec 1, 2025, and Mar 15, 2026 at the cabin", clock)?.rest).toBe("at the cabin");
    expect(readTimeAsk("between 12, and 18 October", clock)?.said).toEqual({ from: "2026-10-12", to: "2026-10-18" });
  });

  test("months and years are range ends: first day of the first through the last day of the second", () => {
    const one = (q: string, at = clock): { from: string; to: string } | null | undefined => readTimeAsk(q, at)?.said;
    const r = readTimeAsk("what happened between August 2025 and February 2026", clock);
    expect(r?.said).toEqual({ from: "2025-08-01", to: "2026-02-28" });
    expect(r?.window).toEqual({ from: "2025-08-01", to: "2026-02-28" });
    expect(r?.cue).toBe("between August 2025 and February 2026");
    expect(r?.rest).toBe("what happened");
    expect(one("between Aug 2025, and Feb 2026")).toEqual({ from: "2025-08-01", to: "2026-02-28" });
    expect(one("from August 2025 to February 2026")).toEqual({ from: "2025-08-01", to: "2026-02-28" });
    expect(one("from March through May")).toEqual({ from: "2026-03-01", to: "2026-05-31" });
    // A leap February ends on the 29th.
    expect(one("between January 2024 and February 2024")).toEqual({ from: "2024-01-01", to: "2024-02-29" });
    // A day on one end, a month on the other.
    expect(one("between Dec 1 and March")).toEqual({ from: "2025-12-01", to: "2026-03-31" });
    expect(one("between March and Dec 1")).toEqual({ from: "2026-03-01", to: "2026-12-01" });
    // A year written on one end only is the other's, moved so the range runs forward.
    expect(one("between August and February 2026")).toEqual({ from: "2025-08-01", to: "2026-02-28" });
    expect(one("between August 2025 and February")).toEqual({ from: "2025-08-01", to: "2026-02-28" });
    // Years alone.
    expect(one("between 2024 and 2025")).toEqual({ from: "2024-01-01", to: "2025-12-31" });
  });

  test("a month range with no year: the first month's year as a month alone (yearFor), the second on or after it, across a year end", () => {
    const one = (q: string, iso: string): { from: string; to: string } | null | undefined => readTimeAsk(q, clockAt(iso))?.said;
    // March has begun by October: this year's.
    expect(one("between March and May", "2026-10-03T22:00:00Z")).toEqual({ from: "2026-03-01", to: "2026-05-31" });
    // March has not begun in February: last year's.
    expect(one("between March and May", "2026-02-10T22:00:00Z")).toEqual({ from: "2025-03-01", to: "2025-05-31" });
    // Across the new year.
    expect(one("between November and February", "2026-03-03T22:00:00Z")).toEqual({ from: "2025-11-01", to: "2026-02-28" });
    expect(one("between November and February", "2026-12-03T22:00:00Z")).toEqual({ from: "2026-11-01", to: "2027-02-28" });
  });

  test("a range across the year end, its start month come, asked about the past, is the one just gone (review of #934)", () => {
    const one = (q: string, iso: string): { from: string; to: string } | null | undefined => readTimeAsk(q, clockAt(iso))?.said;
    const past = "what happened between November and February";
    const gone = { from: "2025-11-01", to: "2026-02-28" };
    expect(one(past, "2026-12-03T22:00:00Z")).toEqual(gone);
    expect(one(past, "2026-01-15T22:00:00Z")).toEqual(gone);
    expect(one(past, "2026-03-03T22:00:00Z")).toEqual(gone);
    // A plan keeps the coming one, also in words a plan shares with the past ("done", "got", "was").
    const coming = { from: "2026-11-01", to: "2027-02-28" };
    for (const q of [
      "what's on between November and February",
      "what needs to be done between November and February",
      "what have I got on between November and February",
      "what was planned for between November and February",
    ]) {
      expect({ q, said: one(q, "2026-12-03T22:00:00Z") }).toEqual({ q, said: coming });
    }
    // A range inside one year is untouched.
    expect(one("what happened between March and May", "2026-10-03T22:00:00Z")).toEqual({ from: "2026-03-01", to: "2026-05-31" });
  });

  test("two bare month names are a time only: the rest is empty (review of #934)", () => {
    const r = readTimeAsk("what did I do between March and May", clock);
    expect(r?.said).toEqual({ from: "2026-03-01", to: "2026-05-31" });
    expect(r?.rest).toBe("what did I do");
  });

  test("a possessive after the second month is no range end (review of #934)", () => {
    expect(readTimeAsk("from May to June's wedding", clock)?.said).not.toEqual({ from: "2026-05-01", to: "2026-06-30" });
  });

  test("unitless amounts are not years: past this year + 5, or a counting noun before (review of #934)", () => {
    const one = (q: string): { from: string; to: string } | null | undefined => readTimeAsk(q, clock)?.said;
    expect(one("rent between 1900 and 2000")).toBeUndefined();
    expect(one("a salary between 2000 and 2025")).toBeUndefined();
    expect(one("between 1500 and 2050")).toBeUndefined();
    expect(one("between 2020 and 2031")).toEqual({ from: "2020-01-01", to: "2031-12-31" });
    expect(one("between 2020 and 2032")).toBeUndefined();
  });

  test("not a month or year range: no frame, a backward range, a bare day with a month, an amount, a lowercase may", () => {
    const one = (q: string): { from: string; to: string } | null | undefined => readTimeAsk(q, clock)?.said;
    expect(one("March to May")).toBeUndefined();
    expect(one("between 3 and May")).toBeUndefined();
    expect(one("between may and june")).toBeUndefined();
    expect(one("between 2000 and 2020 words")).toBeUndefined();
    expect(one("between 1900 and 2000 calories")).toBeUndefined();
    expect(one("between 2000 and 2020 employees")).toBeUndefined();
    expect(one("between 2024 and 2025 at the cabin")).toEqual({ from: "2024-01-01", to: "2025-12-31" });
    expect(one("between 2024 and 2025?")).toEqual({ from: "2024-01-01", to: "2025-12-31" });
    expect(one("between $2000 and $2020")).toBeUndefined();
    // Two written years that run backward are no range: the first month, as before.
    expect(one("between February 2026 and August 2025")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    // The day forms are unchanged.
    expect(one("between 12 and 18 October")).toEqual({ from: "2026-10-12", to: "2026-10-18" });
    expect(one("between 3/4 and 1/2")).toEqual({ from: "2026-03-04", to: "2026-03-04" });
    expect(one("in August")).toEqual({ from: "2026-08-01", to: "2026-08-31" });
  });
});

describe("the forward words (time-ask.ts)", () => {
  // NOW is Saturday 2026-10-03.
  test("tomorrow, the day after, next week, next month: exact, the mirrors of yesterday, last week, last month", () => {
    const tomorrow = readTimeAsk("what is happening tomorrow", clock);
    expect(tomorrow?.said).toEqual({ from: "2026-10-04", to: "2026-10-04" });
    expect(tomorrow?.stretch).toBe(0);
    expect(tomorrow?.rest).toBe("what is happening");
    expect(readTimeAsk("what's on tomorrow morning", clock)?.rest).toBe("what's");
    expect(readTimeAsk("the day after tomorrow", clock)?.said).toEqual({ from: "2026-10-05", to: "2026-10-05" });
    const next = readTimeAsk("what's on next week", clock);
    expect(next?.said).toEqual({ from: "2026-10-05", to: "2026-10-11" });
    expect(next?.window).toEqual({ from: "2026-10-05", to: "2026-10-11" });
    expect(next?.rest).toBe("what's");
    expect(readTimeAsk("next month", clock)?.window).toEqual({ from: "2026-11-01", to: "2026-11-30" });
  });

  test("the rolling ahead: the coming week, the next N days, the next month; and this weekend", () => {
    for (const q of ["this coming week", "the coming week", "the week ahead", "the next week", "the next 7 days"]) {
      expect({ q, said: readTimeAsk(q, clock)?.said }).toEqual({ q, said: { from: "2026-10-03", to: "2026-10-10" } });
    }
    expect(readTimeAsk("the next 3 days", clock)?.said).toEqual({ from: "2026-10-03", to: "2026-10-06" });
    expect(readTimeAsk("in the next month", clock)?.said).toEqual({ from: "2026-10-03", to: "2026-11-03" });
    expect(readTimeAsk("what's on this weekend", clock)?.said).toEqual({ from: "2026-10-03", to: "2026-10-04" });
  });

  test("this week and this month still end today, as on master; the past words unchanged", () => {
    const week = readTimeAsk("this week", clock);
    expect(week?.said).toEqual({ from: "2026-09-28", to: "2026-10-03" });
    expect(week?.stretch).toBe(2);
    expect(readTimeAsk("this month", clock)?.said).toEqual({ from: "2026-10-01", to: "2026-10-03" });
    expect(readTimeAsk("last week", clock)?.window).toEqual({ from: "2026-09-19", to: "2026-09-29" });
    expect(readTimeAsk("last month", clock)?.said).toEqual({ from: "2026-09-01", to: "2026-09-30" });
  });

  test("still not read: upcoming, coming up, next Saturday", () => {
    expect(readTimeAsk("what's upcoming", clock)).toBeNull();
    expect(readTimeAsk("what's coming up", clock)).toBeNull();
    expect(readTimeAsk("next Saturday", clock)).toBeNull();
  });
});

describe("the reminder date on a fact's line (facts.ts)", () => {
  test("no event date but a reminder date: due <date>, in the line's own date style", () => {
    const c = brain();
    seed(c);
    c.store.put({ type: "memory", kind: "fact", body: "Biscuit has the zqvet on Thursday 15 Oct.", saidBy: "owner", eventDate: "2026-10-15" });
    c.store.put({ type: "memory", kind: "fact", body: "The zqvet bill for spring.", eventDate: "2026-11" });
    c.store.put({ type: "memory", kind: "fact", body: "The zqvet is closed on Mondays." });
    const text = renderFacts(ask(c, "zqvet"));
    expect(text).toContain("you said · status unknown · due Thu 10-15\n");
    expect(text).toContain("· due 2026-11\n");
    expect(text).toContain("speaker unknown · status unknown · no event date");
  });

  test("both dates: the event date, and the reminder date beside it when it is another day", () => {
    const c = brain();
    seed(c);
    c.store.put({ type: "memory", kind: "fact", body: "Booked the zqfitting for the 15th.", status: "done", occurredOn: "2026-10-01", eventDate: "2026-10-15" });
    c.store.put({ type: "memory", kind: "fact", body: "The zqdelivery comes on the 9th.", status: "planned", occurredOn: "2026-10-09", eventDate: "2026-10-09" });
    expect(renderFacts(ask(c, "zqfitting"))).toContain("· done · happened Thu 10-01 · due Thu 10-15\n");
    const same = renderFacts(ask(c, "zqdelivery"));
    expect(same).toContain("· planned · for Fri 10-09\n");
    expect(same).not.toContain("due");
  });
});

describe("a window still to come reads reminder dates (facts.ts)", () => {
  function server(c: Counterpart): McpServer {
    return new McpServer({ counterpart: c, session: SESSION, scope: "/scope/one", registryDir: join(dir, "store"), now: () => NOW });
  }
  const body = (r: ToolResult): Record<string, unknown> => r.structuredContent;

  test("a reminder due next week, written today: in \"next week\", by its reminder date, said so", () => {
    const c = brain();
    seed(c);
    const vet = c.store.put({ type: "memory", kind: "fact", body: "Biscuit has the zqvet on Thursday.", eventDate: "2026-10-08" });
    const r = ask(c, "zqvet next week");
    expect(r.memories.map((m) => m.id)).toEqual([vet]);
    expect(r.memories[0]?.timeBy).toBe("due");
    expect(renderFacts(r)).toContain("due Thu 10-08 (in the window by this date)");
  });

  test("a window wholly in the past reads no reminder dates: exactly as before", () => {
    // Written 09-10, due on 10-02: "yesterday" (10-02) and "last week" do not take it by its reminder date.
    const early = brain(Date.parse("2026-09-10T18:00:00Z"));
    const id = early.store.put({ type: "memory", kind: "fact", body: "Pay the zqplumber.", eventDate: "2026-10-02" });
    early.close();
    const c = brain();
    seed(c);
    const r = ask(c, "zqplumber yesterday");
    expect(r.memories.map((m) => m.id)).toEqual([]);
    expect(r.time?.outside).toBe(1);
    expect(ask(c, "zqplumber last week").memories.map((m) => m.id)).toEqual([]);
    // In a window still to come it is not either: its date is behind today.
    expect(ask(c, "zqplumber next week").memories.map((m) => m.id)).toEqual([]);
    expect(id).toMatch(/^mem_/);
  });

  test("a window across today (the coming week) takes what is due in it, unstretched; an open end (after a date) does not", () => {
    const early = brain(Date.parse("2026-09-10T18:00:00Z"));
    const later = early.store.put({ type: "memory", kind: "fact", body: "The zqkiln repair visit.", eventDate: "2026-10-04" });
    const far = early.store.put({ type: "memory", kind: "fact", body: "The zqkiln annual service.", eventDate: "2026-12-01" });
    early.close();
    const c = brain();
    seed(c);
    const week = ask(c, "zqkiln the coming week");
    expect(week.memories.map((m) => m.id)).toEqual([later]);
    expect(week.memories[0]?.timeBy).toBe("due");
    // "After 9/20" is a cutoff on what happened: no reminder date reads it, so neither is taken by one.
    expect(ask(c, "zqkiln after 9/20").memories.map((m) => m.id)).toEqual([]);
    expect(far).toMatch(/^mem_/);
  });

  test("past questions with future reminders present answer as on master: \"what happened this week\", \"what did I do this month\"", () => {
    const early = brain(Date.parse("2026-09-10T18:00:00Z"));
    early.store.put({ type: "memory", kind: "fact", body: "The dentist.", eventDate: "2026-10-04" });
    early.store.put({ type: "memory", kind: "fact", body: "The car service.", eventDate: "2026-10-20" });
    early.store.put({ type: "memory", kind: "fact", body: "The boiler check.", eventDate: "2026-10-03" });
    early.close();
    const c = brain();
    const gutter = c.store.put({ type: "memory", kind: "fact", body: "Fixed the gutter.", occurredOn: "2026-09-29" });
    // Only time: master returns the one thing in the window, and no reminder.
    expect(ask(c, "what happened this week").memories.map((m) => m.id)).toEqual([gutter]);
    expect(ask(c, "what did I do this month").memories.map((m) => m.id)).toEqual([gutter]);
  });

  test("a past question about today reads no reminder dates: \"what did I do today\", \"what happened today\" answer as on master", async () => {
    const early = brain(Date.parse("2026-09-10T18:00:00Z"));
    early.store.put({ type: "memory", kind: "fact", title: "Call the zqbank", body: "Call the zqbank about the card.", eventDate: "2026-10-03" });
    early.close();
    const c = brain();
    const s = new McpServer({ counterpart: c, session: SESSION, scope: "/scope/one", registryDir: join(dir, "store"), now: () => NOW });
    // A daily repeat, written earlier (its anchor) and due every day.
    const daily = (await s.call("remember", { title: "Water the plants", text: "Water the plants every day.", eventDate: "2026-09-01", recurring: "daily" })).structuredContent["id"] as string;
    const fixed = c.store.put({ type: "memory", kind: "fact", body: "Fixed the gate latch.", occurredOn: "2026-10-03" });
    // What master answers: the gate by its event date and the plants note by the day it was written; no reminder by its due date.
    for (const q of ["what did I do today", "what happened today"]) {
      const r = ask(c, q);
      expect({ q, ids: [...r.memories.map((m) => m.id)].sort(), due: r.memories.filter((m) => m.timeBy === "due").length }).toEqual({ q, ids: [daily, fixed].sort(), due: 0 });
    }
    // Not a past question: the reminder due today is there.
    expect(renderFacts(ask(c, "what's on today"))).toContain("Call the zqbank");
  });

  test("\"today\" takes a reminder due today, unless it is done or a newer done memory says it happened; otherwise as on master", () => {
    const early = brain(Date.parse("2026-09-10T18:00:00Z"));
    const bank = early.store.put({ type: "memory", kind: "fact", title: "Call the zqbank", body: "Call the zqbank about the card.", eventDate: "2026-10-03" });
    const paid = early.store.put({ type: "memory", kind: "fact", title: "Pay the zqrates", body: "Pay the zqrates bill.", status: "done", eventDate: "2026-10-03" });
    const launch = early.store.put({ type: "memory", kind: "fact", title: "zqshop launch day: Saturday 3 Oct", body: "zqshop launch day is Saturday 3 Oct.", eventDate: "2026-10-03" });
    early.close();
    const c = brain();
    seed(c);
    const r = ask(c, "what's on today");
    expect(r.memories.map((m) => m.id)).toContain(bank);
    expect(r.memories.find((m) => m.id === bank)?.timeBy).toBe("due");
    expect(renderFacts(r)).toContain("due Sat 10-03 (in the window by this date)");
    expect(r.memories.map((m) => m.id)).toContain(launch);
    expect(r.memories.map((m) => m.id)).not.toContain(paid);
    // A newer done memory says the launch happened (`happenedAlready`): no longer due today.
    const done = c.store.put({ type: "memory", kind: "fact", title: "zqshop launched: 11 pieces sold", body: "The zqshop launched today, 11 pieces sold.", status: "done" });
    const after = ask(c, "what's on today").memories.map((m) => m.id);
    expect(after).toContain(done); // learned today
    expect(after).not.toContain(launch);
    expect(after).toContain(bank);
  });

  // Changed 2026-12-26 (review of #815 kept the undated as results): they still answer, under a label that says no
  // date puts them in the week asked, beside what was told of it on a day before.
  test("forward words do not drop what carries no date: undated plans and decisions still answer, after what is inside, labelled", () => {
    const early = brain(Date.parse("2026-09-10T18:00:00Z"));
    const dinner = early.store.put({ type: "memory", kind: "fact", body: "Dinner with Sam next Thursday at 7 at the Thai place." });
    const launch = early.store.put({ type: "memory", kind: "fact", title: "zqshop launch tomorrow", body: "Decided the zqshop launch goes ahead tomorrow with 11 pieces." });
    const dated = early.store.put({ type: "memory", kind: "fact", body: "Dinner with Sam booked at the Thai place.", eventDate: "2026-10-08" });
    const elsewhere = early.store.put({ type: "memory", kind: "fact", body: "Dinner with Sam last month at the pier.", occurredOn: "2026-09-02" });
    early.close();
    const c = brain();
    seed(c);
    const week = ask(c, "dinner with Sam next week");
    // In the window by its reminder date; the undated plan and the dinner dated last month follow, told before it.
    expect(week.memories.map((m) => m.id)).toEqual([dated]);
    expect(week.time?.outside).toBe(2);
    expect(week.fromBefore?.ahead).toBe(true);
    expect(week.fromBefore?.items.map((m) => m.id).sort()).toEqual([dinner, elsewhere].sort());
    for (const q of ["what did we decide about tomorrow's zqshop launch", "zqshop launch tomorrow"]) {
      const r = ask(c, q);
      expect(r.memories).toEqual([]);
      expect(r.fromBefore?.items.map((m) => m.id)).toEqual([launch]);
    }
  });

  test("a reminder moved out of the window (a settled changed pair) is not listed in it, by either version", () => {
    const early = brain(Date.parse("2026-09-10T18:00:00Z"));
    const old = early.store.put({ type: "memory", kind: "fact", title: "zqdentist Tue 6 Oct", body: "The zqdentist is Tuesday 6 Oct.", eventDate: "2026-10-06" });
    const moved = early.store.put({ type: "memory", kind: "fact", title: "zqdentist moved to Tue 20 Oct", body: "The zqdentist moved to Tuesday 20 Oct.", eventDate: "2026-10-20" });
    early.close();
    const c = brain();
    seed(c);
    expect(settle(c.store, { holds: moved, over: old, how: "changed", why: "the day moved", actor: "session" }).ok).toBe(true);
    const r = ask(c, "zqdentist next week");
    expect(r.memories.map((m) => m.id)).toEqual([]);
    expect(renderFacts(r)).not.toContain("(in the window by this date)");
    // Asked over the 20th, the current one is there by its own date.
    const later = ask(c, "zqdentist between 18 and 22 October");
    expect(later.memories.map((m) => m.id)).toEqual([moved]);
    expect(renderFacts(later)).toContain("due Tue 10-20 (in the window by this date)");
  });

  test("only time, a window ahead: listed by date, soonest first", () => {
    const early = brain(Date.parse("2026-09-10T18:00:00Z"));
    const fri = early.store.put({ type: "memory", kind: "fact", body: "The recital.", eventDate: "2026-10-09" });
    const mon = early.store.put({ type: "memory", kind: "fact", body: "The haircut.", eventDate: "2026-10-05" });
    const wed = early.store.put({ type: "memory", kind: "fact", body: "The plumber comes.", occurredOn: "2026-10-07", status: "planned" });
    early.close();
    const c = brain();
    expect(ask(c, "what's on next week").memories.map((m) => m.id)).toEqual([mon, wed, fri]);
  });

  test("a one-off marked done whose date is today is not still to come; one done with a date ahead is left in, as the wake leaves it", () => {
    const early = brain(Date.parse("2026-09-10T18:00:00Z"));
    const today = early.store.put({ type: "memory", kind: "fact", body: "The zqglaze order, today.", status: "done", eventDate: "2026-10-03" });
    const ahead = early.store.put({ type: "memory", kind: "fact", body: "The zqglaze delivery.", status: "done", eventDate: "2026-10-06" });
    early.close();
    const c = brain();
    seed(c);
    const ids = ask(c, "zqglaze the coming week").memories.map((m) => m.id);
    expect(ids).toContain(ahead);
    expect(ids).not.toContain(today);
  });

  test("a weekly repeat matches by its occurrence in the window, said with the occurrence and how it comes round; a closed occurrence gives way to the next", () => {
    const c = brain();
    seed(c);
    // Anchored on Tuesday 2026-09-01; next week's occurrence is Tuesday 10-06.
    const s = server(c);
    return (async () => {
      const made = body(await s.call("remember", { title: "zqbins out", text: "Put the zqbins out on Tuesday night.", eventDate: "2026-09-01", recurring: "weekly" }));
      const id = made["id"] as string;
      const r = ask(c, "zqbins next week");
      expect(r.memories.map((m) => m.id)).toEqual([id]);
      expect(renderFacts(r)).toContain("due Tue 10-06, every Tuesday (in the window by this date)");
      // Done early (10-06's window is open on 10-03): 10-06 is closed, and 10-13 is outside next week.
      expect(c.prospective.closeOccurrence(id, "2026-10-03")?.occurrence).toBe("2026-10-06");
      expect(ask(c, "zqbins next week").memories.map((m) => m.id)).toEqual([]);
      // Over two weeks, the next one comes in its place.
      const two = renderFacts(ask(c, "zqbins between 4 and 17 October"));
      expect(two).toContain("due Tue 10-13, every Tuesday");
    })();
  });
});

describe("through the recall tool, end to end", () => {
  function server(c: Counterpart): McpServer {
    return new McpServer({ counterpart: c, session: SESSION, scope: "/scope/one", registryDir: join(dir, "store"), now: () => NOW });
  }
  const body = (r: ToolResult): Record<string, unknown> => r.structuredContent;

  test("a reminder remembered for a few days ahead, no occurredOn: \"what's on next week\" and \"what is happening tomorrow\" find it, due <date>", async () => {
    const c = brain();
    seed(c);
    const s = server(c);
    const vet = body(await s.call("remember", { title: "Biscuit's vet, Wed 7 Oct", text: "Biscuit has the vet on Wednesday 7 Oct at 14:30 with Dr. Okafor.", eventDate: "2026-10-07" }))["id"] as string;
    const pickup = body(await s.call("remember", { title: "Pick up the frames", text: "Pick up the framed prints from the shop.", eventDate: "2026-10-04" }))["id"] as string;
    expect(c.store.row(vet)?.occurred_on ?? null).toBeNull();

    const week = body(await s.call("recall", { question: "what's on next week", mode: "facts" }));
    expect(week["ids"]).toEqual([vet]);
    const weekText = String(week["answer"]);
    expect(weekText).toContain("time: next week → 10-05..10-11");
    expect(weekText).toContain("due Wed 10-07 (in the window by this date)");
    expect(weekText).not.toContain("no event date");

    const tomorrow = body(await s.call("recall", { question: "what is happening tomorrow", mode: "facts" }));
    expect(tomorrow["ids"]).toEqual([pickup]);
    expect(String(tomorrow["answer"])).toContain("due Sun 10-04 (in the window by this date)");
  });

  test("a range question returns memories from the whole window, not its last day", async () => {
    const c = brain();
    seed(c);
    const s = server(c);
    const first = body(await s.call("remember", { title: "zqtour opens", text: "The zqtour opened in Fresno.", occurredOn: "2026-09-12" }))["id"] as string;
    const middle = body(await s.call("remember", { title: "zqtour midway", text: "The zqtour reached Reno.", occurredOn: "2026-09-15" }))["id"] as string;
    const last = body(await s.call("remember", { title: "zqtour closes", text: "The zqtour closed in Boise.", occurredOn: "2026-09-18" }))["id"] as string;
    body(await s.call("remember", { title: "zqtour planning", text: "The zqtour was planned.", occurredOn: "2026-08-20" }));
    const out = body(await s.call("recall", { question: "zqtour between 12 and 18 September", mode: "facts" }));
    expect([...(out["ids"] as string[])].sort()).toEqual([first, middle, last].sort());
    const text = String(out["answer"]);
    expect(text).toContain("time: between 12 and 18 September → 09-12..09-18 · 1 more match outside it");
  });

  test("S2: a range of months across a year end, a comma before \"and\", returns the whole span, the end month's last day too", async () => {
    const c = brain();
    seed(c);
    const s = server(c);
    const put = async (title: string, text: string, occurredOn: string): Promise<string> =>
      body(await s.call("remember", { title, text, occurredOn }))["id"] as string;
    const first = await put("zqgarden beds dug", "Dug the zqgarden beds before the frost.", "2025-11-01");
    const middle = await put("zqgarden seed order", "Ordered the zqgarden seeds for spring.", "2026-01-10");
    const last = await put("zqgarden cold frame", "Built the zqgarden cold frame.", "2026-02-28");
    const plan = await put("zqgarden plan", "Sketched the zqgarden plan.", "2025-10-31");
    const sowing = await put("zqgarden first sowing", "Sowed the first zqgarden peas.", "2026-03-01");
    const out = body(await s.call("recall", { question: "zqgarden between November 2025, and February 2026", mode: "facts" }));
    const text = String(out["answer"]);
    expect(text).toContain("3 match · showing 3");
    expect(text).toContain("time: between November 2025, and February 2026 → 2025-11-01..02-28 · 2 more match outside it");
    // The three inside are the results; the day before the window comes only
    // under TW1's labeled before-block; the day after it, not at all.
    const [inside, before = ""] = text.split("outside the window, from before it");
    for (const id of [first, middle, last]) expect(inside).toContain(id);
    expect(inside).not.toContain(plan);
    expect(before).toContain(plan);
    expect(text).not.toContain(sowing);
    expect([...(out["ids"] as string[])].sort()).toEqual([first, middle, last, plan].sort());
  });

  test("S2: a time-only month range returns every memory in the window, whatever it names", async () => {
    const c = brain();
    seed(c);
    const s = server(c);
    const put = async (title: string, text: string, occurredOn: string): Promise<string> =>
      body(await s.call("remember", { title, text, occurredOn }))["id"] as string;
    const early = await put("zqkayak trip", "Paddled the zqkayak loop on the lake.", "2026-03-01");
    const middle = await put("Dentist cleaning", "Teeth cleaned at the downtown dentist, no cavities.", "2026-04-12");
    const late = await put("Fence painted", "Painted the back fence a dark green.", "2026-05-31");
    const outside = await put("Ski weekend", "A weekend of skiing at Kirkwood with friends.", "2026-02-20");
    expect(readTimeAsk("what did I do between March and May", clock)?.rest).toBe("what did I do");
    const out = body(await s.call("recall", { question: "what did I do between March and May", mode: "facts" }));
    const text = String(out["answer"]);
    expect(text).toContain("time: between March and May");
    const [shown = ""] = text.split("outside the window, from before it");
    for (const id of [early, middle, late]) expect(shown).toContain(id);
    expect(shown).not.toContain(outside);
  });
});
