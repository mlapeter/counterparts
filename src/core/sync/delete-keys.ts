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

/**
 * WHAT AN ERASE NAMES (`erase`'s `rows` and `parts`), as it is kept here: a row by its id when it says the erased memory
 * as it stands, or `part:id` when only that part of it does: what it said before, its title, or a reason on it. The rest
 * of such a row is somebody's own words and stays.
 */
export type NamedPart = "before" | "title" | "why";
const PART = /^(before|title|why):/;
export const partOf = (what: NamedPart, id: Ref): string => `${what}:${id}`;
/** Without which part. */
export const rowNamed = (named: string): Ref => named.replace(PART, "");
type Said = { readonly rows?: readonly Ref[]; readonly parts?: readonly { readonly id: Ref; readonly what: NamedPart }[] };
export function asSaid(named: readonly string[]): Said {
  const parts = named.flatMap((x) => ((m) => (m === null ? [] : [{ id: rowNamed(x), what: m[1] as NamedPart }]))(PART.exec(x)));
  const rows = named.filter((x) => !PART.test(x));
  return { ...(rows.length === 0 ? {} : { rows }), ...(parts.length === 0 ? {} : { parts }) };
}
export const asNamed = (p: Said): string[] => [...(p.rows ?? []), ...(p.parts ?? []).map((x) => partOf(x.what, x.id))];
/** Those named for this memory, by the ids they have here: another computer knows a memory by its own. */
export const namedFor = (t: SyncTables, id: Ref): ReadonlySet<string> =>
  new Set((t.get(`${DELETE_KEY.ROWS}${id}`)?.split(" ") ?? []).map((x) => `${PART.exec(x)?.[0] ?? ""}${t.here(rowNamed(x))}`));
