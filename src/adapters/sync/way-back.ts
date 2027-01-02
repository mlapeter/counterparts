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
import type { CalendarDate } from "../../core/sync/types.js";
import type { Store } from "../../core/store/index.js";
import { SNAPSHOT_NAME_RE, assertRotatableDir } from "../snapshots.js";

export const WAY_BACK_DAYS = 14;
/** In `sync_state`, which is never sent: where the copy is, and the day it goes. */
export const WAY_BACK = "round.wayBack";

export interface WayBack {
  readonly where: string;
  readonly until: CalendarDate;
}

export function noteWayBack(store: Store, copy: { readonly at: number; readonly where: string }): WayBack {
  const w = { where: copy.where, until: addDays(localDate(copy.at, store.zone()), WAY_BACK_DAYS) };
  store.syncStep((t) => t.set(WAY_BACK, JSON.stringify(w)));
  return w;
}

/** The copy that still has its date to come, or whose date has come and is still to go. */
export function wayBack(store: Pick<Store, "syncRead">): WayBack | null {
  const raw = store.syncRead((t) => t.get(WAY_BACK));
  return raw === undefined || raw === null ? null : (JSON.parse(raw) as WayBack);
}

export function wayBackDue(store: Pick<Store, "syncRead" | "zone" | "now">, now = store.now()): boolean {
  const w = wayBack(store);
  return w !== null && localDate(now, store.zone()) >= w.until;
}

/**
 * Removes it once its day has come. Only a folder with a backup's name, in a
 * place backups may be rotated in. One that can't be removed keeps its note
 * and is tried again at the next run; one already gone is only forgotten.
 */
export function endWayBack(store: Store, now = store.now()): "none" | "removed" | "failed" {
  const w = wayBack(store);
  if (w === null || !wayBackDue(store, now)) return "none";
  try {
    const name = basename(w.where);
    if (!SNAPSHOT_NAME_RE.test(name)) return "failed";
    const there = lstatSync(w.where, { throwIfNoEntry: false });
    if (there !== undefined) {
      if (!there.isDirectory()) return "failed";
      rmSync(join(assertRotatableDir(store.dir, dirname(w.where)), name), { recursive: true, force: true });
    }
  } catch {
    return "failed";
  }
  store.syncStep((t) => t.set(WAY_BACK, null));
  return "removed";
}
