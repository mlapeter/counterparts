/**
 * A DELETED MEMORY'S TITLE, TAKEN OFF WHAT QUOTES IT (DEL2, 2026-12-15).
 *
 * Found live on claude.ai (12-15): a chat saved "Prefers morning flights",
 * wrote a chapter titled the same, and a later chat deleted the memory. The
 * memory went; the chapter kept its title, so the next wake's "Where this
 * folder stands: … "Prefers morning flights" (epi_…)", recall's `[journal]`
 * rows and the `handoffs` handle still named it — and the model told the
 * person "the delete only removed that memory, not the chat's listing".
 *
 * The principle: a deleted memory's words should not stay visible in derived
 * text the person can't delete. A TITLE is mechanical (a name for a row, not a
 * sentence anyone wrote about the memory), so it is cut at once on the delete
 * (Mike's #137 ruling, as the coordinator read it for DEL2: titles, listings
 * and lines may go at once; the counterpart's prose — page, chapter text,
 * handoffs — stays DEL1's: told, rewritten at night, "remove it now").
 *
 * WHAT IS A QUOTE: the memory's title, normalized (case, punctuation,
 * spacing), is the row's whole title, or a phrase of it (two words and ten
 * characters at least); or the row's title, three words or more, is a phrase
 * of the memory's title covering most of it. Exact or near-exact only, so it
 * works in a store of any size (DEL1's word matcher is off below
 * `MIN_WORD_STORE`, which is every new claude.ai store).
 *
 * WHICH ROWS: live episodes (a chapter's title) and live chapter summaries
 * (`source: "episode"`, whose title is the episode's). Never another memory:
 * a memory is the person's to delete in its own right.
 *
 * UNDO PUTS IT BACK: the cut is a `revise` (`TITLE_CUT_REASON`), so the old
 * title is the version before it; an undo restores it when nothing retitled
 * the row since. The record holds ids only, never words (§16 G9, as DEL1's).
 */
import type { Store } from "../store/index.js";

/** The `revise` reason a title cut carries: the undo finds the title it took in that version. */
export const TITLE_CUT_REASON = "cut: its title quoted a deleted memory";
/** The `revise` reason an undo's restore carries. */
export const TITLE_RESTORE_REASON = "restored: the deleted memory it quoted came back";

/** The meta key holding the record (JSON: deleted memory id → row ids whose title was cut). */
export const TITLE_CUTS_KEY = "self.mentions.titles";

/** Working defaults, held lightly (DEL2). */
export const TITLE_QUOTE_TUNABLES = {
  /** The memory's title as a phrase of a longer title: at least this many words… */
  PHRASE_WORDS: 3,
  /** …and this many characters, normalized (as `mentions.ts#TITLE_PHRASE_*`). */
  PHRASE_CHARS: 15,
  /** A row's title as a phrase of the memory's: at least this many words… */
  PART_WORDS: 3,
  /** …covering at least this share of the memory title's words. */
  PART_SHARE: 0.6,
};

/**
 * Lower case, straight quotes, letters and digits only, one space between
 * words, and a light plural fold (a word of four letters or more loses one
 * final "s", not "ss"): "prefer morning flight" and "prefers morning flights"
 * read alike.
 */
export function normTitle(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/'s\b/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .map((w) => (w.length >= 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w))
    .join(" ");
}

const words = (n: string): number => (n.length === 0 ? 0 : n.split(" ").length);
const phraseIn = (phrase: string, text: string): boolean => ` ${text} `.includes(` ${phrase} `);

/** Does `candidate` (a row's title) quote `memoryTitle`? Exact or near-exact only. Pure. */
export function titleQuotes(candidate: string | null | undefined, memoryTitle: string): boolean {
  const c = normTitle(candidate ?? "");
  const m = normTitle(memoryTitle);
  if (c.length === 0 || m.length === 0) return false;
  if (c === m) return true;
  const t = TITLE_QUOTE_TUNABLES;
  if (words(m) >= t.PHRASE_WORDS && m.length >= t.PHRASE_CHARS && phraseIn(m, c)) return true;
  return words(c) >= t.PART_WORDS && words(c) >= Math.ceil(words(m) * t.PART_SHARE) && phraseIn(c, m);
}

/**
 * The title a deleted memory is named by, for matching: its own, or null. A
 * memory with no real title cuts no titles (review of #1003: a first line is
 * not a name, and would reach more than it should).
 */
export function memoryTitleOf(doc: { title?: string | null; body: string } | null): string | null {
  const t = (doc?.title ?? "").trim();
  return t.length > 0 ? t : null;
}

/**
 * IS THE DELETED ROW ITSELF A CHAPTER OR A CHAPTER'S SUMMARY? Then its title
 * is the episode's, shared by its siblings, and quoting it says nothing about
 * them (review of #1003: on the live store a summary's delete would have cut
 * 2.4 sibling titles on average, 30 at most). Such a delete cuts no titles and
 * matches no sentence by its title.
 */
export function isChapterRow(row: { type: string; source: string | null } | undefined): boolean {
  return row !== undefined && (row.type === "episode" || row.source === "episode");
}

/** How a chapter whose title was cut is listed: by its id, never by its first words (which may say what the memory said). */
export const UNTITLED_CHAPTER = "untitled chapter";

/** Every row whose title a delete cut, while its record stands (an undo drops it). Never throws. */
export function titleCutRows(store: Pick<Store, "getMeta">): Set<string> {
  return new Set([...readTitleCuts(store).values()].flat());
}

/**
 * The live rows whose title quotes the deleted memory's: episodes, then
 * chapter summaries. Not the memory itself, nothing denied. Never throws.
 */
export function rowsQuotingTitle(store: Store, id: string, memoryTitle: string): string[] {
  try {
    const denied = new Set(store.deniedIds());
    const out: string[] = [];
    const ids = [...store.list({ type: "episode", archived: false }), ...store.list({ type: "memory", source: "episode", archived: false })];
    for (const rid of ids) {
      if (rid === id || denied.has(rid)) continue;
      const row = store.row(rid);
      if (row === undefined || row.superseded_by !== null) continue;
      if (titleQuotes(row.title, memoryTitle)) out.push(rid);
    }
    return out;
  } catch {
    return [];
  }
}

/** The record: deleted memory id → row ids whose title was cut for it. Never throws. */
export function readTitleCuts(store: Pick<Store, "getMeta">): Map<string, string[]> {
  const out = new Map<string, string[]>();
  try {
    const raw = JSON.parse(store.getMeta(TITLE_CUTS_KEY) ?? "{}") as unknown;
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return out;
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (!Array.isArray(v)) continue;
      const ids = v.filter((x): x is string => typeof x === "string");
      if (ids.length > 0) out.set(k, ids);
    }
  } catch {
    /* none */
  }
  return out;
}

/** Past this many deleted memories, the oldest records go (an undo after its erase restores nothing anyway). */
const RECORD_MAX = 500;

export function writeTitleCuts(store: Store, cuts: ReadonlyMap<string, readonly string[]>): void {
  const entries = [...cuts].filter(([, ids]) => ids.length > 0).slice(-RECORD_MAX);
  store.setMeta(TITLE_CUTS_KEY, JSON.stringify(Object.fromEntries(entries)));
}

/** THE CUT ITSELF (DEL2): see `Counterpart#cutTitlesOf`. A delete that came from another computer has no counterpart to ask. Never throws. */
export function cutTitles(store: Store, id: string, doc: { title?: string | null; body: string } | null): { chapters: number; summaries: number } {
  const out = { chapters: 0, summaries: 0 };
  try {
    const title = isChapterRow(store.row(id)) ? null : memoryTitleOf(doc);
    if (title === null) return out;
    const cut: string[] = [];
    for (const rid of rowsQuotingTitle(store, id, title)) {
      try {
        const row = store.row(rid);
        if (row === undefined) continue;
        // The body is untouched, so the row keeps its model (`Store#revise`).
        store.revise(rid, { title: null, reason: TITLE_CUT_REASON, touch: false });
        cut.push(rid);
        if (row.type === "episode") out.chapters += 1;
        else out.summaries += 1;
      } catch {
        /* one row that will not revise keeps its title */
      }
    }
    if (cut.length > 0) {
      const record = readTitleCuts(store);
      record.set(id, [...new Set([...(record.get(id) ?? []), ...cut])]);
      writeTitleCuts(store, record);
    }
    return out;
  } catch {
    return out;
  }
}

/** An undo puts them back (DEL2): see `Counterpart#restoreTitlesOf`. How many. Never throws. */
export function restoreTitles(store: Store, id: string): number {
  let restored = 0;
  try {
    const record = readTitleCuts(store);
    const rows = record.get(id);
    if (rows === undefined) return 0;
    for (const rid of rows) {
      const title = titleBeforeCut(store, rid);
      if (title === null) continue;
      try {
        store.revise(rid, { title, reason: TITLE_RESTORE_REASON, touch: false });
        restored += 1;
      } catch {
        /* left untitled */
      }
    }
    record.delete(id);
    writeTitleCuts(store, record);
  } catch {
    /* as many as were put back */
  }
  return restored;
}

/**
 * The title the cut took off `rowId`: its newest `TITLE_CUT_REASON` version's,
 * when the row has had no title since (nothing retitled it). Null otherwise.
 */
export function titleBeforeCut(store: Store, rowId: string): string | null {
  try {
    const row = store.row(rowId);
    if (row === undefined || (row.title ?? "").trim().length > 0) return null;
    const cut = store.versions(rowId).filter((v) => v.reason === TITLE_CUT_REASON).pop();
    const t = (cut?.title ?? "").trim();
    return t.length > 0 ? t : null;
  } catch {
    return null;
  }
}

/**
 * What a delete's answer says of the titles it cut, or null when none. Counts
 * only, never the title (the privacy fence DEL1's answer keeps).
 */
export function titleCutWords(cut: { readonly chapters: number; readonly summaries: number }): string | null {
  const parts: string[] = [];
  if (cut.chapters > 0) parts.push(cut.chapters === 1 ? "one chapter" : `${String(cut.chapters)} chapters`);
  if (cut.summaries > 0) parts.push(cut.summaries === 1 ? "one chapter summary" : `${String(cut.summaries)} chapter summaries`);
  if (parts.length === 0) return null;
  return `Its title is also off ${parts.join(" and ")} named after it.`;
}
