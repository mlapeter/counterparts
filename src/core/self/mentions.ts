/**
 * WHERE ELSE A DELETED MEMORY IS MENTIONED (DEL1, 2026-12-10; board #137,
 * Mike's option 1 with "remove it now").
 *
 * Deleting a memory takes the memory away, and WS1/WS2 keep its words and
 * its title out of the wake and every title line. What they leave is the text
 * I wrote ABOUT it: my page, a chapter's summary, a handoff. This module finds
 * those sentences and keeps a record of them, so that
 *
 *   1. the delete's answer can say where else it is mentioned, by place only
 *      (my page and how many sentences, a summary by its chapter's address and
 *      date, a handoff by its folder), never by the words;
 *   2. the wake leaves those sentences out from the delete on (`Self#wakePage`,
 *      the wake's handoffs, Today so far's summaries), while the stored text
 *      waits for the night;
 *   3. the night's page writer is told which sentences of its page to write
 *      without, and what is still there afterwards is cut
 *      (`Counterpart#cutMentions`), as "remove it now" cuts it at once.
 *
 * HOW A SENTENCE IS FOUND: by the memory's id where it is cited (the page's
 * claims, an id written into a handoff), and otherwise by its DISTINCTIVE
 * words: words of the memory that few memories in the store hold
 * (`docFrequency`). A sentence holding two of them, or most of whose words are
 * the memory's, mentions it. A heuristic, and a narrow one on purpose: a
 * sentence it misses is left as it was; one it takes wrongly is cut, and the
 * night writes the page again around it.
 *
 * THE RECORD HOLDS NO WORDS (§16 G9, as the removal record): the deleted id,
 * and each sentence by its key (`page.ts#claimKey`, a hash of the whole
 * sentence) under the row it is in. The words are read only while the memory
 * is still there to read (a hold's 24 hours, or before the console's erase);
 * after that, the keys are what the night has.
 *
 * Reads, and writes its one meta key; the cuts themselves go through the
 * page's door (`Self#cutPage`), `store.revise`/`archive` and the handoff's
 * retire, from `Counterpart#cutMentions`.
 */
import { basename } from "node:path";

import { HANDOFF_META_SCOPE, HANDOFF_META_WRITTEN_AT, liveHandoffRows } from "../handoff/index.js";
import type { Store } from "../store/index.js";
import { claimKey, cutSentences, pageClaims, readStoredPage } from "./page.js";
import type { SelfPage } from "./page.js";
import { isChapterRow, normTitle } from "./deleted-titles.js";
import { contentWords } from "./set-down.js";
import { summaryOf } from "./summaries.js";

/** The archive reason of a chapter summary that had nothing left once a deleted memory's sentences were cut. */
export const MENTION_CUT_REASON = "deleted-mention";

/** The `revise` reason of a cut: the version it keeps holds the words it took (an "earlier" reader skips it). */
export const MENTION_CUT_REVISE_REASON = "cut: what a deleted memory said";

/** What a summary or handoff cut to nothing says, before it is archived or retired: none of the old words. */
export const MENTION_CUT_BODY = "(Cut: it told only of a memory since deleted.)";

/** The meta key holding the record (JSON: `MentionItem[]`). */
export const MENTIONS_KEY = "self.mentions";

/** Working defaults, held lightly (DEL1). */
export const MENTIONS_TUNABLES = {
  /**
   * BELOW THIS MANY MEMORIES, BY CITATION ONLY (fix round, 2026-12-10): in a
   * young store nearly every word is held by a few memories, so "rare" says
   * nothing ("Portland" and "March" took an unrelated page sentence in a
   * 40-memory store). There a sentence mentions the memory only by its id.
   */
  MIN_WORD_STORE: 100,
  /**
   * A word is distinctive when at most `max(RARE_DF_FLOOR, RARE_SHARE · size)`
   * other memories hold it (not the memory itself, nor my page) — its chapter
   * and that chapter's summary are usually two of them. Measured 2026-12-10 on a 13,479-memory copy (60 sampled, two
   * shared words): at 5, 7 were found, each in one same-day summary; at
   * `max(8, 1%)`, 44, up to 20 summaries for one.
   */
  RARE_DF_FLOOR: 3,
  RARE_SHARE: 0.0004,
  /** Distinctive words a sentence must share with the memory. */
  KEY_SHARED: 3,
  /** A settled item is kept this long, for an undo's answer, then let go. */
  KEEP_MS: 7 * 24 * 60 * 60 * 1000,
  /** The record's bound (unsettled items are never the ones let go). */
  ITEMS_MAX: 200,
};

/** A memory's words, while they can be read. */
export interface MemoryWords {
  readonly title?: string | null;
  readonly body: string;
}

/** One deleted memory's places, as recorded: ids and sentence keys, never words. */
export interface MentionItem {
  readonly id: string;
  readonly at: number;
  /** Keys of page sentences (the page whole and its short version). */
  readonly page: readonly string[];
  /** Chapter summary row id → keys of its sentences. */
  readonly summaries: Readonly<Record<string, readonly string[]>>;
  /** Handoff row id → keys of its sentences. */
  readonly handoffs: Readonly<Record<string, readonly string[]>>;
  /** Journal (episode) row id → keys of its chapters' sentences (DEL2). */
  readonly chapters: Readonly<Record<string, readonly string[]>>;
  /** Keys of day's-end summary sentences (hidden for good: `DAY_KEYS_KEY`). */
  readonly days: readonly string[];
  /** When something was cut for it ("remove it now", or the night). */
  readonly cutAt: number | null;
  /** When the night handled it: nothing of it is left to cut. */
  readonly settledAt: number | null;
}

/** Where a memory is mentioned, as found now. Places and keys only. */
export interface Mentions {
  readonly page: readonly string[];
  readonly summaries: readonly { readonly id: string; readonly episodeId: string; readonly chapter: number; readonly date: string; readonly keys: readonly string[] }[];
  /** `of`: an earlier version of that handoff, kept as its own entry; told as one place with it. */
  readonly handoffs: readonly { readonly id: string; readonly scope: string; readonly keys: readonly string[]; readonly of?: string }[];
  /** Journal chapters (DEL2): the episode, the date it was last written, the keys. */
  readonly chapters: readonly { readonly id: string; readonly date: string; readonly keys: readonly string[] }[];
  /** Day's-end summaries, by the date each tells. */
  readonly days: readonly { readonly about: string; readonly keys: readonly string[] }[];
  /**
   * Keys of page sentences that say it in its own words (`store/page-words.ts`), and not in `page`. Counted, not recorded:
   * the page is read without them from the delete on, and the erase takes them, or an undo shows them again.
   */
  readonly quoted?: readonly string[];
  /**
   * In a store too young to look by words: the chapters, summaries and handoffs that say it word for word. Named and
   * left: each is a memory of its own, and can be deleted by itself.
   */
  readonly quotedIn?: Pick<Mentions, "summaries" | "handoffs" | "chapters">;
  /** True when the words were there to look by and the store is too young to (`MIN_WORD_STORE`): only citations were looked for. */
  readonly citationsOnly?: boolean;
}

export const NO_MENTIONS: Mentions = { page: [], summaries: [], handoffs: [], chapters: [], days: [] };

/** The handoffs it is mentioned in, each once however many earlier versions of it hold the sentence. */
function handoffPlaces(m: Mentions): Mentions["handoffs"][number][] {
  const seen = new Map<string, Mentions["handoffs"][number]>();
  for (const h of m.handoffs) if (!seen.has(h.of ?? h.id)) seen.set(h.of ?? h.id, h);
  return [...seen.values()];
}

const pageCount = (m: Mentions): number => m.page.length + (m.quoted?.length ?? 0);

export function mentionCount(m: Mentions): number {
  return pageCount(m) + m.summaries.length + handoffPlaces(m).length + m.chapters.length + m.days.length;
}

// ── the matcher ─────────────────────────────────────────────────────────────

/** The memory's words, as written, a word each (the stems are `contentWords`'). */
function surfaceWords(text: string): string[] {
  const out: string[] = [];
  for (const m of text.toLowerCase().replace(/[’‘]/g, "'").matchAll(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu)) {
    const w = m[0].replace(/'s$/, "").replace(/^-+|-+$/g, "");
    if (w.length > 0) out.push(w);
  }
  return out;
}

/** Words nearly every memory holds: an index that has none of them is not there. */
const INDEX_PROBE = ["the", "and"] as const;

/**
 * A word that can be distinctive: Latin letters, digits, an apostrophe or a
 * hyphen. Text in other scripts may not split into words at all (Chinese,
 * Japanese and Thai write none apart), and a run of it would read as rare at
 * any size; a memory in it is found by its id alone.
 */
const LATIN_WORD = /^[\p{Script=Latin}\p{N}'-]+$/u;

/**
 * The memory's distinctive words, stemmed: Latin-script words few memories
 * hold, relative to the store's size. Empty below `MIN_WORD_STORE` memories,
 * with no index, or when the memory has fewer than `KEY_SHARED` of them.
 */
function distinctive(store: Store, text: string, page: string | null): Set<string> {
  const t = MENTIONS_TUNABLES;
  const byStem = new Map<string, string>();
  for (const w of surfaceWords(text)) {
    if (!LATIN_WORD.test(w)) continue;
    const stem = [...contentWords(w)][0];
    if (stem !== undefined && !byStem.has(stem)) byStem.set(stem, w);
  }
  if (byStem.size < t.KEY_SHARED) return new Set();
  let df = new Map<string, number>();
  let size = 0;
  try {
    size = store.list({ type: "memory", archived: false }).length;
    if (size < t.MIN_WORD_STORE) return new Set();
    // THE INDEX MUST BE THERE TO SAY WHAT IS RARE: with none (a cache not yet
    // built, an observer's handle) every word reads as held by nobody, and
    // every sentence would match. Then the id alone finds a mention.
    if (store.docFrequency([...INDEX_PROBE]).size === 0) return new Set();
    df = store.docFrequency([...byStem.values()]);
  } catch {
    return new Set();
  }
  const rare = Math.max(t.RARE_DF_FLOOR, Math.ceil(size * t.RARE_SHARE));
  // NOT COUNTED AGAINST A WORD: the memory itself (still indexed while it is
  // held) and my page, which is where the mention is being looked for.
  const onPage = page === null ? new Set<string>() : contentWords(page);
  const out = new Set<string>();
  for (const [stem, w] of byStem) {
    const held = (df.get(w) ?? 0) - 1 - (onPage.has(stem) ? 1 : 0);
    if (held <= rare) out.add(stem);
  }
  return out.size < t.KEY_SHARED ? new Set() : out;
}

/**
 * DOES THIS SENTENCE MENTION THE MEMORY? Its id written in it, or
 * `KEY_SHARED` of its distinctive words. `doc` null (the words are gone): the
 * id only. Built once per memory.
 */
export function mentionMatcher(store: Store, id: string, doc: MemoryWords | null, page: string | null = null): (sentence: string) => boolean {
  const keys = doc === null ? new Set<string>() : distinctive(store, `${doc.title ?? ""}\n${doc.body}`, page);
  // A chapter's or summary's title is its episode's: quoting it is no mention of this row (review of #1003).
  const title = isChapterRow(store.row(id)) ? null : quotableTitle(doc);
  return (sentence) => {
    if (sentence.includes(id)) return true;
    if (title !== null && quotesTitle(sentence, title)) return true;
    if (keys.size === 0) return false;
    let key = 0;
    for (const w of contentWords(sentence)) if (keys.has(w)) key += 1;
    return key >= MENTIONS_TUNABLES.KEY_SHARED;
  };
}

/**
 * ITS TITLE, QUOTED (DEL2, 2026-12-15): a sentence that holds the memory's
 * title as a phrase mentions it, in a store of any size — the one way below
 * `MIN_WORD_STORE` (every new claude.ai store) to find a mention that does
 * not cite the id. Only a title long enough to be specific
 * (`TITLE_PHRASE_WORDS`, `TITLE_PHRASE_CHARS`, normalized).
 */
export const TITLE_PHRASE_WORDS = 3;
export const TITLE_PHRASE_CHARS = 15;

function quotableTitle(doc: MemoryWords | null): string | null {
  const t = normTitle(doc?.title ?? "");
  if (t.length < TITLE_PHRASE_CHARS || t.split(" ").length < TITLE_PHRASE_WORDS) return null;
  return t;
}

function quotesTitle(sentence: string, title: string): boolean {
  return ` ${normTitle(sentence)} `.includes(` ${title} `);
}

/** The keys of `body`'s sentences `hit` takes. */
function keysIn(body: string, hit: (s: string) => boolean): string[] {
  const out: string[] = [];
  for (const s of pageClaims(body)) if (hit(s)) out.push(claimKey(s));
  return [...new Set(out)];
}

/** A day's-end summary as `findMentions` reads it: the date it tells, and its words. */
export interface DayTold {
  readonly about: string;
  readonly text: string;
}

/** The page's sentences that say it in its own words, its short version's too. */
function quotedKeys(store: Store, id: string): string[] {
  const page = readStoredPage(store);
  if (page === null) return [];
  return sayingIt(store, id, [page.body, ...(page.short === null ? [] : [page.short.body])]);
}

/** Keys of the sentences of these texts that say it in its own words. */
export function sayingIt(store: Store, id: string, texts: readonly string[]): string[] {
  const left = store.pageTextsWithout(id, texts);
  return [...new Set(texts.flatMap((text, i) => {
    const stays = new Set(pageClaims(left[i] ?? text).map(claimKey));
    return pageClaims(text).map(claimKey).filter((k) => !stays.has(k));
  }))];
}

/**
 * WHERE THE MEMORY IS MENTIONED NOW: the page's sentences (cited, or by its
 * words; its short version too), each live chapter summary and each live
 * handoff that holds one, and each day's-end summary in `days` (the caller
 * reads them: `writer.ts#daySummaries`). The memory itself, and anything
 * denied, is never a place. `doc` null: by its id only. Never throws.
 */
export function findMentions(store: Store, id: string, doc: MemoryWords | null, page: SelfPage | null, days: readonly DayTold[] = []): Mentions {
  try {
    const hit = mentionMatcher(store, id, doc, page?.body ?? null);
    const denied = new Set(store.deniedIds());
    const pageKeys = new Set<string>();
    if (page !== null) {
      for (const k of keysIn(page.body, hit)) pageKeys.add(k);
      if (page.short !== null) for (const k of keysIn(page.short.body, hit)) pageKeys.add(k);
      for (const c of page.trace?.claims ?? []) if (c.cites.includes(id)) pageKeys.add(claimKey(c.text));
    }
    let young = false;
    try {
      young = doc !== null && store.list({ type: "memory", archived: false }).length < MENTIONS_TUNABLES.MIN_WORD_STORE;
    } catch {
      young = false;
    }
    const quotedIn = { summaries: [] as Mentions["summaries"][number][], handoffs: [] as Mentions["handoffs"][number][], chapters: [] as Mentions["chapters"][number][] };
    const quotes = (body: string): boolean => young && store.textsSaying(id, [body])[0] === true;
    const summaries: Mentions["summaries"][number][] = [];
    for (const sid of store.list({ type: "memory", source: "episode", archived: false })) {
      if (sid === id || denied.has(sid)) continue;
      const s = summaryOf(store, sid);
      if (s === null) continue;
      const keys = keysIn(s.body, hit);
      if (keys.length === 0 && !quotes(s.body)) continue;
      const row = store.row(sid);
      (keys.length === 0 ? quotedIn.summaries : summaries).push({ id: sid, episodeId: s.episodeId, chapter: s.chapter, date: row?.learned_on ?? "", keys });
    }
    const handoffs: Mentions["handoffs"][number][] = [];
    for (const h of liveHandoffRows(store)) {
      if (h.id === id || denied.has(h.id)) continue;
      let body = "";
      try {
        body = store.readProse(h.id).body;
      } catch {
        continue;
      }
      const keys = keysIn(body, hit);
      if (keys.length > 0 || quotes(body)) (keys.length === 0 ? quotedIn.handoffs : handoffs).push({ id: h.id, scope: h.scope, keys });
    }
    // THE EARLIER VERSIONS OF ONE (2026-12-26): read by id, so found and cut like it.
    for (const h of store.earlierHandoffs()) {
      if (h.id === id || denied.has(h.id)) continue;
      try {
        const prose = store.readProse(h.id);
        const keys = keysIn(prose.body, hit);
        const scope = prose.meta[HANDOFF_META_SCOPE];
        if (keys.length > 0) handoffs.push({ id: h.id, scope: typeof scope === "string" ? scope : "", keys, of: h.of });
      } catch {
        continue;
      }
    }
    // THE JOURNAL'S OWN TEXT (DEL2): a chapter is my account of the session,
    // prose like a summary, so it is told, left out of the wake, and cut at
    // night or on "remove it now" — never at once unasked.
    const chapters: Mentions["chapters"][number][] = [];
    for (const eid of store.list({ type: "episode", archived: false })) {
      if (denied.has(eid)) continue;
      const row = store.row(eid);
      if (row === undefined || row.superseded_by !== null || row.body.length === 0) continue;
      const keys = keysIn(row.body, hit);
      if (keys.length === 0 && !quotes(row.body)) continue;
      (keys.length === 0 ? quotedIn.chapters : chapters).push({ id: eid, date: row.learned_on ?? "", keys });
    }
    const told: Mentions["days"][number][] = [];
    for (const d of days) {
      const keys = [...new Set([...keysIn(d.text, hit), ...(doc === null ? [] : sayingIt(store, id, [d.text]))])];
      if (keys.length > 0) told.push({ about: d.about, keys });
    }
    const quoted = doc === null ? [] : quotedKeys(store, id);
    for (const k of quoted) pageKeys.delete(k);
    return { page: [...pageKeys], ...(quoted.length === 0 ? {} : { quoted }), summaries, handoffs, chapters, days: told, ...(Object.values(quotedIn).some((l) => l.length > 0) ? { quotedIn } : {}), ...(young ? { citationsOnly: true } : {}) };
  } catch {
    return NO_MENTIONS;
  }
}

// ── the record ──────────────────────────────────────────────────────────────

const keyList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const keyMap = (v: unknown): Record<string, string[]> => {
  const out: Record<string, string[]> = {};
  if (typeof v !== "object" || v === null || Array.isArray(v)) return out;
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    const ks = keyList(x);
    if (ks.length > 0) out[k] = ks;
  }
  return out;
};
const stamp = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Every item recorded, oldest first. Never throws: an unreadable record reads as none. */
export function readMentionItems(store: Pick<Store, "getMeta">): MentionItem[] {
  try {
    const raw = store.getMeta(MENTIONS_KEY);
    if (raw === undefined || raw.trim().length === 0) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: MentionItem[] = [];
    for (const x of parsed) {
      if (typeof x !== "object" || x === null) continue;
      const r = x as Record<string, unknown>;
      if (typeof r["id"] !== "string") continue;
      out.push({ id: r["id"], at: stamp(r["at"]) ?? 0, page: keyList(r["page"]), summaries: keyMap(r["summaries"]), handoffs: keyMap(r["handoffs"]), chapters: keyMap(r["chapters"]), days: keyList(r["days"]), cutAt: stamp(r["cutAt"]), settledAt: stamp(r["settledAt"]) });
    }
    return out;
  } catch {
    return [];
  }
}

/** The record written: a settled item kept `KEEP_MS`, then let go; past `ITEMS_MAX` the oldest settled go first, never one still waiting. */
function writeItems(store: Store, items: readonly MentionItem[], now: number): void {
  let kept = items.filter((i) => i.settledAt === null || now - i.settledAt < MENTIONS_TUNABLES.KEEP_MS);
  while (kept.length > MENTIONS_TUNABLES.ITEMS_MAX) {
    const settled = kept.findIndex((i) => i.settledAt !== null);
    if (settled < 0) break;
    kept = [...kept.slice(0, settled), ...kept.slice(settled + 1)];
  }
  store.setMeta(MENTIONS_KEY, JSON.stringify(kept));
}

const union = (a: readonly string[], b: readonly string[]): string[] => [...new Set([...a, ...b])];

/** The item for `id` with `m`'s places added (a second delete, or the night's fresh look, adds; it never forgets one). */
function merged(prev: MentionItem | undefined, id: string, m: Mentions, now: number): MentionItem {
  const summaries: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(prev?.summaries ?? {})) summaries[k] = [...v];
  for (const s of m.summaries) summaries[s.id] = union(summaries[s.id] ?? [], s.keys);
  const handoffs: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(prev?.handoffs ?? {})) handoffs[k] = [...v];
  for (const h of m.handoffs) handoffs[h.id] = union(handoffs[h.id] ?? [], h.keys);
  const chapters: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(prev?.chapters ?? {})) chapters[k] = [...v];
  for (const c of m.chapters) chapters[c.id] = union(chapters[c.id] ?? [], c.keys);
  return {
    id,
    at: prev?.at ?? now,
    page: union(prev?.page ?? [], m.page),
    summaries,
    handoffs,
    chapters,
    days: union(prev?.days ?? [], m.days.flatMap((d) => d.keys)),
    cutAt: prev?.cutAt ?? null,
    settledAt: null,
  };
}

/**
 * THE DAY'S-END SUMMARIES' KEYS, HIDDEN FOR GOOD (`DAY_KEYS_KEY`). A day's
 * summary is a row in the event log and is never rewritten, so its sentences
 * that mention a deleted memory are left out wherever it is read
 * (`writer.ts#daySummaries`, `#daySummaryFor`: Yesterday, the dream, the
 * reflection, the console) from the delete on, not just until a night.
 */
export const DAY_KEYS_KEY = "self.mentions.days";
/** Past this many keys, those no deleted memory still holds are let go first; one a deleted memory holds is never let go. */
const DAY_KEYS_MAX = 2000;

/** The record: each hidden sentence's key → the deleted memories it mentions (its owners). */
function readDayOwners(store: Pick<Store, "getMeta">): Map<string, string[]> {
  const out = new Map<string, string[]>();
  try {
    const raw = JSON.parse(store.getMeta(DAY_KEYS_KEY) ?? "{}") as unknown;
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return out;
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      const ids = keyList(v);
      if (ids.length > 0) out.set(k, ids);
    }
  } catch {
    /* none */
  }
  return out;
}

/**
 * The keys hidden now: those at least one STILL-DELETED memory holds. A key
 * is hidden for the memory it mentions, not for whichever delete first found
 * it, so undoing one delete never shows a sentence about another that stands.
 */
export function hiddenDayKeys(store: Pick<Store, "getMeta" | "deniedIds">): Set<string> {
  const owners = readDayOwners(store);
  if (owners.size === 0) return new Set();
  let denied: Set<string>;
  try {
    denied = new Set(store.deniedIds());
  } catch {
    return new Set(owners.keys());
  }
  return new Set([...owners].filter(([, ids]) => ids.some((i) => denied.has(i))).map(([k]) => k));
}

function writeDayOwners(store: Store, owners: Map<string, string[]>): void {
  let entries = [...owners].filter(([, ids]) => ids.length > 0);
  if (entries.length > DAY_KEYS_MAX) {
    const denied = new Set(store.deniedIds());
    const holds = (ids: readonly string[]): boolean => ids.some((i) => denied.has(i));
    let over = entries.length - DAY_KEYS_MAX;
    entries = entries.filter(([, ids]) => (over > 0 && !holds(ids) ? (over -= 1, false) : true));
  }
  store.setMeta(DAY_KEYS_KEY, JSON.stringify(Object.fromEntries(entries)));
}

/**
 * RECORD WHERE A DELETED MEMORY IS MENTIONED. Only when it is mentioned
 * somewhere (or was already recorded): nothing to rewrite leaves no row.
 * Returns the item as it stands, or null when none. Throws only when the
 * meta cannot be written.
 */
export function recordMentions(store: Store, id: string, m: Mentions, now: number): MentionItem | null {
  const items = readMentionItems(store);
  const at = items.findIndex((i) => i.id === id);
  const prev = at >= 0 ? items[at] : undefined;
  if (prev === undefined && mentionCount(m) === 0) return null;
  const item = merged(prev, id, m, now);
  if (at >= 0) items.splice(at, 1);
  items.push(item);
  writeItems(store, items, now);
  if (item.days.length > 0) {
    const owners = readDayOwners(store);
    for (const k of item.days) owners.set(k, [...new Set([...(owners.get(k) ?? []), id])]);
    writeDayOwners(store, owners);
  }
  return item;
}

/**
 * AN EARLIER VERSION AN OLDER BUILD PASSED OVER (2026-12-26). A build from
 * before handoffs kept their earlier versions records and cuts a deleted
 * memory's sentences in the live one alone, and settles the item. So the night
 * looks again: an earlier version that holds a sentence the item recorded
 * anywhere, or that names the memory's id, is a place of its own, and the item
 * waits again.
 *
 * NEVER WORDS WRITTEN SINCE: once the memory was erased, or its item settled,
 * the same sentence in a later text is the person's anew (they may have saved
 * it again). So only a text written before that is looked in, only for
 * `KEEP_MS` after the item settled, and a settled item waits again for these
 * places alone, not for the page or a handoff it was cut from before.
 */
export function recheckEarlierHandoffs(store: Store, now: number): void {
  try {
    const denied = new Set(store.deniedIds());
    const due = (i: MentionItem): boolean => denied.has(i.id) && (i.settledAt === null || now - i.settledAt < MENTIONS_TUNABLES.KEEP_MS);
    const items = readMentionItems(store);
    if (!items.some(due)) return;
    // Each text read and split once, however many items look in it.
    const texts: { id: string; of: string; writtenAt: number }[] = [];
    const byKey = new Map<string, number[]>();
    const cited: { text: number; key: string; sentence: string }[] = [];
    for (const e of store.earlierHandoffs()) {
      if (denied.has(e.id)) continue;
      let doc;
      try {
        doc = store.readProse(e.id);
      } catch {
        continue; // one that will not read stops none of the others
      }
      const { body, meta } = doc;
      const at = meta[HANDOFF_META_WRITTEN_AT];
      const n = texts.push({ ...e, writtenAt: typeof at === "number" ? at : (store.row(e.id)?.created_at ?? now) }) - 1;
      for (const sentence of pageClaims(body)) {
        const key = claimKey(sentence);
        const has = byKey.get(key);
        if (has === undefined) byKey.set(key, [n]);
        else has.push(n);
        // An id is written `<type>_<hex>`.
        if (sentence.includes("_")) cited.push({ text: n, key, sentence });
      }
    }
    if (texts.length === 0) return;
    let found = false;
    const next = items.map((i) => {
      if (!due(i)) return i;
      const erasedAt = store.removalRecord(i.id).find((r) => r.stage === "dark")?.at;
      const until = Math.min(erasedAt ?? Infinity, i.settledAt ?? Infinity);
      const at: Record<string, readonly string[]> = {};
      const add = (n: number, key: string): void => {
        const t = texts[n];
        if (t !== undefined && t.writtenAt < until) at[t.id] = union(at[t.id] ?? [], [key]);
      };
      for (const key of new Set([...i.page, ...i.days, ...[i.summaries, i.handoffs, i.chapters].flatMap((m) => Object.values(m).flat())]))
        for (const n of byKey.get(key) ?? []) add(n, key);
      for (const c of cited) if (c.sentence.includes(i.id)) add(c.text, c.key);
      if (Object.keys(at).length === 0) return i;
      found = true;
      if (i.settledAt !== null) return { ...i, page: [], summaries: {}, chapters: {}, handoffs: at, settledAt: null };
      const handoffs: Record<string, readonly string[]> = { ...i.handoffs };
      for (const [id, keys] of Object.entries(at)) handoffs[id] = union(handoffs[id] ?? [], keys);
      return { ...i, handoffs };
    });
    if (found) writeItems(store, next, now);
  } catch {
    /* the night's cut goes on with what is recorded */
  }
}

/**
 * WORDS MOVED TO A ROW OF THEIR OWN (a handoff written again): what waits to
 * be cut from `from` waits on `to` too, so a delete made before the rewrite
 * still reaches the words it named. Nothing waiting: nothing written.
 */
export function carryHandoffMentions(store: Store, from: string, to: string, now: number): void {
  const waiting = new Set(pendingMentions(store).filter((i) => i.handoffs[from] !== undefined).map((i) => i.id));
  if (waiting.size === 0) return;
  writeItems(
    store,
    readMentionItems(store).map((i) => (waiting.has(i.id) ? { ...i, handoffs: { ...i.handoffs, [to]: i.handoffs[from] ?? [] } } : i)),
    now,
  );
}

/** Mark items cut, and settle those `settled` names (nothing of them left to cut). */
export function markMentions(store: Store, ids: readonly string[], now: number, settled: ReadonlySet<string>): void {
  const want = new Set(ids);
  const items = readMentionItems(store).map((i) =>
    want.has(i.id) ? { ...i, cutAt: now, settledAt: settled.has(i.id) ? now : i.settledAt } : i,
  );
  writeItems(store, items, now);
}

/**
 * AN UNDO TAKES ITS ITEM AWAY: the memory is back, so nothing is left out of
 * the wake for it and the night rewrites nothing; its day's-end keys come back
 * too, unless another deleted memory's item holds them. Returns what the item
 * was (null: none), so the answer can say whether text was already cut.
 */
export function dropMentions(store: Store, id: string, now: number): MentionItem | null {
  const items = readMentionItems(store);
  const at = items.findIndex((i) => i.id === id);
  const gone = at < 0 ? undefined : items.splice(at, 1)[0];
  if (gone !== undefined) writeItems(store, items, now);
  // Its day's-end keys lose this owner; a key another deleted memory holds stays hidden.
  const owners = readDayOwners(store);
  if ([...owners.values()].some((ids) => ids.includes(id))) {
    for (const [k, ids] of owners) owners.set(k, ids.filter((x) => x !== id));
    writeDayOwners(store, owners);
  }
  return gone ?? null;
}

/** The items still waiting: not settled, and their memory still deleted (held or erased). */
export function pendingMentions(store: Pick<Store, "getMeta" | "deniedIds">): MentionItem[] {
  const items = readMentionItems(store).filter((i) => i.settledAt === null);
  if (items.length === 0) return [];
  let denied: Set<string>;
  try {
    denied = new Set(store.deniedIds());
  } catch {
    return [];
  }
  return items.filter((i) => denied.has(i.id));
}

/** Every key waiting, by place: what the wake leaves out until the night. */
export interface PendingKeys {
  readonly page: ReadonlySet<string>;
  readonly summaries: ReadonlyMap<string, ReadonlySet<string>>;
  readonly handoffs: ReadonlyMap<string, ReadonlySet<string>>;
  /** Journal (episode) row id → its chapters' keys (DEL2). */
  readonly chapters: ReadonlyMap<string, ReadonlySet<string>>;
}

export function pendingKeys(store: Pick<Store, "getMeta" | "deniedIds">): PendingKeys {
  const page = new Set<string>();
  const summaries = new Map<string, Set<string>>();
  const handoffs = new Map<string, Set<string>>();
  const chapters = new Map<string, Set<string>>();
  for (const i of pendingMentions(store)) {
    for (const k of i.page) page.add(k);
    for (const [id, ks] of Object.entries(i.summaries)) summaries.set(id, new Set([...(summaries.get(id) ?? []), ...ks]));
    for (const [id, ks] of Object.entries(i.handoffs)) handoffs.set(id, new Set([...(handoffs.get(id) ?? []), ...ks]));
    for (const [id, ks] of Object.entries(i.chapters)) chapters.set(id, new Set([...(chapters.get(id) ?? []), ...ks]));
  }
  return { page, summaries, handoffs, chapters };
}

/** True when `body` holds a sentence whose key is in `keys`. */
export function holdsKey(body: string, keys: ReadonlySet<string>): boolean {
  if (keys.size === 0) return false;
  return pageClaims(body).some((s) => keys.has(claimKey(s)));
}

/**
 * A ROW'S WORDS AS A READER IS SHOWN THEM (recall by id, the wake's chapter
 * lines): a chapter summary, a handoff or a journal (DEL2) less the sentences
 * waiting to be rewritten, as the wake shows them. Any other row as it is.
 * `pending`: the keys, when the caller read them once for many rows. Never throws.
 */
export function shownBody(store: Pick<Store, "getMeta" | "deniedIds">, rowId: string, body: string, pending?: PendingKeys): string {
  try {
    const p = pending ?? pendingKeys(store);
    const keys = p.summaries.get(rowId) ?? p.handoffs.get(rowId) ?? p.chapters.get(rowId);
    return keys === undefined ? body : cutSentences(body, (s) => keys.has(claimKey(s))).body;
  } catch {
    return body;
  }
}

// ── what the answer says ────────────────────────────────────────────────────

/** Is `scope` the asker's folder, or under it? No asker's folder (the owner's console): every folder is named. */
function namedHere(scope: string, here: string | undefined): boolean {
  if (here === undefined) return true;
  const h = here.trim().replace(/\/+$/, "");
  const s = scope.trim().replace(/\/+$/, "");
  return h.length > 0 && (s === h || s.startsWith(`${h}/`));
}

/**
 * The places, for a door's structured answer: counts, a chapter's address and
 * date, a folder's name, a day. Never a row's id (an id is a door to its
 * words), never words, never titles. A handoff in a folder the asker's isn't
 * is counted, not named.
 */
export function mentionPlaces(m: Mentions, opts: { here?: string } = {}): {
  page: number;
  summaries: { chapter: string; date: string }[];
  handoffs: { folder: string }[];
  handoffsElsewhere: number;
  chapters: { chapter: string; date: string }[];
  days: string[];
} {
  const places = handoffPlaces(m);
  const named = places.filter((h) => namedHere(h.scope, opts.here));
  return {
    page: pageCount(m),
    summaries: m.summaries.map((s) => ({ chapter: `${s.episodeId}#${String(s.chapter)}`, date: s.date })),
    handoffs: named.map((h) => ({ folder: h.scope.length === 0 ? "" : basename(h.scope) })),
    handoffsElsewhere: places.length - named.length,
    chapters: m.chapters.map((c) => ({ chapter: c.id, date: c.date })),
    days: m.days.map((d) => d.about),
  };
}

const count = (n: number, one: string, many: string): string => `${n === 1 ? "one" : String(n)} ${n === 1 ? one : many}`;

/** The places in words, or null when there are none (the console's plan line). Never the memory's words. */
export function mentionPlacesWords(m: Mentions, opts: { here?: string } = {}): string | null {
  return mentionCount(m) === 0 ? null : placesWords(m, opts.here);
}

/** "my page (2 sentences), one chapter summary (epi_…#2, 2026-12-08), one handoff (in counterparts) and the day's-end summary of 2026-12-09". */
function placesWords(m: Mentions, here: string | undefined): string {
  const parts: string[] = [];
  if (pageCount(m) > 0) parts.push(`my page (${count(pageCount(m), "sentence", "sentences")})`);
  if (m.summaries.length > 0) {
    const shown = m.summaries.slice(0, 3).map((s) => `${s.episodeId}#${String(s.chapter)}${s.date === "" ? "" : `, ${s.date}`}`);
    const more = m.summaries.length - shown.length;
    parts.push(`${count(m.summaries.length, "chapter summary", "chapter summaries")} (${shown.join("; ")}${more > 0 ? `; +${String(more)} more` : ""})`);
  }
  if (m.handoffs.length > 0) {
    const places = handoffPlaces(m);
    const named = places.filter((h) => namedHere(h.scope, here));
    const folders = [...new Set(named.map((h) => (h.scope.length === 0 ? "" : basename(h.scope))).filter((f) => f.length > 0))];
    const elsewhere = places.length - named.length;
    const where = [...(folders.length === 0 ? [] : [`in ${folders.slice(0, 3).join(", ")}`]), ...(elsewhere === 0 ? [] : [`${String(elsewhere)} in another folder`])];
    parts.push(`${count(places.length, "handoff", "handoffs")}${where.length === 0 ? "" : ` (${where.join("; ")})`}`);
  }
  if (m.chapters.length > 0) {
    const shown = m.chapters.slice(0, 3).map((c) => `${c.id}${c.date === "" ? "" : `, ${c.date}`}`);
    const more = m.chapters.length - shown.length;
    parts.push(`${m.chapters.length === 1 ? "one journal chapter" : `${String(m.chapters.length)} journal chapters`} (${shown.join("; ")}${more > 0 ? `; +${String(more)} more` : ""})`);
  }
  if (m.days.length > 0) {
    const dates = m.days.map((d) => d.about).slice(0, 3);
    parts.push(m.days.length === 1 ? `the day's-end summary of ${dates[0] as string}` : `${String(m.days.length)} day's-end summaries (${dates.join(", ")}${m.days.length > 3 ? ", …" : ""})`);
  }
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1] as string}`;
}

/** What still holds a cut sentence, said wherever the answer says "cut". */
export const CUT_VERSIONS_NOTE = "earlier versions of my page, journal, summaries and handoffs keep the old wording until they age out";

/**
 * THE WHERE-ELSE SENTENCES of a delete's answer, or null when it is mentioned
 * nowhere else (in a young store, the one clause saying only citations were
 * looked for). `cut`: "remove it now" already cut them. `nightRuns`: false
 * when no night is set to run (dreaming off), so "tonight" is not promised.
 * `here`: the asker's folder (a handoff elsewhere is counted, not named).
 * Places only (the privacy fence): the deleted words and title are never in it.
 */
/** What a young store's answer says of how it looked (`citationsOnly`). */
export const CITATIONS_ONLY_NOTE = "I only looked for places that cite it or quote it; text that mentions it in other words isn't found yet.";

/** What only quotes it and stays (`Mentions.quotedIn`), in words; null when nothing does. */
export function quotedInWords(m: Mentions, here?: string): string | null {
  if (m.quotedIn === undefined) return null;
  return `It's also quoted in ${placesWords({ ...NO_MENTIONS, ...m.quotedIn }, here)}. That stays as written: delete it too if the words should go everywhere.`;
}

export function mentionWords(m: Mentions, opts: { cut: boolean; ask?: string; here?: string; nightRuns?: boolean; pageWaits?: boolean }): string | null {
  const said = [mentionWordsFound(m, opts), quotedInWords(m, opts.here)].filter((x) => x !== null).join(" ") || null;
  if (m.citationsOnly !== true) return said;
  return said === null ? CITATIONS_ONLY_NOTE : `${said} ${CITATIONS_ONLY_NOTE}`;
}

function mentionWordsFound(m: Mentions, opts: { cut: boolean; ask?: string; here?: string; nightRuns?: boolean; pageWaits?: boolean }): string | null {
  if (mentionCount(m) === 0) return null;
  const where = placesWords(m, opts.here);
  const when = opts.nightRuns === false ? "when a night next runs (none is set to run now)" : "tonight (up to a day)";
  const days = m.days.length > 0 ? " A day's-end summary isn't rewritten: its sentences stay left out wherever it's read." : "";
  const waits = opts.pageWaits === true ? " My page's sentences wait until last night's page is kept, and stay out of my wake until then." : "";
  return opts.cut
    ? `It was also mentioned in ${where}: those sentences are cut now (${CUT_VERSIONS_NOTE}), and the next night's writing smooths what's left.${waits}${days}`
    : `It's also mentioned in ${where}. Those sentences are left out of my wake from now on, and are rewritten without it ${when}; until then the stored text still holds them.${days} ${opts.ask ?? 'Say "remove it now"'} to cut them at once.`;
}

/** What an undo adds about the text written about it. Null when there was nothing. */
export function undoMentionWords(item: MentionItem | null, rewritten = 0): string | null {
  const page = rewritten === 0 || (item !== null && (item.cutAt !== null || item.settledAt !== null)) ? null : `My page was written anew meanwhile, without ${count(rewritten, "sentence that said it", "sentences that said it")}: an earlier version has ${rewritten === 1 ? "it" : "them"}.`;
  const rest = undoItemWords(item);
  return page === null || rest === null ? (page ?? rest) : `${rest} ${page}`;
}

function undoItemWords(item: MentionItem | null): string | null {
  if (item === null) return null;
  return item.cutAt !== null || item.settledAt !== null
    ? `What was already cut from my page, journal, summaries or handoffs because of it isn't put back (${CUT_VERSIONS_NOTE}).`
    : "Tonight's rewrite of the text that mentions it is off.";
}
