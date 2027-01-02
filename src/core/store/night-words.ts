/**
 * WHAT A NIGHT SAYS WITHOUT A DELETED MEMORY (2027-01-02): a dream's title and
 * journal, a reflection's entry, share, title and own line, and the entry's
 * memory. Decided here once, and asked twice: in the 24 hours an undo has, as a
 * night is read (`Store#dream`, `Store#reflection`), with nothing stored changed;
 * then by the erase, which stores it (`owner-op-seam.ts`).
 *
 * A night that was shown the memory, cited it or changed it goes whole. One
 * that only says what it says loses those sentences (`cut-night.ts`).
 *
 * Apart from `owner-op-seam.ts`, which few files may import: nothing here
 * writes. Nothing it imports may lead back to the store, which imports it.
 */
import { CUT_MARK, cutNight, givesAway } from "../cut-night.js";
import { likenessTo } from "../likeness.js";
import { contentWords } from "../self/content-words.js";
import { NOT_CARD_FACT } from "./card-fact.js";
import type { Db } from "./db.js";
import type { Store } from "./index.js";
import { REDACTED_REFLECTION, saidInDetail } from "./reflection-words.js";

/** Does a text say what the deleted memory said? */
export interface Quotes {
  (text: string): boolean;
  /** The memory's words of meaning. */
  readonly words: ReadonlySet<string>;
}

/** What a redacted dream journal says instead, title and entry. */
export const REDACTED_JOURNAL_TITLE = "(redacted)";
export const REDACTED_JOURNAL =
  "[This dream's journal was redacted: it was shown, changed or quoted a memory the owner removed.]";

/**
 * The words of the other live memories a LIKE pattern finds (`likeness.ts#elsewhere`): not the ones erased with it, not
 * an older wording that was replaced, and not what a night wrote from it: a reflection's own entry, or a person card's fact.
 */
function saidByOthers(db: Db, gone: readonly string[]): (like: string) => string[] {
  return (like) =>
    db
      .all<{ title: string | null; body: string }>(
        `SELECT title, body FROM memories
          WHERE type = 'memory' AND archived = 0 AND superseded_by IS NULL AND (body LIKE ? OR title LIKE ?)
            AND id NOT IN (${gone.map(() => "?").join(", ")})
            AND id NOT IN (SELECT entry_id FROM reflections WHERE entry_id IS NOT NULL)
            AND ${NOT_CARD_FACT}
          LIMIT 50`,
        like,
        like,
        ...gone,
      )
      .map((r) => `${r.title ?? ""}\n${r.body}`);
}

/** The test for one deleted memory. `gone`: the ids deleted with it, which aren't others that say it too. */
export function quotesOf(store: Pick<Store, "list" | "docFrequency">, db: Db, memory: { readonly title: string | null; readonly body: string }, gone: readonly string[]): Quotes {
  return Object.assign(likenessTo(store, [memory.body], { title: memory.title, elsewhere: saidByOthers(db, gone) }), { words: contentWords(memory.body) });
}

/** A JSON id list without `id`, and whether it had it. */
function without(json: string, id: string): { json: string; had: boolean } {
  try {
    const ids: unknown = JSON.parse(json);
    if (!Array.isArray(ids)) return { json, had: false };
    const kept = ids.filter((x) => x !== id);
    return { json: JSON.stringify(kept), had: kept.length !== ids.length };
  } catch {
    return { json, had: false };
  }
}

/** What is left of a night's text, and whether a title or a line of its own goes with what was lost. */
interface Cut {
  readonly text: string;
  /** It says it too, or names what only the lost sentences named. */
  readonly goes: (words: string | null) => boolean;
}

/** Null when the night has to go whole: nothing would be left, or what is left still says it. */
function cutWords(text: string | null, title: string | null, quotes: Quotes): Cut | null {
  if (text === null || text === "") return null;
  const cut = quotes(text) ? cutNight(text, quotes, quotes.words) : { text, lost: title !== null && quotes(title) ? title : "" };
  if (cut === null) return null;
  const kept = cut.text.replace(CUT_MARK, "");
  const goes = (words: string | null): boolean => words !== null && words !== "" && (quotes(words) || givesAway(words, cut.lost, kept));
  return quotes(`${title === null || goes(title) ? "" : title}\n${kept}`) ? null : { text: cut.text, goes };
}

/** A dream's title and journal without memory `id`; null when they stay as they are. `changed`: it changed that memory. */
export function dreamWithout(d: { readonly shown: string; readonly title: string | null; readonly journal: string | null }, id: string, changed: boolean, quotes: Quotes): { title: string | null; journal: string | null } | null {
  if (d.journal === REDACTED_JOURNAL || (d.journal === null && d.title === null)) return null;
  const whole = changed || without(d.shown, id).had;
  if (!whole && !quotes(`${d.title ?? ""}\n${d.journal ?? ""}`)) return null;
  const cut = whole ? null : cutWords(d.journal, d.title, quotes);
  return cut === null ? { title: REDACTED_JOURNAL_TITLE, journal: REDACTED_JOURNAL } : { title: cut.goes(d.title) ? REDACTED_JOURNAL_TITLE : d.title, journal: cut.text };
}

/** The columns of a reflection that hold words, or ids that say what it was about. */
export interface ReflectionWords {
  readonly shown: string;
  readonly cites: string;
  readonly share_cites: string;
  readonly entry: string | null;
  readonly share: string | null;
  readonly share_state: string;
  readonly detail: string;
}

/** The words of a reflection entry's memory. */
export interface EntryWords {
  readonly title: string | null;
  readonly body: string;
}

/** The title a redacted reflection entry's memory carries. */
const REDACTED_ENTRY_TITLE = "Reflected: [redacted]";

/**
 * A reflection without memory `id`, and what its entry's memory becomes; null when it stays as it is. Whole: its entry
 * and share become a line saying so, and what its `detail` says in words goes empty. In part: the sentences that say
 * it, and its share, title and lines where they say the same. Either way a share not yet told is not told, and the id
 * leaves its lists.
 */
export function reflectionWithout(r: ReflectionWords, id: string, quotes: Quotes): { readonly row: ReflectionWords; readonly entryMemory: (title: string | null, body: string) => EntryWords } | null {
  const shown = without(r.shown, id);
  const cites = without(r.cites, id);
  const shareCites = without(r.share_cites, id);
  const own = saidInDetail(r.detail);
  const linked = shown.had || cites.had || shareCites.had;
  // A row already redacted is read again only for a line sent since (a later `finish`).
  const quoted = (r.entry !== REDACTED_REFLECTION || own !== null) && quotes(`${r.entry ?? ""}\n${r.share ?? ""}\n${own?.words ?? ""}`);
  if (!linked && !quoted) return null;
  const cut = linked || r.entry === REDACTED_REFLECTION ? null : cutWords(r.entry, null, quotes);
  const shareGoes = r.share !== null && (cut === null || cut.goes(r.share));
  const row: ReflectionWords = {
    shown: shown.json,
    cites: cites.json,
    share_cites: shareCites.json,
    entry: r.entry === null ? null : (cut?.text ?? REDACTED_REFLECTION),
    share: shareGoes ? REDACTED_REFLECTION : r.share,
    share_state: (cut === null || shareGoes) && (r.share_state === "offered" || r.share_state === "carried") ? "none" : r.share_state,
    detail: (cut === null ? own : saidInDetail(r.detail, undefined, cut.goes))?.without ?? r.detail,
  };
  const entryMemory = (title: string | null, body: string): EntryWords => {
    const left = cut === null ? null : quotes(body) ? cutWords(body, null, quotes) : { text: body };
    if (cut === null || left === null) return { title: REDACTED_ENTRY_TITLE, body: REDACTED_REFLECTION };
    return { title: title !== null && cut.goes(title.replace(/^Reflected: /u, "")) ? REDACTED_ENTRY_TITLE : title, body: left.text };
  };
  return { row, entryMemory };
}
