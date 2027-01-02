/**
 * The ONE whole-word definition, and the ONE normalization the content floor
 * uses.
 *
 * Substring name matching is gone, settled by measurement (CONTRACT §4): the self
 * schema is *named* "self", so 21% of its matches came from the English inside
 * "myself", "itself", and "self-contained" — dragging ~100 KB of identity core
 * into prompts about nothing of the sort while the schemas the span actually
 * named went unshown.
 *
 * Behavioral-spec §8 G3: whole-word matching has ONE definition, SHARED WITH
 * SCHEMA BIRTH. `schemas/` must import this function rather than write its own,
 * or the two drift and a name that "was in the span" for one is not for the
 * other. That is why it lives in its own file with no other dependencies.
 */

/**
 * What counts as inside a word. Hyphens and apostrophes ARE word characters,
 * which is the whole point: it is precisely because `-` does not break a word
 * that "self" fails to match "self-contained" — the measured false positive.
 * A multi-word term like "claude code" still matches, because the boundary test
 * only looks at the characters on either END of the term.
 */
const WORD_CHAR = "[\\p{L}\\p{N}_'’-]";

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * TITLES SAID IN FRONT OF A PERSON'S NAME (2026-12-22), usually written with a
 * full stop: "Mrs. Tamsley", "Prof. Dr. Lang". The people among
 * `core/time.ts#ABBREV_BEFORE`'s short forms (spelled here: that file is a leaf
 * hosts copy, and so is this).
 */
const TITLES = ["Mrs", "Mr", "Ms", "Dr", "Prof"];
const TITLE = `(?:${TITLES.join("|")})`;
/** Between a title and what follows: a space or two, a non-breaking one; not a new line. */
const GAP = "[^\\S\\n]{1,3}";
const LEAD = new RegExp(`^(?:${TITLE}(?:\\.?${GAP}|\\.?$))+`, "iu");
const BARE = new RegExp(`^${TITLE}(?:\\.?${GAP}${TITLE})*\\.?$`, "u");
const BARE_ANY_CASE = new RegExp(BARE.source, "iu");

/** Capitalized words that start a sentence after a title's full stop ("the eye Dr. She said"), never a surname there. */
const OPENERS =
  "I|He|She|It|We|You|They|His|Her|Its|My|Our|Your|Their|The|A|An|This|That|These|Those|There|Here|Then|When|While|Where|Why|What|Who|How|After|Before|But|And|Or|So|If|In|On|At|As|By|For|From|With|To|Of|Not|No|Yes|Now|Today|Tomorrow|Yesterday|Later|Also|Still|Once|Since|Because|Maybe|Just|Both|All|Some|Everyone|Nobody|Is|Was|Were|Are|Did|Do|Does|Has|Had|Have";
const OPENER = `(?:${OPENERS})(?![\\p{L}\\p{N}_-])`;

/** What makes a title a noun ("the Dr.", "my Prof."), so its full stop ends the sentence. */
const AS_NOUN = `(?<=(?<![\\p{L}])(?:[Tt]he|[Aa]n?|[Mm]y|[Oo]ur|[Yy]our|[Hh]is|[Hh]er|[Tt]heir)${GAP})`;
/** After a title: more titles or initials, then a capital that isn't a sentence's opener. "Mr. and Mrs. Tamsley" is Mr. Tamsley too. */
const FOLLOWED = `\\.?${GAP}(?:(?:and|&)${GAP}(?=${TITLE}))?(?:${TITLE}\\.?${GAP})*(?!(?<=\\.${GAP})${OPENER})\\p{Lu}`;
const TITLED_NAME = new RegExp(`^(?:${TITLE}\\.?${GAP})+(?:\\p{Lu}\\.[^\\S\\n]{0,3})*(?=\\p{Lu}\\p{Ll})(?!(?<=\\.${GAP})${OPENER})`, "u");
const NOUN_BEFORE = new RegExp(`${AS_NOUN}$`, "u");
const NOUN_PHRASE_BEFORE = new RegExp(`${AS_NOUN}(?:\\p{Ll}+${GAP})?$`, "u");

/** A title with no name after it ("Mrs", "Prof. Dr."). As written, capital first, so "MS" and "DR" stay whatever they are; `anyCase` for a tag. */
export function isBareTitle(name: string, anyCase = false): boolean {
  return (anyCase ? BARE_ANY_CASE : BARE).test(name.trim());
}

/** A name with its titles' full stops and wide spaces taken out ("Prof. Dr. Lang" → "Prof Dr Lang"), so the spellings are one name; anything else as it is. */
export function foldTitleStop(name: string): string {
  return name.replace(LEAD, (lead) => lead.replace(/\.?\s+/gu, " ").replace(/\.$/u, ""));
}

/**
 * The titles and initials that open a name at the start of `text`, when a
 * surname comes right after them ("Dr. J. " of "Dr. J. Patel came"), else null.
 * `before`: the text up to there, for "the Dr. Corvin came later", where the
 * full stop ends a sentence.
 */
export function titleLead(text: string, before: string): string | null {
  const m = TITLED_NAME.exec(text);
  if (m === null) return null;
  return /^\p{L}+\./u.test(text) && NOUN_BEFORE.test(before) ? null : m[0];
}

/** True when a title said by itself after `before` is a noun and names nobody, a word between or not: "the Dr", "my eye Dr". */
export function nounBefore(before: string): boolean {
  return NOUN_PHRASE_BEFORE.test(before);
}

/** Any-case letters without the `i` flag, under which `\p{Lu}` matches everything. */
function anyCase(word: string): string {
  return [...word].map((ch) => `[${ch.toUpperCase()}${ch.toLowerCase()}]`).join("");
}

/**
 * `term` as a pattern and the flags it runs under. Its letters, except:
 * a title's full stop is optional ("Mrs Tamsley" and "Mrs. Tamsley" are one
 * name), and A TITLE BY ITSELF matches only where no name follows it: someone
 * called just "Prof" is not in "Prof. Lang", and a card called "Mrs" is not
 * every Mrs.
 */
function termPattern(term: string, flags: string): { source: string; flags: string } {
  const t = term.trim();
  const lead = LEAD.exec(t)?.[0] ?? "";
  // By its own spelling: "MS" and a typed "prof" are plain words.
  const bare = isBareTitle(t);
  if (lead.length === 0 || (lead.length === t.length && !bare)) return { source: escapeRegExp(t), flags };
  const words = lead.match(/\p{L}+/gu) ?? [];
  if (!bare) {
    return { source: `${words.map((w) => `${w}\\.?${GAP}`).join("")}${escapeRegExp(t.slice(lead.length))}`, flags };
  }
  const spell = words.map((w) => (flags.includes("i") ? anyCase(w) : w)).join(`\\.?${GAP}`);
  return { source: `(?:${AS_NOUN}${spell}(?=\\.${GAP})|${spell}(?!${FOLLOWED}))`, flags: flags.replace("i", "") };
}

/**
 * True when a name's last word is a title ("Mrs", "Poor Mrs", "Dear Mr",
 * "Prof. Dr"): it stops short of whoever it is about. `anyCase` for a tag.
 */
export function endsInTitle(name: string, anyCase = false): boolean {
  return isBareTitle(name.trim().split(/\s+/u).at(-1) ?? "", anyCase);
}

/** A name with words before its title ("Poor Mrs. Tamsley"), from the title on ("Mrs. Tamsley"); null for any other. */
export function fromItsTitle(name: string): string | null {
  const words = name.trim().split(/\s+/u);
  const at = words.findIndex((w) => isBareTitle(w));
  return at < 1 || endsInTitle(name) ? null : words.slice(at).join(" ");
}

/** True when the text says `name`, which ends in a title, with a person's name after it ("Prof. Lang" for "Prof", "poor Mrs. Tamsley" for "Poor Mrs"). */
export function saysTitledName(text: string, name: string): boolean {
  const { front, last } = upToTitle(name);
  if (last === "") return false;
  return new RegExp(`(?<!${WORD_CHAR})(?!${AS_NOUN}${last}\\.${GAP})${front}${last}(?=${FOLLOWED})`, "u").test(text);
}

/**
 * The evidence that `name`, which ends in a title, isn't what someone is
 * called: the text says it before a person's name and never by itself. "Ate
 * with Prof, and Prof. Lang paid" is no evidence, and a card "Prof" links it
 * (`nameRegex`): so what a new card links can never be what retires it.
 */
export function saysOnlyTitled(text: string, name: string): boolean {
  if (!saysTitledName(text, name)) return false;
  if (isBareTitle(name)) return !occursAsName(text, name);
  const { front, last } = upToTitle(name);
  return !new RegExp(`(?<!${WORD_CHAR})${front}${last}(?!${FOLLOWED})(?:['’]s?)?(?!${WORD_CHAR})`, "u").test(text);
}

/** A name that ends in a title, as patterns: what is before its last word, in any case, and that word. */
function upToTitle(name: string): { front: string; last: string } {
  const words = name.match(/[\p{L}\p{N}_'’-]+/gu) ?? [];
  const last = words.pop() ?? "";
  return { front: words.map((w) => `${anyCase(w)}\\.?${GAP}`).join(""), last };
}

/**
 * A regex matching `term` as a whole word. Case-insensitive, deliberately and
 * without an option: an option is how two callers drift apart, and "verbatim in
 * the source" is a claim about the WORDS, not about the shift key (NOTES.md).
 */
export function wholeWordRegex(term: string, flags = "iu"): RegExp {
  const p = termPattern(term, flags);
  return new RegExp(`(?<!${WORD_CHAR})${p.source}(?!${WORD_CHAR})`, p.flags);
}

/**
 * THE NAME RULE (2026-10-03, review of #322): the whole-word rule above, with
 * a trailing possessive read as the name — "Han's", "Han’s", "James'" name
 * Han and James. The apostrophe stays a word character everywhere else, so
 * "Hans", "Oskarsson" and "Han'll" still do not. For what a text NAMES (the
 * alias index's `matchesIn` and `scanner`, and so subject links and the
 * crediting of a card a memory names); birth's name-in-source test and the
 * encoder's preselection keep the strict rule.
 */
export function nameRegex(term: string, flags = "iu"): RegExp {
  const p = termPattern(term, flags);
  return new RegExp(`(?<!${WORD_CHAR})${p.source}(?:['’]s?)?(?!${WORD_CHAR})`, p.flags);
}

/** True when `term` occurs in `haystack` as a name (`nameRegex`). Empty terms never match. */
export function occursAsName(haystack: string, term: string): boolean {
  const t = term.trim();
  if (t.length === 0) return false;
  return nameRegex(t).test(haystack);
}

/**
 * A whole-word token with a trailing possessive taken off (`han's` → `han`,
 * `james'` → `james`), or the token itself — the prefilter's side of
 * `nameRegex`, so a scanner keyed on a term's first word still tries "Han"
 * on "Han's".
 */
export function unpossessed(word: string): string {
  const m = /^(.+?)['’]s?$/u.exec(word);
  return m === null ? word : (m[1] as string);
}

/** True when `term` occurs in `haystack` as a whole word. Empty terms never match. */
export function occursAsWholeWord(haystack: string, term: string): boolean {
  const t = term.trim();
  if (t.length === 0) return false;
  return wholeWordRegex(t).test(haystack);
}

/** How many whole-word occurrences. Used for per-channel attribution, not counts of text. */
/**
 * THE TEXT'S WHOLE WORDS, lower-cased: its runs of word characters, by the
 * one class the matcher above uses (v12, 2026-10-03). A PREFILTER'S INDEX,
 * never a match — a term can only occur as a whole word where its first run
 * of word characters is one of these, and every candidate is confirmed with
 * `occursAsWholeWord` (`schemas/aliases.ts#AliasIndex.scanner`).
 */
export function wordTokens(text: string): string[] {
  return text.toLowerCase().match(WORD_RUN) ?? [];
}

const WORD_RUN = new RegExp(`${WORD_CHAR}+`, "gu");

export function countWholeWord(haystack: string, term: string): number {
  const t = term.trim();
  if (t.length === 0) return 0;
  const re = wholeWordRegex(t, "giu");
  let n = 0;
  while (re.exec(haystack) !== null) n += 1;
  return n;
}

/**
 * What the floor drops: all but letters, digits, spaces, "/" and "-", and the
 * marks that are part of a letter in a script `floorMeasure` cuts into words
 * (Thai vowels and tones; a kana's voicing, typed apart). Every other mark goes,
 * as it always did: an accent typed apart, and the unseen one in an emoji (❤️),
 * which would count as a word.
 */
const NOT_KEPT = /(?!(?=\p{M})[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\u3099\u309A])[^\p{L}\p{N}\s/-]/gu;

/**
 * The floor's normalization: case-folded, punctuation and markdown scaffolding
 * removed, whitespace collapsed. The stub list is matched against THIS, exactly
 * — never as a substring (§3), so "keeps a TODO list in vim" survives.
 */
export function normalizeForFloor(text: string): string {
  return text
    .toLowerCase()
    .replace(/[`*_~>#\[\]()]/g, " ")
    .replace(NOT_KEPT, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Scripts written with no space between words. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

/** Those, and Hangul: the scripts `floorMeasure` measures otherwise than by letters and spaces. */
const DENSE = new RegExp(`${UNSPACED.source}|\\p{Script=Hangul}`, "u");

/**
 * Is `text` written in a script the meaning table can't tell words apart in
 * (a fifth of its letters or more, so an English text with a Japanese name in
 * it is not)? The table lacks many of these characters and reads each as one
 * unknown: "my mother lives in Kyoto" and "my father lives in Kyoto" come out
 * identical in Japanese.
 */
export function meaningBlind(text: string): boolean {
  let letters = 0;
  let dense = 0;
  for (const c of text.match(/\p{L}/gu) ?? []) {
    letters += 1;
    if (DENSE.test(c)) dense += 1;
  }
  return dense > 0 && dense * 5 >= letters;
}

let segmenter: Intl.Segmenter | undefined;

/**
 * The normalized form's words: at its spaces, and inside a run of a script
 * written without them, by the runtime's own dictionary. No fallback: a Node
 * built with no Intl can't run this file's other patterns either.
 */
function floorWords(normalized: string): string[] {
  return normalized
    .split(" ")
    .flatMap((run) => {
      if (!UNSPACED.test(run)) return [run];
      segmenter ??= new Intl.Segmenter("en", { granularity: "word" });
      return [...segmenter.segment(run)].filter((s) => s.isWordLike === true).map((s) => s.segment);
    })
    .filter((w) => w.length > 0);
}

/**
 * A normalized text as the floor measures it, both its minimums having been
 * set on English (2027-01-01: "母は京都に住んでいる。" was two words short and
 * nine characters short). Words: `floorWords`. Characters: a space is counted
 * between words where the script writes none, and a character that says more
 * than one letter does counts as more: 3 for Han, 2 for a Hangul syllable
 * (a lone letter, as in ㅋㅋㅋ, is one), 1.5 for kana. So the same sentence
 * measures about the same in each, and a stub still falls short. A text in a spaced alphabet measures as it always did.
 */
export function floorMeasure(normalized: string): { chars: number; words: number } {
  if (!DENSE.test(normalized)) return { chars: normalized.length, words: normalized.length === 0 ? 0 : normalized.split(" ").length };
  // Composed first: a Mac can hand over a syllable or a voiced kana in pieces.
  const words = floorWords(normalized.normalize("NFC"));
  let chars = 0;
  for (const c of words.join(" ")) chars += /\p{Script=Han}/u.test(c) ? 3 : /[가-힣]/.test(c) ? 2 : /[\p{Script=Hiragana}\p{Script=Katakana}ー]/u.test(c) ? 1.5 : c.length;
  return { chars: Math.floor(chars), words: words.length };
}
