/**
 * THIS COMPUTER'S SIGN-IN to the account it syncs with: a file of its own in
 * the store's folder, mode 600 in a folder that is 700, written whole or not at
 * all, and locked with a key that isn't in that folder (`this-computer.ts`). Never in the database, so no backup, export or move-in carries it, and
 * never in a configuration, a log or a terminal. Inside `sessions/`, as what is
 * this computer's own state is: a name of its own in the store's folder would
 * make every older build refuse the store (`core/store/paths.ts#LAYOUT`).
 */
import { existsSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

import { mkdirPrivate } from "../../core/store/private.js";
import { folderNow, notedFolder, sameFolder } from "./here.js";
import { dropKey, keysKept, lock, placeOf, putWhole, readLocked, sweepHalves, unlock } from "./this-computer.js";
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
  /** When the server gave it, UTC ms by the server's clock: of two renewals of one sign-in, the later is the one that lives. */
  readonly given?: number;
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
  const { origin, client, access, refresh, until, given } = (o.said ?? {}) as Record<string, unknown>;
  if (typeof origin !== "string" || serverOrigin(origin) !== origin) return { is: "none", signIn: null };
  if (![client, access, refresh].every((x) => typeof x === "string" && x !== "") || typeof until !== "number") return { is: "none", signIn: null };
  return { is: "in", signIn: { origin, client: client as string, access: access as string, refresh: refresh as string, until, ...(typeof given === "number" ? { given } : {}) } };
}
/** The file's, whichever database lies beside it. Null when there is none to use. */
export const readSignIn = (storeDir: string): SignIn | null => signedIn(storeDir).signIn;

export const writeSignIn = (storeDir: string, s: SignIn): void => writeWhole(storeDir, signInPath(storeDir), s);

/**
 * Where whoever talks to the account finds its sign-in, and keeps the next one.
 * It was away for an answer meanwhile, and sync may have been turned off, or
 * off and on with another: only the sign-in it asked with (`had`) is replaced
 * or forgotten, and a renewal of it that another program was given earlier,
 * which the server has ended by then. Each answers what is kept now.
 */
export interface Kept {
  read(): SignIn | null;
  write(next: SignIn, had: SignIn): SignIn | null;
  forget(had: SignIn): SignIn | null;
}
/** In a write of the store's, as turning on and off are, so that neither falls between the look and the change. */
export const keptIn = (store: Store): Kept => {
  const read = (): SignIn | null => signInOf(store).signIn;
  const when = (is: (now: SignIn) => boolean, change: () => void): SignIn | null =>
    store.syncStep(() => {
      const now = read();
      if (now !== null && is(now)) change();
      return read();
    });
  return {
    read,
    write: (next, had) => when((now) => now.refresh === had.refresh || (now.client === next.client && (next.given ?? 0) > (now.given ?? 0)), () => writeSignIn(store.dir, next)),
    forget: (had) => when((now) => now.refresh === had.refresh, () => forgetSignIn(store.dir)),
  };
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

export const signInBlocked = (storeDir: string): boolean => open(storeDir, signInPath(storeDir)).is === "blocked";

export function forgetUnanswered(storeDir: string): void {
  forget(storeDir, unansweredPath(storeDir));
}

export function forgetSignIn(storeDir: string): void {
  forget(storeDir, signInPath(storeDir));
}

/** Keys no sign-in goes by any more, as far as can be told here: of a folder that isn't where it was (`gone`; moved, deleted, on a disk that isn't in), or of one that is and names another. */
export function strayKeys(): { readonly file: string; readonly at: number; readonly gone: boolean }[] {
  return keysKept().flatMap(({ key, folder, file, at }) => {
    let there = false;
    try {
      there = sameFolder(folder, folderNow(folder.path));
    } catch {
      // not where it was
    }
    const named = there && [signInPath(folder.path), unansweredPath(folder.path)].some((f) => existsSync(f) && (lockedIn(f)?.key ?? key) === key);
    return named ? [] : [{ file, at, gone: !there }];
  });
}

/**
 * What a kill left behind, at the next turning on: halves of files, and a key
 * whose folder is there and goes by another. Ours alone, and a day old. A key
 * whose folder isn't where it was stays, since a memory that was moved still
 * goes by it; doctor says how many there are.
 */
export function sweepLeftovers(storeDir: string, now = Date.now()): void {
  try {
    sweepHalves([placeOf(), dirname(signInPath(storeDir))], now);
    for (const k of strayKeys()) if (!k.gone && now - k.at > 86_400_000) rmSync(k.file, { force: true });
  } catch {
    // Harmless where they are.
  }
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
