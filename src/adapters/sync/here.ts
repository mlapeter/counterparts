/**
 * IS THIS STILL THE FOLDER that signed in? A store copied whole, to another
 * person's computer or to another of one's own, carries the sign-in with it,
 * and would go on in the first one's account, as the first one's computer. So
 * the folder is written down with the sign-in (`sync_state`, `ROUND.FOLDER`),
 * and in any other the sign-in counts as none.
 *
 * By its inode, and the time it was made where the disk keeps that: a folder
 * moved on one disk keeps both. One copied file by file, or put back from a
 * backup, has others and signs in once. Not by its device: that number changes
 * with a restart. Where a disk gives no inode, by its path and that time both.
 *
 * NEVER BY THE PATH ALONE: a copy lies at the same one on another computer
 * (/root, one username on two Macs). So a disk that gives new inodes (some
 * network shares and mounted volumes) asks each time.
 *
 * NOT CAUGHT: a disk copied block by block, or the image of a virtual machine or
 * a container. The folder in it is the same in all of this, and stays signed in.
 */
import { realpathSync, statSync } from "node:fs";

import type { SyncTables } from "../../core/sync/tables.js";
import type { Store } from "../../core/store/index.js";

export interface Here {
  readonly ino: string;
  /** Made when, UTC ms. Null: this disk, or this runtime, doesn't say. */
  readonly made: number | null;
  readonly path: string;
}

/** Runtimes and disks round the time differently. */
const ROUNDING_MS = 2_000;
const FOLDER = "round.folder";

export function hereNow(storeDir: string): Here {
  const s = statSync(storeDir, { bigint: true });
  return {
    ino: String(s.ino),
    // Where there is none, some answer with the time of the last change.
    made: s.birthtimeMs > 0n && s.birthtimeMs < s.ctimeMs ? Number(s.birthtimeMs) : null,
    path: realpathSync(storeDir),
  };
}

export function same(was: Here, now: Here): boolean {
  const made = was.made === null || now.made === null ? null : Math.abs(was.made - now.made) <= ROUNDING_MS;
  if (was.ino === "0" || now.ino === "0") return was.ino === now.ino && was.path === now.path && made === true;
  return was.ino === now.ino && made !== false;
}

export function isHere(storeDir: string, was: Here | null): boolean {
  try {
    return was !== null && same(was, hereNow(storeDir));
  } catch {
    return false;
  }
}

export function readHere(said: unknown): Here | null {
  const h = said as Partial<Here> | null | undefined;
  return typeof h?.ino === "string" && typeof h.path === "string" && (h.made === null || typeof h.made === "number") ? { ino: h.ino, made: h.made, path: h.path } : null;
}

const noted = (t: SyncTables): Here | null => {
  try {
    return readHere(JSON.parse(t.get(FOLDER) ?? "null"));
  } catch {
    return null;
  }
};
/** Is this the folder that was signed in from last? False too when none was. */
export const signedInHere = (store: Pick<Store, "dir" | "syncRead">): boolean => isHere(store.dir, store.syncRead(noted));
/** Written down in the step that keeps the sign-in. */
export const noteHere = (t: SyncTables, storeDir: string): void => t.set(FOLDER, JSON.stringify(hereNow(storeDir)));
