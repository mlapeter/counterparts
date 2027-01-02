/**
 * DOES A TEXT SAY WHAT A DELETED MEMORY SAID, OR NEARLY? (2027-01-01.) Asked only
 * where nothing links the two: a link (made from it, was shown it, changed it)
 * says more than any words do.
 *
 * WORD FOR WORD comes first: somebody asked for the words to go, so a real
 * quotation must not stay. Any nine words in a row, a whole sentence of six or
 * more, six in a row with a word that tells, or the whole of a memory that is
 * shorter than that (a name, a number, "I hate him"). Writing without spaces
 * goes by its letters. Six words, and a title, are everybody's when three other
 * memories have them too, and then they are no quotation of this one.
 *
 * NEARLY: a sentence with half the words of meaning in one of the memory's, four
 * or more of them, two of them telling.
 *
 * A word tells when it isn't one that everybody's sentences have: by short
 * lists, and, for NEARLY in a store large enough to know, by how many of its
 * memories have it.
 *
 * MEASURED on invented text only, against any six words in a row, which this
 * takes the place of (store/NOTES.md, 2027-01-01): of 40 quotations 40 (39), of
 * 40 lightly changed 39 (18), retold in other words 0 (0); wrongly, 10 of 40
 * everyday phrases (21). Not found: a piece of six to eight everyday words, a
 * retelling, and in writing without spaces most light changes.
 */
import { STOPWORDS } from "./recall/reference.js";
import { contentWords } from "./self/set-down.js";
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
/** The small words of some other languages, which every sentence has. Any other language goes without, and blanks more. */
const SMALL_WORDS: readonly string[] = (
  // es, pt
  "que los las del una unos unas por para con sin sobre entre desde hasta pero porque como cuando donde muy más menos también todavía nunca siempre nada nadie algo " +
  "este esta esto ese esa eso sus nos les han has hay fue son está están era ser ido día días año años hoy ayer mañana final dicho " +
  "não uma uns umas dos das nos nas pelo pela com sem mas quando onde muito mais menos também ainda sempre ninguém isso isto ele ela eles elas foi são estão dia dias ano anos hoje ontem amanhã " +
  // fr
  "les des une aux pas pour par avec sans sur sous dans chez entre mais comme quand où que qui quoi dont est sont été était être avoir ont ai fait faire dit elle elles ils nous vous leur leurs " +
  "son ses mon mes ton tes notre votre cette ces encore toujours jamais rien très plus moins aussi jour jours chaque matin sais peu tout tous toute toutes près qu'il qu'elle qu'on c'est n'est n'a l'a d'un d'une j'ai " +
  // de, nl
  "der die das den dem des ein eine einen einem einer eines und oder aber nicht noch nur auch schon sehr mehr mit ohne für von vom zum zur bei bis nach vor über unter auf aus ist sind war waren sein haben hat hatte " +
  "ich mir mich dir dich ihm ihn ihr ihre uns euch sie wir wird wurde werden wenn weil dass wie was wer immer nie nichts etwas tag tages tage jahr jahre heute gestern morgen ende gern neben gesagt " +
  "het een van voor met zonder niet nog maar ook zijn haar hij zij wij jullie heeft hebben werd worden als dat dit deze die naar over onder altijd nooit niets iets dag dagen jaar vandaag gisteren " +
  // it
  "gli dei delle della dello degli alla allo nel nella sul sulla per con senza tra fra non più meno anche ancora sempre mai niente qualcosa questo questa quello quella sono era stato hanno giorno giorni anno anni oggi ieri domani detto fine " +
  // ru
  "что как это эта этот эти этим для при без над под или его ему она они мне меня мной тебя нам вам был была было были есть нет ещё уже тоже очень всё все когда где потом день дня года год сегодня вчера завтра самого никому знаю делать сказал сказала об"
).split(" ");

const wordsOf = (text: string): string[] =>
  text.toLowerCase().replace(/[’‘]/g, "'").split(/[^\p{L}\p{N}']+/u).map((w) => w.replace(/'s$|^'+|'+$/g, "")).filter((w) => w.length > 0);
const stemmed = (words: Iterable<string>): Set<string> => new Set([...words].flatMap((w) => [...contentWords(w)]));
const PLAIN = new Set([...EVERYDAY, ...SMALL_WORDS, ...STOPWORDS]);
const PLAIN_STEMS = stemmed(PLAIN);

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
}

/** As long a run as this is a quotation, whatever its words: "what I said to her at the table was not". */
const LONG = 9;
/** This many other memories with the phrase, and it is everybody's. */
const OTHERS = 3;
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

/** Each run of `n` in `list`. */
function* runsOf(list: readonly string[], n: number): Generator<readonly string[]> {
  for (let i = 0; i + n <= list.length; i += 1) yield list.slice(i, i + n);
}

/**
 * Of these texts of deleted memories, does another say nearly the same? Made while they are still here. Two ways:
 * WORD FOR WORD, so that what somebody asked to have gone doesn't stay (`quoted` below), or NEARLY (`near`).
 */
export function likenessTo(store: Pick<Store, "list" | "docFrequency">, texts: readonly string[], opts: LikenessOptions = {}): (text: string | null | undefined) => boolean {
  const all = texts.map(wordsOf).filter((w) => w.length > 0);
  const title = opts.title ?? "";
  const common = everybodys(store, new Set(all.flat().filter((w) => w.length > 2 && !PLAIN.has(w))));
  // Two letters are a word in Korean, and a whole number tells at any length.
  const tells = (w: string): boolean => (w.length > 2 || /\p{Script=Hangul}{2}|\p{N}{2}/u.test(w)) && !PLAIN.has(w) && ![...contentWords(w)].some((s) => PLAIN_STEMS.has(s));
  const asked = new Map<string, boolean>();
  const others = (phrase: readonly string[], unspaced: boolean): boolean => {
    const key = phrase.join(" ");
    const known = asked.get(key);
    if (known !== undefined) return known;
    const is = ask(phrase, unspaced);
    asked.set(key, is);
    return is;
  };
  const ask = (phrase: readonly string[], unspaced: boolean): boolean => {
    try {
      const maybe = opts.elsewhere?.(`%${phrase.join(unspaced ? "" : "%").replace(/'/g, "_")}%`) ?? [];
      const has = (t: string): boolean => (unspaced ? lettersOf(t).join("").includes(phrase.join("")) : ` ${wordsOf(t).join(" ")} `.includes(` ${phrase.join(" ")} `));
      return maybe.filter(has).length >= OTHERS;
    } catch {
      return false;
    }
  };

  // WORD FOR WORD. By the length of the run: whether it can be everybody's, and has to be asked about.
  const runs = new Map<string, { words: readonly string[]; ask: boolean }>();
  const add = (words: readonly string[], ask: boolean): void => void (runs.get(words.join(" "))?.ask === false || runs.set(words.join(" "), { words, ask }));
  const letters = new Map<string, { words: readonly string[]; ask: boolean; script: RegExp }>();
  for (const t of texts) {
    const w = wordsOf(t);
    for (const run of runsOf(w, LONG)) add(run, false);
    for (const s of sentencesOf(t).map(wordsOf)) if (s.length >= RUN) add(s, false);
    for (const run of runsOf(w, RUN)) if (run.some(tells)) add(run, true);
    // All there is of the memory: a name, a number, "I hate him".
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
        letters.set(run.join(""), { words: run, ask: !(whole && texts.includes(t)), script: u.script });
      }
    }
  }
  const sizes = new Set([...runs.values()].map((r) => r.words.length));
  const quoted = (text: string): boolean => {
    const w = wordsOf(text);
    for (const n of sizes) {
      for (const run of runsOf(w, n)) {
        const of = runs.get(run.join(" "));
        if (of !== undefined && !(of.ask && others(of.words, false))) return true;
      }
    }
    if (letters.size === 0) return false;
    const l = lettersOf(text).join("");
    for (const [run, of] of letters) if (l.includes(run) && !(of.ask && others(of.words, true))) return true;
    return false;
  };

  // NEARLY: a sentence with half the words of meaning in one of the memory's.
  const sentences = texts.flatMap((t) => sentencesOf(t)).map((s) => contentWords(s)).filter((s) => s.size >= SHARED);
  const near = (sentence: string): boolean => {
    const has = contentWords(sentence);
    return sentences.some((of) => {
      const shared = [...of].filter((w) => has.has(w));
      return shared.length >= SHARED && shared.length * 2 >= of.size && shared.filter((w) => !PLAIN_STEMS.has(w) && !common.has(w)).length >= TELLING;
    });
  };
  return (text) => text !== null && text !== undefined && text !== "" && (quoted(text) || sentencesOf(text).some(near));
}
