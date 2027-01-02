/**
 * WHAT A DELETE HAS TO REMEMBER ONCE SYNC IS ON (builder E, 2027-01-01): which
 * delete an undo is for, whether another computer can know of it, and what is
 * still to do on the account. Small reads and the drafts that tell of them;
 * `deletes.ts` has the work, `core/removal-hold.ts` the doors.
 *
 * ONE DELETE IS ONE INSTANT. Two people (or one, twice) can delete the same
 * memory on two computers before either hears: two holds, two instants, and an
 * undo is for the ones its author knew of. A memory stays deleted while one of
 * them has not been undone. Order of arrival then changes nothing.
 *
 * Kept in `sync_state`, ids and instants only:
 *
 *   delete.hold.<memory>   the action that told of this computer's own delete
 *   delete.undo.<memory>   an undo asked for here that the account hasn't taken yet
 *   delete.back.<memory>   erased here, and its undo was taken in time: to bring back
 *   delete.since.<memory>  a delete from another computer: when it got here, by this computer's clock
 *   row.cut.<memory>       its earlier wordings (`versions.seq`) that said an erased memory, never to be sent: numbers, or `whole`
 *   delete.blank.<entry>   an entry of my page that said an erased memory's words, to empty once the page is written anew
 *   delete.said.<memory>   deleted here: the ids its answer named as saying it too, so what comes later is told (ids)
 *   delete.reclaim         words were taken out of this file by no removal of its own: the sweep folds it
 */
import { newActionId } from "./record.js";
import { STATE, blankWords, readJson } from "./tables.js";
import { REMOVAL_HOLD_MS } from "../store/index.js";
import type { Store } from "../store/index.js";
import type { QueueRow, SyncTables } from "./tables.js";
import type { ActionDraft, ActionId, Instant, Ref } from "./types.js";

export const DELETE_KEY = { HOLD: "delete.hold.", UNDO: "delete.undo.", BACK: "delete.back.", CUT: "row.cut.", SINCE: "delete.since.", SAID: "delete.said.", BLANK: "delete.blank.", RECLAIM: "delete.reclaim" } as const;

/** `delete.reclaim` says this and the rounds, once the files were rewritten and only a `-wal` is waited for (`cli/removal.ts#finishBeside`). */
export const SYNC_BESIDE = "beside ";

/** The fixed reasons a removal record gives (§16 G9: none of the memory's words, and no model-written why). */
export const HOLD_WHY = "asked in chat";
/** What a joined exact copy's hold records: the memory it went with, by id. */
export const WITH = `${HOLD_WHY}, with `;
/** What the hold records when the delete's answer gave no title: nothing later may give it either. Never starts as `WITH` does. */
export const UNNAMED = `${HOLD_WHY}, title not given`;
/** Ends the reason of a hold that came from another computer. */
export const ELSEWHERE = " (on another computer)";
/** The claim on a memory another computer erased: no undo, and the sweep takes it at once. */
export const ERASED_ELSEWHERE = "erased on another computer";
/** The reason the sweep's erase records: fixed words, none of the memory's (§16 G9). Only an erase that says this can meet an undo that was in time. */
export const HELD_ERASE_WHY = "asked in chat; erased when its 24-hour hold ran out";

/** A hold's reason as this computer's own would read. */
export const plainReason = (why: string): string => (why.endsWith(ELSEWHERE) ? why.slice(0, -ELSEWHERE.length) : why);

export interface Asks {
  /** The instants it was deleted at that nobody has undone. */
  readonly standing: readonly Instant[];
  readonly undone: ReadonlySet<Instant>;
}

/** Every delete this store knows of for one memory, and which were undone. */
export function asksOf(store: Store, id: Ref): Asks {
  const standing = new Set<Instant>();
  const undone = new Set<Instant>();
  for (const r of store.removalRecord(id)) {
    if (r.stage === "held") {
      standing.add(r.at);
      undone.delete(r.at);
    } else if (r.stage === "released" || r.stage === "restored") {
      for (const at of standing) undone.add(at);
      standing.clear();
    }
  }
  return { standing: [...standing].sort((a, b) => a - b), undone };
}

/**
 * THE 24 HOURS OF A DELETE FROM ANOTHER COMPUTER count from when it got here, never from that computer's clock: one that
 * is a day behind would have it erased everywhere at once, with no time to undo it. It buys nobody a second day: the
 * computer that asked erases by its own clock and says so, and the account by its own (`countsFrom`).
 */
export function heardAt(t: SyncTables, id: Ref, heldAt: Instant, at: Instant): void {
  const key = `${DELETE_KEY.SINCE}${id}`;
  const all = JSON.parse(t.get(key) ?? "{}") as Record<string, Instant>;
  t.set(key, JSON.stringify({ ...all, [String(heldAt)]: Math.min(at, all[String(heldAt)] ?? at) }));
}

/** From when a held memory's 24 hours run here: the earliest of the deletes of it that stand. */
export function countsFrom(store: Store, h: { readonly id: Ref; readonly at: Instant }): Instant {
  const json = store.syncRead((t) => t.get(`${DELETE_KEY.SINCE}${h.id}`)) ?? undefined;
  if (json === undefined) return h.at;
  const heard = JSON.parse(json) as Record<string, Instant>;
  const { standing } = asksOf(store, h.id);
  return standing.length === 0 ? h.at : Math.min(...standing.map((at) => heard[String(at)] ?? at));
}

const isOn = (store: Store): boolean => store.syncRead((t) => t.on()) === true;
export { isOn as syncIsOn };
/** Is this the online memory, with the log in its own file? */
export const onAccount = (store: Store): boolean => store.syncRead((t) => t.get(STATE.LOG_IDENTITY) !== undefined) === true;

const queued = (t: SyncTables, action: ActionId): QueueRow | undefined => t.db.get<QueueRow>("SELECT * FROM sync_queue WHERE action_id = ?", action);

/** Of an action of this computer's: still to send, taken, or refused. Undefined: it was never queued. */
export function sentState(t: SyncTables, action: ActionId): string | undefined {
  return queued(t, action)?.state;
}

/**
 * ON THE ACCOUNT ITSELF an undo needs no waiting for: the log is in this file. Asked as the log asks it: 24 hours from
 * when it took the delete. Null: this store isn't the account's. What the account erased is erased here, so `isHeld` has
 * answered for the rest.
 */
function accountSays(t: SyncTables, id: Ref, now: Instant): "in-time" | "late" | null {
  if (t.get(STATE.LOG_IDENTITY) === undefined) return null;
  const names = new Set([id, ...t.otherNames(id)]);
  const holds = t.db
    .all<{ received_at: number; action: string }>("SELECT received_at, action FROM sync_log WHERE kind = 'hold' AND received_at < ?", now - REMOVAL_HOLD_MS)
    .filter((r) => names.has((readJson(r.action)?.payload as { id?: string } | null | undefined)?.id ?? ""));
  return holds.length > 0 ? "late" : "in-time";
}

/**
 * CAN ANOTHER COMPUTER HAVE HEARD OF THIS DELETE? Only a delete whose entry
 * has provably not left is this computer's alone. Anything unsure is a yes: an
 * undo then waits for the account, and is never called done before it is.
 */
export function heardElsewhere(store: Store, id: Ref): boolean {
  const since = store.removalRecord(id).filter((r, _i, all) => r.stage === "held" && !all.some((x) => x.stage === "released" && x.seq > r.seq));
  return (
    store.syncRead((t) => {
      if (!t.on() || t.log() === null || t.staysHere(id)) return false;
      const account = accountSays(t, id, store.now());
      if (account !== null) return account === "late";
      if (since.some((r) => (r.reason ?? "").endsWith(ELSEWHERE))) return true;
      const own = t.get(`${DELETE_KEY.HOLD}${id}`);
      if (own === undefined) return true;
      const q = queued(t, own);
      return q === undefined || q.state !== "queued" || q.tries > 0 || q.tried_at !== null;
    }) === true
  );
}

/** What one memory is called on the person's computers: here first. */
export function namesOf(store: Store, id: Ref): Ref[] {
  return [id, ...(store.syncRead((t) => t.otherNames(id)) ?? [])];
}

/** Run what writes removal rows, and tell of every hold among them. With sync off: `write()`. */
export function tellingHolds(store: Store, write: () => void): void {
  let from = 0;
  store.withAction(
    () => {
      from = store.removalSeq();
      write();
    },
    () => holdDraftsSince(store, from),
  );
}

/** Everything one delete took, and its undo brings back: the memory, its copies, its card's facts, a handoff's earlier versions. */
export interface Undone {
  readonly id: Ref;
  readonly asks: readonly Instant[];
}

/**
 * TAKE BACK A DELETE THAT NEVER LEFT: its entries stay in the queue, never to be sent. The undo is sent all the same, in
 * case one was being read for sending at that moment; on its own it changes nothing anywhere.
 */
export function neverSay(t: SyncTables, undone: readonly Undone[], at: Instant): void {
  for (const u of undone) {
    const own = t.get(`${DELETE_KEY.HOLD}${u.id}`);
    if (own !== undefined && sentState(t, own) === "queued") t.markRefused(own, "undone", at);
    t.set(`${DELETE_KEY.HOLD}${u.id}`, null);
  }
}

/** One `hold` per row written since `from`, each under an id the store keeps. Inside a write. */
export function holdDraftsSince(store: Store, from: number): ActionDraft[] {
  return store
    .removalRecord()
    .filter((r) => r.seq > from && r.stage === "held")
    .flatMap((r) => {
      const why = plainReason(r.reason ?? "");
      const main = why.startsWith(WITH) ? why.slice(WITH.length) : null;
      return namesOf(store, r.memory_id).map((name, i): ActionDraft => {
        const id = newActionId();
        // The first delete's, while one stands: the later ones say nothing about who heard of that.
        if (i === 0 && asksOf(store, r.memory_id).standing.length === 1) store.syncStep((t) => t.set(`${DELETE_KEY.HOLD}${r.memory_id}`, id));
        return { kind: "hold", id, at: r.at, payload: { id: name, heldAt: r.at, with: i === 0 ? main : r.memory_id, unnamed: why === UNNAMED } };
      });
    });
}

/**
 * The `erase` entries for one memory: one for each delete of it that stands, or one that says no delete (`heldAt` null)
 * and always counts. `of`: whose deletes, for a handoff's earlier version, which goes with the handoff and has none.
 */
export function eraseDrafts(store: Store, id: Ref, over: "its-deletes" | "always", of: Ref = id): ActionDraft[] {
  const { standing } = asksOf(store, of);
  const asks: readonly (Instant | null)[] = over === "always" || standing.length === 0 ? [null] : standing;
  return namesOf(store, id).flatMap((name) => asks.map((heldAt): ActionDraft => ({ kind: "erase", payload: { id: name, heldAt } })));
}

/** The `release` entries: one for each delete undone, under every name it has. */
export function releaseDrafts(store: Store, id: Ref, asks: readonly Instant[], at?: Instant): Extract<ActionDraft, { kind: "release" }>[] {
  return namesOf(store, id).flatMap((name) => asks.map((heldAt) => ({ kind: "release" as const, id: newActionId(), ...(at === undefined ? {} : { at }), payload: { id: name, heldAt } })));
}

/** Take the words of these out of what is kept here to send or set aside. An `erase` does the same on the account. Inside a write. */
export function forgetWords(t: SyncTables, ids: readonly Ref[], at: Instant): void {
  for (const r of ids) {
    blankWords(t.db, r, at);
    t.set(`${DELETE_KEY.SINCE}${r}`, null);
    t.set(`${DELETE_KEY.CUT}${r}`, null);
  }
}

/** In a `row.cut` key: all of it, an earlier handoff kept as a row of its own. */
const WHOLE = "whole";

/** Of a memory's row that said an erased one: what is not to be sent when it is told of again from the beginning. */
export function cutFrom(t: SyncTables, id: Ref): { readonly whole: boolean; readonly versions: ReadonlySet<number> } | null {
  const was = t.get(`${DELETE_KEY.CUT}${id}`);
  if (was === undefined) return null;
  const all = was.split(" ");
  return { whole: all.includes(WHOLE), versions: new Set(all.filter((x) => x !== WHOLE).map(Number)) };
}

export function cut(t: SyncTables, id: Ref, what: number | "whole"): void {
  const key = `${DELETE_KEY.CUT}${id}`;
  t.set(key, [...new Set([...(t.get(key)?.split(" ") ?? []), String(what)])].join(" "));
}

/** Every key that starts so, without its beginning. */
export function keysUnder(t: SyncTables, prefix: string): { ref: Ref; value: string }[] {
  return t.db
    .all<{ key: string; value: string }>("SELECT key, value FROM sync_state WHERE substr(key, 1, ?) = ? ORDER BY key", prefix.length, prefix)
    .map((r) => ({ ref: r.key.slice(prefix.length), value: r.value }));
}
