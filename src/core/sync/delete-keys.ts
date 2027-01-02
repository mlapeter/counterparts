/**
 * What `delete-state.ts` keeps in `sync_state`, by key (it says what each is), and how it is read. Apart from it, so that
 * the erase of one memory (`store/owner-op-seam.ts`) can read it: that file sits below nearly everything, and what
 * `delete-state.ts` needs in turn would make one circle of the whole core. Builder E.
 */
import { STATE } from "./tables.js";
import type { Store } from "../store/index.js";
import type { SyncTables } from "./tables.js";
import type { Ref } from "./types.js";

export const DELETE_KEY = { HOLD: "delete.hold.", UNDID: "delete.undid.", ROUND: "delete.round", UNDO: "delete.undo.", BACK: "delete.back.", TAKEN: "delete.taken.", LOOK: "delete.look", HANGS: "delete.hangs.", CALLED: "delete.called.", NIGHT_TOLD: "told.night.", ROWS: "delete.rows.", NAMED: "delete.named.", UNHEARD: "delete.unheard.", ALONE: "delete.alone.", CUT: "row.cut.", SINCE: "delete.since.", SAID: "delete.said.", BLANK: "delete.blank.", RECLAIM: "delete.reclaim", LEFT: "delete.left.", AFTER: "delete.after." } as const;

/** Is this the online memory, with the log in its own file? */
export const onAccount = (store: Store): boolean => store.syncRead((t) => t.get(STATE.LOG_IDENTITY) !== undefined) === true;

/** Every key that starts so, without its beginning. */
export function keysUnder(t: SyncTables, prefix: string): { ref: Ref; value: string }[] {
  return t.db
    .all<{ key: string; value: string }>("SELECT key, value FROM sync_state WHERE substr(key, 1, ?) = ? ORDER BY key", prefix.length, prefix)
    .map((r) => ({ ref: r.key.slice(prefix.length), value: r.value }));
}
