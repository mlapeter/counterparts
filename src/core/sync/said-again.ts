/**
 * THE SAME WORDS, SAID WHERE THEY HAD BEEN REPLACED ALREADY (builder C, 2027-01-02). Two computers that save one thing
 * have one memory, also where one of them corrected it before it heard of the other: the correction stands. Somebody who
 * says it where the correction was known means it, and that is a new memory. Only the computer it was said on can tell
 * the two apart, so a `save` names the ones it had (`again`). Ids, never words; no clock decides.
 */
import { FORGOTTEN_REASONS } from "../recall/standing.js";
import { EARLIER_OF_META } from "../store/operational.js";
import { causesStanding } from "./named.js";
import type { Store } from "../store/index.js";
import type { SyncTables } from "./tables.js";
import type { Ref } from "./types.js";

/** Out of recall since another memory corrected it or took its place, `except` the one asked for. Faded, or put away by a person: no. */
export const gaveWay = (store: Store, t: SyncTables, id: Ref, except?: Ref): boolean =>
  store.row(id)?.archived === 1 &&
  (t.db.get("SELECT 1 FROM contradictions WHERE over = ? AND state = 'settled' AND how = 'corrected' AND holds IS NOT NULL AND holds <> ?", id, except ?? "") !== undefined ||
    causesStanding(store, t, id).some((c) => c.by !== null && c.by !== except));

/**
 * Memories with just the words of `id` that this computer has beside it. Not one that stays here: nobody else has
 * it. Nor one that only faded: that is each computer's own, and the others may have it live, which is the one that is said. */
function among(store: Store, t: SyncTables, id: Ref, same: readonly Ref[]): { again?: readonly Ref[] } {
  const faded = (x: Ref): boolean => store.row(x)?.archived === 1 && FORGOTTEN_REASONS.has(store.row(x)?.archived_reason ?? "") && !gaveWay(store, t, x, id);
  const again = same.filter((x) => x !== id && store.heldBack(x) === null && !faded(x)).sort();
  return again.length === 0 ? {} : { again };
}

const SAME = `type = 'memory' AND content_hash <> '' AND instr(meta, '"${EARLIER_OF_META}"') = 0`;

/** For one memory, as it is saved. */
export function saidAgain(store: Store, t: SyncTables, id: Ref): { again?: readonly Ref[] } {
  const hash = store.row(id)?.content_hash ?? "";
  return hash === "" ? {} : among(store, t, id, t.db.all<{ id: Ref }>(`SELECT id FROM memories WHERE content_hash = ? AND ${SAME}`, hash).map((r) => r.id));
}

/** For every memory of a store that is told whole: the rows are read once. */
export function saidAgainIn(store: Store, t: SyncTables): (id: Ref) => { again?: readonly Ref[] } {
  const by = new Map<string, Ref[]>();
  for (const r of t.db.all<{ id: Ref; h: string }>(`SELECT id, content_hash AS h FROM memories WHERE ${SAME}`)) (by.get(r.h) ?? by.set(r.h, []).get(r.h)!).push(r.id);
  return (id) => among(store, t, id, by.get(store.row(id)?.content_hash ?? "") ?? []);
}
