/**
 * THE WHOLE STORE INTO THE QUEUE: when two lived memories first meet, when an
 * account's log starts, and again after that log was reset. The queue is where
 * everything to send already goes, so a cut between here and the log resumes
 * by sending what is left.
 */
import { needsOf, wordsOf } from "../kinds.js";
import { strayIn } from "../travel.js";
import { ENTRY_FORMAT } from "../types.js";
import { readRows } from "./rows.js";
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
  const computer = store.syncRead((t) => (t.on() ? t.computer() : null)) ?? null;
  if (computer === null) return { queued: 0, left: [] };
  return store.syncStep((tables) => {
    const { drafts, left } = readRows(store, { computer, heldBack: (id) => store.heldBack(id), folderFenced: (f) => store.folderFenced(f) });
    const at = store.now();
    const refused: LeftBehind[] = [];
    let queued = 0;
    // A row another computer's reader sent here, and that hasn't changed since, is in the log already.
    const theirs = opts.again === true ? new Set<string>() : new Set(tables.db.all<{ id: string }>("SELECT action_id AS id FROM sync_applied WHERE seq IS NOT NULL AND action_id LIKE 'mrg%'").map((r) => whatOf(r.id)));
    for (const draft of drafts) {
      if (theirs.has(whatOf(draft.id as string)) && !tables.seen(draft.id as string)) continue;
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
    }
    return { queued, left: [...left, ...refused] };
  });
}

/** A merge action's id without whose it is: one row at one revision, whichever computer read it. */
const whatOf = (id: string): string => id.replace(/^mrg_cmp_[A-Za-z0-9-]+_/, "");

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
