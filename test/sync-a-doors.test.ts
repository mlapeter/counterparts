/** The store doors sync's handlers and the first merge write through (`adoptHistory`, `keepVersion`, the author's instant, which lived day a date was). */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Store } from "../src/core/store/index.js";
import { strengthAsWritten } from "../src/core/sync/as-written.js";
import { nightClosedOf, reopenedFromNight } from "../src/core/open-close.js";
import { strayIn, travelMeta } from "../src/core/sync/travel.js";
import { payloadFault } from "../src/core/sync/kinds.js";
import type { StrengthCarried, VersionAsWritten } from "../src/core/sync/types.js";

const DAY = 86_400_000;
const START = Date.UTC(2026, 9, 1, 12);
let root: string;
let clock: number;
const open: Store[] = [];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-a-"));
  clock = START;
});
afterEach(() => {
  for (const s of open.splice(0)) s.close();
  rmSync(root, { recursive: true, force: true });
});

function store(name = "here"): Store {
  const s = Store.open({ dir: join(root, name), snapshotsDir: join(root, "snaps"), now: () => clock, timeZone: "UTC" });
  open.push(s);
  return s;
}
const date = (at: number): string => new Date(at).toISOString().slice(0, 10);
/** Live the day the clock is on: its boundary, and a row in the log. */
function live(s: Store): number {
  const day = s.advanceClock(date(clock));
  s.appendEvent({ name: "test.day", day });
  return day;
}
const version = (over: Partial<VersionAsWritten> = {}): VersionAsWritten => ({
  reason: "corrected", title: null, body: "The stall opens at nine.", meta: {}, learnedOn: "2026-09-20", happenedOn: null, eventDate: null, occurredOn: null,
  saidBy: null, status: null, model: null, writtenAt: START - 3 * DAY, archivedAt: START - DAY, ...over,
});
const strength = (over: Partial<StrengthCarried> = {}): StrengthCarried => ({
  uses: 4, reinforcedDays: 3, consolidated: true, promotedIdentity: false, protected: false, legacy: false, fade: 0.5, lastUsedOn: "2026-10-02", ...over,
});

describe("the author's instant", () => {
  test("an archive, a supersede, its undo and an append are dated by it, and by now without it", () => {
    const s = store();
    const [a, b, c] = ["One.", "Two.", "Three."].map((body) => s.put({ type: "memory", kind: "fact", body })) as [string, string, string];
    const then = START - DAY;
    s.archive(a, "corrected", { authoredAt: then });
    s.supersedeInto(b, c, "supersede", { authoredAt: then });
    expect([s.row(a)?.updated_at, s.row(b)?.updated_at, s.versions(b)[0]?.archived_at]).toEqual([then, then, then]);
    s.restoreSuperseded(b, "supersede", { authoredAt: then + 5 });
    s.appendBody(c, { body: "Three. And more.", authoredAt: then + 6 });
    expect([s.row(b)?.updated_at, s.row(c)?.updated_at]).toEqual([then + 5, then + 6]);
    s.archive(b, "corrected");
    expect(s.row(b)?.updated_at).toBe(clock);
  });
});

describe("which lived day a date was", () => {
  test("the last day lived by then, off the log, and off returns and births where the log is gone", () => {
    const s = store();
    for (const n of [0, 1, 5]) {
      clock = START + n * DAY;
      live(s);
      s.put({ type: "memory", kind: "fact", body: `Day ${String(n)}.` });
    }
    const today = s.livedDay();
    const ask = (): number[] => [0, 1, 3, 5, 9].map((n) => s.livedDayOn(date(START + n * DAY)));
    expect(ask()).toEqual([today - 2, today - 1, today - 1, today, today]);
    expect(s.dateOfLivedDay(today - 1)).toBe("2026-10-02");
    s["ops"].run("DELETE FROM events");
    expect(ask()).toEqual([today - 2, today - 1, today - 1, today, today]);
    expect(s.dateOfLivedDay(today - 1)).toBe("2026-10-02");
    // Before anything here: the first lived day there is.
    expect(s.livedDayOn("2020-01-01")).toBe(today - 2);
  });

  test("a memory written elsewhere days ago is born on that day here; one written here is born today", () => {
    const s = store();
    const first = live(s);
    clock += 3 * DAY;
    live(s);
    const theirs = s.put({ type: "memory", kind: "fact", body: "Theirs.", authoredAt: START });
    const mine = s.put({ type: "memory", kind: "fact", body: "Mine." });
    expect([s.row(theirs)?.birth_day, s.row(theirs)?.last_used_day, s.row(mine)?.birth_day]).toEqual([first, first, first + 1]);
  });
});

describe("what a memory had gathered elsewhere", () => {
  test("history and strength land once, whatever number of times they come, and later corrections number on", () => {
    const s = store();
    live(s);
    clock += DAY;
    const second = live(s);
    clock += DAY;
    live(s);
    const id = s.put({ type: "memory", kind: "fact", body: "The stall opens at ten.", authoredAt: START });
    const give = { earlier: [version({ body: "The stall opens at eight.", archivedAt: START - 2 * DAY }), version()], strength: strength({ returned: [{ on: "2026-10-02", source: "awake", weight: 0.4, session: "s1" }] }) };
    expect(s.adoptHistory(id, give)).toEqual({ versions: 2, strength: true, born: false });
    const row = s.row(id);
    expect(row).toMatchObject({ uses: 4, reinforced_days: 3, last_used_day: second, consolidated: 1, fade: 0.5, revision: 2, returns: 0.4, return_days: 1, body: "The stall opens at ten." });
    expect(s.adoptHistory(id, give)).toEqual({ versions: 0, strength: false, born: false });
    expect(s.row(id)).toEqual(row!);
    // A weaker history takes nothing away.
    expect(s.adoptHistory(id, { strength: strength({ uses: 1, consolidated: false, fade: 1, lastUsedOn: null }) }).strength).toBe(false);
    expect(s.revise(id, { body: "The stall opens at eleven." })).toBe(3);
    expect(s.versions(id).map((v) => s.readVersion(id, v.seq).body)).toEqual(["The stall opens at eight.", "The stall opens at nine.", "The stall opens at ten."]);
  });

  test("a long history sent in parts, in any order, ends in the order the words stopped standing", () => {
    const s = store();
    const id = s.put({ type: "memory", kind: "fact", body: "Now." });
    s.revise(id, { body: "Now, corrected." });
    const old = [1, 2, 3, 4].map((n) => version({ body: `Old ${String(n)}.`, archivedAt: START - (10 - n) * DAY }));
    for (const part of [[old[2]!, old[3]!], [old[0]!], [old[3]!, old[1]!]]) s.adoptHistory(id, { earlier: part });
    expect(s.versions(id).map((v) => s.readVersion(id, v.seq).body)).toEqual(["Old 1.", "Old 2.", "Old 3.", "Old 4.", "Now."]);
    expect(s.readProse(id).body).toBe("Now, corrected.");
    expect(s.revise(id, { body: "Later." })).toBe(6);
  });

  test("the earlier instant stands, a later one never does, and the birth day is left alone", () => {
    const s = store();
    clock += 2 * DAY;
    live(s);
    const id = s.put({ type: "memory", kind: "fact", body: "Kept." });
    const birth = s.row(id)?.birth_day;
    expect(s.adoptHistory(id, { bornAt: START, learnedOn: "2026-10-01" }).born).toBe(true);
    expect(s.adoptHistory(id, { bornAt: clock + DAY, learnedOn: "2026-12-01" }).born).toBe(false);
    expect(s.row(id)).toMatchObject({ created_at: START, learned_on: "2026-10-01", birth_day: birth! });
  });

  test("a version kept beside the live words changes none of them, and is kept once", () => {
    const s = store();
    const id = s.put({ type: "memory", kind: "fact", title: "Stall", body: "Ten." });
    const before = { ...s.row(id)!, revision: 1 };
    expect([s.keepVersion(id, version()), s.keepVersion(id, version())]).toEqual([true, false]);
    expect(s.row(id)).toEqual(before);
    expect(s.versions(id)).toHaveLength(1);
    expect(() => s.keepVersion("mem_nobody", version())).toThrow();
  });

  test("a lived memory's strength reads back the same in a store with other day numbers", () => {
    const a = store("a");
    live(a);
    const id = a.put({ type: "memory", kind: "fact", body: "Used often." });
    for (let i = 0; i < 4; i += 1) {
      clock += DAY;
      a.reinforce(id, live(a), "referenced", { cued: true, session: `s${String(i)}` });
    }
    const sent = strengthAsWritten(a, id)!;
    expect(sent.returned).toHaveLength(4);
    expect(payloadFault("save", { memory: {}, strength: sent })).toBe("memory");
    const b = store("b");
    for (let i = 6; i >= 0; i -= 1) {
      clock = START + 4 * DAY - i * DAY;
      live(b);
    }
    b.put({ id, type: "memory", kind: "fact", body: "Used often.", authoredAt: START });
    b.adoptHistory(id, { strength: sent });
    expect(b.livedDay()).not.toBe(a.livedDay());
    for (const k of ["uses", "reinforced_days", "returns", "return_days", "fade"] as const) expect(b.row(id)?.[k]).toBe(a.row(id)![k]);
    expect(b.livedDay() - b.row(id)!.last_used_day).toBe(a.livedDay() - a.row(id)!.last_used_day);
  });
});

test("a night's close travels without the lived day it was on, which is another date elsewhere", () => {
  const bag = { threadClosedBy: { by: "night", day: 37, why: "it was done" }, threadReopenedBy: "night:37", note: "day 37" };
  expect(travelMeta(bag)).toEqual({ threadClosedBy: { by: "night", why: "it was done" }, threadReopenedBy: "night:", note: "day 37" });
  expect([reopenedFromNight(travelMeta(bag)), nightClosedOf(travelMeta(bag))?.why]).toEqual([true, "it was done"]);
  expect(strayIn({ meta: bag })).toBe("meta.threadClosedBy.day");
});

test("what a door wrote is found inside it, and a door undone inside another leaves no words behind", () => {
  const s = store();
  s.syncStep((t) => t.turnOn());
  const put = (body: string): string => s.put({ type: "memory", kind: "fact", body });
  const words = (): string[] => s["cache"].all<{ id: string }>("SELECT DISTINCT memory_id AS id FROM doc_tokens").map((r) => r.id).sort();
  const old = put("The ferry leaves at seven.");
  let kept = "";
  s.door(() => {
    kept = put("The kiln needs a flue.");
    expect(words()).toEqual([old, kept].sort());
    expect(() => s.door((): void => {
      s.archive(old, "corrected");
      put("The skiff needs an oar.");
      expect(words()).toHaveLength(2);
      throw new Error("no");
    })).toThrow("no");
  });
  expect(words()).toEqual([old, kept].sort());
  expect(() => s.syncStep(() => {
    put("The stall opens at nine.");
    throw new Error("no");
  })).toThrow("no");
  expect(words()).toEqual([old, kept].sort());
  // Nothing is left open: another writer of the index isn't kept waiting.
  const other = store();
  other.put({ type: "memory", kind: "fact", body: "Written beside it." });
  expect([words().length, other.pendingIndexIds()]).toEqual([3, []]);
});
