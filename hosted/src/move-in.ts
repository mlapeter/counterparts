/**
 * A LOCAL MEMORY MOVED IN (UP1, phase 1, 2026-12-03): "Bring your local memory"
 * on the account page, and the operator's `main.ts import` for a big one.
 *
 * PHASE 1 REPLACES, IT NEVER MERGES. A memory goes only into an online store
 * that is still empty: never opened, or holding nothing but the starter
 * memories as they were planted (`move-in-stage.ts#livedMemories`). Anything
 * else is refused with one sentence; merging two memories is a later design.
 *
 * WHO AND WHICH STORE. The store is the signed-in person's own, read from the
 * session, never from the request, the file or anything in it. An account that
 * isn't active (a delete pending, suspended) is refused, and so is a reviewer's
 * store whose sample hasn't been planted yet.
 *
 * THE FILE IS HOSTILE (R1 §2, and the #939 security review). Three caps, each
 * the store's quota (`stores.quota_bytes`, else the server's): the declared
 * length, the bytes actually received, and the bytes a gzip inflates to. Then
 * STAGING, IN A CHILD PROCESS (`move-in-stage.ts`): the file is never adopted.
 * A fresh store is built from this server's own DDL and only known columns of
 * known tables are copied out of the file, which is read-only and never opened
 * as a store; its schema (indexes, triggers, views, CHECKs) never reaches the
 * new one. The rebuilt rows' ids and vocabularies are checked, then integrity,
 * then the word index and vectors are built there, off this server's loop.
 * Nothing the file says about itself is trusted: sizes and counts are measured.
 *
 * NEVER HALF-IMPORTED. Staging happens in `<dataRoot>/scratch/import-*` (the
 * data volume, so the final renames are atomic; swept at start-up; outside
 * every tenant, so off every quota). Only then the swap, with the store HELD
 * SHUT (`Tenants.hold`: a chat calling meanwhile waits, it isn't refused; an
 * account delete takes the same hold):
 *   1. its handle closed and its worker dropped; emptiness checked again on the
 *      closed file (a chat may have written since the upload began);
 *   2. the store out of the sidecar, its database's old replica dropped (DESIGN
 *      §5.4's order; Litestream on a replaced file at a used prefix is
 *      unverified, R1 §2, so it starts a new replica); then, with nothing
 *      holding the file, its write-ahead file folded in and emptied
 *      (`settleWal`): Litestream keeps a read open on every database it
 *      replicates, so until it lets go the file can't be (the 12-04 drill);
 *   3. the account and the store asked once more, synchronously, right before
 *      the files move (a delete that began during step 2 is seen here);
 *   4. `restore`'s order: the cache dropped and the restored marker written
 *      first, Litestream's position cleared, then ONE rename puts the staged
 *      database in place over the old (same volume: atomic), then the staged
 *      `cache/`, and the marker goes;
 *   5. marked opened, back in the sidecar, released, and opened once.
 * A failure before 4's rename leaves the old store as it was; after it, the new
 * one is in place (with the marker, if the cache didn't follow: it is rebuilt
 * at the next open).
 *
 * ONE STAGING AT A TIME, taken once the body has arrived (a slow upload never
 * holds it), and at most `MAX_RECEIVING` bodies arriving at once.
 */
import { spawn } from "node:child_process";
import { chmodSync, createWriteStream, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, statSync, statfsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { scriptArgs } from "../../src/adapters/runtime.js";
import { STATIC_WEIGHTS_ENV } from "../../src/core/embed/static.js";
import { homeCount } from "../../src/adapters/dashboard/web/views/today.js";
import { openDb } from "../../src/core/store/db.js";
import { DATABASE_FILE } from "../../src/core/store/index.js";
import type { Accounts } from "./accounts.js";
import type { Backups } from "./backup.js";
import { QUOTA_CONTACT } from "./limits.js";
import { livedMemories } from "./move-in-stage.js";
import type { StageAnswer, StageRefusal } from "./move-in-stage.js";
import { LITESTREAM_META, RESTORED_MARKER, oldLitestreamMeta, storeTag, tenantDir } from "./tenants.js";
import type { Tenants } from "./tenants.js";

export { livedMemories, newerVersion, serverPackageVersion } from "./move-in-stage.js";

/** Megabytes, one decimal, as `move-up.ts` says them. */
function mb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Said after the count when the memory had person cards on the computer: they stay there, counted, and no memory was
 * lost with them. The computer's export counted each fact a night wrote on a card as a memory, so the number here is
 * lower than the one it gave by as many as were left behind (`facts`): said, so nobody takes it for a memory lost.
 */
export const MOVE_IN_CARDS_LEFT = (cards: number, facts = 0): string =>
  `Person cards aren't part of the online memory yet, so ${cards === 1 ? "the one on your computer wasn't" : `the ${String(cards)} on your computer weren't`} brought over${facts > 0 ? `, which is why the number here is ${String(facts)} lower than your computer gave (it counted the facts written on them)` : ""}; the memories they were written from were.`;

/** Every sentence the person can read from this module. Each ends saying whether anything changed. */
export const MOVE_IN_WORDS = {
  heading: "Bring your local memory",
  lead: "Move the memory Counterparts keeps on your computer into this online one. It goes only into an online memory that is still empty, and the one on your computer stays as it is.",
  steps: "On your computer, run the command below. It writes one file and says what is in it. Then choose that file here.",
  noScript: "This needs JavaScript in this page, to send the file.",
  done: (memories: number, cards = 0, cardFacts = 0) =>
    `Your memory is online: ${String(memories)} memor${memories === 1 ? "y" : "ies"} moved in.${cards > 0 ? ` ${MOVE_IN_CARDS_LEFT(cards, cardFacts)}` : ""} The copy on your computer stays as it was, as a backup. To stop Claude Code on that computer writing to it, run counterparts disconnect there; or keep both, as two separate memories.`,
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
  older: "This memory was made by an older Counterparts than the online service runs. Update Counterparts on your computer, run counterparts export --move-up again, and choose the new file. Nothing was changed.",
  failed: "Something went wrong taking this in, so it wasn't. Your online memory is as it was. Try again, or write to us. Nothing was changed.",
} as const;

/** What moving in did, or why not: `status` is the HTTP answer for the page's request; `why` is for the log, never shown. */
export type MoveInResult =
  | { readonly ok: true; readonly memories: number; /** People whose card stayed on the computer; absent when there were none. */ readonly cards?: number; /** The facts left with them that the computer had counted as memories; absent when none. */ readonly cardFacts?: number }
  | { readonly ok: false; readonly status: number; readonly words: string; readonly why?: string };

const refuse = (status: number, words: string, why?: string): MoveInResult => (why === undefined ? { ok: false, status, words } : { ok: false, status, words, why });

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

/** A staged store: its database and its folder (with the built `cache/`), counts measured in staging. */
export interface Staged {
  readonly db: string;
  readonly dir: string;
  readonly memories: number;
  readonly lived: number;
  readonly bytes: number;
  /** People whose card was left behind (`move-in-stage.ts`, PERSON CARDS DON'T). */
  readonly cards: number;
  /** Of the facts left with them, those the computer counted as memories. */
  readonly cardFacts: number;
}

/** The staging child's script. */
export const STAGE_SCRIPT = fileURLToPath(new URL("./move-in-stage-bin.ts", import.meta.url));
/** How long staging may take before the child is stopped: a 100 MB store took 42 s here, end to end with vectors (NOTES); room for a slower machine. */
export const STAGE_TIMEOUT_MS = 5 * 60_000;
const STAGE_REFUSALS: readonly StageRefusal[] = ["tooBig", "encrypted", "notMemory", "damaged", "newer", "older", "failed"];

/** The child's environment: the basics, where the static table lives, and nothing of the server's (its keys). */
export function stageEnv(scratch: string, from: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of ["PATH", "LANG", "LC_ALL", "TZ", "TMPDIR", STATIC_WEIGHTS_ENV]) {
    const v = from[key];
    if (v !== undefined) env[key] = v;
  }
  env["HOME"] = scratch;
  env["COUNTERPARTS_REQUIRE_EXPLICIT_DIR"] = "1";
  return env;
}

/** Run the staging child; its one JSON line, checked against the vocabulary, or "failed". Never throws. */
async function runStageChild(scratch: string, upload: string, cap: number, embed: boolean, timeoutMs: number): Promise<StageAnswer> {
  const failed: StageAnswer = { ok: false, status: 500, key: "failed", where: "child" };
  return await new Promise<StageAnswer>((resolveAnswer) => {
    let out = "";
    let settled = false;
    const done = (a: StageAnswer): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveAnswer(a);
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(process.execPath, [...scriptArgs(STAGE_SCRIPT), scratch, upload, String(cap), embed ? "1" : "0"], {
        cwd: scratch,
        env: stageEnv(scratch),
        stdio: ["ignore", "pipe", "ignore"],
      });
    } catch {
      resolveAnswer(failed);
      return;
    }
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      done({ ok: false, status: 500, key: "failed", where: "timeout" });
    }, timeoutMs);
    child.stdout?.on("data", (d: Buffer) => {
      if (out.length < 4096) out += d.toString("utf8");
    });
    child.on("error", () => done(failed));
    child.on("close", () => {
      try {
        const line = out.trim().split("\n").pop() ?? "";
        const a = JSON.parse(line) as Record<string, unknown>;
        const n = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
        if (a["ok"] === true && n(a["memories"]) && n(a["lived"]) && n(a["bytes"])) {
          done({ ok: true, memories: a["memories"], lived: a["lived"], bytes: a["bytes"], ...(n(a["cards"]) && a["cards"] > 0 ? { cards: a["cards"] } : {}), ...(n(a["cardFacts"]) && a["cardFacts"] > 0 ? { cardFacts: a["cardFacts"] } : {}) });
        } else if (a["ok"] === false && n(a["status"]) && STAGE_REFUSALS.includes(a["key"] as StageRefusal)) {
          const where = typeof a["where"] === "string" && /^[\w.:-]{1,64}$/.test(a["where"]) ? a["where"] : undefined;
          done(where === undefined ? { ok: false, status: a["status"], key: a["key"] as StageRefusal } : { ok: false, status: a["status"], key: a["key"] as StageRefusal, where });
        } else {
          done(failed);
        }
      } catch {
        done(failed);
      }
    });
  });
}

/**
 * FROM AN UPLOADED FILE TO A STAGED STORE, in `<scratch>/stage`, by the child
 * (`move-in-stage.ts`). Refusals are the person's sentences; nothing outside
 * `scratch` is touched.
 */
export async function stageUpload(scratch: string, upload: string, cap: number, opts: { readonly embed?: boolean; readonly timeoutMs?: number } = {}): Promise<Staged | MoveInResult> {
  const a = await runStageChild(scratch, upload, cap, opts.embed === true, opts.timeoutMs ?? STAGE_TIMEOUT_MS);
  if (!a.ok) {
    const words = a.key === "tooBig" ? MOVE_IN_WORDS.tooBig(cap) : MOVE_IN_WORDS[a.key];
    return refuse(a.status, words, a.where);
  }
  const dir = join(scratch, "stage");
  return { db: join(dir, DATABASE_FILE), dir, memories: a.memories, lived: a.lived, bytes: a.bytes, cards: a.cards ?? 0, cardFacts: a.cardFacts ?? 0 };
}

/** Litestream's position for a store's database, both places it has lived (`tenants.ts#LITESTREAM_META`). */
export function clearLitestreamPosition(dir: string): void {
  rmSync(join(dir, LITESTREAM_META), { recursive: true, force: true });
  rmSync(oldLitestreamMeta(dir), { recursive: true, force: true });
}

/** How long `settleWal` waits on a lock before it answers busy (openDb's default is 5 s, on the server's one loop). */
export const SETTLE_BUSY_MS = 250;

/**
 * THE OLD DATABASE'S WRITE-AHEAD FILE, FOLDED IN AND EMPTIED, once nothing holds
 * the file (its handle closed, out of the sidecar): a `TRUNCATE` checkpoint that
 * must not come back busy, then the file must be empty. A file left with frames
 * would be read into the database renamed over this one. While Litestream
 * replicates the database it holds a read open on its own connection, so the
 * server's close leaves frames there and no checkpoint can fold them: measured in
 * the 12-04 drill (`wal_checkpoint` busy 0, log 1, checkpointed 0, beside
 * Litestream 0.5.17). True when there is no file, or it is settled.
 */
export function settleWal(db: string): boolean {
  if (!existsSync(db)) return !existsSync(`${db}-wal`) || statSync(`${db}-wal`).size === 0;
  // A short wait: nothing should hold the file now, and the wait blocks the server's one loop.
  const c = openDb(db, { busyTimeoutMs: SETTLE_BUSY_MS });
  let row: { busy: number; log: number; checkpointed: number } | undefined;
  try {
    row = c.get<{ busy: number; log: number; checkpointed: number }>("PRAGMA wal_checkpoint(TRUNCATE)");
  } finally {
    c.close();
  }
  if (row === undefined || row.busy !== 0) return false;
  return !existsSync(`${db}-wal`) || statSync(`${db}-wal`).size === 0;
}

/** A thrown value's class for the log and the audit: its `code` (`EACCES`, `SQLITE_BUSY`) or its name, never its message. */
export function errorClass(err: unknown): string {
  if (typeof err === "object" && err !== null) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === "string" && /^[A-Z][A-Z0-9_]{1,47}$/.test(code)) return code;
    const name = (err as { name?: unknown }).name;
    if (typeof name === "string" && /^[A-Za-z]\w{0,47}$/.test(name)) return name;
  }
  return "unknown";
}

/** Where a move-in was when it failed: a word of ours, for the log line and the audit row. */
export type MoveInStage = "precheck" | "receive" | "stage" | "hold" | "close" | "pause" | "drop" | "wal" | "swap" | "resume" | "account";

/**
 * THE FILES MOVE, in `restore`'s order, with nothing holding the store (its
 * handle closed, its worker dropped, out of the sidecar): the cache and
 * Litestream's position go and the marker is written FIRST, then one rename
 * puts the staged database over the old, then the staged cache follows and the
 * marker goes. A crash between leaves a marker: one rebuild at the next open.
 */
export function swapIn(tenantsRoot: string, storeId: string, staged: Pick<Staged, "db" | "dir">): void {
  const dir = tenantDir(tenantsRoot, storeId);
  const storeDir = join(dir, "store");
  mkdirSync(storeDir, { recursive: true, mode: 0o700 });
  const target = join(storeDir, DATABASE_FILE);
  // The old database's write-ahead file must hold nothing: it would be read into the new one.
  if (existsSync(`${target}-wal`) && statSync(`${target}-wal`).size > 0) throw new Error("the old database's write-ahead file isn't empty");
  rmSync(join(storeDir, "cache"), { recursive: true, force: true });
  const marker = join(dir, RESTORED_MARKER);
  writeFileSync(marker, `${new Date().toISOString()}\n`, { mode: 0o600 });
  clearLitestreamPosition(dir);
  rmSync(`${target}-wal`, { force: true });
  rmSync(`${target}-shm`, { force: true });
  chmodSync(staged.db, 0o600);
  renameSync(staged.db, target);
  const cache = join(staged.dir, "cache");
  if (existsSync(cache)) {
    renameSync(cache, join(storeDir, "cache"));
    rmSync(marker, { force: true });
  }
}

export interface MoveInOptions {
  readonly dataRoot: string;
  readonly accounts: Accounts;
  readonly tenants: Tenants;
  readonly backups: Backups | null;
  /** The server's default quota (bytes), for a store with none of its own. */
  readonly defaultQuota: number;
  /** Build vectors in staging with the static table, as this server's tenants do (it has an embedder). */
  readonly embed?: boolean;
  /** Tests: how long staging may run. */
  readonly stageTimeoutMs?: number;
  /** Tests: the free bytes the volume has (default: `statfs`; a failure reads as none). */
  readonly freeBytes?: () => number;
  /** `detail`: a refusal's word, or a failure's `stage=<step> error=<class>`; never a message, a path, an id or the file's contents. */
  readonly onEvent?: (name: "store.imported" | "store.import.refused" | "store.import.failed", store: string, detail?: string) => void;
}

/** Bodies arriving at once, at most: each may take the quota's room on the volume. */
export const MAX_RECEIVING = 2;

/** The web door's half: the checks before a byte is read, the upload, the stage, the swap. */
export class MoveIn {
  private busy = false;
  private receiving = 0;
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

  /** Free bytes on the data volume; a failure to tell reads as none (fail closed). */
  private freeBytes(): number {
    try {
      if (this.opts.freeBytes !== undefined) return this.opts.freeBytes();
      const s = statfsSync(this.opts.dataRoot);
      return s.bavail * s.bsize;
    } catch {
      return 0;
    }
  }

  /** The person's store, and whether it can take a memory now: by the control database and the files alone. Synchronous. */
  private ready(personId: string): { storeId: string } | MoveInResult {
    const person = this.opts.accounts.person(personId);
    if (person === null || !this.opts.accounts.isLive(personId) || person.storeId === null) return refuse(403, MOVE_IN_WORDS.notLive);
    const storeId = person.storeId;
    if (this.opts.accounts.storeLocked(storeId)) return refuse(403, MOVE_IN_WORDS.notLive);
    if (this.opts.tenants.isRetired(storeId)) return refuse(403, MOVE_IN_WORDS.notLive);
    if (this.opts.accounts.seedOf(storeId) !== null) return refuse(409, MOVE_IN_WORDS.sample);
    const db = join(tenantDir(this.opts.tenants.root, storeId), "store", DATABASE_FILE);
    if (!existsSync(db) && this.opts.accounts.wasOpened(storeId)) return refuse(409, MOVE_IN_WORDS.waiting);
    return { storeId };
  }

  /** Does the store hold lived memories now? Read beside its handle (WAL: a reader never blocks it); no file is no. */
  private holdsMemories(storeId: string): boolean {
    const db = join(tenantDir(this.opts.tenants.root, storeId), "store", DATABASE_FILE);
    return existsSync(db) && livedMemories(db) > 0;
  }

  /**
   * EVERYTHING THAT CAN BE SAID BEFORE A BYTE OF THE BODY IS READ: the account,
   * the store's state, the declared length against the cap and the free space,
   * and whether another import runs. Null: go on to `take`.
   */
  async precheck(personId: string, declared: number | null): Promise<MoveInResult | null> {
    try {
      return this.prechecked(personId, declared);
    } catch (err) {
      return this.failed(personId, null, "precheck", err);
    }
  }

  private prechecked(personId: string, declared: number | null): MoveInResult | null {
    if (this.busy || this.receiving >= MAX_RECEIVING) return refuse(429, MOVE_IN_WORDS.busy);
    const ready = this.ready(personId);
    if ("ok" in ready) return ready;
    const cap = this.quotaOf(ready.storeId);
    if (declared === null) return refuse(411, MOVE_IN_WORDS.noLength);
    if (declared > cap) return this.refused(personId, ready.storeId, refuse(413, MOVE_IN_WORDS.tooBig(cap)), "too-big");
    // Staging a 100 MB store peaked at 410 MB of scratch (NOTES: the inflated file, the staged store, its copy's WAL, its cache): room for five times the cap, per body arriving.
    if (this.freeBytes() < 5 * cap * (this.receiving + 1)) return refuse(507, MOVE_IN_WORDS.noRoom);
    if (this.holdsMemories(ready.storeId)) return this.refused(personId, ready.storeId, refuse(409, MOVE_IN_WORDS.notEmpty), "not-empty");
    return null;
  }

  /** A refusal, logged by tag and audited with which check refused it (a word of ours, never a value from the file). */
  private refused(personId: string, storeId: string, r: MoveInResult, why: string): MoveInResult {
    try {
      this.opts.onEvent?.("store.import.refused", storeTag(storeId), why);
    } catch {
      /* a log, not a gate */
    }
    try {
      this.opts.accounts.audit(personId, storeId, "store.import.refused", why);
    } catch {
      /* the audit, not a gate */
    }
    return r;
  }

  /** The whole move, after `precheck` said go: the body read here. Never throws. */
  async take(personId: string, body: AsyncIterable<Buffer>, declared: number): Promise<MoveInResult> {
    if (this.busy || this.receiving >= MAX_RECEIVING) return refuse(429, MOVE_IN_WORDS.busy);
    const scratchRoot = join(this.opts.dataRoot, "scratch");
    let scratch: string | null = null;
    let storeId: string | null = null;
    let mine = false;
    // Where it is, for the one line a failure logs.
    const at: { stage: MoveInStage } = { stage: "receive" };
    try {
      const ready = this.ready(personId);
      if ("ok" in ready) return ready;
      storeId = ready.storeId;
      const cap = this.quotaOf(storeId);
      mkdirSync(scratchRoot, { recursive: true, mode: 0o700 });
      scratch = mkdtempSync(join(scratchRoot, "import-"));
      const upload = join(scratch, "upload");
      // THE BODY FIRST, without the staging slot: a slow upload never holds it (L2).
      this.receiving += 1;
      let got: "ok" | "too-big" | "cut-short";
      try {
        got = await receive(body, upload, cap, declared);
      } finally {
        this.receiving -= 1;
      }
      if (got === "too-big") return this.refused(personId, storeId, refuse(413, MOVE_IN_WORDS.tooBig(cap)), "too-big");
      if (got === "cut-short") return refuse(400, MOVE_IN_WORDS.cutShort);
      if (this.busy) return refuse(429, MOVE_IN_WORDS.busy);
      this.busy = true;
      mine = true;
      at.stage = "stage";
      const staged = await stageUpload(scratch, upload, cap, {
        embed: this.opts.embed === true,
        ...(this.opts.stageTimeoutMs === undefined ? {} : { timeoutMs: this.opts.stageTimeoutMs }),
      });
      if ("ok" in staged) return this.refused(personId, storeId, staged, `staged-${"status" in staged ? String(staged.status) : "?"}${"why" in staged && staged.why !== undefined ? ` ${staged.why}` : ""}`);
      return await this.swap(personId, storeId, staged, at);
    } catch (err) {
      return this.failed(personId, storeId, at.stage, err);
    } finally {
      if (scratch !== null) rmSync(scratch, { recursive: true, force: true });
      if (mine) this.busy = false;
    }
  }

  /** The swap, with the store held shut (the module's steps 1-5). */
  private async swap(personId: string, storeId: string, staged: Staged, at: { stage: MoveInStage }): Promise<MoveInResult> {
    const { accounts, tenants, backups } = this.opts;
    at.stage = "hold";
    const release = await tenants.hold(storeId);
    let paused = false;
    let swapped = false;
    try {
      at.stage = "close";
      await tenants.close(storeId);
      // Again, now nothing can write: the account, the store's state, and emptiness on the closed file.
      at.stage = "account";
      const ready = this.ready(personId);
      if ("ok" in ready) return ready;
      if (ready.storeId !== storeId) return refuse(409, MOVE_IN_WORDS.failed);
      const db = join(tenantDir(tenants.root, storeId), "store", DATABASE_FILE);
      if (existsSync(db) && livedMemories(db) > 0) return this.refused(personId, storeId, refuse(409, MOVE_IN_WORDS.notEmpty), "not-empty");
      if (backups !== null) {
        // Set BEFORE the pause is awaited: a reload that fails after the store left the configuration must still
        // put it back (`resumeStore` on a store that never left is a no-op reload).
        paused = true;
        at.stage = "pause";
        await backups.pauseStore(storeId);
        // Litestream's position goes with the replica it describes, at once: if anything after this fails, the
        // old file, back in the sidecar, starts a new replica rather than continuing one that is gone.
        clearLitestreamPosition(tenantDir(tenants.root, storeId));
        at.stage = "drop";
        await backups.dropStoreReplica(storeId);
      }
      // ONLY NOW can the old database's write-ahead file be folded in and emptied: Litestream held a read on it
      // until the pause (the 12-04 drill's 500 was this check, made before the pause). Anything left in it would
      // be read into the new database; a checkpoint that can't finish means something still holds the file.
      at.stage = "wal";
      if (!settleWal(db)) return this.failed(personId, storeId, "wal", "busy");
      // ONCE MORE, SYNCHRONOUSLY, right before the files move (M2): a delete that began while the replica was
      // being dropped marked the account first, and nothing can run between this check and the renames.
      at.stage = "account";
      const still = this.ready(personId);
      if ("ok" in still) return still;
      if (still.storeId !== storeId) return refuse(409, MOVE_IN_WORDS.failed);
      at.stage = "swap";
      swapIn(tenants.root, storeId, staged);
      swapped = true;
      accounts.markOpened(storeId);
    } finally {
      if (paused && backups !== null) {
        // A failure after the pause may have dropped part of the old replica (its position is already cleared, so
        // the old file starts a new one): audited, so an operator can see which store's backup restarted.
        if (!swapped) accounts.audit(personId, storeId, "store.import.failed", "after the sidecar pause: the old database's replica starts again");
        try {
          await backups.resumeStore(storeId);
        } catch (err) {
          accounts.audit(personId, storeId, "backup.ensure.failed", null);
          // Logged, not answered: the files moved (or the old ones stand) either way; the next start retries it.
          this.event("store.import.failed", storeId, `stage=resume error=${errorClass(err)}`);
        }
      }
      release();
    }
    if (!swapped) return this.failed(personId, storeId, "swap", "not-swapped");
    accounts.audit(personId, storeId, "store.imported", `${String(staged.memories)} memories, ${String(staged.bytes)} bytes${staged.cards > 0 ? `, ${String(staged.cards)} person cards left behind` : ""}`);
    this.tell("store.imported", storeId);
    // Opened once now, so the first call finds it open (its index was built in staging).
    // If the open below throws, the answer falls back to the staged count (`type = memory` rows, starter notes in).
    let memories = staged.memories;
    try {
      // The home's count (MV1, `today.ts#homeCount`): the number the home says next ("Claude remembers N things"),
      // so the two agree. Starter notes apart, people and project cards in, the journal out.
      memories = await tenants.withTenant(storeId, this.tenantOf(personId), (t, server) => t.serial(async () => homeCount(server.counterpart.store)));
    } catch {
      /* the next call opens it */
    }
    return { ok: true, memories, ...(staged.cards > 0 ? { cards: staged.cards } : {}), ...(staged.cardFacts > 0 ? { cardFacts: staged.cardFacts } : {}) };
  }

  private tell(name: "store.imported", storeId: string): void {
    this.event(name, storeId);
  }

  private event(name: "store.imported" | "store.import.failed", storeId: string | null, detail?: string): void {
    try {
      this.opts.onEvent?.(name, storeId === null ? "none" : storeTag(storeId), detail);
    } catch {
      /* a log, not a gate */
    }
  }

  /**
   * EVERY 500 SAYS WHERE (the 12-04 drill: one answered with no line and no audit row): one event and one audit
   * row, `stage=<step> error=<class>`, the class a thrown value's code or name (`errorClass`) or a word of ours.
   * Never its message, a path, the id or anything of the file.
   */
  private failed(personId: string, storeId: string | null, stage: MoveInStage, err: unknown): MoveInResult {
    const detail = `stage=${stage} error=${typeof err === "string" ? err : errorClass(err)}`;
    this.event("store.import.failed", storeId, detail);
    if (storeId !== null) {
      try {
        this.opts.accounts.audit(personId, storeId, "store.import.failed", detail);
      } catch {
        /* the audit, not a gate */
      }
    }
    return refuse(500, MOVE_IN_WORDS.failed, detail);
  }
}
