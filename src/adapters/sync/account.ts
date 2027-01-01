/** The account this store syncs with, as its log: what the worker and the terminal both open. */
import { hostname } from "node:os";

import { SYNC_LEVEL } from "../../core/sync/types.js";
import { HttpLog, SyncStopped } from "./http-log.js";
import { readSignIn } from "./sign-in-file.js";
import type { FetchLike } from "./http-log.js";
import type { Store } from "../../core/store/index.js";

/**
 * DOES THIS INSTALL SYNC, once a person turns it on? The one place that says so:
 * every install does, Claude's plugin directory's too (Mike, 2027-01-01: the
 * same product everywhere). To leave it out of that build alone, make this
 * `!TRANSPILED` (`runtime.ts`); `state.ts#NO_SYNC_HERE` is what it then says.
 */
export const INSTALL_SYNCS: boolean = true;

/** Where a person's online memory lives. */
export const SYNC_SERVER = "https://app.counterparts.ai";

export const realFetch: FetchLike = (url, init) => fetch(url, init);

/** May anything here talk to an account for this store: an install that syncs, with sync on, and somebody signed in? */
export function syncsHere(store: Store): boolean {
  return INSTALL_SYNCS && !store.observer && store.syncRead((t) => t.on()) === true && readSignIn(store.dir) !== null;
}

/** What this computer is called on the account page. */
export function computerName(): string {
  return hostname().replace(/\.(?:local|lan|home)$/i, "").slice(0, 60) || "a computer";
}

export function accountLog(store: Store, fetch: FetchLike, signal?: AbortSignal): HttpLog {
  const computer = store.syncRead((t) => t.computer()) ?? null;
  if (computer === null) throw new SyncStopped("signed-out");
  return new HttpLog({ dir: store.dir, computer, name: computerName(), level: SYNC_LEVEL, fetch, ...(signal === undefined ? {} : { signal }) });
}
