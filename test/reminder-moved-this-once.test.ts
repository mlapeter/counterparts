/**
 * MOVED, THIS TIME ONLY (2026-12-04, lightly held).
 *
 * A repeating reminder given a new day with `updates` used to move the whole
 * series: the date carried as sent, the repeat inherited, the old anchor
 * cleared — so "this week's backup is Thursday" shifted every later Tuesday
 * to Thursday. Now a new DAY with no `recurring` sent moves one occurrence:
 * that occurrence is closed (`why: moved`), the written memory is a one-off on
 * the new day, and the reminder keeps its anchor, repeat and standing. Moving
 * the whole series is still a path: restate `recurring` beside the new date.
 *
 * Through the real doors: MCP `remember` and `session_end`.
 * Hermetic (CLAUDE.md): a fresh temp dir per test, removed in `afterEach`.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Counterpart } from "../src/core/counterpart.js";
import { RECURRING_META } from "../src/core/prospective/index.js";
import { fadeOf } from "../src/core/physics/index.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { Dashboard } from "../src/adapters/dashboard/index.js";
import { mechanismPanel } from "../src/adapters/dashboard/web/views/mechanism-panel.js";

let dir: string;
const open: { close(): void }[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-moved-once-"));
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

const SESSION = "sess_moved_once";
let clock = Date.parse("2026-10-13T09:00:00Z");

function server(): McpServer {
  const counterpart = Counterpart.open({ dir, now: () => clock, timeZone: "UTC" });
  open.push(counterpart);
  return new McpServer({ counterpart, session: SESSION, scope: "/scope/one", now: () => clock });
}

function dayOf(s: McpServer, date: string, hour = "09:00"): void {
  clock = Date.parse(`${date}T${hour}:00Z`);
  s.counterpart.store.advanceClock(date);
}

async function remember(s: McpServer, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const body = (await s.call("remember", args)).structuredContent;
  expect(body["stored"]).toBe(true);
  return body;
}

const BACKUP = "Every Tuesday, back up the Counterparts store with counterparts backup, before starting the day's work.";

/** A weekly reminder, written Tuesday 13 Oct, anchored on Tuesday 6 Oct. */
async function weekly(s: McpServer): Promise<string> {
  dayOf(s, "2026-10-13");
  const body = await remember(s, { title: "Weekly backup", text: BACKUP, eventDate: "2026-10-06", recurring: "weekly", remind: "plain" });
  return body["id"] as string;
}

/** What the plain lane tells on `at`: [memory, window key]. */
function told(s: McpServer, at: string): [string, string][] {
  return s.counterpart.prospective.plainDue({ at }).map((d) => [d.memoryId, d.windowKey]);
}

describe("updates + a new day at a repeating reminder moves this occurrence only", () => {
  test("weekly, moved Tue 20 → Thu 22 on the Monday: silent Tuesday, said Thursday once, back on Tue 27", async () => {
    const s = server();
    const c = s.counterpart;
    const id = await weekly(s);
    dayOf(s, "2026-10-19");
    const before = c.store.row(id);

    const body = await remember(s, { text: "This week's store backup moves to Thursday; Tuesday is the move.", updates: id, eventDate: "2026-10-22" });
    const moved = body["id"] as string;
    expect(body["reminder"]).toMatchObject({ occurrenceMoved: true, occurrence: "2026-10-20", movedTo: "2026-10-22", recurring: "weekly", from: id, next: "2026-10-27" });
    const note = String((body["reminder"] as Record<string, unknown>)["note"]);
    expect(note).toContain("Moved this occurrence only");
    expect(note).toContain('recurring: "weekly"');
    expect(body["held"]).toBeUndefined();

    // The reminder: same anchor, same repeat, not superseded, not faded.
    const after = c.store.row(id);
    expect(after?.event_date).toBe("2026-10-06");
    expect(c.store.readProse(id).meta[RECURRING_META]).toBe("weekly");
    expect(after?.superseded_by).toBeNull();
    expect(after?.archived).toBe(0);
    expect(fadeOf({ fade: after?.fade ?? 1 })).toBe(fadeOf({ fade: before?.fade ?? 1 }));
    expect(c.store.recurringMemories().map((r) => r.id)).toEqual([id]);

    // The written memory is a one-off on Thursday, plain like the reminder, with its title.
    expect(c.store.row(moved)?.event_date).toBe("2026-10-22");
    expect(c.store.readProse(moved).meta[RECURRING_META]).toBeUndefined();
    expect(c.store.readProse(moved).title).toBe("Weekly backup");

    // Tuesday is silent; Thursday says it once; next Tuesday is on schedule.
    expect(told(s, "2026-10-20")).toEqual([]);
    expect(told(s, "2026-10-22")).toEqual([[moved, "d:2026-10-22"]]);
    expect(c.plainReminders({ at: "2026-10-22" }).map((r) => r.memoryId)).toEqual([moved]);
    expect(told(s, "2026-10-22")).toEqual([]);
    expect(told(s, "2026-10-27")).toEqual([[id, "d:2026-10-27"]]);
    expect(told(s, "2026-11-03")).toEqual([[id, "d:2026-11-03"]]);
  });

  test("monthly, moved mid-month (no window open): the NEXT occurrence moves, the one after stays", async () => {
    const s = server();
    const c = s.counterpart;
    dayOf(s, "2026-10-13");
    const id = (await remember(s, { title: "Monthly invoices", text: "On the 5th of every month, send the invoices.", eventDate: "2026-10-05", recurring: "monthly", remind: "plain" }))["id"] as string;
    dayOf(s, "2026-10-20");
    const body = await remember(s, { text: "November's invoices go out on the 9th instead, after the audit.", updates: id, eventDate: "2026-11-09" });
    const moved = body["id"] as string;
    expect(body["reminder"]).toMatchObject({ occurrenceMoved: true, occurrence: "2026-11-05", movedTo: "2026-11-09", next: "2026-12-05" });
    expect(c.store.row(id)?.event_date).toBe("2026-10-05");
    expect(told(s, "2026-11-05")).toEqual([]);
    expect(told(s, "2026-11-09")).toEqual([[moved, "d:2026-11-09"]]);
    expect(told(s, "2026-12-05")).toEqual([[id, "d:2026-12-05"]]);

    // Through the `coming up` door too: the old 5th is not listed, the 9th is, then December's 5th.
    const comingUp = async (date: string): Promise<{ id: string; due: string }[]> => {
      dayOf(s, date);
      const out = (await s.call("recall", { handle: "coming up" })).structuredContent;
      return ["today", "overdue", "later"].flatMap((k) => (out[k] as { id: string; due: string }[]).map((r) => ({ id: r.id, due: r.due })));
    };
    expect(await comingUp("2026-11-03")).toEqual([]);
    expect(await comingUp("2026-11-05")).toEqual([]);
    expect(await comingUp("2026-11-07")).toEqual([{ id: moved, due: "2026-11-09" }]);
    expect(await comingUp("2026-12-03")).toEqual([{ id, due: "2026-12-05" }]);
    expect(c.prospective.horizon({ at: "2026-11-05" }).items).toEqual([]);
  });

  test("moved twice at the reminder's id (Thu, then Fri): the Friday one-off replaces the Thursday one", async () => {
    const s = server();
    const c = s.counterpart;
    const id = await weekly(s);
    dayOf(s, "2026-10-19");
    const first = await remember(s, { text: "This week's store backup moves to Thursday the 22nd.", updates: id, eventDate: "2026-10-22" });
    const thu = first["id"] as string;
    expect(String((first["reminder"] as Record<string, unknown>)["note"])).toContain(`use ${thu}`);
    const again = await remember(s, { text: "This week's store backup moves again, to Friday the 23rd.", updates: id, eventDate: "2026-10-23" });
    const fri = again["id"] as string;
    expect(again["reminder"]).toMatchObject({ occurrenceMoved: true, occurrence: "2026-10-20", movedTo: "2026-10-23", alsoClosed: [thu] });
    expect(String((again["reminder"] as Record<string, unknown>)["note"])).toContain("Moved this occurrence again");
    expect(c.store.row(thu)?.event_date).toBeNull();
    expect(told(s, "2026-10-22")).toEqual([]);
    expect(told(s, "2026-10-23")).toEqual([[fri, "d:2026-10-23"]]);
    expect(told(s, "2026-10-27")).toContainEqual([id, "d:2026-10-27"]);
  });

  test("session_end: the same move, entry by entry", async () => {
    const s = server();
    const c = s.counterpart;
    const id = await weekly(s);
    dayOf(s, "2026-10-19");
    const body = (
      await s.call("session_end", {
        memories: [{ kind: "fact", content: "Mike moved this week's store backup to Thursday the 22nd.", updates: id, eventDate: "2026-10-22" }],
      })
    ).structuredContent;
    const outcome = (body["outcomes"] as Record<string, unknown>[])[0] as Record<string, unknown>;
    expect(outcome["stored"]).toBe(true);
    expect(outcome["reminder"]).toMatchObject({ occurrenceMoved: true, occurrence: "2026-10-20", movedTo: "2026-10-22", next: "2026-10-27" });
    expect(c.store.row(id)?.event_date).toBe("2026-10-06");
    expect(told(s, "2026-10-20")).toEqual([]);
    // (The one-off on the 22nd, never told here, is still owed late on the 27th: a one-off's grace.)
    expect(told(s, "2026-10-27")).toContainEqual([id, "d:2026-10-27"]);
  });
});

describe("what stays as it was", () => {
  test("restating recurring with the new date moves the whole series (the series path)", async () => {
    const s = server();
    const c = s.counterpart;
    const id = await weekly(s);
    dayOf(s, "2026-10-19");
    const body = await remember(s, { text: "The store backup is on Thursdays from now on.", updates: id, eventDate: "2026-10-22", recurring: "weekly" });
    const head = body["id"] as string;
    expect(body["reminder"]).toMatchObject({ eventDate: "2026-10-22", recurring: "weekly" });
    expect(c.store.row(id)?.event_date).toBeNull();
    expect(c.store.row(head)?.event_date).toBe("2026-10-22");
    expect(c.store.readProse(head).meta[RECURRING_META]).toBe("weekly");
    expect(told(s, "2026-10-27")).toEqual([]);
    expect(told(s, "2026-10-29")).toEqual([[head, "d:2026-10-29"]]);
  });

  test("a done with no date still closes the open occurrence (not a move)", async () => {
    const s = server();
    const id = await weekly(s);
    dayOf(s, "2026-10-20");
    const body = await remember(s, { text: "Ran the store backup at 08:40; the archive landed fine.", updates: id, status: "done" });
    expect(body["reminder"]).toMatchObject({ occurrenceClosed: true, occurrence: "2026-10-20", next: "2026-10-27" });
    expect((body["reminder"] as Record<string, unknown>)["movedTo"]).toBeUndefined();
  });

  test('eventDate "none" still ends the repeat', async () => {
    const s = server();
    const c = s.counterpart;
    const id = await weekly(s);
    dayOf(s, "2026-10-19");
    await remember(s, { text: "No more weekly store backups; the hosted copy covers it.", updates: id, eventDate: "none" });
    expect(c.store.recurringMemories()).toEqual([]);
    expect(told(s, "2026-10-20")).toEqual([]);
    expect(told(s, "2026-10-27")).toEqual([]);
  });

  test("a one-off date moved with updates is rescheduled as before", async () => {
    const s = server();
    const c = s.counterpart;
    dayOf(s, "2026-10-13");
    const id = (await remember(s, { title: "Dentist", text: "Dentist appointment for the cleaning.", eventDate: "2026-10-20", remind: "plain" }))["id"] as string;
    const body = await remember(s, { text: "The dentist moved the cleaning to the 23rd.", updates: id, eventDate: "2026-10-23" });
    const head = body["id"] as string;
    expect(body["reminder"]).toMatchObject({ eventDate: "2026-10-23" });
    expect(c.store.row(id)?.event_date).toBeNull();
    expect(c.store.row(head)?.event_date).toBe("2026-10-23");
    expect(told(s, "2026-10-20")).toEqual([]);
    expect(told(s, "2026-10-23")).toEqual([[head, "d:2026-10-23"]]);
  });
});

// ── fix round of #949 ───────────────────────────────────────────────────────

describe("a day on the rule is an ordinary revision, not a move", () => {
  test("the anchor resent with new words: the reminder is revised, no one-off, every Tuesday as before", async () => {
    const s = server();
    const c = s.counterpart;
    const id = await weekly(s);
    dayOf(s, "2026-10-19");
    const body = await remember(s, { title: "Weekly backup", text: `${BACKUP} Check the archive opens afterwards.`, updates: id, eventDate: "2026-10-06" });
    const head = body["id"] as string;
    expect((body["reminder"] as Record<string, unknown>)["occurrenceMoved"]).toBeUndefined();
    expect(c.store.row(head)?.event_date).toBe("2026-10-06");
    expect(c.store.readProse(head).meta[RECURRING_META]).toBe("weekly");
    expect(c.store.readProse(head).body).toContain("Check the archive opens");
    expect(c.store.row(id)?.event_date).toBeNull();
    expect(c.store.recurringMemories().map((r) => r.id)).toEqual([head]);
    expect(told(s, "2026-10-20")).toEqual([[head, "d:2026-10-20"]]);
    expect(told(s, "2026-10-27")).toEqual([[head, "d:2026-10-27"]]);
  });

  test("the next occurrence's own date resent: no one-off, nothing dated in the past, still every Tuesday", async () => {
    const s = server();
    const c = s.counterpart;
    const id = await weekly(s);
    dayOf(s, "2026-10-19");
    const body = await remember(s, { text: `${BACKUP} Use the external drive.`, updates: id, eventDate: "2026-10-20" });
    const head = body["id"] as string;
    expect((body["reminder"] as Record<string, unknown>)["occurrenceMoved"]).toBeUndefined();
    expect(c.store.readProse(head).meta[RECURRING_META]).toBe("weekly");
    expect(told(s, "2026-10-20")).toEqual([[head, "d:2026-10-20"]]);
    expect(told(s, "2026-10-27")).toEqual([[head, "d:2026-10-27"]]);
  });
});

describe("the occurrence moved is the one nearest the new day", () => {
  test("weekly, weeks ahead: 'the Nov 3 one moves to Nov 4' moves Nov 3; Oct 20 and 27 stay", async () => {
    const s = server();
    const id = await weekly(s);
    dayOf(s, "2026-10-19");
    const body = await remember(s, { text: "The Nov 3 store backup moves to Wednesday Nov 4.", updates: id, eventDate: "2026-11-04" });
    const moved = body["id"] as string;
    expect(body["reminder"]).toMatchObject({ occurrenceMoved: true, occurrence: "2026-11-03", movedTo: "2026-11-04" });
    expect(told(s, "2026-10-20")).toEqual([[id, "d:2026-10-20"]]);
    expect(told(s, "2026-10-27")).toEqual([[id, "d:2026-10-27"]]);
    expect(told(s, "2026-11-03")).toEqual([]);
    expect(told(s, "2026-11-04")).toEqual([[moved, "d:2026-11-04"]]);
    expect(told(s, "2026-11-10")).toContainEqual([id, "d:2026-11-10"]);
  });

  test("monthly, weeks ahead: December's 5th moves to the 8th; November's stays", async () => {
    const s = server();
    dayOf(s, "2026-10-13");
    const id = (await remember(s, { title: "Monthly invoices", text: "On the 5th of every month, send the invoices.", eventDate: "2026-10-05", recurring: "monthly", remind: "plain" }))["id"] as string;
    dayOf(s, "2026-10-20");
    const body = await remember(s, { text: "December's invoices go out on the 8th, after the holiday close.", updates: id, eventDate: "2026-12-08" });
    const moved = body["id"] as string;
    expect(body["reminder"]).toMatchObject({ occurrenceMoved: true, occurrence: "2026-12-05", movedTo: "2026-12-08" });
    expect(told(s, "2026-11-05")).toEqual([[id, "d:2026-11-05"]]);
    expect(told(s, "2026-12-05")).toEqual([]);
    expect(told(s, "2026-12-08")).toEqual([[moved, "d:2026-12-08"]]);
    expect(told(s, "2027-01-05")).toEqual([[id, "d:2027-01-05"]]);
  });
});

describe("later writes at the reminder's id reach the one-off a move wrote", () => {
  test("the reply's own series-move advice (date + recurring) takes the stray one-off with it", async () => {
    const s = server();
    const c = s.counterpart;
    const id = await weekly(s);
    dayOf(s, "2026-10-19");
    const thu = (await remember(s, { text: "This week's store backup moves to Thursday the 22nd.", updates: id, eventDate: "2026-10-22" }))["id"] as string;
    const series = await remember(s, { text: "The store backup is on Wednesdays from now on.", updates: id, eventDate: "2026-10-21", recurring: "weekly" });
    const head = series["id"] as string;
    expect(c.store.row(thu)?.event_date).toBeNull();
    expect(told(s, "2026-10-21")).toEqual([[head, "d:2026-10-21"]]);
    // (The Wednesday one, never told on its day, is owed late on the 22nd; the Thursday one-off is gone.)
    expect(told(s, "2026-10-22").map(([m]) => m)).not.toContain(thu);
    expect(told(s, "2026-10-28")).toEqual([[head, "d:2026-10-28"]]);
  });

  test('eventDate "none" at the reminder ends the repeat and its one-off', async () => {
    const s = server();
    const c = s.counterpart;
    const id = await weekly(s);
    dayOf(s, "2026-10-19");
    const thu = (await remember(s, { text: "This week's store backup moves to Thursday the 22nd.", updates: id, eventDate: "2026-10-22" }))["id"] as string;
    await remember(s, { text: "No more weekly store backups; the hosted copy covers it.", updates: id, eventDate: "none" });
    expect(c.store.row(thu)?.event_date).toBeNull();
    expect(told(s, "2026-10-22")).toEqual([]);
    expect(told(s, "2026-10-27")).toEqual([]);
  });

  test("done at the reminder's id on the moved day closes the one-off", async () => {
    const s = server();
    const c = s.counterpart;
    const id = await weekly(s);
    dayOf(s, "2026-10-19");
    const thu = (await remember(s, { text: "This week's store backup moves to Thursday the 22nd.", updates: id, eventDate: "2026-10-22" }))["id"] as string;
    dayOf(s, "2026-10-22", "08:00");
    const done = await remember(s, { text: "Ran the store backup this morning, on the moved day.", updates: id, status: "done" });
    expect(done["reminder"]).toMatchObject({ occurrenceClosed: true, alsoClosed: [thu] });
    expect(c.store.row(thu)?.event_date).toBeNull();
    expect(told(s, "2026-10-22")).toEqual([]);
    expect(told(s, "2026-10-27")).toEqual([[id, "d:2026-10-27"]]);
  });
});

describe("the dashboard's waiting list", () => {
  test("a repeat whose next occurrence moved away waits for the one after it", async () => {
    const s = server();
    const id = await weekly(s);
    dayOf(s, "2026-10-19");
    const moved = (await remember(s, { text: "This week's store backup moves to Thursday the 22nd.", updates: id, eventDate: "2026-10-22" }))["id"] as string;
    const dash = Dashboard.open({ dir });
    try {
      const p = mechanismPanel(dash.source, "prospective").picture as unknown as { waiting: { id: string; date: string }[] };
      expect(p.waiting.find((w) => w.id === id)?.date).toBe("2026-10-27");
      expect(p.waiting.find((w) => w.id === moved)?.date).toBe("2026-10-22");
    } finally {
      dash.close();
    }
  });
});

// ── fix round 2 of #949 ─────────────────────────────────────────────────────

describe("back to its own day, and the one-off edited by its own id", () => {
  test("moved Tue → Thu, then 'never mind, stays Tuesday' (the Tuesday sent): Tuesday is told again, Thursday is silent", async () => {
    const s = server();
    const c = s.counterpart;
    const id = await weekly(s);
    dayOf(s, "2026-10-19");
    const thu = (await remember(s, { text: "This week's store backup moves to Thursday the 22nd.", updates: id, eventDate: "2026-10-22" }))["id"] as string;
    expect(told(s, "2026-10-20")).toEqual([]);
    const back = await remember(s, { text: "Never mind, this week's store backup stays on Tuesday.", updates: id, eventDate: "2026-10-20" });
    const head = back["id"] as string;
    const reminder = back["reminder"] as Record<string, unknown>;
    expect(reminder).toMatchObject({ reopened: "2026-10-20", alsoClosed: [thu], recurring: "weekly" });
    expect(String(reminder["note"])).toContain("comes up again on its own day");
    expect(c.store.row(thu)?.event_date).toBeNull();
    expect(c.store.readProse(head).meta[RECURRING_META]).toBe("weekly");
    expect(told(s, "2026-10-20")).toEqual([[head, "d:2026-10-20"]]);
    expect(told(s, "2026-10-22").map(([m]) => m)).not.toContain(thu);
    expect(told(s, "2026-10-27")).toContainEqual([head, "d:2026-10-27"]);
  });

  test("the one-off revised by its own id keeps its tie: 'none' at the reminder afterwards silences Oct 22", async () => {
    const s = server();
    const c = s.counterpart;
    const id = await weekly(s);
    dayOf(s, "2026-10-19");
    const thu = (await remember(s, { text: "This week's store backup moves to Thursday the 22nd.", updates: id, eventDate: "2026-10-22" }))["id"] as string;
    const edited = (await remember(s, { text: "This week's store backup moves to Thursday the 22nd; use the external drive.", updates: thu }))["id"] as string;
    expect(c.store.row(edited)?.event_date).toBe("2026-10-22");
    expect(c.store.readProse(edited).meta["occurrenceOf"]).toEqual({ reminder: id, occurrence: "2026-10-20" });
    await remember(s, { text: "No more weekly store backups; the hosted copy covers it.", updates: id, eventDate: "none" });
    expect(c.store.row(edited)?.event_date).toBeNull();
    expect(told(s, "2026-10-22")).toEqual([]);
    expect(told(s, "2026-10-27")).toEqual([]);
  });
});

// ── fix round 3 of #949 ─────────────────────────────────────────────────────

describe("a done time is never reopened", () => {
  test("done → move → back: Tuesday stays silent", async () => {
    const s = server();
    const c = s.counterpart;
    const id = await weekly(s);
    dayOf(s, "2026-10-20", "08:40");
    await remember(s, { text: "Ran the store backup at 08:40; the archive landed fine.", updates: id, status: "done" });
    const moved = await remember(s, { text: "Actually this week's store backup also moves to Thursday the 22nd.", updates: id, eventDate: "2026-10-22" });
    const thu = moved["id"] as string;
    expect(moved["reminder"]).toMatchObject({ occurrenceMoved: false, occurrence: "2026-10-20" });
    // Untagged: it stands in for no time a move owns.
    expect(c.store.readProse(thu).meta["occurrenceOf"]).toBeUndefined();
    const back = await remember(s, { text: "Never mind, this week's store backup stays on Tuesday.", updates: id, eventDate: "2026-10-20" });
    expect((back["reminder"] as Record<string, unknown>)["reopened"]).toBeUndefined();
    expect(told(s, "2026-10-20").map(([m]) => m)).not.toContain(back["id"] as string);
    expect(told(s, "2026-10-20").map(([m]) => m)).not.toContain(id);
  });
});

// ── the title of a reminder moved in new words (2026-12-22, review of #1074) ─

describe("a reminder moved in new words keeps its name; a plan called off does not", () => {
  type Due = { id: string; title: string | null; due: string };
  const comingUp = async (s: McpServer, date: string): Promise<Due[]> => {
    dayOf(s, date);
    const out = (await s.call("recall", { handle: "coming up" })).structuredContent;
    return ["today", "overdue", "later"].flatMap((k) => (out[k] as Due[]).map((r) => ({ id: r.id, title: r.title, due: r.due })));
  };
  const DENTIST = { title: "Dentist, Wednesday", text: "Dentist appointment on Wednesday at nine; bring the insurance card.", eventDate: "2026-10-21", remind: "plain" };
  const WATERING = { title: "Water the greenhouse", text: "Water the greenhouse every Tuesday before the day's work.", eventDate: "2026-10-06", recurring: "weekly", remind: "plain" };
  const FAIR = { title: "The county fair, all of us", text: "Planned: the whole household goes to the county fair, leaving at seven in the cart.", eventDate: "2026-10-24", remind: "plain" };

  for (const door of ["remember", "session_end"] as const) {
    const write = async (s: McpServer, m: Record<string, unknown>): Promise<Record<string, unknown>> => {
      if (door === "remember") return remember(s, m);
      const { text, ...rest } = m;
      const body = (await s.call("session_end", { memories: [{ kind: "fact", content: text, ...rest }] })).structuredContent;
      const one = (body["outcomes"] as Record<string, unknown>[])[0]!;
      expect(one["stored"]).toBe(true);
      return one;
    };
    /** The older one kept on Tuesday the 13th, the newer words written over it on Monday the 19th. */
    const over = async (older: Record<string, unknown>, newer: Record<string, unknown>): Promise<{ s: McpServer; id: string; title: string | null }> => {
      const s = server();
      dayOf(s, "2026-10-13");
      const first = (await remember(s, older))["id"] as string;
      dayOf(s, "2026-10-19");
      const out = await write(s, { ...newer, updates: first });
      expect((out["settled"] as { ok?: unknown } | undefined)?.ok).toBe(true);
      const id = out["id"] as string;
      return { s, id, title: s.counterpart.store.row(id)?.title ?? null };
    };

    test(`${door}: a plain dated reminder moved in new words`, async () => {
      const { s, id, title } = await over(DENTIST, { text: "The dentist moved us to Friday at ten.", eventDate: "2026-10-23" });
      expect(title).toBe(DENTIST.title);
      expect(await comingUp(s, "2026-10-21")).toEqual([{ id, title: DENTIST.title, due: "2026-10-23" }]);
      expect(await comingUp(s, "2026-10-23")).toEqual([{ id, title: DENTIST.title, due: "2026-10-23" }]);
    });

    test(`${door}: a whole series moved in new words`, async () => {
      const { s, id, title } = await over(WATERING, { text: "Greenhouse watering is on Fridays from now on.", eventDate: "2026-10-23", recurring: "weekly" });
      expect(title).toBe(WATERING.title);
      expect((await comingUp(s, "2026-10-23")).map((d) => [d.id, d.title, d.due])).toEqual([[id, WATERING.title, "2026-10-23"]]);
      expect((await comingUp(s, "2026-10-30")).map((d) => [d.id, d.title, d.due])).toContainEqual([id, WATERING.title, "2026-10-30"]);
    });

    test(`${door}: a new date sent with the same words`, async () => {
      const { s, id, title } = await over(DENTIST, { text: "Dentist appointment on Friday at nine; bring the insurance card.", eventDate: "2026-10-23" });
      expect(title).toBe(DENTIST.title);
      expect(await comingUp(s, "2026-10-23")).toEqual([{ id, title: DENTIST.title, due: "2026-10-23" }]);
    });

    const OFF = "The fair trip is off: the cart axle cracked, so nobody is going after all.";
    // Its date left as it was: unsent, or the same day sent again. Neither is a move.
    for (const [how, sent] of [["left out", {}], ["sent again", { eventDate: FAIR.eventDate }]] as const) {
      test(`${door}: a plan called off, its date ${how}`, async () => {
        const { s, id, title } = await over(FAIR, { text: OFF, ...sent });
        expect(title).not.toBe(FAIR.title);
        const due = await comingUp(s, "2026-10-24");
        expect(due.map((d) => [d.id, d.due])).toEqual([[id, "2026-10-24"]]);
        expect(due[0]!.title).not.toBe(FAIR.title);
      });
    }

    test(`${door}: a plan called off, its date cleared`, async () => {
      const { s, title } = await over(FAIR, { text: OFF, eventDate: "none" });
      expect(title).not.toBe(FAIR.title);
      expect(await comingUp(s, "2026-10-24")).toEqual([]);
    });
  }
});
