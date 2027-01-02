/**
 * WORDS THAT WERE TAKEN OUT LEAVE A STORE'S FILES (`sync-copy.ts#reclaim`), not
 * only its rows: a page an UPDATE freed still holds them, and so does the
 * write-ahead file (`-wal`) beside it. Two steps:
 *
 *   rebuild     VACUUM, and the `-wal` emptied. With backups running it can't be
 *               emptied: Litestream keeps a read open on every store.
 *   overwrite   later, once SQLite has begun the `-wal` again at its start (a new
 *               ROUND): what lies after the round's last frame is read by nobody,
 *               and has the old words in it. SQLite itself writes over it, with a
 *               large write that is taken back.
 *
 * ALL WRITING IS SQLITE'S. This file only reads the `-wal`, so a mistake in its
 * arithmetic can leave words behind and can't cost anybody a write. It NEVER
 * opens the database file or the `-shm` itself: closing either drops SQLite's
 * locks on it in the whole process. Why it is done this way, what was tried, and
 * how long a save can be held up: `hosted/NOTES.md`, "Clearing the write-ahead file".
 *
 * Everybody's calls share the server's one thread, so what is large and every
 * overwrite run in a process of their own, this file being its script too: a
 * path, what to do, one JSON line out.
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, fstatSync, openSync, readSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

import { scriptArgs } from "../../src/adapters/runtime.js";
import { foldWal, isLocked, openDb } from "../../src/core/store/db.js";

/**
 * `clear`: the words are in neither file. `beside`: still in the `-wal`, whose round is this one, and until that
 * round is over perhaps in the database file too. `busy`: somebody was writing, and nothing was done.
 */
export type Rebuilt = { readonly is: "clear" } | { readonly is: "beside"; readonly round: string } | { readonly is: "busy" };
/** `limit`: there was more than is done at once. `failed`: SQLite's code, such as a full disk. Both leave the store as it was. */
export type Overwritten = { readonly is: "clear" | "busy" | "limit" } | { readonly is: "failed"; readonly code: string };
/** What bounds an overwrite, which holds the store's write lock: a save from another process waits 5 s for it, then fails. */
export interface Bounds {
  readonly ms: number;
  readonly bytes: number;
}
export const BOUNDS: Bounds = { ms: 2_000, bytes: 256 * 1024 * 1024 };

/** Up to this size it is done here: about a tenth of a second. */
const HERE_BYTES = 8 * 1024 * 1024;
const REBUILD_TIMEOUT_MS = 5 * 60_000;
/** Killed then, from its start, which frees the lock inside those 5 s: a disk that stands still doesn't look at a clock. */
const OVERWRITE_TIMEOUT_MS = 4_000;

type Ask = { readonly do: "rebuild" | "empty" } | { readonly do: "overwrite"; readonly round: string; readonly bounds: Bounds };

const size = (file: string): number => statSync(file, { throwIfNoEntry: false })?.size ?? 0;

export async function rebuild(database: string): Promise<Rebuilt> {
  return size(database) + size(`${database}-wal`) <= HERE_BYTES ? rebuildHere(database) : ((await inChild(database, { do: "rebuild" }, REBUILD_TIMEOUT_MS)) as Rebuilt);
}

/** On a connection of its own, that hardly waits. */
function rebuildHere(database: string): Rebuilt {
  let db: ReturnType<typeof openDb> | null = null;
  try {
    db = openDb(database, { busyTimeoutMs: 100 });
    db.exec("VACUUM");
    return emptied(db) ? { is: "clear" } : { is: "beside", round: roundOf(database) ?? "" };
  } catch (err) {
    if (isLocked(err)) return { is: "busy" };
    throw err;
  } finally {
    db?.close();
  }
}

const emptied = (db: ReturnType<typeof openDb>): boolean => {
  const fold = foldWal(db);
  return !fold.busy && fold.error === undefined;
};

/** Empty the `-wal`, if nobody reads it now: then nothing has to be written over. */
export async function emptyBeside(database: string): Promise<boolean> {
  return size(`${database}-wal`) <= HERE_BYTES ? emptyHere(database) : ((await inChild(database, { do: "empty" }, OVERWRITE_TIMEOUT_MS)) as boolean);
}

function emptyHere(database: string): boolean {
  const db = openDb(database, { busyTimeoutMs: 100 });
  try {
    return emptied(db);
  } finally {
    db.close();
  }
}

/** Write over what the `-wal` has after the last frame of this round, in a process of its own. `busy` too when the round is another by now. */
export async function overwrite(database: string, round: string, bounds: Bounds = BOUNDS): Promise<Overwritten> {
  return (await inChild(database, { do: "overwrite", round, bounds }, OVERWRITE_TIMEOUT_MS)) as Overwritten;
}

/**
 * The large write that is taken back. With hardly any cache SQLite puts each page
 * into the `-wal` as it goes, one slot after the other from the last frame in use.
 * Each row has a mark made for this run, so once the file's last slot has it, every
 * slot before that was written over too, whatever was in it. Then the salts are looked
 * at as well: none of an older round is left. Nothing is committed, so nobody
 * reads it, the backup sends nothing of it, and the database file doesn't grow.
 */
function overwriteHere(database: string, ask: { readonly round: string; readonly bounds: Bounds }): Overwritten {
  let db: ReturnType<typeof openDb> | null = null;
  let begun = false;
  try {
    // Before anybody is kept waiting: is there anything to do, and can it be done?
    const before = withWal(database, (wal) => (wal === null ? 0 : wal.older(true) * wal.page));
    if (before === 0) return { is: "clear" };
    if (before > ask.bounds.bytes) return { is: "limit" };
    db = openDb(database, { busyTimeoutMs: 100 });
    db.exec("PRAGMA cache_size = 1");
    db.exec("PRAGMA cache_spill = ON");
    db.exec("BEGIN IMMEDIATE");
    begun = true;
    const until = performance.now() + ask.bounds.ms;
    return withWal(database, (wal): Overwritten => {
      if (wal === null) return { is: "clear" };
      if (wal.round() !== ask.round) return { is: "busy" };
      const mark = randomBytes(24);
      const row = Buffer.alloc(Math.floor(wal.page * 0.9));
      mark.copy(row);
      db!.exec("CREATE TABLE clearing_wal (x BLOB)");
      const last = wal.slots() - 1;
      for (let rows = 1; ; rows += 1) {
        db!.run("INSERT INTO clearing_wal VALUES (?)", row);
        if (rows % 16 !== 0) continue;
        if (wal.marked(last, mark)) return wal.older(false) === 0 ? { is: "clear" } : { is: "limit" };
        if (performance.now() > until || rows * wal.page > 2 * ask.bounds.bytes) return { is: "limit" };
      }
    });
  } catch (err) {
    if (isLocked(err)) return { is: "busy" };
    // Node says which in a number (13 is a full disk), Bun in a word.
    const { code, errcode } = (err ?? {}) as { code?: unknown; errcode?: unknown };
    return { is: "failed", code: typeof errcode === "number" ? `SQLite ${String(errcode)}` : typeof code === "string" ? code : "error" };
  } finally {
    try {
      if (begun) db!.exec("ROLLBACK");
    } catch {
      // A full disk has taken it back already.
    }
    db?.close();
  }
}

// ── reading the `-wal` ──────────────────────────────────────────────────────

/** SQLite's file format, 4.1 and 4.2: a 32-byte header with the page size at 8 and the salts at 16, then slots of 24 bytes and a page, with the same salts at 8. */
const WAL_HEADER = 32;
const FRAME_HEADER = 24;

interface Wal {
  /** The header's two salts, which change with each round; read again each time, since a large write can begin one. */
  round(): string;
  readonly page: number;
  slots(): number;
  /** Has this slot, or one after it, the mark? */
  marked(slot: number, mark: Buffer): boolean;
  /** How many slots carry another round's salts. Zeros are what SQLite writes in a large write that isn't done: whose, they don't say. */
  older(zerosToo: boolean): number;
}

/** `null`: there is none, or nothing in it. */
function withWal<T>(database: string, fn: (wal: Wal | null) => T): T {
  if (size(`${database}-wal`) < WAL_HEADER) return fn(null);
  const fd = openSync(`${database}-wal`, "r");
  try {
    const head = Buffer.alloc(WAL_HEADER);
    readSync(fd, head, 0, WAL_HEADER, 0);
    const page = head.readUInt32BE(8);
    const salts = (): Buffer => {
      const now = Buffer.alloc(8);
      readSync(fd, now, 0, 8, 16);
      return now;
    };
    const slot = FRAME_HEADER + page;
    const slots = (): number => Math.ceil((fstatSync(fd).size - WAL_HEADER) / slot);
    return fn({
      round: () => salts().toString("hex"),
      page,
      slots,
      marked: (from, mark) => {
        const whole = Buffer.alloc(slot);
        for (let i = slots() - 1; i >= Math.max(from, 0); i -= 1) {
          const n = readSync(fd, whole, 0, slot, WAL_HEADER + i * slot);
          if (whole.subarray(0, n).includes(mark)) return true;
        }
        return slots() === 0;
      },
      older: (zerosToo) => {
        const its = Buffer.alloc(8);
        const current = salts();
        let n = 0;
        for (let i = slots() - 1; i >= 0; i -= 1) {
          if (readSync(fd, its, 0, 8, WAL_HEADER + i * slot + 8) < 8 || its.equals(current)) continue;
          if (zerosToo || its.some((b) => b !== 0)) n += 1;
        }
        return n;
      },
    });
  } finally {
    closeSync(fd);
  }
}

/** Which round the `-wal` is in. Null: there is nothing in it. */
export const roundOf = (database: string): string | null => withWal(database, (wal) => wal?.round() ?? null);

// ── a process of its own ────────────────────────────────────────────────────

/** Throws when it fails, without what it said: a path is in it. */
async function inChild(database: string, ask: Ask, timeout: number): Promise<unknown> {
  const out = await new Promise<string>((done, failed) => {
    const env: Record<string, string> = { HOME: tmpdir(), COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1" };
    for (const key of ["PATH", "LANG", "LC_ALL", "TZ", "TMPDIR"]) if (process.env[key] !== undefined) env[key] = process.env[key];
    const child = spawn(process.execPath, [...scriptArgs(fileURLToPath(import.meta.url)), database, JSON.stringify(ask)], { env, stdio: ["ignore", "pipe", "ignore"], timeout, killSignal: "SIGKILL" });
    let said = "";
    child.stdout.on("data", (d: Buffer) => (said += d.toString("utf8")));
    child.on("error", () => failed(new Error("clearing a store's file: its process didn't start")));
    child.on("close", (code) => (code === 0 ? done(said) : failed(new Error(`clearing a store's file: its process ended with ${String(code)}`))));
  });
  return JSON.parse(out);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const database = process.argv[2]!;
  const ask = JSON.parse(process.argv[3]!) as Ask;
  process.stdout.write(JSON.stringify(ask.do === "overwrite" ? overwriteHere(database, ask) : ask.do === "rebuild" ? rebuildHere(database) : emptyHere(database)));
}
