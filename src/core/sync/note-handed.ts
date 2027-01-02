/** What a door hands a session, written down (`handed.ts` says why). Apart from it, so that what reads it (`made-from.ts`) isn't what this asks. */
import { folderOf } from "../store/prose.js";
import { BY_NIGHT, BY_SESSION, addHanded, handedAt } from "./handed.js";
import { hangsOnOnlyHere, isOnlyHere, madeFromAll } from "./made-from.js";
import { COMMON, tokens } from "./tokens.js";
import type { Store } from "../store/index.js";
import type { Ref } from "./types.js";

const RUN = 6;
const ID = /\b[a-z]{2,4}_[0-9a-f]{8,}\b/g;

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

/** Does it stay, or may it, by itself or for what it was made from? Only looked at: `Store#staying` writes down what it finds, and a door that tells of a memory decides nothing. */
export function mayStay(store: Store, id: Ref): boolean {
  const own = (x: Ref): boolean => {
    const row = store.row(x);
    return (store.syncRead((t) => t.whyHere(x)) ?? null) !== null || (row !== undefined && store.folderFenced(folderOf(row)) !== false);
  };
  if (own(id)) return true;
  const row = store.row(id);
  if (row === undefined || !store.foldersStay()) return false;
  const folder = (x: Ref): boolean => ((r) => r !== undefined && store.folderFenced(folderOf(r)) !== false)(store.row(x));
  for (const x of madeFromAll(store, row)) if (isOnlyHere(store, x) ? folder(x) : own(x)) return true;
  return hangsOnOnlyHere(store, row);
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
    if ((on && store.syncRead((t) => t.travelled(id)) !== true) || mayStay(store, id)) out.add(id);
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
    if (key !== null && ids.length > 0) addHanded(store, key, ids);
    const all = night ? [...new Set([...ids, ...(key === null ? [] : handedAt(store, key))])] : [];
    if (all.length > 0) addHanded(store, `${BY_NIGHT}${store.today()}`, all);
  } catch {
    /* nothing is refused for want of this */
  }
}
