/**
 * DOES A TEXT SAY WHAT A DELETED MEMORY SAID, OR NEARLY? (2027-01-01.) Asked only
 * where nothing links the two: a link (made from it, was shown it, changed it)
 * says more than any words do.
 *
 * WORD FOR WORD comes first: somebody asked for the words to go, so a real
 * quotation must not stay. Any six words in a row, the whole of a memory that is
 * shorter (a name, a number, "I hate him"), or its title. Writing without spaces
 * goes by its letters. But six to eight words, and a title, are everybody's when
 * three other memories have them too, and then they quote none of them.
 *
 * NEARLY: a sentence with half the words of meaning in one of the memory's, four
 * or more of them, two of them telling. A word tells when it isn't one that
 * everybody's sentences have: by a short list (English), and, in a store large
 * enough to know, by how many of its memories have it.
 *
 * The numbers, on invented text only, are in `store/NOTES.md` (2027-01-01). Not
 * found: a retelling, and in writing without spaces most light changes.
 */
import { STOPWORDS } from "./recall/reference.js";
import { contentWords } from "./self/content-words.js";
import { sentencesOf } from "./time.js";
import type { Store } from "./store/index.js";

const RUN = 6;
const TELLING = 2;
const SHARED = 4;
/** Below this many memories a store can't say which words are everybody's. */
const KNOWS_WORDS = 100;
const EVERYBODYS = 0.05;

const EVERYDAY: readonly string[] = (
  "don't doesn't didn't isn't wasn't can't won't couldn't wouldn't haven't hasn't let's that's there's he's she's we're they're you're i'm i've i'd i'll " +
  "please need needs anyone anything someone something somebody anybody everyone everything nobody nothing else tell told ask asked talk talked wants " +
  "wanted wanting come comes came coming take takes took give gives gave look looks looked find found feel feels felt thing time times day days week " +
  "year years today tomorrow yesterday before after since long first last next lot lots little big nice best better much sure maybe perhaps truth " +
  "honest opinion sorry forget remember care people person work home place part kind hours minutes while around back down out off away never always often " +
  "every each other such own same once until though although whether both either neither"
).split(" ");
const wordsOf = (text: string): string[] =>
  text.toLowerCase().replace(/[’‘]/g, "'").split(/[^\p{L}\p{N}']+/u).map((w) => w.replace(/'s$|^'+|'+$/g, "")).filter((w) => w.length > 0);
/** The last text asked about, taken apart: one text is asked about once for each deleted memory. */
let last: { readonly text: string; readonly words: readonly string[]; sentences: readonly ReadonlySet<string>[] | null } = { text: "", words: [], sentences: null };
const apart = (text: string): typeof last => (last.text === text ? last : (last = { text, words: wordsOf(text), sentences: null }));
const wordsAgain = (text: string): readonly string[] => apart(text).words;
const sentencesAgain = (text: string): readonly ReadonlySet<string>[] => (apart(text).sentences ??= sentencesOf(text).map((s) => contentWords(s)).filter((s) => s.size >= SHARED));
const stemmed = (words: Iterable<string>): Set<string> => new Set([...words].flatMap((w) => [...contentWords(w)]));
/** Everybody's words, and their stems. */
const PLAIN: ReadonlySet<string> = new Set([...EVERYDAY, ...STOPWORDS]);
const PLAIN_STEMS: ReadonlySet<string> = stemmed(PLAIN);

/** The stems among these that many of this store's memories have. None where it can't tell. */
function everybodys(store: Pick<Store, "list" | "docFrequency">, words: ReadonlySet<string>): Set<string> {
  try {
    const size = store.list({ type: "memory", archived: false }).length;
    if (size < KNOWS_WORDS) return new Set();
    const df = store.docFrequency([...words]);
    return stemmed([...words].filter((w) => (df.get(w) ?? 0) > size * EVERYBODYS));
  } catch {
    return new Set();
  }
}

/** What likeness is asked about beside the texts themselves. */
export interface LikenessOptions {
  /** The memory's name for itself. A label more than words it said, so the whole of it has to be found. */
  readonly title?: string | null;
  /**
   * Texts of OTHER live memories that may have a phrase: those this SQL LIKE pattern finds. A phrase that several have
   * is everybody's. Left out, or thrown from: none, so the text is taken to quote this one. Asked only of a phrase that
   * was found, and once; some are enough.
   */
  readonly elsewhere?: (like: string) => readonly string[];
  /**
   * Any phrase may be everybody's then, a long one and a whole sentence too; and a sentence that is makes nothing nearly
   * the same. For a text that goes whole on one phrase (`store/reasons.ts`).
   */
  readonly anyLength?: boolean;
}

/**
 * The answer, and the same a step at a time: each step at most one reading of the whole store for a phrase
 * (`LikenessOptions.elsewhere`), which in a large one is most of the work.
 */
export interface Likeness {
  (text: string | null | undefined): boolean;
  steps(text: string): Generator<void, boolean>;
  /** The longest phrase found so far that was let go as everybody's, as the memory writes it; null when there was none. */
  letGo(): string | null;
}

/** As long a run as this is a quotation, whatever its words: "what I said to her at the table was not". */
const LONG = 9;
/** This many other memories with the phrase, and it is everybody's. */
const OTHERS = 3;
/**
 * So many searches of the store at most where any phrase may be everybody's: a text can be put together from pieces that
 * three others each have. A phrase after that, not seen in three, is the memory's own: rather too much found than too little.
 */
const SEARCHES = 20;
/** A title shorter than this names anything (the rule since 2026-09-26). */
const TITLE_CHARS = 8;
/**
 * Writing without spaces goes by its letters: about six words, `telling` of them not plain kana. `whole`: a short
 * text that is all there is of the memory.
 */
const UNSPACED = [
  { script: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]/u, content: /[\p{Script=Han}\p{Script=Katakana}\p{N}]/u, run: 10, telling: 3, whole: 4 },
  { script: /[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u, content: /./u, run: 20, telling: 0, whole: 8 },
] as const;
const lettersOf = (text: string): string[] => [...text.normalize("NFKC").toLowerCase()].filter((c) => /[\p{L}\p{M}\p{N}]/u.test(c));

/** Is a title long enough to say something, and not only to call it something? "The harbour book" isn't. */
export const titleSays = (title: string): boolean =>
  wordsOf(title).length >= RUN || UNSPACED.some((u) => lettersOf(title).filter((c) => u.script.test(c)).length >= u.run);

/** Each run of `n` in `list`. */
function* runsOf(list: readonly string[], n: number): Generator<readonly string[]> {
  for (let i = 0; i + n <= list.length; i += 1) yield list.slice(i, i + n);
}

/**
 * Of these texts of deleted memories, does another say nearly the same? Made while they are still here. Two ways:
 * WORD FOR WORD, so that what somebody asked to have gone doesn't stay (`quoted` below), or NEARLY (`near`).
 */
export function likenessTo(store: Pick<Store, "list" | "docFrequency">, texts: readonly string[], opts: LikenessOptions = {}): Likeness {
  const all = texts.map(wordsOf).filter((w) => w.length > 0);
  const title = opts.title ?? "";
  // Counted over the whole store, so only once a sentence is near enough to ask.
  let counted: ReadonlySet<string> | null = null;
  const common = (): ReadonlySet<string> => (counted ??= everybodys(store, new Set(all.flat().filter((w) => w.length > 2 && !PLAIN.has(w)))));
  // Two letters are a word in Korean, and a whole number tells at any length.
  const tells = (w: string): boolean => (w.length > 2 || /\p{Script=Hangul}{2}|\p{N}{2}/u.test(w)) && !PLAIN.has(w) && ![...contentWords(w)].some((s) => PLAIN_STEMS.has(s));
  const asked = new Map<string, boolean>();
  const others = function* (phrase: readonly string[], unspaced: boolean): Generator<void, boolean> {
    const key = phrase.join(" ");
    const known = asked.get(key);
    if (known !== undefined) return known;
    const is = ask(phrase, unspaced);
    asked.set(key, is);
    yield;
    return is;
  };
  // The others' texts a search has found so far. Those that share one phrase mostly share the next, which then needs no
  // search: one reading of the store for a long text pasted into many, not one for each of its runs (2027-01-02).
  let searched = 0;
  const read = new Map<string, { readonly words: string; letters?: string }>();
  const ask = (phrase: readonly string[], unspaced: boolean): boolean => {
    const as = unspaced ? phrase.join("") : ` ${phrase.join(" ")} `;
    const several = (): boolean => {
      let n = 0;
      for (const [t, of] of read) if ((unspaced ? (of.letters ??= lettersOf(t).join("")) : of.words).includes(as) && (n += 1) >= OTHERS) return true;
      return false;
    };
    try {
      if (several()) return true;
      // Fewer than three here says nothing yet: a search gives some, not all.
      if (opts.anyLength === true && (searched += 1) > SEARCHES) return false;
      // Two memories with the same text are two that have it.
      const found = new Map<string, number>();
      for (const t of opts.elsewhere?.(`%${phrase.join(unspaced ? "" : "%").replace(/'/g, "_")}%`) ?? []) {
        const n = (found.get(t) ?? 0) + 1;
        found.set(t, n);
        read.set(n === 1 ? t : `${t}\n${" ".repeat(n)}`, { words: ` ${wordsOf(t).join(" ")} ` });
      }
      return several();
    } catch {
      return false;
    }
  };

  // WORD FOR WORD. By the length of the run: whether it can be everybody's, and has to be asked about.
  const runs = new Map<string, { words: readonly string[]; ask: boolean }>();
  const add = (words: readonly string[], short: boolean, ask = short || opts.anyLength === true): void => void (runs.get(words.join(" "))?.ask === false || runs.set(words.join(" "), { words, ask }));
  const letters = new Map<string, { words: readonly string[]; ask: boolean; script: RegExp }>();
  for (const t of texts) {
    const w = wordsOf(t);
    for (const run of runsOf(w, LONG)) add(run, false);
    for (const s of sentencesOf(t).map(wordsOf)) if (s.length >= RUN) add(s, false);
    for (const run of runsOf(w, RUN)) add(run, true);
    // All there is of the memory: a name, a number, "I hate him". One or two words only when they tell, and ask.
    if (w.length > 0 && w.length < RUN && (w.length > 2 || w.some(tells))) add(w, w.length <= 2);
  }
  const name = wordsOf(title);
  if (title.trim().length >= TITLE_CHARS && name.length > 0 && !runs.has(name.join(" "))) add(name, name.length < LONG);
  for (const u of UNSPACED) {
    for (const t of [...texts, title]) {
      if (!u.script.test(t)) continue;
      const l = lettersOf(t);
      const whole = l.length < u.run;
      if (whole && l.length < (t === title && !texts.includes(t) ? TITLE_CHARS : u.whole)) continue;
      for (const run of runsOf(l, whole ? l.length : u.run)) {
        if (run.filter((c) => u.script.test(c)).length * 2 < run.length) continue;
        if (!whole && run.filter((c) => u.content.test(c)).length < u.telling) continue;
        letters.set(run.join(""), { words: run, ask: opts.anyLength === true || !(whole && texts.includes(t)), script: u.script });
      }
    }
  }
  // By a run's first two words, so that a text is put together only where one can begin.
  const pair = (w: readonly string[], i: number): string => `${w[i] ?? ""} ${w[i + 1] ?? ""}`;
  const sizes = new Map<number, Set<string>>();
  for (const { words } of runs.values()) sizes.set(words.length, (sizes.get(words.length) ?? new Set()).add(words.length === 1 ? (words[0] ?? "") : pair(words, 0)));
  const quoted = function* (text: string): Generator<void, boolean> {
    const w = wordsAgain(text);
    for (const [n, starts] of sizes) {
      for (let i = 0; i + n <= w.length; i += 1) {
        if (!starts.has(n === 1 ? (w[i] ?? "") : pair(w, i))) continue;
        const of = runs.get(w.slice(i, i + n).join(" "));
        if (of !== undefined && !(of.ask && (yield* others(of.words, false)))) return true;
      }
    }
    if (letters.size === 0) return false;
    const l = lettersOf(text).join("");
    for (const [run, of] of letters) if (l.includes(run) && !(of.ask && (yield* others(of.words, true)))) return true;
    return false;
  };

  // NEARLY: a sentence with half the words of meaning in one of the memory's.
  const sentences = texts.flatMap((t) => sentencesOf(t)).map((s) => ({ of: contentWords(s), words: wordsOf(s) })).filter((s) => s.of.size >= SHARED);
  const near = (has: ReadonlySet<string>): { readonly telling: string[]; readonly words: readonly string[] }[] =>
    sentences.flatMap(({ of, words }) => {
      const shared = [...of].filter((w) => has.has(w));
      if (shared.length < SHARED || shared.length * 2 < of.size) return [];
      const telling = shared.filter((w) => !PLAIN_STEMS.has(w));
      return telling.length >= TELLING ? [{ telling, words }] : [];
    });
  const steps = function* (text: string): Generator<void, boolean> {
    if (text === "") return false;
    if (yield* quoted(text)) return true;
    const like = sentences.length === 0 ? [] : sentencesAgain(text).flatMap(near);
    if (like.length === 0) return false;
    if (counted === null) {
      yield;
      common();
      yield;
    }
    for (const { telling, words } of like) {
      if (telling.filter((w) => !common().has(w)).length < TELLING) continue;
      if (opts.anyLength !== true || !(yield* others(words, false))) return true;
    }
    return false;
  };
  const now = (text: string | null | undefined): boolean => {
    for (const asking = steps(text ?? ""); ; ) {
      const step = asking.next();
      if (step.done === true) return step.value;
    }
  };
  const letGo = (): string | null => {
    const key = [...asked].filter(([, is]) => is).map(([k]) => k).sort((a, b) => b.length - a.length)[0];
    if (key === undefined) return null;
    const as = new RegExp(key.split(" ").map((w) => w.replace(/'/g, "['’‘]")).join("[^\\p{L}\\p{N}]*(?:s[^\\p{L}\\p{N}]+)?"), "iu");
    return [...texts, title].map((t) => as.exec(t)?.[0].replace(/\s+/g, " ")).find((t) => t !== undefined) ?? null;
  };
  return Object.assign(now, { steps, letGo });
}
