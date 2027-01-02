/**
 * A LOCAL MEMORY MOVED IN (UP1, phase 1, 2026-12-03): "Bring your local memory"
 * on the account page, and the operator's `main.ts import` for a big one.
 *
 * INTO AN EMPTY ONLINE MEMORY IT REPLACES: one never opened, or holding nothing
 * but the starter memories as they were planted (`move-in-stage.ts#livedMemories`).
 *
 * INTO ONE THAT HAS BEEN LIVED IN IT MERGES (2027-01-01): the two are put
 * together in the child, on a copy, while the store is held shut, and the result
 * goes in by the same rename. The database from before is kept a day, for
 * `undo` (`move-in-merge.ts`). Which of the two it is, is decided on the closed
 * file, so a store written to during the upload is never replaced.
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
import { nextHoldAt } from "../../src/core/removal-hold.js";
import { homeCount } from "../../src/adapters/dashboard/web/views/today.js";
import { openDb } from "../../src/core/store/db.js";
import { DATABASE_FILE } from "../../src/core/store/index.js";
import type { Accounts } from "./accounts.js";
import type { Backups } from "./backup.js";
import { QUOTA_CONTACT } from "./limits.js";
import { asCopied, beforeOf, dropBefore, dropCopyOfErased, dropTry, keepFirst, keepOn, keepWhole, sweepBefore } from "./move-in-merge.js";
import type { BeforeMerge, MergeAnswer } from "./move-in-merge.js";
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
  lead: "Move the memory Counterparts keeps on your computer into this online one. If the online one already holds memories, the two are put together. The one on your computer stays as it is.",
  steps: "On your computer, run the command below. It writes one file and says what is in it. Then choose that file here.",
  noScript: "This needs JavaScript in this page, to send the file.",
  done: (memories: number, cards = 0, cardFacts = 0) =>
    `Your memory is online: ${String(memories)} memor${memories === 1 ? "y" : "ies"} moved in.${cards > 0 ? ` ${MOVE_IN_CARDS_LEFT(cards, cardFacts)}` : ""} The copy on your computer stays as it was, as a backup. To stop Claude Code on that computer writing to it, run counterparts disconnect there; or keep both, as two separate memories.`,
  merged: (memories: number, added: number, joined: number, aside: number, cards = 0, alsoEarlier = 0, wayBack = true, links = 0) =>
    `Your two memories are one now, online: ${String(memories)} memor${memories === 1 ? "y" : "ies"}, ${String(added)} of them new from your computer.${joined > 0 ? ` ${joined === 1 ? "One was" : `${String(joined)} were`} in both, and ${joined === 1 ? "is" : "are"} kept once.` : ""} Something told to both in different words may be there twice.${aside > 0 ? ` ${String(aside)} thing${aside === 1 ? "" : "s"} couldn't be brought over and ${aside === 1 ? "is" : "are"} still on your computer.` : ""}${alsoEarlier > 0 ? ` Something you deleted on your computer is also an earlier version of ${alsoEarlier === 1 ? "a memory" : `${String(alsoEarlier)} memories`} here, which stay${alsoEarlier === 1 ? "s" : ""}.` : ""}${cards > 0 ? ` ${MOVE_IN_CARDS_LEFT(cards)}` : ""}${links > 0 ? " What using your memories there had taught it about which go together isn't brought over; that is learned again online." : ""} The copy on your computer stays as it was. ${wayBack ? "If this looks wrong, you can undo it from your account page for up to a day: your online memory goes back to how it was, keeping what you've said and deleted since. That ends sooner if something in it is erased, and a computer that syncs with it has to be disconnected first." : "This can't be undone: something you had deleted for good on your computer was still in your online memory, and the copy to go back to held its words, so that copy is gone."}`,
  unmerged: (aside = 0, whole = false) =>
    `Your online memory is back as it was before the two were put together, with what you've said, corrected and deleted since.${aside > 0 ? ` ${String(aside)} small thing${aside === 1 ? "" : "s"} from since then couldn't be kept.` : ""}${whole ? " What your computer wrote between your two move-ins is still there: it couldn't be told apart." : ""} The copy on your computer stays as it was.`,
  noWayBack: "There is no copy from before to go back to: it is kept for up to a day, and goes sooner when something in it is erased. Nothing was changed.",
  syncing: "A computer of yours keeps its memory in step with this one, so putting this one back would only bring the same things in again. Disconnect that computer first, then undo. Nothing was changed.",
  tooBigTogether: (limit: number) =>
    `Together the two memories are bigger than your online memory's limit of ${mb(limit)}, so they weren't put together. Email ${QUOTA_CONTACT} from the address you signed up with to ask for a bigger limit, then try again. Nothing was changed.`,
  busy: "Another memory is being moved in right now. Try again in a minute. Nothing was changed.",
  notEmpty:
    "Your online memory already holds memories, and this would replace them, so it wasn't done. Download it first if you want to keep it, then write to us to start fresh; putting two memories together isn't possible yet. Nothing was changed.",
  chooseTogether:
    "Your online memory already holds memories, so nothing was done yet. The two can be put together: what is in both is kept once, and both wordings are kept where they differ. Something you deleted for good on one side stays if you had saved it separately on the other. You can undo it for up to a day; if you then delete something for good, or connect a computer to sync, that may end sooner. You can't undo it if something you deleted for good on your computer is still in your online memory. To do that, press 'Put the two together' on your account page. Nothing was changed.",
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
  tooLong: "Putting the two together took longer than we allow, so it was stopped. Sending it again won't help: write to us, and we'll look at it. Nothing was changed.",
  failed: "Something went wrong taking this in, so it wasn't. Your online memory is as it was. Try again, or write to us. Nothing was changed.",
} as const;

/** What is going on, for the page to show while it waits (`MoveIn#now`). */
export const MOVE_IN_DOING = {
  checking: "Checking your file\u2026",
  together: "Putting the two together. Your online memory can be used meanwhile.",
  again: "Something in your online memory changed meanwhile, so it's being done again. It can still be used.",
  swapping: "Nearly done. Your online memory is closed for a few seconds.",
  shut: (ms: number): string => `Your online memory kept changing, so it is closed while the two are put together, for ${ms <= 60_000 ? "about a minute" : `about ${String(Math.ceil(ms / 60_000))} minutes`}. An AI that asks it something meanwhile has to wait.`,
} as const;

/** What moving in did, or why not: `status` is the HTTP answer for the page's request; `why` is for the log, never shown. */
export type MoveInResult =
  | { readonly ok: true; readonly memories: number; /** People whose card stayed on the computer; absent when there were none. */ readonly cards?: number; /** The facts left with them that the computer had counted as memories; absent when none. */ readonly cardFacts?: number; /** What to say, when it isn't `done`'s: the two were put together, or taken apart. */ readonly words?: string }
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
/** How long putting two together may take, each time it is tried: 32 MB took under 20 s here (NOTES), and a slower machine with more on it gets more. */
export const mergeLimitMs = (bytes: number): number => STAGE_TIMEOUT_MS + 60_000 * Math.ceil(bytes / (10 * 1024 * 1024));
/** How often two are put together with the online memory in use, before it is shut for it. */
export const OPEN_TRIES = 2;
/** Comparing the store with its copy, while it is shut: a second at 50,000 memories. */
const COMPARE_TIMEOUT_MS = 30_000;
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

const isCount = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

/** Run the staging child; its one JSON line, or the word for how it failed. Never throws. */
async function runChild(scratch: string, args: readonly string[], timeoutMs: number): Promise<Record<string, unknown> | "child" | "timeout"> {
  return await new Promise((resolveAnswer) => {
    let out = "";
    let settled = false;
    const done = (a: Record<string, unknown> | "child" | "timeout"): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveAnswer(a);
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(process.execPath, [...scriptArgs(STAGE_SCRIPT), scratch, ...args], {
        cwd: scratch,
        env: stageEnv(scratch),
        stdio: ["ignore", "pipe", "ignore"],
      });
    } catch {
      resolveAnswer("child");
      return;
    }
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      done("timeout");
    }, timeoutMs);
    child.stdout?.on("data", (d: Buffer) => {
      if (out.length < 4096) out += d.toString("utf8");
    });
    child.on("error", () => done("child"));
    child.on("close", () => {
      try {
        const a = JSON.parse(out.trim().split("\n").pop() ?? "") as Record<string, unknown> | null;
        done(a === null || typeof a !== "object" ? "child" : a);
      } catch {
        done("child");
      }
    });
  });
}

/** Which check a refusal came from, when it is a word of ours. */
const whereOf = (a: Record<string, unknown>): { where?: string } => (typeof a["where"] === "string" && /^[\w.:-]{1,64}$/.test(a["where"]) ? { where: a["where"] } : {});

/** The staging child's answer, checked against the vocabulary, or "failed". */
async function runStageChild(scratch: string, upload: string, cap: number, embed: boolean, timeoutMs: number): Promise<StageAnswer> {
  const a = await runChild(scratch, [upload, String(cap), embed ? "1" : "0"], timeoutMs);
  if (typeof a === "string") return { ok: false, status: 500, key: "failed", where: a };
  if (a["ok"] === true && isCount(a["memories"]) && isCount(a["lived"]) && isCount(a["bytes"])) {
    return { ok: true, memories: a["memories"], lived: a["lived"], bytes: a["bytes"], ...(isCount(a["cards"]) && a["cards"] > 0 ? { cards: a["cards"] } : {}), ...(isCount(a["cardFacts"]) && a["cardFacts"] > 0 ? { cardFacts: a["cardFacts"] } : {}) };
  }
  if (a["ok"] === false && isCount(a["status"]) && STAGE_REFUSALS.includes(a["key"] as StageRefusal)) return { ok: false, status: a["status"], key: a["key"] as StageRefusal, ...whereOf(a) };
  return { ok: false, status: 500, key: "failed", where: "child" };
}

/** The same child, putting two staged stores together or taking them apart (`move-in-merge.ts#mergeFile`). */
async function runMergeChild(
  scratch: string,
  cap: number,
  embed: boolean,
  timeoutMs: number,
  what: { readonly base: string; readonly other: string; readonly timeZone?: string; readonly mergedAt?: number; /** The copy to go back to, if there is one. */ readonly kept?: BeforeMerge | null; /** The online one is in use. */ readonly open?: boolean },
): Promise<MergeAnswer> {
  const a = await runChild(scratch, ["-", String(cap), embed ? "1" : "0", what.mergedAt === undefined ? "merge" : "undo", what.base, what.other, what.timeZone ?? "-", String(what.mergedAt ?? 0), what.open === true ? "open" : "shut", ...(what.kept == null ? [] : [what.kept.db, what.kept.noted ?? "-", String(what.kept.mergedAt)])], timeoutMs);
  if (typeof a === "string") return { ok: false, status: 500, key: "failed", where: `merge:${a}` };
  const counts = ["memories", "lived", "bytes", "added", "joined", "aside", "stayed", "alsoEarlier", "links", "clashes", "firstHold"] as const;
  if (a["ok"] === true && counts.every((k) => isCount(a[k]))) return { ok: true, ...(Object.fromEntries(counts.map((k) => [k, a[k]])) as Record<(typeof counts)[number], number>) };
  if (a["ok"] === false && isCount(a["status"]) && ["tooBig", "failed", "notEmpty", "syncing"].includes(String(a["key"]))) return { ok: false, status: a["status"], key: a["key"] as "tooBig" | "failed" | "notEmpty" | "syncing", ...whereOf(a) };
  return { ok: false, status: 500, key: "failed", where: "merge:child" };
}

/** Is the online store, shut now, as it was when it was copied? Unsure is no. */
async function asItWas(scratch: string, db: string): Promise<boolean> {
  const a = await runChild(scratch, ["-", "1", "0", "changed", asCopied(scratch), db], COMPARE_TIMEOUT_MS);
  return typeof a !== "string" && a["ok"] === true && Array.isArray(a["changed"]) && a["changed"].length === 0;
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
export type MoveInStage = "precheck" | "receive" | "stage" | "merge" | "hold" | "close" | "pause" | "drop" | "wal" | "swap" | "resume" | "account";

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
  /**
   * MAY A FILE BE PUT TOGETHER WITH AN ONLINE MEMORY THAT HAS BEEN LIVED IN?
   * Hosted's sync switch. Absent or false: refused, as it was before there was
   * sync. True: still only when the person said so (`TakeOptions.together`).
   */
  readonly merging?: boolean;
  /** Tests: how long staging may run. */
  readonly stageTimeoutMs?: number;
  /** Tests: the same for putting two together. */
  readonly mergeTimeoutMs?: number;
  /** Tests: how often with the online memory in use (`OPEN_TRIES`). */
  readonly openTries?: number;
  /** Tests: the clock the copy from before a merge is kept by. */
  readonly now?: () => number;
  /** Tests: the free bytes the volume has (default: `statfs`; a failure reads as none). */
  readonly freeBytes?: () => number;
  /** `detail`: a refusal's word, or a failure's `stage=<step> error=<class>`; never a message, a path, an id or the file's contents. */
  readonly onEvent?: (name: "store.imported" | "store.import.refused" | "store.import.failed", store: string, detail?: string) => void;
}

export interface TakeOptions {
  /** The person chose, knowing theirs holds memories, to have the two put together. */
  readonly together?: boolean;
}

/** Bodies arriving at once, at most: each may take the quota's room on the volume. */
export const MAX_RECEIVING = 2;

/** How often the copies from before a merge are looked at. */
export const SWEEP_BEFORE_EVERY_MS = 10 * 60 * 1000;

interface SwapWhat {
  /** Null: the way back from a merge. */
  readonly staged: Staged | null;
  readonly scratch: string;
  readonly how?: TakeOptions;
}

/** Put together while the online memory was in use. */
interface Ahead {
  readonly put: Extract<MergeAnswer, { ok: true }>;
  /** Of an undo: the merge it goes back from. */
  readonly mergedAt: number | null;
}

/** The web door's half: the checks before a byte is read, the upload, the stage, the swap. */
export class MoveIn {
  private busy = false;
  private receiving = 0;
  private readonly saying = new Map<string, string>();
  private readonly opts: MoveInOptions;
  constructor(opts: MoveInOptions) {
    this.opts = opts;
    this.sweep();
    setInterval(() => this.sweep(), SWEEP_BEFORE_EVERY_MS).unref();
  }

  private now(): number {
    return this.opts.now?.() ?? Date.now();
  }

  /** Copies from before a merge that have had their day go (`move-in-merge.ts`). */
  sweep(): void {
    sweepBefore(this.opts.tenants.root, this.now());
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

  /** Can this person be offered it at all? Never a resident: its memory is its own, and there is no page to undo it from. */
  mayMerge(personId: string): boolean {
    return this.opts.merging === true && !this.opts.accounts.residents.list().some((r) => r.personId === personId);
  }

  /** Why a file can't go into a memory that holds something, or null when the person chose it and may. */
  private keepApart(personId: string, storeId: string, how: TakeOptions): MoveInResult | null {
    if (!this.mayMerge(personId)) return this.refused(personId, storeId, refuse(409, MOVE_IN_WORDS.notEmpty), "not-empty");
    return how.together === true ? null : this.refused(personId, storeId, refuse(409, MOVE_IN_WORDS.chooseTogether, "choose-together"), "choose-together");
  }

  /**
   * EVERYTHING THAT CAN BE SAID BEFORE A BYTE OF THE BODY IS READ: the account,
   * the store's state, the declared length against the cap and the free space,
   * and whether another import runs. Null: go on to `take`.
   */
  async precheck(personId: string, declared: number | null, how: TakeOptions = {}): Promise<MoveInResult | null> {
    try {
      return this.prechecked(personId, declared, how);
    } catch (err) {
      return this.failed(personId, null, "precheck", err);
    }
  }

  private prechecked(personId: string, declared: number | null, how: TakeOptions): MoveInResult | null {
    if (this.busy || this.receiving >= MAX_RECEIVING) return refuse(429, MOVE_IN_WORDS.busy);
    const ready = this.ready(personId);
    if ("ok" in ready) return ready;
    const cap = this.quotaOf(ready.storeId);
    if (declared === null) return refuse(411, MOVE_IN_WORDS.noLength);
    if (declared > cap) return this.refused(personId, ready.storeId, refuse(413, MOVE_IN_WORDS.tooBig(cap)), "too-big");
    // Staging a 100 MB store peaked at 410 MB of scratch (NOTES: the inflated file, the staged store, its copy's WAL, its cache): room for five times the cap, per body arriving.
    if (this.freeBytes() < 5 * cap * (this.receiving + 1)) return refuse(507, MOVE_IN_WORDS.noRoom);
    if (this.holdsMemories(ready.storeId)) return this.keepApart(personId, ready.storeId, how);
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
  async take(personId: string, body: AsyncIterable<Buffer>, declared: number, how: TakeOptions = {}): Promise<MoveInResult> {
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
      this.saying.set(personId, MOVE_IN_DOING.checking);
      const staged = await stageUpload(scratch, upload, cap, {
        embed: this.opts.embed === true,
        ...(this.opts.stageTimeoutMs === undefined ? {} : { timeoutMs: this.opts.stageTimeoutMs }),
      });
      if ("ok" in staged) return this.refused(personId, storeId, staged, `staged-${"status" in staged ? String(staged.status) : "?"}${"why" in staged && staged.why !== undefined ? ` ${staged.why}` : ""}`);
      return await this.swap(personId, storeId, { staged, scratch, how }, at);
    } catch (err) {
      return this.failed(personId, storeId, at.stage, err);
    } finally {
      if (scratch !== null) rmSync(scratch, { recursive: true, force: true });
      if (mine) {
        this.busy = false;
        this.saying.delete(personId);
      }
    }
  }

  /** What this person's move-in is doing now, in a sentence, or null. */
  doing(personId: string): string | null {
    return this.saying.get(personId) ?? null;
  }

  /**
   * The swap. Where two are put together it is done first with the online memory in use, and swapped in only if that
   * is unchanged once it is shut; after `OPEN_TRIES` of those, with it shut from the start.
   */
  private async swap(personId: string, storeId: string, what: SwapWhat, at: { stage: MoveInStage }): Promise<MoveInResult> {
    let took = 0;
    try {
      const merging = what.staged === null || (this.holdsMemories(storeId) && this.mayMerge(personId) && what.how?.together === true);
      for (let n = merging ? (this.opts.openTries ?? OPEN_TRIES) : 0; ; n -= 1) {
        let ahead: Ahead | null = null;
        if (n > 0) {
          at.stage = "merge";
          this.saying.set(personId, took === 0 ? MOVE_IN_DOING.together : MOVE_IN_DOING.again);
          const before = what.staged === null ? this.before(storeId) : null;
          if (what.staged === null && before === null) return refuse(409, MOVE_IN_WORDS.noWayBack);
          const began = Date.now();
          const put = await this.putTogether(personId, storeId, what, before, true);
          took = Date.now() - began;
          if (!put.ok) {
            dropTry(what.scratch);
            // The copy to go back to may have gone while it was read: something in it was erased.
            if (what.staged === null && this.before(storeId) === null) return refuse(409, MOVE_IN_WORDS.noWayBack);
            return this.notTogether(personId, storeId, put);
          }
          ahead = { put, mergedAt: before?.mergedAt ?? null };
          this.saying.set(personId, MOVE_IN_DOING.swapping);
        } else if (merging) this.saying.set(personId, MOVE_IN_DOING.shut(took));
        const r = await this.swapShut(personId, storeId, what, ahead, at);
        if (r !== "again") return r;
        this.opts.accounts.audit(personId, storeId, "store.import.again", "the online memory changed while the two were put together");
      }
    } finally {
      this.saying.delete(personId);
    }
  }

  private before(storeId: string): BeforeMerge | null {
    return beforeOf(tenantDir(this.opts.tenants.root, storeId), this.now());
  }

  /** The child's merge, or its undoing. `open`: the store is in use, so it works from one copy of it. */
  private async putTogether(personId: string, storeId: string, what: SwapWhat, before: BeforeMerge | null, open: boolean): Promise<MergeAnswer> {
    const db = join(tenantDir(this.opts.tenants.root, storeId), "store", DATABASE_FILE);
    const two = before === null ? { base: db, other: (what.staged as Staged).db } : { base: before.db, other: db, mergedAt: before.mergedAt };
    const limit = this.opts.mergeTimeoutMs ?? mergeLimitMs(statSync(two.base).size + statSync(two.other).size);
    return await runMergeChild(what.scratch, this.quotaOf(storeId), this.opts.embed === true, limit, { ...two, kept: before ?? this.before(storeId), ...this.tenantOf(personId), ...(open ? { open } : {}) });
  }

  private notTogether(personId: string, storeId: string, put: Extract<MergeAnswer, { ok: false }>): MoveInResult {
    const words = put.key === "tooBig" ? MOVE_IN_WORDS.tooBigTogether(this.quotaOf(storeId)) : put.where === "merge:timeout" ? MOVE_IN_WORDS.tooLong : MOVE_IN_WORDS[put.key];
    return this.refused(personId, storeId, refuse(put.status, words, put.where), put.where ?? "merge");
  }

  /** With the store held shut (the module's steps 1-5). "again": what was made `ahead` is of a store that has changed since, and is gone. */
  private async swapShut(personId: string, storeId: string, what: SwapWhat, ahead: Ahead | null, at: { stage: MoveInStage }): Promise<MoveInResult | "again"> {
    const { accounts, tenants, backups } = this.opts;
    const tenant = tenantDir(tenants.root, storeId);
    let next!: Pick<Staged, "db" | "dir" | "memories" | "bytes">;
    // How the two were put together. Null: the online memory was empty, and the file takes its place.
    let merge: Extract<MergeAnswer, { ok: true }> | null = null;
    at.stage = "hold";
    const release = await tenants.hold(storeId);
    let paused = false;
    let swapped = false;
    let [short, whole] = [0, false];
    try {
      at.stage = "close";
      await tenants.close(storeId);
      // Again, now nothing can write: the account, the store's state, and emptiness on the closed file.
      at.stage = "account";
      const ready = this.ready(personId);
      if ("ok" in ready) return ready;
      if (ready.storeId !== storeId) return refuse(409, MOVE_IN_WORDS.failed);
      const db = join(tenantDir(tenants.root, storeId), "store", DATABASE_FILE);
      // A RETURN TO BEFORE A MERGE, A MERGE, OR THE FILE AS IT IS. The store stays shut from here to the rename, so
      // what the child reads is what is there; everything up to the rename is in scratch.
      const before = what.staged === null ? beforeOf(tenant, this.now()) : null;
      if (what.staged === null && before === null) return refuse(409, MOVE_IN_WORDS.noWayBack);
      const holds = this.holdsMemories(storeId);
      const apart = what.staged !== null && holds ? this.keepApart(personId, storeId, what.how ?? {}) : null;
      if (apart !== null) return apart;
      if (what.staged === null || holds) {
        at.stage = "merge";
        if (ahead !== null && (ahead.mergedAt !== (before?.mergedAt ?? null) || !(await asItWas(what.scratch, db)))) {
          dropTry(what.scratch);
          return "again";
        }
        const put = ahead?.put ?? (await this.putTogether(personId, storeId, what, before, false));
        if (!put.ok) return this.notTogether(personId, storeId, put);
        merge = put;
        const dir = join(what.scratch, "merged");
        next = { db: join(dir, DATABASE_FILE), dir, memories: put.memories, bytes: put.bytes };
      } else {
        // Made ahead for a store that held something, and it is empty now.
        if (ahead !== null) {
          dropTry(what.scratch);
          return "again";
        }
        next = what.staged;
      }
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
      // The one it replaces stays a day under another name. If it can't be kept, nothing is swapped.
      const kept = beforeOf(tenant, this.now());
      const earlier = kept !== null;
      if (kept !== null) ({ short, whole } = kept);
      if (merge !== null && what.staged !== null) keepFirst(tenant, db, this.now(), merge.firstHold, what.scratch);
      swapIn(tenants.root, storeId, next);
      swapped = true;
      if (merge !== null && what.staged !== null && earlier) {
        try {
          keepOn(tenant, what.scratch, this.now());
        } catch (err) {
          // The two are one already, and the first copy stands as it was.
          this.event("store.import.failed", storeId, `stage=keep-on error=${errorClass(err)}`);
          keepWhole(tenant, this.now());
        }
      }
      if (what.staged === null) dropBefore(tenant);
      // An erase the file brought with it: its words aren't kept in the copy either.
      else if (merge !== null) dropCopyOfErased(tenant, this.now());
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
    const cards = what.staged?.cards ?? 0;
    const cardFacts = what.staged?.cardFacts ?? 0;
    accounts.audit(personId, storeId, "store.imported", `${String(next.memories)} memories, ${String(next.bytes)} bytes${cards > 0 ? `, ${String(cards)} person cards left behind` : ""}${merge === null ? "" : what.staged === null ? ", back to before the merge" : `, merged: ${String(merge.added)} added, ${String(merge.joined)} in both, ${String(merge.aside)} not placed, ${String(merge.stayed)} stayed, ${String(merge.links)} links not brought, ${String(merge.clashes)} to look at`}`);
    this.tell("store.imported", storeId);
    // Opened once now, so the first call finds it open (its index was built in staging).
    // If the open below throws, the answer falls back to the staged count (`type = memory` rows, starter notes in).
    let memories = next.memories;
    try {
      // The home's count (MV1, `today.ts#homeCount`): the number the home says next ("Claude remembers N things"),
      // so the two agree. Starter notes apart, people and project cards in, the journal out.
      // A delete made on the computer comes with its memory, still waiting: nobody else tells the timer that erases it.
      memories = await tenants.withTenant(storeId, this.tenantOf(personId), (t, server) =>
        t.serial(async () => {
          const due = nextHoldAt(server.counterpart.store);
          if (due !== null) accounts.noteRemovalDue(storeId, due);
          return homeCount(server.counterpart.store);
        }),
      );
    } catch {
      // The next call opens it. Whether a delete waits in it isn't known, so the timer looks.
      accounts.noteRemovalDue(storeId, this.now());
    }
    const words = merge === null ? {} : { words: what.staged === null ? MOVE_IN_WORDS.unmerged(merge.aside + short, whole) : MOVE_IN_WORDS.merged(memories, merge.added, merge.joined, merge.aside, cards, merge.alsoEarlier, this.before(storeId) !== null, merge.links) };
    return { ok: true, memories, ...(cards > 0 ? { cards } : {}), ...(cardFacts > 0 ? { cardFacts } : {}), ...words };
  }

  /** Until when this person's last merge can be taken back, or null. */
  wayBack(personId: string): number | null {
    const storeId = this.opts.accounts.person(personId)?.storeId ?? null;
    return storeId === null ? null : (beforeOf(tenantDir(this.opts.tenants.root, storeId), this.now())?.until ?? null);
  }

  /** THE WAY BACK (`move-in-merge.ts`): the online memory as it was before the merge, with what was said and deleted since. Never throws. */
  async undo(personId: string): Promise<MoveInResult> {
    if (this.busy) return refuse(429, MOVE_IN_WORDS.busy);
    this.busy = true;
    const at: { stage: MoveInStage } = { stage: "precheck" };
    let scratch: string | null = null;
    let storeId: string | null = null;
    try {
      const ready = this.ready(personId);
      if ("ok" in ready) return ready;
      storeId = ready.storeId;
      if (this.freeBytes() < 5 * this.quotaOf(storeId)) return refuse(507, MOVE_IN_WORDS.noRoom);
      const scratchRoot = join(this.opts.dataRoot, "scratch");
      mkdirSync(scratchRoot, { recursive: true, mode: 0o700 });
      scratch = mkdtempSync(join(scratchRoot, "import-"));
      return await this.swap(personId, storeId, { staged: null, scratch }, at);
    } catch (err) {
      return this.failed(personId, storeId, at.stage, err);
    } finally {
      if (scratch !== null) rmSync(scratch, { recursive: true, force: true });
      this.busy = false;
    }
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
