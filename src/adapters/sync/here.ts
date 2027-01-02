/**
 * IS THIS STILL THE SAME FOLDER? The second lock of a sign-in (the first is
 * `this-computer.ts`), for a store copied on the same computer and a home
 * folder moved whole to another: it would go on as the first one's computer.
 *
 * By its inode, and the time it was made where the disk says that on both
 * sides; where it doesn't, by its path as well. A folder moved on one disk keeps
 * them. One copied file by file, or put back from a backup, is another and signs
 * in once. Not by its device: that number changes with a restart. A disk that
 * gives neither can't be told apart from its copy: never the same, and turning
 * on says so (`cantKeep`). One that gives new inodes at each start asks each time.
 *
 * NEVER ENOUGH ALONE: two disks just formatted give the same inodes, and a copy
 * may lie at the same path and keep the dates.
 */
import { realpathSync, statSync } from "node:fs";

import { markHere } from "./this-computer.js";
import type { SyncTables } from "../../core/sync/tables.js";
import type { Store } from "../../core/store/index.js";

export interface Folder {
  readonly ino: string;
  /** Made when, UTC ms. Null: this disk, or this runtime, doesn't say. */
  readonly made: number | null;
  readonly path: string;
}
/** A folder, and whose: this user's on this computer (`markHere`). In the store, to know whether the computer id it goes by is still its own. */
export interface Here extends Folder {
  readonly mark: string | null;
}

/** One disk's own time, read by two runtimes. */
const ROUNDING_MS = 1;
const FOLDER = "round.folder";

export function folderNow(storeDir: string): Folder {
  const s = statSync(storeDir, { bigint: true });
  return {
    ino: String(s.ino),
    // Where there is none, some answer with the time of the last change. Told apart by the nanosecond: a new folder is often changed in its first millisecond.
    made: s.birthtimeNs > 0n && s.birthtimeNs < s.ctimeNs ? Number(s.birthtimeMs) : null,
    path: realpathSync(storeDir),
  };
}
export const hereNow = (storeDir: string): Here => ({ ...folderNow(storeDir), mark: markHere() });

export function sameFolder(was: Folder, now: Folder): boolean {
  const made = was.made === null || now.made === null ? null : Math.abs(was.made - now.made) <= ROUNDING_MS;
  if (was.ino === "0" || now.ino === "0") return was.ino === now.ino && was.path === now.path && made === true;
  return was.ino === now.ino && (made ?? was.path === now.path);
}

/** Is this the folder, on the computer, that was written down? */
export function isHere(storeDir: string, was: Here | null): boolean {
  try {
    const now = hereNow(storeDir);
    return was !== null && was.mark !== null && was.mark === now.mark && sameFolder(was, now);
  } catch {
    return false;
  }
}

export function readHere(said: unknown): Here | null {
  const h = said as Partial<Here> | null | undefined;
  return typeof h?.ino === "string" && typeof h.path === "string" && typeof h.mark === "string" && (h.made === null || typeof h.made === "number") ? { ino: h.ino, made: h.made, path: h.path, mark: h.mark } : null;
}

const noted = (store: Pick<Store, "syncRead">): Here | null =>
  store.syncRead((t) => {
    try {
      return readHere(JSON.parse(t.get(FOLDER) ?? "null"));
    } catch {
      return null;
    }
  });
/** Was this store signed in from this folder last, on this computer? False too when it never was. */
export const signedInHere = (store: Pick<Store, "dir" | "syncRead">): boolean => isHere(store.dir, noted(store));
/** The folder alone: a database put into another folder is not the one that folder's sign-in was for. */
export function notedFolder(store: Pick<Store, "dir" | "syncRead">): boolean {
  const was = noted(store);
  try {
    return was !== null && sameFolder(was, folderNow(store.dir));
  } catch {
    return false;
  }
}
/** Written down in the step that keeps the sign-in. */
export const noteHere = (t: SyncTables, storeDir: string): void => t.set(FOLDER, JSON.stringify({ ...folderNow(storeDir), mark: markHere(true) } satisfies Here));
