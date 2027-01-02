/**
 * THE COPY MADE BEFORE SYNC WAS FIRST TURNED ON (`core/sync/merge/first.ts`)
 * has an end date of its own (2027-01-01), which the person is told. The
 * ordinary rotation goes by count, so on a computer that isn't used every day
 * it would keep this copy for months, with the words deleted since still in
 * it, and on one with more copies it would take it early. So the rotation
 * passes it over (`snapshots.ts`), and the worker removes it on its date, or
 * the first time it runs after. The other backups go by their own rule.
 */
import { lstatSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";

import { addDays, localDate } from "../../core/time.js";
import type { SyncTables } from "../../core/sync/tables.js";
import type { CalendarDate } from "../../core/sync/types.js";
import type { Store } from "../../core/store/index.js";
import { SNAPSHOT_NAME_RE, assertRotatableDir } from "../snapshots.js";
import { folderNow, sameFolder } from "./here.js";
import type { Folder } from "./here.js";

export const WAY_BACK_DAYS = 14;
/** In `sync_state`, which is never sent: where the copy is, and the day it goes. */
export const WAY_BACK = "round.wayBack";

export interface WayBack {
  readonly where: string;
  readonly until: CalendarDate;
  /** The memory folder it is a copy of: one copied with this note in it has no say over the first one's. */
  readonly of?: Folder;
  /** Of the memory that was here before this one (`carryWayBacks`): it goes on its day, and isn't this one's to go back to. */
  readonly aside?: true;
}

export function noteWayBack(store: Store, copy: { readonly at: number; readonly where: string }): WayBack {
  const w = { where: copy.where, until: addDays(localDate(copy.at, store.zone()), WAY_BACK_DAYS), of: folderNow(store.dir) };
  note(store, [...wayBacks(store).filter((x) => x.where !== w.where), w]);
  return w;
}
const note = (store: Store, all: readonly WayBack[]): void => store.syncStep((t) => t.set(WAY_BACK, all.length === 0 ? null : JSON.stringify(all)));

/** The copies that still have their date to come, or whose date has come and are still to go: more than one only after leaving an account. */
export function wayBacks(store: Pick<Store, "syncRead" | "dir">): readonly WayBack[] {
  const raw = store.syncRead((t) => t.get(WAY_BACK));
  if (raw === undefined || raw === null) return [];
  const said = JSON.parse(raw) as WayBack | WayBack[];
  return (Array.isArray(said) ? said : [said]).filter((w) => w.of === undefined || sameFolder(w.of, folderNow(store.dir)));
}

/**
 * An older copy takes the place of this memory (`import`), and no worker runs on the one set aside: the day each copy
 * goes is carried into the one in its place, with where the copy is by then. Without `of`: wherever that note is read,
 * the day it names was promised.
 */
export function carryWayBacks(t: SyncTables, all: readonly WayBack[], now: (where: string) => string): void {
  if (all.length > 0) t.set(WAY_BACK, JSON.stringify(all.map((w): WayBack => ({ where: now(w.where), until: w.until, aside: true }))));
}

const due = (store: Pick<Store, "zone">, w: WayBack, now: number): boolean => localDate(now, store.zone()) >= w.until;
export const wayBackDue = (store: Pick<Store, "syncRead" | "zone" | "now" | "dir">, now = store.now()): boolean => wayBacks(store).some((w) => due(store, w, now));

/**
 * Removes each once its day has come. Only a folder with a backup's name, in a
 * place backups may be rotated in. One that can't be removed keeps its note
 * and is tried again at the next run; one already gone is only forgotten.
 */
export function endWayBack(store: Store, now = store.now()): "none" | "removed" | "failed" {
  const all = wayBacks(store);
  const gone = all.filter((w) => due(store, w, now));
  if (gone.length === 0) return "none";
  const kept = gone.filter((w) => !removed(store, w));
  note(store, all.filter((w) => !gone.includes(w) || kept.includes(w)));
  return kept.length > 0 ? "failed" : "removed";
}
function removed(store: Store, w: WayBack): boolean {
  try {
    const there = lstatSync(w.where, { throwIfNoEntry: false });
    if (there === undefined) return true;
    const name = basename(w.where);
    if (!SNAPSHOT_NAME_RE.test(name) || !there.isDirectory()) return false;
    rmSync(join(assertRotatableDir(store.dir, dirname(w.where)), name), { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
}
