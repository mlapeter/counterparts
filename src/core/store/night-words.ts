/**
 * WHAT A NIGHT SAYS WITHOUT A DELETED MEMORY (2027-01-02): a dream's title and
 * journal, a reflection's entry, share, title and own line, and the entry's
 * memory. Decided here once, and asked twice: in the 24 hours an undo has, as a
 * night is shown (`Store#asShown`), with nothing stored changed;
 * then by the erase, which stores it (`owner-op-seam.ts`).
 *
 * A night that was shown the memory, cited it or changed it goes whole. One
 * that only says what it says loses those sentences (`cut-night.ts`).
 *
 * Apart from `owner-op-seam.ts`, which few files may import: nothing here
 * writes. Nothing it imports may lead back to the store, which imports it.
 */
import { CUT_MARK, cutNight, givesAway } from "../cut-night.js";
import { likenessTo, titleSays } from "../likeness.js";
import type { Likeness } from "../likeness.js";
import { contentWords } from "../self/content-words.js";
import { hasSynced } from "../sync/tables.js";
import { NOT_CARD_FACT } from "./card-fact.js";
import type { Db } from "./db.js";
import type { DreamChangeRow, DreamRow, MemoryRow, ReflectionRow, Store } from "./index.js";
import { dayOn, pageTextWithout, pageWithout, pagesStored } from "./page-words.js";
import type { PageWords } from "./page-words.js";
import { reasonsOnRows } from "./reasons.js";
import { REDACTED_REFLECTION, candidatesWithout, saidInDetail } from "./reflection-words.js";

/** Does a text say what the deleted memory said? */
export interface Quotes {
  (text: string): boolean;
  /** The memory's words of meaning. */
  readonly words: ReadonlySet<string>;
  /** What this test left of a text already: by then only looked up. */
  readonly cuts?: Cuts;
  /** No text is cut: one that says it goes whole. So it is where sync is on or was. */
  readonly whole?: boolean;
}
/** By a title and a text, what is left of the text and what was lost; null when nothing may stay. The words are the key, so one that changed is cut anew. */
export type Cuts = Map<string, { readonly text: string; readonly lost: string; readonly kept: string } | null>;

const NO_WORDS: ReadonlySet<string> = new Set();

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
export function quotesOf(store: Pick<Store, "list" | "docFrequency">, db: Db, memory: { readonly title: string | null; readonly body: string }, gone: readonly string[]): Quotes & Likeness {
  return Object.assign(likenessTo(store, [memory.body], { title: memory.title, elsewhere: saidByOthers(db, gone) }), { words: contentWords(memory.body), whole: hasSynced(db) });
}

/**
 * The same for a reason on another row (`reasons.ts`), which goes whole: there a phrase that three others have is
 * everybody's, however long, and a sentence that three others say whole. "We will see how it goes." then costs nobody a
 * reason. It does with only two others, when those others are deleted too, when the memory's sentence goes on with
 * something of its own ("... on weekdays, and the smith takes it"), and past so many searches (`likeness.ts#SEARCHES`).
 */
export function quotedByReason(store: Pick<Store, "list" | "docFrequency">, db: Db, memory: { readonly title: string | null; readonly body: string }, gone: readonly string[]): Likeness {
  return likenessTo(store, [memory.body], { title: memory.title, elsewhere: saidByOthers(db, gone), anyLength: true });
}

/**
 * The same for my page (`page-words.ts`), which loses the sentence. A title counts from six words: a shorter one names
 * something, and a page that walks along the Smith River says nothing of a memory called "Smith River".
 */
export function quotedOnPage(store: Pick<Store, "list" | "docFrequency">, db: Db, memory: { readonly title: string | null; readonly body: string }, gone: readonly string[]): Likeness {
  return likenessTo(store, [memory.body], { title: titleSays(memory.title ?? "") ? memory.title : null, elsewhere: saidByOthers(db, gone), anyLength: true });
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
  if (quotes.whole === true || text === null || text === "") return null;
  const key = JSON.stringify([title, text]);
  let left = quotes.cuts?.get(key);
  if (left === undefined) {
    left = leftOf(text, title, quotes);
    quotes.cuts?.set(key, left);
  }
  return left === null ? null : { text: left.text, goes: goesWith(left, quotes) };
}

/** Of a title, or a line of its own: does it say it too, or name what only the lost sentences named? */
const goesWith = (left: { readonly lost: string; readonly kept: string }, quotes: Quotes) => (words: string | null): boolean =>
  words !== null && words !== "" && (quotes(words) || givesAway(words, left.lost, left.kept));

function leftOf(text: string, title: string | null, quotes: Quotes): { text: string; lost: string; kept: string } | null {
  const cut = quotes(text) ? cutNight(text, quotes, quotes.words) : { text, lost: title !== null && quotes(title) ? title : "" };
  if (cut === null) return null;
  const left = { ...cut, kept: cut.text.replace(CUT_MARK, "") };
  return quotes(`${title === null || goesWith(left, quotes)(title) ? "" : title}\n${left.kept}`) ? null : left;
}

/** A dream's title and journal without memory `id`; null when they stay as they are. `changed`: it changed that memory, or another computer named it. */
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

/** The same, and whether words that hang on it go too (a feeling's, a trait's, a tag): all of them with a whole entry; with one cut, those that say it, or name what only the lost sentences named. */
export interface EntryLeft extends EntryWords {
  readonly goes: (words: string) => boolean;
}

/** What hangs on a reflection's entry as the erase leaves it: a dream can record a feeling on it, and the nightly tagging gives it tags. */
export function besideWithout<T extends { readonly carried_by: string; readonly core?: string; readonly other_word?: string | null }>(f: T, left: EntryLeft): T {
  const own = f.other_word ?? null;
  // The feeling stays, its words go; a word off the wheel becomes its core, as in `owner-op-seam.ts#blankCopiedFeelingWords`.
  if (!(f.carried_by !== "" && left.goes(f.carried_by)) && !(own !== null && own !== f.core && left.goes(own))) return f;
  return { ...f, carried_by: "", ...(own === null ? {} : { other_word: f.core }) };
}

/** Those words, of one entry: what the erase will ask about. */
const besideEntry = (db: Db, entryId: string): string[] => {
  const all = (sql: string): string[] => {
    try {
      return db.all<{ words: string | null }>(sql, entryId).flatMap((r) => (r.words === null || r.words === "" ? [] : [r.words]));
    } catch {
      return []; // a store from before that table
    }
  };
  return [...all("SELECT carried_by AS words FROM feelings WHERE memory_id = ?"), ...all("SELECT other_word AS words FROM feelings WHERE memory_id = ?"), ...all("SELECT carried_by AS words FROM traits WHERE memory_id = ?"), ...all("SELECT tag AS words FROM memory_tags WHERE memory_id = ?")];
};

/** The title a redacted reflection entry's memory carries. */
const REDACTED_ENTRY_TITLE = "Reflected: [redacted]";
/** What is left of one that goes whole. */
export const WHOLE_ENTRY = (): EntryLeft => ({ title: REDACTED_ENTRY_TITLE, body: REDACTED_REFLECTION, goes: () => true });

/**
 * A reflection without memory `id`, and what its entry's memory becomes; null when it stays as it is. Whole: its entry
 * and share become a line saying so, and what its `detail` says in words goes empty. In part: the sentences that say
 * it, and its share, title and lines where they say the same. Either way a share not yet told is not told, and the id
 * leaves its lists. `named`: by another computer, which had the words (sync).
 */
export function reflectionWithout(r: ReflectionWords, id: string, quotes: Quotes, named = false): { readonly row: ReflectionWords; /** By its lists, and not by its words. */ readonly linked: boolean; readonly quoted: boolean; readonly entryMemory: (title: string | null, body: string) => EntryLeft } | null {
  const shown = without(r.shown, id);
  const cites = without(r.cites, id);
  const shareCites = without(r.share_cites, id);
  const own = saidInDetail(r.detail);
  const linked = shown.had || cites.had || shareCites.had;
  // A row already redacted is read again only for a line sent since (a later `finish`).
  const quoted = (r.entry !== REDACTED_REFLECTION || own !== null) && quotes(`${r.entry ?? ""}\n${r.share ?? ""}\n${own?.words ?? ""}`);
  if (!linked && !quoted && !(named && r.entry !== REDACTED_REFLECTION)) return null;
  const cut = linked || named || r.entry === REDACTED_REFLECTION ? null : cutWords(r.entry, null, quotes);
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
  const entryMemory = (title: string | null, body: string): EntryLeft => {
    const left = cut === null ? null : quotes(body) ? cutWords(body, null, quotes) : { text: body, goes: () => false };
    if (cut === null || left === null) return WHOLE_ENTRY();
    return { title: title !== null && cut.goes(title.replace(/^Reflected: /u, "")) ? REDACTED_ENTRY_TITLE : title, body: left.text, goes: (words) => cut.goes(words) || left.goes(words) };
  };
  return { row, linked, quoted, entryMemory };
}

/** The rows an erase reads, as it stores them (`owner-op-seam.ts`). */
export type DreamNight = { readonly id: string; readonly shown: string; readonly title: string | null; readonly journal: string | null };
export type ReflectionNight = ReflectionWords & { readonly id: string; readonly entry_id: string | null };
export type ProposedNight = { readonly dream_id: string; readonly seq: number; readonly detail: string };
export const dreamNights = (db: Db): DreamNight[] => db.all("SELECT id, shown, title, journal FROM dreams WHERE journal IS NOT NULL OR title IS NOT NULL");
export const reflectionNights = (db: Db): ReflectionNight[] => db.all("SELECT id, shown, cites, share_cites, entry, entry_id, share, share_state, detail FROM reflections");
/** The dreams that changed a memory. */
export const dreamsChanging = (db: Db, id: string): ReadonlySet<string> =>
  new Set(db.all<{ dream_id: string }>("SELECT DISTINCT dream_id FROM dream_changes WHERE ref = ? OR ref2 = ?", id, id).map((r) => r.dream_id));

/** Of one memory: each text the word test was asked about, and each it cut. */
export interface NightsAsked {
  readonly said: Map<string, boolean>;
  readonly cuts: Cuts;
  /** And each reason (`quotedByReason`). */
  readonly reasons: Map<string, boolean>;
  /** Of my page, which is asked another test (`quotedOnPage`): each text of it, and what was left of it. */
  readonly page: { readonly said: Map<string, boolean>; readonly left: Map<string, string | null> };
}

/** What a decision asks the word test, answered a step at a time; its result once nothing it asked is unanswered. */
function* settled<T>({ said, cuts }: NightsAsked, asking: Quotes & Likeness, make: (quotes: Quotes) => T): Generator<void, T> {
  for (;;) {
    const open = new Set<string>();
    // Unanswered is "no" for now: the sentences are asked about at the next turn, once it is known that the night has one.
    const now: Cuts = new Map();
    const made = make(Object.assign((text: string): boolean => said.get(text) ?? (text !== "" && (open.add(text), false)), { words: asking.words, cuts: now, whole: asking.whole === true }));
    yield;
    if (open.size === 0) {
      for (const [key, left] of now) cuts.set(key, left);
      return made;
    }
    for (const text of open) {
      said.set(text, yield* asking.steps(text));
      yield;
    }
  }
}

/**
 * EVERY QUESTION THE ERASE OF THESE MEMORIES WILL ASK THE WORD TEST, answered a step at a time, by deciding what it will
 * decide, one memory after the other as it does: the second finds the nights as the first left them. Then the reasons on
 * rows (`reasons.ts`), each asked whole. Nothing is written. What it cut is handed over too, so the write only looks it up.
 */
export function* askedOfNights(
  store: Pick<Store, "list" | "docFrequency">,
  db: Db,
  memories: readonly { readonly id: string; readonly title: string | null; readonly body: string }[],
): Generator<void, Map<string, NightsAsked>> {
  const answers = new Map<string, NightsAsked>();
  const ids = memories.map((m) => m.id);
  const dreams = dreamNights(db);
  const reflections = reflectionNights(db).map((r) => ({
    row: r,
    memory: r.entry_id === null ? undefined : db.get<EntryWords>("SELECT title, body FROM memories WHERE id = ? AND body != ''", r.entry_id),
    beside: r.entry_id === null ? [] : besideEntry(db, r.entry_id),
  }));
  const changes = db.all<ProposedNight>("SELECT dream_id, seq, detail FROM dream_changes WHERE action = 'belief-candidate'");
  yield;
  const reasons = [...new Set(reasonsOnRows(db).map((r) => r.why))];
  const pages: PageWords[] = pagesStored(db).map(({ body, meta }) => ({ body, meta }));
  const texts = new Set<string>();
  yield;
  for (const m of memories) {
    const said = new Map<string, boolean>();
    const asked: NightsAsked = { said, cuts: new Map(), reasons: new Map(), page: { said: new Map(), left: new Map() } };
    answers.set(m.id, asked);
    const asking = quotesOf(store, db, m, ids);
    const changed = dreamsChanging(db, m.id);
    yield;
    for (const [i, d] of dreams.entries()) {
      const now = yield* settled(asked, asking, (q) => dreamWithout(d, m.id, changed.has(d.id), q));
      if (now !== null) dreams[i] = { ...d, ...now };
    }
    for (const r of reflections) {
      const now = yield* settled(asked, asking, (q) => {
        const left = reflectionWithout(r.row, m.id, q);
        if (left === null) return null;
        const memory = r.memory === undefined || r.row.entry_id === m.id ? undefined : left.entryMemory(r.memory.title, r.memory.body);
        for (const words of memory === undefined ? [] : r.beside) memory?.goes(words);
        return { row: left.row, memory: memory ?? r.memory };
      });
      if (now === null) continue;
      r.row = { ...r.row, ...now.row };
      r.memory = now.memory;
    }
    let quotes: Quotes = asking;
    const candidates = candidatesWithout(db, (x) => x === m.id, (text) => quotes(text));
    for (const [i, c] of changes.entries()) {
      const detail = yield* settled(asked, asking, (q) => ((quotes = q), candidates.change(`${c.dream_id}#${String(c.seq)}`, c.detail)));
      if (detail !== null) changes[i] = { ...c, detail };
    }
    for (const r of reflections) {
      const detail = yield* settled(asked, asking, (q) => ((quotes = q), candidates.reflection(r.row.detail)));
      if (detail !== null) r.row = { ...r.row, detail };
    }
    const byReason = quotedByReason(store, db, m, ids);
    for (const why of reasons) {
      asked.reasons.set(why, yield* byReason.steps(why));
      yield;
    }
    const onPage = quotedOnPage(store, db, m, ids);
    for (const [i, p] of pages.entries()) {
      pageWithout(p, (text) => (texts.add(text), null));
      for (const text of texts) {
        if (!asked.page.left.has(text)) asked.page.left.set(text, yield* settled({ said: asked.page.said, cuts: new Map(), reasons: asked.reasons, page: asked.page }, Object.assign(onPage, { words: NO_WORDS }), (q) => pageTextWithout(text, q)));
      }
      texts.clear();
      pages[i] = pageWithout(p, (text) => asked.page.left.get(text) ?? null) ?? p;
      yield;
    }
  }
  return answers;
}

/**
 * The deleted memories whose words are still in the store: in the hours an undo has, or with an erase not finished. IN THE
 * ORDER A SWEEP ERASES THEM (the console's `sweepSteps`: erases begun, then holds by when they were placed), as each finds
 * a night the way the one before left it, and two whose sentences stand side by side can leave it differently.
 */
export function hiddenRows(db: Db, denied: (id: string) => boolean): { id: string; title: string | null; body: string }[] {
  return db
    .all<{ id: string; title: string | null; body: string }>(`SELECT m.id, m.title, m.body FROM memories m
         JOIN (SELECT memory_id, MIN(CASE WHEN stage = 'dark' THEN seq END) AS dark, MAX(CASE WHEN stage = 'held' THEN seq END) AS held
                 FROM removal_record GROUP BY memory_id) r ON r.memory_id = m.id
         LEFT JOIN removal_record h ON h.seq = r.held
        WHERE m.body != '' ORDER BY r.dark IS NULL, r.dark, h.at, m.id`,
    )
    .filter((r) => denied(r.id));
}

interface Gone {
  readonly id: string;
  readonly quotes: Quotes;
  readonly byReason: Likeness;
  readonly onPage: (text: string) => boolean;
  readonly candidates: ReturnType<typeof candidatesWithout>;
}

/** The page's versions say mostly the same sentences, so each is asked about once. Of whole pages only the last is kept. */
function eachOnce(says: (text: string) => boolean): (text: string) => boolean {
  const known = new Map<string, boolean>();
  let last: { readonly text: string; readonly is: boolean } | null = null;
  return (text) => {
    if (text.length > 1_000) return (last = last?.text === text ? last : { text, is: says(text) }).is;
    let is = known.get(text);
    if (is === undefined) known.set(text, (is = says(text)));
    return is;
  };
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
        return { id: r.id, quotes, byReason: quotedByReason(this.store, this.db, r, ids), onPage: eachOnce(quotedOnPage(this.store, this.db, r, ids)), candidates: candidatesWithout(this.db, (x) => x === r.id, quotes) };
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

  /** Does this text, somebody's reason on a row (`reasons.ts`), say a deleted memory? */
  says(text: string): boolean {
    const gone = this.without();
    return gone.length > 0 && this.once(`reason ${text}`, "", () => gone.some((g) => g.byReason(text)));
  }

  /** My page's row, or an earlier version of it. */
  page<T extends PageWords>(p: T): T {
    const gone = this.without();
    if (gone.length === 0 || p.body === "") return p;
    const now = this.once(`page ${p.body}`, p.meta, () =>
      gone.reduce<PageWords>((was, g) => pageWithout(was, (text) => this.once(`page of ${g.id} ${text}`, "", () => pageTextWithout(text, g.onPage))) ?? was, p));
    return now === p ? p : { ...p, body: now.body, meta: now.meta };
  }

  /** A line of the log: day's end's account of the day on it. */
  event<T extends { readonly name: string; readonly payload: string | null }>(r: T): T {
    const day = dayOn(r);
    const now = day === null ? null : this.page<PageWords>(day);
    return day === null || now === day || now === null ? r : { ...r, payload: day.as(now) };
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

  private reflectionNow(r: ReflectionRow): { readonly row: ReflectionWords; readonly entryMemory: ((title: string | null, body: string) => EntryLeft) | null } | null {
    const gone = this.without();
    if (gone.length === 0 || r.state !== "reflected") return null;
    return this.once(`reflection ${r.id}`, [r.shown, r.cites, r.share_cites, r.entry, r.share, r.share_state, r.detail].join("\n"), () => {
      let row: ReflectionWords = r;
      const steps: ((title: string | null, body: string) => EntryLeft)[] = [];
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
      return { row, entryMemory: steps.length === 0 ? null : (title: string | null, body: string) => steps.reduce<EntryLeft>((w, step) => {
        const next = step(w.title, w.body);
        return { ...next, goes: (words) => w.goes(words) || next.goes(words) };
      }, { title, body, goes: () => false }) };
    });
  }

  reflection(r: ReflectionRow): ReflectionRow {
    const now = this.reflectionNow(r);
    if (now === null) return r;
    const { shown, cites, share_cites, entry, share, share_state, detail } = now.row;
    return { ...r, shown, cites, share_cites, entry, share, share_state: share_state as ReflectionRow["share_state"], detail };
  }

  /** Whether `memory` could change this one: asked before its whole row is read, since a search reads every memory. */
  mayDiffer(id: string): boolean {
    return this.without().length > 0 && this.db.get<{ source: string | null }>("SELECT source FROM memories WHERE id = ?", id)?.source === "reflection";
  }

  /** A reflection entry's memory ("Reflected: ..."), which holds the same words; any other memory as it is. */
  memory<T extends MemoryRow>(m: T): T {
    if (m.source !== "reflection" || m.body === "" || this.without().length === 0) return m;
    const r = this.db.get<ReflectionRow>("SELECT * FROM reflections WHERE entry_id = ?", m.id);
    const now = r === undefined ? null : this.reflectionNow(r);
    if (now === null || now.entryMemory === null) return m;
    const { title, body } = now.entryMemory(m.title, m.body);
    return { ...m, title, body };
  }

  /** What is left of a reflection entry, for what hangs on it; null when it isn't one, or stays as it is. */
  private entryLeft(id: string): EntryLeft | null {
    const m = this.db.get<{ title: string | null; body: string }>("SELECT title, body FROM memories WHERE id = ? AND source = 'reflection' AND body != ''", id);
    const r = m === undefined ? undefined : this.db.get<ReflectionRow>("SELECT * FROM reflections WHERE entry_id = ?", id);
    if (m === undefined || r === undefined) return null;
    return this.once(`entry ${id}`, JSON.stringify([m, r]), () => {
      const left = this.reflectionNow(r)?.entryMemory?.(m.title, m.body) ?? null;
      const said = new Map<string, boolean>();
      return left === null ? null : { ...left, goes: (words) => said.get(words) ?? (said.set(words, left.goes(words)).get(words) as boolean) };
    });
  }

  /** Feelings or trait nudges, those on such an entry without the words that go with it. */
  beside<T extends { readonly memory_id: string; readonly carried_by: string; readonly core?: string; readonly other_word?: string | null }>(rows: T[]): T[] {
    if (rows.length === 0 || this.without().length === 0) return rows;
    const entries = new Map<string, EntryLeft | null>();
    return rows.map((f) => {
      if (!entries.has(f.memory_id)) entries.set(f.memory_id, this.entryLeft(f.memory_id));
      const left = entries.get(f.memory_id) ?? null;
      return left === null ? f : besideWithout(f, left);
    });
  }

  /** The tags that go with such entries, by memory: all of them, one memory's, one tag's, or those of entries with any of some tags. Empty for most stores. */
  tagsGone(of: { readonly id?: string; readonly tag?: string; readonly on?: readonly string[] } = {}): ReadonlyMap<string, ReadonlySet<string>> {
    const gone = new Map<string, Set<string>>();
    if (this.without().length === 0) return gone;
    const rows = this.db.all<{ id: string; tag: string }>(
      `SELECT t.memory_id AS id, t.tag AS tag FROM memory_tags t JOIN reflections r ON r.entry_id = t.memory_id
        WHERE 1 = 1${of.id === undefined ? "" : " AND t.memory_id = ?"}${of.tag === undefined ? "" : " AND t.tag = ?"}${of.on === undefined ? "" : ` AND t.memory_id IN (SELECT memory_id FROM memory_tags WHERE tag IN (${of.on.map(() => "?").join(", ")}))`}`,
      ...[of.id, of.tag, ...(of.on ?? [])].filter((x) => x !== undefined),
    );
    const entries = new Map<string, EntryLeft | null>();
    for (const { id, tag } of rows) {
      if (!entries.has(id)) entries.set(id, this.entryLeft(id));
      if (entries.get(id)?.goes(tag) === true) gone.set(id, (gone.get(id) ?? new Set<string>()).add(tag));
    }
    return gone;
  }

  /** The same for a read of many memories at once: each with its title, its whole words, or both. */
  memories<T extends { readonly id: string; readonly title: string | null; readonly body?: string }>(rows: T[]): T[] {
    if (rows.length === 0 || this.without().length === 0) return rows;
    const entries = new Map<string, (title: string | null, body: string) => EntryLeft>();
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
}
