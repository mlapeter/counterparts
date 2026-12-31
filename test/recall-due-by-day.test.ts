/**
 * "WHAT DO I HAVE TO DO BY FRIDAY?" (2026-12-26): with no topic, and not about the past, a bound still to come lists
 * what is due from today to then, soonest first, with what is overdue and still owed marked. Every memory is written
 * through `remember` and every question asked through `recall`, as a session's own calls. Hermetic: a fresh temp dir
 * per test, removed after; invented text.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";
import { SCOPES_VERSION } from "../src/adapters/scopes.js";

/** A Wednesday. */
const NOW = "2026-12-16T18:00:00Z";
let root: string;
let clock = 0;
let s: McpServer;

const serve = (scope = "/proj/kiln"): McpServer =>
  openServer({ dir: join(root, "store"), registryDir: join(root, "store"), snapshotsDir: join(root, "snaps"), session: `sess_${scope.slice(-4)}`, scope, scopesFile: join(root, "scopes.json"), now: () => clock, storeNow: () => clock, timeZone: "UTC" });

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "counterparts-due-by-"));
  clock = Date.parse("2026-11-02T12:00:00Z");
  s = serve();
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
      expect(got.text).toEndWith('\n\nThis lists what is due before Thu 2027-01-14. For "my trip" itself, ask about it by name.');
    }
    const fair = await ask("What's due before the school fair on Friday?");
    expect(fair.ids).toEqual([m.overdue, m.today]);
    expect(fair.text).toEndWith('\n\nThis lists what is due before Fri 12-18. For "the school fair" itself, ask about it by name.');
    // A day of its own is no event.
    expect((await ask("What do I have to do before Friday?")).text).not.toContain("ask about it by name");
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
    expect(missed.text).toContain("due Sat 12-19, every Saturday, 1 day overdue, next Sat 12-26");
  });

  test("overdue only while it is still owed: done, closed, or a fact whose day went by is not listed", async () => {
    const m = await seed();
    await told("2026-12-12", "Paid the glaze supplier.", { updates: m.overdue, status: "done", occurredOn: "2026-12-12" });
    // More than a week late: not in "Coming up", nor in the list (its own line is below).
    const old = await task("2026-11-20", "Renew the library card.", "2026-12-04");
    const quiet = await told("2026-12-05", "The street market is on the tenth.", { eventDate: "2026-12-10" });
    const open = await told("2026-12-05", "Ask Priya about the hall.", { eventDate: "2026-12-09", unresolved: true });
    const got = await ask("What do I have to do by Friday?");
    expect(got.ids).toEqual([open, m.today, m.friday]);
    expect(got.text).not.toContain(quiet);
    expect(got.ids).not.toContain(old);
    expect(got.text).toContain("due Wed 12-09, overdue");
  });

  test("overdue shows when the reminder's day is also the day it is for", async () => {
    const id = await task("2026-12-03", "Lunch with Noor to return the keys.", "2026-12-12", { occurredOn: "2026-12-12" });
    const got = await ask("What do I have to do by Friday?");
    expect(got.ids).toEqual([id]);
    expect(got.text).toContain("for Sat 12-12 · due Sat 12-12, overdue");
  });

  test("reminders more than a week late: one line says how many are still open, each once, and its ids open them", async () => {
    const line = (text: string): string | undefined => text.split("\n").find((l) => l.startsWith("older: "));
    const open = await task("2026-11-10", "Renew the library card at the desk.", "2026-11-20");
    // Nothing due by then, and nothing overdue: the line is there too.
    const one = await ask("What do I have to do by Friday?");
    expect(one.text).toContain("Nothing with a date is due or planned by then, and nothing from the last week is overdue.");
    expect(line(one.text)).toBe(`older: 1 reminder more than a week late is still open; to read it, recall with ids: ${open}`);

    // The same one saved again; one moved to a day still to come; one done; one closed; a fact nobody owes; a repeat; one eight days late, one seven.
    await task("2026-11-11", "Renew the library card, at the desk.", "2026-11-20");
    const first = await task("2026-11-10", "Ask Priya about renting the hall.", "2026-11-25");
    const moved = await task("2026-11-26", "Ask Priya about renting the hall, she is back in January.", "2027-01-08", { updates: first });
    const form = await task("2026-11-10", "Send Omar the signed lease.", "2026-11-22");
    await told("2026-11-22", "Sent Omar the signed lease.", { updates: form, status: "done", occurredOn: "2026-11-22" });
    const thread = await told("2026-11-10", "Which glaze did Lena pick for the bowls?", { eventDate: "2026-11-24", unresolved: true });
    await told("2026-11-25", "Lena picked the celadon glaze for the bowls.", { updates: thread, unresolved: false });
    await told("2026-11-10", "The street market is on the square.", { eventDate: "2026-11-21" });
    await task("2026-11-10", "The recycling and the bins go out on the kerb.", "2026-11-15", { recurring: "monthly" });
    const eight = await task("2026-11-10", "Book the ferry for the spring trip.", "2026-12-08");
    const seven = await task("2026-11-10", "Oil the hinges on the garden gate.", "2026-12-09");
    const got = await ask("What do I have to do by Friday?");
    expect(got.ids[0]).toBe(seven);
    expect(line(got.text)).toBe(`older: 2 reminders more than a week late are still open; to read them, recall with ids: ${eight}, ${open}`);
    expect(got.text).not.toContain(moved);
    const ids = /ids: (.*)$/.exec(line(got.text) as string)?.[1]?.split(", ") as string[];
    const read = JSON.stringify((await s.call("recall", { ids })).structuredContent);
    expect(read).toContain("Renew the library card at the desk.");
    expect(read).toContain("Book the ferry for the spring trip.");
    // Only in a list of what is due by a day.
    expect(line((await ask("What do I have to do about the ferry by Friday?")).text)).toBeUndefined();
    expect(line((await ask("What's due next week?")).text)).toBeUndefined();
  });

  test("more than ten older ones: the newest ten are named, and recall takes them at once", async () => {
    const things = ["Paint the fence", "Phone the clinic", "Sweep the chimney", "Order new filters", "Mail the parcel", "Water the ferns", "Sort the receipts", "Fix the hall lamp", "Call the roofer", "Wash the curtains", "Sharpen the shears", "Empty the attic"];
    const made: string[] = [];
    for (const [i, t] of things.entries()) made.push(await task("2026-11-08", `${t} before the visitors come.`, `2026-11-${String(10 + i)}`));
    const text = (await ask("What do I have to do by Friday?")).text;
    const newest = [...made].reverse().slice(0, 10);
    expect(text).toContain(`older: 12 reminders more than a week late are still open; to read the newest 10, recall with ids: ${newest.join(", ")}\n`);
    const read = await s.call("recall", { ids: newest });
    expect(read.isError ?? false).toBe(false);
    for (const id of newest) expect(JSON.stringify(read.structuredContent)).toContain(id);
  });

  test("another folder's overdue and older reminders are found from here, whatever its setting, as any asked recall finds them", async () => {
    const shed = serve("/proj/shed");
    const kiln = s;
    s = shed;
    const older = await task("2026-11-10", "Renew the library card at the desk.", "2026-11-20");
    const late = await task("2026-11-10", "Return the borrowed drill to Omar.", "2026-12-12");
    shed.counterpart.close();
    s = kiln;
    for (const mode of ["on", "off", "paused", "observer"]) {
      writeFileSync(join(root, "scopes.json"), JSON.stringify({ version: SCOPES_VERSION, scopes: { "/proj/shed": { mode, since: "2026-12-01T00:00:00Z" } } }));
      const got = await ask("What do I have to do by Friday?");
      expect([mode, got.ids, got.text.includes(`recall with ids: ${older}\n`)]).toEqual([mode, [late], true]);
      expect([mode, (await ask("borrowed drill for Omar")).ids]).toEqual([mode, [late]]);
    }
  });

  test("a plan dated by the day it is for counts; nothing due says none", async () => {
    const none = await ask("What do I have to do by Friday?");
    expect(none.ids).toEqual([]);
    expect(none.text).toContain("Nothing with a date is due or planned by then, and nothing from the last week is overdue.");
    const dinner = await told("2026-12-10", "Dinner with Sam at the noodle place.", { occurredOn: "2026-12-17", status: "planned" });
    expect((await ask("What do I have to do by Friday?")).ids).toEqual([dinner]);
  });

  test("before May is the May to come, not the one gone; asked about the past, it is the one gone", async () => {
    const m = await seed();
    const april = await task("2026-12-05", "The allotment rent goes to the council.", "2027-04-10");
    const all = [m.overdue, m.today, m.friday, m.sunday, m.monthEnd];
    for (const [q, to, ids] of [
      ["Is there anything due before May?", "2027-04-30", [...all, m.trip, m.january, april]],
      ["What do I have to do before January?", "12-31", all],
      ["What's due before the end of April?", "2027-04-30", [...all, m.trip, m.january, april]],
    ] as const) {
      const got = await ask(q);
      expect([q, got.ids]).toEqual([q, [...ids]]);
      expect(got.time).toEndWith(` → 12-16..${to}`);
    }
    expect((await ask("What did we plan before May?")).time).toBe("time: before May → through 04-30");
  });

  test("by today also takes what was told today with no day, planned or left open; by Friday doesn't", async () => {
    const m = await seed();
    const bank = await told("2026-12-16", "I need to call the bank back today.", { status: "planned" });
    const cleaning = await told("2026-12-16", "Still have to pick up the dry cleaning this evening.", { unresolved: true });
    await told("2026-12-16", "Called the plumber about the boiler.", { status: "done" });
    await told("2026-12-16", "Theo likes his coffee black.");
    await told("2026-12-15", "I need to find the bicycle pump.", { status: "planned" });
    for (const q of ["What do I have to do by today?", "What do I have to do by the end of today?"]) {
      const got = await ask(q);
      expect(got.ids[0]).toBe(m.overdue);
      expect([q, [...got.ids.slice(1)].sort()]).toEqual([q, [m.today, bank, cleaning].sort()]);
    }
    expect((await ask("What do I have to do by Friday?")).ids).toEqual([m.overdue, m.today, m.friday]);
  });

  test("an appointment with its own day and no status is in the list; one told after its day, or done, isn't", async () => {
    const dentist = await told("2026-12-10", "The dentist appointment is at nine.", { occurredOn: "2026-12-18" });
    const lunch = await told("2026-12-16", "Lunch with Lena is at one.", { occurredOn: "2026-12-16" });
    await told("2026-12-16", "Fixed the kitchen sink with a new washer.", { occurredOn: "2026-12-16", status: "done" });
    await told("2026-12-16", "The concert was on Tuesday evening.", { occurredOn: "2026-12-15" });
    expect((await ask("What do I have to do by Friday?")).ids).toEqual([lunch, dentist]);
    expect((await ask("What do I have to do by today?")).ids).toEqual([lunch]);
  });

  test("other ways to ask the same", async () => {
    const m = await seed();
    for (const q of ["What are my to-dos by Friday?", "Show me what's due by Friday, please.", "Please show what I have to do by Friday.", "What am I supposed to do by Friday?", "What's still open by Friday?", "What do I have to do by 12/18?", "What's due by 12/18?"]) {
      const got = await ask(q);
      expect([q, got.ids]).toEqual([q, [m.overdue, m.today, m.friday]]);
      expect(got.time).toEndWith(" → 12-16..12-18");
    }
  });
});

describe("as it was", () => {
  test("by a person on a day is about the person: only \"before\" takes what comes before \"on\" for the day's", async () => {
    await seed();
    const slides = await told("2026-12-05", "Theo planned the talk on kilns.", { occurredOn: "2026-12-18", status: "planned" });
    const got = await ask("What's planned by Theo on Friday?");
    expect(got.time).not.toContain("by Theo");
    expect(got.ids[0]).toBe(slides);
    const letter = await told("2026-12-05", "The newsletter goes out with a photo of the kiln.", { eventDate: "2026-12-22" });
    expect((await ask("What should I finish before this week's newsletter?")).ids).toEqual([letter]);
  });

  test("asked about the past, never this list", async () => {
    await seed();
    for (const q of [
      "What did I finish by Friday?", "What was due by Friday?", "What did I get done by Friday?", "What had I done by Friday?", "What was I supposed to do by Friday?", "What got done by Friday?",
      "What did I have to do before the weekend?", "What was planned before May?", "What did we plan before May?", "What did I do before my trip on the 14th?", "What had to be done by today?", "What was still open by 12/18?", "What did I do by the end of today?",
    ]) {
      const got = await ask(q);
      expect([q, / → 12-16\.\./.test(got.time), got.text.includes("overdue"), got.text.includes("older: ")]).toEqual([q, false, false, false]);
    }
  });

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

describe("undated plans after the list: shown by the results' own rules", () => {
  /** The words a memory is shown with in an answer: its lines after the one that names it. */
  const shown = (text: string, id: string): string[] => {
    const lines = text.split("\n");
    const at = lines.findIndex((l) => l.includes(id));
    const end = lines.findIndex((l, i) => i > at && !l.startsWith("   "));
    return at < 0 ? [] : lines.slice(at + 1, end < 0 ? undefined : end);
  };

  test("another folder's, whatever its setting: found where a question about it finds it as a result", async () => {
    const kiln = s;
    s = serve("/proj/shed");
    const dinner = await told("2026-12-10", "Dinner next Thursday with Omar at the noodle place.", { status: "planned" });
    s.counterpart.close();
    s = kiln;
    for (const mode of ["on", "off", "paused", "observer"]) {
      writeFileSync(join(root, "scopes.json"), JSON.stringify({ version: SCOPES_VERSION, scopes: { "/proj/shed": { mode, since: "2026-12-01T00:00:00Z" } } }));
      const about = await ask("dinner with Omar at the noodle place");
      expect([mode, about.ids]).toEqual([mode, [dinner]]);
      const plans = await ask("What are my plans next week?");
      expect(plans.text).toContain("planned, with no date given (the newest 1 of 1):");
      expect([mode, shown(plans.text, dinner)]).toEqual([mode, shown(about.text, dinner)]);
    }
  });

  test("told in confidence: the request not to pass it on is shown with it, as in a result", async () => {
    const party = await told("2026-12-10", `A surprise dinner for Lena next Thursday at the noodle place. ${"Omar books the long table by the window and Priya brings the cake and the candles. ".repeat(12)}Please don't tell Lena about it, she thinks we are all away.`, { status: "planned" });
    const about = shown((await ask("surprise dinner at the noodle place")).text, party);
    const plans = shown((await ask("What are my plans next week?")).text, party);
    expect(about.join(" ")).toContain("don't tell Lena");
    expect(plans.join(" ")).toContain("don't tell Lena");
  });

  test("a deleted one is not shown", async () => {
    const dinner = await told("2026-12-10", "Dinner next Thursday with Omar at the noodle place.", { status: "planned" });
    expect((await ask("What are my plans next week?")).text).toContain(dinner);
    expect(((await s.call("remember", { remove: { id: dinner } })).structuredContent["remove"] as { ok?: boolean }).ok).toBe(true);
    expect((await ask("What are my plans next week?")).text).not.toContain(dinner);
  });
});
