/**
 * TWO MEMORIES PUT TOGETHER: a move-in into an online memory that has been
 * lived in (sync, 2027-01-01). Before, it was refused. `core/sync/merge/` says
 * what becomes one and what stays two; here is where it runs and how it is
 * undone.
 *
 * IN THE STAGING CHILD, ON A COPY. The online store is held shut and its file
 * only read; the merge is made on a copy in scratch, and the result takes the
 * store's place by the move-in's own one rename. Stopped anywhere before that,
 * nothing has changed, and the same file sent again does the whole of it.
 *
 * THE WAY BACK. At the rename the old database isn't deleted: it gets a second
 * name, `<tenant>/before-merge/counterparts.sqlite`, for 24 hours. Undoing puts
 * it back with what was said and deleted since carried over (`unmerge`). A day
 * and no more, and less when a delete in it is due sooner: what a person
 * deletes is gone everywhere a day later, this copy too. It is in no backup,
 * and an account's delete takes it with the folder.
 */
import { closeSync, existsSync, fsyncSync, linkSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { openEmbedder } from "../../src/adapters/claude-code/embed-client.js";
import { NO_FOLDER_SETTINGS } from "../../src/adapters/scopes.js";
import { withEmbedderDefault } from "../../src/adapters/config.js";
import { DATABASE_FILE, REMOVAL_HOLD_MS, Store, vacuumInto } from "../../src/core/store/index.js";
import { openDb } from "../../src/core/store/db.js";
import { computerOf, mergeStores, unmerge } from "../../src/core/sync/merge/stores.js";
import { livedMemories } from "./move-in-stage.js";
import { openReadOnly } from "./signups.js";
import type { MergeStoresReport } from "../../src/core/sync/merge/stores.js";

/** The folder in a tenant's, beside `store/`. */
export const BEFORE_MERGE = "before-merge";
export const BEFORE_MERGE_MS = 24 * 60 * 60 * 1000;
const INFO = "merge.json";

export type MergeAnswer =
  | {
      readonly ok: true;
      readonly memories: number;
      readonly lived: number;
      readonly bytes: number;
      /** New to the online memory, and how many it had already in the same words. */
      readonly added: number;
      readonly joined: number;
      /** What couldn't be brought: set aside by the merge, or left by the reader for a reason a person would want to hear. It is still on the computer. */
      readonly aside: number;
      /** What stays by design: starters, and what a night had already folded away. */
      readonly stayed: number;
      /** Memories here whose earlier version is something deleted on the computer. */
      readonly alsoEarlier: number;
      readonly clashes: number;
      /** The first delete waiting in the online memory as it was: the copy goes by then. 0: none. */
      readonly firstHold: number;
    }
  | { readonly ok: false; readonly status: number; readonly key: "tooBig" | "failed" | "notEmpty" | "syncing"; readonly where?: string };

/** Left behind on purpose, as in one memory: nothing a person would miss. */
const STAYS = /^(?:librarian:|starter$|card-fact$|night-undone$|names-a-deleted-memory$|on-this-computer$)/;

export interface MergeFileOptions {
  readonly embed: boolean;
  readonly timeZone?: string;
  /** Set SQLite's heap limit (process-wide: only ever in the child). */
  readonly heapLimitBytes?: number;
  /** Absent: a merge. Else the way back from the one made then. */
  readonly undo?: { readonly mergedAt: number };
}

/**
 * `other` (an upload rebuilt by staging, or for the way back the merged store
 * itself) into a copy of the database `base`, built in `<scratch>/merged`.
 * Neither is changed. Never throws.
 */
export function mergeFile(scratch: string, base: string, other: string, cap: number, opts: MergeFileOptions): MergeAnswer {
  const no = (status: number, key: "tooBig" | "failed" | "notEmpty" | "syncing", where?: string): MergeAnswer => ({ ok: false, status, key, ...(where === undefined ? {} : { where }) });
  let into: Store | null = null;
  let from: Store | null = null;
  try {
    const dir = join(scratch, "merged");
    const fromDir = join(scratch, "other");
    for (const d of [dir, fromDir]) {
      rmSync(d, { recursive: true, force: true });
      mkdirSync(d, { mode: 0o700 });
    }
    const db = join(dir, DATABASE_FILE);
    if (!vacuumInto(base, db).ok) return no(500, "failed", "merge:copy");
    if (!vacuumInto(other, join(fromDir, DATABASE_FILE)).ok) return no(500, "failed", "merge:copy-other");
    if (opts.heapLimitBytes !== undefined) {
      const c = openDb(db);
      c.exec(`PRAGMA hard_heap_limit = ${String(Math.floor(opts.heapLimitBytes))}`);
      c.close();
    }
    const zone = opts.timeZone === undefined ? {} : { timeZone: opts.timeZone };
    const snapshotsDir = join(scratch, "snapshots");
    // Indexed once, at the end.
    into = Store.open({ dir, snapshotsDir, indexLater: true, ...zone });
    // Folder settings are a computer's: what an online memory holds has travelled already.
    into.fenceWith(NO_FOLDER_SETTINGS);
    from = Store.open({ dir: fromDir, snapshotsDir, indexLater: true, ...zone });
    // A store from before sync's tables can't be merged into: the older rule stands.
    if (into.syncRead(() => true) === null || from.syncRead(() => true) === null) return no(409, "notEmpty", "merge:format");
    // A computer still in step with it would send the whole of its memory again, and undo the undoing.
    if (opts.undo !== undefined && from.syncRead((t) => t.db.get("SELECT 1 FROM sync_computers WHERE left_at IS NULL")) !== undefined) return no(409, "syncing", "merge:syncing");
    const firstHold = Math.min(...into.holds().map((h) => h.at + REMOVAL_HOLD_MS));
    const with_ = { computer: computerOf(from), backup: () => existsSync(base) };
    const r: MergeStoresReport = opts.undo === undefined ? mergeStores(from, into, with_) : unmerge(from, into, { ...with_, mergedAt: opts.undo.mergedAt });
    if (!r.ok) return no(500, "failed", "merge:no-backup");
    // A delete that can't be carried over would bring back what somebody deleted: then none of it is done.
    if (r.aside.some((a) => a.kind === "hold" || a.kind === "erase")) return no(500, "failed", "merge:delete");
    from.close();
    from = null;
    into.close();
    // Its word index and vectors, built here, not on the server's loop.
    const embedder = opts.embed ? openEmbedder(withEmbedderDefault({})) : null;
    into = Store.open({ dir, snapshotsDir, indexLater: true, ...zone, ...(embedder === null ? {} : { embed: embedder.embed }) });
    into.rebuildCache();
    into.close();
    into = null;
    for (const side of [`${db}-wal`, `${db}-shm`]) {
      if (side.endsWith("-wal") && existsSync(side) && statSync(side).size > 0) return no(500, "failed", "merge:wal");
      rmSync(side, { force: true });
    }
    const bytes = statSync(db).size;
    if (opts.undo === undefined && bytes > cap) return no(413, "tooBig", "merge:together");
    const stayed = r.left.filter((l) => STAYS.test(l.why)).length;
    return { ok: true, memories: r.after, lived: livedMemories(db), bytes, added: Math.max(0, r.after - r.before), joined: r.joined, aside: r.aside.length + r.left.length - stayed, stayed, alsoEarlier: r.alsoEarlier.length, clashes: r.clashes, firstHold: Number.isFinite(firstHold) ? firstHold : 0 };
  } catch {
    return no(500, "failed", "merge:threw");
  } finally {
    for (const s of [from, into]) {
      try {
        s?.close();
      } catch {
        /* the scratch goes either way */
      }
    }
  }
}

// ── the copy from before ────────────────────────────────────────────────────

export interface BeforeMerge {
  readonly db: string;
  readonly mergedAt: number;
  /** When it goes. */
  readonly until: number;
}

const folder = (tenant: string): string => join(tenant, BEFORE_MERGE);

/**
 * KEEP the database about to be replaced, under a second name on the same
 * volume: no copying, and the rename over its first name leaves this one. Its
 * write-ahead file is empty by now. Throws if it can't: then nothing is swapped.
 */
export function keepBefore(tenant: string, db: string, at: number, firstHold: number): BeforeMerge {
  const kept = makeBefore(tenant, at, firstHold, (to) => {
    linkSync(db, to);
    return true;
  });
  if (kept === null) throw new Error("the copy from before couldn't be kept");
  return kept;
}

function makeBefore(tenant: string, at: number, firstHold: number, make: (to: string) => boolean): BeforeMerge | null {
  const dir = folder(tenant);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { mode: 0o700 });
  const until = Math.min(at + BEFORE_MERGE_MS, firstHold > 0 ? firstHold : Number.MAX_SAFE_INTEGER);
  const db = join(dir, DATABASE_FILE);
  // The note last: it is what says there is a whole copy. Killed before it, `beforeOf` clears what there is.
  const part = `${db}.part`;
  if (!make(part)) {
    rmSync(dir, { recursive: true, force: true });
    return null;
  }
  renameSync(part, db);
  const note = join(dir, INFO);
  writeFileSync(`${note}.part`, JSON.stringify({ mergedAt: at, until }), { mode: 0o600 });
  flush(`${note}.part`);
  renameSync(`${note}.part`, note);
  return { db, mergedAt: at, until };
}

/** On the disk, not only handed to the system. */
function flush(path: string): void {
  const fd = openSync(path, "r+");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** Does it open, and is every page it says it has there? One cut short opens too: its first page is whole. */
function isWhole(path: string): boolean {
  const db = openReadOnly(path, true);
  try {
    const one = (sql: string): number => Number(Object.values((db.prepare(sql).all() as Record<string, unknown>[])[0] ?? {})[0]);
    return one("SELECT COUNT(*) FROM memories") >= 0 && one("PRAGMA page_count") * one("PRAGMA page_size") === statSync(path).size;
  } finally {
    db.close();
  }
}

/**
 * The same copy of a store that stays OPEN AND IN USE (an account whose first
 * computer is about to send what it holds): a whole copy, since a second name
 * would change with it. False: it couldn't be made, and nothing should arrive.
 */
export function copyBefore(tenant: string, store: Store, at: number): boolean {
  if (beforeOf(tenant, at) !== null) return true;
  const firstHold = Math.min(Number.MAX_SAFE_INTEGER, ...store.holds().map((h) => h.at + REMOVAL_HOLD_MS));
  return makeBefore(tenant, at, firstHold, (to) => {
    if (!vacuumInto(join(store.dir, DATABASE_FILE), to).ok || !isWhole(to)) return false;
    flush(to);
    return true;
  }) !== null;
}

/**
 * The copy to go back to. After a second move-in it is still the first one's,
 * while that lasts: "before" means before any of it.
 */
export function keepFirst(tenant: string, db: string, at: number, firstHold: number): BeforeMerge {
  return beforeOf(tenant, at) ?? keepBefore(tenant, db, at, firstHold);
}

/** The copy, while it may still be used. One past its time, or that says nothing readable, is removed. */
export function beforeOf(tenant: string, now: number): BeforeMerge | null {
  const dir = folder(tenant);
  if (!existsSync(dir)) return null;
  try {
    const v = JSON.parse(readFileSync(join(dir, INFO), "utf8")) as { mergedAt?: unknown; until?: unknown };
    const db = join(dir, DATABASE_FILE);
    if (typeof v.mergedAt === "number" && typeof v.until === "number" && now < v.until && existsSync(db)) return { db, mergedAt: v.mergedAt, until: v.until };
  } catch {
    /* removed below */
  }
  dropBefore(tenant);
  return null;
}

export function dropBefore(tenant: string): void {
  rmSync(folder(tenant), { recursive: true, force: true });
}

/**
 * ERASED SINCE THE COPY WAS MADE ("delete now", or a computer's), and its words
 * are still in the copy: the copy goes, and the way back with it. Words asked
 * to be erased aren't kept a day longer for the sake of an undo.
 */
function dropCopyOfErased(tenant: string, now: number): void {
  const before = beforeOf(tenant, now);
  const live = join(tenant, "store", DATABASE_FILE);
  if (before === null || !existsSync(live)) return;
  try {
    const gone = all(live, "SELECT DISTINCT r.memory_id AS id FROM removal_record r LEFT JOIN memories m ON m.id = r.memory_id WHERE r.stage IN ('dark', 'chased', 'complete') AND COALESCE(m.body, '') = ''", false);
    if (gone.length === 0) return;
    const kept = new Set(all(before.db, "SELECT id FROM memories WHERE body <> ''", true));
    if (gone.some((id) => kept.has(id))) dropBefore(tenant);
  } catch {
    /* looked at again at the next sweep */
  }
}
/** `still`: nobody writes to it. */
function all(path: string, sql: string, still: boolean): string[] {
  const db = openReadOnly(path, still);
  try {
    return (db.prepare(sql).all() as { id: string }[]).map((r) => r.id);
  } finally {
    db.close();
  }
}

/** Every store's copy that has had its time goes. By the server's clock, whoever is or isn't signed in. */
export function sweepBefore(tenantsRoot: string, now: number): number {
  let gone = 0;
  let names: string[] = [];
  try {
    names = readdirSync(tenantsRoot);
  } catch {
    return 0;
  }
  for (const n of names) {
    const tenant = join(tenantsRoot, n);
    if (!existsSync(folder(tenant))) continue;
    dropCopyOfErased(tenant, now);
    if (beforeOf(tenant, now) === null) gone += 1;
  }
  return gone;
}
