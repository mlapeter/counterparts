/**
 * L1 step 1 (2026-12-01): the dated reads walk the partial `memories_event_date`
 * index, not every live row, and answer exactly what they answered before —
 * day, month and range dates, archived rows, the `since` floor, recurring rows.
 *
 * Hermetic: a fresh temp data dir per test, removed after.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Store } from "../src/core/store/index.js";
import { BORN_SCHEMA_SQL, DONE_WRITTEN_SINCE_SQL, datedMemoriesSql, recurringMemoriesSql } from "../src/core/store/reads-memories.js";
import { calendarOverlaps, compareCalendarDates } from "../src/core/time.js";
import { CUE_MODE_META, RECURRING_META } from "../src/core/prospective/index.js";

let dir: string;
const open: Store[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-dated-index-"));
});

afterEach(() => {
  for (const s of open.splice(0)) {
    try {
      s.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(dir, { recursive: true, force: true });
});

function store(): Store {
  const s = Store.open({ dir });
  open.push(s);
  return s;
}

function plan(s: Store, sql: string, ...args: unknown[]): string {
  const ops = (s as unknown as { ops: { all<T>(sql: string, ...a: unknown[]): T[] } }).ops;
  return ops
    .all<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, ...args)
    .map((r) => r.detail)
    .join(" | ");
}

/** What the read answered before the index change: every live dated row, filtered and ordered in code. */
function reference(s: Store, from: string, to: string, archived = false): { id: string; eventDate: string }[] {
  const ops = (s as unknown as { ops: { all<T>(sql: string, ...a: unknown[]): T[] } }).ops;
  return ops
    .all<{ id: string; event_date: string; archived: number }>(`SELECT id, event_date, archived FROM memories`)
    .filter((r) => r.event_date !== null && (archived || r.archived === 0))
    .filter((r) => calendarOverlaps(r.event_date, from, to))
    .sort((a, b) => compareCalendarDates(a.event_date, b.event_date) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((r) => ({ id: r.id, eventDate: r.event_date }));
}

describe("dated reads use memories_event_date (no format change)", () => {
  test("datedMemories: plan names the event-date index, and answers match a full walk — days, months, ranges, archived", () => {
    const s = store();
    // Many undated live rows, so a walk of every live row would be the expensive choice.
    for (let i = 0; i < 60; i++) s.put({ type: "memory", kind: "fact", body: `undated ${String(i)}` });
    const dates = [
      "2026-10-15",
      "2026-10",
      "2026-10-20..2026-10-31",
      "2026-11-02",
      "2026-11",
      "2026-09-28..2026-10-02",
      "2027-02",
      "2027-03-01..2027-03-10",
      "2026-12-31",
      "2026-11-30..2026-12-01",
    ];
    const ids = dates.map((d, i) => s.put({ type: "memory", kind: "fact", body: `dated ${String(i)}`, eventDate: d }));
    s.archive(ids[0] as string, "test");
    s.archive(ids[4] as string, "test");

    expect(plan(s, datedMemoriesSql(), "2026-12-01~")).toContain("memories_event_date");
    expect(plan(s, datedMemoriesSql({ since: "2026-10" }), "2026-12-01~", "2026-10")).toContain("memories_event_date");
    expect(plan(s, datedMemoriesSql({ archived: true }), "2026-12-01~")).toContain("memories_event_date");

    const windows: [string, string][] = [
      ["2026-10-15", "2026-10-15"],
      ["2026-10-31", "2026-11-05"],
      ["2026-10-01", "2026-10-01"],
      ["2026-11-30", "2026-11-30"],
      ["2026-12-01", "2026-12-31"],
      ["2027-02-14", "2027-03-05"],
      ["2026-01-01", "2026-09-30"],
      ["0001-01-01", "9999-12-31"],
    ];
    for (const [from, to] of windows) {
      expect(s.datedMemories(from, to)).toEqual(reference(s, from, to));
      expect(s.datedMemories(from, to, { archived: true })).toEqual(reference(s, from, to, true));
    }
    // A month and a range are found on a day inside them, archived rows only when asked.
    expect(s.datedMemories("2026-10-21", "2026-10-21").map((d) => d.eventDate)).toEqual(["2026-10", "2026-10-20..2026-10-31"]);
    expect(s.datedMemories("2026-11-15", "2026-11-15")).toEqual([]);
    expect(s.datedMemories("2026-11-15", "2026-11-15", { archived: true }).map((d) => d.id)).toEqual([ids[4] as string]);
    // `since` is a lexical floor on the stored date: a month that starts before it still passes as "2026-10".
    expect(s.datedMemories("2026-10-21", "2026-10-21", { since: "2026-10" }).map((d) => d.eventDate)).toEqual([
      "2026-10",
      "2026-10-20..2026-10-31",
    ]);
  });

  test("recurringMemories: plan names the event-date index; same rows, by id", () => {
    const s = store();
    for (let i = 0; i < 40; i++) s.put({ type: "memory", kind: "fact", body: `undated ${String(i)}` });
    const put = (date: string, rule: string | null): string =>
      s.put({
        type: "memory",
        kind: "person",
        body: `occasion on ${date}`,
        eventDate: date,
        meta: { [CUE_MODE_META]: "quiet", ...(rule === null ? {} : { [RECURRING_META]: rule }) },
      });
    const a = put("1990-05-14", "yearly");
    const b = put("2026-10-15", null);
    const c = put("2026-01-03", "monthly");
    const d = put("2026-03-09", "weekly");
    s.archive(d, "test");
    expect(plan(s, recurringMemoriesSql())).toContain("memories_event_date");
    expect(s.recurringMemories().map((r) => r.id)).toEqual([a, c].sort());
    expect(s.recurringMemories().map((r) => r.id)).not.toContain(b);
    expect(s.recurringMemories({ archived: true }).map((r) => r.id)).toEqual([a, c, d].sort());
  });
});

describe("the other per-prompt reads an existing index serves (no format change)", () => {
  test("bornSchemaIds: plan names memories_birth_route; the schema rows with a birth_route, in id order", () => {
    const s = store();
    for (let i = 0; i < 30; i++) s.put({ type: "memory", kind: "fact", body: `filler ${String(i)}` });
    const plain = [0, 1, 2].map((i) => s.put({ type: "schema", kind: "person", body: `card ${String(i)}`, meta: { role: "entity", name: `N${String(i)}` } }));
    const born = (["reflection", "session", "dream"] as const).map((r, i) =>
      s.put({ type: "schema", kind: "fact", body: `belief ${String(i)}`, birthRoute: r }),
    );
    s.put({ type: "memory", kind: "fact", body: "a memory with a route is not a belief row", birthRoute: "session" });
    expect(plan(s, BORN_SCHEMA_SQL)).toContain("memories_birth_route");
    const want = s.list({ type: "schema" }).filter((id) => s.row(id)?.birth_route != null);
    expect(s.bornSchemaIds()).toEqual(want);
    expect(s.bornSchemaIds()).toEqual([...born].sort());
    expect(s.bornSchemaIds()).not.toContain(plain[0]);
  });

  test("doneWrittenSince: plan names memories_created; same rows as a full walk", () => {
    let at = Date.parse("2026-11-01T12:00:00Z");
    const s = Store.open({ dir, now: () => at });
    open.push(s);
    const ids: string[] = [];
    for (let i = 0; i < 40; i++) {
      at += 60_000;
      ids.push(s.put({ type: "memory", kind: "fact", body: `row ${String(i)}`, ...(i % 3 === 0 ? { status: "done" as const } : {}) }));
    }
    s.archive(ids[3] as string, "test");
    s.put({ type: "memory", kind: "fact", body: "dreamed done", status: "done", source: "dreamed" });
    expect(plan(s, DONE_WRITTEN_SINCE_SQL, 0, 10)).toContain("memories_created");
    const ops = (s as unknown as { ops: { all<T>(sql: string, ...a: unknown[]): T[] } }).ops;
    const full = (since: number, limit: number): string[] =>
      ops
        .all<{ id: string }>(DONE_WRITTEN_SINCE_SQL.replace("+archived", "archived").replace("SELECT id FROM memories", "SELECT id FROM memories NOT INDEXED"), since, limit)
        .map((r) => r.id);
    for (const [since, limit] of [[0, 100], [Date.parse("2026-11-01T12:15:00Z"), 3], [Date.parse("2026-11-01T12:30:00Z"), 100], [at, 5]] as const) {
      expect(s.doneWrittenSince(since, limit).map((r) => r.id)).toEqual(full(since, limit));
    }
    expect(s.doneWrittenSince(0, 100).map((r) => r.id)).not.toContain(ids[3]);
    expect(s.doneWrittenSince(0, 100).length).toBe(13);
  });
});
