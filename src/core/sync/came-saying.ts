/** What another computer sent, asked by the door a memory is said through (builder C, 2027-01-02). Apart from `said-again.ts`: the core imports it, and nothing of the applying. */
import { isCardFact } from "../store/card-fact.js";
import { normalize } from "../remember/proposals.js";
import { parseMeta } from "../store/prose.js";
import { TOLD_SOURCE } from "../told.js";
import { FROM_COMPUTER_META, PROJECT_META } from "./defaults.js";
import { isOnlyHere } from "./made-from.js";
import type { Store } from "../store/index.js";
import type { Ref } from "./types.js";

/**
 * THE MEMORIES ANOTHER COMPUTER SENT THAT SAY THIS, whatever became of them here. What saying it again then is (a repeat,
 * the forgotten one back, a new memory) the door decides, by the rule it has for words said here (#1254,
 * `counterpart-deposit.ts#saidBefore`): its ledger has only what was said on this computer. In the same folder, as far
 * as anybody can tell: a folder travels as its project's git address, and one without an address not at all.
 *
 * Not one that stays on this computer alone: said again, it is a new memory, and that one reaches the others.
 */
export function cameSaying(store: Store, body: string, folder: string): Ref[] {
  const said = normalize(body);
  const [here, same] = store.syncRead((t) => [
    t.addressOf(folder) ?? null,
    // As the ledger compares: a space more or another capital is the same thing said.
    t.db.all<{ id: Ref; body: string }>(`SELECT id, body FROM memories WHERE type = 'memory' AND body <> '' AND instr(meta, '"${FROM_COMPUTER_META}"') > 0`).filter((r) => normalize(r.body) === said).map((r) => r.id),
  ] as const) ?? [null, []];
  return same.filter((id) => {
    const row = store.row(id);
    if (row === undefined || row.source === TOLD_SOURCE || isCardFact(row) || isOnlyHere(store, id)) return false;
    const bag = parseMeta(row.meta, id);
    if (typeof bag[FROM_COMPUTER_META] !== "string") return false;
    const there = bag[PROJECT_META] ?? null;
    return row.origin_scope !== null ? row.origin_scope === folder || (there !== null && there === here) : there === null || there === here;
  });
}
