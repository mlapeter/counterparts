/**
 * THE DATE A MEMORY HAD STAYS ON IT (2026-12-26).
 *
 * A reminder moved, cancelled or done through `updates` leaves its date's
 * column, so it can't fire; the date used to be kept only in the version row,
 * which goes 90 lived days on. Now it is recorded on the memory for good, and
 * `recall` by its id says it, in the past tense. Nothing that schedules,
 * lists or filters by date reads it.
 *
 * Through the real doors: MCP `remember` and `recall`.
 * Hermetic (CLAUDE.md): a fresh temp dir per test, removed in `afterEach`.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { McpServer } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import { DEFAULT_RETENTION_DAYS } from "../src/core/store/operational.js";
import { remindersWas } from "../src/core/prospective/index.js";

let dir: string;
let clock = 0;
let counterpart: Counterpart;
let s: McpServer;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-date-kept-"));
  clock = Date.parse("2026-10-13T09:00:00Z");
  counterpart = Counterpart.open({ dir, now: () => clock, timeZone: "UTC" });
  counterpart.store.advanceClock("2026-10-13");
  s = new McpServer({ counterpart, session: "sess_date_kept", scope: "/scope/one", now: () => clock });
});

afterEach(() => {
  counterpart.close();
  rmSync(dir, { recursive: true, force: true });
});

function on(date: string): void {
  clock = Date.parse(`${date}T09:00:00Z`);
  counterpart.store.advanceClock(date);
}

/** Lived days enough that every superseded version is past its keeping, and the nightly clean-up of them. */
function pastTheCutoff(): void {
  for (let i = 0; i < DEFAULT_RETENTION_DAYS + 5; i++) {
    clock += 86_400_000;
    counterpart.store.advanceClock(new Date(clock).toISOString().slice(0, 10));
  }
  counterpart.store.pruneSupersededVersions();
}

async function remember(args: Record<string, unknown>): Promise<string> {
  const body = (await s.call("remember", args)).structuredContent;
  expect(body["stored"]).toBe(true);
  return body["id"] as string;
}

interface Read {
  excerpt: string;
  standing?: string;
}
async function read(id: string): Promise<Read> {
  const out = (await s.call("recall", { ids: [id] })).structuredContent;
  return (out["memories"] as Read[])[0] as Read;
}

/** Every id that a date brings up on `at`: the door's lists, the plain lane, the wake's arrivals. */
async function dueOn(at: string): Promise<string[]> {
  on(at);
  const door = (await s.call("recall", { handle: "coming up" })).structuredContent;
  const listed = ["today", "overdue", "later"].flatMap((k) => ((door[k] ?? []) as { id: string }[]).map((r) => r.id));
  const ahead = counterpart.prospective.horizon({ at });
  return [...listed, ...counterpart.prospective.plainDue({ at }).map((d) => d.memoryId), ...[...ahead.items, ...ahead.more, ...ahead.told].map((a) => a.memoryId)];
}

const TRIP = "Take the green canoe back to the boathouse before it closes for the season.";

describe("a reminder's date, after it leaves the memory", () => {
  test("moved: the old memory still says its date past the cutoff, and nothing brings it up on it", async () => {
    const old = await remember({ title: "Canoe back", text: TRIP, eventDate: "2026-10-20", remind: "plain" });
    const next = await remember({ text: "The boathouse stays open later, so the canoe goes back on the 27th.", updates: old, eventDate: "2026-10-27" });
    expect(counterpart.store.row(old)?.event_date).toBeNull();
    for (const day of ["2026-10-19", "2026-10-20", "2026-10-21", "2026-10-27", "2026-10-29"]) expect(await dueOn(day)).not.toContain(old);
    pastTheCutoff();
    expect(counterpart.store.versions(old)).toEqual([]);
    const seen = await read(old);
    expect(seen.excerpt).toContain("green canoe");
    expect(seen.standing).toContain(`its date was 2026-10-20: moved to another date (${next})`);
  });

  test("a time window over the old date does not match the old memory; over the new one it matches the new", async () => {
    const old = await remember({ title: "Canoe back", text: TRIP, eventDate: "2026-11-20", remind: "plain" });
    const next = await remember({ text: "The canoe goes back to the boathouse on the 27th instead.", updates: old, eventDate: "2026-11-27" });
    const ask = async (question: string): Promise<string> => JSON.stringify((await s.call("recall", { question, mode: "facts" })).structuredContent["answer"]);
    const before = await ask("canoe boathouse on 2026-11-20");
    expect(before).toContain("0 match");
    expect((await ask("canoe boathouse on 2026-11-27")).split("outside the window")[0]).toContain(next);
  });

  test("cancelled and done are told apart, by status and by closing words", async () => {
    const a = await remember({ title: "Kiln booking", text: "Book the pottery kiln for the blue bowls.", eventDate: "2026-10-22", remind: "plain" });
    const cancelled = await remember({ text: "The kiln is not needed after all; the bowls were given away.", updates: a, eventDate: "none" });
    const b = await remember({ title: "Lantern repair", text: "Fix the brass lantern's hinge.", eventDate: "2026-10-23", remind: "plain" });
    const done = await remember({ text: "The brass lantern's hinge is fixed.", updates: b, status: "done" });
    const c = await remember({ title: "Violin strings", text: "Order new violin strings.", eventDate: "2026-10-24", remind: "plain" });
    const closed = await remember({ text: "The violin strings are ordered.", updates: c, unresolved: false });
    for (const day of ["2026-10-22", "2026-10-23", "2026-10-24", "2026-10-26"]) expect(await dueOn(day)).toEqual([]);
    pastTheCutoff();
    expect((await read(a)).standing).toContain(`its date was 2026-10-22: cancelled (${cancelled})`);
    expect((await read(b)).standing).toContain(`its date was 2026-10-23: done (${done})`);
    expect((await read(c)).standing).toContain(`its date was 2026-10-24: done (${closed})`);
  });

  test("carried on by an edit of the words, and left behind when the new words name another day", async () => {
    const a = await remember({ title: "Orchard visit", text: "Visit the orchard with the red gate.", eventDate: "2026-11-12", remind: "plain" });
    const same = await remember({ text: "Visit the orchard with the red gate, and bring two baskets.", updates: a });
    expect(counterpart.store.row(same)?.event_date).toBe("2026-11-12");
    const b = await remember({ title: "Choir rehearsal", text: "Choir rehearsal in the old hall.", eventDate: "2026-11-14", remind: "plain" });
    const other = await remember({ text: "Choir rehearsal in the old hall moved to November 21, 2026.", updates: b });
    expect(counterpart.store.row(other)?.event_date).toBeNull();
    pastTheCutoff();
    expect((await read(a)).standing).toContain(`its date was 2026-11-12: carried on (${same})`);
    expect((await read(b)).standing).toContain(`its date was 2026-11-14: not carried on, the newer one names another day (${other})`);
  });

  test("a repeat: the series moved, then ended, each keeps its first day and how often; one time done or moved touches nothing", async () => {
    const weekly = await remember({ title: "Water the ferns", text: "Water the ferns on the north sill every week.", eventDate: "2026-10-06", recurring: "weekly", remind: "plain" });
    const once = await remember({ text: "The ferns are watered this week.", updates: weekly, status: "done" });
    expect(counterpart.store.row(weekly)?.event_date).toBe("2026-10-06");
    expect((await read(weekly)).standing ?? "").not.toContain("its date was");
    const moved = await remember({ text: "The ferns are watered on Fridays from now on.", updates: weekly, eventDate: "2026-10-16", recurring: "weekly" });
    const ended = await remember({ text: "The ferns went to the greenhouse, no more watering.", updates: moved, eventDate: "none" });
    for (const day of ["2026-10-16", "2026-10-20", "2026-10-23", "2026-10-27"]) expect(await dueOn(day)).toEqual([]);
    pastTheCutoff();
    expect((await read(weekly)).standing).toContain(`its date was 2026-10-06, repeating weekly: moved to another date (${moved})`);
    expect((await read(moved)).standing).toContain(`its date was 2026-10-16, repeating weekly: cancelled (${ended})`);
    expect(once).not.toBe(moved);
  });

  test("a settle takes the date and an undo brings it back: the record goes with it", async () => {
    const old = await remember({ title: "Canoe back", text: TRIP, eventDate: "2026-11-20", remind: "plain" });
    const later = await remember({ title: "Canoe, by the ranger", text: "The ranger takes the green canoe back to the boathouse for us." });
    const settled = counterpart.settleContradiction({ over: old, holds: later, how: "changed", actor: "owner" });
    expect(settled.ok).toBe(true);
    expect(remindersWas(counterpart.store.readProse(old).meta)).toEqual([{ date: "2026-11-20", how: "carried", by: later }]);
    const undone = counterpart.undoContradiction({ pair: settled.ok ? settled.pair : "", actor: "owner" });
    expect(undone.ok).toBe(true);
    expect(counterpart.store.row(old)?.event_date).toBe("2026-11-20");
    expect(remindersWas(counterpart.store.readProse(old).meta)).toEqual([]);
    expect((await read(old)).standing ?? "").not.toContain("its date was");
  });
});
