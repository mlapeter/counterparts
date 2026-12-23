/**
 * WHERE AN EXCERPT MAY STOP (2026-12-22). An excerpt that ends in the middle of
 * a sentence can lose the part that changes what it says: "Priya is unhappy at
 * work, and please don't…" was read, and passed on, as "Priya is unhappy at
 * work". So an excerpt opens and closes on whole sentences, going past its room
 * by a bounded amount; what limits the sharing of a thing comes along with it;
 * and one that still has to stop short says so (`leftOut`).
 *
 * Every place that shows part of a memory's own words closes it here. Pure.
 */
import { abbreviationAt } from "./time.js";

/**
 * A break between paragraphs or list items, kept through the flattening of a
 * body into one line (`flattenKeepingBreaks`): one character, whitespace to
 * every other reader, and a sentence's end here. A single line break inside a
 * paragraph is not one: text wrapped by hand breaks in the middle of sentences.
 */
export const BREAK = "\u2029";
const BREAKS = /(?<![^\S\n])[^\S\n]*\n[^\S\n]*(?:(?:\n\s*)+|(?=(?:[-*+•]|\d{1,3}[.)])[^\S\n]))/gu;

/** `text` on one line, runs of whitespace as one space, its paragraph and list breaks as `BREAK`. `unbroken` takes them out again, character for character. */
export function flattenKeepingBreaks(text: string): string {
  return text
    .trim()
    .replace(BREAKS, BREAK)
    .replace(/[^\S\u2029]+/gu, " ")
    .replace(/ ?\u2029[\u2029 ]*/gu, BREAK);
}

export function unbroken(text: string): string {
  return text.replaceAll(BREAK, " ");
}

/**
 * What may end a sentence: a Latin stop (with its closing quotes or brackets)
 * before a space; the stops of scripts that put no space after them, or their
 * own; a kept break. Thai and other scripts with no stop have none, and take
 * the long-sentence path (`closeAt`). The look-behind here, and in `BREAKS`,
 * keeps a long run of stops or spaces from being tried from each of its characters.
 */
const STOP = /(?<![.!?…])([.!?…]+)(["'”’»)\]]*)(?=\s|$)|[。！？｡؟۔।॥։።။។]+["'”’」』》】）)\]]*|\u2029/gu;

/**
 * Short forms beside `time.ts#abbreviationAt`'s. Here a stop wrongly read as an
 * abbreviation only makes an excerpt longer, and one missed cuts a sentence, so
 * this list leans long where that one, which picks a line's first sentence, can't.
 */
const SHORT_FORM = /(?:^|[\s("'“‘])(?:Inc|Ltd|Co|Corp|Rev|Fr|Gen|Col|Capt|Lt|Sgt|Sen|Gov|Hon|approx|dept|est|vol|cf|ca|bzw|Hr|Mme|Mlle|Sra?|Srta|(?:\p{L}\.)+\p{L})$/u;
/** A number and a stop alone is a list's marker, or an hour ("at 5."): never an end by itself. */
const NUMBER = /(?:^|\s)\d{1,2}$/u;

/** True when the stop found by `STOP` ends a sentence. */
function ends(text: string, m: RegExpMatchArray): boolean {
  const at = m.index ?? 0;
  const stops = m[1];
  if (stops === undefined) return true;
  const closed = (m[2] ?? "").length > 0;
  if (stops === "." && !closed) {
    const before = text.slice(Math.max(0, at - 16), at);
    return !(NUMBER.test(before) || SHORT_FORM.test(before) || abbreviationAt(text, at, true));
  }
  // `"I can't stand it." she said`, `it hurts... but don't say`: the sentence goes on.
  return !/^\s+\p{Ll}/u.test(text.slice(at + m[0].length, at + m[0].length + 4));
}

/** The sentence ends of `text` from `from` to `to`, in order: each the offset just past its stop. */
export function* sentenceEnds(text: string, from: number, to: number): Generator<number> {
  // A little before, so a stop whose closing quote straddles `from` is seen whole.
  const re = new RegExp(STOP.source, STOP.flags);
  re.lastIndex = Math.max(0, from - 8);
  for (let m = re.exec(text); m !== null && m.index <= to; m = re.exec(text)) {
    const end = m[0] === BREAK ? m.index : m.index + m[0].length;
    if (end > to) return;
    if (end >= from && end > 0 && ends(text, m)) yield end;
  }
  if (text.length >= from && text.length <= to) yield text.length;
}

/** The first offset at or after `at` that isn't whitespace. */
function pastSpace(text: string, at: number): number {
  let i = at;
  while (i < text.length && /\s/u.test(text[i] as string)) i += 1;
  return i;
}

/**
 * WORDS THAT LIMIT WHO MAY BE TOLD, in English (a working list; ROADMAP's
 * suggestion): they only decide whether a sentence comes along with the one
 * before or after it, or is shown from the part left out, so a wrong guess
 * costs a sentence and claims nothing. Two kinds: `ASKS`, a request, a promise
 * or a wait, and `HELD`, a sign that something is kept from somebody; where
 * one is shown from the part left out, the first kind wins.
 * Checked in `test/sharing-phrases.test.ts`. What it misses: every other language, and a limit put another way ("Sam
 * would be crushed to hear it."). Those come along only when they are short
 * (`FOLLOW_CHARS`), which asks nothing of the words.
 */
// "say sorry" and "say 'great question' to me" are manners; "pass this flag to tar" passes a flag.
const PASS_ON = "(?:tell(?:ing)?|told|say(?:ing)?(?! (?:sorry|hello|hi|goodbye|thanks|thank you|please)\\b)(?![^.!?]{1,40}\\bto me\\b)|mention(?:ed|ing)?|repeat(?:ed|ing)?(?! (?:your|my|him|her|our|them)sel)|shar(?:e|ed|ing)|pass(?:ed|ing)? (?:on|along|(?:it|this|that|them)(?= (?:on|along|to|around|round)\\b| ?(?:[.,;:!?]|$)))|spread|let (?:on|slip)|br(?:ing|inging|ought) (?:up|(?:it|this|that) up)|rais(?:e|ed|ing) (?:it|this|that)|find(?:ing)? out|hear(?:s|d|ing)? (?:of|about|it|this|that|the news)|disclos(?:e|ed|ing)|reveal(?:ed|ing)?|discuss(?:ed|ing)?|(?:talk|speak)(?:ing)? (?:about|of)|forward(?:ed|ing)? (?:it|this|that))";
// Spelled out, not "\\p{L}+n't": that was tried again from every letter of a run without spaces (4,000 characters of Chinese took 35 s).
const NOT = "(?:(?:do|does|did|ca|wo|should|must|have|has|had|would|could|is|are|was|were|need|ought|might)n['’]?t|not|never|cannot|nobody|no one)";
// Being silent, or unable or unwilling to speak, is no limit on anybody: "she couldn't say much", "he would not tell us", "I didn't tell him".
const NOT_SILENT = "(?:(?:wo|should|must|have|has|had|is|are|was|were|need|ought|might)n['’]?t|(?<!\\b(?:could|would|can|do|does|did) )(?:not|never)|nobody|no one)";
const IT = "(?:it|this|that|them|all of (?:it|this|that))(?: one)?";
const QUIET = "(?:quiet|private|secret|between|from|under wraps)";
const CANT = "(?:can['’]?t|cannot|can not)";
const WONT = "(?:['’]d not| (?:wouldn['’]t|would not|won['’]t|will not|would never))";
// "Wait until CI is green, then merge": what comes after is a job, not the telling.
const THEN_DO = `[^.!?]{1,60}(?:, then|,? and then|\\bbefore you)\\b(?![^.!?]{0,60}\\b(?:${PASS_ON}|know|ask)\\b)`;
const SELF = "to (?:your|my|him|her|them|our)sel(?:f|ves)";

/** One way of putting it. `needs`: small letters it can't be without, one of them; looked for first, which costs a long text next to nothing. */
interface Phrase {
  readonly needs: readonly string[] | null;
  readonly re: RegExp;
  /** How every match opens. One that opens by looking around itself is slow to try at every letter, so it is tried only where this is: the same matches, ten times sooner. */
  readonly opens?: RegExp;
}
const phrase = (p: string | { needs?: string; is: string; opens?: string }): Phrase => {
  if (typeof p === "string") return { needs: null, re: new RegExp(p, "iu") };
  const needs = p.needs?.split("|") ?? null;
  return p.opens === undefined ? { needs, re: new RegExp(p.is, "iu") } : { needs, re: new RegExp(p.is, "iuy"), opens: new RegExp(`\\b(?:${p.opens})`, "giu") };
};

/** Somebody it is kept from: a name by its capital, so these are read with case. */
const WHOM = "(?:\\p{Lu}[\\p{L}'’-]{1,20}|him|her|them|everyone|everybody|anyone|anybody|(?:my|our|his|her|their|your|the) (?:\\p{L}{1,12} )?(?:mother|father|mum|mom|dad|parents?|sister|brother|kids|children|son|daughter|wife|husband|partner|family|boss|manager|team|landlord|clients?|others|press))\\b";
const NAMED = [
  `\\b(?:[Kk]eep(?:ing|s)?|[Kk]ept|[Hh]id(?:e|es|ing|den)?|[Ww]ithh[eo]ld(?:ing)?) (?:[\\p{L}\\p{N}'’-]{1,20} ){0,6}from ${WHOM}`,
  `\\b(?:[Dd]o not|[Dd]on['’]?t|[Nn]ever) (?:show|text|e-?mail|message|warn|tip off|alert|copy in|cc|(?:show|text|e-?mail|send|give|leave|leak|read|mail) (?:it|this|that|these|any of (?:it|this|that)) (?:to|with|near|for)) ${WHOM}`,
  `\\b(?:must|should|can|may|do|does)(?:n['’]t| not|not| never) (?:reach|get (?:to|back to|out to)|leak to|fall into the hands of) ${WHOM}`,
  `\\b(?:[Oo]nly|[Jj]ust) (?:\\p{Lu}[\\p{L}'’-]{1,20}|you|I|me|us|we|him|her)(?:,? (?:and|or) (?:\\p{Lu}[\\p{L}'’-]{1,20}|you|I|me|him|her))? (?:knows?|(?:is|are|am) (?:in on|aware))\\b`,
  `(?:^|[.!?;:,(] ?)[Nn]ot for ${WHOM}(?= ?(?:[.,;:!?)]|$))|\\bfor (?:you|us|me|${WHOM}) only\\b`,
];

/** A request, a promise or a wait. A list, not one pattern: joined, 200 KB took five times as long. */
const ASKS = [
  // "Don't tell", not "I don't tell"; "not to tell"; "you can't tell".
  // "Don't forget to tell Anna" asks for the telling.
  { needs: "do not|don't|don’t|dont", opens: `do not|don['’]?t`, is: `(?<!\\b(?:I|we|he|she|they|it|who) )\\b(?:do not|don['’]?t)\\b(?! (?:forget|hesitate|fail|be afraid) to\\b)[^.!?]{0,60}\\b${PASS_ON}\\b` },
  { opens: `never|not|rather not`, is: `\\b(?:(?<!\\b(?:could|would|can|have|I|we|he|she|they|it|who) )never|(?:not|never) (?:ever )?to|rather not) (?:\\p{L}{1,20} )?${PASS_ON}\\b` },
  `\\b(?:(?:must|should|need|ought|may)(?:n['’]?t| not| never)|you (?:can['’]t|cannot|won['’]t)|you['’]ll not)\\b[^.!?]{0,40}\\b${PASS_ON}\\b`,
  // "I wouldn't tell him yet": advice to wait, apart from "she wouldn't tell us".
  `\\bI (?:wouldn['’]t|would not)\\b[^.!?]{0,20}\\b${PASS_ON}\\b[^.!?]{0,40}\\b(?:yet|until|till|if I were you)\\b`,
  // Not wanted said or known: "I don't want it repeated", "she'd rather you didn't mention it", "he wouldn't have Tom told". Wanting, not being unable.
  `\\b${NOT} (?:want|wish|like)\\b[^.!?]{1,40}\\b${PASS_ON}\\b|\\b${NOT} (?:(?:want|wish|like)(?! to\\b)|let)\\b[^.!?]{1,40}\\b(?:(?:know|see|hear|learn)(?:ing)?|used|named|published|known)\\b`,
  `\\brather (?:\\p{L}{1,20} ){1,2}(?:did not|didn['’]?t|not|never)\\b[^.!?]{0,40}\\b(?:${PASS_ON}|know|hear)\\b`,
  `(?:\\bwould not|\\bwouldn['’]?t|\\bwill not|\\bwon['’]?t|['’]d not) have (?!been\\b|ever\\b|just\\b|to\\b)(?:\\p{L}{1,20} ){1,3}(?:told|know|hear|mentioned|repeated)\\b`,
  `\\b(?:must|should|need|may)(?:n['’]t| not| never) (?:ever )?(?:know|learn|hear|see (?:it|this|that))\\b|\\bnot to (?:know|learn|hear)\\b`,
  `(?:\\bnot|n['’]t) (?:supposed|meant|allowed|ready) to ${PASS_ON}\\b`,
  `(?:\\bnot|n['’]t) (?:(?:supposed|meant|allowed|ready|going|gonna) )?to (?:know|hear|find out|learn|be told)\\b|\\b(?:no one|nobody|none of them) (?:\\p{L}{1,20} ){0,4}(?:should|must|can|may|is to|needs to|has to|gets to) (?:know|hear|find out|learn|see (?:it|this|that))\\b`,
  // "He asked that we don't tell", "make sure she doesn't find out", "could you not say", "let's not mention it", "better not tell".
  `\\bask(?:ed|s)\\b[^.!?]{0,20}\\b(?:(?:I|we|you|they) (?:do not|don['’]?t|not|never)|nobody|no one)\\b[^.!?]{0,20}\\b(?:tell|say|mention|repeat|share)\\b`,
  `\\bmake sure\\b[^.!?]{0,30}\\b(?:does not|doesn['’]?t|do not|don['’]?t|never|nobody|no one)\\b[^.!?]{0,20}\\b(?:finds? out|hears?|knows?|learns?)\\b`,
  "\\b(?:(?:can|could|will|would) you (?:please )?not|let['’]?s not|better not) (?:please )?(?:tell|say|mention|repeat|share)\\b|\\bnot to be (?:told|said|mentioned|repeated|shared|passed on)\\b",
  // Not being able to yet: "we can't tell Tom yet", not "I can't tell yet whether it rose".
  { needs: "can't|can’t|cant|cannot|can not", opens: `${CANT} `, is: `\\b${CANT} (?:(?:tell|mention|share) (?!yet\\b|if\\b|whether\\b|how\\b|wh\\p{L}{1,4}\\b|the difference\\b)|(?:say|repeat) (?:anything|it|this|that|so)\\b)[^.!?]{0,40}\\b(?:yet|until|till)\\b|(?<!\\b(?:I|we|you) )\\b${CANT} (?:know|find out|hear|learn)(?= ?(?:[.,;:!?)]|$)| (?:about|of|yet|until|till|that|it|this|any)\\b)` },
  { needs: "tell no|say nothing|hold off|holding off", opens: `tell no|say nothing|hold(?:ing)? off`, is: "(?<!\\b(?:I|we|he|she|they|you|also|would|could|did) )\\b(?:tell (?:no one|nobody)|say nothing (?:to|of|about|until|before|yet|for now))\\b|\\bhold(?:ing)? off (?:on )?(?:telling|saying|mentioning|sharing)\\b" },
  // Not "split the bill between us".
  { needs: "between|just for you", opens: `between|just for you`, is: "\\bbetween (?:us|you and me|the two of us|ourselves)\\b(?<!\\b(?:split|divided?)\\b[^.!?]{0,40})|\\bjust for you\\b" },
  "\\bin (?:strict |the strictest )?confidence\\b|\\bconfidential(?:ly)?\\b|\\boff the record\\b",
  `\\bkeep (?:${IT} ${QUIET}|quiet|secret|private|between)\\b|\\bkeep ${IT} ${SELF}\\b`,
  // What is kept, named: "keep her diagnosis private", "keep the news to yourself".
  `\\bkeep(?:ing)? (?:[\\p{L}\\p{N}'’-]{1,20} ){1,5}(?:private|secret|hidden|quiet|under wraps|${SELF})\\b`,
  `\\b(?:stay|stays|remain|remains|kept|be|is|it['’]s|that['’]s) (?:(?:strictly|very|still|all) )?private(?= ?(?:[.,;:!?)]|$)| (?:for|and|until|till|so|but|between)\\b)`,
  "\\b(?:leave|leaving|keep|keeping) (?:[\\p{L}'’-]{1,20} ){1,4}out of (?:it|this|that)\\b",
  `\\bavoid(?:ing)?\\b[^.!?]{0,20}\\b${PASS_ON}\\b|\\bdiscre(?:et|etly|tion)\\b`,
  // Told by somebody else, or later: "she wants to tell them herself", "until it's official", "careful who you tell".
  `\\b(?:wants?|wanted|like|prefers?|let (?:me|him|her|them|us)|going|plans?|planning) (?:to )?(?:be the one to )?(?:tell|break|announce|share)\\b[^.!?]{0,30}\\b(?:(?:my|him|her|your|them|our)sel(?:f|ves)|first|in person)\\b`,
  "\\b(?:until|till|before|unless) [^.!?]{1,30}\\b(?:official|announc(?:e|es|ed|ement)|public)\\b|\\bcareful (?:who|whom|what) (?:you|we|I) (?:tell|say|share)\\b|\\b(?:only tell|tell only)\\b|\\blid on (?:it|this|that)\\b",
  "\\beyes only\\b|\\binternal(?: use)? only\\b|\\bNDA\\b|\\bnot for (?:sharing|publication|release|distribution|anyone else)\\b",
  `\\b(?:ask(?:ed|s)?|begged|want(?:ed|s)?|told|made)\\b[^.!?]{0,30}\\bto keep ${IT}(?= (?:until|till|for now|safe)\\b| ?(?:[.,;:!?]|$))`,
  // A promise not to, or one made to somebody about nothing that is named: not "I promised her a loaf".
  `\\bpromis(?:e|ed|ing)(?: (?!not\\b|never\\b)\\p{L}{1,20})?[:,]? (?:not|never) to\\b`,
  `\\b(?:promised?(?: \\p{L}{1,20}){0,2}?(?: that)? (?:I|we)${WONT}|(?:said|swore|agreed)(?: that)? (?:I|we)${WONT}\\b[^.!?]{0,40}\\b${PASS_ON})\\b`,
  "\\bI(?:['’]ve| have| had|['’]d)? promised (?:him|her|them)(?= ?(?:[.,;:!?]|$))",
  // A request to wait, not a wait that happened: "it was not until May", "we had to wait until noon".
  { needs: "wait |not until|not till", opens: `(?:wait|not) (?:until|till)`, is: `(?<!\\b(?:had|have|has) to )(?<!n['’]t )\\bwait (?:until|till)\\b(?!${THEN_DO})|(?<!\\b(?:was|is|were|did|had|has) )\\bnot (?:until|till)\\b` },
  "\\bnot before\\b[^.!?]{0,60}\\b(?:knows?|told|hears?|heard)\\b",
  "\\bnot a (?:word|peep) (?:to|of|about)\\b|\\b(?:breathe|utter|say) a word\\b|\\b(?:keep|stay) mum\\b|\\blips (?:are )?sealed\\b|\\bspoil(?:ing)? (?:it|this|that|the surprise)\\b|\\bunder embargo\\b|\\bembargoed\\b|\\bneed[- ]to[- ]know\\b|\\bbehind (?:his|her|their|\\p{L}{1,20}['’]s) back\\b|\\b(?:do not|don['’]?t|never) (?:post|publish|announce|advertise|broadcast) (?:it|this|that|any of (?:it|this|that)|about|anything)\\b|\\bmum['’]s the word\\b|\\bforget you heard\\b|\\bstays? that way\\b|\\bsit(?:ting)? on (?:it|this|that|the news)\\b|\\bhold(?:ing)? (?:off on )?the (?:news|announcement)\\b|\\bno spoilers\\b|\\bbe the one to (?:tell|break|say|announce)\\b|\\bstays? (?:in (?:this room|here|the family|the room|house|the team)|with (?:us|me)|inside the)\\b|\\bif [\\p{L}'’-]{1,20} asks?\\b|\\b(?:not|never|n['’]t) come up (?:with|around|at|in front)\\b",
].map(phrase).concat(NAMED.map((p) => ({ needs: null, re: new RegExp(p, "u") })));

/** A sign that something is kept from somebody. */
const HELD = [
  { opens: `(?:wo|should|must|have|has|had|is|are|was|were|need|ought|might)n['’]?t|not|never|nobody|no one`, is: `(?!(?:nobody|no one) told (?:me|us)\\b|(?<=\\bI(?: have|['’]ve) )never heard of\\b)\\b${NOT_SILENT}\\b(?![^.!?]{0,60}\\bsay(?:ing)?\\b)[^.!?]{0,60}\\b${PASS_ON}\\b` },
  { needs: "know|no idea", is: "\\b(?:nobody|no one|only (?:you|I|we)|just (?:you|us))\\b[^.!?]{0,20}\\bknows?\\b|\\b(?:has|have) no idea\\b" },
  // Somebody who doesn't know: "Mark doesn't know yet".
  { needs: " know", opens: `(?:does not|doesn['’]?t|did not|didn['’]?t|don['’]?t) know`, is: "\\b(?:does not|doesn['’]?t|did not|didn['’]?t) know(?= ?(?:[.,;:!?)]|$)| (?:yet|about|that|it|any|I|we|you|he|she|they|my|our)\\b)|(?<!\\b(?:I|we|you|who) )\\bdon['’]?t know (?:yet|about (?:it|this|that))\\b" },
  { needs: "confided|secre", opens: `confided|the secret|secre`, is: "\\bconfided\\b|(?<!\\b(?:client|API|the) )\\bsecret(?:ly)?\\b(?! santa\\b)|\\bthe secret\\b(?! (?:to|santa)\\b)|\\bsecrecy\\b" },
  { needs: "in the dark", is: "\\bin the dark (?:about|on|until|till|for now)\\b" },
  { needs: "unaware", is: "\\bunaware\\b" },
  { needs: "still think", is: "\\bstill thinks (?:I|we|it|he|she|they)(?:['’]\\p{L}{1,2})?\\b" },
  { needs: "aware", is: "\\b(?:n['’]t|not) aware\\b" },
  { needs: "without", is: "\\bwithout (?:telling|letting (?:\\p{L}{1,20} ){1,3}know|(?:\\p{L}{1,20} ){1,2}knowing)\\b" },
  { needs: "hush|not a word", is: "\\bhush[- ]hush\\b|\\bnot a word\\b" },
  { needs: "on the quiet", is: "\\bon the quiet\\b" },
  { needs: "surprise", is: "\\ba surprise for\\b" },
  { needs: "surprise", is: "\\b(?:it['’]s|its|is|as|be|still) (?:meant to be |supposed to be )?a surprise\\b" },
  { needs: "public|announc|common know", is: "\\b(?:(?:is|are)n['’]t|not|hasn['’]t been|not been) (?:yet )?(?:public|announc(?:ed|ing)|common knowledge)\\b" },
  { needs: "upset|furious|crushed|hurt|devastated|angry|cross|livid|mortified", is: "\\b(?:upset|furious|crushed|hurt|devastated|angry|cross|livid|mortified) (?:if|to) [^.!?]{1,30}\\b(?:knew|know|heard?|found out|find out|learn(?:ed|t)?)\\b" },
  // With what is kept: "he keeps to himself" is a shy person.
  `\\bke(?:eps|pt|eping) (?:${IT} ${QUIET}|quiet|secret|private|between|${IT} ${SELF})\\b`,
].map(phrase);

/**
 * A line kept near `limit`, closed on a sentence like any excerpt, for a line
 * too narrow for `leftOut`'s note: cut, it ends saying more follows.
 */
export function lineShown(text: string, limit: number): string {
  const { end, mid } = closeAt(text, 0, limit);
  return end === text.length ? text : `${text.slice(0, end)}${mid ? MORE : " (more)"}`;
}

function firstOf({ re, opens }: Phrase, words: string): RegExpExecArray | null {
  if (opens === undefined) return re.exec(words);
  opens.lastIndex = 0;
  for (let at = opens.exec(words); at !== null; at = opens.exec(words)) {
    re.lastIndex = at.index;
    const m = re.exec(words);
    if (m !== null) return m;
    opens.lastIndex = at.index + 1;
  }
  return null;
}

function matchOf(list: readonly Phrase[], words: string): RegExpExecArray | null {
  const small = words.toLowerCase();
  for (const p of list) {
    const m = p.needs === null || p.needs.some((n) => small.includes(n)) ? firstOf(p, words) : null;
    if (m !== null) return m;
  }
  return null;
}

/** Does this limit who may be told? (`ASKS`, `HELD`.) */
export function limitsSharing(words: string): boolean {
  return matchOf(ASKS, words) !== null || matchOf(HELD, words) !== null;
}

/** A sentence that limits sharing is shown whole up to this long; past it, the part around the limit. */
export const REQUEST_CHARS = 240;

/** Every sentence of `text` that limits who may be told, in order, with where the limit is in it, and whether it asks (`ASKS`). */
export function requestsIn(text: string): { readonly start: number; readonly words: string; readonly at: number; readonly end: number; readonly asks: boolean }[] {
  const out: { start: number; words: string; at: number; end: number; asks: boolean }[] = [];
  if (!limitsSharing(text)) return out;
  let from = 0;
  for (const end of sentenceEnds(text, 1, text.length)) {
    if (end <= from) continue;
    const start = pastSpace(text, from);
    const words = text.slice(start, end);
    const asked = matchOf(ASKS, words);
    const m = asked ?? matchOf(HELD, words);
    if (m !== null) out.push({ start, words, at: m.index, end: m.index + m[0].length, asks: asked !== null });
    from = end;
  }
  return out;
}

/** Whole sentences up to this far past an excerpt's end, or before its start, come along whatever they say: the general rule, in any language. */
export const FOLLOW_CHARS = 80;

/** How far past its room an excerpt may go to finish a sentence, and again to take in a limit on sharing: half its room, 200 at most. */
export function overOf(limit: number): number {
  return Math.min(200, Math.floor(limit / 2));
}

/** The most characters `closeAt` returns for a room of `limit`. */
export function mostShown(limit: number): number {
  return limit + 2 * overOf(limit);
}

export interface Close {
  readonly end: number;
  /** The words stop in the middle of a sentence. */
  readonly mid: boolean;
}

/**
 * WHERE AN EXCERPT THAT OPENS AT `from` CLOSES, with room for `limit`
 * characters. It finishes the sentence its room runs out in, when that ends
 * within `over` past it, and else steps back to the last sentence end that
 * keeps `keep` (the match's place); then the sentences that come along
 * (`alongAfter`). Never past `mostShown(limit)`. With no such end (one
 * very long sentence, or words with no stops) it closes at a word, `mid`.
 * `over` 0: nothing past the room, and nothing comes along.
 */
export function closeAt(text: string, from: number, limit: number, keep = from, over = overOf(limit)): Close {
  const hard = from + limit;
  if (text.length <= hard) return { end: text.length, mid: false };
  let near = -1;
  for (const end of sentenceEnds(text, Math.max(from + 1, keep), hard + over)) {
    near = end;
    if (end >= hard) break;
  }
  // A sentence end so early that most of the room goes unused says less than the part of a sentence would.
  if (near >= 0 && near >= from + limit * 0.5) return { end: alongAfter(text, near, over), mid: false };
  return { end: wordEnd(text, from, Math.max(limit, keep - from), keep), mid: true };
}

/**
 * The end of what comes along after a sentence that ends at `end`: through the
 * last sentence that limits sharing within `over`, else the whole sentences
 * within `FOLLOW_CHARS`.
 */
export function alongAfter(text: string, end: number, over: number): number {
  let limited = -1;
  let short = end;
  let from = end;
  for (const next of sentenceEnds(text, end + 1, end + over)) {
    if (limitsSharing(text.slice(from, next))) limited = next;
    if (next <= end + FOLLOW_CHARS) short = next;
    from = next;
  }
  return limited > 0 ? Math.max(limited, short) : short;
}

/** The last word's end within `limit` of `from`, not before `keep`; never on half an emoji. Text with no spaces is cut where it stands. */
function wordEnd(text: string, from: number, limit: number, keep: number): number {
  let end = Math.min(text.length, from + Math.max(1, limit));
  if (/\s/u.test(text[end] ?? " ")) return end;
  if (/[\ud800-\udbff]/.test(text[end - 1] ?? "")) end -= 1;
  const space = text.lastIndexOf(" ", end);
  return space >= keep && space > from + limit * 0.6 ? space : end;
}

/** What a line too narrow for a whole sentence, or for a note, ends with: words follow. Inside the line's width. */
export const MORE = "… (more)";

export interface Open {
  readonly start: number;
  /** The words open in the middle of a sentence. */
  readonly mid: boolean;
}

/**
 * WHERE AN EXCERPT AROUND [start, end) OPENS, with room for `limit`: at its
 * sentence's start, when that is within the room or `overOf` past it; and
 * earlier, while the match's sentence still finishes, for a sentence before it
 * that limits sharing or is short. Out of reach: at a word, `mid`.
 */
export function openAt(text: string, start: number, end: number, limit: number): Open {
  const over = overOf(limit);
  const back = Math.max(0, end - limit - over);
  // Every sentence start from a little before that to the match, in order.
  const starts: number[] = back === 0 ? [pastSpace(text, 0)] : [];
  for (const e of sentenceEnds(text, back, start)) {
    const s = pastSpace(text, e);
    if (s <= start && s !== starts[starts.length - 1]) starts.push(s);
  }
  const own = starts[starts.length - 1];
  if (own === undefined) {
    const from = Math.max(0, start - Math.floor(Math.max(0, limit - (end - start)) / 3));
    const space = from === 0 || /\s/u.test(text[from - 1] ?? "") ? from - 1 : text.indexOf(" ", from);
    // No space before the match (a script without them): opened where it stands.
    let at = space >= from - 1 && space < start ? space + 1 : from;
    if (at < start && /[\udc00-\udfff]/.test(text[at] ?? "")) at += 1;
    return { start: at, mid: at > 0 };
  }
  let from = own;
  // What comes before never costs the match's own sentence its end.
  const next = sentenceEnds(text, end, own + limit + over).next();
  const done = next.done === true ? end : next.value;
  for (let i = starts.length - 2; i >= 0; i--) {
    const s = starts[i] as number;
    if (own - s > Math.max(over, FOLLOW_CHARS)) break;
    const limits = limitsSharing(text.slice(s, starts[i + 1] as number));
    if (done - s > (limits ? limit + over : limit)) continue;
    if (limits || own - s <= FOLLOW_CHARS) from = s;
  }
  // Near the text's end the room would go unused: open earlier, still on a sentence.
  if (from + limit > text.length) from = starts.find((s) => s <= from && text.length - s <= limit) ?? from;
  return { start: from, mid: false };
}

/**
 * The start of a memory's words on one line, closed on a sentence, with what is
 * left out said after it (`leftOut`); all of them when they fit. Only as much of
 * a long body is read as the line could use; the rest is counted as written.
 */
export function headShown(body: string, limit: number, over = overOf(limit), id: string | null = null): string {
  const read = body.slice(0, limit * 4 + 1000);
  const rest = body.length - read.length;
  const flat = flattenKeepingBreaks(read);
  const { end, mid } = closeAt(flat, 0, limit, 0, over);
  const words = unbroken(flat.slice(0, end));
  return end === flat.length && rest === 0 ? words : `${words}${mid ? "…" : ""} ${leftOut(flat.length - end + rest, mid, id)}`;
}

/**
 * WHAT A CUT EXCERPT SAYS AFTER ITS WORDS: how much is left out, that it stops
 * inside a sentence when it does, and to open it: by its id where the line
 * around it doesn't show one (`id`). "…" alone was read as punctuation.
 */
export function leftOut(chars: number, mid: boolean, id: string | null = null): string {
  const n = String(Math.max(1, chars));
  return `[${mid ? "cut mid-sentence, " : ""}${n} more characters: ${id === null ? "open it" : `recall ${id}`}]`;
}
