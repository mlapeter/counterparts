/**
 * THIS COMPUTER'S SIGN-IN to the account it syncs with: a file of its own in
 * the store's folder, mode 600 in a folder that is 700, written whole or not at
 * all. Never in the database, so no backup, export or move-in carries it, and
 * never in a configuration, a log or a terminal. Inside `sessions/`, as what is
 * this computer's own state is: a name of its own in the store's folder would
 * make every older build refuse the store (`core/store/paths.ts#LAYOUT`).
 */
import { chmodSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { mkdirPrivate } from "../../core/store/private.js";
import { hereNow, isHere, readHere, signedInHere } from "./here.js";
import type { Here } from "./here.js";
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

/** The file alone, whoever signed in with it (`signInOf`). Null when there is none, or it can't be read: then a person signs in again. */
export function readSignIn(storeDir: string): SignIn | null {
  try {
    const file = signInPath(storeDir);
    if (statSync(file).size > 64 * 1024) return null;
    const r = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    const { origin, client, access, refresh, until } = r;
    if (typeof origin !== "string" || serverOrigin(origin) !== origin) return null;
    if (![client, access, refresh].every((x) => typeof x === "string" && x !== "") || typeof until !== "number") return null;
    return { origin, client: client as string, access: access as string, refresh: refresh as string, until };
  } catch {
    return null;
  }
}

export const writeSignIn = (storeDir: string, s: SignIn): void => writeWhole(signInPath(storeDir), s);

/** This computer's sign-in for this store: `moved` when the file is there and belongs to the folder this one was copied from (`here.ts`). */
export type SignedIn = { readonly is: "in"; readonly signIn: SignIn } | { readonly is: "none" | "moved"; readonly signIn: null };
export function signInOf(store: Pick<Store, "dir" | "syncRead">): SignedIn {
  const signIn = readSignIn(store.dir);
  if (signIn === null) return { is: "none", signIn };
  return signedInHere(store) ? { is: "in", signIn } : { is: "moved", signIn: null };
}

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

function writeWhole(file: string, s: SignIn | (Unanswered & { readonly here: Here })): void {
  mkdirPrivate(dirname(file));
  const tmp = `${file}.${String(process.pid)}.tmp`;
  try {
    writeFileSync(tmp, `${JSON.stringify(s)}\n`, { encoding: "utf8", mode: 0o600 });
    try {
      chmodSync(tmp, 0o600);
    } catch {
      // a filesystem without modes: the write stands
    }
    putOver(tmp, file);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
}

/** On Windows a file can't be replaced while somebody reads it, a scanner for one. A renewed sign-in that isn't kept is a lost one, so it waits. */
function putOver(tmp: string, file: string): void {
  for (let wait = 10; ; wait *= 2) {
    try {
      return renameSync(tmp, file);
    } catch (err) {
      const held = process.platform === "win32" && ["EPERM", "EACCES", "EBUSY"].includes(String((err as { code?: unknown }).code));
      if (!held || wait > 1_500) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait);
    }
  }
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
    const r = JSON.parse(readFileSync(unansweredPath(storeDir), "utf8")) as Unanswered;
    const ok = typeof r.code === "string" && typeof r.until === "number" && typeof r.account.id === "string" && typeof r.account.email === "string" && typeof r.signIn.refresh === "string";
    // One that came with a copied folder is another computer's, and that one's to end.
    if (!ok || !isHere(storeDir, readHere((r as { here?: unknown }).here))) return null;
    return serverOrigin(r.signIn.origin) === r.signIn.origin ? { signIn: r.signIn, account: r.account, code: r.code, until: r.until } : null;
  } catch {
    return null;
  }
}

export const writeUnanswered = (storeDir: string, u: Unanswered): void => writeWhole(unansweredPath(storeDir), { ...u, here: hereNow(storeDir) });

export function forgetUnanswered(storeDir: string): void {
  rmSync(unansweredPath(storeDir), { force: true });
}

export function forgetSignIn(storeDir: string): void {
  rmSync(signInPath(storeDir), { force: true });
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
