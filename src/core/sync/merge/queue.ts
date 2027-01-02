/**
 * THE WHOLE STORE INTO THE QUEUE: when two lived memories first meet, when an
 * account's log starts, and again after that log was reset. The queue is where
 * everything to send already goes, so a cut between here and the log resumes
 * by sending what is left.
 */
import { needsOf, wordsOf } from "../kinds.js";
import { strayIn } from "../travel.js";
import { ENTRY_FORMAT } from "../types.js";
import { addedAt, atOnce, readingRows, stepClock, withoutMark } from "./rows.js";
import type { Store } from "../../store/index.js";
import type { SyncTables } from "../tables.js";
import type { ActionDraft, AnyAction, ComputerId, Instant } from "../types.js";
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
export function* queueingRows(store: Store, opts: { readonly again?: boolean } = {}): Generator<void, QueuedRows> {
  const computer = store.syncRead((t) => (t.on() ? t.computer() : null)) ?? null;
  if (computer === null) return { queued: 0, left: [] };
  const { drafts, left } = yield* readingRows(store, { computer, heldBack: (id) => store.heldBack(id), folderFenced: (f) => store.folderFenced(f), keep: (id, why) => store.syncStep((t) => t.keepHere(id, why, store.now())) });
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
  const one = (tables: SyncTables, draft: ActionDraft): void => {
    if (theirsStill(draft) && !tables.seen(draft.id as string)) return;
    const action = envelope(draft, computer, at);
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
