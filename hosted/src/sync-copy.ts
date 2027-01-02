/**
 * THE ONLINE MEMORY IS A COPY TOO. What a person's AI does online is queued in
 * their store by the same doors as on a computer (`Store#withAction`), and has
 * to enter the log; what their computers send has to be applied here. A
 * computer does both over HTTPS. The online memory has the log in its own file,
 * so it does them in place:
 *
 *   drain     its queue into the log, one page a transaction: an entry is in
 *             the log and marked sent, or neither
 *   catch up  the log from its own cursor through `applyIncoming`
 *
 * WHEN: at the end of every turn in a store's queue (`Tenants`, `afterTurn`),
 * whichever door the turn was for, and a drain before each sync route reads or
 * adds, so the log never lacks what was done online before it.
 *
 * NOTHING HERE CAN FAIL THE CALL IT FOLLOWS. Entries a computer sent are in the
 * log by then and their receipts stand; what couldn't be applied is tried again
 * at the next turn, from the same cursor.
 *
 * A STORE WHOSE ACCOUNT HAS NO LOG is left exactly as it was: one read.
 */
import { existsSync } from "node:fs";
import { dirname } from "node:path";

import { nextHoldAt } from "../../src/core/removal-hold.js";
import { markWakeBehind } from "../../src/core/self/behind.js";
import { applyIncoming, retryAside } from "../../src/core/sync/apply.js";
import { finishDeletes, settleDeletes } from "../../src/core/sync/deletes.js";
import { nightsAfter, nightsBefore } from "../../src/core/sync/nights.js";
import { queueingRows } from "../../src/core/sync/merge/queue.js";
import { endCarried } from "../../src/core/sync/handlers/handoffs.js";
import { noteSent } from "../../src/core/sync/handlers/order.js";
import { MAX_BATCH } from "../../src/core/sync/wire.js";
import { paths } from "../../src/core/store/paths.js";
import { STATE } from "../../src/core/sync/tables.js";
import type { Store } from "../../src/core/store/index.js";
import type { AnyAction } from "../../src/core/sync/types.js";
import { DELETE_KEY } from "../../src/core/sync/delete-state.js";
import { BOUNDS, type Bounds, emptyBeside, overwrite, rebuild, roundOf } from "./clear-file.js";
import { beforeOf, dropBefore } from "./move-in-merge.js";
import { openReadOnly } from "./signups.js";
import { FILL_KEY, RECLAIM_KEY, StoreLog } from "./sync-log.js";

/** In `sync_state`: rows of the online memory that could not be made into entries, by id, each with its reason's code. */
export const LEFT_KEY = "log.left";

/** How long a reclaim that failed waits before it is tried again. */
const RECLAIM_RETRY_MS = 10 * 60 * 1000;

/** Other stores' calls run between two pages: every one of them shares this process's one thread. */
const breathe = (): Promise<void> => new Promise((r) => setImmediate(r));

/**
 * HOW MUCH TEXT TO ONE STEP, MAX_BATCH entries at most and always one. A step is
 * one transaction that nobody else gets into: about a tenth of a second here,
 * since applying is mostly the search index, and taking into the log a copy.
 * By size and not by the clock: on a slow machine what each step costs in any
 * case would count as the entries' own, and the steps would shrink to nothing.
 */
const APPLY_BYTES = 64 * 1024;
const TAKE_BYTES = 1024 * 1024;

/** How many from the front of these sizes fit. */
function fitting(sizes: readonly { readonly bytes: number }[]): number {
  let bytes = 0;
  const over = sizes.findIndex((x, i) => (bytes += x.bytes) > TAKE_BYTES && i > 0);
  return over === -1 ? sizes.length : over;
}

/** Everything this store has done into its log. Inside the store's turn. */
export async function drain(store: Store): Promise<void> {
  while (await sendSome(store)) await breathe();
}

/**
 * FOR A COMPUTER THAT READS FROM BEFORE WHAT WAS EMPTIED (`StoreLog#emptyOld`):
 * everything this memory holds into the log again, and what it was sent and
 * can't apply yet, which no row says. Cut short, the next turn goes on.
 */
export async function sendAgain(store: Store): Promise<void> {
  const log = new StoreLog(store);
  // What waits first, and that the rows are owed last: cut short before that, it is all done again, and what is there already stays once.
  for (let after = 0; ; ) {
    const some = store.syncStep((t) => {
      const next = "FROM sync_aside WHERE blanked_at IS NULL AND rowid > ? ORDER BY rowid LIMIT ?";
      const n = fitting(t.db.all<{ bytes: number }>(`SELECT LENGTH(CAST(action AS BLOB)) AS bytes ${next}`, after, MAX_BATCH));
      const rows = t.db.all<{ n: number; action: string }>(`SELECT rowid AS n, action ${next}`, after, n);
      for (const { action } of rows) log.take(t, parsed(action), store.now());
      return rows;
    });
    if (some.length === 0) break;
    after = some[some.length - 1]!.n;
    await breathe();
  }
  store.syncStep((t) => log.rowsFromHere(t));
  await drain(store);
}

/** One page of the queue into the log. True: there is more. */
async function sendSome(store: Store): Promise<boolean> {
  const log = new StoreLog(store);
  if (!log.started()) return false;
  const fill = store.syncRead((t) => t.get(FILL_KEY));
  if (typeof fill === "string") {
    // What the memory held before its log began, or before the log was emptied. Marked done only after: cut short, it runs again, and makes the same ids.
    const steps = queueingRows(store, fill === "again" ? { again: true, outOfRecall: true } : {});
    let step = steps.next();
    for (; step.done !== true; step = steps.next()) await breathe();
    const { left } = step.value;
    store.syncStep((t) => {
      log.freshIds(t);
      t.set(FILL_KEY, null);
      t.set(LEFT_KEY, left.length === 0 ? null : JSON.stringify(left));
    });
  }
  const rows = store.syncRead((t) => t.unsent(fitting(t.db.all<{ bytes: number }>("SELECT LENGTH(CAST(action AS BLOB)) AS bytes FROM sync_queue WHERE state = 'queued' ORDER BY n LIMIT ?", MAX_BATCH)))) ?? [];
  if (rows.length === 0) return false;
  store.syncStep((t) => {
    for (const row of rows) {
      // It reached the account when it was done here, not when this turn came round: an undo made in time stays in time.
      const action = parsed(row.action);
      const got = log.take(t, action, row.queued_at);
      if (got.state === "refused") {
        t.markRefused(row.action_id, got.reason, store.now());
        continue;
      }
      // An entry from before it may still be unread here, after a turn that failed: it must not stand over this one.
      if (action !== null) noteSent(t, action as AnyAction, got.seq);
      t.markSent(row.action_id, row.rev, got.seq, store.now());
    }
  });
  return true;
}

/** What the log has and this store hasn't read yet, applied. Inside the store's turn. */
async function catchUp(store: Store): Promise<void> {
  const log = new StoreLog(store);
  for (;;) {
    const at = store.syncRead((t) => ({ log: t.log() ?? "", cursor: t.cursor() }));
    if (at === null) return;
    const page = log.readPage(at.log, at.cursor, MAX_BATCH, APPLY_BYTES);
    if (!page.ok || page.entries.length === 0) return;
    const did = applyIncoming(store, page);
    // The next wake online should know it too: the refresh that follows a turn goes by this mark (`Tenants`).
    if (did.ok && (did.counts.applied > 0 || did.landed.length > 0)) markWakeBehind(store, "memory");
    // Many waited for the same thing: they land some hundreds at a time.
    if (did.ok && did.more === true) do await breathe(); while (retryAside(store).length > 0);
    if (!did.ok || !page.more) return;
    await breathe();
  }
}

/** Stores whose set-aside entries this process has tried again since they opened. */
const retried = new WeakSet<Store>();

/** After a turn's end that failed, this store gets a turn of its own this much later, whoever comes (`app.ts`). */
export const SETTLE_RETRY_MS = 10 * 60 * 1000;

/**
 * The whole turn's end. Throws what a disk or a lock throws, for the caller to
 * report, once the parts that don't need each other have all had their go: what
 * can't be applied doesn't keep old words in the log. Answers when this store next needs a turn of its own, or null: for a
 * delete a computer sent, which passed no chat here, so nobody has told the timer
 * that erases; to empty entries whose words have been in the log long enough;
 * or to clear pages that couldn't be yet.
 */
export async function settle(store: Store, bounds: Bounds = BOUNDS): Promise<number | null> {
  const log = new StoreLog(store);
  if (!log.started()) return null;
  const failed: unknown[] = [];
  const go = async (part: () => unknown): Promise<void> => {
    try {
      await part();
    } catch (err) {
      failed.push(err);
    }
  };
  const due: (number | null)[] = [];
  await go(() => exchange(store, log));
  await go(() => dropCopyOfErased(store));
  await go(() => due.push(nextHoldAt(store)));
  await go(() => {
    if (store.syncRead((t) => t.db.get("SELECT 1 FROM sync_aside WHERE state = 'carried' LIMIT 1")) === undefined) return;
    const { ended, next } = endCarried(store);
    if (ended > 0) store.syncStep((t) => t.set(RECLAIM_KEY, "1"));
    due.push(next);
  });
  await go(async () => due.push(await log.emptyOld(breathe)));
  await go(async () => due.push(await reclaim(store, bounds)));
  if (failed.length > 0) throw failed[0];
  const at = due.filter((x) => x !== null);
  return at.length === 0 ? null : Math.min(...at);
}

/** What was done here into the log, what the log has into here, and the deletes and the night that wait for either. */
async function exchange(store: Store, log: StoreLog): Promise<void> {
  if (!retried.has(store)) {
    retried.add(store);
    // After a deploy: what the build before couldn't apply.
    retryAside(store);
  }
  await nightsBefore(store, log);
  await drain(store);
  await catchUp(store);
  // Undos made online, now that the account has answered; then what only a word with the log finishes.
  settleDeletes(store);
  await finishDeletes(store, log);
  // What either of those, or an entry that came in, had to tell the others.
  await drain(store);
  if (await nightsAfter(store, log)) {
    await drain(store);
    await catchUp(store);
  }
}

/** Has the store in this file a log? Asked of the file, read-only, so a store without one is not opened for it. */
export function hasLog(database: string): boolean {
  if (!existsSync(database)) return false;
  const db = openReadOnly(database, false);
  try {
    return (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'sync_state'").all() as unknown[]).length > 0 && (db.prepare("SELECT 1 FROM sync_state WHERE key = ?").all(STATE.LOG_IDENTITY) as unknown[]).length > 0;
  } finally {
    db.close();
  }
}

/**
 * THE OPERATOR'S: every word out of the log now (`main.ts sync-empty`). `in use`: it is done, but another process had the
 * store, so the file's freed pages still hold them; once more clears those. `unread`: entries the online memory was sent
 * and hasn't read yet are still whole, since nothing else here has what they say. `backups read it`: the store's file is
 * clear, and the write-ahead file beside it isn't yet (`reclaim`).
 */
export async function emptyLog(store: Store): Promise<"done" | "in use" | "backups read it" | "unread"> {
  const log = new StoreLog(store);
  await log.emptyOld(breathe, { all: true });
  if ((await reclaim(store, BOUNDS, true)) !== null) return store.syncRead((t) => t.get(RECLAIM_KEY)) === undefined ? "backups read it" : "in use";
  return log.withWords() === 0 ? "done" : "unread";
}

/** One more look for a store `emptyLog` said `backups read it` of; it takes two that find the same, `LOOK_APART_MS` apart. Is it clear now? */
export const clearBeside = async (store: Store): Promise<boolean> => (await reclaim(store, BOUNDS, true)) === null;

/** How far each store's removals had been looked at. */
const looked = new WeakMap<Store, number>();

/**
 * THE COPY FROM BEFORE A MERGE (`move-in-merge.ts`) never outlives the words of
 * an erased memory. It knows of the deletes that were waiting when it was made;
 * a computer can send one that began long before, or an erase with no wait. So
 * once a memory it holds is erased here, the copy goes, and the way back with it.
 * So does a copy that can't be read: nobody can say what is in it, and no undo
 * could use it.
 */
function dropCopyOfErased(store: Store): void {
  const tenant = dirname(store.dir);
  const before = beforeOf(tenant, Date.now());
  const seq = store.removalSeq();
  if (before === null || looked.get(store) === seq) return;
  const erased = store.deniedIds().filter((id) => store.isErased(id));
  if (holdsAny(before.db, erased)) dropBefore(tenant);
  looked.set(store, seq);
}

/** Does this copy still have one of these memories? One that can't be read counts as having them. */
function holdsAny(database: string, ids: readonly string[]): boolean {
  let copy: ReturnType<typeof openReadOnly> | null = null;
  try {
    copy = openReadOnly(database, true);
    const row = copy.prepare("SELECT 1 FROM memories WHERE id = ? AND body <> ''");
    return ids.some((id) => (row.all(id) as unknown[]).length > 0);
  } catch {
    return true;
  } finally {
    copy?.close();
  }
}

/** Words were taken out: by the log here, or by a delete's own side (`deletes.ts`). */
const RECLAIM_KEYS = [RECLAIM_KEY, DELETE_KEY.RECLAIM] as const;
/**
 * In `sync_state`: the write-ahead file still holds what left the rows. The round it was in when they left (`clear-file.ts`),
 * and when the next look is due. Written only after a rebuild or a fault: a commit can begin another round.
 */
export const FOLD_KEY = "log.fold";
/** Two looks that find one round are this far apart before anything is written over: a backup may be copying the last one (NOTES). */
export const LOOK_APART_MS = 60 * 1000;
/** After an overwrite that couldn't be done: too much at once, or a fault such as a full disk. */
export const LOOK_REST_MS = 6 * 60 * 60 * 1000;
/** What the last look found, by database file. In memory: after a restart it takes one look more. */
const lastLook = new Map<string, { readonly round: string; readonly at: number }>();
/** Not before this moment. After one that took a second, the next waits fifty. */
const reclaimAfter = new WeakMap<Store, number>();
const RECLAIM_REST = 50;

/**
 * ERASED WORDS LEAVE THE FILES, not only the rows (store CONTRACT G17; the
 * console's removal does the same for its own): `clear-file.ts` has the how,
 * `hosted/CONTRACT.md` 52 says when they are gone from each place.
 *
 * The rebuild rewrites the whole file, and the backup sends all of it, so one
 * store's come spaced by what the last one took. Null: nothing left to clear.
 * Otherwise when to try again. `now`: a look isn't put off.
 */
async function reclaim(store: Store, bounds: Bounds, now = false): Promise<number | null> {
  const asked = store.syncRead((t) => ({ file: RECLAIM_KEYS.some((k) => t.get(k) !== undefined), beside: t.get(FOLD_KEY) }));
  if (asked === null) return null;
  if (!asked.file) return asked.beside === undefined ? null : await look(store, asked.beside, bounds, now);
  const began = store.now();
  const notBefore = reclaimAfter.get(store) ?? 0;
  if (began < notBefore) return notBefore;
  const from = performance.now();
  reclaimAfter.set(store, began + RECLAIM_RETRY_MS);
  const database = paths.operational(store.dir);
  const got = await rebuild(database);
  // The store's own worker was writing: a busy moment, not a fault.
  if (got.is === "busy") return began + RECLAIM_RETRY_MS;
  lastLook.delete(database);
  const next = got.is === "clear" ? null : store.now() + LOOK_APART_MS;
  store.syncStep((t) => {
    RECLAIM_KEYS.forEach((k) => t.set(k, null));
    t.set(FOLD_KEY, got.is === "clear" ? null : `${got.round} ${String(next)}`);
  });
  reclaimAfter.set(store, store.now() + RECLAIM_REST * Math.ceil(performance.now() - from));
  return next;
}

/** One look at the write-ahead file, and the overwriting once it is time. When to look again, or null: the words are gone. */
async function look(store: Store, kept: string, bounds: Bounds, now: boolean): Promise<number | null> {
  const database = paths.operational(store.dir);
  const [was = "", notBefore = "0"] = kept.split(" ");
  const before = lastLook.get(database);
  const at = store.now();
  const due = before === undefined ? Number(notBefore) : before.at + LOOK_APART_MS;
  if (!now && at < due) return due;
  const round = roundOf(database);
  // Nobody reads along: then it is empty, and that is all there is to do.
  if (round === null || (await emptyBeside(database))) return gone(store, database);
  // `was`: still the round they were written in, whose every frame is in use.
  if (round === was || before?.round !== round || at - before.at < LOOK_APART_MS) {
    // A look that came early (`now`) doesn't make the next one wait longer.
    if (before?.round !== round) lastLook.set(database, { round, at });
    return at + LOOK_APART_MS;
  }
  let fault: unknown;
  try {
    const got = await overwrite(database, round, bounds);
    if (got.is === "clear") return gone(store, database);
    if (got.is === "busy") {
      lastLook.set(database, { round, at });
      return at + LOOK_APART_MS;
    }
    fault = new Error(`clearing a store's write-ahead file: ${got.is === "failed" ? got.code : "more than is done at once"}`);
  } catch (err) {
    fault = err;
  }
  // Said once, and then not before a while: the lock isn't taken for nothing at every look.
  lastLook.delete(database);
  store.syncStep((t) => t.set(FOLD_KEY, `${was} ${String(at + LOOK_REST_MS)}`));
  throw fault;
}

/** This is the small commit that goes after the large write that was taken back, too. */
function gone(store: Store, database: string): null {
  lastLook.delete(database);
  store.syncStep((t) => t.set(FOLD_KEY, null));
  return null;
}

function parsed(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}
