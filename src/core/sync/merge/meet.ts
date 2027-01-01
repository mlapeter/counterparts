/**
 * A SAVE THAT ARRIVES FOR A MEMORY ALREADY HERE: under the same id, or the very
 * same words saved separately on each computer. The `save` handler asks this
 * first. Null: it is new here, so save it.
 */
import type { ApplyContext, Outcome } from "../apply.js";

export function meet({ store, here, payload }: ApplyContext<"save">): Outcome | null {
  return store.row(here(payload.memory.id)) === undefined ? null : { is: "already" };
}
