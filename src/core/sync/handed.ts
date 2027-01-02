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
import { readJson } from "./tables.js";
import type { Store } from "../store/index.js";
import type { CalendarDate, Ref } from "./types.js";

export const BY_SESSION = "handed.by.";
export const BY_NIGHT = "handed.night.";

export const handedAt = (store: Store, key: string): readonly Ref[] => {
  const json = store.syncRead((t) => t.get(key)) ?? undefined;
  const v = json === undefined ? null : (readJson(json) as unknown);
  return Array.isArray(v) ? v.filter((x): x is Ref => typeof x === "string") : [];
};
/** For `note-handed.ts`. */
export const addHanded = (store: Store, key: string, ids: readonly Ref[]): void => {
  const was = handedAt(store, key);
  const all = [...new Set([...was, ...ids])];
  if (all.length > was.length) store.syncStep((t) => t.set(key, JSON.stringify(all)));
};

/** The days a dream or a reflection of this date can have read on: its own, the day it closes, and past midnight. */
export const nightDays = (date: CalendarDate | null): readonly CalendarDate[] => (date === null ? [] : [date, addDays(date, 1)]);
/** What `session` was handed. */
export const handedTo = (store: Store, session: string): readonly Ref[] => handedAt(store, `${BY_SESSION}${session}`);
/** What the nights of these days were. */
export const handedAtNight = (store: Store, days: readonly CalendarDate[]): readonly Ref[] => [...new Set(days.flatMap((d) => handedAt(store, `${BY_NIGHT}${d}`)))];
