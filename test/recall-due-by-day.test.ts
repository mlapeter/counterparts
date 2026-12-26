/**
 * "WHAT DO I HAVE TO DO BY FRIDAY?" (2026-12-26): with no topic, and not about the past, a bound still to come lists
 * what is due from today to then, soonest first, with what is overdue and still owed marked. Every memory is written
 * through `remember` and every question asked through `recall`, as a session's own calls. Hermetic: a fresh temp dir
 * per test, removed after; invented text.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";

/** A Wednesday. */
const NOW = "2026-12-16T18:00:00Z";
let root: string;
let clock = 0;
let s: McpServer;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "counterparts-due-by-"));
  clock = Date.parse("2026-11-02T12:00:00Z");
  s = openServer({ dir: join(root, "store"), snapshotsDir: join(root, "snaps"), session: "sess_due_by", scope: "/proj/kiln", now: () => clock, storeNow: () => clock, timeZone: "UTC" });
  // Told before, and today: none of it is due.
  for (const [i, text] of ["Ana grows tomatoes on the balcony.", "The library card runs out in spring.", "Ben takes the early train.", "The bike has a slow puncture.", "The piano was tuned by Lena.", "The attic ladder squeaks."].entries()) await told(`2026-11-0${String(i + 3)}`, text);
  await told("2026-12-16", "Walked the dog by the river this morning.", { occurredOn: "2026-12-16", status: "done" });
});
afterEach(() => {
  s.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});

async function told(on: string, text: string, more: Record<string, unknown> = {}): Promise<string> {
  clock = Date.parse(`${on}T15:00:00Z`);
  const r = (await s.call("remember", { text, ...more })).structuredContent;
  expect([text, r["stored"], r["reason"]]).toEqual([text, true, "minted"]);
  return String(r["id"]);
}
const task = (on: string, text: string, eventDate: string, more: Record<string, unknown> = {}): Promise<string> => told(on, text, { eventDate, remind: "plain", status: "planned", ...more });

async function ask(question: string, at = NOW): Promise<{ text: string; time: string; ids: string[] }> {
  clock = Date.parse(at);
  const text = String((await s.call("recall", { question, mode: "facts" })).structuredContent["answer"]);
  const lines = text.split("\n");
  return { text, time: lines.find((l) => l.startsWith("time: ")) ?? "", ids: lines.filter((l) => /^\d+\. /.test(l)).map((l) => /mem_[0-9a-f]+/.exec(l)?.[0] ?? "?") };
}

/** Told out of order, so the order is the dates'. */
async function seed(): Promise<Record<"overdue" | "today" | "friday" | "sunday" | "trip" | "monthEnd" | "january", string>> {
  const january = await task("2026-12-01", "Renew the van's insurance.", "2027-01-20");
  const monthEnd = await task("2026-12-01", "Send the studio its invoice.", "2026-12-31");
  const friday = await task("2026-12-02", "The tax form has to be in.", "2026-12-18");
  const sunday = await task("2026-12-02", "Return the borrowed drill to Omar.", "2026-12-20");
  const overdue = await task("2026-12-03", "Pay the glaze supplier.", "2026-12-11");
  const today = await task("2026-12-04", "Post the parcel for Noor.", "2026-12-16");
  const trip = await task("2026-12-05", "The trip to Lisbon starts, the flight is at nine.", "2027-01-14");
  return { overdue, today, friday, sunday, trip, monthEnd, january };
}

describe("no topic, a day or a period still to come", () => {
  test("by, until and before Friday: overdue first and marked, then from today up to then, soonest first", async () => {
    const m = await seed();
    const by = await ask("What do I have to do by Friday?");
    expect(by.ids).toEqual([m.overdue, m.today, m.friday]);
    expect(by.time).toBe("time: by Friday → 12-16..12-18");
    expect(by.text).toContain("due Fri 12-11, overdue");
    expect(by.text.match(/, overdue/g)).toHaveLength(1);
    expect(by.text).toContain("due Fri 12-18 (in the window by this date)");
    for (const q of ["What do I have until Friday?", "What's due by Friday?", "What do I need to get done by Friday?", "What has to be done by Friday?", "What should I finish by Friday?", "By Friday, what do I have to do?", "What have I got to do by Friday?", "What do I have to do by Friday, December 18?", "Remind me what needs doing by 2026-12-18.", "What do I have to do by Friday at noon?", "What's left to do by 18 December?"]) expect([q, (await ask(q)).ids]).toEqual([q, [m.overdue, m.today, m.friday]]);
    // Before a day is through the day before it.
    const before = await ask("What do I have to do before Friday?");
    expect(before.time).toBe("time: before Friday → 12-16..12-17");
    expect(before.ids).toEqual([m.overdue, m.today]);
  });

  test("by today is the same list: overdue, and today", async () => {
    const m = await seed();
    for (const q of ["What do I have to do by today?", "What's due by today?", "What has to be done by today?"]) {
      const got = await ask(q);
      expect([q, got.time]).toEqual([q, "time: by today → 12-16"]);
      expect(got.ids).toEqual([m.overdue, m.today]);
    }
  });

  test("a period: by the weekend, next week, the end of the month, the end of the year, January", async () => {
    const m = await seed();
    const week = [m.overdue, m.today, m.friday, m.sunday];
    for (const [q, to, ids] of [
      ["What do I have to do by the weekend?", "12-20", week],
      ["What do I have to do before the weekend?", "12-18", [m.overdue, m.today, m.friday]],
      ["What do I have to do before next week?", "12-20", week],
      ["What do I have to do by next week?", "12-27", week],
      ["What do I have to do by the end of the month?", "12-31", [...week, m.monthEnd]],
      ["What's due before the end of the year?", "12-31", [...week, m.monthEnd]],
      ["What do I have to do by January?", "2027-01-31", [...week, m.monthEnd, m.trip, m.january]],
    ] as const) {
      const got = await ask(q);
      expect([q, got.ids]).toEqual([q, [...ids]]);
      expect(got.time).toEndWith(` → 12-16..${to}`);
    }
  });

  test("before my trip on the 14th: the trip is when, not what about; its own day isn't before it", async () => {
    const m = await seed();
    for (const q of ["What do I have to do before my trip on the 14th?", "What do I have to do before my trip on January 14?"]) {
      const got = await ask(q);
      expect([q, got.ids]).toEqual([q, [m.overdue, m.today, m.friday, m.sunday, m.monthEnd]]);
      expect(got.time).toEndWith(" → 12-16..2027-01-13");
    }
  });

  test("a repeating reminder: its next one inside the time, not once it is past the bound", async () => {
    const m = await seed();
    const weekly = await task("2026-12-05", "The recycling and the bins go out on the kerb.", "2026-12-05", { recurring: "weekly" });
    const sat = await ask("What do I have to do by Saturday?");
    expect(sat.ids).toEqual([m.overdue, m.today, m.friday, weekly]);
    expect(sat.text).toContain("due Sat 12-19, every Saturday (in the window by this date)");
    expect((await ask("What do I have to do by Friday?")).ids).not.toContain(weekly);
    // Sunday: Saturday's was missed, and the next is after the time asked.
    const missed = await ask("What do I have to do by Wednesday?", "2026-12-20T18:00:00Z");
    expect(missed.ids).toContain(weekly);
    expect(missed.text).toContain("due Sat 12-19, every Saturday, overdue");
  });

  test("overdue only while it is still owed: done, closed, or a fact whose day went by is not listed", async () => {
    const m = await seed();
    await told("2026-12-12", "Paid the glaze supplier.", { updates: m.overdue, status: "done", occurredOn: "2026-12-12" });
    // More than a week late: not in "Coming up", nor here.
    const old = await task("2026-11-20", "Renew the library card.", "2026-12-04");
    const quiet = await told("2026-12-05", "The street market is on the tenth.", { eventDate: "2026-12-10" });
    const open = await told("2026-12-05", "Ask Priya about the hall.", { eventDate: "2026-12-09", unresolved: true });
    const got = await ask("What do I have to do by Friday?");
    expect(got.ids).toEqual([open, m.today, m.friday]);
    expect(got.text).not.toContain(quiet);
    expect(got.text).not.toContain(old);
    expect(got.text).toContain("due Wed 12-09, overdue");
  });

  test("a plan dated by the day it is for counts; nothing due says none", async () => {
    const none = await ask("What do I have to do by Friday?");
    expect(none.ids).toEqual([]);
    expect(none.text).toContain("Nothing with a date is due or planned by then, and nothing from the last week is overdue.");
    const dinner = await told("2026-12-10", "Dinner with Sam at the noodle place.", { occurredOn: "2026-12-17", status: "planned" });
    expect((await ask("What do I have to do by Friday?")).ids).toEqual([dinner]);
  });
});

describe("as it was", () => {
  test("a topic, the past, and a bound already gone are read as before", async () => {
    const m = await seed();
    const topic = await ask("What do I have to do about the tax form by Friday?");
    expect(topic.time).toBe("");
    expect(topic.ids[0]).toBe(m.friday);
    expect(topic.text).not.toContain("overdue");
    for (const q of ["What did I finish by Friday?", "What was due by Friday?", "What did I get done by Friday?"]) expect([q, (await ask(q)).time]).toEqual([q, ""]);
    for (const q of ["What did I have until October?", "What do I have until October?"]) expect([q, (await ask(q)).time]).toEqual([q, "time: until October → through 10-31"]);
  });
});
