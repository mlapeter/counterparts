/**
 * L1 step 2 (2026-12-01): the worker's VACUUM of box 3 (`Store#vacuumCache`).
 * It rewrites where the cache's pages sit and nothing else, so every read
 * answers the same after it — ties included, where a renumbered rowid could
 * show if any read leaned on table order. It runs at most once a local day and
 * only once the file has drifted; a lock it cannot get, a newer build's cache
 * and a short disk are named skips; an open reader is not disturbed.
 *
 * Hermetic: a fresh temp data dir per test, removed after. No model is called.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Counterpart } from "../src/core/counterpart.js";
import {
  CACHE_SCHEMA_VERSION,
  CACHE_VACUUM_DAY_META_KEY,
  CACHE_VACUUM_DRIFT_ROWS,
  CACHE_VACUUM_MARK_META_KEY,
  CACHE_VACUUM_MAX_BYTES,
  CACHE_VACUUM_MAX_DAYS,
  cacheVacuumDue,
} from "../src/core/store/cache.js";
import { cacheLayoutFindings } from "../src/adapters/claude-code/doctor.js";
import { openDb } from "../src/core/store/db.js";
import { paths } from "../src/core/store/paths.js";
import { Store } from "../src/core/store/index.js";
import { READ_INDEXES } from "../src/core/store/operational.js";
import { runOnce } from "../src/adapters/claude-code/bin/runner.js";

let dir: string;
const open: Counterpart[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-cache-vacuum-"));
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

/**
 * A deterministic 8-d vector from the words. Bodies that differ only in their
 * last word ("tie", a number) share a vector, so cosines tie exactly and the
 * order among them is the id tie-break's alone.
 */
function embed(text: string): number[] {
  const v = new Array<number>(8).fill(0);
  for (const w of text.toLowerCase().split(/[^a-z]+/).filter((x) => x.length > 2 && x !== "tie")) {
    let h = 0;
    for (const ch of w) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    v[h % 8] = (v[h % 8] ?? 0) + 1;
  }
  return v.map((x) => x + 0.01);
}

function brain(): Counterpart {
  const c = Counterpart.open({ dir, identity: { name: "Mike" }, embed });
  open.push(c);
  return c;
}

type CacheDb = { all<T>(sql: string, ...p: unknown[]): T[]; get<T>(sql: string, ...p: unknown[]): T | undefined; run(sql: string, ...p: unknown[]): void };
const cacheOf = (c: Counterpart): CacheDb => (c.store as unknown as { cache: CacheDb }).cache;

const TOPICS = [
  "the deploy migration container",
  "river walk with the dog",
  "sourdough rise overnight kitchen",
  "garden tomatoes watering schedule",
];

/** Many memories, several per vector, written, rewritten and archived so the file holds free pages and moved rows. */
function fill(c: Counterpart): string[] {
  c.store.advanceClock("2026-10-01");
  const day = c.store.livedDay();
  const ids: string[] = [];
  for (let round = 0; round < 6; round++) {
    for (const t of TOPICS) {
      ids.push(
        c.store.put({
          type: "memory",
          kind: "fact",
          body: `${t} tie ${String(round)}`,
          salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 },
          physics: { birthDay: day, lastUsedDay: day },
        }),
      );
    }
  }
  // Rewrite some vectors (a replace moves the row to a new rowid) and drop some rows.
  for (const id of ids.slice(0, 8)) c.store.embedOne(id);
  for (const id of ids.slice(20, 23)) c.store.archive(id, "test");
  return ids;
}

/** Every read a prompt makes of box 3 that an order could leak into. */
function reads(c: Counterpart): unknown {
  return {
    nearest: TOPICS.map((t) => c.store.nearestTo(embed(t), 50).map((h) => [h.id, h.score])),
    reach: TOPICS.map((t) => c.store.nearestTo(embed(t), 5, { minStrength: 0.15 }).map((h) => h.id)),
    words: TOPICS.map((t) => c.store.search(t, 7).map((h) => [h.id, h.score])),
    rows: cacheOf(c).get<{ n: number }>("SELECT COUNT(*) AS n FROM embeddings")?.n,
    // The one read that leans on rowid order: EX1's sample of the newest indexed ids (`indexFromAnotherFile`).
    newest: cacheOf(c).all<{ memory_id: string }>("SELECT memory_id FROM doc_lens ORDER BY rowid DESC LIMIT 8").map((r) => r.memory_id),
  };
}

describe("the cache VACUUM (no format change)", () => {
  test("every read answers exactly the same after it, ties at the limit included; the mark is recorded", () => {
    const c = brain();
    fill(c);
    const before = reads(c);
    // The ties are real: several hits share a score, and a limit cuts through them.
    const scores = (before as { nearest: [string, number][][] }).nearest[0]?.map((h) => h[1]) ?? [];
    expect(new Set(scores).size).toBeLessThan(scores.length);

    const r = c.store.vacuumCache("2026-10-01");
    expect(r.reason).toBe("vacuumed");
    expect(reads(c)).toEqual(before);
    const meta = cacheOf(c).all<{ key: string; value: string }>(
      "SELECT key, value FROM cache_meta WHERE key IN (?, ?)",
      CACHE_VACUUM_DAY_META_KEY,
      CACHE_VACUUM_MARK_META_KEY,
    );
    expect(Object.fromEntries(meta.map((m) => [m.key, m.value]))).toEqual({
      [CACHE_VACUUM_DAY_META_KEY]: "2026-10-01",
      [CACHE_VACUUM_MARK_META_KEY]: String(cacheOf(c).get<{ m: number }>("SELECT MAX(rowid) AS m FROM embeddings")?.m),
    });
    expect(c.store.cacheVacuumState()).toEqual({ day: "2026-10-01", drift: 0, triedDay: "2026-10-01", failures: 0, error: null });
    // The same answers from a second process opened on the vacuumed file.
    c.close();
    const again = brain();
    expect(reads(again)).toEqual(before);
  });

  test("once a day, and only after drift: not due the same day, due past the drift line or after a quiet week", () => {
    const c = brain();
    fill(c);
    expect(c.store.vacuumCache("2026-10-01").reason).toBe("vacuumed");
    expect(c.store.vacuumCache("2026-10-01").reason).toBe("not-due");
    // The next day with nothing written: not due.
    expect(c.store.vacuumCache("2026-10-02")).toMatchObject({ reason: "not-due", drift: 0 });
    // A few rows written: still not due until a week has passed.
    c.store.put({ type: "memory", kind: "fact", body: "one more river walk", salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 } });
    expect(c.store.vacuumCache("2026-10-03")).toMatchObject({ reason: "not-due", drift: 1 });
    expect(c.store.vacuumCache(`2026-10-0${String(1 + CACHE_VACUUM_MAX_DAYS)}`).reason).toBe("vacuumed");

    // The rule itself, at its lines.
    expect(cacheVacuumDue({ day: null, drift: 0 }, "2026-10-01")).toBe(true);
    expect(cacheVacuumDue({ day: "2026-10-01", drift: 10_000 }, "2026-10-01")).toBe(false);
    expect(cacheVacuumDue({ day: "2026-10-01", drift: CACHE_VACUUM_DRIFT_ROWS }, "2026-10-02")).toBe(false);
    expect(cacheVacuumDue({ day: "2026-10-01", drift: CACHE_VACUUM_DRIFT_ROWS + 1 }, "2026-10-02")).toBe(true);
    expect(cacheVacuumDue({ day: "2026-10-01", drift: 0 }, "2026-12-01")).toBe(false);
    expect(cacheVacuumDue({ day: "2026-10-09", drift: 1 }, "2026-10-01")).toBe(true);
    expect(cacheVacuumDue({ day: "not a day", drift: 1 }, "2026-10-01")).toBe(true);
  });

  test("a cache reset (by any build) drops the mark, so it is due again", () => {
    const c = brain();
    fill(c);
    expect(c.store.vacuumCache("2026-10-01").reason).toBe("vacuumed");
    cacheOf(c).run("DELETE FROM cache_meta WHERE key LIKE ?", "vacuum%");
    expect(c.store.cacheVacuumState()?.day).toBeNull();
    expect(c.store.vacuumCache("2026-10-01").reason).toBe("vacuumed");
  });

  test("another writer holding the lock: a named skip at once, nothing changed, and it runs once the lock is gone", () => {
    const c = brain();
    fill(c);
    const before = reads(c);
    const other = openDb(paths.cache(dir), { wal: true });
    try {
      other.exec("BEGIN IMMEDIATE");
      const started = performance.now();
      const r = c.store.vacuumCache("2026-10-01");
      expect(r.reason).toBe("busy");
      // No wait for the lock (the busy timeout is 0 for the attempt only).
      expect(performance.now() - started).toBeLessThan(1_000);
      other.exec("ROLLBACK");
    } finally {
      other.close();
    }
    expect(c.store.cacheVacuumState()?.day).toBeNull();
    expect(reads(c)).toEqual(before);
    // The handle's own wait is back for everything else it does.
    expect(cacheOf(c).get<{ timeout: number }>("PRAGMA busy_timeout")?.timeout).toBe(5000);
    expect(c.store.vacuumCache("2026-10-01").reason).toBe("vacuumed");
    expect(reads(c)).toEqual(before);
  });

  test("a reader holding a snapshot is not disturbed; the fold says it could not finish", () => {
    const c = brain();
    fill(c);
    const before = reads(c);
    const reader = openDb(paths.cache(dir), { wal: true });
    try {
      reader.exec("BEGIN");
      const n = reader.get<{ n: number }>("SELECT COUNT(*) AS n FROM embeddings")?.n;
      const r = c.store.vacuumCache("2026-10-01");
      expect(r.reason).toBe("vacuumed");
      expect(r.foldBusy).toBe(true);
      // The reader's snapshot still reads, and reads what it read.
      expect(reader.get<{ n: number }>("SELECT COUNT(*) AS n FROM embeddings")?.n).toBe(n);
      reader.exec("COMMIT");
    } finally {
      reader.close();
    }
    expect(reads(c)).toEqual(before);
  });

  test("doctor is silent while the worker keeps up, before its first run, and amber when a drifted cache went two weeks without", () => {
    const at = (day: string | null, drift: number): ReturnType<typeof cacheLayoutFindings> =>
      cacheLayoutFindings({ cacheVacuumState: () => ({ day, drift }), today: () => "2026-12-01" });
    expect(at("2026-11-30", 5_000)).toEqual([]);
    expect(at(null, 13_000)).toEqual([]);
    expect(at("2026-10-01", CACHE_VACUUM_DRIFT_ROWS)).toEqual([]);
    const amber = at("2026-11-10", 900);
    expect(amber.map((f) => [f.key, f.severity])).toEqual([["cache-layout", "amber"]]);
    expect(cacheLayoutFindings({ cacheVacuumState: () => null, today: () => "2026-12-01" })).toEqual([]);
  });

  test("a newer build's cache is never rewritten; a short disk is a skip; an observer cannot run it", () => {
    const c = brain();
    fill(c);
    const size = Bun.file(paths.cache(dir)).size;
    expect(c.store.vacuumCache("2026-10-01", { free: size })).toMatchObject({ reason: "low-disk" });
    expect(c.store.cacheVacuumState()?.day).toBeNull();
    cacheOf(c).run("UPDATE cache_meta SET value = ? WHERE key = 'schemaVersion'", String(CACHE_SCHEMA_VERSION + 1));
    expect(c.store.vacuumCache("2026-10-01")).toEqual({ reason: "cache-ahead", ms: 0 });
    cacheOf(c).run("UPDATE cache_meta SET value = ? WHERE key = 'schemaVersion'", String(CACHE_SCHEMA_VERSION));
    c.close();
    const o = Counterpart.open({ dir, identity: { name: "Mike" }, embed, observer: true });
    open.push(o);
    expect(() => o.store.vacuumCache("2026-10-01")).toThrow();
  });
});

describe("the VACUUM's review fixes (2026-12-01)", () => {
  test("a store without vectors drifts too: its indexed documents count", () => {
    const s = Store.open({ dir });
    try {
      for (let i = 0; i < 5; i++) s.put({ type: "memory", kind: "fact", body: `words only ${String(i)}` });
      expect(s.vacuumCache("2026-10-01").reason).toBe("vacuumed");
      for (let i = 0; i < CACHE_VACUUM_DRIFT_ROWS + 5; i++) s.put({ type: "memory", kind: "fact", body: `more words ${String(i)}` });
      expect(s.embeddingCount()).toBe(0);
      expect(s.cacheVacuumState()?.drift).toBeGreaterThan(CACHE_VACUUM_DRIFT_ROWS);
      expect(s.vacuumCache("2026-10-02").reason).toBe("vacuumed");
      expect(s.cacheVacuumState()?.drift).toBe(0);
    } finally {
      s.close();
    }
  });

  test("a skip that will hold tomorrow is one failed day: asked once a day, counted, said by doctor, cleared by a success", () => {
    const c = brain();
    fill(c);
    const size = Bun.file(paths.cache(dir)).size;
    expect(c.store.vacuumCache("2026-10-01", { free: 1 })).toMatchObject({ reason: "low-disk", code: "LOW_DISK" });
    // The same day: not asked again at every worker run.
    expect(c.store.vacuumCache("2026-10-01")).toMatchObject({ reason: "not-due" });
    // The temporary directory's volume counts too.
    expect(c.store.vacuumCache("2026-10-02", { free: 10 * size, tempFree: size })).toMatchObject({ reason: "low-disk" });
    expect(c.store.vacuumCache("2026-10-03", { free: 1 })).toMatchObject({ reason: "low-disk" });
    expect(c.store.cacheVacuumState()).toMatchObject({ day: null, failures: 3, error: "LOW_DISK", triedDay: "2026-10-03" });
    const said = cacheLayoutFindings({ cacheVacuumState: () => c.store.cacheVacuumState(), today: () => "2026-10-03" });
    expect(said.map((f) => [f.key, f.severity])).toEqual([["cache-layout", "amber"]]);
    expect(said[0]?.detail).toContain("too little free disk");
    // Room again: it lands, and the count is gone.
    expect(c.store.vacuumCache("2026-10-04", { free: 10 * size, tempFree: 10 * size }).reason).toBe("vacuumed");
    expect(c.store.cacheVacuumState()).toMatchObject({ day: "2026-10-04", failures: 0, error: null });
    expect(cacheLayoutFindings({ cacheVacuumState: () => c.store.cacheVacuumState(), today: () => "2026-10-04" })).toEqual([]);
    // The size cap is a named skip of the same kind (400 MB, far above any test file).
    expect(CACHE_VACUUM_MAX_BYTES).toBe(400 * 1024 * 1024);
  });

  test(
    "a remember while another process holds the cache's write lock: saved, not thrown, and indexed by the worker after",
    () => {
      const c = brain();
      fill(c);
      const other = openDb(paths.cache(dir), { wal: true });
      let id = "";
      try {
        other.exec("BEGIN IMMEDIATE");
        // Waits half a second, then defers the index write instead of throwing.
        const from = performance.now();
        id = c.store.put({
          type: "memory",
          kind: "fact",
          body: "the lighthouse keeper paints the railing every spring",
          salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 },
        });
        expect(performance.now() - from).toBeLessThan(2_500);
        other.exec("ROLLBACK");
      } finally {
        other.close();
      }
      expect(c.store.row(id)).toBeDefined();
      expect(c.store.pendingIndexIds()).toEqual([id]);
      expect(c.store.search("lighthouse railing", 5).map((h) => h.id)).not.toContain(id);
      expect(c.store.vectorOf(id)).toBeNull();
      expect(c.store.reindexPending()).toEqual({ indexed: 1, deindexed: 0, failed: 0, left: 0 });
      expect(c.store.pendingIndexIds()).toEqual([]);
      expect(c.store.search("lighthouse railing", 5).map((h) => h.id)).toContain(id);
      expect(c.store.vectorOf(id)).not.toBeNull();
      // Nothing pending: nothing to do.
      expect(c.store.reindexPending()).toEqual({ indexed: 0, deindexed: 0, failed: 0, left: 0 });
    },
    20_000,
  );

  for (const how of ["by itself after a moment", "when it searches"]) {
    test(`who saved while the index was busy finds it ${how}, with no worker; what was put away meanwhile is gone`, async () => {
      const c = brain();
      fill(c);
      const mem = (body: string): string =>
        c.store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 } });
      const kept = mem("the ferry timetable changes in october");
      const other = openDb(paths.cache(dir), { wal: true });
      other.exec("BEGIN IMMEDIATE");
      const id = mem("the lighthouse keeper paints the railing every spring");
      c.store.archive(kept, "test");
      // Its first try finds the index busy still.
      if (how === "by itself after a moment") await Bun.sleep(1_300);
      expect(new Set(c.store.pendingIndexIds())).toEqual(new Set([id, kept]));
      other.exec("ROLLBACK");
      other.close();
      if (how === "by itself after a moment") {
        for (let i = 0; i < 100 && c.store.pendingIndexIds().length > 0; i++) await Bun.sleep(50);
        expect(c.store.pendingIndexIds()).toEqual([]);
      } else {
        // Nothing else runs in between.
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 600);
      }
      expect(c.store.search("lighthouse railing", 5).map((h) => h.id)).toContain(id);
      expect(c.store.search("ferry timetable october", 5).map((h) => h.id)).not.toContain(kept);
      expect(c.store.pendingIndexIds()).toEqual([]);
      expect(c.store.vectorOf(id)).not.toBeNull();
    }, 20_000);
  }

  test("the pending list follows the row as it stands: a write deferred then archived is not indexed back; a locked archive and supersede defer their removal instead of throwing", () => {
    const c = brain();
    fill(c);
    // Short waits: the lock is real, the five seconds are not the point here.
    (c.store as unknown as { cache: { exec(sql: string): void } }).cache.exec("PRAGMA busy_timeout = 50");
    const mem = (body: string): string =>
      c.store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 } });
    const found = (cue: string, id: string): boolean => c.store.search(cue, 10).some((h) => h.id === id);
    const kept = mem("the ferry timetable changes in october");
    const old = mem("the bakery opens at seven on weekdays");
    expect(found("bakery weekdays", old)).toBe(true);

    const other = openDb(paths.cache(dir), { wal: true });
    let deferred = "";
    let head = "";
    try {
      other.exec("BEGIN IMMEDIATE");
      deferred = mem("the harbour crane is painted orange");
      // Each committed in box 2; none throws.
      c.store.archive(kept, "test");
      head = c.store.supersede(old, { type: "memory", kind: "fact", body: "the bakery opens at eight on weekdays", salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 } });
      other.exec("ROLLBACK");
    } finally {
      other.close();
    }
    c.store.archive(deferred, "test");
    expect(new Set(c.store.pendingIndexIds())).toEqual(new Set([deferred, kept, head, old]));
    // Stale until the worker runs: the archived and superseded rows still sit in the word index.
    expect(found("ferry timetable october", kept)).toBe(true);

    expect(c.store.reindexPending()).toEqual({ indexed: 1, deindexed: 3, failed: 0, left: 0 });
    expect(found("harbour crane orange", deferred)).toBe(false);
    expect(found("ferry timetable october", kept)).toBe(false);
    expect(found("bakery weekdays", old)).toBe(false);
    expect(found("bakery eight weekdays", head)).toBe(true);
  });

  test("one id that will not index does not hold the rest: counted, left on the list, the others done", () => {
    const c = brain();
    fill(c);
    (c.store as unknown as { cache: { exec(sql: string): void } }).cache.exec("PRAGMA busy_timeout = 50");
    const other = openDb(paths.cache(dir), { wal: true });
    const ids: string[] = [];
    try {
      other.exec("BEGIN IMMEDIATE");
      for (const b of ["first quiet note about kites", "second quiet note about tides", "third quiet note about owls"]) {
        ids.push(c.store.put({ type: "memory", kind: "fact", body: b, salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 } }));
      }
      other.exec("ROLLBACK");
    } finally {
      other.close();
    }
    const store = c.store as unknown as { indexOneNow: (doc: { id: string }) => void };
    const real = store.indexOneNow.bind(store);
    store.indexOneNow = (doc) => {
      if (doc.id === ids[0]) throw new Error("this one is broken");
      real(doc);
    };
    expect(c.store.reindexPending()).toEqual({ indexed: 2, deindexed: 0, failed: 1, left: 1 });
    expect(c.store.pendingIndexIds()).toEqual([ids[0] as string]);
    store.indexOneNow = real;
    expect(c.store.reindexPending()).toEqual({ indexed: 1, deindexed: 0, failed: 0, left: 0 });
  });

  test("a busy VACUUM leaves no attempt day (the next run tries); an over-size cache is silent in doctor", () => {
    const c = brain();
    fill(c);
    const other = openDb(paths.cache(dir), { wal: true });
    try {
      other.exec("BEGIN IMMEDIATE");
      expect(c.store.vacuumCache("2026-10-01").reason).toBe("busy");
      other.exec("ROLLBACK");
    } finally {
      other.close();
    }
    expect(c.store.cacheVacuumState()?.triedDay).toBeNull();
    // A cache over the cap: nothing the owner can do, so no amber, however many days.
    expect(
      cacheLayoutFindings({ cacheVacuumState: () => ({ day: "2026-09-01", drift: 50_000, triedDay: "2026-12-01", failures: 9, error: "TOO_LARGE" }), today: () => "2026-12-01" }),
    ).toEqual([]);
  });

  test("the real runner on a store at this version without the read indexes: builds them and VACUUMs, once", async () => {
    const s = Store.open({ dir });
    for (let i = 0; i < 12; i++) s.put({ type: "memory", kind: "fact", body: `seeded ${String(i)}` });
    s.put({ type: "schema", kind: "person", title: "Wren", body: "Wren", meta: { role: "entity", name: "Wren", aliases: [] } });
    s.close();
    const raw = openDb(paths.operational(dir));
    try {
      for (const n of READ_INDEXES) raw.exec(`DROP INDEX IF EXISTS ${n}`);
    } finally {
      raw.close();
    }
    const first = await runOnce({ config: { dataDir: dir }, embedder: null, date: "2026-10-01" });
    expect(first.readIndexes?.built).toEqual(["memories_schema", "memories_told"]);
    expect(first.vacuum?.reason).toBe("vacuumed");
    const again = await runOnce({ config: { dataDir: dir }, embedder: null, date: "2026-10-01" });
    expect(again.readIndexes).toBeUndefined();
    expect(again.vacuum?.reason).toBe("not-due");
  });
});
