/**
 * ERASED WORDS LEAVE THE FILE BESIDE A STORE TOO (`side-file.ts` says when): its
 * write-ahead file, the `-wal`. Without backups an erase empties it at once. With
 * them it can't be emptied: Litestream keeps a read open on every store. But
 * SQLite begins the file again at its start now and then (a new ROUND), and what
 * lies after the round's last frame is read by nobody then, and has the old words
 * in it. SQLite itself writes over it, with a large write that is taken back.
 *
 * ALL WRITING IS SQLITE'S. This file only reads the `-wal`, so a mistake in its
 * arithmetic can leave words behind and can't cost anybody a write. It NEVER
 * opens the database file or the `-shm` itself: closing either drops SQLite's
 * locks on it in the whole process. Why it is done this way, what was tried, and
 * how long a save can be held up: `hosted/NOTES.md`, "Clearing the write-ahead file".
 *
 * Everybody's calls share the server's one thread, so what is large and every
 * overwrite run in a process of their own (`startHelper`), this file being its
 * script too: what to do comes in as a line of JSON, and so goes out what came of it.
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, fstatSync, openSync, readSync, statSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

import { scriptArgs } from "../../src/adapters/runtime.js";
import { foldWal, isLocked, openDb } from "../../src/core/store/db.js";

/** `limit`: there was more than is done at once. `failed`: SQLite's code, such as a full disk. Both leave the store as it was. */
export type Overwritten = { readonly is: "clear" | "busy" | "limit" } | { readonly is: "failed"; readonly code: string };
/** What bounds an overwrite, which holds the store's write lock: a save from another process waits 5 s for it, then fails. */
export interface Bounds {
  readonly ms: number;
  readonly bytes: number;
}
export const BOUNDS: Bounds = { ms: 2_000, bytes: 1024 * 1024 * 1024 };

/** Up to this size it is done here: about a tenth of a second. */
const HERE_BYTES = 8 * 1024 * 1024;
/** Killed then, which frees the lock inside those 5 s: a disk that stands still doesn't look at a clock. Counted from
 *  the first thing it is told to do: its start keeps nobody waiting. */
const WORK_TIMEOUT_MS = 4_000;
/** A rebuild takes what the store's size takes. */
const REBUILD_TIMEOUT_MS = 5 * 60_000;
const START_TIMEOUT_MS = 30_000;

/** `round`: the one the `-wal` is in, when somebody reads it and it could not be emptied. */
export type Rewritten = { readonly is: "done"; readonly round: string | null } | { readonly is: "busy" } | { readonly is: "failed"; readonly code: string };

type Ask = { readonly do: "empty"; readonly database: string } | { readonly do: "rewrite"; readonly database: string } | { readonly do: "overwrite"; readonly database: string; readonly round: string; readonly bounds: Bounds };

const size = (file: string): number => statSync(file, { throwIfNoEntry: false })?.size ?? 0;

const emptied = (db: ReturnType<typeof openDb>): boolean => {
  const fold = foldWal(db);
  return !fold.busy && fold.error === undefined;
};

/**
 * For sync's own emptying (`sync-copy.ts#reclaim`): a page an UPDATE freed still holds what was in it, so the store's file is
 * written anew, and the `-wal` emptied if nobody reads it. A large one in a process of its own, whose start the store's turn
 * does wait for: it takes longer than that in any case. Throws when it failed: the words are in the file still then, and the
 * caller owes it.
 */
export async function rebuild(database: string): Promise<Exclude<Rewritten, { is: "failed" }>> {
  let got: Rewritten;
  if (size(database) + size(`${database}-wal`) <= HERE_BYTES) got = rewriteHere(database);
  else {
    const helper = await startHelper();
    try {
      got = await helper.rewrite(database, REBUILD_TIMEOUT_MS);
    } finally {
      helper.end();
    }
  }
  if (got.is === "failed") throw new Error(`writing a store's file anew: ${got.code}`);
  return got;
}

/** Too much to be emptied on the server's own thread? */
export const isLarge = (database: string): boolean => size(`${database}-wal`) > HERE_BYTES;

/** Empty the `-wal`, if nobody reads it now: then nothing has to be written over. */
export async function emptyBeside(database: string, helper: Helper | null): Promise<boolean> {
  return helper !== null && isLarge(database) ? helper.empty(database) : emptyHere(database);
}

function emptyHere(database: string): boolean {
  const db = openDb(database, { busyTimeoutMs: 100 });
  try {
    return emptied(db);
  } finally {
    db.close();
  }
}

/**
 * The large write that is taken back. With hardly any cache SQLite puts each page
 * into the `-wal` as it goes, one slot after the other from the last frame in use.
 * Each row has a mark made for this run, so once the file's last slot has it, every
 * slot before that was written over too, whatever was in it. Then the salts are looked
 * at as well: none of an older round is left. Nothing is committed, so nobody
 * reads it, the backup sends nothing of it, and the database file doesn't grow.
 */
function overwriteHere(ask: Extract<Ask, { do: "overwrite" }>): Overwritten {
  const { database } = ask;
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
    return faultOf(err);
  } finally {
    try {
      if (begun) db!.exec("ROLLBACK");
    } catch {
      // A full disk has taken it back already.
    }
    db?.close();
  }
}

/**
 * Write the database file anew, from what its rows say: the one thing that clears old words wherever they lie in it
 * (`core/store/NOTES.md`). SQLite puts it into the `-wal` first.
 */
function rewriteHere(database: string): Rewritten {
  let db: ReturnType<typeof openDb> | null = null;
  try {
    db = openDb(database, { busyTimeoutMs: 100 });
    db.exec("VACUUM");
    return { is: "done", round: emptied(db) ? null : roundOf(database) };
  } catch (err) {
    return faultOf(err);
  } finally {
    db?.close();
  }
}

function faultOf(err: unknown): { readonly is: "busy" } | { readonly is: "failed"; readonly code: string } {
  if (isLocked(err)) return { is: "busy" };
  // Node says which in a number (13 is a full disk), Bun in a word.
  const { code, errcode } = (err ?? {}) as { code?: unknown; errcode?: unknown };
  return { is: "failed", code: typeof errcode === "number" ? `SQLite ${String(errcode)}` : typeof code === "string" ? code : "error" };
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

/** Up to this size its slots are read here: 15 ms measured for 60 MB, and as a rule it is a quarter of that at most (`wal.ts`). */
const READ_HERE_BYTES = 64 * 1024 * 1024;

/** Is nothing in it but the round in use? False for one too large to ask that here. */
export const nothingOlder = (database: string): boolean => size(`${database}-wal`) <= READ_HERE_BYTES && withWal(database, (wal) => wal === null || wal.older(true) === 0);

/** Which round the `-wal` is in. Null: there is nothing in it. */
export const roundOf = (database: string): string | null => withWal(database, (wal) => wal?.round() ?? null);

// ── a process of its own ────────────────────────────────────────────────────

/**
 * A process that has started and waits to be told what to do. STARTED WITH NOBODY WAITING: that alone can take seconds on a
 * busy machine, and the store's queue is only entered once there is one.
 */
export interface Helper {
  empty(database: string): Promise<boolean>;
  /** Write over what the `-wal` has after the last frame of this round. `busy` too when the round is another by now. */
  overwrite(database: string, round: string, bounds?: Bounds): Promise<Overwritten>;
  /** Killed after `ms`, which leaves the store as it was. */
  rewrite(database: string, ms: number): Promise<Rewritten>;
  /** It is done with, whatever it does. */
  end(): void;
}

/** Throws when none begins in time. No fault of one says what it said: a path is in it. */
export async function startHelper(): Promise<Helper> {
  const env: Record<string, string> = { HOME: tmpdir(), COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1" };
  for (const key of ["PATH", "LANG", "LC_ALL", "TZ", "TMPDIR"]) if (process.env[key] !== undefined) env[key] = process.env[key];
  const child = spawn(process.execPath, scriptArgs(fileURLToPath(import.meta.url)), { env, stdio: ["pipe", "pipe", "ignore"] });
  const kill = (): void => void child.kill("SIGKILL");
  let ended: Error | null = null;
  let waiting: { done(line: string): void; failed(err: Error): void } | null = null;
  let said = "";
  let clock: ReturnType<typeof setTimeout> | null = setTimeout(kill, START_TIMEOUT_MS);
  const over = (why: string): void => {
    ended ??= new Error(`clearing a store's file: its process ${why}`);
    if (clock !== null) clearTimeout(clock);
    waiting?.failed(ended);
  };
  child.on("error", () => over("didn't start"));
  child.on("close", (code) => over(`ended with ${String(code)}`));
  // Told something after its end: `close` says so.
  child.stdin.on("error", () => undefined);
  child.stdout.on("data", (d: Buffer) => {
    said += d.toString("utf8");
    if (!said.endsWith("\n")) return;
    waiting?.done(said);
    said = "";
  });
  const line = (): Promise<string> => new Promise((done, failed) => (ended === null ? (waiting = { done, failed }) : failed(ended)));
  await line();
  clearTimeout(clock);
  clock = null;
  const ask = async (what: Ask, ms = WORK_TIMEOUT_MS): Promise<unknown> => {
    // One clock for all it is asked: so long a call can wait at most.
    clock ??= setTimeout(kill, ms);
    const answer = line();
    child.stdin.write(`${JSON.stringify(what)}\n`);
    return JSON.parse(await answer);
  };
  return {
    empty: async (database) => (await ask({ do: "empty", database })) as boolean,
    overwrite: async (database, round, bounds = BOUNDS) => (await ask({ do: "overwrite", database, round, bounds })) as Overwritten,
    rewrite: async (database, ms) => (await ask({ do: "rewrite", database }, ms)) as Rewritten,
    end: () => {
      if (clock !== null) clearTimeout(clock);
      // It waits for the next word and holds nothing.
      kill();
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeSync(1, "begun\n");
  // Ends with its input, so it never outlives the server.
  createInterface({ input: process.stdin }).on("line", (line) => {
    const ask = JSON.parse(line) as Ask;
    writeSync(1, `${JSON.stringify(ask.do === "overwrite" ? overwriteHere(ask) : ask.do === "rewrite" ? rewriteHere(ask.database) : emptyHere(ask.database))}\n`);
  });
}
