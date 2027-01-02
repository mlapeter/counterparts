/**
 * WHAT A DELETE HAS TO REMEMBER ONCE SYNC IS ON (builder E, 2027-01-01): which
 * delete an undo is for, whether another computer can know of it, and what is
 * still to do on the account. Small reads and the drafts that tell of them;
 * `deletes.ts` has the work, `core/removal-hold.ts` the doors.
 *
 * ONE DELETE, ONE NAME: the memory it was asked for, and its moment. What it
 * caused (a copy, a fact on a card, what a night made of it, on any computer)
 * is held for the same moment and says which memory it went with, so what is
 * done to a delete is done to everything of that name, and to nothing else.
 * A memory deleted twice has two; an undo is for the ones that stood when it
 * was asked, and the memory stays deleted while one of them has not been
 * undone. Order of arrival then changes nothing. The moment's last three digits
 * are the computer's (`momentFor`), so two computers don't give one name.
 *
 * Kept in `sync_state`, ids and instants only:
 *
 *   delete.hold.<memory>   for each delete of it told from here, by its moment: the action that told
 *   delete.undid.<memory>  its undo was answered here as done, and when: a delete not heard of by then is news
 *   delete.round           when the last two rounds began, for knowing what was read by then
 *   delete.undo.<memory>   an undo asked for here that the account hasn't taken yet
 *   delete.back.<memory>   erased here, and its undo was taken in time: to bring back
 *   delete.since.<memory>  a delete from another computer: when it got here, by this computer's clock
 *   row.cut.<memory>       its earlier wordings (`versions.seq`) that said an erased memory, never to be sent: numbers, or `whole`;
 *                          `@` and a moment: the wording that stood when that was erased, written at that moment
 *   delete.blank.<entry>   an entry of my page that said an erased memory's words, to empty once the page is written anew
 *   delete.said.<memory>   deleted here: the ids its answer named as saying it too, so what comes later is told (ids)
 *   delete.left.<memory>   the rows were read while it was on a delete, and left it out: read again once it is back
 *   delete.after.<memory>  what waited to be sent and still said it when its erase was heard of: emptied, and sent as it stands after that erase
 *   delete.reclaim         words were taken out of this file by no removal of its own: the sweep folds it
 */
import { correctedOrChanged } from "../store/joined-copies.js";
import { DELETE_KEY, asNamed, asSaid, keysUnder, onAccount } from "./delete-keys.js";
import { MADE_OF_KEPT, MADE_OF_ONLY_HERE, ONLY_HERE, madeFromAll } from "./made-from.js";
import { firstOf, forgetStands, nameInTrail } from "./named.js";
import { newActionId } from "./record.js";
import { namedInHold } from "./page-named.js";
import { tagsOf } from "./handlers/order.js";
import { STATE, blankWords, readJson } from "./tables.js";
import { REMOVAL_HOLD_MS, earlierHandoffOf } from "../store/index.js";
import type { Store } from "../store/index.js";
import type { QueueRow, SyncTables } from "./tables.js";
import type { ActionDraft, ActionId, AnyAction, Instant, Ref } from "./types.js";

export { DELETE_KEY, keysUnder, onAccount };

/** `delete.reclaim` says this and the rounds, once the files were rewritten and only a `-wal` is waited for (`finishBeside`). */
export const SYNC_BESIDE = "beside ";

/** The fixed reasons a removal record gives (§16 G9: none of the memory's words, and no model-written why). */
export const HOLD_WHY = "asked in chat";
/** What a joined exact copy's hold records: the memory it went with, by id. */
export const WITH = `${HOLD_WHY}, with `;
/** What the hold records when the delete's answer gave no title: nothing later may give it either. Never starts as `WITH` does. */
export const UNNAMED = `${HOLD_WHY}, title not given`;
/**
 * HIDDEN BECAUSE IT SAYS NEARLY WHAT A DELETED MEMORY SAID, and nothing links the two (`likeness.ts`): with that memory's
 * id. No delete: it is never erased by itself and never told of. Its undo keeps it, a delete of it lets it go, and the
 * deleted one's undo brings it back too.
 */
export const LIKE = "hidden here: says nearly what was deleted with ";
/** Ends the reason of a hold that came from another computer. */
export const ELSEWHERE = " (on another computer)";
/** The claim on a memory another computer erased: no undo, and the sweep takes it at once. */
export const ERASED_ELSEWHERE = "erased on another computer";
/** The same, of one that names no delete: asked to go for good, and no undo brings it back. */
export const ELSEWHERE_FOR_GOOD = `${ERASED_ELSEWHERE}, for good`;
/** The claim, and the erase, of a memory on its 24 hours that the person asked to have gone now (the console). Whoever finishes it waits for nothing. */
export const ASKED_NOW = "erased for good at the console";
/** The reason the sweep's erase records: fixed words, none of the memory's (§16 G9). Only an erase that says this can meet an undo that was in time. */
export const HELD_ERASE_WHY = "asked in chat; erased when its 24-hour hold ran out";

/** `sync_local.why` of one that stays for that. */
export const LIKE_HERE = "like-a-deleted-memory";
/** The same, of one that was tried and never answered: the log may have it. */
export const LIKE_MAYBE = "like-a-deleted-memory-maybe-sent";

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

/** What each standing delete of it was caused by: the memory it went with, or null for one of its own. */
export function causedBy(store: Store, id: Ref): { readonly at: Instant; readonly main: Ref | null; readonly reason: string }[] {
  const why = new Map(store.removalRecord(id).filter((r) => r.stage === "held").map((r) => [r.at, r.reason ?? HOLD_WHY]));
  return asksOf(store, id).standing.map((at) => {
    const reason = why.get(at) ?? HOLD_WHY;
    const plain = plainReason(reason);
    return { at, reason, main: plain.startsWith(WITH) ? plain.slice(WITH.length) : null };
  });
}

/** The deleted memory this one is hidden for saying nearly the same as. Null: it isn't hidden, or is deleted itself. */
export function likeOf(store: Store, id: Ref): Ref | null {
  const all = store.holdState(id) === null ? [] : causedBy(store, id);
  const main = all[0]?.reason;
  return main !== undefined && all.every((c) => c.reason.startsWith(LIKE)) ? main.slice(LIKE.length) : null;
}

/** What is hidden here for saying nearly what this one did. */
export const likesOf = (store: Store, id: Ref): Ref[] => store.holds().map((h) => h.id).filter((x) => x !== id && likeOf(store, x) === id);

/** It stays on this computer, hidden: nothing that says it leaves any more. True: it was tried, and may be in the log. */
export function stayHidden(t: SyncTables, id: Ref, at: Instant): boolean {
  t.takeBack(id, at);
  const tried = t.db.all<{ action_id: ActionId }>("SELECT q.action_id FROM sync_queue q JOIN sync_refs r ON r.place = 'queue' AND r.action_id = q.action_id WHERE r.ref = ? AND r.how = 'words' AND q.state IN ('queued', 'night')", id);
  t.keepHere(id, tried.length > 0 ? LIKE_MAYBE : LIKE_HERE, at);
  for (const q of tried) t.markRefused(q.action_id, LIKE_HERE, at);
  if (tried.length > 0) blankWords(t.db, id, at);
  return tried.length > 0;
}

/** One that only its likeness kept on this computer may travel, with what was made from it: its rows are owed. */
export function letTravel(store: Store, ids: readonly Ref[]): void {
  if (!isOn(store)) return;
  store.syncStep((t) => {
    const kept = t.db.all<{ id: string; why: string }>("SELECT memory_id AS id, why FROM sync_local WHERE why IN (?, ?, ?)", LIKE_HERE, LIKE_MAYBE, MADE_OF_KEPT);
    const own = ids.filter((id) => kept.some((k) => k.id === id && k.why !== MADE_OF_KEPT));
    if (own.length === 0) return;
    for (const id of own) t.unkeep(id);
    // Asked afresh of each: it may have been made from something else that stays, too.
    for (const k of kept) {
      const row = k.why === MADE_OF_KEPT ? store.row(k.id) : undefined;
      if (row !== undefined && [...madeFromAll(store, row)].some((x) => own.includes(x))) t.unkeep(k.id);
    }
    if (t.get(STATE.ROWS_OWED) === undefined) t.set(STATE.ROWS_OWED, "new");
  });
}

/**
 * THE ROWS ARE READ, AND LEAVE OUT WHAT IS ON A DELETE: what was done to it while nothing was recorded (sync was off) is
 * in no entry, here or anywhere. Noted, so that an undo, whoever asks for it, has the rows read again (`leftOut`).
 */
export const noteLeft = (t: SyncTables, id: Ref): void => t.set(`${DELETE_KEY.LEFT}${id}`, "1");
export function noteLeftOut(store: Store): void {
  const held = store.holds().filter((h) => likeOf(store, h.id) === null);
  if (held.length > 0) store.syncStep((t) => held.forEach((h) => noteLeft(t, h.id)));
}

/** These are back: if the rows were read without them, they are owed again. On the account itself, which has no rounds, the caller sends them. */
export function leftOut(store: Store, ids: readonly Ref[]): Ref[] {
  if (!isOn(store)) return [];
  const of = ids.filter((id) => store.syncRead((t) => t.get(`${DELETE_KEY.LEFT}${id}`)) !== undefined);
  if (of.length > 0) store.syncStep((t) => {
    for (const id of of) for (const k of [DELETE_KEY.LEFT, DELETE_KEY.AFTER]) t.set(`${k}${id}`, null);
    if (!onAccount(store) && t.get(STATE.ROWS_OWED) === undefined) t.set(STATE.ROWS_OWED, "new");
  });
  return of;
}

/** One delete of a memory on the record. The earliest that stands stays last: a second delete buys no second day. */
export function addAsk(store: Store, id: Ref, at: Instant, reason: string, actor: string = "self"): void {
  const standing = causedBy(store, id);
  if (standing.some((s) => s.at === at)) return;
  store.appendRemovalRecord({ memoryId: id, stage: "held", actor, reason }, { at });
  const first = standing[0];
  if (first !== undefined && first.at < at) store.appendRemovalRecord({ memoryId: id, stage: "held", actor, reason: first.reason }, { at: first.at });
}

/** These deletes of it are undone, whether or not this store had heard of them; any other stands. Nothing is asked of a sweep: the caller has. */
export function dropAsks(store: Store, id: Ref, undone: Iterable<Instant>, actor: string = "self"): void {
  const gone = new Set(undone);
  const all = causedBy(store, id);
  for (const at of gone) if (!all.some((s) => s.at === at)) store.appendRemovalRecord({ memoryId: id, stage: "held", actor, reason: `${HOLD_WHY}${ELSEWHERE}` }, { at });
  store.appendRemovalRecord({ memoryId: id, stage: "released", actor, reason: HOLD_WHY });
  for (const s of all.filter((x) => !gone.has(x.at)).reverse()) store.appendRemovalRecord({ memoryId: id, stage: "held", actor, reason: s.reason }, { at: s.at });
}

/** Three digits that are this computer's, for the end of a moment. */
const digitsOf = (computer: string): number => [...computer].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 1000, 7);

/**
 * THE MOMENT THAT NAMES A NEW DELETE: now, to the second and up to one later, ending in this computer's digits. Never
 * one this store knows already, of this memory or another: a clock set back could give it twice, and two memories deleted
 * in one second would share a name. With sync off: now.
 */
export function momentFor(store: Store, id: Ref, now: Instant): Instant {
  const computer = isOn(store) ? store.syncRead((t) => t.computer()) : null;
  const taken = new Set((computer == null ? store.removalRecord(id) : store.removalRecord()).filter((r) => r.stage === "held").map((r) => r.at));
  const step = computer == null ? 1 : 1000;
  let at = computer == null ? now : now + ((digitsOf(computer) - (now % 1000) + 1000) % 1000);
  while (taken.has(at)) at += step;
  return at;
}

/** The actions that told of the deletes of a memory from here, by moment. */
const toldOf = (t: SyncTables, name: Ref): Record<string, ActionId> => JSON.parse(t.get(`${DELETE_KEY.HOLD}${name}`) ?? "{}") as Record<string, ActionId>;
function setTold(t: SyncTables, name: Ref, told: Record<string, ActionId>): void {
  t.set(`${DELETE_KEY.HOLD}${name}`, Object.keys(told).length === 0 ? null : JSON.stringify(told));
}

const isOn = (store: Store): boolean => store.syncRead((t) => t.on()) === true;
export { isOn as syncIsOn };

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
  const standing = causedBy(store, id);
  return (
    store.syncRead((t) => {
      if (!t.on() || t.log() === null || t.staysHere(id)) return false;
      const account = accountSays(t, id, store.now());
      if (account !== null) return account === "late";
      const told = toldOf(t, id);
      return standing.some((s) => {
        const own = told[String(s.at)];
        const q = own === undefined ? undefined : queued(t, own);
        return q === undefined || q.state !== "queued" || q.tries > 0 || q.tried_at !== null;
      });
    }) === true
  );
}

/** With sync off: did another computer, or the account, hear of a delete of this that stands? Only what is known to have left, or came from there. */
export function wasTold(store: Store, id: Ref): boolean {
  return (
    store.syncRead((t) => {
      const told = toldOf(t, id);
      return causedBy(store, id).some((s) => {
        if (s.reason.endsWith(ELSEWHERE)) return true;
        const q = holdEntry(t, id, s.at, told);
        return q !== undefined && (q.state === "sent" || q.tries > 0 || q.tried_at !== null);
      });
    }) === true
  );
}

/** The entry that told of this delete from here. Told by a first merge, it has the merge's id (`merge/rows.ts`). */
const holdEntry = (t: SyncTables, id: Ref, at: Instant, told: Record<string, ActionId>): QueueRow | undefined =>
  told[String(at)] === undefined ? t.db.get<QueueRow>("SELECT * FROM sync_queue WHERE kind = 'hold' AND instr(action_id, ?) > 0", `hold_${id}_${String(at)}`) : queued(t, told[String(at)] as ActionId);

/**
 * THE ACCOUNT TOOK AN UNDO OF THIS DELETE, sent from here or from another computer: then it has the memory, whoever
 * erases a copy of their own later. Noted by the delete's moment, since a sent entry keeps none of its payload.
 */
export function noteUndoTaken(t: SyncTables, called: Ref, heldAt: Instant, at: Instant): void {
  const id = t.here(called);
  const key = `${DELETE_KEY.TAKEN}${id}`;
  t.set(key, JSON.stringify([...new Set([...momentsOf(t.get(key)), heldAt])]));
  othersHaveIt(t, id, at, undefined, called);
  // They have it back by its own name.
  if (called === id) t.set(`${DELETE_KEY.CALLED}${id}`, null);
}

const momentsOf = (json: string | undefined): Instant[] => JSON.parse(json ?? "[]") as Instant[];

export const undoTaken = (t: SyncTables, id: Ref, heldAt: Instant): boolean => momentsOf(t.get(`${DELETE_KEY.TAKEN}${id}`)).includes(heldAt);

/**
 * It was marked as only here (`ONLY_HERE`), and the others have it: it is everybody's again, and what was done to it here
 * meanwhile is read from its rows. `seq`: of an entry with words about it, which shows that only where it came after the
 * erase (`ALONE`): one from before may have waited here. `called`: the name they have it by, which is another than ours
 * where the same was said again elsewhere and joined to this one here. Ours stays barred for all of them.
 */
export function othersHaveIt(t: SyncTables, id: Ref, at: Instant, seq?: number | null, called: Ref = id): void {
  if (t.whyHere(id) !== ONLY_HERE) return;
  const [log, erased] = (t.get(`${DELETE_KEY.ALONE}${id}`) ?? "").split(" ");
  if (seq !== undefined && (seq === null || (log === t.log() && seq <= Number(erased)))) return;
  t.unkeep(id);
  // What hung on it is asked afresh, as its rows are read: it may hang on another.
  for (const x of t.keptFor(MADE_OF_ONLY_HERE)) t.unkeep(x);
  t.set(`${DELETE_KEY.ALONE}${id}`, null);
  if (called !== id) t.set(`${DELETE_KEY.CALLED}${id}`, called);
  if (t.get(STATE.GAP_SINCE) === undefined) t.set(STATE.GAP_SINCE, String(at));
}

/** The name the others have it by, its own being erased there for good. Null: they know it by ours. */
export const calledElsewhere = (t: SyncTables, id: Ref): Ref | null => t.get(`${DELETE_KEY.CALLED}${id}`) ?? null;

const DELETES: ReadonlySet<string> = new Set(["hold", "release", "erase", "delete.found"]);
/** An entry as it goes out: with the name the others have for such a memory, wherever it is named. Deletes are told under every name as they are made (`namesOf`). */
export function asTheyCallIt(t: SyncTables, a: AnyAction): AnyAction {
  const all = DELETES.has(a.kind) || a.payload === null ? [] : keysUnder(t, DELETE_KEY.CALLED);
  if (all.length === 0) return a;
  const { id, ...rest } = a;
  const said = all.reduce((json, k) => json.replaceAll(JSON.stringify(k.ref), () => JSON.stringify(k.value)), JSON.stringify(rest));
  return { ...(JSON.parse(said) as AnyAction), id };
}

/** A dream or a reflection that went out from here, or came in: somebody else has it too, and an erase may name it to them (`eraseDrafts`). */
export function noteNightTold(t: SyncTables, a: AnyAction): void {
  const id = a.kind === "night" || a.kind === "reflection" ? (a.payload as { id?: unknown } | null)?.id : undefined;
  if (typeof id === "string") t.set(`${DELETE_KEY.NIGHT_TOLD}${id}`, "1");
}

/** `round.ts#ROUND.DONE_AT`, not imported: `core/` sits below it. A test pins them equal. */
export const ROUND_DONE = "round.doneAt";
/** A computer that can't reach the account keeps what was deleted, hidden, this long after its 24 hours at most: as long as the copy from before sync. */
export const ALONE_MS = 14 * 24 * 60 * 60 * 1000;

/** A round begins: what it reads is at least as new as this, once it is done. */
export function noteRound(store: Store): void {
  // The account itself has nobody to wait for.
  if (onAccount(store)) return;
  store.syncStep((t) => t.set(DELETE_KEY.ROUND, `${String(readUpTo(t) ?? 0)} ${String(store.now())}`));
}

/** The account's log was read to its end no earlier than this. */
function readUpTo(t: SyncTables): Instant | null {
  const [before, last] = (t.get(DELETE_KEY.ROUND) ?? "0 0").split(" ").map(Number) as [number, number];
  const at = last > 0 && Number(t.get(ROUND_DONE) ?? 0) >= last ? last : before;
  return at > 0 ? at : null;
}

/**
 * CAN AN UNDO STILL BE ON ITS WAY? The account takes one for 24 hours from when it took the delete, so a computer that
 * has read the log since then knows; one that hasn't may not erase, or what was made here alone could never come back.
 * It keeps the memory hidden until it has, or for `ALONE_MS`. Nothing to wait for: sync is off, this is the account
 * itself, or the delete never left.
 */
export function mayBeUndone(store: Store, h: { readonly id: Ref; readonly at: Instant }, now: Instant): boolean {
  if (!isOn(store) || onAccount(store) || !heardElsewhere(store, h.id)) return false;
  if (now >= countsFrom(store, h) + REMOVAL_HOLD_MS + ALONE_MS) return false;
  return (
    store.syncRead((t) => {
      const upTo = readUpTo(t);
      if (upTo === null) return true;
      const heard = JSON.parse(t.get(`${DELETE_KEY.SINCE}${h.id}`) ?? "{}") as Record<string, Instant>;
      const told = toldOf(t, h.id);
      return !asksOf(store, h.id).standing.some((at) => {
        const q = holdEntry(t, h.id, at, told);
        const from = heard[String(at)] ?? (q?.state === "sent" ? q.sent_at : q?.state === "refused" ? q.tried_at : null);
        return from !== null && from !== undefined && from + REMOVAL_HOLD_MS <= upTo;
      });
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
    t.set(`${DELETE_KEY.HOLD_SAID}${u.id}`, null);
    for (const name of [u.id, ...t.otherNames(u.id)]) {
      const told = toldOf(t, name);
      for (const ask of u.asks) {
        const own = told[String(ask)];
        if (own !== undefined && sentState(t, own) === "queued") t.markRefused(own, "undone", at);
        delete told[String(ask)];
      }
      setTold(t, name, told);
    }
  }
}

/** Of what an undo from another computer let go here: what this one had told the others of, which only it can take back. */
export function toldHere(store: Store, undone: readonly Undone[]): { readonly id: Ref; readonly heldAt: Instant }[] {
  return store.syncRead((t) => undone.flatMap((u) => [u.id, ...t.otherNames(u.id)].flatMap((name) => u.asks.filter((at) => toldOf(t, name)[String(at)] !== undefined).map((heldAt) => ({ id: name, heldAt }))))) ?? [];
}

/** One `hold` per delete written since `from`, each under an id the store keeps. Not one for `but`: whoever told of it did. Inside a write. */
export function holdDraftsSince(store: Store, from: number, but: Ref | null = null): ActionDraft[] {
  const all = store.removalRecord();
  return all
    // One put last again is no new delete (`addAsk`).
    .filter((r) => r.seq > from && r.stage === "held" && !all.some((x) => x.seq < r.seq && x.stage === "held" && x.memory_id === r.memory_id && x.at === r.at))
    .flatMap((r) => {
      const named = namedInHold(store, r.memory_id);
      return holdsOf(store, r, named).filter((d) => d.payload.id !== but).map((d): ActionDraft => {
        const id = newActionId();
        store.syncStep((t) => {
          setTold(t, d.payload.id, { ...toldOf(t, d.payload.id), [String(r.at)]: id });
          noteSaidInHold(t, r.memory_id, named);
        });
        return { ...d, id };
      });
    });
}
type HoldDraft = Extract<ActionDraft, { kind: "hold" }>;
/** A delete as it is told, once under every name of its memory. */
function holdsOf(store: Store, r: { readonly memory_id: Ref; readonly at: Instant; readonly reason: string | null }, named: ReturnType<typeof namedInHold>): HoldDraft[] {
  const why = plainReason(r.reason ?? "");
  if (why.startsWith(LIKE)) return [];
  const main = why.startsWith(WITH) ? why.slice(WITH.length) : null;
  return namesOf(store, r.memory_id).map((name, i): HoldDraft => ({ kind: "hold", at: r.at, payload: { id: name, heldAt: r.at, with: i === 0 ? main : r.memory_id, unnamed: why === UNNAMED, ...named } }));
}
const noteSaidInHold = (t: SyncTables, id: Ref, named: ReturnType<typeof namedInHold>): void => t.set(`${DELETE_KEY.HOLD_SAID}${id}`, asNamed(named).join(" ") || null);

/**
 * WHAT SAYS A DELETED MEMORY AND WAS WRITTEN AFTER ITS DELETE, a reason say, goes out while the others never had the
 * memory. So before a round sends, those deletes are told once more with the rows that say it now, by the same moment:
 * who has it adds the names, and the 24 hours go on from the first one. Nothing where no delete of this computer's is
 * open, nothing was queued since the last look, or nothing new says it.
 */
export function holdsNamingMore(store: Store): ActionDraft[] {
  const open = store.holds();
  const last = store.syncRead((t) => t.db.get<{ last: number | null }>("SELECT MAX(n) AS last FROM sync_queue"))?.last ?? null;
  if (open.length === 0 || last === null || store.syncRead((t) => t.get(DELETE_KEY.HOLDS_LOOKED)) === String(last)) return [];
  store.syncStep((t) => t.set(DELETE_KEY.HOLDS_LOOKED, String(last)));
  return open.flatMap(({ id }) => {
    const told = store.syncRead((t) => toldOf(t, id)) ?? {};
    const rows = store.removalRecord(id).filter((r) => r.stage === "held" && told[String(r.at)] !== undefined);
    const mine = asksOf(store, id).standing.flatMap((at) => rows.find((r) => r.at === at) ?? []);
    if (mine.length === 0) return [];
    const named = namedInHold(store, id);
    const was = store.syncRead((t) => t.get(`${DELETE_KEY.HOLD_SAID}${id}`))?.split(" ") ?? [];
    if (asNamed(named).every((x) => was.includes(x))) return [];
    store.syncStep((t) => noteSaidInHold(t, id, named));
    return mine.flatMap((r) => holdsOf(store, r, named));
  });
}

/**
 * The `erase` entries for one memory: one for each delete of it that stands, or one that says no delete (`heldAt` null)
 * and always counts. `of`: whose deletes, for a handoff's earlier version, which goes with the handoff and has none.
 * `named`: what else says it (`night-quotes.ts#rowsSaying`), for a computer that has nothing to find it by.
 */
export function eraseDrafts(store: Store, id: Ref, over: "its-deletes" | "always", of: Ref = id, named: readonly string[] = []): ActionDraft[] {
  const { standing } = asksOf(store, of);
  const asks: readonly (Instant | null)[] = over === "always" || standing.length === 0 ? [null] : standing;
  const left = store.syncRead((t) => settlesLeft(store, t, id)) ?? [];
  return [...namesOf(store, id).flatMap((name) => asks.map((heldAt): ActionDraft => ({ kind: "erase", payload: { id: name, heldAt, ...asSaid(named) } }))), ...left];
}

/**
 * WHAT AN ERASED MEMORY HAD CHANGED OR CORRECTED STAYS SO, on every computer
 * (2026-12-23 for one; 2027-01-01 for all). Its settle went empty with its
 * words, and a computer that was away never heard it: said again without the
 * reason, under its own name, it does there what it did here. Ids only. Asked once the memory is erased.
 */
export function settlesLeft(store: Store, tables: SyncTables, id: Ref): ActionDraft[] {
  return (store.contradictionsOf([id]).get(id) ?? []).flatMap((p): ActionDraft[] => {
    const other = p.a === id ? p.b : p.a;
    const s = store.contradictionSettles({ pairId: p.id }).find((x) => x.action === "settle" && x.undone === 0);
    if (s === undefined || s.how === null || p.state !== "settled" || p.via !== null || !correctedOrChanged(p, id) || store.isErased(other)) return [];
    return [{ kind: "settle", at: s.at, needs: [other], words: [], payload: { pair: p.id, a: p.a, b: p.b, how: s.how, holds: s.holds, over: s.over, actor: s.actor, why: null, archived: s.how === "corrected", first: firstOf(tables, nameInTrail(s)) } }];
  });
}

/** Whose deletes count for it: its own, or its handoff's for an earlier version of one. */
export function askedAs(store: Store, id: Ref): Ref {
  const row = store.row(id);
  return (row === undefined ? null : earlierHandoffOf(row)) ?? id;
}

/**
 * WHICH DELETES AN ERASED MEMORY'S ERASE WAS THE END OF. Null: of none, it was asked to go for good (the console), and
 * that counts always. One at the end of its 24 hours is the end of ITS deletes and no more: undone elsewhere in time,
 * which a computer that wasn't syncing can't know, it counts nowhere. None left: all of them were undone, so nothing is said.
 * A handoff's earlier version has none of its own, and goes by its handoff's.
 */
export function endsOf(store: Store, id: Ref): readonly Instant[] | null {
  if (store.removalRecord(id).filter((r) => r.stage === "dark").at(-1)?.reason?.startsWith(HELD_ERASE_WHY) !== true) return null;
  const { standing, undone } = asksOf(store, askedAs(store, id));
  return standing.length === 0 && undone.size === 0 ? null : standing;
}

/** The `release` entries: one for each delete undone, under every name it has. */
export function releaseDrafts(store: Store, id: Ref, asks: readonly Instant[], at?: Instant): Extract<ActionDraft, { kind: "release" }>[] {
  return namesOf(store, id).flatMap((name) => asks.map((heldAt) => ({ kind: "release" as const, id: newActionId(), ...(at === undefined ? {} : { at }), payload: { id: name, heldAt } })));
}

/**
 * WORDS LEFT A ROW THAT SYNC KEEPS, and are still in the files: whoever folds those reads this before it begins, and
 * clears it only if it stands as it was. Another erase may come in while they are folded, and its words are in none of
 * what was folded by then, so each says something new.
 */
export const owesFiles = (t: SyncTables): void => t.set(DELETE_KEY.RECLAIM, newActionId());

/** Take the words of these out of what is kept here to send or set aside. An `erase` does the same on the account. Inside a write. */
export function forgetWords(t: SyncTables, ids: readonly Ref[], at: Instant): void {
  for (const r of ids) {
    blankWords(t.db, r, at);
    // What it had changed or corrected while sync was off is in no entry, and stays so (`merge/rows.ts`, `settlesLeft`).
    if (t.get(`${DELETE_KEY.LEFT}${r}`) !== undefined && t.get(STATE.ROWS_OWED) === undefined && t.get(STATE.LOG_IDENTITY) === undefined && t.db.get("SELECT 1 FROM contradictions WHERE (a = ? OR b = ?) AND state = 'settled' AND via IS NULL", r, r) !== undefined) t.set(STATE.ROWS_OWED, "new");
    forgetStands(t, r);
    for (const k of [DELETE_KEY.SINCE, DELETE_KEY.UNDID, DELETE_KEY.LEFT, DELETE_KEY.HOLD_SAID]) t.set(`${k}${r}`, null);
    // Who was last with one of its tags: the tag is in the key.
    for (const k of keysUnder(t, tagsOf(r))) t.set(`${tagsOf(r)}${k.ref}`, null);
    t.set(`${DELETE_KEY.CUT}${r}`, null);
  }
}

export { TAKEN_OUT } from "../store/reasons.js";

/** In a `row.cut` key: all of it, an earlier handoff kept as a row of its own. */
const WHOLE = "whole";

/** Of a memory's row that said an erased one: what is not to be sent when it is told of again from the beginning. */
export function cutFrom(t: SyncTables, id: Ref): { readonly whole: boolean; readonly versions: ReadonlySet<number>; /** When the wording that still stood then was written. */ readonly at: ReadonlySet<Instant> } | null {
  const was = t.get(`${DELETE_KEY.CUT}${id}`);
  if (was === undefined) return null;
  const all = was.split(" ");
  const at = new Set(all.filter((x) => x.startsWith("@")).map((x) => Number(x.slice(1))));
  // It has become an earlier wording since.
  const since = at.size === 0 ? [] : t.db.all<{ seq: number; at: number }>("SELECT seq, COALESCE(created_at, archived_at) AS at FROM versions WHERE memory_id = ?", id).filter((v) => at.has(v.at));
  return { whole: all.includes(WHOLE), versions: new Set([...all.filter((x) => /^\d+$/.test(x)).map(Number), ...since.map((v) => v.seq)]), at };
}

export function cut(t: SyncTables, id: Ref, what: number | "whole" | `@${number}`): void {
  const key = `${DELETE_KEY.CUT}${id}`;
  t.set(key, [...new Set([...(t.get(key)?.split(" ") ?? []), String(what)])].join(" "));
}
