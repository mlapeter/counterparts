/**
 * MAY A ROW'S ENTRY LEAVE THE QUEUE UNSENT? The rows are read again once the log
 * brought something, and the reader tells of everything that is true of the
 * memories it may speak of. So an entry it doesn't bring again is no longer
 * true, unless a memory it names is one it couldn't speak of: deleted, and the
 * delete can still be undone, or not to be found with nothing that says why.
 * That one stays in the queue. Nothing goes without a reason (2026-12: a
 * correction was lost for good because its other side was on a delete).
 */
import { idsIn } from "../kinds.js";
import type { Store } from "../../store/index.js";
import type { SyncTables } from "../tables.js";
import type { AnyAction, Ref } from "../types.js";

/** Kinds whose text may say what any memory they name says. */
const TELLS: ReadonlySet<string> = new Set(["page.write", "night", "reflection"]);

/** Ids only, as far as this memory goes: none of its words are in it. An answer or its undo with no reason given is that too. */
export const wordless = (a: AnyAction, id: Ref): boolean =>
  // Emptied by an erase: nothing is in it.
  a.payload === null ? true : (a.kind === "settle" || a.kind === "settle.undo") ? (a.payload as { why?: string | null }).why === null : !TELLS.has(a.kind) && !a.words.includes(id);

/** What this entry says and the new reading doesn't: does somebody still have to hear it? `left`: what the reader left out, and it said why. */
export function stillOwed(store: Store, t: SyncTables, a: AnyAction, left: ReadonlySet<Ref>): boolean {
  let owed = false;
  for (const id of idsIn(a)) {
    if (!id.startsWith("mem_") && !id.startsWith("sch_")) continue;
    if (store.isErased(id) || t.staysHere(id) || left.has(id)) return false;
    const held = store.holds(id).length > 0;
    if (!held && store.row(t.here(id)) !== undefined) continue;
    // An undo sends the memory whole, and what was between it and one the account never had goes with the rows then.
    if (held && !(wordless(a, id) && t.travelled(id))) return false;
    owed = true;
  }
  return owed;
}
