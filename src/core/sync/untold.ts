/**
 * IS ANYTHING HERE THAT NOBODY WILL HEAR OF? A memory that stands on this computer, that may be sent, and that the
 * account doesn't have, is in the queue, or is counted as not sent. An erase is where that can break: it empties entries
 * that only quote what it takes, and sends the memory they were for as it then stands. Should that second one be gone,
 * for whatever reason, the memory would stay here for good and nobody would say so. So after an erase the entries that
 * went empty are looked at once more, and where nothing carries their memory the rows are read again.
 * Ids only, and only of those entries, so it costs next to nothing. Builder E.
 */
import { DELETE_KEY } from "./delete-state.js";
import { FROM_COMPUTER_META } from "./defaults.js";
import { STATE, readJson } from "./tables.js";
import { parseMeta } from "../store/prose.js";
import type { Store } from "../store/index.js";
import type { SyncTables } from "./tables.js";
import type { AnyAction, Instant, Ref } from "./types.js";

/** The kinds that bring a memory whole. */
const BRINGS = "kind IN ('save', 'card.save', 'handoff.write')";
/** It had no words when it went, or has none as it waits. One that is sent loses them as it goes, in that very moment; which is earlier doesn't tell, as a clock may be set back. */
const EMPTY = "blanked_at IS NOT NULL AND blanked_at IS NOT sent_at";

/** An erase went through, or an entry left empty: to be looked at with the next round. */
export const lookForUntold = (t: SyncTables): void => t.set(DELETE_KEY.LOOK, "1");

/** The memories that nobody would hear of. Their rows are owed again. */
export function oweUntold(store: Store, at: Instant): readonly Ref[] {
  if (store.syncRead((t) => t.get(DELETE_KEY.LOOK)) === undefined) return [];
  return store.syncStep((t) => {
    t.set(DELETE_KEY.LOOK, null);
    const entries = (where: string): AnyAction[] => t.db.all<{ action: string }>(`SELECT action FROM sync_queue WHERE ${BRINGS} AND ${where}`).flatMap((r) => readJson(r.action) ?? []);
    const named = new Set(entries(EMPTY).flatMap((a) => a.words).map((x) => t.here(x)));
    if (named.size === 0) return [];
    const carried = new Set(entries(`NOT (${EMPTY})`).flatMap((a) => a.words).map((x) => t.here(x)));
    const out = [...named].filter((id) => {
      const row = store.row(id);
      if (row === undefined || row.body === "" || carried.has(id) || t.get(`told.${id}`) !== undefined) return false;
      if (store.isErased(id) || store.holdState(id) !== null || store.heldBack(id) !== null) return false;
      return typeof parseMeta(row.meta, id)[FROM_COMPUTER_META] !== "string";
    });
    if (out.length > 0 && t.get(STATE.GAP_SINCE) === undefined) t.set(STATE.GAP_SINCE, String(at));
    return out;
  });
}
