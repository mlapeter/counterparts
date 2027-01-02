/** What another computer sent, asked by the door a memory is said through (builder C, 2027-01-02). Apart from `said-again.ts`: the core imports it, and nothing of the applying. */
import { labelHead } from "../recall/standing.js";
import { isCardFact } from "../store/card-fact.js";
import { hashText, parseMeta } from "../store/prose.js";
import { TOLD_SOURCE } from "../told.js";
import { FROM_COMPUTER_META, PROJECT_META } from "./defaults.js";
import { isOnlyHere } from "./made-from.js";
import type { Store } from "../store/index.js";
import type { Ref } from "./types.js";

/**
 * THE MEMORIES ANOTHER COMPUTER SENT THAT SAY THIS, so that saying it here is a repeat, as it is for words said here (whose
 * ledger the door asks first). Without it the door kept a second one that every other computer took for the first, and a
 * correction then put away one of the two here. In the same folder, as far as anybody can tell: a folder travels as its
 * project's git address, and one without an address not at all.
 *
 * Replaced since: a repeat while the newer one is alive, or held with its delete still to be undone. Once that is let go
 * or erased, or is what `updates` names, the old words are a new memory (the rule one computer has, #1254). Let go with
 * nothing in its place, or on a delete: new. Nor is one that stays on this computer alone: said again, it reaches the others.
 */
export function cameSaying(store: Store, body: string, folder: string, updates: unknown): Ref[] {
  const [here, same] = store.syncRead((t) => [
    t.addressOf(folder) ?? null,
    t.db.all<{ id: Ref }>(`SELECT id FROM memories WHERE content_hash = ? AND type = 'memory' AND instr(meta, '"${FROM_COMPUTER_META}"') > 0`, hashText(body)).map((r) => r.id),
  ] as const) ?? [null, []];
  return same.filter((id) => {
    const row = store.row(id);
    if (row === undefined || row.body !== body || row.source === TOLD_SOURCE || isCardFact(row) || store.holdState(id) !== null || isOnlyHere(store, id)) return false;
    const bag = parseMeta(row.meta, id);
    if (typeof bag[FROM_COMPUTER_META] !== "string") return false;
    const there = bag[PROJECT_META] ?? null;
    if (row.origin_scope !== null ? row.origin_scope !== folder && (there === null || there !== here) : there !== null && there !== here) return false;
    const newer = labelHead(store, id);
    if (newer === null) return row.archived === 0;
    return newer.held === true || !(newer.faded || newer.erased === true || newer.id === updates);
  });
}
