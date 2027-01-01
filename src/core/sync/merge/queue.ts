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
    const { drafts, left } = readRows(store, { computer });
    const at = store.now();
    const refused: LeftBehind[] = [];
    let queued = 0;
    for (const draft of drafts) {
      const action = envelope(draft, computer, at);
      const stray = strayIn(action.payload);
      // Never sent with a folder's path or a lived day in it. Named, so it is not a silent loss.
      if (stray !== null) refused.push({ id: action.id, why: `must-not-travel:${stray}` });
      else if (tables.enqueue(action, at) || (opts.again === true && putBack(tables, action, at))) queued += 1;
    }
    return { queued, left: [...left, ...refused] };
  });
}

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
