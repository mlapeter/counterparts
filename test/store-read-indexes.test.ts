/**
 * L1 step 2 (2026-12-01): the two per-prompt reads that walked every row of
 * `memories` — `Schemas`' list at open and recall's lived count — go through two
 * partial indexes, `memories_schema` and `memories_told`, that no version moves:
 * fresh stores have them from the DDL, a store already at this version gains
 * them from the worker (`buildReadIndexes`), and a store without them answers
 * the same, only slower. The `type = 'memory'` plans do not move.
 *
 * Hermetic: a fresh temp data dir per test, removed after.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openDb } from "../src/core/store/db.js";
import { Store } from "../src/core/store/index.js";
import { READ_INDEXES, readIndexesMissing } from "../src/core/store/operational.js";
import { paths } from "../src/core/store/paths.js";
import { SCHEMA_IDS_SQL } from "../src/core/store/reads-memories.js";
import { memoryWhere, notSourceCountSql } from "../src/core/store/shapes.js";
import type { MemoryFilter } from "../src/core/store/shapes.js";

let dir: string;
const open: Store[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-read-indexes-"));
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

type Ops = { all<T>(sql: string, ...a: unknown[]): T[]; get<T>(sql: string, ...a: unknown[]): T | undefined; run(sql: string, ...a: unknown[]): void };
const opsOf = (s: Store): Ops => (s as unknown as { ops: Ops }).ops;

function store(opts: { observer?: boolean } = {}): Store {
  const s = Store.open({ dir, ...(opts.observer === true ? { observer: true } : {}) });
  open.push(s);
  return s;
}

function plan(s: Store, sql: string, ...args: unknown[]): string {
  return opsOf(s)
    .all<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, ...args)
    .map((r) => r.detail)
    .join(" | ");
}

/** A store with memories, schema rows and told rows, some archived, some with no source. */
function seed(s: Store): void {
  for (let i = 0; i < 40; i++) s.put({ type: "memory", kind: "fact", body: `lived ${String(i)}` });
  for (let i = 0; i < 6; i++) {
    s.put({ type: "schema", kind: "person", title: `P${String(i)}`, body: `card ${String(i)}`, meta: { role: "entity", name: `P${String(i)}`, aliases: [] } });
  }
  const told = Array.from({ length: 7 }, (_, i) => s.put({ type: "memory", kind: "fact", body: `told ${String(i)}` }));
  const ops = opsOf(s);
  for (const id of told) ops.run("UPDATE memories SET source = 'told' WHERE id = ?", id);
  ops.run("UPDATE memories SET source = NULL WHERE id IN (SELECT id FROM memories WHERE body LIKE 'lived 1%')");
  ops.run("UPDATE memories SET source = 'other' WHERE id IN (SELECT id FROM memories WHERE body LIKE 'lived 2%')");
  s.archive(told[0] as string, "test");
  s.archive(told[1] as string, "test");
}

/** What `countMemories` answered before: the filter as one WHERE, a walk. */
function walkedCount(s: Store, filter: MemoryFilter): number {
  const { clause, args } = memoryWhere(filter);
  return opsOf(s).get<{ n: number }>(`SELECT COUNT(*) AS n FROM memories ${clause}`, ...args)?.n ?? 0;
}

function dropReadIndexes(): void {
  const db = openDb(paths.operational(dir));
  try {
    for (const n of READ_INDEXES) db.exec(`DROP INDEX IF EXISTS ${n}`);
  } finally {
    db.close();
  }
}

/** Plans for reads of `type = 'memory'` rows that a full `(type, id)` index was measured to move. */
const MEMORY_PLANS: [string, unknown[]][] = [
  ["SELECT id FROM memories WHERE type = ? AND archived = ? AND learned_on >= ? ORDER BY id", ["memory", 0, "2026-01-01"]],
  ["SELECT id FROM memories WHERE type = ? AND archived = ? ORDER BY id", ["memory", 0]],
  ["SELECT id, created_at FROM memories WHERE created_at > ? AND origin_session = ?", [0, "s"]],
  ["SELECT COUNT(*) AS n FROM memories WHERE archived = ?", [0]],
  ["SELECT id FROM memories WHERE type = ? ORDER BY id", ["memory"]],
];

describe("the read indexes (no format change)", () => {
  test("a fresh store has both, from the DDL", () => {
    const s = store();
    expect(readIndexesMissing(opsOf(s) as never)).toEqual([]);
    expect(s.buildReadIndexes()).toEqual({ built: [], ms: 0 });
  });

  test("schemaIds: the plan names memories_schema, and the rows and order are list({ type: 'schema' })'s", () => {
    const s = store();
    seed(s);
    expect(plan(s, SCHEMA_IDS_SQL)).toContain("memories_schema");
    expect(plan(s, SCHEMA_IDS_SQL)).not.toContain("TEMP B-TREE");
    expect(s.schemaIds()).toEqual(s.list({ type: "schema" }));
    expect(s.schemaIds().length).toBeGreaterThanOrEqual(6);
  });

  test("the bound list({ type }) an older build runs gives the walk's rows through one cached statement, schema then memory then schema", () => {
    const s = store();
    seed(s);
    const walk = (type: string): string[] =>
      opsOf(s)
        .all<{ id: string; type: string }>("SELECT id, type FROM memories")
        .filter((r) => r.type === type)
        .map((r) => r.id)
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (const type of ["schema", "memory", "schema", "memory"] as const) expect(s.list({ type })).toEqual(walk(type));
  });

  test("the lived count is exact: the walk's answer for every filter shape, NULL sources included", () => {
    const s = store();
    seed(s);
    const filters: MemoryFilter[] = [
      { archived: false, notSource: "told" },
      { archived: true, notSource: "told" },
      { notSource: "told" },
      { type: "memory", archived: false, notSource: "told" },
      { type: "schema", archived: false, notSource: "told" },
      { archived: false, notSource: "other" },
      { archived: false, notSource: "it's" },
    ];
    for (const f of filters) expect(s.countMemories(f)).toBe(walkedCount(s, f));
    // And the counts that never named a source are untouched.
    expect(s.countMemories({ archived: false })).toBe(walkedCount(s, { archived: false }));
  });

  test("the told half is index-only on memories_told; the total half stays on memories_birth", () => {
    const s = store();
    seed(s);
    const [sql, ...args] = notSourceCountSql({ archived: false, notSource: "told" });
    const p = plan(s, sql, ...args);
    expect(p).toContain("COVERING INDEX memories_told");
    expect(p).toContain("COVERING INDEX memories_birth");
    expect(p).not.toMatch(/SCAN memories(?! USING)/);
    const [wsql, ...wargs] = notSourceCountSql({ type: "memory", archived: false, notSource: "told" });
    expect(plan(s, wsql, ...wargs)).toContain("memories_told");
  });

  test("a store at this version without them answers the same; the worker builds them once; memory plans do not move", () => {
    const s0 = store();
    seed(s0);
    const lived = s0.countMemories({ archived: false, notSource: "told" });
    const ids = s0.schemaIds();
    s0.close();
    dropReadIndexes();

    const s = store();
    expect(readIndexesMissing(opsOf(s) as never)).toEqual([...READ_INDEXES]);
    // Without them: the same answers, the old plans, nothing thrown.
    expect(s.countMemories({ archived: false, notSource: "told" })).toBe(lived);
    expect(s.schemaIds()).toEqual(ids);
    expect(plan(s, SCHEMA_IDS_SQL)).not.toContain("memories_schema");
    const before = MEMORY_PLANS.map(([sql, a]) => plan(s, sql, ...a));

    const r = s.buildReadIndexes();
    expect(r.built).toEqual([...READ_INDEXES]);
    expect(s.buildReadIndexes()).toEqual({ built: [], ms: 0 });
    expect(readIndexesMissing(opsOf(s) as never)).toEqual([]);
    expect(plan(s, SCHEMA_IDS_SQL)).toContain("memories_schema");
    expect(s.countMemories({ archived: false, notSource: "told" })).toBe(lived);
    expect(s.schemaIds()).toEqual(ids);
    expect(MEMORY_PLANS.map(([sql, a]) => plan(s, sql, ...a))).toEqual(before);
  });

  test("an observer on a store without them reads the same answers and builds nothing", () => {
    const s0 = store();
    seed(s0);
    const lived = s0.countMemories({ archived: false, notSource: "told" });
    const ids = s0.schemaIds();
    s0.close();
    dropReadIndexes();

    const o = store({ observer: true });
    expect(o.countMemories({ archived: false, notSource: "told" })).toBe(lived);
    expect(o.schemaIds()).toEqual(ids);
    expect(() => o.buildReadIndexes()).toThrow();
    expect(readIndexesMissing(opsOf(o) as never)).toEqual([...READ_INDEXES]);
  });

  test("an index keeps itself current on later writes, with no code naming it (as an older build's would)", () => {
    const s = store();
    seed(s);
    const raw = openDb(paths.operational(dir));
    try {
      raw.run("UPDATE memories SET source = 'told' WHERE body = 'lived 30'");
      raw.run("UPDATE memories SET type = 'schema' WHERE body = 'lived 31'");
    } finally {
      raw.close();
    }
    expect(s.countMemories({ archived: false, notSource: "told" })).toBe(walkedCount(s, { archived: false, notSource: "told" }));
    expect(s.schemaIds()).toEqual(s.list({ type: "schema" }));
    expect(opsOf(s).get<{ integrity_check: string }>("PRAGMA integrity_check")?.integrity_check).toBe("ok");
  });
});
