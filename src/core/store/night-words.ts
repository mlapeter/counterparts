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
import type { DreamChangeRow, DreamRow, MemoryRow, ReflectionRow, Store } from "./index.js";
import { REDACTED_REFLECTION, candidatesWithout, saidInDetail } from "./reflection-words.js";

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

/** The deleted memories whose words are still in the store: in the hours an undo has, or with an erase not finished. */
export function hiddenRows(db: Db, denied: (id: string) => boolean): { id: string; title: string | null; body: string }[] {
  return db
    .all<{ id: string; title: string | null; body: string }>("SELECT id, title, body FROM memories WHERE body != '' AND id IN (SELECT memory_id FROM removal_record)")
    .filter((r) => denied(r.id));
}

const listOf = (json: string): unknown[] => {
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
const objectOf = (json: string): Record<string, unknown> => {
  try {
    const v: unknown = JSON.parse(json);
    return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

interface Gone {
  readonly id: string;
  readonly quotes: Quotes;
  readonly candidates: ReturnType<typeof candidatesWithout>;
}

/**
 * THE NIGHTS AS THEY ARE SEEN WHILE A DELETE CAN STILL BE UNDONE: what the erase will leave, with nothing stored
 * changed, so an undo brings back every word by being read again. A reflection still being written is left alone: what
 * it was handed is in its session already, and its own checks refuse a deleted memory.
 */
export class SeenNights {
  private asOf = -1;
  private gone: Gone[] = [];
  private readonly kept = new Map<string, { readonly raw: string; readonly seen: unknown }>();

  private readonly store: Store;
  private readonly db: Db;
  private readonly denied: (id: string) => boolean;

  constructor(store: Store, db: Db, denied: (id: string) => boolean) {
    this.store = store;
    this.db = db;
    this.denied = denied;
  }

  /** The deleted memories to read without, asked again only when the removal record has grown. */
  private without(): readonly Gone[] {
    const asOf = this.store.removalSeq();
    if (asOf !== this.asOf) {
      const here = hiddenRows(this.db, this.denied);
      const ids = here.map((r) => r.id);
      this.gone = here.map((r) => {
        const quotes = quotesOf(this.store, this.db, r, ids);
        return { id: r.id, quotes, candidates: candidatesWithout(this.db, (x) => x === r.id, quotes) };
      });
      this.kept.clear();
      this.asOf = asOf;
    }
    return this.gone;
  }

  /** `make` once for each wording of a row. */
  private once<T>(key: string, raw: string, make: () => T): T {
    const had = this.kept.get(key);
    if (had?.raw === raw) return had.seen as T;
    const seen = make();
    this.kept.set(key, { raw, seen });
    return seen;
  }

  dream(d: DreamRow): DreamRow {
    const gone = this.without();
    if (gone.length === 0 || (d.journal === null && d.title === null)) return d;
    const words = this.once(`dream ${d.id}`, `${d.shown}\n${d.title ?? ""}\n${d.journal ?? ""}`, () => {
      let now: { title: string | null; journal: string | null } = { title: d.title, journal: d.journal };
      for (const g of gone) {
        const changed = this.db.get("SELECT 1 AS n FROM dream_changes WHERE dream_id = ? AND (ref = ? OR ref2 = ?) LIMIT 1", d.id, g.id, g.id) !== undefined;
        now = dreamWithout({ shown: d.shown, ...now }, g.id, changed, g.quotes) ?? now;
      }
      return now;
    });
    return { ...d, ...words };
  }

  /** A dream's change; only a belief it proposed has words. */
  change(c: DreamChangeRow): DreamChangeRow {
    if (c.action !== "belief-candidate") return c;
    const gone = this.without();
    const detail = gone.length === 0 ? c.detail : this.once(`change ${c.dream_id}#${String(c.seq)}`, c.detail, () => gone.reduce((d, g) => g.candidates.change(`${c.dream_id}#${String(c.seq)}`, d) ?? d, c.detail));
    return detail === c.detail ? c : { ...c, detail };
  }

  private reflectionNow(r: ReflectionRow): { readonly row: ReflectionWords; readonly entryMemory: ((title: string | null, body: string) => EntryWords) | null } | null {
    const gone = this.without();
    if (gone.length === 0 || r.state !== "reflected") return null;
    return this.once(`reflection ${r.id}`, [r.shown, r.cites, r.share_cites, r.entry, r.share, r.share_state, r.detail].join("\n"), () => {
      let row: ReflectionWords = r;
      const steps: ((title: string | null, body: string) => EntryWords)[] = [];
      for (const g of gone) {
        const next = reflectionWithout(row, g.id, g.quotes);
        if (next !== null) {
          row = next.row;
          steps.push(next.entryMemory);
        }
        const detail = g.candidates.reflection(row.detail);
        if (detail !== null) row = { ...row, detail };
      }
      if (row === r) return null;
      return { row, entryMemory: steps.length === 0 ? null : (title: string | null, body: string) => steps.reduce<EntryWords>((w, step) => step(w.title, w.body), { title, body }) };
    });
  }

  reflection(r: ReflectionRow): ReflectionRow {
    const now = this.reflectionNow(r);
    if (now === null) return r;
    const { shown, cites, share_cites, entry, share, share_state, detail } = now.row;
    return { ...r, shown, cites, share_cites, entry, share, share_state: share_state as ReflectionRow["share_state"], detail };
  }

  /** A reflection entry's memory ("Reflected: ..."), which holds the same words; any other memory as it is. */
  memory<T extends MemoryRow>(m: T): T {
    if (m.source !== "reflection" || m.body === "" || this.without().length === 0) return m;
    const r = this.db.get<ReflectionRow>("SELECT * FROM reflections WHERE entry_id = ?", m.id);
    const now = r === undefined ? null : this.reflectionNow(r);
    return now === null || now.entryMemory === null ? m : { ...m, ...now.entryMemory(m.title, m.body) };
  }

  /** The same for a read of many memories at once: each with its title, its whole words, or both. */
  memories<T extends { readonly id: string; readonly title: string | null; readonly body?: string }>(rows: T[]): T[] {
    if (rows.length === 0 || this.without().length === 0) return rows;
    const entries = new Map<string, (title: string | null, body: string) => EntryWords>();
    for (const r of this.db.all<ReflectionRow>("SELECT * FROM reflections WHERE entry_id IS NOT NULL")) {
      const now = this.reflectionNow(r);
      if (now !== null && now.entryMemory !== null && r.entry_id !== null) entries.set(r.entry_id, now.entryMemory);
    }
    if (entries.size === 0) return rows;
    return rows.map((m) => {
      const now = entries.get(m.id)?.(m.title, m.body ?? "");
      return now === undefined ? m : { ...m, title: now.title, ...(m.body === undefined || m.body === "" ? {} : { body: now.body }) };
    });
  }

  /**
   * WHAT A WRITER GIVES BACK OF A REFLECTION IT READ THIS WAY is not news: a field that comes back as it was seen is
   * kept as it is stored, and an id it was not shown stays in its list. Else a second finish in those hours would
   * store the cut, and an undo could not bring it back.
   */
  patchOf<P extends { entry?: string | null; share?: string | null; cites?: readonly string[]; shareCites?: readonly string[]; shareState?: string; detail?: Record<string, unknown> }>(stored: ReflectionRow, patch: P): P {
    const seen = this.reflection(stored);
    if (seen === stored) return patch;
    const out = { ...patch };
    if (patch.entry === seen.entry) out.entry = stored.entry;
    const hidden = (was: string, is: string): string[] => {
      const shown = new Set(listOf(is));
      return listOf(was).filter((x): x is string => typeof x === "string" && !shown.has(x));
    };
    if (patch.cites !== undefined) out.cites = [...new Set([...patch.cites, ...hidden(stored.cites, seen.cites)])];
    // A share it couldn't see is not one it took back: having none of its own to offer, it leaves that one as it was.
    const unseenShare = seen.share !== stored.share || seen.share_state !== stored.share_state;
    if (unseenShare && patch.share !== undefined && (patch.share === null || patch.share === seen.share)) {
      delete out.share;
      delete out.shareCites;
      if (patch.shareState === "none") delete out.shareState;
    }
    if (patch.detail !== undefined) out.detail = unseen(patch.detail, objectOf(seen.detail), objectOf(stored.detail)) as Record<string, unknown>;
    return out;
  }
}

/** `given`, with each part of it that is as it was `seen` put back as it is `stored`. */
function unseen(given: unknown, seen: unknown, stored: unknown): unknown {
  if (JSON.stringify(given) === JSON.stringify(seen)) return stored;
  if (Array.isArray(given) && Array.isArray(seen) && Array.isArray(stored) && seen.length === stored.length) return given.map((x, i) => (i < seen.length ? unseen(x, seen[i], stored[i]) : x));
  const plain = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
  if (plain(given) && plain(seen) && plain(stored)) return Object.fromEntries(Object.entries(given).map(([k, v]) => [k, k in seen ? unseen(v, seen[k], stored[k]) : v]));
  return given;
}
