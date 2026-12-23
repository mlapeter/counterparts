/**
 * THE CARRIED-FEELING FILTER'S PLAN (2026-12-23). The filter (`Store#notCarriedOn`) runs once per feeling read. As
 * first written, SQLite found the pairs by `state`: every settled pair, for every feeling, so the store-wide reads
 * slowed with feelings times pairs. Checked here by the plan, never by the clock:
 *
 *   1. each read that uses the filter reaches the pairs by the memory's own (`a`, `b`), with statistics and without;
 *   2. the answers are the first-written filter's, row by row and in order, on a store with every kind of pair;
 *   3. a settle's `over` is always one of the pair's own two memories, whichever way round, which the plan rests on.
 *
 * Hermetic: a fresh temp directory per test, removed after. Every word is invented.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { DREAM_MERGE_SOURCE, settle } from "../src/core/reconsolidation.js";
import { Store } from "../src/core/store/index.js";

type Row = Record<string, unknown>;
type Ops = {
  all<T>(sql: string, ...params: unknown[]): T[];
  get<T>(sql: string, ...params: unknown[]): T | undefined;
  run(sql: string, ...params: unknown[]): void;
  exec(sql: string): void;
};
type Inside = { ops: Ops; notCarriedOn(f: string, m: string): string };

let root: string;
let store: Store;
let inside: Inside;

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-carry-plan-")));
  store = Store.open({ dir: join(root, "store"), snapshotsDir: join(root, "snaps") });
  inside = store as unknown as Inside;
});

afterEach(() => {
  store.close();
  rmSync(root, { recursive: true, force: true });
});

const T0 = Date.UTC(2026, 8, 1);
const FEELINGS = [
  { whose: "owner", core: "happy", emotion: "proud" },
  { whose: "owner", core: "happy", emotion: "hopeful" },
  { whose: "self", core: "happy", emotion: "proud" },
];

const memory = (i: number): string => store.put({ type: "memory", kind: "fact", body: `The lantern by jetty ${String(i)} was painted green.` });

function feel(id: string, which: number, at: number, strength = 0.5): void {
  store.addFeelings(id, [{ ...FEELINGS[which % 3]!, strength }], { provenance: [{ source: "session", createdAt: at }] });
}

/** 240 memories, a pair between each and the next, in turn of every kind; the feeling carried by most; some holders gone. */
function pairedWorld(): void {
  const ids = Array.from({ length: 240 }, (_, i) => memory(i));
  // Few moments, so memories with nothing to do with each other share one.
  ids.forEach((id, i) => {
    if (i % 5 !== 4) feel(id, i, T0 + (i % 7) * 60_000);
  });
  const KINDS: [state: string, how: string | null, source: string][] = [
    ["settled", "changed", "session"],
    ["settled", "changed", "session"],
    ["settled", "changed", DREAM_MERGE_SOURCE],
    ["settled", "corrected", "session"],
    ["settled", "changed", "session"],
    ["settled", "open", "session"],
    ["unsettled", null, "dream"],
    ["withdrawn", "changed", "session"],
  ];
  for (let i = 0; i + 1 < ids.length; i++) {
    const [older, newer] = [ids[i]!, ids[i + 1]!];
    const [state, how, source] = KINDS[(i * 3 + Math.floor(i / 8)) % KINDS.length]!;
    // Three in four carry; the rest are pairs whose holder has other feelings or none.
    if (i % 4 !== 3) for (const f of store.feelingsFor(older)) store.addFeelings(newer, [{ whose: f.whose, core: f.core, emotion: f.emotion, strength: 0.4 }], { provenance: [{ source: "session", createdAt: f.created_at }] });
    // Every third the other way round: the older memory holds over the newer.
    const [holds, over] = i % 3 === 2 ? [older, newer] : [newer, older];
    const named = state === "settled" && how !== "open";
    inside.ops.run(
      `INSERT INTO contradictions (id, a, b, state, how, holds, over, source, flagged_day, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      `con_${String(i)}`, older, newer, state, how, named ? holds : null, named ? over : null, source, T0, T0,
    );
  }
  ids.forEach((id, i) => {
    if (i % 11 === 5) store.archive(id, "test");
    else if (i % 23 === 7) store.supersede(id, { type: "memory", kind: "fact", body: `The lantern by jetty ${String(i)} was taken down.` });
  });
}

/** The filter as first written: what the answers must equal, and the plan that was slow. */
const FIRST = (f: string, m: string): string => ` AND NOT EXISTS (SELECT 1 FROM contradictions c JOIN feelings g ON g.memory_id = c.holds
          JOIN memories h ON h.id = c.holds AND h.archived = 0 AND h.superseded_by IS NULL
        WHERE c.state = 'settled' AND c.how = 'changed' AND c.over = ${m}.id
          AND g.whose = ${f}.whose AND g.emotion = ${f}.emotion AND g.created_at = ${f}.created_at)`;

/** Runs `read` with the first-written filter in the store's place. */
function asFirst<T>(read: () => T): T {
  inside.notCarriedOn = FIRST;
  try {
    return read();
  } finally {
    delete (inside as Partial<Inside>).notCarriedOn;
  }
}

/** The plan lines of the one query `read` runs with the filter in it. */
function planOf(read: () => unknown): string[] {
  const { ops } = inside;
  const own = { all: ops.all.bind(ops), get: ops.get.bind(ops) };
  let plan: string[] | null = null;
  const note = (sql: string, params: unknown[]): void => {
    if (sql.includes("FROM contradictions c")) plan = own.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, ...params).map((r) => r.detail);
  };
  ops.all = ((sql: string, ...p: unknown[]) => (note(sql, p), own.all(sql, ...p))) as Ops["all"];
  ops.get = ((sql: string, ...p: unknown[]) => (note(sql, p), own.get(sql, ...p))) as Ops["get"];
  try {
    read();
  } finally {
    ops.all = own.all as Ops["all"];
    ops.get = own.get as Ops["get"];
  }
  if (plan === null) throw new Error("the read ran no query with the filter in it");
  return plan;
}

const READS: [name: string, read: () => unknown][] = [
  ["feelingsLive", () => store.feelingsLive()],
  ["feelingsSince, all", () => store.feelingsSince(0)],
  ["feelingsSince, some", () => store.feelingsSince(T0 + 4 * 60_000)],
  ["emotionCensus", () => store.emotionCensus()],
  ["emotionCensus, since a day", () => store.emotionCensus({ sinceDay: 0 })],
];

describe("the carried-feeling filter", () => {
  test("1. every read reaches the pairs by the memory's own, never by state, with statistics and without", () => {
    pairedWorld();
    for (const stats of [false, true]) {
      if (stats) inside.ops.exec("ANALYZE");
      for (const [name, read] of READS) {
        const plan = planOf(read);
        const pairs = [...new Set(plan.filter((d) => /^(SEARCH|SCAN) c\b/.test(d)))].sort();
        expect([name, stats, pairs]).toEqual([name, stats, ["SEARCH c USING INDEX contradictions_a (a=?)", "SEARCH c USING INDEX contradictions_b (b=?)"]]);
        // The holder's feelings by the holder, not by moment (many feelings can share one).
        expect(plan.filter((d) => /^(SEARCH|SCAN) g\b/.test(d)).every((d) => d.includes("feelings_memory (memory_id=?)"))).toBe(true);
        // The merge filter beside it is one list, built once: not asked per memory.
        expect(plan.some((d) => d.startsWith("LIST SUBQUERY"))).toBe(true);
      }
      // The control: the first-written filter fails the check above on this store.
      if (!stats) expect(asFirst(() => planOf(() => store.feelingsLive())).some((d) => /^SEARCH c .*contradictions_state/.test(d))).toBe(true);
    }
  });

  test("2. the same rows in the same order as the first-written filter", () => {
    pairedWorld();
    for (const [name, read] of READS) expect([name, read()]).toEqual([name, asFirst(read)]);
    // The store is one where the filter does something, and not to everything.
    const live = store.feelingsLive().length;
    const unfiltered = inside.ops.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM feelings f JOIN memories m ON m.id = f.memory_id WHERE m.archived = 0 AND m.superseded_by IS NULL
          AND m.id NOT IN (SELECT over FROM contradictions WHERE source = ? AND over IS NOT NULL)`,
      DREAM_MERGE_SOURCE,
    )!.n;
    expect(live).toBeGreaterThan(50);
    expect(live).toBeLessThan(unfiltered - 20);
  });

  test("3. a settle is over one of its pair's own two memories, whichever holds, and the carried feeling counts once", () => {
    // Settled as two memories (a new pair), and as a pair flagged before (its row updated).
    for (const [newerHolds, flagged] of [[true, false], [false, false], [true, true], [false, true]] as const) {
      const [older, newer] = [memory(1), memory(2)];
      feel(older, 0, T0);
      feel(newer, 0, T0);
      const [holds, over] = newerHolds ? [newer, older] : [older, newer];
      const flag = `con_flag_${String(newerHolds)}`;
      if (flagged) store.flagContradiction({ id: flag, x: newer, y: older, source: "dream", day: 0 });
      const out = settle(store, { ...(flagged ? { pair: flag, holds } : { holds, over }), how: "changed", actor: "session" });
      expect(out.ok).toBe(true);
      const pair = inside.ops.get<Row>("SELECT a, b, over FROM contradictions WHERE over = ?", over)!;
      expect(pair).toEqual({ a: older, b: newer, over });
      const mine = store.feelingsLive().map((f) => f.memory_id).filter((id) => id === older || id === newer);
      expect(mine).toEqual([holds]);
    }
  });
});
