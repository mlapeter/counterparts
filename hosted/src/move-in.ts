/**
 * A LOCAL MEMORY MOVED IN (UP1, phase 1, 2026-12-03): "Bring your local memory"
 * on the account page, and the operator's `main.ts import` for a big one.
 *
 * PHASE 1 REPLACES, IT NEVER MERGES. A memory goes only into an online store
 * that is still empty: never opened, or holding nothing but the starter
 * memories (`source = 'told'`). Anything else is refused with one sentence;
 * merging two memories is a later design.
 *
 * WHO AND WHICH STORE. The store is the signed-in person's own, read from the
 * session, never from the request, the file or anything in it. An account that
 * isn't active (a delete pending, suspended) is refused, and so is a reviewer's
 * store whose sample hasn't been planted yet.
 *
 * THE FILE IS HOSTILE until proven otherwise (R1 §2, R10's "decompression
 * bomb"). Three caps, each the store's quota (`stores.quota_bytes`, else the
 * server's): the declared length, the bytes actually received, and the bytes a
 * gzip inflates to. Then the checks `counterparts import` makes on a local file
 * (`checkDatabase`: `quick_check`, a Counterparts stamp, a schema no newer than
 * ours, no trigger or view the schema doesn't make), the writer's version no
 * newer than this server's, and only then the open, in scratch: every trigger
 * and view dropped first (the open makes the schema's own), per-session recall
 * state emptied, migrated by this server's own core with its pre-migration copy
 * in scratch. Nothing the file says about itself is trusted: sizes and counts
 * are measured here.
 *
 * NEVER HALF-IMPORTED. Everything above happens in `<dataRoot>/scratch/import-*`
 * (the data volume, so the final rename is atomic; swept at start-up; outside
 * every tenant, so off every quota). Only then the swap, with the store HELD
 * SHUT (`Tenants.hold`: a chat calling meanwhile waits, it isn't refused):
 *   1. its handle closed and its worker dropped; emptiness checked again on the
 *      closed file (a chat may have written since the upload began);
 *   2. the store out of the sidecar, its database's old replica dropped (DESIGN
 *      §5.4's order; Litestream on a replaced file at a used prefix is
 *      unverified, R1 §2, so it starts a new replica);
 *   3. `restore`'s order: the cache dropped and the restored marker written
 *      first, Litestream's position cleared, then ONE rename puts the staged
 *      database in place over the old (same volume: atomic);
 *   4. marked opened (a never-opened store's file now exists, so its first
 *      open won't mark it), back in the sidecar, released, and opened once so
 *      the word index is rebuilt before the first wake.
 * A failure before 3's rename leaves the old store as it was; after it, the new
 * one is in place with the marker.
 *
 * ONE AT A TIME, because the checks, the migration and the index rebuild are
 * synchronous, on the event loop every tenant shares.
 */
import { createReadStream, createWriteStream, chmodSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, renameSync, rmSync, statSync, statfsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { createGunzip } from "node:zlib";

import { checkDatabase } from "../../src/adapters/cli/commands-import.js";
import { ENCRYPTED_EXPORT_HEAD } from "../../src/adapters/cli/export.js";
import { MOVE_UP_VERSION_KEY } from "../../src/adapters/cli/move-up.js";
import { DATABASE_FILE, SCHEMA_VERSION, Store, dropTriggersAndViews, readImmutable } from "../../src/core/store/index.js";
import { openDb } from "../../src/core/store/db.js";
import type { Accounts } from "./accounts.js";
import type { Backups } from "./backup.js";
import { QUOTA_CONTACT } from "./limits.js";
import { LITESTREAM_META, RESTORED_MARKER, oldLitestreamMeta, storeTag, tenantDir } from "./tenants.js";
import type { Tenants } from "./tenants.js";

const SQLITE_MAGIC = "SQLite format 3\u0000";
const GZIP_MAGIC = Buffer.from([0x1f, 0x8b]);

/** Megabytes, one decimal, as `move-up.ts` says them. */
function mb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Every sentence the person can read from this module. Each ends saying whether anything changed. */
export const MOVE_IN_WORDS = {
  heading: "Bring your local memory",
  lead: "Move the memory Counterparts keeps on your computer into this online one. It goes only into an online memory that is still empty, and the one on your computer stays as it is.",
  steps: "On your computer, run the command below. It writes one file and says what is in it. Then choose that file here.",
  noScript: "This needs JavaScript in this page, to send the file.",
  done: (memories: number) => `Your memory is online: ${String(memories)} memor${memories === 1 ? "y" : "ies"} moved in. The copy on your computer stays as it was, as a backup. To stop Claude Code on that computer writing to it, run counterparts disconnect there; or keep both, as two separate memories.`,
  busy: "Another memory is being moved in right now. Try again in a minute. Nothing was changed.",
  notEmpty:
    "Your online memory already holds memories, and this would replace them, so it wasn't done. Download it first if you want to keep it, then write to us to start fresh; putting two memories together isn't possible yet. Nothing was changed.",
  waiting: "Your online memory is waiting to be brought back from its backup, so nothing can move in yet. Try again later, or write to us. Nothing was changed.",
  notLive: "This account can't take a memory in now. Nothing was changed.",
  sample: "This is a sample account; a memory can't move into it. Nothing was changed.",
  tooBig: (limit: number) =>
    `This file is bigger than your online memory's limit of ${mb(limit)}, so it wasn't taken. Email ${QUOTA_CONTACT} from the address you signed up with to ask for a bigger limit, then try again. Nothing was changed.`,
  noLength: "The upload didn't say how big it is, so it wasn't taken. Try again from this page. Nothing was changed.",
  cutShort: "The upload stopped part way, so nothing was taken. Try again. Nothing was changed.",
  noRoom: "The service is short of space right now, so this wasn't taken. Try again later, or write to us. Nothing was changed.",
  encrypted: "This is an encrypted export. The online service has to read the memory to take it in: on your computer, run counterparts export --move-up and choose the file it writes. Nothing was changed.",
  notMemory: "This isn't a Counterparts memory file. On your computer, run counterparts export --move-up and choose the file it writes. Nothing was changed.",
  damaged: "This file is damaged, or wasn't made by Counterparts as it stands, so it wasn't taken. Make it again with counterparts export --move-up and try again. Nothing was changed.",
  newer: "This memory was made by a newer Counterparts than the online service runs. Try again after the service updates, usually within a few days. Nothing was changed.",
  failed: "Something went wrong taking this in, so it wasn't. Your online memory is as it was. Try again, or write to us. Nothing was changed.",
} as const;

/** What moving in did, or why not: `status` is the HTTP answer for the page's request. */
export type MoveInResult =
  | { readonly ok: true; readonly memories: number }
  | { readonly ok: false; readonly status: number; readonly words: string };

const refuse = (status: number, words: string): MoveInResult => ({ ok: false, status, words });

/** This server's own Counterparts version (the repo's package.json), or null. */
export function serverPackageVersion(): string | null {
  try {
    const v = (JSON.parse(readFileSync(fileURLToPath(new URL("../../package.json", import.meta.url)), "utf8")) as { version?: unknown }).version;
    return typeof v === "string" ? v : null;
  } catch {
    return null;
  }
}

/** Is `a` a newer version than `b`? Only plain `x.y.z` heads compare; anything else is "can't tell" (false). */
export function newerVersion(a: string, b: string): boolean {
  const parse = (v: string): number[] | null => {
    const m = /^(\d+)\.(\d+)\.(\d+)/.exec(v);
    return m === null ? null : [Number(m[1]), Number(m[2]), Number(m[3])];
  };
  const x = parse(a);
  const y = parse(b);
  if (x === null || y === null) return false;
  for (let i = 0; i < 3; i++) if (x[i]! !== y[i]!) return x[i]! > y[i]!;
  return false;
}

/** Memories in a closed database that aren't starters. Opened normally (not `immutable`): a WAL it has is read too. */
export function livedMemories(dbPath: string): number {
  const db = openDb(dbPath);
  try {
    return db.get<{ n: number }>("SELECT COUNT(*) AS n FROM memories WHERE source IS NOT 'told'")?.n ?? 0;
  } finally {
    db.close();
  }
}

function firstBytes(path: string, n: number): Buffer {
  const fd = openSync(path, "r");
  try {
    const buf = Buffer.alloc(n);
    return buf.subarray(0, readSync(fd, buf, 0, n, 0));
  } finally {
    closeSync(fd);
  }
}

/** A pass-through that fails once more than `cap` bytes have gone through it. */
function capped(cap: number): Transform {
  let n = 0;
  return new Transform({
    transform(chunk: Buffer, _enc, done) {
      n += chunk.length;
      if (n > cap) done(new Error("over the cap"));
      else done(null, chunk);
    },
  });
}

/**
 * RECEIVE the body into `file` (600), counting as it comes: more than `cap`, or
 * more than it declared, stops at once; fewer than it declared is a cut-short
 * upload. Never more than `cap` bytes reach the disk.
 */
export async function receive(body: AsyncIterable<Buffer>, file: string, cap: number, declared: number): Promise<"ok" | "too-big" | "cut-short"> {
  const out = createWriteStream(file, { mode: 0o600 });
  let n = 0;
  let verdict: "ok" | "too-big" | "cut-short" = "ok";
  try {
    for await (const chunk of body) {
      n += chunk.length;
      if (n > cap || n > declared) {
        verdict = "too-big";
        break;
      }
      if (!out.write(chunk)) await new Promise<void>((r) => out.once("drain", r));
    }
  } catch {
    verdict = "cut-short";
  }
  await new Promise<void>((r, j) => out.end((err?: Error | null) => (err ? j(err) : r())));
  if (verdict === "ok" && n !== declared) verdict = "cut-short";
  return verdict;
}

/** A staged database, checked, migrated, its counts measured here. */
export interface Staged {
  readonly db: string;
  readonly memories: number;
  readonly lived: number;
  readonly bytes: number;
}

/**
 * FROM AN UPLOADED FILE TO A STAGED DATABASE, all in `scratch` (a private
 * folder on the data volume): unpacked if gzipped (the inflated bytes capped),
 * checked, opened once by this server's core (migrated), measured. Refusals are
 * the person's sentences; nothing outside `scratch` is touched.
 */
export async function stageUpload(scratch: string, upload: string, cap: number): Promise<Staged | MoveInResult> {
  const head = firstBytes(upload, Math.max(SQLITE_MAGIC.length, ENCRYPTED_EXPORT_HEAD.length));
  const stageDir = join(scratch, "stage");
  mkdirSync(stageDir, { mode: 0o700 });
  const db = join(stageDir, DATABASE_FILE);
  if (head.subarray(0, 2).equals(GZIP_MAGIC)) {
    try {
      await pipeline(createReadStream(upload), createGunzip(), capped(cap), createWriteStream(db, { mode: 0o600 }));
    } catch (err) {
      return (err as Error).message === "over the cap" ? refuse(413, MOVE_IN_WORDS.tooBig(cap)) : refuse(422, MOVE_IN_WORDS.damaged);
    }
    rmSync(upload, { force: true });
  } else if (head.toString("latin1").startsWith(ENCRYPTED_EXPORT_HEAD)) {
    return refuse(422, MOVE_IN_WORDS.encrypted);
  } else {
    renameSync(upload, db);
  }
  if (!firstBytes(db, SQLITE_MAGIC.length).toString("latin1").startsWith(SQLITE_MAGIC)) return refuse(422, MOVE_IN_WORDS.notMemory);

  // The schema stamp and the writer's version, read without changing a byte.
  let stamp: number;
  let writer: string | null;
  try {
    ({ stamp, writer } = readImmutable(db, (ask) => {
      const tables = new Set(ask("SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => String(r["name"])));
      if (!tables.has("meta")) return { stamp: Number.NaN, writer: null };
      const value = (key: string): string | null => {
        const row = ask(`SELECT value FROM meta WHERE key = '${key.replace(/'/g, "''")}'`)[0];
        return row === undefined ? null : String(row["value"]);
      };
      return { stamp: Number.parseInt(value("schemaVersion") ?? "", 10), writer: value(MOVE_UP_VERSION_KEY) };
    }));
  } catch {
    return refuse(422, MOVE_IN_WORDS.damaged);
  }
  if (!Number.isFinite(stamp)) return refuse(422, MOVE_IN_WORDS.notMemory);
  if (stamp > SCHEMA_VERSION) return refuse(422, MOVE_IN_WORDS.newer);
  const ours = serverPackageVersion();
  if (writer !== null && ours !== null && newerVersion(writer, ours)) return refuse(422, MOVE_IN_WORDS.newer);
  // `counterparts import`'s own checks on a local file: integrity, a memory, old enough to upgrade, no foreign code.
  const checked = checkDatabase(db, "this file", {});
  if (!checked.ok) return refuse(422, MOVE_IN_WORDS.damaged);

  try {
    // A same-named trigger would survive CREATE TRIGGER IF NOT EXISTS: every one goes, the open makes the schema's.
    dropTriggersAndViews(db);
    const raw = openDb(db);
    try {
      const tables = new Set(raw.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => r.name));
      // Per-session recall state: each turn's cue words, a running embedding of the prompts. Never kept here (R1 §3).
      if (tables.has("gate_session")) raw.run("DELETE FROM gate_session");
    } finally {
      raw.close();
    }
    // Opened once by this server's core: an older memory is migrated here, its pre-migration copy kept in scratch.
    const store = Store.open({ dir: stageDir, snapshotsDir: join(scratch, "snapshots") });
    let memories: number;
    let lived: number;
    try {
      memories = store.countMemories({ type: "memory", archived: false });
      lived = store.countMemories({ notSource: "told" });
    } finally {
      store.close();
    }
    for (const side of [`${db}-wal`, `${db}-shm`]) {
      if (existsSync(side) && statSync(side).size > 0 && side.endsWith("-wal")) return refuse(500, MOVE_IN_WORDS.failed);
      rmSync(side, { force: true });
    }
    const bytes = statSync(db).size;
    if (bytes > cap) return refuse(413, MOVE_IN_WORDS.tooBig(cap));
    return { db, memories, lived, bytes };
  } catch {
    // Never the error's text: it can carry a path on this volume.
    return refuse(422, MOVE_IN_WORDS.damaged);
  }
}

/**
 * THE FILE MOVES, in `restore`'s order, with nothing holding the store (its
 * handle closed, its worker dropped, out of the sidecar): the cache and
 * Litestream's position go and the marker is written FIRST, then one rename
 * puts the staged database over the old. A crash between leaves the old
 * database with a marker (one needless rebuild); after, the new one with it.
 */
/** Litestream's position for a store's database, both places it has lived (`tenants.ts#LITESTREAM_META`). */
export function clearLitestreamPosition(dir: string): void {
  rmSync(join(dir, LITESTREAM_META), { recursive: true, force: true });
  rmSync(oldLitestreamMeta(dir), { recursive: true, force: true });
}

export function swapIn(tenantsRoot: string, storeId: string, staged: string): void {
  const dir = tenantDir(tenantsRoot, storeId);
  const storeDir = join(dir, "store");
  mkdirSync(storeDir, { recursive: true, mode: 0o700 });
  const target = join(storeDir, DATABASE_FILE);
  // The old database's write-ahead file must hold nothing: it would be read into the new one.
  if (existsSync(`${target}-wal`) && statSync(`${target}-wal`).size > 0) throw new Error("the old database's write-ahead file isn't empty");
  rmSync(join(storeDir, "cache"), { recursive: true, force: true });
  writeFileSync(join(dir, RESTORED_MARKER), `${new Date().toISOString()}\n`, { mode: 0o600 });
  clearLitestreamPosition(dir);
  rmSync(`${target}-wal`, { force: true });
  rmSync(`${target}-shm`, { force: true });
  chmodSync(staged, 0o600);
  renameSync(staged, target);
}

export interface MoveInOptions {
  readonly dataRoot: string;
  readonly accounts: Accounts;
  readonly tenants: Tenants;
  readonly backups: Backups | null;
  /** The server's default quota (bytes), for a store with none of its own. */
  readonly defaultQuota: number;
  /** Tests: the free bytes the volume has (default: `statfs`). */
  readonly freeBytes?: () => number;
  readonly onEvent?: (name: "store.imported" | "store.import.refused" | "store.import.failed", store: string, detail?: string) => void;
}

/** The web door's half: one import at a time, the checks before a byte is read, the upload, the stage, the swap. */
export class MoveIn {
  private busy = false;
  private readonly opts: MoveInOptions;
  constructor(opts: MoveInOptions) {
    this.opts = opts;
  }

  private quotaOf(storeId: string): number {
    return this.opts.accounts.quotaOf(storeId) ?? this.opts.defaultQuota;
  }

  /** The person's time zone for an open, as the doors pass it: a handle opened without it would keep the server's. */
  private tenantOf(personId: string): { timeZone?: string } {
    const tz = this.opts.accounts.person(personId)?.timeZone;
    return tz === null || tz === undefined ? {} : { timeZone: tz };
  }

  private freeBytes(): number {
    if (this.opts.freeBytes !== undefined) return this.opts.freeBytes();
    try {
      const s = statfsSync(this.opts.dataRoot);
      return s.bavail * s.bsize;
    } catch {
      return Number.MAX_SAFE_INTEGER;
    }
  }

  /** The person's store, and whether it can take a memory now: by the control database and the files alone. */
  private ready(personId: string): { storeId: string } | MoveInResult {
    const person = this.opts.accounts.person(personId);
    if (person === null || !this.opts.accounts.isLive(personId) || person.storeId === null) return refuse(403, MOVE_IN_WORDS.notLive);
    const storeId = person.storeId;
    if (this.opts.accounts.storeLocked(storeId)) return refuse(403, MOVE_IN_WORDS.notLive);
    if (this.opts.accounts.seedOf(storeId) !== null) return refuse(409, MOVE_IN_WORDS.sample);
    const db = join(tenantDir(this.opts.tenants.root, storeId), "store", DATABASE_FILE);
    if (!existsSync(db) && this.opts.accounts.wasOpened(storeId)) return refuse(409, MOVE_IN_WORDS.waiting);
    return { storeId };
  }

  /** Does the store hold lived memories now? Through its own handle, in its queue, when it has a file; else no. */
  private async holdsMemories(personId: string, storeId: string): Promise<boolean> {
    const db = join(tenantDir(this.opts.tenants.root, storeId), "store", DATABASE_FILE);
    if (!existsSync(db)) return false;
    const n = await this.opts.tenants.withTenant(storeId, this.tenantOf(personId), (t, server) => t.serial(async () => server.counterpart.store.countMemories({ notSource: "told" })));
    return n > 0;
  }

  /**
   * EVERYTHING THAT CAN BE SAID BEFORE A BYTE OF THE BODY IS READ: the account,
   * the store's state, the declared length against the cap and the free space,
   * and whether another import runs. Null: go on to `take`.
   */
  async precheck(personId: string, declared: number | null): Promise<MoveInResult | null> {
    if (this.busy) return refuse(429, MOVE_IN_WORDS.busy);
    const ready = this.ready(personId);
    if ("ok" in ready) return ready;
    const cap = this.quotaOf(ready.storeId);
    if (declared === null) return refuse(411, MOVE_IN_WORDS.noLength);
    if (declared > cap) return this.refused(ready.storeId, refuse(413, MOVE_IN_WORDS.tooBig(cap)), "too-big");
    // The upload, its inflated copy and the migration's copy: room for three.
    if (this.freeBytes() < 3 * cap) return refuse(507, MOVE_IN_WORDS.noRoom);
    if (await this.holdsMemories(personId, ready.storeId)) return this.refused(ready.storeId, refuse(409, MOVE_IN_WORDS.notEmpty), "not-empty");
    return null;
  }

  private refused(storeId: string, r: MoveInResult, why: string): MoveInResult {
    try {
      this.opts.onEvent?.("store.import.refused", storeTag(storeId), why);
    } catch {
      /* a log, not a gate */
    }
    return r;
  }

  /** The whole move, after `precheck` said go: the body read here. Never throws. */
  async take(personId: string, body: AsyncIterable<Buffer>, declared: number): Promise<MoveInResult> {
    if (this.busy) return refuse(429, MOVE_IN_WORDS.busy);
    this.busy = true;
    const scratchRoot = join(this.opts.dataRoot, "scratch");
    let scratch: string | null = null;
    let storeId: string | null = null;
    try {
      const ready = this.ready(personId);
      if ("ok" in ready) return ready;
      storeId = ready.storeId;
      const cap = this.quotaOf(storeId);
      mkdirSync(scratchRoot, { recursive: true, mode: 0o700 });
      scratch = mkdtempSync(join(scratchRoot, "import-"));
      const upload = join(scratch, "upload");
      const got = await receive(body, upload, cap, declared);
      if (got === "too-big") return this.refused(storeId, refuse(413, MOVE_IN_WORDS.tooBig(cap)), "too-big");
      if (got === "cut-short") return refuse(400, MOVE_IN_WORDS.cutShort);
      const staged = await stageUpload(scratch, upload, cap);
      if ("ok" in staged) return this.refused(storeId, staged, `staged-${"status" in staged ? String(staged.status) : "?"}`);
      return await this.swap(personId, storeId, staged);
    } catch {
      if (storeId !== null) this.tell("store.import.failed", storeId);
      return refuse(500, MOVE_IN_WORDS.failed);
    } finally {
      if (scratch !== null) rmSync(scratch, { recursive: true, force: true });
      this.busy = false;
    }
  }

  /** The swap, with the store held shut (the module's steps 1-4). */
  private async swap(personId: string, storeId: string, staged: Staged): Promise<MoveInResult> {
    const { accounts, tenants, backups } = this.opts;
    const release = await tenants.hold(storeId);
    let paused = false;
    let swapped = false;
    try {
      await tenants.close(storeId);
      // Again, now nothing can write: the account, the store's state, and emptiness on the closed file.
      const ready = this.ready(personId);
      if ("ok" in ready) return ready;
      if (ready.storeId !== storeId) return refuse(409, MOVE_IN_WORDS.failed);
      const db = join(tenantDir(tenants.root, storeId), "store", DATABASE_FILE);
      if (existsSync(db) && livedMemories(db) > 0) return this.refused(storeId, refuse(409, MOVE_IN_WORDS.notEmpty), "not-empty");
      // Before the sidecar is touched: a write-ahead file left with something in it would be read into the new database.
      if (existsSync(`${db}-wal`) && statSync(`${db}-wal`).size > 0) return refuse(500, MOVE_IN_WORDS.failed);
      if (backups !== null) {
        // Set BEFORE the pause is awaited: a reload that fails after the store left the configuration must still
        // put it back (`resumeStore` on a store that never left is a no-op reload).
        paused = true;
        await backups.pauseStore(storeId);
        // Litestream's position goes with the replica it describes, at once: if anything after this fails, the
        // old file, back in the sidecar, starts a new replica rather than continuing one that is gone.
        clearLitestreamPosition(tenantDir(tenants.root, storeId));
        await backups.dropStoreReplica(storeId);
      }
      swapIn(tenants.root, storeId, staged.db);
      swapped = true;
      accounts.markOpened(storeId);
    } finally {
      if (paused && backups !== null) {
        // A failure after the pause may have dropped part of the old replica (its position is already cleared, so
        // the old file starts a new one): audited, so an operator can see which store's backup restarted.
        if (!swapped) accounts.audit(personId, storeId, "store.import.failed", "after the sidecar pause: the old database's replica starts again");
        try {
          await backups.resumeStore(storeId);
        } catch {
          accounts.audit(personId, storeId, "backup.ensure.failed", null);
          this.tell("store.import.failed", storeId);
        }
      }
      release();
    }
    if (!swapped) return refuse(500, MOVE_IN_WORDS.failed);
    accounts.audit(personId, storeId, "store.imported", `${String(staged.memories)} memories, ${String(staged.bytes)} bytes`);
    this.tell("store.imported", storeId);
    // Opened once now, so the word index is rebuilt (the marker) before the first wake rather than during it.
    let memories = staged.memories;
    try {
      memories = await tenants.withTenant(storeId, this.tenantOf(personId), (t, server) => t.serial(async () => server.counterpart.store.countMemories({ type: "memory", archived: false })));
    } catch {
      /* the next call opens it, and rebuilds then */
    }
    return { ok: true, memories };
  }

  private tell(name: "store.imported" | "store.import.failed", storeId: string): void {
    try {
      this.opts.onEvent?.(name, storeTag(storeId));
    } catch {
      /* a log, not a gate */
    }
  }
}
