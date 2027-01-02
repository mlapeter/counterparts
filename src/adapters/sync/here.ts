/**
 * IS THIS STILL THE FOLDER that signed in? A store copied whole, to another
 * person's computer or to another of one's own, carries the sign-in with it,
 * and would go on in the first one's account, as the first one's computer. So
 * the folder is written down with the sign-in (`sync_state`, `ROUND.FOLDER`),
 * and in any other the sign-in counts as none.
 *
 * By its inode, and the time it was made where the disk keeps that: a folder
 * moved on one disk keeps both, a copy or one put back from a backup has others
 * and signs in once. Not by its device: that number changes with a restart.
 *
 * SOME DISKS GIVE NEW INODES (a network share, a mounted volume). Where the same
 * path was taken for another folder twice, it is known by its path from then on,
 * so nobody is asked for ever.
 */
import { realpathSync, statSync } from "node:fs";

import type { SyncTables } from "../../core/sync/tables.js";
import type { Store } from "../../core/store/index.js";

export interface Here {
  readonly ino: string;
  /** Made when, UTC ms. Null: this disk, or this runtime, doesn't say. */
  readonly made: number | null;
  readonly path: string;
  /** How often this path was taken for another folder. */
  readonly mistaken: number;
}

const ENOUGH = 2;
/** Runtimes and disks round the time differently. */
const ROUNDING_MS = 2_000;
const FOLDER = "round.folder";

export function hereNow(storeDir: string, was: Here | null = null): Here {
  const s = statSync(storeDir, { bigint: true });
  const path = realpathSync(storeDir);
  const now: Here = {
    ino: String(s.ino),
    // Where there is none, some answer with the time of the last change.
    made: s.birthtimeMs > 0n && s.birthtimeMs < s.ctimeMs ? Number(s.birthtimeMs) : null,
    path,
    mistaken: 0,
  };
  if (was === null || was.path !== path) return now;
  return { ...now, mistaken: was.mistaken + (same(was, now) ? 0 : 1) };
}

function same(was: Here, now: Here): boolean {
  if (was.mistaken >= ENOUGH || was.ino === "0" || now.ino === "0") return was.path === now.path;
  return was.ino === now.ino && (was.made === null || now.made === null || Math.abs(was.made - now.made) <= ROUNDING_MS);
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
  return typeof h?.ino === "string" && typeof h.path === "string" && typeof h.mistaken === "number" && (h.made === null || typeof h.made === "number") ? { ino: h.ino, made: h.made, path: h.path, mistaken: h.mistaken } : null;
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
export const noteHere = (t: SyncTables, storeDir: string): void => t.set(FOLDER, JSON.stringify(hereNow(storeDir, noted(t))));
