/**
 * What `delete-state.ts` keeps in `sync_state`, by key (it says what each is), and how it is read. Apart from it, so that
 * the erase of one memory (`store/owner-op-seam.ts`) can read it: that file sits below nearly everything, and what
 * `delete-state.ts` needs in turn would make one circle of the whole core. Builder E.
 */
import { STATE } from "./tables.js";
import type { Store } from "../store/index.js";
import type { SyncTables } from "./tables.js";
import type { ComputerId, Instant, Ref } from "./types.js";

export const DELETE_KEY = { HOLD: "delete.hold.", UNDID: "delete.undid.", ROUND: "delete.round", UNDO: "delete.undo.", BACK: "delete.back.", TAKEN: "delete.taken.", LOOK: "delete.look", HANGS: "delete.hangs.", CALLED: "delete.called.", NIGHT_TOLD: "told.night.", ROWS: "delete.rows.", NAMED: "delete.named.", ALSO: "delete.also.", HOLDS: "delete.holds.", HOLD_SAID: "delete.said-in-hold.", HOLDS_LOOKED: "delete.holds-looked", UNHEARD: "delete.unheard.", ALONE: "delete.alone.", CUT: "row.cut.", SINCE: "delete.since.", SAID: "delete.said.", BLANK: "delete.blank.", RECLAIM: "delete.reclaim", LEFT: "delete.left.", AFTER: "delete.after.", PAGES: "delete.pages." } as const;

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
 * as it stands, or `part:id` when only that part of it does: its text, what it said before, its title, or a reason on
 * it. The rest of such a row is somebody's own words and stays. A text and a title say which wording is meant
 * (`deletes.ts#namesHere`): `text.0:id` the first, `text.<at>.<by>.<said>:id` a later one.
 */
export type NamedPart = "text" | "before" | "title" | "why";
/** When it was written as it is counted, 0 for the first wording; and for a later one by which computer, and when by its own clock. */
export interface Wording {
  readonly at?: Instant | undefined;
  readonly by?: ComputerId | undefined;
  readonly said?: Instant | undefined;
}
const PART = /^(text|before|title|why)(?:\.(\d+)(?:\.([\w-]*)\.(\d+))?)?:/;
export const partOf = (what: NamedPart, id: Ref, w: Wording = {}): string => `${what}${w.at === undefined ? "" : `.${String(w.at)}${w.by === undefined ? "" : `.${w.by}.${String(w.said ?? w.at)}`}`}:${id}`;
/** Which part, and which wording of it. Null for the whole row. */
export const partNamed = (named: string): ({ readonly what: NamedPart } & Wording) | null =>
  ((m) => (m === null ? null : { what: m[1] as NamedPart, ...(m[2] === undefined ? {} : { at: Number(m[2]) }), ...(m[3] === undefined ? {} : { by: m[3], said: Number(m[4]) }) }))(PART.exec(named));
/** Without which part. */
export const rowNamed = (named: string): Ref => named.replace(PART, "");
type Said = { readonly rows?: readonly Ref[]; readonly parts?: readonly ({ readonly id: Ref; readonly what: NamedPart } & Wording)[] };
export function asSaid(named: readonly string[]): Said {
  const parts = named.flatMap((x) => ((p) => (p === null ? [] : [{ id: rowNamed(x), ...p }]))(partNamed(x)));
  const rows = named.filter((x) => !PART.test(x));
  return { ...(rows.length === 0 ? {} : { rows }), ...(parts.length === 0 ? {} : { parts }) };
}
/** One whose wording can't be read here is the whole row: a name that says nothing would empty nothing, and nobody hear of it. */
export const asNamed = (p: Said): string[] => [...(p.rows ?? []), ...(p.parts ?? []).map((x) => ((named) => (PART.test(named) ? named : x.id))(partOf(x.what, x.id, x)))];
/** Those named for this memory, by the ids they have here: another computer knows a memory by its own. */
export const namedFor = (t: SyncTables, id: Ref): ReadonlySet<string> =>
  new Set((t.get(`${DELETE_KEY.ROWS}${id}`)?.split(" ") ?? []).map((x) => `${PART.exec(x)?.[0] ?? ""}${t.here(rowNamed(x))}`));
