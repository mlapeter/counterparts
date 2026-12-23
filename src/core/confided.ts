/**
 * WAS THIS TOLD IN CONFIDENCE, or with a condition on who may hear it?
 * (2026-12-23, person cards.) Read by a person's card, which leaves out
 * anything that was: the fact, and the memory's title too.
 *
 * IT ERRS TOWARD YES. A wrong yes costs a card one line; a wrong no shows
 * someone's secret to whoever is in the room. So "I can't tell you how good
 * that was" reads as held, and that is fine.
 *
 * Not a mark, and nothing else reads it: the memory is stored, dreamed and
 * recalled as before. (The confidential mark was retired on 2026-10-21; this
 * doesn't bring it back.) English only: in another language the night's own
 * judgement is what holds, and what it says was confided is remembered
 * (`person-card.ts#HELD_KEY`).
 */
import { wordTokens } from "./encode/words.js";
import { stemTerm } from "./store/stem.js";

/** Up to this many characters between two halves of one condition, inside one sentence. */
const NEAR = "[^.!?\\n]{0,90}?";
const NEG = "(?:n't|\\b(?:not|never|nobody|no one|none|without|cannot|dont|didnt|doesnt|wont|hasnt|havent|shouldnt|mustnt|cant|avoid|refuse[ds]?|before|until|till|unless|except|hold off|wait(?:ing)? to|stop))\\b";
const TELL = "\\b(?:tell(?:s|ing)?|told|mention(?:s|ed|ing)?|shar(?:e|es|ed|ing)|repeat(?:ed|ing)?|reveal(?:ed|ing)?|disclos(?:e|ed|ing)|leak(?:ed|ing)?|blab|spill|spread(?:ing)?|announc(?:e|ed|ing)|discuss(?:ed|ing)?|let (?:on|slip|it slip)|say (?:a word|anything|it|so|that|this|why)|said (?:a word|anything)|talk(?:ing)? about|speak(?:ing)? (?:of|about)|bring(?:ing)? (?:it|this|that|her|him|them)? ?up|come up|pass (?:it|this|that) on|find(?:s|ing)? out|found out|hear(?:s|ing)? (?:about|of|it|this|that|from)|learn(?:s|ed|ing)? (?:about|of|that)|get(?:s|ting)? (?:out|back to|around))\\b";

const CONDITIONS: readonly RegExp[] = [
  // "don't tell X", "I'd rather she didn't hear it from me", "which I don't want to tell X", "until I tell them"
  new RegExp(`${NEG}${NEAR}${TELL}`, "iu"),
  // "I don't want X to know", "X mustn't know", "nobody is supposed to know"
  new RegExp(`${NEG}${NEAR}\\b(?:want|wants|wanted|let|lets|should|must|need|needs|supposed|meant|ought|allowed|ready|like|for|have)\\b${NEAR}\\bknow(?:s|ing)?\\b`, "iu"),
  /(?:shouldn't|mustn't|can't|cannot|won't|(?:should|must|can|may) (?:not|never)) (?:ever |even )?know\b/iu,
  // "which I do not want to say to X", "not something I want X to hear", "don't let X see this"
  new RegExp(`${NEG}${NEAR}\\b(?:want|wants|wanted|wish|wishes|care|dare|going|ready|able|like|rather|prefer|let|lets|should|must|need|for)\\b${NEAR}\\b(?:say|hear|learn|guess|suspect|see (?:it|this|that)|read (?:it|this|that))\\b`, "iu"),
  // "not a word to X", "say nothing to X", "X isn't aware", "X has no clue", "not a soul"
  /\bnot a (?:word|soul|peep)\b|\b(?:say|says|said|saying|heard?|hears|knows?|knew|tell|told|telling) (?:\w+ )?(?:nothing|little)\b|(?:n't|\bnot|\bnever)[^.!?\n]{0,20}\baware\b|\bno (?:clue|inkling)\b|\bnot to (?:know|hear|find out|be told)\b|\bhaven't said\b/iu,
  // "she'd be hurt if she knew", "if X found out", "before X hears"
  /\b(?:if|when|should|before|until|till|once|in case)\b[^.!?\n]{0,40}\b(?:knew|knows|finds? out|found out|hears?|heard|learns|learned|gets? out|got out)\b/iu,
  // "X doesn't know yet", "nobody knows", "only you know"
  /n't know (?:yet|about|this|that|it|any)\b|n't know(?=\s*(?:[.,;:!?)]|$))|\bnot know (?:yet|about|this|that|it)\b/iu,
  /\b(?:nobody|no one|none of (?:them|the \w+)|hardly anyone|few people)(?: else)?(?: \w+){0,3} (?:knows?|knew|heard|is aware)\b/iu,
  /\bonly (?:\w+ ){0,4}(?:knows?|knew|(?:to|can|may|should) (?:know|hear|see))\b/iu,
  /\b(?:unaware|in the dark|no idea|kept? from (?:her|him|them|the|his|my|our)|behind \w+(?:'s)? back|without \w+(?: \w+)? (?:knowing|finding))\b/iu,
  // "tell anyone but X", "you can tell X once…", "only tell X"
  /\b(?:tell|share|mention|say|discuss)\b[^.!?\n]{0,60}\b(?:but|except|only|apart from|other than|unless|until|once|if)\b/iu,
  /\bonly (?:\w+ ){0,2}(?:tell|telling|share|sharing|mention|say|discuss|bring|raise)\b/iu,
  // in confidence, between us, secret, private, kept quiet
  /\bin (?:strict |strictest |total |full |complete |the strictest )?confidence\b|\bconfid(?:ed?|es|ing|ential|entially|entiality)\b/iu,
  /\bbetween (?:just |only )?(?:us|ourselves|you and (?:me|i)|me and you|the (?:two|three|four) of us|[\p{L}'’-]+ and (?:me|you|i|us)|(?:me|you|us) and [\p{L}'’-]+)\b/iu,
  /\bjust (?:for |between )?(?:us|you and me)\b|\bfor your (?:ears|eyes)\b|\b(?:stays?|staying|stayed) (?:here|between|with (?:us|you|me)|in this|private)\b/iu,
  /\bsecre(?:t|ts|tly|tive|cy)\b|\b(?:ears|eyes) only\b|\bmum about\b|\bhush\b|\bunder wraps\b|\boff the record\b|\bon the quiet\b|\bon the down ?low\b|\bdiscree(?:t|tly|tion)\b|\bmum's the word\b|\bsurprise (?!me\b|you\b)|\bsurprise(?=[.,;:!?)]|$)/iu,
  /\bprivate(?:ly)?\b|\bin private\b|\bpersonal and\b|\bsensitive\b|\bnot (?:yet )?(?:public|common knowledge|official|out)\b|\bisn't (?:yet )?(?:public|common knowledge|official|out)\b/iu,
  /\bk(?:eep|eeps|ept|eeping)\b[^.!?\n]{0,60}\b(?:quiet|quietly|to (?:my|your|him|her|them|our|it)sel(?:f|ves)|hidden|from (?!going|falling|getting|being)\p{L}+)\b/iu,
  /\bh(?:old|olds|eld|olding)\b[^.!?\n]{0,30}\b(?:quiet|quietly|close|back)\b|\bh(?:ide|ides|id|idden|iding)\b[^.!?\n]{0,40}\bfrom\b/iu,
  // a promise, or an ask, not to
  /\b(?:promis\w*|sw(?:ore|orn|ear)\w*|vow\w*|ask(?:s|ed|ing)?|beg(?:s|ged)?|made (?:me|us|you))\b[^.!?\n]{0,60}\b(?:not|never|n't|to keep|to sit on|silence)\b/iu,
  /\btrust(?:s|ed|ing)? (?:me|you|us) with\b|\bnot for (?:others|anyone|everyone|sharing|the (?:others|kids|children|family))\b|\bnone of (?:his|her|their) business\b/iu,
];

/** Curly quotes and odd spaces out, so "don’t" is "don't". */
function plain(text: string): string {
  return text.normalize("NFKC").replace(/[’‘ʼ`´]/gu, "'").replace(/[^\S\n]+/gu, " ");
}

/** Does this text say it was told in confidence, or put a condition on who may hear it? Errs toward yes. */
export function soundsConfided(text: string | null | undefined): boolean {
  if (text === null || text === undefined || text.length === 0) return false;
  // Looking forward to something isn't a condition ("can't wait to hear it"); to telling someone, it may be.
  const t = plain(text).replace(/\bcan(?:'t|not) wait (?:to (?!tell|share|announce|say)|for\b)/giu, "");
  return CONDITIONS.some((re) => re.test(t));
}

/** Words that say nothing about what a fact is. */
const EMPTY = new Set(
  (
    "a an the and or but nor so if then than that this these those there here it its he she they them him her his hers their theirs i me my mine we us our ours you your yours who whom whose which what when where why how " +
    "is are was were be been being am do does did done doing have has had having will would shall should can could may might must not no yes to of in on at by for from with without about into onto over under up down out off as " +
    "said says say told tell tells asked ask asks know knows knew think thinks want wants wanted like likes liked get gets got go goes going went make makes made take takes took just also only very really quite still again now today " +
    "yesterday tomorrow lately soon ever never always usually often sometimes once twice because since while until before after between person people thing things someone anyone nobody everyone one some any all each every more most much many other another new"
  ).split(" "),
);

/** The words that say what a text is about: lower case, stemmed, without the empty ones and `names`. */
export function tellingWords(text: string, names: ReadonlySet<string> = new Set()): Set<string> {
  const out = new Set<string>();
  for (const w of wordTokens(plain(text))) {
    const word = w.toLowerCase().replace(/'s$|n't$/u, "");
    if (word.length < 2 || EMPTY.has(word) || names.has(word)) continue;
    out.add(stemTerm(word));
  }
  return out;
}

/**
 * What a confided memory holds, two sentences at a time: a long one holds so
 * many words that, taken as one bag, it would seem to hold any short fact
 * (measured on ordinary chat: about half as many facts are left out this way).
 */
export function heldWords(text: string, names: ReadonlySet<string> = new Set()): Set<string>[] {
  const parts = text.split(/(?<=[.!?])\s+|\n+/u).filter((p) => p.trim().length > 0);
  if (parts.length <= 2) return [tellingWords(text, names)];
  return parts.slice(1).map((p, i) => tellingWords(`${parts[i] as string} ${p}`, names));
}

/**
 * DOES `text` GIVE AWAY WHAT A CONFIDED MEMORY HOLDS (`heldWords`)? The same
 * thing is often told twice, once with "don't tell anyone" and once without.
 * Yes when half of the words that say anything in `text` are also in one part
 * of the confided one, both being about the same person (`linked`); when they
 * may not be, 70% of them.
 */
export function givesAway(text: ReadonlySet<string>, held: readonly ReadonlySet<string>[], linked: boolean): boolean {
  if (text.size === 0) return false;
  return held.some((part) => {
    let shared = 0;
    for (const w of text) if (part.has(w)) shared += 1;
    return shared / text.size >= (linked ? 0.5 : 0.7);
  });
}
