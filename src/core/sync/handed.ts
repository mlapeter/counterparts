/**
 * WHAT A SESSION WAS HANDED OF WHAT STAYS HERE (2027-01-01). A night has more
 * before it than its bundle: what it opened itself, and, run inside a session,
 * all that session was told while awake. Words of its own that don't say what
 * they come from rest on all of it (`page-cut.ts#had`, `night-drafts.ts`).
 *
 * WRITTEN (`note-handed.ts`) AT THE TWO DOORS every text passes: a tool's answer
 * (`mcp/server.ts#call`) and a hook's (`hook`). By the ids in it, and, since a
 * title or a passage may come without one, by the words of the memories that
 * stay. Ids only, under the session; a night takes its session's under its own
 * date. With nothing that stays, nothing is read or written; with sync off it
 * is written all the same, as what a night wrote then goes once sync is on.
 *
 * NOT SEEN: a memory told in other words, and one that first stayed after it was
 * read, where the account had it already.
 */
import { addDays } from "../time.js";
import { UNBOUND_SESSION } from "../types.js";
import { readJson } from "./tables.js";
import type { Store } from "../store/index.js";
import type { CalendarDate, Ref } from "./types.js";

export const BY_SESSION = "handed.by.";
export const BY_NIGHT = "handed.night.";
/** The session of what was handed before it could be told which one asked. */
export const NO_SESSION = UNBOUND_SESSION;

/** ONE ROW AN ID, its key the two together: two processes that note at once lose nothing of each other's. `since`: last handed then or later. */
export const handedAt = (store: Store, key: string, since = 0): readonly Ref[] =>
  (store.syncRead((t) => t.db.all<{ key: string; value: string }>("SELECT key, value FROM sync_state WHERE key > ? AND key < ?", `${key} `, `${key}!`)) ?? []).filter((r) => Number(r.value) >= since).map((r) => r.key.slice(key.length + 1));
/** For `note-handed.ts`. */
export const addHanded = (store: Store, key: string, ids: readonly Ref[]): void => {
  const now = store.now();
  const was = new Set(handedAt(store, key, now - AGAIN_MS));
  const fresh = ids.filter((id) => !was.has(id));
  if (fresh.length > 0) store.syncStep((t) => fresh.forEach((id) => t.set(`${key} ${id}`, String(now))));
};
/** So that not every answer writes. */
const AGAIN_MS = 3_600_000;

/** The days a dream or a reflection of this date can have read on: its own, the day it closes, and past midnight. */
export const nightDays = (date: CalendarDate | null): readonly CalendarDate[] => (date === null ? [] : [date, addDays(date, 1)]);
/** What `session` was handed. */
export const handedTo = (store: Store, session: string): readonly Ref[] => handedAt(store, `${BY_SESSION}${session}`);
/** What the nights of these days were. */
export const handedAtNight = (store: Store, days: readonly CalendarDate[]): readonly Ref[] => [...new Set(days.flatMap((d) => handedAt(store, `${BY_NIGHT}${d}`)))];
