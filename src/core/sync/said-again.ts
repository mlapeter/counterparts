/**
 * THE SAME WORDS, SAID WHERE THEY HAD BEEN REPLACED ALREADY (builder C, 2027-01-02). Two computers that save one thing
 * have one memory, also where one of them corrected it before it heard of the other: the correction stands. Somebody who
 * says it where the correction was known means it, and that is a new memory. Only the computer it was said on can tell
 * the two apart, so a `save` names the ones it had (`again`). Ids, never words; no clock decides.
 */
import { EARLIER_OF_META } from "../store/operational.js";
import { hashText } from "../store/prose.js";
import { isCardFact } from "../store/card-fact.js";
import { labelHead } from "../recall/standing.js";
import { TOLD_SOURCE } from "../told.js";
import { FROM_COMPUTER_META } from "./defaults.js";
import { PROJECT_META } from "./handlers/birth.js";
import { bagOf } from "./merge/rows.js";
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
 * THE MEMORIES ANOTHER COMPUTER SENT THAT SAY THIS, so that saying it here is a repeat, as it is for words said here (whose
 * ledger the door asks first). Without it the door kept a second one that every other computer took for the first, and a
 * correction then put away one of the two here. In the same folder, as far as anybody can tell: a folder travels as its
 * project's git address, and one without an address not at all.
 *
 * Replaced since: a repeat while the newer one is alive, or held with its delete still to be undone. Once that is let go
 * or erased, or is what `updates` names, the old words are a new memory (the rule one computer has, #1254). Let go with
 * nothing in its place, or on a delete: new.
 */
export function cameSaying(store: Store, body: string, folder: string, updates: unknown): Ref[] {
  const [here, same] = store.syncRead((t) => [
    t.addressOf(folder) ?? null,
    t.db.all<{ id: Ref }>(`SELECT id FROM memories WHERE content_hash = ? AND type = 'memory' AND instr(meta, '"${FROM_COMPUTER_META}"') > 0`, hashText(body)).map((r) => r.id),
  ] as const) ?? [null, []];
  return same.filter((id) => {
    const row = store.row(id);
    if (row === undefined || row.body !== body || row.source === TOLD_SOURCE || isCardFact(row) || store.holdState(id) !== null) return false;
    const bag = bagOf(row.meta);
    if (typeof bag[FROM_COMPUTER_META] !== "string") return false;
    const there = bag[PROJECT_META] ?? null;
    if (row.origin_scope !== null ? row.origin_scope !== folder && (there === null || there !== here) : there !== null && there !== here) return false;
    const newer = labelHead(store, id);
    if (newer === null) return row.archived === 0;
    return newer.held === true || !(newer.faded || newer.erased === true || newer.id === updates);
  });
}

/** Memories with just the words of `id` that had given way here. Not one that stays on this computer: nobody else has it. */
function among(store: Store, t: SyncTables, id: Ref, same: readonly Ref[]): { again?: readonly Ref[] } {
  const again = same.filter((x) => x !== id && store.heldBack(x) === null && gaveWay(store, t, x, id)).sort();
  return again.length === 0 ? {} : { again };
}

const SAME = `type = 'memory' AND archived = 1 AND content_hash <> '' AND instr(meta, '"${EARLIER_OF_META}"') = 0`;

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
