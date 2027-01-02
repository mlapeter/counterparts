/**
 * THIS COMPUTER'S SIGN-IN to the account it syncs with: a file of its own in
 * the store's folder, mode 600 in a folder that is 700, written whole or not at
 * all, and locked with a key that isn't in that folder (`this-computer.ts`). Never in the database, so no backup, export or move-in carries it, and
 * never in a configuration, a log or a terminal. Inside `sessions/`, as what is
 * this computer's own state is: a name of its own in the store's folder would
 * make every older build refuse the store (`core/store/paths.ts#LAYOUT`).
 */
import { readFileSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

import { mkdirPrivate } from "../../core/store/private.js";
import { notedFolder } from "./here.js";
import { dropKey, lock, putWhole, readLocked, unlock } from "./this-computer.js";
import type { Locked, Opened } from "./this-computer.js";
import type { Store } from "../../core/store/index.js";

export interface SignIn {
  /** The server it is for. The tokens go there and nowhere else. */
  readonly origin: string;
  readonly client: string;
  readonly access: string;
  readonly refresh: string;
  /** When `access` stops working, UTC ms. */
  readonly until: number;
}

export function signInPath(storeDir: string): string {
  return join(storeDir, "sessions", "sync", "sign-in.json");
}

/** A file of ours in the store's folder, locked (`this-computer.ts`). `none`: there is none, or it says nothing that reads. */
function open(storeDir: string, file: string): Opened | { readonly is: "none"; readonly said: null } {
  const l = lockedIn(file);
  return l === null ? { is: "none", said: null } : unlock(storeDir, l);
}
function lockedIn(file: string): Locked | null {
  try {
    return statSync(file).size > 64 * 1024 ? null : readLocked(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    return null;
  }
}
function forget(storeDir: string, file: string): void {
  const l = lockedIn(file);
  rmSync(file, { force: true });
  if (l !== null) dropKey(storeDir, l);
}

/**
 * This computer's sign-in for this store. `moved`: one is there, and its key
 * isn't here or is another folder's. `blocked`: whether it is can't be told,
 * since the place for keys can't be read.
 */
export type SignedIn = { readonly is: "in"; readonly signIn: SignIn } | { readonly is: "none" | "moved" | "blocked"; readonly signIn: null };
export function signInOf(store: Pick<Store, "dir" | "syncRead">): SignedIn {
  const o = signedIn(store.dir);
  return o.is === "in" && !notedFolder(store) ? { is: "moved", signIn: null } : o;
}
function signedIn(storeDir: string): SignedIn {
  const o = open(storeDir, signInPath(storeDir));
  if (o.is !== "in") return { is: o.is, signIn: null };
  const { origin, client, access, refresh, until } = (o.said ?? {}) as Record<string, unknown>;
  if (typeof origin !== "string" || serverOrigin(origin) !== origin) return { is: "none", signIn: null };
  if (![client, access, refresh].every((x) => typeof x === "string" && x !== "") || typeof until !== "number") return { is: "none", signIn: null };
  return { is: "in", signIn: { origin, client: client as string, access: access as string, refresh: refresh as string, until } };
}
/** The file's, whichever database lies beside it. Null when there is none to use. */
export const readSignIn = (storeDir: string): SignIn | null => signedIn(storeDir).signIn;

export const writeSignIn = (storeDir: string, s: SignIn): void => writeWhole(storeDir, signInPath(storeDir), s);

/**
 * Where whoever talks to the account finds its sign-in, and keeps the next one.
 * It was away for an answer meanwhile, and sync may have been turned off, or
 * off and on with another: only the sign-in it asked with (`had`) is replaced
 * or forgotten. Each answers what is kept now.
 */
export interface Kept {
  read(): SignIn | null;
  write(next: SignIn, had: SignIn): SignIn | null;
  forget(had: SignIn): SignIn | null;
}
/** In a write of the store's, as turning on and off are, so that neither falls between the look and the change. */
export const keptIn = (store: Store): Kept => {
  const read = (): SignIn | null => signInOf(store).signIn;
  const ifStill = (had: SignIn, change: () => void): SignIn | null =>
    store.syncStep(() => {
      if (read()?.refresh === had.refresh) change();
      return read();
    });
  return { read, write: (next, had) => ifStill(had, () => writeSignIn(store.dir, next)), forget: (had) => ifStill(had, () => forgetSignIn(store.dir)) };
};

function writeWhole(storeDir: string, file: string, s: SignIn | Unanswered): void {
  const locked = lock(storeDir, lockedIn(file), s);
  mkdirPrivate(dirname(file));
  putWhole(file, `${JSON.stringify(locked)}\n`);
}

/** Whose account a sign-in is for. `id` stays the same when the address changes. */
export interface Account {
  readonly id: string;
  readonly email: string;
}

/**
 * A sign-in that isn't in use: the person hasn't said yes to it yet, with no
 * terminal to ask them in, or they have and sync is being turned on with it.
 * Nothing syncs with it, and one left behind is ended after its time.
 */
export interface Unanswered {
  readonly signIn: SignIn;
  readonly account: Account;
  /** Printed with the question, so that a yes is to this sign-in and no other. */
  readonly code: string;
  readonly until: number;
}

export const unansweredPath = (storeDir: string): string => join(dirname(signInPath(storeDir)), "unanswered.json");

export function readUnanswered(storeDir: string): Unanswered | null {
  try {
    // One that came with a copied folder is another computer's, and that one's to end.
    const o = open(storeDir, unansweredPath(storeDir));
    if (o.is !== "in") return null;
    const r = o.said as Unanswered;
    const ok = typeof r.code === "string" && typeof r.until === "number" && typeof r.account.id === "string" && typeof r.account.email === "string" && typeof r.signIn.refresh === "string";
    if (!ok) return null;
    return serverOrigin(r.signIn.origin) === r.signIn.origin ? { signIn: r.signIn, account: r.account, code: r.code, until: r.until } : null;
  } catch {
    return null;
  }
}

export const writeUnanswered = (storeDir: string, u: Unanswered): void => writeWhole(storeDir, unansweredPath(storeDir), u);
/** There is one, and it can't be told whether it is this folder's. */
export const unansweredBlocked = (storeDir: string): boolean => open(storeDir, unansweredPath(storeDir)).is === "blocked";

export function forgetUnanswered(storeDir: string): void {
  forget(storeDir, unansweredPath(storeDir));
}

export function forgetSignIn(storeDir: string): void {
  forget(storeDir, signInPath(storeDir));
}

/** A server's origin as it is kept: https, or plain http on this computer alone. Null: not one a token may go to. */
export function serverOrigin(url: string): string | null {
  try {
    const u = new URL(url);
    const here = u.hostname === "127.0.0.1" || u.hostname === "localhost";
    return u.protocol === "https:" || (u.protocol === "http:" && here) ? u.origin : null;
  } catch {
    return null;
  }
}
