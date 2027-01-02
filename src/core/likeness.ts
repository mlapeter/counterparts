/**
 * DOES A TEXT SAY NEARLY WHAT A DELETED MEMORY SAID? (2027-01-01.) Asked only
 * where nothing links the two: a link (made from it, was shown it, changed it)
 * says more than any words do. A phrase that everybody uses is no answer.
 *
 * STRONG, and nothing else counts:
 *   a run of six words that both have, two of them telling;
 *   or one sentence with half the words of meaning in one of the memory's, four
 *   or more of them, two of them telling.
 * A word is telling when it isn't one that everybody's sentences have: by a
 * short list (English), and, in a store large enough to know, by how many of
 * its memories have it.
 *
 * MEASURED on 40 invented memories, each with a quotation, one lightly changed,
 * one retold, an everyday phrase of six words or more shared with something
 * unrelated, and a shared name (16 of the 40 written afterwards, and not tuned
 * on): 39 of 40 quotations and 39 of 40 changed ones found, none of the retold;
 * 2 of 40 everyday phrases taken wrongly, no name, and none of 19,960 other
 * pairs. Any six words in a row, which this takes the place of: 39, 18 and
 * none; 19 of 40 everyday phrases, and 89 other pairs.
 */
import { STOPWORDS } from "./recall/reference.js";
import { contentWords } from "./self/set-down.js";
import { sentencesOf } from "./time.js";
import type { Store } from "./store/index.js";

const RUN = 6;
const TELLING = 2;
const SHARED = 4;
/** A whole text shorter than a run is a quotation only with more that tells in it: "the garden gate" is anybody's. */
const SHORT_TELLING = 3;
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
const stemmed = (words: Iterable<string>): Set<string> => new Set([...words].flatMap((w) => [...contentWords(w)]));
/** Made when first asked: while the files load, what these come from may not be there yet. */
let plainWords: { readonly words: ReadonlySet<string>; readonly stems: ReadonlySet<string> } | undefined;
const plain = (): { readonly words: ReadonlySet<string>; readonly stems: ReadonlySet<string> } => {
  if (plainWords === undefined) {
    const words = new Set([...EVERYDAY, ...STOPWORDS]);
    plainWords = { words, stems: stemmed(words) };
  }
  return plainWords;
};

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

/** Which words tell, where these texts are in question: a run of six that has two of them, or a whole shorter text that has three, is a quotation. */
function tellingIn(store: Pick<Store, "list" | "docFrequency">, all: readonly (readonly string[])[]): { readonly common: ReadonlySet<string>; readonly quotes: (run: readonly string[]) => boolean } {
  const common = everybodys(store, new Set(all.flat().filter((w) => w.length > 2 && !plain().words.has(w))));
  const tells = (w: string): boolean => w.length > 2 && !plain().words.has(w) && ![...contentWords(w)].some((s) => common.has(s) || plain().stems.has(s));
  return { common, quotes: (run) => new Set(run.filter(tells)).size >= (run.length < RUN ? SHORT_TELLING : TELLING) };
}

/** Of these texts, is a run of words out of one of them a quotation, wherever it is found? No everyday phrase is. */
export function quotationOf(store: Pick<Store, "list" | "docFrequency">, texts: readonly string[]): (run: string) => boolean {
  const { quotes } = tellingIn(store, texts.map(wordsOf));
  return (run) => quotes(wordsOf(run));
}

/** Of these texts of deleted memories, does another say nearly the same? Made while they are still here. */
export function likenessTo(store: Pick<Store, "list" | "docFrequency">, texts: readonly string[]): (text: string | null | undefined) => boolean {
  const all = texts.map(wordsOf).filter((w) => w.length > 0);
  const { common, quotes } = tellingIn(store, all);

  const runs = new Map<number, Set<string>>();
  for (const w of all) {
    const n = Math.min(w.length, RUN);
    for (let i = 0; i + n <= w.length; i += 1) {
      const run = w.slice(i, i + n);
      if (quotes(run)) runs.set(n, (runs.get(n) ?? new Set()).add(run.join(" ")));
    }
  }
  const sentences = texts.flatMap((t) => sentencesOf(t)).map((s) => contentWords(s)).filter((s) => s.size >= SHARED);

  const near = (sentence: string): boolean => {
    const has = contentWords(sentence);
    return sentences.some((of) => {
      const shared = [...of].filter((w) => has.has(w));
      return shared.length >= SHARED && shared.length * 2 >= of.size && shared.filter((w) => !plain().stems.has(w) && !common.has(w)).length >= TELLING;
    });
  };
  return (text) => {
    if (text === null || text === undefined || text === "") return false;
    const w = wordsOf(text);
    for (const [n, known] of runs) for (let i = 0; i + n <= w.length; i += 1) if (known.has(w.slice(i, i + n).join(" "))) return true;
    return sentencesOf(text).some(near);
  };
}
