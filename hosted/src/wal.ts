/**
 * A RESTART OF LITESTREAM NEVER LEAVES A BACKUP QUIETLY BEHIND (2027-01-01). SQLite writes each commit to a database's
 * write-ahead file (`-wal`). Litestream 0.5.17 reads that file, and after a restart reads on from where it stopped. While
 * it was away (every sign-up, delete and pause restarts it, for every store) SQLite may have folded that file into the
 * database and begun it again. Litestream then takes the new beginning for the next thing to read and misses what was
 * written between: a backup with old rows in it, or a broken one, until the next snapshot (`db.go#verifyWithExecutor`).
 *
 * Two parts:
 *   - before each start, every database Litestream is about to read is looked at (`readsOnRight`: a folder listing and two
 *     small reads, never a whole file). One whose `-wal` began again has it folded and emptied (`emptyWal`): Litestream
 *     meets a file shorter than where it stopped and takes a full copy. From then on nothing written can fool it, since the
 *     old bytes it would recognise are gone;
 *   - the server's connections fold the file later than Litestream does (`STREAMED_WAL_PAGES`), so it hardly ever begins
 *     again between that look and Litestream's first read.
 */
import { closeSync, existsSync, openSync, readSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { openDb } from "../../src/core/store/db.js";

/**
 * At how many pages in the `-wal` a hosted connection folds it itself (`OpenDbOptions.walPages`): about 16 MB. Litestream
 * folds at 1,000, which is also SQLite's own number. Not 0 (never): with Litestream stopped, off or failing, nothing else
 * would, and the file would grow until the store closed, on the person's quota.
 */
export const STREAMED_WAL_PAGES = 4000;

/** How long a fold waits for another connection: it blocks the server's one loop. */
const EMPTY_BUSY_MS = 100;

/** The first `n` bytes of a file, or null when it isn't there or is shorter. */
function head(path: string, n: number): Buffer | null {
  let fd: number;
  try {
    fd = openSync(path, "r");
  } catch {
    return null;
  }
  try {
    const out = Buffer.alloc(n);
    return readSync(fd, out, 0, n, 0) === n ? out : null;
  } finally {
    closeSync(fd);
  }
}

/**
 * Where Litestream stopped reading a database's `-wal`, from the newest file of its own state here (`<meta>/ltx/0/`): an
 * LTX header is 100 bytes, big-endian, with the place at 48, the length read at 56 and the `-wal`'s two salts at 64.
 * Null: it has read nothing here, or its state can't be read.
 */
function stoppedAt(meta: string): { end: bigint; salts: Buffer } | null {
  const dir = join(meta, "ltx", "0");
  let newest: string | undefined;
  try {
    newest = readdirSync(dir).filter((f) => /^[0-9a-f]{16}-[0-9a-f]{16}\.ltx$/.test(f)).sort().at(-1);
  } catch {
    return null;
  }
  const h = newest === undefined ? null : head(join(dir, newest), 100);
  if (h === null || h.toString("latin1", 0, 4) !== "LTX1") return null;
  return { end: h.readBigInt64BE(48) + h.readBigInt64BE(56), salts: h.subarray(64, 72) };
}

/**
 * Will Litestream read on from the right place in this database (its own state at `meta`)? True when the `-wal` is the one
 * it was reading, or is shorter than where it stopped (then it takes a full copy of its own accord), or when there's none.
 * Without a place of its own it may fetch its last one from the bucket, so a `-wal` that isn't empty is no for sure.
 */
export function readsOnRight(db: string, meta: string): boolean {
  const wal = head(`${db}-wal`, 32);
  if (wal === null) return true;
  const last = stoppedAt(meta);
  if (last === null) return false;
  return last.end > BigInt(statSync(`${db}-wal`).size) || wal.subarray(16, 24).equals(last.salts);
}

/** The `-wal` folded into the database and emptied. False when something else has the database now: a reader, a worker's write. */
export function emptyWal(path: string): boolean {
  // `openDb` makes a missing file.
  if (!existsSync(path)) return true;
  try {
    const db = openDb(path, { busyTimeoutMs: EMPTY_BUSY_MS });
    try {
      db.get("PRAGMA wal_checkpoint(TRUNCATE)");
    } finally {
      db.close();
    }
    return !existsSync(`${path}-wal`) || statSync(`${path}-wal`).size === 0;
  } catch {
    return false;
  }
}
