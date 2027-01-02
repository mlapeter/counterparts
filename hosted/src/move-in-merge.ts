/**
 * TWO MEMORIES PUT TOGETHER: a move-in into an online memory that has been
 * lived in (sync, 2027-01-01). Before, it was refused. `core/sync/merge/` says
 * what becomes one and what stays two; here is where it runs and how it is
 * undone.
 *
 * IN THE STAGING CHILD, ON A COPY, WHILE THE ONLINE STORE STAYS OPEN. The merge
 * is made from a copy in scratch. Then the store is held shut, compared with
 * what was copied (`changedSince`), and where nothing has changed the result
 * takes its place by the move-in's own one rename. Anything changed: the result
 * is thrown away and made again, twice, and then with the store shut. Stopped
 * anywhere before the rename, nothing has changed, and the same file sent again
 * does the whole of it.
 *
 * THE WAY BACK. At the rename the old database isn't deleted: it gets a second
 * name, `<tenant>/before-merge/counterparts.sqlite`, for 24 hours. Undoing puts
 * it back with what was said and deleted since carried over (`unmerge`). A day
 * and no more, and less when a delete in it is due sooner: what a person
 * deletes is gone everywhere a day later, this copy too. It is in no backup,
 * and an account's delete takes it with the folder.
 */
import { closeSync, copyFileSync, existsSync, fsyncSync, linkSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

import { openEmbedder } from "../../src/adapters/claude-code/embed-client.js";
import { NO_FOLDER_SETTINGS } from "../../src/adapters/scopes.js";
import { withEmbedderDefault } from "../../src/adapters/config.js";
import { DATABASE_FILE, REMOVAL_HOLD_MS, Store, vacuumInto } from "../../src/core/store/index.js";
import { openDb } from "../../src/core/store/db.js";
import { ERASED_ELSEWHERE } from "../../src/core/sync/delete-state.js";
import { computerOf, mergeStores, noteNow, unmerge } from "../../src/core/sync/merge/stores.js";
import { livedMemories } from "./move-in-stage.js";
import { openReadOnly } from "./signups.js";
import type { Noted } from "../../src/core/sync/merge/since.js";
import type { MergeStoresReport } from "../../src/core/sync/merge/stores.js";

/** The folder in a tenant's, beside `store/`. */
export const BEFORE_MERGE = "before-merge";
export const BEFORE_MERGE_MS = 24 * 60 * 60 * 1000;
const INFO = "merge.json";
/** What the online memory held right after the merge, ids and prints (`since.ts`): what it says beyond that was said since. */
const NOTED = "noted.json";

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
      /** Links use had made on the other side, which aren't brought. */
      readonly links: number;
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
  /** The copy to go back to and its note (null: it has none): the one an undo starts from, or the one an earlier merge left. */
  readonly kept?: { readonly db: string; readonly noted: string | null; readonly mergedAt: number };
  /** The online store is in use: read it once, into `asCopied`, for `changedSince` to compare with. */
  readonly open?: boolean;
}

/** In scratch: the online store as the merge read it. */
export const asCopied = (scratch: string): string => join(scratch, "as-copied.sqlite");
/** In scratch, after a merge: the note of what there is now, and the copy of an earlier merge with what was said online since carried into it. */
const notedIn = (scratch: string): string => join(scratch, NOTED);
const broughtOn = (scratch: string): string => join(scratch, "before.sqlite");
/** How many things had no place in it. */
const shortIn = (scratch: string): string => join(scratch, "before.short");

/** What a try left in scratch goes at once: something in it may have been erased since. */
export function dropTry(scratch: string): void {
  for (const d of ["merged", "other", "snapshots", "kept"]) rmSync(join(scratch, d), { recursive: true, force: true });
  for (const f of [notedIn(scratch), broughtOn(scratch)]) rmSync(f, { force: true });
  dropCopy(scratch);
}

function dropCopy(scratch: string): void {
  for (const end of ["", "-wal", "-shm", "-journal"]) rmSync(`${asCopied(scratch)}${end}`, { force: true });
}

/**
 * WHAT MAY DIFFER between the store now and as it was copied, and is then lost at the swap. Everything else, and any
 * table not named here, starts the merge again. What a chat that only asks writes, and what is lost with it:
 * `gate_session`, which memories one conversation was already shown, so one may be shown to it again and the ones it
 * used in those minutes aren't strengthened for it; `mcp.recall`, a line in the log of tool use; a count of background
 * processes. `_litestream_*` is the backup's own, written by it with nobody there.
 */
export const MAY_DIFFER = {
  tables: ["gate_session", "sqlite_sequence", "_litestream_seq", "_litestream_lock"],
  /** New lines of these names, with no once-only key. A line gone or altered is a change. */
  events: ["mcp.recall"],
  meta: ["adapter.spawn.started.count"],
} as const;

/** The tables that differ between the store at `live`, which nobody may be writing to, and the copy `then`. Throws if it can't tell. */
export function changedSince(then: string, live: string): string[] {
  if (!existsSync(then) || !existsSync(live)) throw new Error("nothing to compare");
  const db = openDb(live);
  try {
    db.exec(`ATTACH DATABASE '${then.replace(/'/g, "''")}' AS was`);
    const list = (names: readonly string[]): string => names.map((n) => `'${n}'`).join(", ");
    const shape = (of: string): string =>
      JSON.stringify(db.all(`SELECT type, name, sql FROM ${of}.sqlite_master WHERE tbl_name NOT IN (${list(MAY_DIFFER.tables)}) ORDER BY type, name`));
    if (shape("main") !== shape("was")) return ["sqlite_master"];
    const out: string[] = [];
    for (const { name } of db.all<{ name: string }>("SELECT name FROM main.sqlite_master WHERE type = 'table' ORDER BY name")) {
      if ((MAY_DIFFER.tables as readonly string[]).includes(name)) continue;
      const t = `"${name.replace(/"/g, '""')}"`;
      const but = name === "meta" ? ` WHERE key NOT IN (${list(MAY_DIFFER.meta)})` : "";
      // Only what is new in `main` may be passed over, so a line gone from the log still counts.
      const fresh = name === "events" ? ` WHERE NOT (dedup_key IS NULL AND name IN (${list(MAY_DIFFER.events)}) AND seq > (SELECT COALESCE(MAX(seq), 0) FROM was.events))` : but;
      const differs =
        db.get(`SELECT 1 WHERE (SELECT COUNT(*) FROM main.${t}${fresh}) <> (SELECT COUNT(*) FROM was.${t}${but})`) ??
        db.get(`SELECT 1 FROM (SELECT * FROM main.${t}${fresh} EXCEPT SELECT * FROM was.${t}${but}) LIMIT 1`);
      if (differs !== undefined) out.push(name);
    }
    return out;
  } finally {
    db.close();
  }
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
    // One look at a store in use, and everything after from that: the merge, and the comparison at the end.
    if (opts.open === true) {
      dropCopy(scratch);
      const online = opts.undo === undefined ? base : other;
      if (!vacuumInto(online, asCopied(scratch)).ok) return no(500, "failed", "merge:copy-open");
      if (opts.undo === undefined) base = asCopied(scratch);
      else other = asCopied(scratch);
    }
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
    // Before this merge touches it: what was said online since the last one goes into that one's copy, while the two can be told apart.
    if (opts.undo === undefined && opts.kept !== undefined) bringOn(scratch, into, opts.kept, zone);
    const was = opts.undo === undefined ? null : readNoted(opts.kept?.noted ?? null);
    const r: MergeStoresReport = opts.undo === undefined ? mergeStores(from, into, with_) : unmerge(from, into, { ...with_, mergedAt: opts.undo.mergedAt, ...(was === null ? {} : { was }) });
    if (!r.ok) return no(500, "failed", "merge:no-backup");
    // A delete that can't be carried over would bring back what somebody deleted: then none of it is done.
    if (r.aside.some((a) => a.kind === "hold" || a.kind === "erase")) return no(500, "failed", "merge:delete");
    from.close();
    from = null;
    if (opts.undo === undefined) writeFileSync(notedIn(scratch), JSON.stringify(noteNow(into)), { mode: 0o600 });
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
    return { ok: true, memories: r.after, lived: livedMemories(db), bytes, added: Math.max(0, r.after - r.before), joined: r.joined, aside: r.aside.length + r.left.length - stayed, stayed, alsoEarlier: r.alsoEarlier.length, links: r.links, clashes: r.clashes, firstHold: Number.isFinite(firstHold) ? firstHold : 0 };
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

/**
 * A SECOND MOVE-IN, WITH THE FIRST ONE'S COPY STILL THERE. What was said online between the two is carried into a copy
 * of that copy, and after the swap it takes its place with this merge's note (`keepOn`). So an undo only ever has to
 * tell what was said since the LAST merge, and never whose words were whose between two. `online` is as it was before this merge.
 */
function bringOn(scratch: string, online: Store, kept: NonNullable<MergeFileOptions["kept"]>, zone: { timeZone?: string }): void {
  rmSync(broughtOn(scratch), { force: true });
  const dir = join(scratch, "kept");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { mode: 0o700 });
  const db = join(dir, DATABASE_FILE);
  if (!vacuumInto(kept.db, db).ok) throw new Error("kept:copy");
  const before = Store.open({ dir, snapshotsDir: join(scratch, "snapshots"), indexLater: true, ...zone });
  let short = 0;
  try {
    before.fenceWith(NO_FOLDER_SETTINGS);
    const was = readNoted(kept.noted);
    const r = unmerge(online, before, { computer: computerOf(online), backup: () => true, mergedAt: kept.mergedAt, ...(was === null ? {} : { was }) });
    if (!r.ok) throw new Error("kept:put");
    // What found no place in it goes on without: the undo says how many (`keepOn`). To leave the first copy standing for
    // one of them would leave the whole of this move-in online after an undo that said it was done.
    short = r.aside.length;
  } finally {
    before.close();
  }
  // A whole file with nothing beside it, and no word of what was erased in its free pages.
  if (!vacuumInto(db, broughtOn(scratch)).ok) throw new Error("kept:whole");
  writeFileSync(shortIn(scratch), String(short), { mode: 0o600 });
  rmSync(dir, { recursive: true, force: true });
}

function readNoted(path: string | null): Noted | null {
  if (path === null || !existsSync(path)) return null;
  const v = JSON.parse(readFileSync(path, "utf8")) as Partial<Noted>;
  return Array.isArray(v.ids) && typeof v.rows === "object" && v.rows !== null ? (v as Noted) : null;
}

// ── the copy from before ────────────────────────────────────────────────────

export interface BeforeMerge {
  readonly db: string;
  /** Beside it: what there was right after the merge (`NOTED`). Null for a copy made when a computer first synced. */
  readonly noted: string | null;
  readonly mergedAt: number;
  /** When it goes. */
  readonly until: number;
  /** Things said online between two move-ins that found no place in this copy: an undo goes without them, and says so. */
  readonly short: number;
  /** A later move-in's words couldn't be told apart in it (`keepWhole`): after an undo, what the computer wrote between the two is still online. */
  readonly whole: boolean;
}

const folder = (tenant: string): string => join(tenant, BEFORE_MERGE);

/**
 * KEEP the database about to be replaced, under a second name on the same
 * volume: no copying, and the rename over its first name leaves this one. Its
 * write-ahead file is empty by now. Throws if it can't: then nothing is swapped.
 */
export function keepBefore(tenant: string, db: string, at: number, firstHold: number, scratch: string | null = null): BeforeMerge {
  const kept = makeBefore(tenant, at, firstHold, (to) => {
    linkSync(db, to);
    if (scratch !== null) copyFileSync(notedIn(scratch), join(folder(tenant), NOTED));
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
  const noted = existsSync(join(dir, NOTED)) ? NOTED : null;
  writeInfo(dir, { mergedAt: at, until, db: DATABASE_FILE, noted, short: 0, whole: false });
  return { db, noted: noted === null ? null : join(dir, noted), mergedAt: at, until, short: 0, whole: false };
}

interface Info {
  readonly mergedAt: number;
  readonly until: number;
  readonly db: string;
  readonly noted: string | null;
  readonly short: number;
  readonly whole: boolean;
}
function writeInfo(dir: string, info: Info): void {
  const note = join(dir, INFO);
  writeFileSync(`${note}.part`, JSON.stringify(info), { mode: 0o600 });
  flush(`${note}.part`);
  renameSync(`${note}.part`, note);
}

/**
 * AFTER A LATER MOVE-IN'S SWAP: the copy with what was said online before it (`bringOn`), and this merge's note, take the
 * first ones' places together, by the one rename of the file that names them. Stopped before that, the first ones stand,
 * and an undo keeps what the computer wrote between the two: more than it should, and nothing less. Its time is the first's.
 */
export function keepOn(tenant: string, scratch: string, now: number): void {
  const had = beforeOf(tenant, now);
  if (had === null || !existsSync(broughtOn(scratch))) return;
  const dir = folder(tenant);
  const n = String(Date.now());
  const [db, noted] = [`counterparts-${n}.sqlite`, `noted-${n}.json`];
  copyFileSync(broughtOn(scratch), join(dir, db));
  copyFileSync(notedIn(scratch), join(dir, noted));
  for (const f of [db, noted]) flush(join(dir, f));
  const short = existsSync(shortIn(scratch)) ? Number(readFileSync(shortIn(scratch), "utf8")) : 0;
  writeInfo(dir, { mergedAt: had.mergedAt, until: had.until, db, noted, short: had.short + short, whole: had.whole });
  for (const f of [had.db, had.noted]) if (f !== null) rmSync(f, { force: true });
}

/** `keepOn` failed after the swap: the first copy stands, so an undo leaves what the computer wrote between the two. It has to say so. */
export function keepWhole(tenant: string, now: number): void {
  const had = beforeOf(tenant, now);
  if (had !== null) writeInfo(folder(tenant), { mergedAt: had.mergedAt, until: had.until, db: basename(had.db), noted: had.noted === null ? null : basename(had.noted), short: had.short, whole: true });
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
export function keepFirst(tenant: string, db: string, at: number, firstHold: number, scratch: string | null = null): BeforeMerge {
  return beforeOf(tenant, at) ?? keepBefore(tenant, db, at, firstHold, scratch);
}

/** The copy, while it may still be used. One past its time, or that says nothing readable, is removed. */
export function beforeOf(tenant: string, now: number): BeforeMerge | null {
  const dir = folder(tenant);
  if (!existsSync(dir)) return null;
  try {
    const v = JSON.parse(readFileSync(join(dir, INFO), "utf8")) as Partial<Info>;
    const db = join(dir, basename(v.db ?? DATABASE_FILE));
    const noted = typeof v.noted === "string" ? join(dir, basename(v.noted)) : null;
    // Still the store's own file under a second name: the swap it was kept for never came, so there is nothing to undo.
    if (sameFile(db, join(tenant, "store", DATABASE_FILE))) {
      dropBefore(tenant);
      return null;
    }
    if (typeof v.mergedAt === "number" && typeof v.until === "number" && now < v.until && existsSync(db)) {
      // What a stop in the middle of `keepOn` left: it has words, and nothing else would look in it.
      for (const f of readdirSync(dir)) if (![INFO, basename(db), ...(noted === null ? [] : [basename(noted)])].some((n) => f === n || f === `${n}-wal` || f === `${n}-shm`)) rmSync(join(dir, f), { force: true });
      return { db, noted, mergedAt: v.mergedAt, until: v.until, short: typeof v.short === "number" ? v.short : 0, whole: v.whole === true };
    }
  } catch {
    /* removed below */
  }
  dropBefore(tenant);
  return null;
}

function sameFile(a: string, b: string): boolean {
  if (!existsSync(a) || !existsSync(b)) return false;
  const [x, y] = [statSync(a, { bigint: true }), statSync(b, { bigint: true })];
  return x.ino === y.ino && x.dev === y.dev;
}

export function dropBefore(tenant: string): void {
  rmSync(folder(tenant), { recursive: true, force: true });
}

/**
 * ERASED SINCE THE COPY WAS MADE ("delete now", or a computer's), and its words
 * are still in the copy: the copy goes, and the way back with it. Words asked
 * to be erased aren't kept a day longer for the sake of an undo.
 *
 * One erased on a computer counts as soon as it is heard of: this store's own
 * removal sweep takes its words next, and the copy would only outlast them.
 */
export function dropCopyOfErased(tenant: string, now: number): void {
  const before = beforeOf(tenant, now);
  const live = join(tenant, "store", DATABASE_FILE);
  if (before === null || !existsSync(live)) return;
  try {
    const gone = all(live, `SELECT DISTINCT r.memory_id AS id FROM removal_record r LEFT JOIN memories m ON m.id = r.memory_id WHERE (r.stage IN ('dark', 'chased', 'complete') AND COALESCE(m.body, '') = '')
      OR (r.stage = 'erasing' AND r.reason LIKE '${ERASED_ELSEWHERE}%' AND NOT EXISTS (SELECT 1 FROM removal_record b WHERE b.memory_id = r.memory_id AND b.stage = 'released' AND b.seq > r.seq))`, false);
    if (gone.length === 0) return;
    const kept = new Set(all(before.db, "SELECT id FROM memories WHERE body <> ''", true));
    if (gone.some((id) => kept.has(id))) dropBefore(tenant);
    else if (before.noted !== null) forget(before.noted, gone);
  } catch {
    /* looked at again at the next sweep */
  }
}
/** An erased memory's prints go out of the note: nothing made from its words is kept. */
function forget(noted: string, gone: readonly string[]): void {
  const was = readNoted(noted);
  if (was === null || !gone.some((id) => was.rows[id] !== undefined)) return;
  const out = new Set(gone);
  writeFileSync(`${noted}.part`, JSON.stringify({ ids: was.ids, rows: Object.fromEntries(Object.entries(was.rows).filter(([id]) => !out.has(id))) }), { mode: 0o600 });
  renameSync(`${noted}.part`, noted);
}
/** `still`: nobody writes to it. Nor to one with no write-ahead file beside it, which some builds won't open read-only any other way. */
function all(path: string, sql: string, still: boolean): string[] {
  const db = openReadOnly(path, still || !existsSync(`${path}-wal`));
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
