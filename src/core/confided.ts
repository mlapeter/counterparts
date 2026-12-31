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
import { readTimeAsk } from "./recall/time-ask.js";
import { stemTerm } from "./store/stem.js";
import { addDays, daysBetween, startOfLocalDay } from "./time.js";

/** Words between a "not" and the telling it forbids: a few, inside one clause. */
const GAP = "(?:[\\p{L}\\p{N}'-]+ ){0,6}?";
const OTHER = "(?!(?:me|you|us) to\\b)";
const NOT = "(?:\\b(?:do|does|would|wo|ca|should|must|have|has|had|are|is|need|did)n't|\\bcan't|\\b(?:not|never|nobody|no one|none|cannot|dont|wont|cant|shouldnt|mustnt|avoid|without(?= tell)|hate|rather))";
const SHARE = "(?<!\\b(?:its|the|a|his|her|their|my|your|our) )shar(?:e|es|ed|ing)";
const TELL = `\\b(?:(?:tell(?:s|ing)?|told)(?! (?:[\\p{L}'-]+ )?to (?!anyone|anybody|people))|mention(?:s|ed|ing)?|${SHARE}|repeat(?:ed|ing)?|reveal(?:ed|ing)?|disclos(?:e|ed|ing)|blab|spill|spread(?:ing)?|let (?:on|slip|it slip)|say (?:a word|it to|so to|that to|this to|why|where)|bring(?:ing)? (?:it|this|that) up|pass (?:it|this|that) on|find(?:s|ing)? out|found out|get wind|get(?:s|ting)? out|(?:hear|learn)(?:s|ing)? (?:about |of )?(?:it|this|that) from)\\b`;
const UNTOLD = "(?:her|him|them|me|us|my|his|our|the (?:kids|children|boys|girls|family|others|rest|neighbou?rs|team|office)|everyone|everybody|anyone|anybody|people|[A-Z][\\p{L}'-]+)";

/**
 * STATED CONDITIONS, one sentence at a time. Narrowed on 2026-12-23: a list
 * that took any "not" near any "say" read a third of eight invented people's
 * ordinary memories as confidences, and left their cards nearly empty.
 */
const CONDITIONS: readonly RegExp[] = [
  // "don't tell X", "she hasn't told her sister", "I'd rather Pell never found out"
  new RegExp(`${NOT} ${GAP}${OTHER}${TELL}`, "iu"),
  // "which I do not want to say to X", "I'd rather not say"
  /(?:n't|\bnot|\bnever) (?:want|wish|like|going|care|ready|dare|plan(?:ning)?) to (?:say|discuss|announce|talk about|speak (?:of|about))\b|\brather not (?:say|discuss|talk)\b/iu,
  // "I don't want X to know", "not something I want X to hear", "don't let X see this"
  /(?:n't|\bnot|\bnever|\bnobody|\bno one)[^.!?\n]{0,40}? (?:want|wants|wanted|like|need|needs|supposed|meant|ready|for) (?:[\p{L}'-]+ ){1,4}?to (?:know|hear|see|learn|guess|suspect)\b/iu,
  /\b(?:nobody|no one)(?: else)? (?:is|was) (?:supposed|meant|allowed) to know\b/iu,
  /(?:n't|\bnot|\bnever) let (?:[\p{L}'-]+ ){1,4}?(?:know|hear|see|guess|leave|slip|out)\b/iu,
  /(?:shouldn't|mustn't|(?:should|must) (?:not|never)) (?:ever |even )?(?:know|hear|see|be told)\b|\b(?:isn't|aren't|(?:is|are) not) to (?:know|hear|find out|be told)\b/iu,
  // "X doesn't know yet", "nobody knows", "only you know", "X has no clue"
  /n't know (?:yet|that|we|i|he|she|they)\b|\b(?:nobody|no one|none of (?:them|the \w+)|hardly anyone|few people)(?: else)?(?: \w+){0,2} (?:knows?|knew)\b|(?:n't|\bnot)(?: yet| even)? aware (?:that|of)\b/iu,
  /\bonly (?:[\p{L}'-]+ ){0,4}(?:knows?|knew)\b|\bonly (?:[\p{L}'-]+ ){0,3}(?:to|can|may|should) (?:know|hear)\b|\b(?:has|have|had) no (?:clue|inkling|idea) (?:that|about|we|i|he|she|they)\b/iu,
  // "he hates people knowing", "she doesn't like anyone to know"
  /(?:\bhat(?:e|es|ed|ing)|\bdislik(?:e|es|ed)|(?:n't|\bnot) (?:like|want)) (?:it when |that |the idea of )?(?:(?:other )?people|others|anyone|anybody|everyone|everybody) (?:to )?know(?:s|ing)?\b/iu,
  /\bbehind [\p{L}'-]+ back\b|\bwithout (?:[\p{L}'-]+ ){1,3}(?:knowing|finding out)\b|\bin the dark about\b/iu,
  // "hurt if she knew", "if X finds out", "not a word to X", "say nothing to X"
  /\bif (?:[\p{L}'-]+ ){1,4}(?:knew|finds? out|found out|got wind|gets wind)\b/iu,
  /\bonly (?:bring (?:it|this|that) up|raise (?:it|this|that)|mention (?:it|this|that))\b|\b(?:will|should|to|must) hear (?:it|this|that) from (?:him|her|them|me|us)\b|\bnot a (?:word|soul|peep)\b|\b(?:say|tell) (?:\w+ )?nothing (?:to|about)\b|\bnothing (?:gets|goes) out\b/iu,
  // "tell X but no one else", "tell X only once it is signed", "told me and nobody else"
  /\b(?:tell|told|shared? (?:it|this|that)? ?with)\b[^.!?\n]{0,40}?\b(?:(?:but|and) (?:no one|nobody|not)|except|other than|apart from|only (?:once|if|when|after)|unless|until i|until he|until she|until they)\b/iu,
  /\bonly (?:going to |want to |planning to )?(?:tell|telling|told|share|sharing) (?!(?:you|me|us|him|her|them) (?:to|that|about)\b)|\b(?:only|first) (?:one|person)(?: \w+)?(?: \w+)?(?:'s| has| have|'ve| had) told\b/iu,
  // in confidence, between us, secret
  /(?<!\b(?:grow|grows|grew|grown|growing|gain|gained|up|lacking) )\bin (?:strict |strictest |total |full |complete |the strictest )?confidence\b|\bconfid(?:ed|es|ing) (?:in|to|that|he|she|they)\b|\bconfidential(?:ly)?\b/iu,
  /\bbetween (?:just |only )?(?:us|ourselves|you and (?:me|i)|me and you|the (?:two|three|four) of us)\b|\bjust (?:for |between )?(?:us|you and me)(?: two)?(?=\s*(?:[.,;:!)]|$))|\bfor your (?:ears|eyes)\b|\b(?:ears|eyes) only\b/iu,
  /\b(?:stays?|staying) (?:here|between|with (?:us|you|me)|in this room|private)\b|\bgo(?:es)? no further\b|\bleave (?:this|the) room\b|\blips are sealed\b/iu,
  /(?<!\bno )\bsecrets?\b(?! (?:meaning|ingredient|sauce|recipe|santa|garden|agent|to ))|\bsecret(?:ly|ive)\b|\bsecrecy\b|\bhush\b|\bunder wraps\b|\boff the record\b|\bon the quiet\b|\bon the down ?low\b|\bmum's the word\b|\b(?:keep|stay)(?:ing)? mum\b|\bsw(?:ore|orn|ears?) (?:[\p{L}'-]+ )?to silence\b/iu,
  /\b(?:plan\p{L}*|is|it's|as|for|have|got) (?:\w+ )?(?:a|the|her|his|their|our) surprise\b(?! (?:that|to (?:me|us|him|her|them)|when|how)\b)(?<!\bas a surprise)|\bsurprise (?:party|trip|gift|present|visit|birthday)\b|\bspoil the surprise\b|\bact surprised\b/iu,
  /\b(?:it|this|that)(?:'s| is| was| has to stay| must stay)(?: \w+)? (?:private|sensitive)\b|\bin private\b|(?:n't|\bnot)(?: yet)? (?:public|common knowledge|official)(?: yet)?\b|\bnever public\b(?![- ]\p{L})|\bnever to be (?:made )?public\b|\bnever make (?:it|this|that) public\b/iu,
  // keep it quiet, to yourself, from X
  /\bk(?:eep|ept|eeping)\b[^.!?\n]{0,40}?\bto (?:my|your|him|her|them|our)sel(?:f|ves)\b|\bk(?:eep|ept|eeping) (?:it |this |that |things |them |very |really |the (?:news|whole thing|matter) )*(?:quiet|private|hidden|secret)(?: about)?(?=\s*(?:[.,;:!)]|about|that|for now|until|from|$))/iu,
  new RegExp(`\\b[Kk](?:eep|ept|eeping) (?:[\\p{L}'-]+ ){0,5}(?<!\\b(?:away|off|out|distance|home|back|far|up|\\p{L}+ing) )from ${UNTOLD}(?! \\p{L}+ing\\b)`, "u"),
  new RegExp(`\\b[Hh]id(?:e|ing|den)? (?:(?:it|this|that|something|what|how|the|his|her|my|their|[A-Z][\\p{L}'-]+'s)(?: [\\p{L}'-]+){0,4} )from ${UNTOLD}`, "u"),
  // a promise, or an ask, not to tell
  new RegExp(`\\b(?:promis\\p{L}*|sw(?:ore|orn|ear)\\p{L}*|vow\\p{L}*|ask(?:s|ed|ing)?|beg(?:s|ged)?) ${GAP}(?:not|never|n't) to ${GAP}(?:tell|say|mention|repeat|share|talk|speak|let|write|bring)\\b`, "iu"),
  /\b(?:promis\p{L}*|asked|made)\b[^.!?\n]{0,30}\bto (?:keep (?:quiet|it|this|that)|sit on)\b|\bwouldn't (?:tell|say a word)\b/iu,
  // theirs to tell, handle with care
  /\b(?:his|her|their|my|your|our|[\p{L}-]+'s) (?:own )?(?:news|story|secret) to (?:tell|give|share|break)\b|\bbreak the news (?:himself|herself|themselves|myself|first|to)\b|\btell (?:[\p{L}'-]+ )?(?:himself|herself|themselves)\b|\b(?:tell|say) (?:it |them |people |everyone )?(?:himself|herself|themselves|myself|when (?:he|she|they)(?:'s|'re| is| are) ready)\b/iu,
  /\bcareful (?:about |with )?(?:who|whom|what)\b[^.!?\n]{0,30}\b(?:share|tell|say)\b|\b(?:avoid|leave|drop|steer clear of|keep off|stay off) (?:the|that|this) (?:subject|topic)\b|\bsteer clear of (?:it|that|this)\b|\bnot a (?:topic|subject) for\b|\bgo easy on (?:it|that|this)\b/iu,
  /\bleave (?:that|this|it|him|her|the [\p{L}-]+) out (?:when|if|around|with|in front)\b|\bif (?:[\p{L}'-]+ ){1,3}asks?,? (?:just )?(?:say|tell)\b|\bpretend (?:you|we|i) (?:don't|didn't|never|know nothing)\b/iu,
  /(?:n't|\bnot|\bnever)(?: \w+)? (?:write|put) (?:this|that|it|any of (?:this|it)) (?:down|anywhere|on file|on paper|in writing)\b|\b(?:family|us|you) only(?: for now)?(?=\s*(?:[.,;:!)]|$))|\bjust the (?:two|three|four|five) of us\b(?=\s*(?:for now|[.,;:!)]|$))/iu,
  /\btrust(?:s|ed|ing)? (?:me|you|us) with (?:it|this|that|something)\b|\bnot for (?:others|anyone|everyone|sharing|public)\b|\bnone of (?:his|her|their) business\b/iu,
];

/** Every condition above has one of these in it: most sentences have none, and are done with one look. */
const ANY =
  /tell|told|mention|shar|repeat|reveal|disclos|blab|spill|spread|let|say|bring|pass|find|found|wind|get|hear|learn|discuss|announce|talk|speak|know|knew|see|guess|suspect|aware|clue|inkling|idea|behind|dark|word|soul|peep|nothing|confid|between|just|ears|eyes|stay|further|room|lips|secre|hush|wraps|record|quiet|down ?low|mum|silence|surprise|private|sensitive|public|knowledge|official|ke(?:ep|pt)|hid|promis|news|careful|avoid|steer|topic|subject|easy on|leave|ask|pretend|write|put|only|trust|not for|business/iu;

/**
 * A DETAIL NOBODY GAVE isn't told in confidence: "exact day not told", "which one, I was not told", "she didn't say where". Only what
 * can't be read the other way: of a person ("Mum was not told"), with somebody after it ("not told to Mum", "didn't say
 * why to anyone"), with "yet", or of me withholding ("I didn't say why"), it is a condition still.
 */
const DETAIL = "(?:days?|dates?|times?|hours?|months?|years?|ages?|names?|surnames?|address(?:es)?|place|locations?|reasons?|details?|numbers?|amounts?|prices?|[Ww]hich one)";
const NOT_GIVEN: readonly RegExp[] = [
  new RegExp(`\\b${DETAIL} (?:(?:was|were|is|are|has been|have been) )?not told(?=\\s*(?:[.,;:!)\\]]|$))|\\b${DETAIL} (?:wasn't|weren't|isn't|aren't) told(?=\\s*(?:[.,;:!)\\]]|$))`, "giu"),
  /\b(?:I|we) (?:(?:was|were) not|wasn't|weren't) told(?=\s*(?:[.;:!)\]]|$)| (?:which|what|when|where|how (?:much|many|long|old)|the exact)\b)/giu,
  /\b(?:[Hh]e|[Ss]he|[Tt]hey|(?!(?:I|We|You|And|But|So|Then|Or|Just|Still)\b)\p{Lu}[\p{L}'-]+) (?:didn't|did not) say (?:why|where)\b(?![^.!?\n]*\bto (?:anyone|anybody|people|him|her|them|me|us|my|his|their|the|\p{Lu}))/gu,
];

/**
 * FALSE ALARMS, TAKEN OUT BEFORE THE CONDITIONS ARE ASKED (2026-12-31), each as narrow as the sentence that was one:
 *   - I or we not having known, or been sure, until somebody said: "I didn't know for sure until she told us".
 *     Never of anybody else ("Pell can't know until I've told her mum"), never in the present or the future.
 *   - a secret that is a key: "API secret", "GitHub secrets", "env secrets", "secrets manager", "secrets.ts",
 *     "client secret" beside an id, key or token. Never with "from", "to", "of" or "is that" after it.
 */
const NOT_A_CONFIDENCE: readonly RegExp[] = [
  /\b(?:I|[Ww]e) (?:(?:didn't|did not|never) (?:really |quite )?(?:know|knew)(?: (?:it|this|that))?(?: for (?:sure|certain))?|(?:wasn't|weren't|was not|were not) (?:really |quite )?(?:sure|certain)(?: of (?:it|this|that))?) (?:until|till) (?:he|she|they|\p{Lu}[\p{L}'-]+) (?:said|told|mentioned)\b/gu,
  /\b(?:api|github|actions|env|webhook|signing|oauth|aws|ci) secrets?\b(?! (?:from|to|of|is that)\b)(?: (?:keys?|tokens?|gists?)\b)?|\bsecrets? (?:manager|scanning)\b|\bsecrets?\.[a-z]{1,5}\b|\b(?:oauth|api) client secret\b(?! (?:from|to|of|is that)\b)|\bclient secret(?= (?:and|or) (?:the )?(?:client )?(?:id|key|token)\b)|(?<=\bclient (?:id|key|token) (?:and|or) (?:the )?)client secret\b(?! (?:from|to|of|is that)\b)/giu,
];
/**
 * A SURPRISE ONE GOT, not one being kept: "I got a surprise yesterday", "we had a surprise visit from Orla". Only
 * of I or we, and never in a sentence that plans one, names whom it is for, or reveals it after a colon.
 */
const RECEIVED = /\b(?:I|[Ww]e) (?:just )?(?:got|had) (?:quite |such )?a (?:\p{L}+ )?surprise(?: visit from)?\b/gu;
const PLANNED = /:|\b(?:for|plan\p{L}*|book\p{L}*|lined|getting|buying|bought|arrang\p{L}*|organi[sz]\p{L}*|ready|in store|waiting|keep\p{L}*|kept|party|trip|gift|present|birthday)\b/iu;
const received = (sentence: string): string => (PLANNED.test(sentence) ? sentence : sentence.replace(RECEIVED, " "));

/** Curly quotes and odd spaces out, so "don’t" is "don't". */
function plain(text: string): string {
  return text.normalize("NFKC").replace(/[’‘ʼ`´]/gu, "'").replace(/[^\S\n]+/gu, " ");
}

const SENTENCES = /(?<=[.!?]["')\]]?)\s+|\n+/u;
const sentencesOf = (text: string): string[] => text.split(SENTENCES).filter((p) => p.trim().length > 0);

function conditional(sentence: string): boolean {
  if (!ANY.test(sentence)) return false;
  // Looking forward to something isn't a condition ("can't wait to hear it"); to telling someone, it may be.
  const t = sentence.replace(/\bcan(?:'t|not) wait (?:to (?!tell|share|announce|say)|for\b)/giu, "");
  const said = [...NOT_GIVEN, ...NOT_A_CONFIDENCE].reduce((x, re) => x.replace(re, " "), received(t));
  return CONDITIONS.some((re) => re.test(said));
}

/**
 * NOT FOR THE PUBLIC, AND NOTHING MORE (2026-12-31): a closed list. A sentence is personal only when it is one of
 * these bare forms, or a few of them in a row, WITH NOTHING ELSE IN IT: "That's private.", "Not public.",
 * "This is personal, never public.", "Not for public sharing.", "Don't share this publicly." No name, no "from",
 * "with", "yet", "until", "or", "between": any of those beside the words makes a different sentence, and that one is a secret.
 */
const BARE_FORM =
  "(?:(?:(?:it|this|that)(?:'s| is| stays| has to stay| must stay) )?(?:private|personal|sensitive|(?:not|never) public|never to be (?:made )?public|not for (?:public sharing|sharing|public|the public))" +
  "|(?:please )?(?:do not|don't|never) (?:share|mention|repeat|post) (?:it|this|that) (?:publicly|in public|online)|(?:please )?never make (?:it|this|that) public)";
const BARE = new RegExp(`^\\W*${BARE_FORM}(?:(?:, (?:and )?| and | - |: |; )${BARE_FORM})*\\W*$`, "iu");
/** Who knows, who was told, an embargo: said anywhere in a memory, what is private there is kept from somebody. */
const AUDIENCE =
  /\b(?:know|knows|knew|knowing|known|aware|told|tell|tells|telling|hear|hears|heard|find out|finds out|found out|embargo\p{L}*|announc\p{L}*|surprise|secret\p{L}*|confid\p{L}*)\b/iu;

/**
 * IS IT ONLY PERSONAL: not for the public, with no secret in it? True only when every sentence that sounds
 * confided is one of the bare forms (`BARE`), and no sentence of the memory says who knows or was told
 * (`AUDIENCE`). Everything else that sounds confided is a secret: "don't tell Pell", "not public yet", "private,
 * even from Pell", a surprise, and whatever can't be told apart. A card may carry the first kind, with its note
 * (`person-card.ts#NOT_PUBLIC_NOTE`), and never the second. Code is the only gate: no night is asked.
 */
export function notPublicOnly(text: string | null | undefined): boolean {
  if (text === null || text === undefined || text.length === 0) return false;
  const parts = sentencesOf(plain(text));
  const held = parts.filter(conditional);
  if (held.length === 0 || !held.every((s) => BARE.test(s.trim()))) return false;
  return !parts.some((s) => !BARE.test(s.trim()) && AUDIENCE.test(s));
}

/** Does this text say it was told in confidence, or put a condition on who may hear it? Errs toward yes. */
export function soundsConfided(text: string | null | undefined): boolean {
  if (text === null || text === undefined || text.length === 0) return false;
  return sentencesOf(plain(text)).some(conditional);
}

/** Words that say nothing about what a fact is. */
const EMPTY = new Set(
  (
    "a an the and or but nor so if then than that this these those there here it its he she they them him her his hers their theirs i me my mine we us our ours you your yours who whom whose which what when where why how " +
    "is are was were be been being am do does did done doing have has had having will would shall should can could may might must not no yes to of in on at by for from with without about into onto over under up down out off as " +
    "said says say told tell tells asked ask asks know knows knew think thinks want wants wanted like likes liked get gets got go goes going went make makes made take takes took just also only very really quite still again now today " +
    "please mention mentioned repeat repeated share shared secret private quiet keep keeps kept word anything nothing don " +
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
 * many words that, taken as one bag, it would seem to hold any short fact.
 * Where a sentence states the condition, only it and its neighbours count, and
 * two before it when it says nothing itself ("Please keep that to yourself").
 * Where none does (the night judged it, or an earlier version said so), all do.
 */
export function heldWords(text: string): Set<string>[] {
  const parts = sentencesOf(plain(text));
  const pair = (i: number): Set<string> => tellingWords(`${parts[i] ?? ""} ${parts[i + 1] ?? ""}`);
  const stated = parts.flatMap((p, i) => (conditional(p) ? [i] : []));
  if (parts.length <= 2) return [tellingWords(text)];
  if (stated.length === 0) return parts.slice(1).map((_, i) => pair(i));
  const at = new Set<number>();
  for (const i of stated) {
    for (const k of [i - 1, i, ...(tellingWords(parts[i] as string).size <= 2 ? [i - 2] : [])]) if (k >= 0) at.add(Math.min(k, parts.length - 2));
  }
  return [...at].map(pair);
}

interface HeldEntry {
  readonly id: string;
  readonly subjects: ReadonlySet<string>;
  /** Told since the card was last looked at (epoch ms of the telling). */
  readonly at: number;
  readonly words: ReadonlySet<string>;
}

/**
 * EVERY CONFIDENCE A STORE HOLDS, asked of many texts: by word, so a text is
 * compared only with the ones it shares a word with.
 */
export class Confidences {
  private readonly parts: { readonly held: HeldEntry }[] = [];
  private readonly byWord = new Map<string, number[]>();
  readonly all: HeldEntry[] = [];

  add(m: { readonly id: string; readonly text: string; readonly at: number; readonly subjects: ReadonlySet<string> }): void {
    const words = heldWords(m.text);
    const held: HeldEntry = { id: m.id, subjects: m.subjects, at: m.at, words: new Set(words.flatMap((w) => [...w])) };
    this.all.push(held);
    for (const part of words) {
      const k = this.parts.push({ held }) - 1;
      for (const w of part) {
        const list = this.byWord.get(w);
        if (list === undefined) this.byWord.set(w, [k]);
        else list.push(k);
      }
    }
  }

  /**
   * DOES THIS GIVE ONE AWAY? The same thing is often told twice, once with
   * "don't tell anyone" and once without. Yes when half of the words that say
   * anything in `text` are also in one part of the confided one, both being
   * about the same person; when they may not be, 70% of them.
   */
  givesAway(text: ReadonlySet<string>, person: string): boolean {
    if (text.size === 0) return false;
    // A part that shares half the words shares one of any half of them and one more: only those lists start a count.
    const lists = [...text].map((w) => this.byWord.get(w) ?? []).sort((a, b) => a.length - b.length);
    const need = Math.ceil(text.size * 0.5);
    const shared = new Map<number, number>();
    lists.forEach((list, i) => {
      const starts = i <= text.size - need;
      for (const k of list) {
        const n = shared.get(k);
        if (n !== undefined || starts) shared.set(k, (n ?? 0) + 1);
      }
    });
    for (const [k, n] of shared) if (n >= need && n / text.size >= ((this.parts[k] as { held: HeldEntry }).held.subjects.has(person) ? 0.5 : 0.7)) return true;
    return false;
  }
}

// ── a later request that says only "that" ───────────────────────────────────

/** Ways to ask that something be held, the ones above miss included. Read only of a text that says nothing else, so it can be loose. */
const HOLD = new RegExp(
  "\\b(?:privat|secre|hush|embargo|vault|sworn|swore|swear|promis|discre|sensitiv|confiden|off limits|tight-lipped|walls have ears|under (?:your|my|her|his) hat|lips|mum\\b|blab|" +
    "sit on (?:it|that|this)|hold (?:on to |onto )?(?:it|that|this)|k(?:eep|ept|eeping) (?:it|that|this|all|quiet|mum|everything)|stays? (?:between|with|quiet|here|put)|no further|between (?:us|you|ourselves)|" +
    "(?:it|that|this) (?:gets|got|get) (?:back|out|around)|for (?:you|us|me)(?:,? (?:and (?:nobody|no one)|only|alone))|(?:say|said|saying|breathe) nothing|not a (?:word|soul)|forget (?:i|what|that)|strike that|you (?:didn't|never) hear|i never said|(?:n't|not|never) for (?:anyone|anybody|others|everyone|sharing))" +
    "|n't for (?:anyone|anybody|others|everyone)|(?:n't|\\b(?:not|never|nobody|no one|rather|without|please no|no need|hate|dread))\\b(?=[^.!?\\n]*\\b(?:it|that|this|any|what|thing|things|one|talk|chat|conversation)\\b)[^.!?\\n]{0,40}?\\b(?:come|came|comes|coming|get|gets|getting|go|goes|going|bring|hear|heard|repeat\\p{L}*|share|shared|pass|passed|tell|telling|mention\\p{L}*|say|talk|spread|leave|for (?:anyone|anybody|others))\\b",
  "iu",
);
/** What such a request is made of besides the empty words: anything left over says what it is about. */
const HOLDING = new Set(
  (
    "private privately privacy secrecy secretly strict strictly hush embargo embargoed vault swear swore sworn promise promised discreet discreetly discretion sensitive confidence confidential confidentially " +
    "limits tight lipped wall walls ears hat lips sealed mum blab sit hold holding stay stays staying between ourselves further breathe soul forget strike hear heard come came comes coming bring brought pass passed passing " +
    "talk talked talking spread leave leaves leaving rather prefer better please dear sure kindly absolutely completely total totally honestly here there place part bit stuff business matter subject topic conversation chat " +
    "earlier later today tonight yesterday tomorrow morning afternoon evening night day days week weekend month year last next other ago monday tuesday wednesday thursday friday saturday sunday " +
    "january february march april may june july august september october november december first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth thirtieth " +
    "moment session time everything something nothing none all news yourself yourselves myself file record writing written down note notes true okay ok yes thanks thank strongly really quite feels feel felt let lets listen remember remembered mind mine ours yours own agreed agree told tells telling saying till til put around back need along treat onto alone nobody else need hate dread"
  )
    .split(" ")
    .map(stemTerm),
);
/** "What I told you", "the thing she said", "our talk": it speaks of something said before. */
const BACK =
  /\b(?:what|that|which|the (?:thing|things|news|story|bit|part|stuff)|things|everything|anything|all)(?: that)? (?:[\p{L}'-]+ ){1,3}?(?:told|said|shared|mentioned|confided|discussed|talked|spoke|let slip)\b|\b(?:our|that|the) (?:talk|chat|conversation)\b/iu;
/** Says what someone did or would like, and asks for nothing: "Nobody came to the talk.", "She'd rather stay here." */
const TELLS = /^\s*(?:(?:nobody|no one) (?:else )?(?:came|went)\b|(?:he|she|they)(?:'d| would) rather (?:not )?(?:stay|go|come|leave|sit|get|talk)\b(?!.*\b(?:that|this|it)\b))/iu;
/** Any Sunday, to count weekdays from. */
const A_SUNDAY = "2023-01-01";
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/** The days a request points to, `YYYY-MM-DD` inclusive; null when it names none. */
export interface HoldAsk {
  readonly days: { readonly from: string; readonly to: string } | null;
  /** "About Pell", "about her": it means what was told of them, and of nobody else. Null when it names nobody so. */
  readonly about: "name" | "them" | null;
}

/** One with no day in it reaches its own session and the one before, the last days of each: a session may run for weeks. */
export const HOLD_REACH_DAYS = 3;

/**
 * "DON'T REPEAT WHAT I TOLD YOU YESTERDAY": a request to hold something, said
 * without saying what (PEOPLE-2, decision 13). Null for any other text: one
 * that says what it is about is read by its words (`mayCover`). `day` is the day it was said. `confided`: what `soundsConfided` said of the same words, where it's known.
 */
export function holdAsk(text: string, at: { readonly day: string; readonly zone: string }, names: ReadonlySet<string> = new Set(), confided?: boolean): HoldAsk | null {
  if (text.length > 600) return null;
  const t = plain(text);
  // Most say nothing of the kind: known before they are taken apart.
  if (confided === false && !HOLD.test(t)) return null;
  const asks = sentencesOf(t).filter((s) => (conditional(s) || HOLD.test(s)) && !TELLS.test(s));
  if (asks.length === 0) return null;
  // A name inside a sentence says who, and here never what.
  const left = (s: string): number => {
    const named = new Set([...s.matchAll(/(?<=[\p{L}\p{N},;:'"]\s+)\p{Lu}[\p{L}'-]+/gu)].flatMap((m) => m[0].toLowerCase().replace(/'s$/u, "").split("-")));
    return [...tellingWords(s.replace(/'(?:d|m|re|ve|ll|s)\b/giu, ""), new Set([...names, ...named]))].filter((w) => !HOLDING.has(w) && !/^\d+(?:st|nd|rd|th)?$/u.test(w)).length;
  };
  const about = (s: string): boolean => /\babout (?:(?:my|her|his|their|our) )?(?!it\b|that\b|this\b|any\b|what\b|all\b)\p{L}/iu.test(s.replace(/\babout (?:yesterday|last|the other|earlier|today)\b.*/iu, ""));
  // Someone, and nothing else said of them.
  const whom = (s: string): HoldAsk["about"] => (/\b[Aa]bout \p{Lu}/u.test(s) ? "name" : /\babout (?:him|her|them)\b/iu.test(s) ? "them" : null);
  const told = asks.find((s) => BACK.test(s) && !about(s) && left(s) <= 1);
  if (told !== undefined) return { days: daysNamed(told, at), about: null };
  const of = asks.find((s) => about(s) && whom(s) !== null && left(s) === 0);
  if (of !== undefined) return { days: daysNamed(of, at), about: whom(of) };
  if (left(t) > 0 || (about(t) && whom(t) === null)) return null;
  return { days: daysNamed(asks[0] as string, at), about: about(t) ? whom(t) : null };
}

function daysNamed(sentence: string, at: { readonly day: string; readonly zone: string }): HoldAsk["days"] {
  // "Until Friday" says how long, not when it was said.
  const s = sentence.replace(/\b(?:until|till|til|before|after|once|by|for)\b[^,;]*/giu, " ");
  const read = readTimeAsk(s, { now: startOfLocalDay(at.day, at.zone) + 12 * 3_600_000, zone: at.zone });
  if (read?.window != null && read.window.from > addDays(at.day, -60) && read.window.from <= at.day) return { from: read.window.from, to: read.window.to < at.day ? read.window.to : at.day };
  const on = WEEKDAYS.findIndex((d) => new RegExp(`\\b${d}\\b`, "iu").test(s));
  if (on < 0) return null;
  const back = (((daysBetween(A_SUNDAY, at.day) - on) % 7) + 7) % 7;
  const day = addDays(at.day, -(back === 0 ? 7 : back));
  return { from: day, to: day };
}
