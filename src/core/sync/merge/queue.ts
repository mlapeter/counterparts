/**
 * THE WHOLE STORE INTO THE QUEUE: when two lived memories first meet, when an
 * account's log starts, and again after that log was reset. The queue is where
 * everything to send already goes, so a cut between here and the log resumes
 * by sending what is left.
 */
import { needsOf, wordsOf } from "../kinds.js";
import { strayIn } from "../travel.js";
import { noteLeftOut } from "../delete-state.js";
import { ENTRY_FORMAT } from "../types.js";
import { isCard } from "../describe.js";
import { FOLDERS_UNREAD, STATE } from "../tables.js";
import { waitsItself } from "../waiting.js";
import { noteDreaming, withoutUnfinishedNight } from "../night-unfinished.js";
import { addedAt, atOnce, readRows, readingRows, stepClock, withoutMark } from "./rows.js";
import type { Store } from "../../store/index.js";
import type { SyncTables } from "../tables.js";
import type { ActionDraft, AnyAction, ComputerId, Instant, Ref } from "../types.js";
import type { LeftBehind } from "./rows.js";

export interface QueuedRows {
  /** Newly in the queue, or put back in it. */
  readonly queued: number;
  readonly left: readonly LeftBehind[];
}

/**
 * Sync must be on. `again`: the log was reset, so what was sent before is
 * queued again under the same ids. Without it, a second call adds only what is
 * new. All of it or none (one transaction), and safe to call twice.
 */
export function queueRows(store: Store, opts: { readonly again?: boolean } = {}): QueuedRows {
  if (store.syncRead((t) => t.on()) !== true) return { queued: 0, left: [] };
  return store.syncStep(() => atOnce(queueingRows(store, opts)));
}

/** Why a row stays that holds for as long as what it came from does. The reader's other reasons may pass, or are asked each time. */
const FOR_ITS_SOURCE: ReadonlySet<string> = new Set(["made-from-what-stays", "made-from-not-known", "quotes-what-stays", "named-by-what-stays", "named-after-the-home-folder"]);

/**
 * SYNC IS TURNED ON, AND WHAT STAYS HERE IS WRITTEN DOWN IN THE SAME STEP
 * (review, 2027-01-01). The rows are read and sent later, and until then
 * another window may credit, mark or edit a memory from a folder that keeps
 * its own: with nothing written down, that sent it whole. What was made from
 * such memories takes the reader's whole look, done just before, so that no
 * other window waits for it; what a folder keeps is asked again inside.
 * Answers what stays, for the person.
 */
export function switchOn(store: Store): readonly LeftBehind[] {
  if (store.syncRead((t) => t.on()) === true) return [];
  const { left } = readRows(store, { computer: "cmp_notyet", heldBack: (id) => store.heldBack(id), folderFenced: (f) => store.folderFenced(f) });
  store.syncStep((t) => {
    t.turnOn();
    noteDreaming(store);
    const cards: Ref[] = [];
    for (const id of store.list()) {
      const row = store.row(id);
      if (row !== undefined && isCard(row)) cards.push(id);
      else store.heldBack(id);
    }
    const at = store.now();
    const made = new Map(left.filter((l) => FOR_ITS_SOURCE.has(l.why) && store.row(l.id) !== undefined).map((l) => [l.id, l.why]));
    for (const id of cards) {
      const whys = store.memoriesNaming(id, { archived: true }).map((m) => t.whyHere(m));
      const all = whys.length > 0 && whys.every((w) => w !== null);
      if (!all && !made.has(id)) continue;
      // One that waits only for the folder settings is let go with them (`settleHeldFolders`).
      t.keepHere(id, whys.includes(FOLDERS_UNREAD) ? FOLDERS_UNREAD : (made.get(id) ?? "named-by-what-stays"), at);
      made.delete(id);
    }
    // While a folder's say can't be read, so can't that of what was made from it: asked again together.
    const unread = t.heldUnread().length > 0;
    for (const [id, why] of made) {
      if (t.travelled(id)) continue;
      t.keepHere(id, unread ? FOLDERS_UNREAD : why, at);
      // Left waiting from when sync was on before.
      if (!unread) t.takeBack(id, at);
    }
  });
  return left;
}

/** Entries to one transaction. */
const STEP_ROWS = 200;

/**
 * THE SAME IN STEPS, for the online memory: everybody's calls share one thread
 * there, and 17,000 memories held it for ten seconds. Each step that writes is
 * a transaction of its own. CUT SHORT, RUN IT AGAIN: the ids are the same, what
 * is in the queue already stays where it is, and the rest goes in behind it, in
 * the same order. Whoever runs it notes that it is done only after the last
 * step, and runs it inside the store's own turn (`rows.ts#readingRows`).
 */
export function* queueingRows(store: Store, opts: { readonly again?: boolean; readonly outOfRecall?: boolean } = {}): Generator<void, QueuedRows> {
  const computer = store.syncRead((t) => (t.on() ? t.computer() : null)) ?? null;
  if (computer === null) return { queued: 0, left: [] };
  // What only waits has not travelled (`tables.ts#travelled`), so its entries are taken back with it.
  const keep = (id: Ref, why: string): void => store.syncStep((t) => {
    t.keepHere(id, why, store.now());
    t.takeBack(id, store.now());
  });
  noteLeftOut(store);
  const { drafts: rows, left } = yield* readingRows(store, { computer, heldBack: (id) => store.heldBack(id), folderFenced: (f) => store.folderFenced(f), ...(opts.outOfRecall === true ? { outOfRecall: true } : {}), keep });
  const drafts = withoutUnfinishedNight(store, rows, opts);
  yield;
  const at = store.now();
  const refused: LeftBehind[] = [];
  let queued = 0;
  // A row another computer's reader sent here, and that hasn't changed since, is in the log already.
  const theirs = new Map<string, Instant>();
  if (opts.again !== true) for (const r of store.syncRead((t) => t.db.all<{ id: string; at: number }>("SELECT action_id AS id, at FROM sync_applied WHERE seq IS NOT NULL AND action_id LIKE 'mrg%'")) ?? []) theirs.set(whatOf(r.id), r.at);
  const theirsStill = (draft: ActionDraft): boolean => {
    const came = theirs.get(whatOf(draft.id as string));
    const of = (draft.payload as { memory?: { id?: string } }).memory?.id;
    return came !== undefined && (of === undefined || addedAt(store, of) <= came);
  };
  // The account has this row, and its folder keeps its memories now, or can't be told. Anything new about it is in the queue and
  // waits there; a second copy of the whole row would read as news. It is read again once a folder is set otherwise.
  const waits = store.foldersStay() ? store.syncRead((t) => waitsItself(store, t)) : null;
  let owed = false;
  const one = (tables: SyncTables, draft: ActionDraft): void => {
    if (theirsStill(draft) && !tables.seen(draft.id as string)) return;
    const action = envelope(draft, computer, at);
    if (waits !== null && waits(action) !== null) {
      owed = true;
      return;
    }
    const stray = strayIn(action.payload);
    // Never sent with a folder's path or a lived day in it. Named, so it is not a silent loss.
    if (stray !== null) refused.push({ id: action.id, why: `must-not-travel:${stray}` });
    else if (tables.enqueue(action, at) || (opts.again === true && putBack(tables, action, at))) {
      queued += 1;
      // Kept here once, for a reason that no longer holds: it goes, and what is done to it from now on goes too.
      const sent = (action.payload as { memory?: { id?: string } }).memory?.id;
      if (sent !== undefined) tables.unkeep(sent);
    }
  };
  for (let i = 0; i < drafts.length; ) {
    i = store.syncStep((tables) => {
      const timeUp = stepClock();
      let n = i;
      do one(tables, drafts[n++] as ActionDraft);
      while (n < drafts.length && n - i < STEP_ROWS && !timeUp());
      return n;
    });
    yield;
  }
  if (owed) store.syncStep((t) => t.set(STATE.FOLDERS_OWED, JSON.stringify({ folders: store.foldersSet(), again: opts.again === true })));
  return { queued, left: [...left, ...refused] };
}

/** A merge action's id without whose it is: one row at one revision, whichever computer read it. */
const whatOf = (id: string): string => withoutMark(id.replace(/^mrg_cmp_[A-Za-z0-9-]+_/, ""));

/** A draft of the reader's as the entry it becomes. */
export function envelope(draft: ActionDraft, computer: ComputerId, now: Instant): AnyAction {
  return {
    id: draft.id as string,
    computer,
    at: draft.at ?? now,
    format: ENTRY_FORMAT,
    kind: draft.kind,
    needs: draft.needs ?? needsOf(draft.kind, draft.payload as never),
    words: draft.words ?? wordsOf(draft.kind, draft.payload as never),
    payload: draft.payload,
    ...(draft.night === undefined ? {} : { night: draft.night }),
  };
}

/** One this computer sent before, to send again: its words left the queue once the old log had it. */
function putBack(tables: SyncTables, a: AnyAction, at: Instant): boolean {
  const { db } = tables;
  if (db.get<{ state: string }>("SELECT state FROM sync_queue WHERE action_id = ?", a.id)?.state !== "sent") return false;
  db.run("DELETE FROM sync_queue WHERE action_id = ?", a.id);
  db.run("DELETE FROM sync_applied WHERE action_id = ? AND outcome = 'own'", a.id);
  return tables.enqueue(a, at);
}
