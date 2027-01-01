/**
 * A STORE'S ROWS READ AS ACTIONS: how a memory that was lived before sync was
 * on gets into the log, and how the log is filled again after a reset. There is
 * no history of past actions to replay, so each row says what it would take to
 * make it. Reads only.
 *
 * Ids are fixed by the computer and the row (`record.ts#mergeActionId`), so
 * reading the same rows again makes the same actions.
 */
import type { Store } from "../../store/index.js";
import type { ActionDraft, ComputerId, Ref } from "../types.js";

/** A row that was not sent, and why. Ids only, never words. */
export interface LeftBehind {
  readonly id: Ref;
  readonly why: string;
}

export interface RowsRead {
  /** In the order to send them: nothing comes before what it needs. Each has its own `id` and `at`. */
  readonly drafts: readonly ActionDraft[];
  readonly left: readonly LeftBehind[];
}

export function readRows(_store: Store, _opts: { readonly computer: ComputerId }): RowsRead {
  // Filled in next; here so the callers can be written against it.
  return { drafts: [], left: [] };
}
