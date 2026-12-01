/**
 * L1 cold store open (2026-12-01): the two reads that dragged most of
 * `memories` into the page cache at every open, with no format change.
 *
 *   1. `Store#list` for schema rows filtered on `kind`/`archived` only: the type
 *      a LITERAL and `+kind`/`+archived`, so the planner reads `memories_schema`
 *      rather than every `kind = 'self'` row through `memories_kind` — but only
 *      when the store has that index; without it today's SQL, unchanged.
 *   2. `Schemas.load`: one narrow select of the schema rows
 *      (`walk-seam.ts#schemaRowsWalking`) instead of `row(id)` per id.
 *
 * Hermetic: a fresh temp data dir per test, removed after.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openDb } from "../src/core/store/db.js";
import { Store } from "../src/core/store/index.js";
import { READ_INDEXES, rowTombstoned } from "../src/core/store/operational.js";
import { paths } from "../src/core/store/paths.js";
import { listSql } from "../src/core/store/reads-memories.js";
import { memoryWhere } from "../src/core/store/shapes.js";
import type { MemoryFilter } from "../src/core/store/shapes.js";
import { SCHEMA_ROWS_SQL, SCHEMA_WALK_COLUMNS, schemaRowsWalking } from "../src/core/store/walk-seam.js";
import { Schemas, TUNABLES } from "../src/core/schemas/index.js";
import { ownerRemoval } from "../src/adapters/cli/removal.js";

let dir: string;
const open: Store[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-cold-open-"));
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

function store(): Store {
  const s = Store.open({ dir });
  open.push(s);
  return s;
}

function close(s: Store): void {
  s.close();
  open.splice(open.indexOf(s), 1);
}

function plan(s: Store, sql: string, ...args: unknown[]): string {
  return opsOf(s)
    .all<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, ...args)
    .map((r) => r.detail)
    .join(" | ");
}

function dropSchemaIndex(): void {
  const db = openDb(paths.operational(dir));
  try {
    for (const n of READ_INDEXES) db.exec(`DROP INDEX IF EXISTS ${n}`);
  } finally {
    db.close();
  }
}

/** What `list` answered before: every row, filtered and sorted in code. */
function walked(s: Store, filter: MemoryFilter): string[] {
  const { clause, args } = memoryWhere(filter);
  return opsOf(s)
    .all<{ id: string }>(`SELECT id FROM memories ${clause}`, ...args)
    .map((r) => r.id)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Memories of kind `self` far outnumbering the schema rows, as on a real store; self/place/person cards, some archived. */
function seedLists(s: Store): void {
  for (let i = 0; i < 60; i++) s.put({ type: "memory", kind: i % 3 === 0 ? "fact" : "self", body: `lived ${String(i)}` });
  for (let i = 0; i < 5; i++) s.put({ type: "schema", kind: "self", body: `self card ${String(i)}`, meta: { role: "page" } });
  for (let i = 0; i < 4; i++) s.put({ type: "schema", kind: "place", body: `place ${String(i)}`, meta: { role: "entity", name: `Place${String(i)}`, aliases: [] } });
  for (let i = 0; i < 4; i++) s.put({ type: "schema", kind: "person", body: `card ${String(i)}`, meta: { role: "entity", name: `P${String(i)}`, aliases: [] } });
  const archivedSelf = s.list({ type: "schema", kind: "self" })[1] as string;
  s.archive(archivedSelf, "test");
  s.archive(s.list({ type: "schema", kind: "place" })[0] as string, "test");
}

const SHAPES: MemoryFilter[] = [
  { type: "schema", kind: "self", archived: false },
  { type: "schema", kind: "self", archived: true },
  { type: "schema", kind: "self" },
  { type: "schema", kind: "place", archived: false },
  { type: "schema", archived: false },
  { type: "schema", archived: true },
  { type: "schema" },
];

describe("fix 1: a list of schema rows on memories_schema, only when the store has it", () => {
  test("with the index: the hinted SQL, its plan on memories_schema with no sort, the walk's rows and order", () => {
    const s = store();
    seedLists(s);
    for (const f of SHAPES) {
      const { sql, args } = listSql(f, true);
      expect(sql).toContain("type = 'schema'");
      expect(sql).not.toContain("INDEXED BY");
      if (f.kind !== undefined) expect(sql).toContain("+kind = ?");
      if (f.archived !== undefined) expect(sql).toContain("+archived = ?");
      const p = plan(s, sql, ...args);
      expect(`${JSON.stringify(f)}: ${p}`).toContain("memories_schema");
      expect(p).not.toContain("TEMP B-TREE");
      expect(s.list(f)).toEqual(walked(s, f));
    }
    // The hook's identity read found something to find (not vacuous).
    expect(s.list({ type: "schema", kind: "self", archived: false })).toHaveLength(4);
  });

  test("the bound form it replaces walked memories_kind (why this exists)", () => {
    const s = store();
    seedLists(s);
    const { sql, args } = listSql({ type: "schema", kind: "self", archived: false }, false);
    expect(sql).toBe("SELECT id FROM memories WHERE type = ? AND kind = ? AND archived = ? ORDER BY id");
    expect(args).toEqual(["schema", "self", 0]);
    expect(plan(s, sql, ...args)).not.toContain("memories_schema");
  });

  test("without the index: today's SQL exactly, the same rows; the worker's build switches the same handle over", () => {
    const s0 = store();
    seedLists(s0);
    const before = SHAPES.map((f) => s0.list(f));
    close(s0);
    dropSchemaIndex();

    const s = store();
    for (const f of SHAPES) {
      const legacy = memoryWhere(f);
      expect(listSql(f, false)).toEqual({ sql: `SELECT id FROM memories ${legacy.clause} ORDER BY id`, args: legacy.args });
    }
    // Which SQL `list` really ran: the statements it prepared, by text.
    const seen: string[] = [];
    const ops = opsOf(s);
    const all = ops.all.bind(ops);
    ops.all = <T>(sql: string, ...a: unknown[]): T[] => {
      seen.push(sql);
      return all<T>(sql, ...a);
    };
    expect(SHAPES.map((f) => s.list(f))).toEqual(before);
    expect(seen.filter((q) => q.startsWith("SELECT id FROM memories")).every((q) => q.includes("type = ?"))).toBe(true);
    expect(seen.some((q) => q.includes("type = 'schema'"))).toBe(false);
    // `sqlite_master` asked once for the open, not once per list.
    expect(seen.filter((q) => q.includes("sqlite_master"))).toHaveLength(1);

    seen.length = 0;
    expect(s.buildReadIndexes().built).toEqual([...READ_INDEXES]);
    expect(SHAPES.map((f) => s.list(f))).toEqual(before);
    expect(seen.some((q) => q.includes("type = 'schema' AND +kind = ?"))).toBe(true);
  });

  test("a store opened fresh on a file that already has memories_schema RUNS the hinted SQL (the live hook's case)", () => {
    const s0 = store();
    seedLists(s0);
    const want = walked(s0, { type: "schema", kind: "self", archived: false });
    close(s0);

    const s = store();
    const seen: string[] = [];
    const ops = opsOf(s);
    const all = ops.all.bind(ops);
    ops.all = <T>(sql: string, ...a: unknown[]): T[] => {
      seen.push(sql);
      return all<T>(sql, ...a);
    };
    expect(s.list({ type: "schema", kind: "self", archived: false })).toEqual(want);
    expect(s.list({ type: "schema", kind: "place", archived: false })).toEqual(walked(s, { type: "schema", kind: "place", archived: false }));
    // `list`'s statements end in ORDER BY id; the test's own `walked` reads do not.
    const lists = seen.filter((q) => q.startsWith("SELECT id FROM memories WHERE") && q.endsWith("ORDER BY id"));
    expect(lists).toEqual([
      "SELECT id FROM memories WHERE type = 'schema' AND +kind = ? AND +archived = ? ORDER BY id",
      "SELECT id FROM memories WHERE type = 'schema' AND +kind = ? AND +archived = ? ORDER BY id",
    ]);
    expect(seen.filter((q) => q.includes("sqlite_master"))).toHaveLength(1);
  });

  test("a schema list with any other filter keeps today's SQL; memory lists never change", () => {
    const s = store();
    seedLists(s);
    for (const f of [
      { type: "schema", kind: "self", archived: false, source: "authored" },
      { type: "schema", band: "core" },
      { type: "schema", learnedOnFrom: "2026-01-01" },
      { type: "memory", kind: "self", archived: false },
      { kind: "self", archived: false },
    ] as MemoryFilter[]) {
      const legacy = memoryWhere(f);
      expect(listSql(f, true)).toEqual({ sql: `SELECT id FROM memories ${legacy.clause} ORDER BY id`, args: legacy.args });
      expect(s.list(f)).toEqual(walked(s, f));
    }
  });
});

/** The private state `load` builds, Maps and Sets as arrays in insertion order. */
function stateOf(s: Schemas): string {
  const ser = (x: unknown): unknown => {
    if (x instanceof Map) return [...x.entries()].map(([k, v]) => [k, ser(v)]);
    if (x instanceof Set) return [...x].map(ser);
    if (Array.isArray(x)) return x.map(ser);
    if (x !== null && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, ser(v)]));
    return x;
  };
  const p = s as unknown as Record<string, unknown>;
  return JSON.stringify(ser({
    index: p["index"],
    faded: p["faded"],
    meta: p["meta"],
    byEntity: p["byEntity"],
    skips: p["skips"],
    walked: p["walked"],
    caughtUpAt: p["caughtUpAt"],
  }));
}

/** `load` as it was before this change, replayed on a fresh index: `schemaIds()`, then `row(id)` per id. */
function loadTheOldWay(st: Store): Schemas {
  const s = Schemas.open({ store: st });
  const p = s as unknown as Record<string, unknown> & { take(id: string, row: unknown): void };
  const fresh = (x: unknown): unknown => new ((x as object).constructor as new () => unknown)();
  for (const k of ["index", "faded", "meta", "byEntity", "walked"]) p[k] = fresh(p[k]);
  p["skips"] = { removed: 0, unaccounted: [] };
  const mark = st.changeMark();
  const denied = new Set(st.deniedIds());
  const walkedIds = p["walked"] as Set<string>;
  const skips = p["skips"] as { removed: number; unaccounted: string[] };
  for (const id of st.schemaIds()) {
    walkedIds.add(id);
    const row = st.row(id);
    if (row === undefined) continue;
    if (denied.has(id)) {
      skips.removed += 1;
      continue;
    }
    if (rowTombstoned(row)) {
      skips.unaccounted.push(id);
      continue;
    }
    p.take(id, row);
  }
  p["caughtUpAt"] = mark;
  return s;
}

/** Every case `load` treats apart: cards live, faded and otherwise archived; beliefs, one superseded; a removed belief; a tombstone nobody explains; a schema row that is no element. */
function seedSchemas(): { removed: string; tombstoned: string; faded: string; archived: string; superseded: string; successor: string } {
  const st = Store.open({ dir });
  const s = Schemas.open({ store: st });
  for (let i = 0; i < 30; i++) st.put({ type: "memory", kind: "person", body: `lived ${String(i)}`, physics: { birthDay: 0, lastUsedDay: 0 } });
  const ada = s.mention({ name: "Ada", kind: "person", source: "Ada prefers async review", chunkRef: "c1", day: 0, aliases: ["Ada L"] }).id as string;
  const bob = s.mention({ name: "Bob", kind: "entity", source: "Bob runs the night shift", chunkRef: "c2", day: 0 }).id as string;
  const cy = s.mention({ name: "Cyrus", kind: "entity", source: "Cyrus left in March", chunkRef: "c3", day: 0 }).id as string;
  const dee = s.mention({ name: "Deirdre", kind: "entity", source: "Deirdre moved away", chunkRef: "c4", day: 0 }).id as string;
  // A migrated belief's strength, so the pressure below can cross its bar.
  const first = s.addBelief({
    birthRoute: "migrated",
    channel: "migrated",
    entityId: ada,
    statement: "Ada prefers async review",
    day: 0,
    dimensions: { relevance: 0.6, emotional: 0.6, predictive: 0.6 },
  }).id as string;
  const removed = s.addBelief({ birthRoute: "reflection", entityId: ada, statement: "Ada reads faster when talked through it", day: 0 }).id as string;
  const tombstoned = s.addBelief({ birthRoute: "reflection", entityId: bob, statement: "Bob likes the night shift", day: 0 }).id as string;
  s.addBelief({ birthRoute: "reflection", entityId: bob, statement: "Bob drinks his coffee black", day: 0 });
  // Superseded: three days of pressure cross the bar and the belief is revised.
  let successor = "";
  for (const day of [1, 2, 3]) {
    const cid = st.put({
      type: "memory",
      kind: "person",
      body: "Ada asked for a live walkthrough instead",
      salience: { novelty: null, relevance: 0.45, emotional: 0.45, predictive: 0.45 },
      physics: { birthDay: day, lastUsedDay: day },
    });
    const out = s.challengeBelief({ updates: first, challengerId: cid, day });
    if (out.successorId !== undefined && out.successorId !== null) successor = out.successorId;
  }
  expect(successor).not.toBe("");
  st.archive(cy, TUNABLES.FADE_REASON);
  st.archive(dee, "test");
  s.ensureSelfSubject();
  st.put({ type: "schema", kind: "self", body: "the page", meta: { role: "page" } });
  st.close();

  const r = Store.open({ dir });
  ownerRemoval(r, { targetId: removed, actor: "owner", reason: "the owner asked", requestedAt: 0 });
  r.close();
  const db = openDb(paths.operational(dir));
  try {
    db.run("UPDATE memories SET body = '', content_hash = '' WHERE id = ?", tombstoned);
  } finally {
    db.close();
  }
  return { removed, tombstoned, faded: cy, archived: dee, superseded: first, successor };
}

const PICKED = SCHEMA_WALK_COLUMNS;

describe("fix 2: Schemas.load reads the schema rows in one select", () => {
  for (const indexed of [true, false]) {
    test(`${indexed ? "with" : "without"} memories_schema: each row is row(id)'s columns, in schemaIds() order`, () => {
      seedSchemas();
      if (!indexed) dropSchemaIndex();
      const st = store();
      const rows = schemaRowsWalking(st);
      expect(rows.map((r) => r.id)).toEqual(st.schemaIds());
      expect(rows.length).toBeGreaterThanOrEqual(10);
      for (const r of rows) {
        const full = st.row(r.id) as unknown as Record<string, unknown>;
        expect(Object.keys(r).sort()).toEqual([...PICKED].sort());
        expect(r).toEqual(Object.fromEntries(PICKED.map((k) => [k, full[k]])) as never);
      }
      expect(plan(st, SCHEMA_ROWS_SQL)).toContain(indexed ? "memories_schema" : "SCAN memories");
      expect(plan(st, SCHEMA_ROWS_SQL)).not.toContain("TEMP B-TREE");
    });

    test(`${indexed ? "with" : "without"} memories_schema: the index load builds is the old load's, removed, tombstoned, faded, archived and superseded rows included`, () => {
      const ids = seedSchemas();
      if (!indexed) dropSchemaIndex();
      const st = store();
      const now = Schemas.open({ store: st });
      const then = loadTheOldWay(st);
      expect(stateOf(now)).toBe(stateOf(then));
      // Not vacuous: every case was there to be treated apart.
      expect(now.loadSkips()).toEqual({ removed: 1, unaccounted: [ids.tombstoned] });
      expect(now.element(ids.removed)).toBeUndefined();
      expect(now.entities().map((e) => e.id)).not.toContain(ids.faded);
      expect(now.entities({ includeArchived: true }).map((e) => e.id)).toEqual(expect.arrayContaining([ids.faded, ids.archived]));
      expect((now as unknown as { faded: { lookup(t: string): string[] } }).faded.lookup("cyrus")).toEqual([ids.faded]);
      expect(now.aliasIndex().lookup("deirdre")).toEqual([]);
      expect(now.aliasIndex().lookup("ada")).toHaveLength(1);
      expect(now.aliasIndex().lookup("bob")).toHaveLength(1);
      expect(st.row(ids.superseded)?.archived).toBe(1);
      expect(now.element(ids.successor)?.role).toBe("belief");
    });
  }
});
