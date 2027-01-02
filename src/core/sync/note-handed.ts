/** What a door hands a session, written down (`handed.ts` says why). Apart from it, so that what reads it (`made-from.ts`) isn't what this asks. */
import { folderOf } from "../store/prose.js";
import { BY_NIGHT, BY_SESSION, NO_SESSION, addHanded, handedAt, handedTo } from "./handed.js";
import { hangsOnOnlyHere, isOnlyHere, madeFromAll } from "./made-from.js";
import { COMMON, tokens } from "./tokens.js";
import type { Store } from "../store/index.js";
import type { SyncTables } from "./tables.js";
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

const tells = (words: readonly string[]): boolean => words.filter((w) => w.length >= 3 && !COMMON.has(w)).length >= 2;

/**
 * WHICH OF MANY MEMORIES A TEXT HAS WORDS OF, in a process that was just begun: every hook is one, and the person waits
 * for it. So what is made ready is the text's (short), not the memories' (3,000 took half a second), and nothing of
 * either is kept on disk, where an erase would have to find it. Each memory is read once, letter by letter, as `tokens`
 * reads it: one with enough of the text's pairs of words in a row is then compared in earnest. To pass one over that
 * has them would be a fault; to look at one in vain costs a little.
 */
const BITS = 1 << 17;
class Pairs {
  private readonly has = new Uint8Array(BITS);
  /** Words with other letters than a to z, which may be written in several ways: what each is, asked once. */
  private readonly other = new Map<string, readonly number[]>();
  some = false;

  constructor(texts: readonly (readonly string[])[]) {
    for (const words of texts) {
      for (let i = 1; i < words.length; i += 1) this.has[pair(hash(words[i - 1]!), hash(words[i]!))] = 1;
      if (words.length > 1) this.some = true;
    }
  }

  /** May `s` have `RUN` words in a row that the text has, or be shorter and wholly in it (`whole`: only that)? */
  mayShare(s: string, whole: boolean): boolean {
    const has = this.has;
    const end = s.length;
    let last = 0;
    let words = 0;
    let row = 0;
    let gap = false;
    for (let i = 0; i < end; ) {
      let c = s.charCodeAt(i);
      let low = c < 128 ? LOW[c]! : between(c) ? 0 : 1;
      if (low === 0) {
        i += 1;
        // A possessive's ending is no word.
        if ((c === 39 || c === 0x2019) && i < end && (s.charCodeAt(i) | 32) === 115 && !inWord(s.charCodeAt(i + 1))) i += 1;
        continue;
      }
      const from = i;
      let h = 0;
      let plain = true;
      do {
        if (low === 1) plain = false;
        h = (Math.imul(h, 31) + low) | 0;
        i += 1;
        if (i === end) break;
        c = s.charCodeAt(i);
        low = c < 128 ? LOW[c]! : between(c) ? 0 : 1;
      } while (low !== 0);
      // An id is no word either, and what stands around it stands together: left to the real comparison. Known by what
      // comes after its letters: a rare sign before them may look like a part of the word.
      if (c === 95 && i - from >= 3 && isId(s, i)) return true;
      const parts = plain ? null : this.ofOther(s.slice(from, i));
      for (let k = 0; k < (parts === null ? 1 : parts.length); k += 1) {
        if (parts !== null) h = parts[k]!;
        if (words > 0) {
          if (has[pair(last, h)] === 1) row += 1;
          else {
            gap = true;
            row = 0;
          }
          if (whole ? gap : row >= RUN - 1) return !whole;
        }
        words += 1;
        last = h;
      }
    }
    return !gap && words > 1 && (whole || words < RUN);
  }

  private ofOther(word: string): readonly number[] {
    let is = this.other.get(word);
    if (is === undefined) this.other.set(word, (is = tokens(word).map(hash)));
    return is;
  }
}
const hash = (w: string): number => {
  let h = 0;
  for (let k = 0; k < w.length; k += 1) h = (Math.imul(h, 31) + w.charCodeAt(k)) | 0;
  return h;
};
const pair = (a: number, b: number): number => ((Math.imul(a, 33) ^ b) >>> 0) % BITS;
/** Of ASCII: a letter or a digit, small; 0 for what stands between words. */
const LOW = Uint8Array.from({ length: 128 }, (_, c) => (c >= 65 && c <= 90 ? c + 32 : (c >= 97 && c <= 122) || (c >= 48 && c <= 57) ? c : 0));
const inWord = (c: number): boolean => c === 95 || (c < 128 && LOW[c] !== 0);
/** Of the rest: the usual dashes, quotes and spaces. Any other is left to `tokens`. */
const between = (c: number): boolean => (c >= 0x2000 && c <= 0x205f && c !== 0x2017) || c === 0xa0 || c === 0xab || c === 0xbb || c === 0xb7 || c === 0xd7;
const ID_TAIL = /_[0-9a-f]{8,}/iy;
function isId(s: string, at: number): boolean {
  ID_TAIL.lastIndex = at;
  return ID_TAIL.test(s);
}

/** The memories that stay, by themselves or by their folder, that `texts` has words of: six in a row, or all of a title or a shorter one. */
export function saidOf(store: Store, texts: readonly string[]): Ref[] {
  const words = texts.map(tokens).filter((w) => w.length > 1);
  const pairs = new Pairs(words);
  if (!pairs.some) return [];
  const all = store.syncRead((t) =>
    t.db.all<{ id: string; title: string | null; body: string }>(
      "SELECT m.id, m.title, m.body FROM memories m WHERE m.id IN (SELECT memory_id FROM sync_local) OR m.origin_scope IN (SELECT value FROM json_each(?))",
      JSON.stringify(store.foldersSet().map(([folder]) => folder)),
    ),
  ) ?? [];
  let runs: Set<string> | null = null;
  const inRow = (): Set<string> => (runs ??= new Set(words.flatMap((w) => Array.from({ length: Math.max(0, w.length - RUN + 1) }, (_, i) => w.slice(i, i + RUN).join(" ")))));
  let joined: readonly string[] | null = null;
  const says = (w: readonly string[]): boolean => tells(w) && (joined ??= words.map((x) => ` ${x.join(" ")} `)).some((x) => x.includes(` ${w.join(" ")} `));
  const has = (m: { readonly title: string | null; readonly body: string }): boolean => {
    if (m.title !== null && pairs.mayShare(m.title, true)) {
      const title = tokens(m.title);
      if (title.length <= 2 * RUN && says(title)) return true;
    }
    if (!pairs.mayShare(m.body, false)) return false;
    const body = tokens(m.body);
    if (body.length < RUN) return says(body);
    for (let i = 0; i + RUN <= body.length; i += 1) if (inRow().has(body.slice(i, i + RUN).join(" ")) && tells(body.slice(i, i + RUN))) return true;
    return false;
  };
  return all.filter(has).map((m) => m.id);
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
  if (store.foldersStay()) for (const id of saidOf(store, texts)) out.add(id);
  return [...out];
}

/**
 * WHO IS HANDED IT. Claude Code starts the memory server without saying for which session, and only a first claim binds
 * it: until then `find` looks for it, asked only when there is something to note. What was handed before that is kept by
 * the server itself as well (`early`), and is its night's when one begins. Found by nobody, it is noted under no name,
 * and a night of such a server's takes what stands there of the last days.
 */
export interface Who {
  readonly session: string | null;
  readonly find?: () => string | null;
  readonly early?: Set<Ref>;
}
const DAYS_MS = 72 * 3_600_000;

/** `said`: what a door hands `who` now. `night`: a part of the night is under way in it. Never throws. */
export function noteHanded(store: Store, who: Who, said: unknown, night: boolean): void {
  try {
    if (store.observer || store.syncRead(() => true) !== true) return;
    if (!store.foldersStay() && store.syncRead((t) => t.on()) !== true) return;
    const ids = keptIn(store, said);
    const named = who.session === null || who.session === "" ? null : who.session;
    if (ids.length > 0) {
      if (named === null) for (const id of ids) who.early?.add(id);
      addHanded(store, `${BY_SESSION}${named ?? who.find?.() ?? NO_SESSION}`, ids);
    }
    if (!night) return;
    const before = [...(named === null ? [] : handedTo(store, named)), ...(who.early === undefined ? [] : [...who.early, ...handedAt(store, `${BY_SESSION}${NO_SESSION}`, store.now() - DAYS_MS)])];
    const all = [...new Set([...ids, ...before])];
    if (all.length > 0) addHanded(store, `${BY_NIGHT}${store.today()}`, all);
  } catch {
    /* nothing is refused for want of this */
  }
}

/** When old notes were last looked at. */
const TIDIED = "tidied.handed";
const DAY_MS = 24 * 3_600_000;
const OLD_MS = 30 * DAY_MS;
/**
 * ONCE A DAY, IN A ROUND: a note a month old goes once its memory is gone, or may travel. One of a memory that stays is
 * kept however old, since what a night wrote with it before it is asked for whenever that night is told of again.
 */
export function tidyHanded(store: Store, t: SyncTables): void {
  const now = store.now();
  if (now - Number(t.get(TIDIED) ?? 0) < DAY_MS) return;
  t.set(TIDIED, String(now));
  const stays = new Map<Ref, boolean>();
  for (const { key } of t.db.all<{ key: string }>("SELECT key FROM sync_state WHERE key > 'handed.' AND key < 'handed/' AND CAST(value AS INTEGER) < ?", now - OLD_MS)) {
    const id = key.slice(key.lastIndexOf(" ") + 1);
    if (!stays.has(id)) stays.set(id, store.row(id) !== undefined && !store.isErased(id) && mayStay(store, id));
    if (stays.get(id) !== true) t.set(key, null);
  }
}
