/**
 * WORDS THAT WERE TAKEN OUT LEAVE A STORE'S FILE (`sync-copy.ts#reclaim`), not
 * only its rows: a page an UPDATE freed still holds them, and so does the
 * write-ahead file beside it.
 *
 * Rebuilding a large file takes seconds, and everybody's calls share the
 * server's one thread, so there it runs in a process of its own
 * (`clearFile`), this file being its script too: a path, what to do, one JSON
 * line out.
 */
import { spawn } from "node:child_process";
import { closeSync, fstatSync, openSync, readSync, statSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

import { scriptArgs } from "../../src/adapters/runtime.js";
import { foldWal, isLocked, openDb } from "../../src/core/store/db.js";

/** `rebuild`: the file's own pages too. `round`: the write-ahead file's when they last were (`Cleared.round`). */
export interface ToClear {
  readonly rebuild: boolean;
  readonly round: string | null;
}
/** `beside`: the file is clear, and the write-ahead file isn't yet. `busy`: somebody was writing, and nothing was done. */
export type Cleared = { readonly is: "clear" } | { readonly is: "beside"; readonly round: string } | { readonly is: "busy" };

/** Up to this size it is done here: about a tenth of a second. */
const HERE_BYTES = 8 * 1024 * 1024;
const CHILD_TIMEOUT_MS = 5 * 60_000;

const size = (file: string): number => statSync(file, { throwIfNoEntry: false })?.size ?? 0;

export async function clearFile(database: string, ask: ToClear): Promise<Cleared> {
  return size(database) + size(`${database}-wal`) <= HERE_BYTES ? clearHere(database, ask) : await inChild(database, ask);
}

/** On a connection of its own, that hardly waits. */
export function clearHere(database: string, ask: ToClear): Cleared {
  let db: ReturnType<typeof openDb> | null = null;
  try {
    db = openDb(database, { busyTimeoutMs: 100 });
    if (ask.rebuild) db.exec("VACUUM");
    const fold = foldWal(db);
    if (!fold.busy && fold.error === undefined) return { is: "clear" };
    const round = roundOf(`${database}-wal`);
    if (!ask.rebuild && ask.round !== null && round !== ask.round && zeroUnused(db, database)) return { is: "clear" };
    return { is: "beside", round: ask.rebuild ? round : (ask.round ?? round) };
  } catch (err) {
    if (isLocked(err)) return { is: "busy" };
    throw err;
  } finally {
    db?.close();
  }
}

/**
 * THE WRITE-AHEAD FILE WHILE LITESTREAM RUNS. It keeps a read open on every
 * store, so nobody else can empty the file (tried with the real one, 0.5.17:
 * not once in 150 s). But it lets SQLite start again at the file's beginning
 * every minute or so, and what lies after the new round's last frame is then
 * read by nobody: old frames, with the words in them. Those are zeroed here.
 * The write lock is held meanwhile, so that no frame can be added there.
 *
 * A round is known by the two salts in the file's header, which change with it.
 */
function zeroUnused(db: ReturnType<typeof openDb>, database: string): boolean {
  const writer = openDb(database, { busyTimeoutMs: 100 });
  try {
    writer.exec("BEGIN IMMEDIATE");
    const frames = Number(Object.values(db.get<Record<string, number>>("PRAGMA wal_checkpoint(PASSIVE)") ?? {})[1] ?? -1);
    const page = Number(db.get<{ page_size: number }>("PRAGMA page_size")?.page_size ?? 0);
    if (frames < 0 || page < 512) return false;
    const fd = openSync(`${database}-wal`, "r+");
    try {
      const end = fstatSync(fd).size;
      const from = WAL_HEADER + frames * (FRAME_HEADER + page);
      const [head, next] = [Buffer.alloc(WAL_HEADER), Buffer.alloc(FRAME_HEADER)];
      if (readSync(fd, head, 0, WAL_HEADER, 0) < WAL_HEADER) return false;
      // The next frame is from an earlier round, or SQLite's count isn't what it is taken for.
      if (readSync(fd, next, 0, FRAME_HEADER, from) === FRAME_HEADER && next.subarray(8, 16).equals(head.subarray(16, 24))) return false;
      const zero = Buffer.alloc(1024 * 1024);
      for (let at = from; at < end; at += zero.length) writeSync(fd, zero, 0, Math.min(zero.length, end - at), at);
      return true;
    } finally {
      closeSync(fd);
    }
  } finally {
    try {
      writer.exec("ROLLBACK");
    } catch {
      // It never began.
    }
    writer.close();
  }
}

/** SQLite's file format, 4.1 and 4.2: a 32-byte header with the salts at 16, then frames of 24 bytes and a page, with the same salts at 8. */
const WAL_HEADER = 32;
const FRAME_HEADER = 24;

function roundOf(wal: string): string {
  const fd = openSync(wal, "r");
  try {
    const head = Buffer.alloc(WAL_HEADER);
    readSync(fd, head, 0, WAL_HEADER, 0);
    return head.subarray(16, 24).toString("hex");
  } finally {
    closeSync(fd);
  }
}

/** The same in a process of its own. Throws when that fails, without what it said: a path is in it. */
async function inChild(database: string, ask: ToClear): Promise<Cleared> {
  const out = await new Promise<string>((done, failed) => {
    const env: Record<string, string> = { HOME: tmpdir(), COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1" };
    for (const key of ["PATH", "LANG", "LC_ALL", "TZ", "TMPDIR"]) if (process.env[key] !== undefined) env[key] = process.env[key];
    const child = spawn(process.execPath, [...scriptArgs(fileURLToPath(import.meta.url)), database, JSON.stringify(ask)], { env, stdio: ["ignore", "pipe", "ignore"], timeout: CHILD_TIMEOUT_MS, killSignal: "SIGKILL" });
    let said = "";
    child.stdout.on("data", (d: Buffer) => (said += d.toString("utf8")));
    child.on("error", () => failed(new Error("clearing a store's file: its process didn't start")));
    child.on("close", (code) => (code === 0 ? done(said) : failed(new Error(`clearing a store's file: its process ended with ${String(code)}`))));
  });
  return JSON.parse(out) as Cleared;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.stdout.write(JSON.stringify(clearHere(process.argv[2]!, JSON.parse(process.argv[3]!) as ToClear)));
