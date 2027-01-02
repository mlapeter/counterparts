/**
 * A COPY OF THIS MEMORY BEFORE ANOTHER'S FIRST REACHES IT. Two that lived apart
 * are put together once, and that can't be taken out again entry by entry, so
 * each side is copied before anything arrives or is queued. Asked at the top of
 * whatever would do either; while that copy is there it is one read.
 *
 * NO COPY, NO MERGE: `failed` means stop, and nothing of sync has changed here.
 */
import { existsSync } from "node:fs";

import type { Store } from "../../store/index.js";

/** When the copy was made, and where: kept in `sync_state`, and never sent. */
export const FIRST_COPY = "merge.copy";

export type FirstCopy =
  /** `had`: made before. `empty`: nothing was lived here yet, so there is nothing to go back to. */
  | { readonly is: "made" | "had"; readonly at: number; readonly where: string }
  | { readonly is: "empty" }
  | { readonly is: "failed" };

/** `copy` makes one that outlives this and says where, or null when it couldn't. `still`: is the one made before there, and this memory's? */
export function copyFirst(store: Store, copy: () => string | null, still: (where: string) => boolean = existsSync): FirstCopy {
  const had = store.syncRead((t) => t.get(FIRST_COPY));
  if (had !== undefined && had !== null) {
    const was = JSON.parse(had) as { at: number; where: string };
    if (still(was.where)) return { is: "had", ...was };
  }
  if (store.countMemories({ notSource: "told" }) === 0) return { is: "empty" };
  let where: string | null;
  try {
    where = copy();
  } catch {
    where = null;
  }
  if (where === null) return { is: "failed" };
  const made = { at: store.now(), where };
  store.syncStep((t) => t.set(FIRST_COPY, JSON.stringify(made)));
  return { is: "made", ...made };
}
