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

import { liveHandoffRows } from "../handoff/index.js";
import type { Store } from "../store/index.js";
import { claimKey, pageClaims } from "./page.js";
import type { SelfPage } from "./page.js";
import { contentWords } from "./set-down.js";
import { summaryOf } from "./summaries.js";

/** The archive reason of a chapter summary that had nothing left once a deleted memory's sentences were cut. */
export const MENTION_CUT_REASON = "deleted-mention";

/** The meta key holding the record (JSON: `MentionItem[]`). */
export const MENTIONS_KEY = "self.mentions";

/** Working defaults, held lightly (DEL1). */
export const MENTIONS_TUNABLES = {
  /**
   * A word is distinctive when at most this many memories hold it (the memory
   * itself, its chapter and that chapter's summary are usually three)…
   * Measured 2026-12-10 on a 13,479-memory copy, 60 memories sampled: at 5,
   * 7 of them were found in one chapter summary each and nothing else; at
   * `max(8, 1%)` 44 were, up to 20 summaries for one.
   */
  RARE_DF_FLOOR: 5,
  /** …or at most this share of the store, whichever is more (0: the count alone). */
  RARE_SHARE: 0,
  /** Distinctive words a sentence must share with the memory. */
  KEY_SHARED: 2,
  /** Or: content words shared, at least this many… */
  WORDS_SHARED: 4,
  /** …making up at least this share of the sentence's own. */
  WORDS_SHARE: 0.5,
  /** A settled item is kept this long, for an undo's answer, then let go. */
  KEEP_MS: 7 * 24 * 60 * 60 * 1000,
  /** The record's bound. */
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
  /** When something was cut for it ("remove it now", or the night). */
  readonly cutAt: number | null;
  /** When the night handled it: nothing of it is left to cut. */
  readonly settledAt: number | null;
}

/** Where a memory is mentioned, as found now. Places and keys only. */
export interface Mentions {
  readonly page: readonly string[];
  readonly summaries: readonly { readonly id: string; readonly episodeId: string; readonly chapter: number; readonly date: string; readonly keys: readonly string[] }[];
  readonly handoffs: readonly { readonly id: string; readonly scope: string; readonly keys: readonly string[] }[];
}

export const NO_MENTIONS: Mentions = { page: [], summaries: [], handoffs: [] };

export function mentionCount(m: Mentions): number {
  return m.page.length + m.summaries.length + m.handoffs.length;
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
/** Below this many memories the probe proves nothing (a test store may hold neither word). */
const INDEX_PROBE_MIN = 50;

/** The memory's distinctive words, stemmed: those at most a few memories hold. */
function distinctive(store: Store, text: string): Set<string> {
  const byStem = new Map<string, string>();
  for (const w of surfaceWords(text)) {
    const stem = [...contentWords(w)][0];
    if (stem !== undefined && !byStem.has(stem)) byStem.set(stem, w);
  }
  if (byStem.size === 0) return new Set();
  let df = new Map<string, number>();
  let size = 0;
  try {
    // THE INDEX MUST BE THERE TO SAY WHAT IS RARE: with none (a cache not yet
    // built, an observer's handle) every word reads as held by nobody, and
    // every sentence would match. Then the id alone finds a mention.
    const probe = store.docFrequency([...INDEX_PROBE]);
    size = store.list({ type: "memory", archived: false }).length;
    if (size >= INDEX_PROBE_MIN && probe.size === 0) return new Set();
    df = store.docFrequency([...byStem.values()]);
  } catch {
    return new Set();
  }
  const rare = Math.max(MENTIONS_TUNABLES.RARE_DF_FLOOR, Math.ceil(size * MENTIONS_TUNABLES.RARE_SHARE));
  const out = new Set<string>();
  for (const [stem, w] of byStem) if ((df.get(w) ?? 0) <= rare) out.add(stem);
  return out;
}

/**
 * DOES THIS SENTENCE MENTION THE MEMORY? Its id written in it, or its words:
 * two distinctive ones, or most of the sentence. `doc` null (the words are
 * gone): the id only. Built once per memory.
 */
export function mentionMatcher(store: Store, id: string, doc: MemoryWords | null): (sentence: string) => boolean {
  const text = doc === null ? "" : `${doc.title ?? ""}\n${doc.body}`;
  const keys = doc === null ? new Set<string>() : distinctive(store, text);
  const all = doc === null ? new Set<string>() : contentWords(text);
  const t = MENTIONS_TUNABLES;
  return (sentence) => {
    if (sentence.includes(id)) return true;
    if (all.size === 0) return false;
    const words = contentWords(sentence);
    if (words.size === 0) return false;
    let key = 0;
    let shared = 0;
    for (const w of words) {
      if (keys.has(w)) key += 1;
      if (all.has(w)) shared += 1;
    }
    // The second arm needs one distinctive word too: shared everyday words alone are not a mention.
    return key >= t.KEY_SHARED || (key >= 1 && shared >= t.WORDS_SHARED && shared / words.size >= t.WORDS_SHARE);
  };
}

/** The keys of `body`'s sentences `hit` takes. */
function keysIn(body: string, hit: (s: string) => boolean): string[] {
  const out: string[] = [];
  for (const s of pageClaims(body)) if (hit(s)) out.push(claimKey(s));
  return [...new Set(out)];
}

/**
 * WHERE THE MEMORY IS MENTIONED NOW: the page's sentences (cited, or by its
 * words; its short version too), each live chapter summary and each live
 * handoff that holds one. The memory itself, and anything denied, is never a
 * place. `doc` null: by its id only. Never throws.
 */
export function findMentions(store: Store, id: string, doc: MemoryWords | null, page: SelfPage | null): Mentions {
  try {
    const hit = mentionMatcher(store, id, doc);
    const denied = new Set(store.deniedIds());
    const pageKeys = new Set<string>();
    if (page !== null) {
      for (const k of keysIn(page.body, hit)) pageKeys.add(k);
      if (page.short !== null) for (const k of keysIn(page.short.body, hit)) pageKeys.add(k);
      for (const c of page.trace?.claims ?? []) if (c.cites.includes(id)) pageKeys.add(claimKey(c.text));
    }
    const summaries: Mentions["summaries"][number][] = [];
    for (const sid of store.list({ type: "memory", source: "episode", archived: false })) {
      if (sid === id || denied.has(sid)) continue;
      const s = summaryOf(store, sid);
      if (s === null) continue;
      const keys = keysIn(s.body, hit);
      if (keys.length === 0) continue;
      const row = store.row(sid);
      summaries.push({ id: sid, episodeId: s.episodeId, chapter: s.chapter, date: row?.learned_on ?? "", keys });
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
      if (keys.length > 0) handoffs.push({ id: h.id, scope: h.scope, keys });
    }
    return { page: [...pageKeys], summaries, handoffs };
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
      out.push({ id: r["id"], at: stamp(r["at"]) ?? 0, page: keyList(r["page"]), summaries: keyMap(r["summaries"]), handoffs: keyMap(r["handoffs"]), cutAt: stamp(r["cutAt"]), settledAt: stamp(r["settledAt"]) });
    }
    return out;
  } catch {
    return [];
  }
}

function writeItems(store: Store, items: readonly MentionItem[], now: number): void {
  const kept = items.filter((i) => i.settledAt === null || now - i.settledAt < MENTIONS_TUNABLES.KEEP_MS).slice(-MENTIONS_TUNABLES.ITEMS_MAX);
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
  return { id, at: prev?.at ?? now, page: union(prev?.page ?? [], m.page), summaries, handoffs, cutAt: prev?.cutAt ?? null, settledAt: null };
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
  return item;
}

/** Mark items cut (and, at night, settled). */
export function markMentions(store: Store, ids: readonly string[], now: number, opts: { settled: boolean }): void {
  const want = new Set(ids);
  const items = readMentionItems(store).map((i) =>
    want.has(i.id) ? { ...i, cutAt: now, settledAt: opts.settled ? now : i.settledAt } : i,
  );
  writeItems(store, items, now);
}

/**
 * AN UNDO TAKES ITS ITEM AWAY: the memory is back, so nothing is left out of
 * the wake for it and the night rewrites nothing. Returns what the item was
 * (null: none), so the answer can say whether text was already cut.
 */
export function dropMentions(store: Store, id: string, now: number): MentionItem | null {
  const items = readMentionItems(store);
  const at = items.findIndex((i) => i.id === id);
  if (at < 0) return null;
  const [gone] = items.splice(at, 1);
  writeItems(store, items, now);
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
}

export function pendingKeys(store: Pick<Store, "getMeta" | "deniedIds">): PendingKeys {
  const page = new Set<string>();
  const summaries = new Map<string, Set<string>>();
  const handoffs = new Map<string, Set<string>>();
  for (const i of pendingMentions(store)) {
    for (const k of i.page) page.add(k);
    for (const [id, ks] of Object.entries(i.summaries)) summaries.set(id, new Set([...(summaries.get(id) ?? []), ...ks]));
    for (const [id, ks] of Object.entries(i.handoffs)) handoffs.set(id, new Set([...(handoffs.get(id) ?? []), ...ks]));
  }
  return { page, summaries, handoffs };
}

/** True when `body` holds a sentence whose key is in `keys`. */
export function holdsKey(body: string, keys: ReadonlySet<string>): boolean {
  if (keys.size === 0) return false;
  return pageClaims(body).some((s) => keys.has(claimKey(s)));
}

// ── what the answer says ────────────────────────────────────────────────────

/** The places, for a door's structured answer: counts, addresses, dates and folders. Never words, never titles. */
export function mentionPlaces(m: Mentions): {
  page: number;
  summaries: { id: string; chapter: string; date: string }[];
  handoffs: { id: string; folder: string }[];
} {
  return {
    page: m.page.length,
    summaries: m.summaries.map((s) => ({ id: s.id, chapter: `${s.episodeId}#${String(s.chapter)}`, date: s.date })),
    handoffs: m.handoffs.map((h) => ({ id: h.id, folder: h.scope.length === 0 ? "" : basename(h.scope) })),
  };
}

const count = (n: number, one: string, many: string): string => `${n === 1 ? "one" : String(n)} ${n === 1 ? one : many}`;

/** The places in words, or null when there are none (the console's plan line). Never the memory's words. */
export function mentionPlacesWords(m: Mentions): string | null {
  return mentionCount(m) === 0 ? null : placesWords(m);
}

/** "my page (2 sentences), one chapter summary (epi_…#2, 2026-12-08) and one handoff (in counterparts)". */
function placesWords(m: Mentions): string {
  const parts: string[] = [];
  if (m.page.length > 0) parts.push(`my page (${count(m.page.length, "sentence", "sentences")})`);
  if (m.summaries.length > 0) {
    const shown = m.summaries.slice(0, 3).map((s) => `${s.episodeId}#${String(s.chapter)}${s.date === "" ? "" : `, ${s.date}`}`);
    const more = m.summaries.length - shown.length;
    parts.push(`${count(m.summaries.length, "chapter summary", "chapter summaries")} (${shown.join("; ")}${more > 0 ? `; +${String(more)} more` : ""})`);
  }
  if (m.handoffs.length > 0) {
    const folders = [...new Set(m.handoffs.map((h) => (h.scope.length === 0 ? "" : basename(h.scope))).filter((f) => f.length > 0))];
    parts.push(`${count(m.handoffs.length, "handoff", "handoffs")}${folders.length === 0 ? "" : ` (in ${folders.slice(0, 3).join(", ")})`}`);
  }
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1] as string}`;
}

/**
 * THE WHERE-ELSE SENTENCES of a delete's answer, or null when it is mentioned
 * nowhere else. `cut`: "remove it now" already cut them. Places only (the
 * privacy fence): the deleted words and title are never in it.
 */
export function mentionWords(m: Mentions, opts: { cut: boolean; ask?: string }): string | null {
  if (mentionCount(m) === 0) return null;
  const where = placesWords(m);
  return opts.cut
    ? `It was also mentioned in ${where}: those sentences are cut now, and tonight's writing smooths what's left.`
    : `It's also mentioned in ${where}. Those sentences are left out of my wake from now on, and are rewritten without it tonight (up to a day); until then the stored text still holds them. ${opts.ask ?? 'Say "remove it now"'} to cut them at once.`;
}

/** What an undo adds about the text written about it. Null when there was nothing. */
export function undoMentionWords(item: MentionItem | null): string | null {
  if (item === null) return null;
  return item.cutAt !== null || item.settledAt !== null
    ? "What was already cut from my page, summaries or handoffs because of it isn't put back."
    : "Tonight's rewrite of the text that mentions it is off.";
}
