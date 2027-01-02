/**
 * `counterparts export --move-up <file>` (UP1, 2026-12-03): this memory as the
 * one file Counterparts Online's "Bring your local memory" takes.
 *
 * WHAT IT IS. The store's database, copied through `VACUUM INTO` (export's own
 * path, never a file copy of a live database), changed ON THE COPY only, then
 * gzipped. One file, `<name>.sqlite.gz`, mode 600: `gunzip` gives back a plain
 * Counterparts database that any SQLite opens and `counterparts import` takes.
 *
 * WHAT CHANGES ON THE COPY, and nothing else does (the store in use is only read):
 *   - `gate_session` is emptied. It is per-session recall state that means
 *     nothing to another host, and it holds each turn's cue words and a running
 *     embedding of the session's prompts (R1 §3, C3). Hosted empties it again.
 *   - Over the hosted size limit only: telemetry rows (`events` with no latch,
 *     the per-turn `recall_turns`) older than `TRIM_KEEP_DAYS` lived days go,
 *     then the copy is vacuumed. No memory is in them; doctor's and the
 *     mechanisms page's history before that day stays behind. Said, with the cost.
 *   - Two `meta` rows: which Counterparts made the file and when. Hosted reads
 *     the first to refuse a file from a newer Counterparts than its own; it
 *     trusts nothing else the file says about itself (sizes, schema, counts are
 *     measured there again).
 *
 * WHAT DOESN'T GO, by construction: `spans/` (the raw conversation text, never
 * in the database), the journal copy, the cache (hosted rebuilds it from the
 * rows), snapshots, config. Folders (`folder_projects`, each memory's project)
 * travel unchanged: hosted's wakes don't use them yet, and dropping them would
 * lose them for good.
 *
 * NOT ENCRYPTED, and said so: the server must read it to take it in, so a
 * passphrase layer would only move the plaintext to the server's memory (R1 §2).
 * `--move-up` is the explicit choice; the file is the store's own plaintext
 * already on this disk, and the terminal says to delete it after the upload.
 *
 * NO UPLOAD FROM HERE. Export's promise is no silent egress: this command
 * writes a file and the person carries it to the account page in a browser,
 * signed in. Nothing in it talks to the network.
 */
import { createReadStream, createWriteStream, existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";

import { DATABASE_FILE, assertSafeDataDir, forbiddenRoots, isWithin, paths } from "../../core/store/index.js";
import type { Store } from "../../core/store/index.js";
import { homeCount } from "../dashboard/web/views/today.js";
import { openDb } from "../../core/store/db.js";
import { EXPORT_SCRATCH_PREFIX, sweepStaleExportScratch } from "./export.js";
import { vacuumInto } from "./snapshot.js";

/**
 * The hosted beta's size limit for one memory: `hosted/src/limits.ts#STORE_QUOTA_BYTES`,
 * mirrored because `src/` never imports from `hosted/`. A hosted test asserts
 * the two are equal. What hosted counts is the store's folder without its cache,
 * which for a moved-up memory is this database, uncompressed.
 */
export const HOSTED_QUOTA_BYTES = 100 * 1024 * 1024;

/** Telemetry younger than this many lived days is kept when a copy has to shrink. */
export const TRIM_KEEP_DAYS = 14;

/** The `meta` rows the copy carries: the Counterparts that wrote it, and when (ISO). */
export const MOVE_UP_VERSION_KEY = "moveUp.version";
export const MOVE_UP_AT_KEY = "moveUp.at";

/** The file's ending: what it is, said by its name too (hosted knows it by its first bytes). */
export const MOVE_UP_SUFFIX = ".sqlite.gz";

export interface MoveUpOptions {
  /** Where the file goes. A name without `.sqlite.gz` gets it. */
  readonly file: string;
  /** The Counterparts writing it (`packageVersion()`). */
  readonly version: string;
  /** Replace a file already there. */
  readonly overwrite?: boolean;
  /** The limit to check against; the hosted default when absent. */
  readonly quotaBytes?: number;
  readonly now?: () => number;
}

export interface MoveUpReport {
  readonly ok: boolean;
  readonly reason: string;
  readonly file: string;
  /** The database's size uncompressed: what hosted counts against its limit. */
  readonly bytes: number;
  /** The file's size, gzipped: what the upload carries. */
  readonly gzBytes: number;
  readonly quotaBytes: number;
  /** Live memories as the home counts them (`homeCount`): what the account page will say it took. */
  readonly memories: number;
  /** Per-session recall rows left out (always). */
  readonly sessionRows: number;
  /** Telemetry rows trimmed because the copy was over the limit; 0 when it fit. */
  readonly trimmedEvents: number;
  readonly trimmedTurns: number;
  /** The first lived day whose telemetry was kept, when a trim ran. */
  readonly keptFromDay: number | null;
  /** Still over the limit after the trim: the account page will refuse it as it is. */
  readonly overQuota: boolean;
}

/** `name.sqlite.gz`, whatever ending was typed. */
export function moveUpFileName(file: string): string {
  const abs = resolve(file);
  if (abs.endsWith(MOVE_UP_SUFFIX)) return abs;
  if (abs.endsWith(".sqlite")) return `${abs}.gz`;
  return `${abs}${MOVE_UP_SUFFIX}`;
}

/** Megabytes, one decimal: how the account page and this command both say a size. */
export function mb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function moveUpExport(store: Store, opts: MoveUpOptions): Promise<MoveUpReport> {
  const quotaBytes = opts.quotaBytes ?? HOSTED_QUOTA_BYTES;
  const file = moveUpFileName(opts.file);
  const base = { file, bytes: 0, gzBytes: 0, quotaBytes, memories: 0, sessionRows: 0, trimmedEvents: 0, trimmedTurns: 0, keptFromDay: null, overQuota: false };
  const refused = (reason: string): MoveUpReport => ({ ok: false, reason, ...base });

  try {
    // ONE FILE, so export's folder guard (`assertSafeTarget`) is the wrong one:
    // it refuses a folder that CONTAINS the store, which for a file would refuse
    // the home folder itself. What a file must not be is inside the store, or
    // in v1's live roots, both sides resolved through links first (§5 G3).
    assertSafeDataDir(file);
    mkdirSync(dirname(file), { recursive: true });
    const parent = realpathSync(dirname(file));
    assertSafeDataDir(parent);
    for (const root of [store.dir, ...forbiddenRoots()]) {
      let real: string;
      try {
        real = realpathSync(root);
      } catch {
        continue;
      }
      if (isWithin(real, parent)) throw new Error(`refusing to write inside ${root}: name a file somewhere else, like your home folder.`);
    }
  } catch (err) {
    return refused(String((err as Error).message ?? err));
  }
  if (existsSync(file) && opts.overwrite !== true) {
    return refused(`refusing to replace ${file}, which is already there. Name another file, or pass --overwrite.`);
  }

  // The scratch is a PLAINTEXT copy: export's own private temp folder (700),
  // removed in the `finally`, swept after an hour if a kill left it.
  sweepStaleExportScratch();
  const scratch = mkdtempSync(join(tmpdir(), EXPORT_SCRATCH_PREFIX));
  const copy = join(scratch, DATABASE_FILE);
  const partial = `${file}.partial-${String(process.pid)}`;
  try {
    const copied = vacuumInto(paths.operational(store.dir), copy);
    if (!copied.ok) return refused(`the copy could not be made: ${copied.error}`);

    let memories = 0;
    let sessionRows = 0;
    let trimmedEvents = 0;
    let trimmedTurns = 0;
    let keptFromDay: number | null = null;
    const db = openDb(copy);
    try {
      const tables = new Set(db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => r.name));
      // The home's count (MV1, `today.ts#homeCount`), read off the store the copy was made from: the number the
      // account page says moved in and the hosted home says next. Starter notes apart, cards in, the journal out.
      memories = homeCount(store);
      if (tables.has("gate_session")) {
        sessionRows = db.get<{ n: number }>("SELECT COUNT(*) AS n FROM gate_session")?.n ?? 0;
        db.run("DELETE FROM gate_session");
      }
      const at = new Date(opts.now?.() ?? Date.now()).toISOString();
      db.run("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", MOVE_UP_VERSION_KEY, opts.version);
      db.run("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", MOVE_UP_AT_KEY, at);
      db.exec("VACUUM");
      if (statSync(copy).size > quotaBytes) {
        // Over the limit: the telemetry goes first, since no memory is in it.
        const lastDay = db.get<{ d: number | null }>("SELECT MAX(day) AS d FROM events")?.d ?? null;
        if (lastDay !== null) {
          keptFromDay = Math.max(0, lastDay - TRIM_KEEP_DAYS + 1);
          trimmedEvents = db.get<{ n: number }>("SELECT COUNT(*) AS n FROM events WHERE dedup_key IS NULL AND day < ?", keptFromDay)?.n ?? 0;
          db.run("DELETE FROM events WHERE dedup_key IS NULL AND day < ?", keptFromDay);
          if (tables.has("recall_turns")) {
            trimmedTurns = db.get<{ n: number }>("SELECT COUNT(*) AS n FROM recall_turns WHERE day < ?", keptFromDay)?.n ?? 0;
            db.run("DELETE FROM recall_turns WHERE day < ?", keptFromDay);
          }
          db.exec("VACUUM");
        }
      }
    } finally {
      db.close();
    }
    // A write-ahead file would hold what the database doesn't: none may be left.
    for (const side of [`${copy}-wal`, `${copy}-shm`]) {
      if (existsSync(side) && statSync(side).size > 0) return refused("the copy kept a write-ahead file; run it again.");
      rmSync(side, { force: true });
    }
    const bytes = statSync(copy).size;

    await pipeline(createReadStream(copy), createGzip({ level: 6 }), createWriteStream(partial, { mode: 0o600 }));
    renameSync(partial, file);
    const gzBytes = statSync(file).size;
    const overQuota = bytes > quotaBytes;
    return {
      ok: true,
      reason: "",
      file,
      bytes,
      gzBytes,
      quotaBytes,
      memories,
      sessionRows,
      trimmedEvents,
      trimmedTurns,
      keptFromDay: trimmedEvents + trimmedTurns > 0 ? keptFromDay : null,
      overQuota,
    };
  } catch (err) {
    return refused(`the file could not be written: ${String((err as Error).message ?? err)}`);
  } finally {
    rmSync(partial, { force: true });
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** What the terminal says after a move-up export: what's in it, what isn't, what it costs, what's next. */
export function moveUpLines(r: MoveUpReport, owed: number | null): string[] {
  const lines = [
    `Wrote ${r.file}: ${r.memories} memor${r.memories === 1 ? "y" : "ies"}, ${mb(r.bytes)} of memory (${mb(r.gzBytes)} to upload).`,
    "It is NOT encrypted (the online service has to read it to take it in): keep it private, and delete it once it is uploaded.",
  ];
  if (r.sessionRows > 0) lines.push(`Left out: ${r.sessionRows} rows of per-session recall state (each conversation's cue words); they mean nothing on another host.`);
  if (r.trimmedEvents + r.trimmedTurns > 0) {
    lines.push(
      `Trimmed to fit: ${r.trimmedEvents + r.trimmedTurns} telemetry rows from before lived day ${String(r.keptFromDay)} (the last ${TRIM_KEEP_DAYS} days kept). No memory is in them; the cost is doctor's and the mechanisms page's history before then, which stays here.`,
    );
  }
  lines.push("Not in it: spans/ (the raw conversation text), the journal copy and the word index (rebuilt online from the memories). Folders travel as they are.");
  if (owed !== null && owed > 0) {
    lines.push(
      `${owed} session${owed === 1 ? " is" : "s are"} still waiting to be written up, and their words don't travel. To keep them, run counterparts catch-up first, then this again.`,
    );
  }
  if (r.overQuota) {
    lines.push(
      `This is over the online limit of ${mb(r.quotaBytes)} a memory, so the account page will refuse it as it is. Email support@counterparts.ai from the address you signed up with to ask for a bigger limit first.`,
    );
  } else {
    lines.push(`It uses ${mb(r.bytes)} of the ${mb(r.quotaBytes)} an online memory may hold.`);
  }
  lines.push(
    'Next: sign in at Counterparts Online, open your account page, and use "Bring your local memory". If the online memory already holds something, the page says what can be done. The memory here stays as it is.',
  );
  return lines;
}
