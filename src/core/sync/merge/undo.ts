/**
 * THE WAY BACK FROM A MERGE: the copy made just before it, with what was done
 * since carried over to it. So a wrong merge is taken out whole, and two things
 * a plain restore would do don't happen: nothing said since is lost, and
 * nothing deleted since comes back.
 */
import { mergeStores } from "./stores.js";
import type { MergeStoresOptions, MergeStoresReport } from "./stores.js";
import type { Store } from "../../store/index.js";
import type { ActionDraft, Instant } from "../types.js";

/** `before`: a copy of the copy, changed in place. `now`: the merged store, only read. `mergedAt`: when they were put together. */
export function unmerge(now: Store, before: Store, opts: Omit<MergeStoresOptions, "only"> & { readonly mergedAt: Instant }): MergeStoresReport {
  return mergeStores(now, before, { ...opts, only: (d) => since(d, opts.mergedAt) });
}

/** Was this made, or made different, after the merge? */
function since(d: ActionDraft, at: Instant): boolean {
  if ((d.at ?? 0) >= at) return true;
  // A memory from before, corrected since: its last earlier wording stopped standing when it was.
  const earlier = (d.payload as { earlier?: readonly { archivedAt: Instant }[] }).earlier ?? [];
  return earlier.some((v) => v.archivedAt >= at);
}
