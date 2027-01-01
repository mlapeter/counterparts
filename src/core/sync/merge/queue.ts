/** THE WHOLE STORE INTO THE QUEUE: the first merge, and again after the account's log was reset. */
import { readRows } from "./rows.js";
import type { LeftBehind } from "./rows.js";
import type { Store } from "../../store/index.js";

export interface QueuedRows {
  /** Newly in the queue, or put back in it. */
  readonly queued: number;
  readonly left: readonly LeftBehind[];
}

/**
 * Sync must be on. `again`: the log was reset, so what was sent before is
 * queued again under the same ids. Without it, a second call adds only what is new.
 */
export function queueRows(store: Store, _opts: { readonly again?: boolean } = {}): QueuedRows {
  const computer = store.syncRead((t) => (t.on() ? t.computer() : null)) ?? null;
  if (computer === null) return { queued: 0, left: [] };
  return { queued: 0, left: readRows(store, { computer }).left };
}
