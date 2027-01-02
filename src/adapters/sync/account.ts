/** The account this store syncs with, as its log: what the worker and the terminal both open. */
import { hostname } from "node:os";

import { SYNC_LEVEL } from "../../core/sync/types.js";
import { HttpLog, SyncStopped } from "./http-log.js";
import { keptIn, signInOf } from "./sign-in-file.js";
import type { FetchLike } from "./http-log.js";
import type { Account } from "./sign-in-file.js";
import type { SyncTables } from "../../core/sync/tables.js";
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
  return INSTALL_SYNCS && !store.observer && store.syncRead((t) => t.on()) === true && signInOf(store).is === "in";
}

/** What this computer is called on the account page. */
export function computerName(): string {
  return hostname().replace(/\.(?:local|lan|home)$/i, "").slice(0, 60) || "a computer";
}

/** `sync_state`'s note of whose account this store syncs with, `{ id, email }`: kept when sync is turned off. */
export const ACCOUNT = "round.account";

/** The account this store is tied to. Null: none yet, or that can't be told (`tieOf`), and then nothing is sent. */
export const accountOf = (t: SyncTables): Account | null => tieOf(t).account;

/** "Never synced" and "synced, and its note is gone or can't be read" are two things: the second takes nobody's yes. */
export function tieOf(t: SyncTables): { readonly is: "tied"; readonly account: Account } | { readonly is: "free" | "unknown"; readonly account: null } {
  const noted = t.get(ACCOUNT);
  if (noted === undefined) return { is: t.log() === null ? "free" : "unknown", account: null };
  try {
    const a = JSON.parse(noted) as Account | null;
    if (typeof a?.id === "string" && a.id !== "" && typeof a.email === "string") return { is: "tied", account: a };
  } catch {
    // as one that says nothing
  }
  return { is: "unknown", account: null };
}

export function accountLog(store: Store, fetch: FetchLike, signal?: AbortSignal): HttpLog {
  const { is } = signInOf(store);
  if (is === "moved" || is === "blocked") throw new SyncStopped(is);
  const account = store.syncRead(accountOf)?.id;
  if (account === undefined) throw new SyncStopped("no-account");
  const computer = store.syncRead((t) => t.computer()) ?? null;
  if (computer === null) throw new SyncStopped("signed-out");
  return new HttpLog({ kept: keptIn(store), computer, level: SYNC_LEVEL, account, fetch, ...(signal === undefined ? {} : { signal }) });
}
