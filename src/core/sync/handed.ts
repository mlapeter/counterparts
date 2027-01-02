/**
 * WHAT A SESSION WAS HANDED OF WHAT STAYS HERE (2027-01-01). A night has more
 * before it than its bundle: what it opened itself, and, run inside a session,
 * all that session was told while awake. Words of its own that don't say what
 * they come from rest on all of it (`page-cut.ts#had`, `night-drafts.ts`).
 *
 * WRITTEN AT THE TWO DOORS every text passes: a tool's answer
 * (`mcp/server.ts#call`) and a hook's (`hook`). By the ids in it, and, since a
 * title or a passage may come without one, by the words of the memories that
 * stay. Ids only, under the session; a night takes its session's under its own
 * date. With nothing that stays, nothing is read or written; with sync off it
 * is written all the same, as what a night wrote then goes once sync is on.
 *
 * NOT SEEN: a memory told in other words, and one that first stayed after it was
 * read, where the account had it already.
 */
import { COMMON, tokens } from "./tokens.js";
import { readJson } from "./tables.js";
import { addDays } from "../time.js";
import type { Store } from "../store/index.js";
import type { CalendarDate, Ref } from "./types.js";

const BY_SESSION = "handed.by.";
const BY_NIGHT = "handed.night.";
const RUN = 6;
const ID = /\b[a-z]{2,4}_[0-9a-f]{8,}\b/g;

const at = (store: Store, key: string): readonly Ref[] => {
  const json = store.syncRead((t) => t.get(key)) ?? undefined;
  const v = json === undefined ? null : (readJson(json) as unknown);
  return Array.isArray(v) ? v.filter((x): x is Ref => typeof x === "string") : [];
};
const add = (store: Store, key: string, ids: readonly Ref[]): void => {
  const was = at(store, key);
  const all = [...new Set([...was, ...ids])];
  if (all.length > was.length) store.syncStep((t) => t.set(key, JSON.stringify(all)));
};

/** Every string of an answer, apart. */
function stringsOf(v: unknown, out: string[] = []): string[] {
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) for (const x of v) stringsOf(x, out);
  else if (v !== null && typeof v === "object") for (const x of Object.values(v)) stringsOf(x, out);
  return out;
}

/** The words that tell one of the memories that stay: runs of its text, and its title. */
interface Kept {
  readonly of: string;
  readonly runs: ReadonlyMap<string, readonly Ref[]>;
  readonly sizes: readonly number[];
}
const KEPT = new WeakMap<Store, Kept>();
function keptWords(store: Store): Kept {
  const folders = JSON.stringify(store.foldersSet());
  const sql = (what: string): string => `SELECT ${what} FROM memories m WHERE m.id IN (SELECT memory_id FROM sync_local) OR m.origin_scope IN (SELECT value FROM json_each(?))`;
  const names = JSON.stringify(store.foldersSet().map(([folder]) => folder));
  const n = store.syncRead((t) => t.db.get(sql("COUNT(*) AS n, MAX(m.updated_at) AS at, MAX(m.rowid) AS r"), names));
  const of = `${folders} ${JSON.stringify(n)}`;
  const known = KEPT.get(store);
  if (known?.of === of) return known;
  const runs = new Map<string, Ref[]>();
  const sizes = new Set<number>();
  const note = (words: readonly string[], id: Ref): void => {
    const key = words.join(" ");
    sizes.add(words.length);
    const ids = runs.get(key);
    if (ids === undefined) runs.set(key, [id]);
    else if (!ids.includes(id)) ids.push(id);
  };
  const tells = (words: readonly string[]): boolean => words.filter((w) => w.length >= 3 && !COMMON.has(w)).length >= 2;
  for (const m of store.syncRead((t) => t.db.all<{ id: string; title: string | null; body: string }>(sql("m.id, m.title, m.body"), names)) ?? []) {
    const title = tokens(m.title ?? "");
    if (title.length <= 2 * RUN && tells(title)) note(title, m.id);
    const body = tokens(m.body);
    if (body.length < RUN) {
      if (tells(body)) note(body, m.id);
    } else for (let i = 0; i + RUN <= body.length; i += 1) if (tells(body.slice(i, i + RUN))) note(body.slice(i, i + RUN), m.id);
  }
  const next = { of, runs, sizes: [...sizes] };
  KEPT.set(store, next);
  return next;
}

/** The memories that stay whose id or words are in this. */
function keptIn(store: Store, said: unknown): Ref[] {
  const texts = stringsOf(said);
  if (texts.length === 0) return [];
  const out = new Set<Ref>();
  const on = store.syncRead((t) => t.on()) === true;
  for (const id of new Set(texts.flatMap((s) => s.match(ID) ?? []))) {
    if (store.row(id) === undefined) continue;
    // One the account doesn't have yet may still come to stay.
    if (store.staying(id) !== null || (on && store.syncRead((t) => t.travelled(id)) !== true)) out.add(id);
  }
  if (store.foldersStay()) {
    const kept = keptWords(store);
    if (kept.runs.size > 0) for (const s of texts) {
      const words = tokens(s);
      for (const n of kept.sizes) for (let i = 0; i + n <= words.length; i += 1) for (const id of kept.runs.get(words.slice(i, i + n).join(" ")) ?? []) out.add(id);
    }
  }
  return [...out];
}

/** `said`: what a door hands `session` now. `night`: a part of the night is under way in it. Never throws. */
export function noteHanded(store: Store, session: string | null, said: unknown, night: boolean): void {
  try {
    if (store.observer || store.syncRead(() => true) !== true) return;
    if (!store.foldersStay() && store.syncRead((t) => t.on()) !== true) return;
    const ids = keptIn(store, said);
    const key = session === null || session === "" ? null : `${BY_SESSION}${session}`;
    if (key !== null && ids.length > 0) add(store, key, ids);
    const all = night ? [...new Set([...ids, ...(key === null ? [] : at(store, key))])] : [];
    if (all.length > 0) add(store, `${BY_NIGHT}${store.today()}`, all);
  } catch {
    /* nothing is refused for want of this */
  }
}

/** The days a dream or a reflection of this date can have read on: its own, the day it closes, and past midnight. */
export const nightDays = (date: CalendarDate | null): readonly CalendarDate[] => (date === null ? [] : [date, addDays(date, 1)]);
/** What `session` was handed. */
export const handedTo = (store: Store, session: string): readonly Ref[] => at(store, `${BY_SESSION}${session}`);
/** What the nights of these days were. */
export const handedAtNight = (store: Store, days: readonly CalendarDate[]): readonly Ref[] => [...new Set(days.flatMap((d) => at(store, `${BY_NIGHT}${d}`)))];
