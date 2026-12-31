/**
 * YEAR-SIZED TIMES IN A RECALL QUESTION (2026-12-31): "last year", "this
 * year", "next year", "in 2026", a year standing alone, and a month named
 * with "last" ("last December") open a window, in the store's zone, from the
 * store's today (`src/core/recall/time-ask.ts#yearAsk`, `#relativeMonth`).
 *
 * The readings one by one with the clock pinned in three zones, then through
 * the doors: memories saved by the MCP `remember` tool and asked for by
 * `recall`, the clock in January 2027.
 *
 * Hermetic: every test makes its own temp store and removes it; invented text.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";
import { OPEN_END, OPEN_START, readTimeAsk } from "../src/core/recall/index.js";
import { startOfLocalDay } from "../src/core/time.js";

const ZONES = ["America/Denver", "UTC", "Pacific/Kiritimati"] as const;

/** Noon on `ymd` in `zone`. */
const noon = (ymd: string, zone: string): { now: number; zone: string } => ({ now: startOfLocalDay(ymd, zone) + 12 * 3_600_000, zone });

/** The window as asked, its stretch, and the cue: `from..to sN cue`. */
function read(question: string, clock: { now: number; zone: string }): string {
  const t = readTimeAsk(question, clock);
  if (t === null) return "none";
  if (t.said === null) return `anchor ${t.cue}`;
  return `${t.said.from}..${t.said.to} s${String(t.stretch)} ${t.cue}`;
}

describe("the year readings, in three zones", () => {
  for (const zone of ZONES) {
    for (const today of ["2027-01-01", "2027-01-04"]) {
      test(`${zone}, ${today}: last year is 2026, this year is 2027, next year 2028, exact`, () => {
        const clock = noon(today, zone);
        expect(read("what did we do last year", clock)).toBe("2026-01-01..2026-12-31 s0 last year");
        expect(read("what did we do in 2026", clock)).toBe("2026-01-01..2026-12-31 s0 in 2026");
        expect(read("2026", clock)).toBe("2026-01-01..2026-12-31 s0 2026");
        expect(read("where did I live back in 2025?", clock)).toBe("2025-01-01..2025-12-31 s0 back in 2025");
        // Asked about the past, the year we are in ends today, as "this month" does.
        expect(read("what did we do this year", clock)).toBe(`2027-01-01..${today} s0 this year`);
        expect(read("what happened in 2027", clock)).toBe(`2027-01-01..${today} s0 in 2027`);
        // Asked any other way it is the whole year, so a plan or a reminder later in it is inside.
        expect(read("my goals this year", clock)).toBe("2027-01-01..2027-12-31 s0 this year");
        expect(read("what's due in 2027", clock)).toBe("2027-01-01..2027-12-31 s0 in 2027");
        // "Was planned" and "were my goals" ask about plans, not about what has happened.
        expect(read("what was planned for this year", clock)).toBe("2027-01-01..2027-12-31 s0 this year");
        expect(read("what were my goals this year", clock)).toBe("2027-01-01..2027-12-31 s0 this year");
        expect(read("what's planned next year", clock)).toBe("2028-01-01..2028-12-31 s0 next year");
        // The month named with "last": the December just gone, stretched as a month is, and the same one "in December" names.
        expect(read("what happened last December", clock)).toBe("2026-12-01..2026-12-31 s2 last December");
        expect(read("what happened in December", clock)).toBe("2026-12-01..2026-12-31 s2 in December");
        // Asked in January, "last January" is a year back: the most recent one before the month we are in.
        expect(read("what happened last January", clock)).toBe("2026-01-01..2026-01-31 s2 last January");
        expect(read("what happened in October last year", clock)).toBe("2026-10-01..2026-10-31 s2 October last year");
      });
    }

    test(`${zone}, mid-year: the same readings from 2027-07-15`, () => {
      const clock = noon("2027-07-15", zone);
      expect(read("what did we do last year", clock)).toBe("2026-01-01..2026-12-31 s0 last year");
      expect(read("what did we do this year", clock)).toBe("2027-01-01..2027-07-15 s0 this year");
      expect(read("my goals this year", clock)).toBe("2027-01-01..2027-12-31 s0 this year");
      expect(read("what did we do in 2026", clock)).toBe("2026-01-01..2026-12-31 s0 in 2026");
      expect(read("what's planned next year", clock)).toBe("2028-01-01..2028-12-31 s0 next year");
      // December has not come this year: the one gone, as "in December" reads it.
      expect(read("what happened last December", clock)).toBe("2026-12-01..2026-12-31 s2 last December");
      expect(read("what happened in December", clock)).toBe("2026-12-01..2026-12-31 s2 in December");
      // A month already gone this year is this year's.
      expect(read("what happened last March", clock)).toBe("2027-03-01..2027-03-31 s2 last March");
      // The month we are in: "last July" is a year back, where "in July" is this one.
      expect(read("what happened last July", clock)).toBe("2026-07-01..2026-07-31 s2 last July");
      expect(read("what happened in July", clock)).toBe("2027-07-01..2027-07-31 s2 in July");
      // A month wholly still to come is exact, as "next month" is.
      expect(read("what's on this December", clock)).toBe("2027-12-01..2027-12-31 s0 this December");
      expect(read("what's on next March", clock)).toBe("2028-03-01..2028-03-31 s0 next March");
      expect(read("what's on next September", clock)).toBe("2027-09-01..2027-09-30 s0 next September");
    });
  }

  test("one instant, two years: at 2026-12-31 12:00 UTC Kiritimati is already in 2027", () => {
    const now = Date.parse("2026-12-31T12:00:00Z");
    expect(read("what did we do last year", { now, zone: "UTC" })).toBe("2025-01-01..2025-12-31 s0 last year");
    expect(read("what did we do last year", { now, zone: "America/Denver" })).toBe("2025-01-01..2025-12-31 s0 last year");
    expect(read("what did we do last year", { now, zone: "Pacific/Kiritimati" })).toBe("2026-01-01..2026-12-31 s0 last year");
    expect(read("what happened last December", { now, zone: "UTC" })).toBe("2025-12-01..2025-12-31 s2 last December");
    expect(read("what happened last December", { now, zone: "Pacific/Kiritimati" })).toBe("2026-12-01..2026-12-31 s2 last December");
    expect(read("what did we do this year", { now, zone: "Pacific/Kiritimati" })).toBe("2027-01-01..2027-01-01 s0 this year");
    expect(read("what did we do this year", { now, zone: "America/Denver" })).toBe("2026-01-01..2026-12-31 s0 this year");
  });
});

describe("the rest of the year words", () => {
  const clock = noon("2027-01-04", "America/Denver");

  test("rolling years run from today, not by the calendar", () => {
    expect(read("what changed in the last year", clock)).toBe("2026-01-04..2027-01-04 s0 in the last year");
    expect(read("what changed over the past year", clock)).toBe("2026-01-04..2027-01-04 s0 over the past year");
    expect(read("what changed the last year", clock)).toBe("2026-01-04..2027-01-04 s0 the last year");
    expect(read("what changed in the past two years", clock)).toBe("2025-01-04..2027-01-04 s0 the past two years");
    expect(read("what is coming in the next year", clock)).toBe("2027-01-04..2028-01-04 s0 in the next year");
    expect(read("what did we do earlier this year", clock)).toBe("2027-01-01..2027-01-04 s0 earlier this year");
    expect(read("what is due later this year", clock)).toBe("2027-01-04..2027-12-31 s0 later this year");
  });

  test("a word that bounds a date bounds a year", () => {
    expect(read("what have we built since last year", clock)).toBe("2026-01-01..2027-01-04 s0 since last year");
    expect(read("what did I like before last year", clock)).toBe(`${OPEN_START}..2025-12-31 s0 before last year`);
    expect(read("what did I like before 2026", clock)).toBe(`${OPEN_START}..2025-12-31 s0 before 2026`);
    expect(read("what have we built since 2025", clock)).toBe("2025-01-01..2027-01-04 s0 since 2025");
    expect(read("what changed after 2025", clock)).toBe(`2026-01-01..${OPEN_END} s0 after 2025`);
    expect(read("where did I work as of 2025", clock)).toBe(`${OPEN_START}..2025-12-31 s0 as of 2025`);
    expect(read("what was done by December last year", clock)).toBe(`${OPEN_START}..2026-12-31 s0 by December last year`);
    expect(read("what happened since last December", clock)).toBe("2026-12-01..2027-01-04 s2 since last December");
  });

  test("two years named together are one window", () => {
    expect(read("what happened last year and this year", clock)).toBe("2026-01-01..2027-01-04 s0 last year and this year");
    expect(read("my plans for last year and this year", clock)).toBe("2026-01-01..2027-12-31 s0 last year and this year");
    expect(read("what happened in 2025 and 2026", clock)).toBe("2025-01-01..2026-12-31 s0 in 2025 and 2026");
    expect(read("what happened between 2025 and 2026", clock)).toBe("2025-01-01..2026-12-31 s0 between 2025 and 2026");
  });

  test("a narrower time in the same question is the time", () => {
    expect(read("what did I say yesterday about this year", clock)).toBe("2027-01-03..2027-01-03 s0 yesterday");
    expect(read("what happened in December 2026", clock)).toBe("2026-12-01..2026-12-31 s2 in December 2026");
    expect(read("what happened on 9/21/2026", clock)).toBe("2026-09-21..2026-09-21 s0 9/21/2026");
    expect(read("what happened on 2026-12-30", clock)).toBe("2026-12-30..2026-12-30 s0 2026-12-30");
    expect(read("what happened last week of 2026", clock)).toContain("last week");
    // The time words leave the question; the rest is what is searched.
    expect(readTimeAsk("what did we plant last year in the orchard", clock)?.rest).toBe("what did we plant in the orchard");
    expect(readTimeAsk("what did we plant in 2026 in the orchard", clock)?.rest).toBe("what did we plant in the orchard");
  });

  test("a number that is not a year opens no window", () => {
    for (const q of [
      "what about the 2026 budget",
      "write it in 2000 words",
      "it cost $2026",
      "we sold it for 2000",
      "sales went from 2000 to 3500",
      "cut it by 2000",
      "ticket #2024 status",
      "the build 4.2026 notes",
      "order 2024-77 arrived",
      "room 2025",
      "what is in 2099",
      "invoice 12/2026",
      "may I ask about last may",
      "the last March of the band",
      // A count of what follows, as a range's year end refuses it.
      "write it in 2000 characters",
      "we grew from 2000 customers",
      // A thing a year names, not the year: what was said about it since is part of the answer.
      "what do I owe on last year's taxes",
      "this year's goals",
      "2026's budget",
      "last December's trip",
      "the taxes for 2026",
      "my goals for 2027",
      // The last year of something.
      "my last year at the mill",
      "the last year of school",
    ]) {
      expect([q, read(q, clock)]).toEqual([q, "none"]);
    }
  });
});

describe("through the doors, in January 2027", () => {
  const ZONE = "America/Denver";
  let root: string;
  let clock = 0;
  let s: McpServer;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "counterparts-year-windows-"));
    clock = 0;
    s = openServer({ dir: join(root, "store"), registryDir: join(root, "store"), snapshotsDir: join(root, "snaps"), session: "sess_year_windows", scope: "/proj/orchard", scopesFile: join(root, "scopes.json"), now: () => clock, storeNow: () => clock, timeZone: ZONE });
  });
  afterEach(() => {
    s.counterpart.close();
    rmSync(root, { recursive: true, force: true });
  });

  async function told(on: string, text: string, more: Record<string, unknown> = {}): Promise<string> {
    clock = noon(on, ZONE).now;
    const r = (await s.call("remember", { text, ...more })).structuredContent;
    expect([text, r["stored"]]).toEqual([text, true]);
    return String(r["id"]);
  }

  async function ask(question: string, at: string): Promise<{ text: string; time: string; ids: string[]; before: string }> {
    clock = noon(at, ZONE).now;
    const text = String((await s.call("recall", { question, mode: "facts" })).structuredContent["answer"]);
    const lines = text.split("\n");
    const cut = lines.findIndex((l) => /outside the window|not dated in the time asked|not in the time asked|told before/.test(l));
    const main = cut < 0 ? lines : lines.slice(0, cut);
    return {
      text,
      time: lines.find((l) => l.startsWith("time: ")) ?? "",
      ids: main.filter((l) => /^\d+\. /.test(l)).map((l) => /mem_[0-9a-f]+/.exec(l)?.[0] ?? "?"),
      before: cut < 0 ? "" : lines.slice(cut).join("\n"),
    };
  }

  /** Told across the turn of the year: what happened and when it was said, late 2026 and early 2027. */
  async function seed(): Promise<Record<"y2025" | "spring" | "november" | "dec30" | "dec31" | "jan1" | "jan2" | "jan3" | "plan", string>> {
    // What the store holds besides: other things, told at other times, so the topic word means something.
    for (const [i, text] of FILLER.entries()) await told(`2026-0${String(i + 1)}-15`, text);
    const y2025 = await told("2026-02-10", "Planted the first zqorchard row of plum trees.", { occurredOn: "2025-04-12", status: "done" });
    const spring = await told("2026-04-20", "Grafted the zqorchard apple trees with the new scions.", { occurredOn: "2026-04-18", status: "done" });
    const november = await told("2026-11-08", "Mulched the zqorchard beds before the frost.", { occurredOn: "2026-11-07", status: "done" });
    const dec30 = await told("2026-12-30", "Mended the zqorchard fence by the lane.", { occurredOn: "2026-12-30", status: "done" });
    const dec31 = await told("2026-12-31", "Counted the zqorchard beehives on the last day of the year.", { occurredOn: "2026-12-31", status: "done" });
    const jan1 = await told("2027-01-01", "Walked the zqorchard rows on New Year's morning.", { occurredOn: "2027-01-01", status: "done" });
    const jan2 = await told("2027-01-02", "Ordered zqorchard cherry saplings from the nursery.", { occurredOn: "2027-01-02", status: "done" });
    const jan3 = await told("2027-01-03", "Sharpened the zqorchard pruning saws.", { occurredOn: "2027-01-03", status: "done" });
    const plan = await told("2027-01-03", "Build the zqorchard cold store.", { occurredOn: "2027-09", status: "planned" });
    return { y2025, spring, november, dec30, dec31, jan1, jan2, jan3, plan };
  }

  const FILLER = [
    "Ana keeps tomatoes on the balcony.",
    "The library card runs out in spring.",
    "Ben takes the early train on weekdays.",
    "The bike has a slow puncture again.",
    "The piano was tuned by a neighbour.",
    "The attic ladder squeaks on the third rung.",
    "The kettle whistles a little flat.",
    "Lena borrowed the long extension lead.",
    "The front step needs a coat of paint.",
  ];

  const sorted = (ids: string[]): string[] => [...ids].sort();

  test("\"what did we do last year\": all of 2026 and nothing of 2025 or 2027, Dec 31 in and Jan 1 out", async () => {
    const m = await seed();
    for (const at of ["2027-01-01", "2027-01-04"]) {
      const got = await ask("what did we do last year", at);
      // The header says the window in words, exact: no stretch pulls New Year's Day in.
      expect(got.time).toBe("time: last year → 2026-01-01..2026-12-31");
      // The year alone is the question: everything dated or told in 2026, and nothing dated in 2025 or 2027.
      for (const id of [m.spring, m.november, m.dec30, m.dec31]) expect([at, id, got.text.includes(id)]).toEqual([at, id, true]);
      for (const id of [m.y2025, m.jan1, m.jan2, m.jan3, m.plan]) expect([at, id, got.text.includes(id)]).toEqual([at, id, false]);
    }
  });

  test("\"in 2026\" with a topic: the same year, and the header counts what matched outside it", async () => {
    const m = await seed();
    const got = await ask("what happened in the zqorchard in 2026", "2027-01-04");
    expect(got.time).toStartWith("time: in 2026 → 2026-01-01..2026-12-31");
    expect(sorted(got.ids)).toEqual(sorted([m.spring, m.november, m.dec30, m.dec31]));
    expect(got.time).toMatch(/· \d+ more match outside it/);
    // The best few from before the year are still in sight, under their own label; nothing from after it.
    expect(got.before).toContain(m.y2025);
    expect(got.before).not.toContain(m.jan2);
    // A year standing alone is the same window.
    const bare = await ask("2026", "2027-01-04");
    expect(bare.time).toStartWith("time: 2026 → 2026-01-01..2026-12-31");
    for (const id of [m.spring, m.november, m.dec30, m.dec31]) expect([id, bare.text.includes(id)]).toEqual([id, true]);
    for (const id of [m.y2025, m.jan1, m.jan2, m.jan3, m.plan]) expect([id, bare.text.includes(id)]).toEqual([id, false]);
  });

  test("\"this year\", asked about the past: January 1 to today, Dec 31 out and Jan 1 in", async () => {
    const m = await seed();
    const got = await ask("what did we do in the zqorchard this year", "2027-01-04");
    expect(got.time).toStartWith("time: this year → 01-01..01-04");
    // The plan told on Jan 3 is for September: not something done this year so far.
    expect(sorted(got.ids)).toEqual(sorted([m.jan1, m.jan2, m.jan3]));
    // On New Year's Day itself it is that day, as a past question, not today's plan list.
    const first = await ask("what did we do in the zqorchard this year", "2027-01-01");
    expect(first.time).toStartWith("time: this year → 01-01");
    expect(first.ids).toEqual([m.jan1]);
  });

  test("\"this year\", asked forward: the whole year, the September plan inside", async () => {
    const m = await seed();
    const got = await ask("zqorchard plans this year", "2027-01-04");
    expect(got.time).toStartWith("time: this year → 01-01..12-31");
    expect(got.ids).toContain(m.plan);
    expect(got.ids).not.toContain(m.dec31);
    expect(got.ids).not.toContain(m.november);
  });

  test("\"my goals this year\", asked on Jan 4: what was told in December with no date follows, under its own label", async () => {
    await seed();
    const december = await told("2026-12-28", "A zqcellar goal: dig the root cellar out before the first frost.");
    const january = await told("2027-01-02", "Measured the zqcellar wall for the new shelves.", { occurredOn: "2027-01-02", status: "done" });
    const got = await ask("my zqcellar goals this year", "2027-01-04");
    expect(got.time).toStartWith("time: this year → 01-01..12-31");
    expect(got.ids).toEqual([january]);
    // Not dropped: the December goal is shown after the year's own, labelled as told before it.
    expect(got.before).toContain(december);
    // Asked about the past, the year is a fence up to today, with the best few from before it.
    const past = await ask("what did we decide about the zqcellar this year", "2027-01-04");
    expect(past.time).toStartWith("time: this year → 01-01..01-04");
    expect(past.ids).toEqual([january]);
    expect(past.before).toContain(december);
  });

  test("\"last December\": December 2026, stretched two days each side as a month is", async () => {
    const m = await seed();
    const got = await ask("what happened in the zqorchard last December", "2027-01-04");
    expect(got.time).toStartWith("time: last December → 2026-12-01..2026-12-31, stretched 2 days each side");
    // Jan 1 and 2 are inside the stretch, as "last month" has always read; Jan 3 and November are not.
    expect(sorted(got.ids)).toEqual(sorted([m.dec30, m.dec31, m.jan1, m.jan2]));
    expect(got.ids).not.toContain(m.jan3);
    expect(got.ids).not.toContain(m.november);
  });

  test("a year that holds no match for the topic is not a bare empty answer: the best from outside it follows, labelled", async () => {
    await seed();
    const only2027 = await told("2027-01-02", "Hung the zqlantern in the barn doorway.", { occurredOn: "2027-01-02", status: "done" });
    const got = await ask("where is the zqlantern last year", "2027-01-04");
    expect(got.time).toStartWith("time: last year → 2026-01-01..2026-12-31");
    expect(got.ids).toEqual([]);
    expect(got.time).toContain("1 more match outside it");
    // A stated year is the person's fence, as a stated month is, and an empty one hides nothing: the header counts
    // what matched outside it, and the best of it follows under a label that says it is not from the time asked.
    expect(got.text).toContain("Nothing matched inside the time asked.");
    expect(got.text).toContain("nothing from the time asked; from after it instead (the best 1 of 1; not in the time asked):");
    expect(got.before).toContain(only2027);
    // Asked without the year, it is there.
    expect((await ask("where is the zqlantern", "2027-01-04")).ids).toEqual([only2027]);
  });
});
