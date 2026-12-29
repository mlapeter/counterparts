/**
 * WHAT WORDS SAY ABOUT A PERSON ON A CARD (PEOPLE-2, decisions 16 to 20): is it
 * them who is named, did someone ask to leave them out, have they died, has it
 * ended, is a fact fair to them. Lists, so each errs toward showing less; what
 * they miss is the night's to say (`dream/cards.ts`). No store, no writes.
 */

/** Decision 20, Mike's to decide: may a health fact the owner said directly be on a card? The one place. */
export const HEALTH_SAID_BY_OWNER = false;

const plain = (text: string): string => text.normalize("NFKC").replace(/[’‘ʼ`´]/gu, "'").replace(/[^\S\n]+/gu, " ");
const sentences = (text: string): string[] => plain(text).split(/(?<=[.!?]["')\]]?)\s+|\n+/u).filter((s) => s.trim().length > 0);

// ── who is named ────────────────────────────────────────────────────────────

/** Names that are ordinary words too: only with a capital, and not as a sentence's first word before one of `NOT_A_NAME`. */
const ORDINARY = new Set(
  "will mark may june april august grace hope faith joy rose bill art rob sue drew grant frank pat jack dawn amber ruby olive iris ivy lily daisy penny chase dean earl gene guy harry josh lance miles nick peg ray rich skip sandy summer autumn wade ward hunter mason carter don stew herb basil ginger holly violet cash colt reed christian angel destiny crystal pearl robin jay wren birch ash cliff glen heath brook dale".split(" "),
);
const NOT_A_NAME = /^\s+(?:this|that|these|those|it|its|you|your|we|our|they|their|he|his|she|her|i|my|me|the|a|an|there|any|some|all|be|not|to|of|in|on|for|with|out|up|down)\b/iu;
/** Capitalised words after a name that are not its surname. */
const NOT_SURNAME = /^(?:I|I'(?:m|ll|ve|d)|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|January|February|March|April|May|June|July|August|September|October|November|December|Mr|Mrs|Ms|Dr|God|OK|Ok|TV)$/u;
/** Where the person stands in a marked text. */
const P = "§";


/** The text with each mention of the person as `§`. "Sam Vance" is not our Sam, nor is "will this work" our Will. */
export function markPerson(text: string, names: Iterable<string>): string {
  const own = [...new Set([...names].map((n) => plain(n).trim()).filter((n) => n.length > 0))].sort((a, b) => b.length - a.length);
  if (own.length === 0) return plain(text);
  const words = new Set(own.flatMap((n) => n.toLowerCase().split(/[\s-]+/u)));
  const one = own.map((n) => n.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")).join("|");
  return plain(text).replace(new RegExp(`(?<![\\p{L}\\p{N}])(?:${one})(?:[ -](?:${one}))*(?![\\p{L}\\p{N}])`, "giu"), (m: string, at: number, whole: string) => {
    const after = whole.slice(at + m.length);
    const next = /^ (\p{Lu}[\p{L}'-]*)/u.exec(after)?.[1]?.replace(/'s$/u, "");
    if (next !== undefined && !words.has(next.toLowerCase()) && !NOT_SURNAME.test(next)) return m;
    if (ORDINARY.has(m.toLowerCase())) {
      if (!/^\p{Lu}/u.test(m)) return m;
      if (/(?:^|[.!?\n]["')\]]?\s*|["'(]\s*)$/u.test(whole.slice(0, at)) && NOT_A_NAME.test(after)) return m;
    }
    return P;
  });
}

export const namesPerson = (text: string, names: Iterable<string>): boolean => markPerson(text, names).includes(P);

/** Every way out, back or ending below has one of these: a cheap first look, so most memories are done with it. */
const TURN =
  /\b(?:(?:bring|mention|talk|speak|hear|think|rais|remind|ask|show|tell|separat|divorc|broke|break|split|leav|mov|marriage|wedding|engagement|bur[iy]|lost|los[se]|griev|mourn|estrang|cremat|widow|kill|drown|murder)\p{L}*|rest in peace|keep|forget|enough|no more|limits|die[ds]?|dying|dead|death|deceased|passed|passing|suicide|life|funeral|wake|memorial|obituary|eulogy|ashes|grave\p{L}*|coffin|hospice|grief|make it|made it|save|gone|longer|late|heaven|left|dumped|walked|wants out|ended|over|parted|ex|cut|together|custody|affair|cheated)\b/iu;
export const maySayTurn = (text: string): boolean => TURN.test(text);

const GRAVE =
  /\b(?:di(?:e|es|ed)|dying|dead|deaths?|deceased|fatal(?:ly| \p{L}*(?:crash|accident|illness|fall|stroke|attack))|passed (?:away|on|over|last|this|in|at|yesterday)|(?:his|her|their|'s) passing|funerals?|burials?|bur(?:y|ied|ying)|memorial|obituary|eulogy|ashes|graves?(?:side|yard|stone)?|coffin|hospice|morgue|mortuary|undertaker|coroner|autopsy|suicid\p{L}*|(?:killed|hanged|drowned|(?:was|been|got) shot)|took (?:his|her|their) (?:own )?life|overdos\p{L}*|od'd|cremat\p{L}*|mourn\p{L}*|grie(?:f|v\p{L}*)|widow\p{L}*|bereave\p{L}*|condolences?|heart (?:\p{L}+ )?(?:stopped|gave out|failed)|stopped breathing|switch(?:ed|ing) off the machines?|life support|(?:say|said|saying) goodbye|slipped away|(?:didn't|won't|not going to|not) (?:make it|wake up|come home|coming home|be coming back|coming back)|gone (?:for good|forever|now)|no longer (?:here|with us)|lost (?:him|her|them)|divorc\p{L}*|separat(?:ed|ing|ion)|split(?:ting)? up|br(?:oke|eak|eaking|oken) (?:up|it off)|(?:left|leaving|leaves|dumped|walked out on) (?:me|us|him|her)|mov(?:ed|ing) out|walked out|custody|affair|cheat(?:ed|ing)|estrange\p{L}*|cut (?:off|ties)|no contact|(?:the|her|his) ring off|call(?:ed|ing) (?:it )?off(?: the (?:wedding|engagement|marriage))?|(?:marriage|relationship|engagement|between (?:us|them)|it)(?: is|'s| was) over|back (?:to|at) (?:his|her|their) (?:mother|father|parents|mum|mom|dad)\p{L}*)\b/iu;
/**
 * MAY A CONFIDENCE TELL OF A LOSS, whoever's it is? Wider than `looksLikeLoss`, which hides a card outright: a word
 * anywhere in it, of anyone. Wrong, it holds the card till a night has said; so only asked of what was told in confidence.
 */
export const mayTellOfLoss = (text: string): boolean => GRAVE.test(plain(text));

// ── "don't bring them up again" ─────────────────────────────────────────────

/** What may follow the name when nothing narrows the ask: "don't mention Sam at the party" is about the party. */
const TAIL = "(?=\\s*(?:[.,;:!?)\\u2014-]|$)|\\s+(?:up\\s*(?:[.,;:!?)]|$)|again|any ?more|ever|to me|with me|around me|please|for (?:now|a (?:while|bit|few \\p{L}+)|some time|the moment|the time being)|this (?:week|month|year|morning|evening|weekend)|tonight|tomorrow|right now|now|today|until|till|unless|at all|here|in here|when|while|if|and|because|or|either)\\b)";
const THEM = `(?:(?:the (?:subject|topic) of |anything (?:more )?about |stuff about |things about |all this about )?${P})(?!'s)`;
const RAISE = `(?:bring(?:ing)? (?:${THEM} up(?!\\s+(?:to (?!me\\b)|the|there|here|with(?! (?:me|us)\\b)|on|for (?!now|a |some |the (?:moment|time))))|up ${THEM})|mention(?:ing)? ${THEM}|(?:talk|speak)(?:ing)? (?:to me )?(?:about|of) ${THEM}|ask(?:ing)?(?: me)? about ${THEM}|remind(?:ing)? me (?:of|about) ${THEM}|rais(?:e|ing) ${THEM}|show(?:ing)? me ${THEM}|tell(?:ing)? me about ${THEM})${TAIL}`;
/** The same, whatever follows. */
const RAISE_ANY = `(?:bring(?:ing)? (?:${THEM} up|up ${THEM})|mention(?:ing)? ${THEM}|(?:talk|speak|hear|think)(?:ing)? (?:to (?:me|you) )?(?:about|of) ${THEM}|ask(?:ing)?(?: me)? about ${THEM}|remind(?:ing)? me (?:of|about) ${THEM}|rais(?:e|ing) ${THEM}|show(?:ing)? me ${THEM}|tell(?:ing)? me about ${THEM})`;
/** Where an ask begins: a sentence, a clause, or after "please", "asked me", "I want you". */
const ASK = "(?:^|[,;:\\u2014-]\\s*|\\b(?:please|so|and|but|just|also|again|now|let's|ok|okay|(?:asked|told|wants?|wanted|like|need|needs|beg|begged)(?: me| you| us)?|can you|could you|would you) )";
const NEVER = "(?:don't|do not|dont|never|not to|never to|to not|to stop|to never|not|stop|quit|no need to|please stop|try not to)";
const UNWILLING = "(?:(?:don't|do not|doesn't|does not|didn't|never|no longer) (?:want|wish|like|care|need|wanna)(?: to)?|(?:can't|cannot|can not)(?: bear to| face)?|'d rather not|would rather not|(?:'m|am|is|'s) (?:done|finished|tired of|sick of|through|not ready to)(?: with)?)";
const LEAVE_OUT: readonly string[] = [
  `${ASK}${NEVER} (?:ever |even |keep |start |go |always )?${RAISE}`,
  `${ASK}(?:leave|leaving|keep|keeping) ${THEM} out(?:\\s*(?:[.,;:!?)]|$)|\\s+(?:please|from now on|now|for now|entirely|completely|altogether)\\b| of (?:it|this|that|things|our|these|here|the conversation|your)\\b)`,
  `(?<!(?:n't|not|never|to) )(?:^|[,;:\\u2014-]\\s*|\\b(?:please|just|so|and|let's) )forget (?:all )?(?:about )?${THEM}(?=\\s*(?:[.;:!?)\\u2014-]|,(?! (?:and |just )?(?:ask|call|try|use|go|get|take|let's|we'll|I'll))|$)|\\s+(?:now|please|entirely|completely|for good|altogether)\\b)(?![^.!?]*\\binstead\\b)`,
  `${P} is (?:now )?(?:off[- ]limits|not up for discussion|a closed subject)`,
  `\\b(?:hurts|stings|upsets me|breaks my heart|kills me|(?:is|'s) (?:too )?(?:hard|painful|much))(?: for me)? (?:when(?:ever)? you|if you|to(?: hear(?: you)?)?|hearing you) ${RAISE_ANY}`,
  `\\b(?:no more (?:about|of)|enough (?:about|of)) ${THEM}${TAIL}`,
];

/** Did someone ask that this person not be brought up? `owners`: the owner's own names, for a memory told of them. */
export function asksToLeaveOut(text: string, names: Iterable<string>, owners: Iterable<string> = []): boolean {
  return leaveOutIn(theyAre(markPerson(text, names)), owners) !== null;
}

/** The sentence that asks for it, in a marked text; null when none does. */
function leaveOutIn(marked: string, owners: Iterable<string>): string | null {
  if (!marked.includes(P)) return null;
  const who = [...owners].filter((o) => o.length > 1).map((o) => o.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"));
  const me = `(?:\\bI|\\b(?:the (?:owner|user|human)|${["they", ...who].join("|")}))`;
  const all = [...LEAVE_OUT, `${me}(?: (?:really|just|honestly|simply))? ?${UNWILLING} (?:to )?(?:(?:hear|think|talk|speak|talking|hearing|thinking|speaking|be asked|be reminded)(?: any ?more)?(?: to you)? (?:about|of) ${THEM}${TAIL}|${THEM} (?:brought up|mentioned))`];
  return sentences(marked).find((s) => s.includes(P) && all.some((re) => new RegExp(re, "iu").test(s))) ?? null;
}

// ── who, when it isn't by name ──────────────────────────────────────────────

/** Who a message may be about without saying the name: what they are to the owner, and what was said just before in that conversation. */
export interface Whom {
  readonly names: Iterable<string>;
  readonly role?: string | null;
  readonly owners?: Iterable<string>;
  readonly before?: string | null;
}
const KIN: Readonly<Record<string, string>> = {
  child: "sons?|daughters?|boys?|girls?|child|children|kids?|baby|toddler|little one|youngest|eldest|oldest|firstborn|twins?",
  partner: "wife|husband|partner|girlfriend|boyfriend|spouse|fianc[ée]e?",
  "former-partner": "ex(?:-(?:wife|husband|partner|girlfriend|boyfriend))?",
  parent: "(?:step)?(?:mother|father|mom|mum|dad)|mam|mamma|mama|papa|daddy|parents?",
  sibling: "brothers?|sisters?|bro|sis|twin",
  grandparent: "grand(?:mother|father|ma|pa|dad|mum|mom|parents?)|nan|nana|gran|granny",
  grandchild: "grand(?:son|daughter|child|children|kids?)",
  relative: "aunt|auntie|uncle|cousin|niece|nephew",
  friend: "friend",
  colleague: "colleague|co-?worker",
  neighbour: "neighbou?r",
};
const ANY_KIN = [...new Set(Object.values(KIN))].join("|");
/** Does a fact speak of a relative without a name: "Drives her son to the pool"? */
export const namesKin = (text: string): boolean => new RegExp(`\\b(?:his|her|their|the|a) (?:\\p{L}+ )?(?:${ANY_KIN})\\b`, "iu").test(plain(text));
const LOSS_NOUN = "death|passing|loss|funeral|burial|wake|memorial|obituary|eulogy|ashes|grave|gravestone|suicide|coffin";
/** Words that open a sentence with a capital and are nobody's name. */
const NOBODY = "(?:I|He|She|It|We|You|They|The|My|Our|His|Her|Their|Its|This|That|These|Those|A|An|And|But|So|Then|When|Since|After|Before|If|Now|Just|Today|Yesterday|Tonight|Last|What|Who|How|Why|Everyone|Everything|Nobody|Someone|Somebody|Still|Also|Because|Only|No|Yes|Oh|God|There|Here|As|At|In|On|For|To|Of|With|Not|Never|(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day|January|February|March|April|May|June|July|August|September|October|November|December|Christmas|Easter)";
const NAME = `(?!${NOBODY}\\b)\\p{Lu}[\\p{L}-]+`;

const SPOKEN_OF = /\b(?:he|she|him|her|his|they|them|their)\b/iu;
/** "Him", "her" and "them" as the person, where they were named in that sentence or the one before. */
function theyAre(marked: string): string {
  let near = false;
  return sentences(marked)
    .map((s) => {
      const at = s.indexOf(P);
      const out = near ? s.replace(/\b(?:him|them)\b|\bher\b(?=\s*(?:[.,;:!?)]|$)|\s+(?:up|out|again|any ?more|to me|for|to(?:day|night)|now|please|this)\b)/giu, P) : at < 0 ? s : s.slice(0, at + 1) + s.slice(at + 1).replace(/\b(?:him|them)\b/giu, P);
      near = at >= 0;
      return out;
    })
    .join(" ");
}

/** What a parent or grandparent is called with nothing before it. */
const BARE: Readonly<Record<string, string>> = { parent: "Dad|Daddy|Mum|Mom|Mam|Mamma|Mama|Papa|Mother|Father", grandparent: "Gran|Granny|Nan|Nana|Grandma|Grandpa|Grandad|Granddad|Grandmother|Grandfather" };
const bareKin = (words: string): RegExp => new RegExp(`(?<![\\p{L}]|(?:'s|\\b(?:his|her|their|your|the|a|an|my|our|step)) (?:(?:old|late|own|poor|dear|other|elderly|real|birth) )?)(?:${words})(?![\\p{L}]|-in-law)`, "giu");
/** The text with the person as `§`: by name, as "my son" when that is who they are and no other name follows, or as "he" when they were just spoken of. */
/** The owner, as a note of an AI says it. */
const OWNER_SAID = ["the owner's", "the user's", "the human's"];
function markWhom(text: string, whom: Whom): string {
  let t = markPerson(text, whom.names).replace(new RegExp(`(?<![\\p{L}'])(?:the|my|our) late ${P}`, "giu"), `${P} has died`);
  const kin = whom.role === null || whom.role === undefined ? undefined : KIN[whom.role];
  if (kin !== undefined) {
    const owners = [...(whom.owners ?? [])].filter((o) => o.length > 1).map((o) => `${o.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}'s`);
    const mine = ["my", "our", "their", ...OWNER_SAID, ...owners].join("|");
    // "My late father": the death is in how they are called. "His" is the owner's only where the owner is named.
    const own = owners.some((o) => t.toLowerCase().includes(o.slice(0, -2).toLowerCase())) ? "|his|her" : "";
    t = t.replace(new RegExp(`(?<![\\p{L}'])(?:${mine}${own}) late (?:${kin})(?![\\p{L}]|-in-law)`, "giu"), `${P} has died`);
    t = t.replace(new RegExp(`(?<![\\p{L}'])(?:${mine}) (?:(?!\\p{L}+'s )(?!${ANY_KIN})[\\p{L}-]+ ){0,2}(?:${kin})(?![\\p{L}]|-in-law|'s (?!${LOSS_NOUN}))(,? §)?`, "giu"), (m: string, own: string | undefined, at: number, whole: string) =>
      own === undefined && new RegExp(`^,? ${NAME}`, "u").test(whole.slice(at + m.length)) ? m : P,
    );
  }
  // "Dad died" is mine; "his dad", "Rurik's old Dad" are somebody else's. "The night Dad died" is mine again: only a word for the dad himself may stand between.
  const bare = BARE[whom.role ?? ""];
  if (bare !== undefined) t = t.replace(bareKin(bare), P);
  const before = whom.before ?? "";
  if (!t.includes(P) && before.length > 0 && SPOKEN_OF.test(t) && markPerson(before, whom.names).includes(P)) t = `${P}. ${t.replace(/\b(?:he|she|him)\b/giu, P)}`;
  return t;
}

/** For how long an ask to leave someone out holds, in ms; null when it says no end. */
const HOUR = 3_600_000;
const LASTS: readonly (readonly [RegExp, number | null])[] = [
  [/\buntil (?:I|we) (?:say|tell|ask|bring)|until further notice/iu, null],
  // "Until I'm ready", "until after the funeral": the owner says when. Until a day is a day.
  [/\b(?:until|till|'til) (?!(?:the weekend|next week|the end of the week|tomorrow|tonight|\p{L}+day)\b)/iu, null],
  [/\b(?:until|till|'til) next week\b/iu, 14 * 24 * HOUR],
  [/\btomorrow\b/iu, 42 * HOUR],
  [/\b(?:tonight|today|this (?:morning|afternoon|evening))\b/iu, 18 * HOUR],
  [/\b(?:right now|at the moment|this week(?:end)?|(?:a )?few days|(?:until|till|'til) (?:the weekend|the end of the week|\p{L}+day))\b/iu, 7 * 24 * HOUR],
  [/\b(?:for now|for a (?:while|bit)|for some time|for the (?:moment|time being)|(?:a )?few weeks|this month|not yet)\b/iu, 30 * 24 * HOUR],
];

const KIN_SAID = new Map(Object.entries(KIN).map(([role, words]) => [role, new RegExp(`\\b(?:${words})\\b`, "iu")]));
/** Nobody's relation: what code, trees and companies call their own. "The child process exited", "our parent company". */
const THINGS_KIN =
  "process(?:es)?|procs?|pids?|nodes?|elements?|components?|class(?:es)?|tables?|rows?|columns?|records?|entr(?:y|ies)|branch(?:es)?|windows?|pages?|tasks?|issues?|tickets?|threads?|agents?|sessions?|spans?|scopes?|containers?|workflows?|jobs?|themes?|modules?|selectors?|widgets?|views?|frames?|director(?:y|ies)|folders?|files?|paths?|repos?|commits?|compan(?:y|ies)|organi[sz]ations?|programs?|programmes?|keys?|ids?|types?|objects?|items?|blocks?|tags?|categor(?:y|ies)|accounts?|lists?|arrays?|routes?|templates?|packages?|pipelines?|requests?|events?|functions?|tests?|apps?|prs?|menus?|monitors?|models?|servers?|clients?|sites?|versions?|links?|ones?";
/** After "the" these are as likely a thing's, "the child exited", "the oldest", unless there is a "he" or a "she" too. */
const MAYBE_THINGS = "child|children|parents?|twins?|partner|youngest|eldest|oldest|firstborn";
/**
 * Does this speak of one the owner calls that, without saying who: "my cousin", "our youngest", "the kids", "Mum"? Not
 * "my son Bram", who is Bram, nor "the child process". `owners`: the words of the owner's name, for a note of mine.
 */
export function saysRole(text: string, role: string, owners: Iterable<string> = []): boolean {
  const kin = KIN[role];
  if (kin === undefined) return false;
  const t = plain(text);
  const own = [...owners].filter((o) => o.length > 1).map((o) => o.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"));
  const mine = ["my", "our", "their", ...OWNER_SAID, ...own.map((o) => `${o}'s`), ...(own.some((o) => new RegExp(`\\b${o}\\b`, "iu").test(t)) || /\bthe (?:owner|user|human)\b/iu.test(t) ? ["his", "her"] : [])].join("|");
  const who = (words: string): string => `(?:${words})(?![\\p{L}]|-| (?:${THINGS_KIN})\\b)`;
  const said = [
    `(?<![\\p{L}'])(?:${mine}) (?:(?!\\p{L}+'s )(?!${ANY_KIN})[\\p{L}-]+ ){0,2}${who(kin)}`,
    `(?<![\\p{L}'])the (?:(?:other|little|younger|older|poor) )?${/\b(?:he|she|him|her|his)\b/iu.test(t) ? "" : `(?!(?:${MAYBE_THINGS})\\b)`}${who(kin)}`,
    `(?<![\\p{L}-])${who(kin)} of (?:mine|ours)\\b`,
  ].flatMap((re) => [...t.matchAll(new RegExp(re, "giu"))]);
  if (said.some((m) => !new RegExp(`^,? ${NAME}`, "u").test(t.slice(m.index + m[0].length)))) return true;
  const bare = BARE[role];
  return bare !== undefined && bareKin(bare).test(t);
}
const OF_US = /divorc|separat|marriage|wedding|engagement|relationship|broke|break|split/iu;
/** A name nobody here has: "Bjorn was ill; he died". Not where a sentence only opens with a capital, nor a place, nor one that comes after the "he". */
const OPENS_AS_NAME = /^(?:'s|,? (?:is|was|has|had|and|left|took|went|won't|didn't|isn't|wasn't|\p{Ll}+ed|died)\b)/u;
const IN_A_PLACE = /\b(?:in|at|from|to|near|on|by|of|the|over|through|outside|around)(?: \p{Lu}[\p{L}'-]*)* $/iu;
export const saysHe = (text: string): boolean => SPOKEN_OF.test(plain(text));
export function namesStranger(text: string): boolean {
  const t = plain(text);
  return namesIn(t, SPOKEN_OF.exec(t)?.index ?? Infinity);
}
/** `opens`: what follows a capital that opens a sentence, for it to be a name. */
function namesIn(t: string, he: number, opens = OPENS_AS_NAME): boolean {
  return [...t.matchAll(new RegExp(`(?<![\\p{L}'-])${NAME}`, "gu"))].some((m) => {
    if (m.index > he || new RegExp(`^(?:${LOSS_NOUN})s?$`, "iu").test(m[0])) return false;
    const before = t.slice(0, m.index);
    return /(?:^|[.!?\n:]["')\]]?\s*|["'(]\s*)$/u.test(before) ? opens.test(t.slice(m.index + m[0].length)) : !IN_A_PLACE.test(before);
  });
}
/** Every way of a loss or a request that is looked for below has one of these in it. A new one there needs its word here (`card-losses.test.ts` checks). */
const MAY_SAY =
  /\b(?:di(?:e|es|ed)|dying|dead|death|deceased|killed|suicide|murdered|drowned|life|funeral|bur(?:y|ied|ial)|cremat\p{L}*|ashes|memorial|obituar\p{L}*|eulog\p{L}*|grave\p{L}*|coffin|hospice|make it|made it|sav(?:e|ed)|no longer|heaven|peace|widow\p{L}*|mourn\p{L}*|griev\p{L}*|grief|pass(?:ed|es|ing)|gone|hanged|wake|loss|lost|losing|los[et]|late|slipped away|br(?:oke|oken|eak|eaking|eaks)|split\p{L}*|separat\p{L}*|divorc\p{L}*|end(?:ed|ing|s)?|over|parted|left (?:me|us|him|her|them|\p{Lu}\p{L}+)|dumped|together|couple|item|ex|terms|estranged|disowned|cut|(?:mov|walk)(?:ed|ing) out|wants out|marriage|married|relationship|engagement|wedding|annul\p{L}*|custody|affair|cheat\p{L}*|someone else|finish(?:ed|ing)?|call(?:ed|ing)? \p{L}+ off|call(?:ed|ing) off|bring(?:ing)?|brought|mention(?:ed|ing)?|talk(?:ing)?|speak(?:ing)?|spoken|hear(?:ing)?|think(?:ing)?|ask(?:ing)?|remind(?:ed|ing)?|rais(?:e|ing)|show(?:ing)?|tell(?:ing)?|forget|leave|leaving|keep(?:ing)?|limits|subject|discussion|hurts|stings|upsets|hard|painful|much|enough|no more)\b/iu;
export const hasSuchWord = (text: string): boolean => MAY_SAY.test(plain(text));
/**
 * SAID OF NOBODY BY NAME, does it read as a loss, or as an ask not to speak of someone, if it is of this person: "he
 * died on Sunday", "the funeral is on Friday"? A guess of who: it holds them for a night to read, and says nothing of them.
 */
export function maySayOf(text: string, name: string, whom: Omit<Whom, "before">): "loss" | "ask" | null {
  // None of the words either has: most notes, and this is asked while somebody waits.
  if (!hasSuchWord(text)) return null;
  // With no "he" in it, "the deadline passed on Monday" is of no one.
  const then = `${name}. ${SPOKEN_OF.test(text) ? text : text.replace(/\bpassed (?!away\b)/giu, " ")}`;
  if (looksLikeLoss(text, { ...whom, before: name }) !== null || looksLikeLoss(then, whom) !== null) return "loss";
  return wayOut(text, { ...whom, before: name })?.out === true || wayOut(then, whom)?.out === true ? "ask" : null;
}

/** Could this be about them at all? The cheap look, before `wayOut` and `looksLikeLoss`. */
export const mayMean = (text: string, whom: Whom): boolean => mayMeanIn(text)(whom);
/** The same of one text for many people: read once, not once for each. */
export function mayMeanIn(text: string): (whom: Whom) => boolean {
  const fold = (t: string): string => t.toLowerCase().normalize("NFKC");
  const low = fold(text);
  const kin = new Map<string, boolean>();
  const says = (role: string): boolean => {
    const known = kin.get(role) ?? (KIN_SAID.get(role)?.test(text) === true || (role === "partner" && OF_US.test(text)));
    kin.set(role, known);
    return known;
  };
  let he: boolean | undefined;
  let was: { readonly said: string; readonly low: string } | null = null;
  return (whom) => {
    const has = (t: string): boolean => {
      for (const n of whom.names) if (t.includes(n.toLowerCase())) return true;
      return false;
    };
    if (has(low) || (whom.role != null && says(whom.role))) return true;
    if (whom.before == null || !(he ??= SPOKEN_OF.test(text))) return false;
    if (was?.said !== whom.before) was = { said: whom.before, low: fold(whom.before) };
    return has(was.low);
  };
}

/** Said for good, whatever else is in the sentence: "don't bring him up again, today was awful". */
const FOR_GOOD = /\b(?:again|ever|never|any ?more|at all)\b/iu;
/** A day told of, not a day asked for: "today was awful", "after tonight". */
const DAY_TOLD = /\b(?:(?:after|since|because of|given|about|like) (?:today|tonight|this (?:morning|afternoon|evening|week(?:end)?|month))|(?:today|tonight|this (?:morning|afternoon|evening|week(?:end)?|month))(?:'s\b| (?:was|is|were|has|had|went|felt|hurt|broke|did|just|really|nearly|almost)\b))/giu;
/** For how long one sentence that asks holds, in ms; null for good. When in doubt, for good: a word lifts it. */
const askLasts = (ask: string): number | null => (FOR_GOOD.test(ask) ? null : (LASTS.find(([re]) => re.test(ask.replace(DAY_TOLD, " ")))?.[1] ?? null));
/** The same for an ask only the night could read: as long as its own sentences about them say, the longest. */
export function leaveLasts(text: string, whom: Whom): number | null {
  const lasts = sentences(theyAre(markWhom(text, whom))).filter((s) => s.includes(P)).map(askLasts);
  return lasts.length === 0 || lasts.includes(null) ? null : Math.max(...(lasts as number[]));
}

const LIFTS = new RegExp(
  `(?:\\b(?:you|we)(?:'re|'d)? (?:both )?(?:can|could|may)|\\bI(?:'m|'d|'ve| am| can| could| want| would)|\\b(?:it's|it is|that's) (?:fine|ok|okay|alright|all right|good)|\\b(?:let's|go ahead|feel free|happy|glad|ready|free|fine|okay)|(?:^|[,;] ?)(?:please |do |ok |yes,? )*(?=(?:bring|mention|talk|ask)\\b[^.!?]*\\b(?:again|now)\\b))[^.!?]{0,40}\\b${RAISE_ANY}(?![^.!?]*\\b(?:with|to) (?!(?:you|me)\\b))`,
  "iu",
);

/** Does this ask that the person be left out, or let them be spoken of again? `lasts`: how long, in ms; null for good. */
export function wayOut(text: string, whom: Whom): { readonly out: boolean; readonly lasts: number | null } | null {
  const marked = theyAre(markWhom(text, whom));
  if (!marked.includes(P)) return null;
  const ask = leaveOutIn(marked, whom.owners ?? []);
  if (ask !== null) return { out: true, lasts: askLasts(ask) };
  // Said to me, by the owner: "Mum may ask about Kitto" and "I want to talk about Kitto with my doctor" lift nothing.
  const back = sentences(marked).some((s) => s.includes(P) && !/\b(?:not|never|no|stop|rather|without)\b|n't\b/iu.test(s) && LIFTS.test(s));
  return back || saysTogetherAgain(marked, [P]) ? { out: false, lasts: null } : null;
}

// ── endings ─────────────────────────────────────────────────────────────────

const DIED: readonly RegExp[] = [
  new RegExp(`${P}(?!'s \\p{L}+)(?: \\p{L}+ly| just| has| had| have| is| was| 's|'s| suddenly| finally| then| also| peacefully){0,3} (?:died|dead|passed away|passed on|passed(?= (?:last|this|in|on|yesterday|at))|been killed|killed (?:in|by)|gone forever|no longer with us|buried|cremated)\\b(?! (?:laughing|of laughter|of embarrassment|tired|on me|down|set|serious|at the (?:table|screen)|in the game))`, "iu"),
  new RegExp(`\\b(?:death|passing|loss|funeral|burial|wake|memorial|obituary|eulogy|ashes|grave) (?:of|for) ${P}(?!'s)`, "iu"),
  new RegExp(`${P}'s (?:death|passing|funeral|burial|wake|memorial|obituary|eulogy|ashes|grave|gravestone)\\b`, "iu"),
  new RegExp(`\\b(?:we|I) (?:have |'ve |had )?(?:lost|buried) ${P}(?!'s)(?=\\s*(?:[.,;!?]|$)|\\s+(?:last|this|in (?:the (?:spring|summer|autumn|fall|winter)|\\w+ary|march|april|may|june|july|august|\\w+ber|\\d)|to (?:cancer|\\p{L}+ disease)|yesterday|today|on))`, "iu"),
  new RegExp(`\\b(?:since|after|before|when) ${P} (?:died|passed)\\b`, "iu"),
];
const ALMOST = /\b(?:nearly|almost|could have|might have|would have|thought|dreamed|dreamt|if|character|in the (?:book|film|movie|show|game|story|play)|goldfish|phone|battery|laptop)\b/iu;

/** Does this say the person has died? */
export function saysDied(text: string, names: Iterable<string>): boolean {
  const marked = markPerson(text, names);
  return marked.includes(P) && sentences(marked).some((s) => s.includes(P) && !ALMOST.test(s) && DIED.some((re) => re.test(s)));
}

const PAIR = `(?:\\bwe|\\b(?:me|I) and ${P}|${P} and (?:I|me))`;
const HAVE = "(?:'ve| have| had| are|'re| were| just| finally| both| officially| recently| already| also| got| have decided to| decided to| agreed to)*";
const ENDED: readonly string[] = [
  `${PAIR}${HAVE} (?:(?:broke up|broken up|break up|breaking up)(?!\\p{L})|(?:split|splitting) up(?! (?:the|into|our|for|on|by))|separat(?:ed|ing)|(?:got|getting|get) (?:a )?divorced?|divorc(?:ed|ing)|split(?=\\s*(?:[.,;!?]|$)| (?:last|in|this))|called it off|ended (?:it|things)|parted ways|(?:n't|not|no longer) (?:be )?(?:together|a couple|married|an item)(?: any ?more)?|over(?=\\s*(?:[.,;!?]|$)))`,
  `${PAIR}(?:'re|n't|\\saren't|\\sweren't)? (?:aren't|not) (?:together|a couple|an item)`,
  `${P}(?: has| had|'s)?(?: just| finally)? (?:left|dumped) me(?=\\s*(?:[.,;!?]|$)| (?:for (?!(?:dinner|lunch|dead|a (?:minute|while|bit)))|after|last|this|yesterday|today|and|in (?:the (?:spring|summer|autumn|fall|winter)|\\p{L}+ary|march|april|may|june|july|august|\\p{L}+ber|\\d)))`,
  `\\bI(?: have|'ve)?(?: just| finally)? (?:left|dumped|divorced) ${P}(?!'s)(?=\\s*(?:[.,;!?]|$)| (?:last|this|in|yesterday|and|for good|after)\\b)`,
  `\\b(?:broke up|broken up|breaking up|split up|ended (?:it|things)|separated|divorced) (?:with|from) (?:${P}(?!'s)|me)\\b`,
  `\\b(?:broke up|broken up|breaking up|split up|ended (?:it|things)|separated|divorced) (?:with|from) ${P}`,
  `${P} divorced me\\b|\\b(?:my|our) (?:divorce|separation|break-?up) (?:from|with) ${P}|\\b(?:divorce|separation|break-?up) (?:from|with) ${P}`,
  `${P} (?:is|was|'s) (?:now )?my ex\\b|\\bmy ex(?:[- ](?:wife|husband|partner|girlfriend|boyfriend))?,? ${P}`,
  `${PAIR}${HAVE} (?:don't|do not|no longer|haven't|have not|aren't|stopped) (?:speak(?:ing)?|talk(?:ing)?|spoken|on speaking terms)(?: (?:any ?more|in years|since))`,
  `\\bestranged from ${P}|${P} and I are estranged|\\bcut (?:off )?(?:all )?(?:contact|ties) with ${P}|\\bcut ${P} (?:off|out of my life)`,
];

/** Does the owner say it is over with this person: a break-up, a divorce, an estrangement? "We" needs their name there or in the sentence before. */
export function saysEnded(text: string, names: Iterable<string>): boolean {
  const parts = sentences(markPerson(text, names));
  return parts.some((s, i) => (s.includes(P) || parts[i - 1]?.includes(P) === true) && !/\b(?:nearly|almost|dreamed|dreamt|if|might|afraid)\b/iu.test(s) && ENDED.some((re) => new RegExp(re, "iu").test(s)));
}

/** Said of nobody's death. */
const NO_DEATH =
  /\b(?:dead[ -](?:tired|set|serious|ends?|line|on|easy|quiet|weight|to me)|dying(?:-| to\b| of (?:laughter|boredom|curiosity|hunger|thirst))|died (?:laughing|of (?:laughter|embarrassment|boredom))|(?:nearly|almost) (?:died|killed)|(?:scared|bored|tickled|worked|starved|frozen) to death|(?<!\b(?:on|in|with|by|under|near|from|inside|behind) (?:his|her|the|a|my|their|our|that) (?:\p{L}+ )?)(?:phone|battery|laptop|engine|car|van|bike|wi-?fi|signal|line|plant|plants|goldfish|fish)(?: has| had| just| is| was|'s)* (?:died|dead|dying|gone)|(?:to|at) (?:a|any|every|each|another|many|all) (?:\p{L}+ )?(?:funeral|wake|burial|memorial)s?|funerals|life(?:'s)? (?:is|was|goes|story|jacket)|time of (?:his|her|their|my) life)\b/giu;
const DEATH_VERB = "(?:died|dies|dead|deceased|dying|passed|killed|murdered|drowned|gone|buried|cremated|didn't make it|did not make it|took (?:his|her|their) own life|hanged)";
const DEATH = new RegExp(
  `\\b(?:die[ds]?|dying|dead|death|deceased|killed|suicide|murdered|drowned|(?:took|taken|taking|ended|ending) (?:his|her|their)(?: own)? life|funeral|burial|buried|cremat\\p{L}+|ashes|memorial|obituar\\p{L}+|eulog\\p{L}+|grave(?:side|stone|yard)?|coffin|hospice|life support|(?:did not|didn't|won't|will not) make it|(?:couldn't|could not) (?:save|be saved)|no longer with us|in heaven|rest in peace|widow\\p{L}*|mourn\\p{L}*|griev\\p{L}*|grief|(?:lost|losing|lose) (?:${P}|him|her)(?! (?:in the (?:crowd|dark|shop|store|park|game)|at (?:chess|cards)))|passed(?= (?:away|on|last|this|in|at|peacefully|suddenly|quietly|yesterday|today|after)\\b|\\s*[.,;!?]|$))(?![\\p{L}])|(?:${P}|\\b(?:he|she))(?:'s| is| was)(?: \\p{L}+ly| just| really)? gone(?! (?:to|for|on|into|off|back|home|out|\\p{L}+ing)\\b)`,
  "iu",
);
const AUX = "(?: \\p{L}+ly| just| has| had| have| is| was| were|'s| finally| then| also)*";
/** What dies at a desk, or is killed there. Things only: a word that may be a person isn't here. */
const THING =
  "(?:process(?:es)?|builds?|sessions?|scripts?|jobs?|tabs?|codes?|links?|branch(?:es)?|threads?|locks?|locals?|servers?|databases?|dbs?|terminals?|apps?|daemons?|connections?|deploys?|deployments?|containers?|tests?|tasks?|loops?|queries|query|ports?|features?|requests?|pipelines?|workflows?|watchers?|watchdogs?|shells?|windows?|browsers?|simulators?|caches?|queues?|letters?|imports?|functions?|files?|flags?|urls?|endpoints?|tunnels?|sockets?|timers?|crons?|hooks?|cursors?|screens?|batter(?:y|ies)|laptops?|phones?|engines?|routers?|wi-?fi|signal|projects?|ideas?|plans?|deals?|jokes?|lights?|time|hours?|afternoons?)";
/**
 * THINGS DIE TOO, all day at a desk: "killed the process", "dead code", "the
 * build died". Taken out only of a sentence with nobody in it: not the person,
 * no "he" or "my son" (`nobodyIn`). When unsure, the card hides for a day.
 */
const THINGS = new RegExp(
  [
    `\\bkill(?:s|ed|ing)? (?:off )?(?:(?:the|a|an|that|this|these|those|its|all|both|some|every|each|any|two|three|\\d+|my|our|your) )*(?:[\\p{L}\\d_-]+ ){0,2}${THING}(?![\\p{L}])`,
    `\\bdead[ -]${THING}(?![\\p{L}])`,
    `(?<![\\p{L}])${THING}(?: \\d+)?(?:${AUX} (?:died|dies|dead|dying|gone)| (?:was|were|is|are|got|gets|has been|had been|have been|being)(?: \\p{L}+ly| just| also)? killed)(?![\\p{L}])`,
  ].join("|"),
  "giu",
);
const ANYBODY = new RegExp(`${P}|\\b(?:he|she|him|her|his|hers|they|them|their|we|us|who|${ANY_KIN})\\b`, "iu");
const withoutThings = (s: string): string => (ANYBODY.test(s) ? s : s.replace(THINGS, " "));
/** Somebody else's loss, named as theirs: taken out before looking. */
const OTHERS = new RegExp(
  [
    // Not "Kitto and Odalind died": both did.
    `(?<![\\p{L}])(?<!(?:^|[.!?;,:"(\n]\\s*|\\b(?:both|that|when|after|since|before|because|as) )${P},? and )${NAME}(?: and ${NAME})?,?${AUX} ${DEATH_VERB}`,
    `(?<![\\p{L}])${NAME}'s (?:${LOSS_NOUN})`,
    `\\b(?:${LOSS_NOUN}) (?:of|for) (?:${NAME}|(?:my|our|his|her|their) \\p{L}+)`,
    `\\b(?:lost|buried|losing) (?:${NAME}|(?:my|our|his|their|her (?!(?:on|in|at|last|this|yesterday|today|tonight|beside|next|with|by|under|near|there|and|before|after|to|too|the|a|an|so|when|while|from|for|during|again|all|already|early|just|way|because|only)\\b)) ?(?!${P})\\p{L}+)`,
    `(?:\\b(?:[Mm]y|[Oo]ur|[Hh]is|[Hh]er|[Tt]heir|[Tt]he|[Aa])|${P}'s) (?:\\p{L}+ )?(?:${ANY_KIN}|dog|cat|horse|bird|hamster|rabbit)(?:'s (?:${LOSS_NOUN})|${AUX} ${DEATH_VERB})`,
  ].join("|"),
  "gu",
);

/** Is the person in this sentence, or in one beside it that names nobody else? */
const beside = (parts: readonly string[], i: number): boolean =>
  (parts[i] as string).includes(P) || ((parts[i - 1]?.includes(P) === true || parts[i + 1]?.includes(P) === true) && !new RegExp(`(?<![\\p{L}])${NAME}`, "u").test(parts[i] as string));

const APART = "(?:divorc\\p{L}+|separat(?:ed|ing|ion)(?! (?:the|his|her|its|our|their|them|out|by|into))|broke up|broken up|break(?:ing)?[- ]?up(?! (?:the|for|into))|split(?:ting)? up(?! (?:the|into|our|for|on|by))|annul\\p{L}+|custody)(?![\\p{L}])";
const PARTED: readonly RegExp[] = [
  /\bmoved out(?! of the (?:way|road))\b|\bmoving out\b|\bwalked out\b|\bwants out\b|\b(?:left|leaving|leave) (?:me|us)(?! (?:a|an|the|some|in|with|at|to|his|her|out)\b)/iu,
  /\b(?:marriage|relationship|engagement|wedding)\b[^.!?]{0,40}\b(?:over|end(?:ed|ing|s)?|finished|failed|dead|off|cancel\p{L}+|falling apart|fell apart)\b|\bcall(?:ed|ing) off (?:the|our) (?:wedding|engagement|marriage)/iu,
  /\b(?:it's|it is|we're|we are|things are) (?:all |really )?over\b(?! (?:the|there|here|at|by))|\bover between\b|\b(?:end(?:ed|ing)?|finish(?:ed|ing)?) (?:it|things) (?:with|between)\b|\b(?:affair|cheat(?:ed|ing) on me|seeing someone else|parted ways|no longer together|not together any ?more)\b/iu,
];

/**
 * DOES THIS LOOK LIKE A LOSS (decision 22): a death, or an ending? Wide on
 * purpose. No list has every way of saying it, so any such word beside the
 * person counts, by name, as "my son", or as "he"; what is plainly somebody
 * else's is let go. Wrong, it hides one card until the night, which can say so.
 */
export function looksLikeLoss(text: string, whom: Whom, but: "death" | null = null): "died" | "ended" | null {
  // Taken back, only the denial is set aside: a mistake is owned to beside a real death as well, and that hides.
  const marked = takesBack(text, whom) ? markWhom(plain(text), whom).replace(DENIED, P) : markWhom(text, whom);
  const parts = sentences(marked);
  const partner = whom.role === "partner";
  // "The poor boy died. Kitto was nine.": theirs, where it is what they are.
  const kin = whom.role === null || whom.role === undefined ? undefined : KIN[whom.role];
  const none = (kin === undefined ? marked : marked.replace(new RegExp(`(?<![\\p{L}])[Tt]he (?:\\p{Ll}+ )?(?:${kin})(?![\\p{L}]|'s)`, "gu"), P)).replace(NO_DEATH, " ").replace(OTHERS, " ");
  const lost = sentences(none).map(withoutThings);
  if (but === null && marked.includes(P) && lost.some((s, i) => DEATH.test(s) && beside(lost, i))) return "died";
  if (marked.includes(P)) {
    if (saysEnded(marked, [P]) || new RegExp(`${P}(?:'s| is| are)(?: now)? (?:my ex\\b|dead to me)|\\bdead to me\\b[^.!?]*${P}|\\b(?:disowned|estranged from) ${P}`, "iu").test(marked)) return "ended";
    const others = new RegExp(`${P}'s (?:\\p{L}+ )?(?:${ANY_KIN})\\b|(?<![\\p{L}])${NAME} and ${NAME}`, "u");
    if (parts.some((s, i) => beside(parts, i) && ((new RegExp(APART, "iu").test(s) && !others.test(s)) || (partner && PARTED.some((re) => re.test(s)))))) return "ended";
  }
  // "He filed the papers for the divorce", with nobody else in it: whom else would it be?
  const else_ = new RegExp(`(?<![\\p{L}])${NAME}|\\b(?:${ANY_KIN})\\b`, "u");
  if (partner && !else_.test(marked.replace(new RegExp(`\\b(?:${KIN["partner"]})\\b`, "giu"), " ")) && !else_.test(marked.includes(P) ? "" : markPerson(whom.before ?? "", whom.names)) && parts.some((s) => new RegExp(`\\b(?:he|she|they|his|her|their)\\b[^.!?]{0,60}${APART}`, "iu").test(s))) return "ended";
  // "We're getting divorced": there is one person that can be.
  return partner && parts.some((s) => !new RegExp(`(?<![\\p{L}])${NAME}`, "u").test(s) && (new RegExp(`\\b(?:we|I|my|our)\\b[^.!?]{0,40}${APART}`, "iu").test(s) || (/\b(?:my|our) (?:marriage|relationship|engagement|wedding)\b|\bthe (?:wedding|engagement)\b/iu.test(s) && (PARTED[1] as RegExp).test(s)))) ? "ended" : null;
}

const INTIMATE =
  /\b(?:sleep\p{L}*|asleep|bed|beds|bedtime|pillow|cuddl\p{L}+|kiss\p{L}*|hug\p{L}*|hands?|naked|shower|bath|sex\p{L}*|body|cr(?:y|ies|ied|ying)|tears|love[ds]? (?:me|you|being)|read to|at home|home|flat|apartment|together|us|we|our|my|moved|left|broke\p{L}*|split|divorc\p{L}+|separat\p{L}+|marriage|married|wedding|anniversary|honeymoon|(?:each|every) (?:evening|night|morning)|supper|breakfast|dinner|wakes?|mornings?|evenings?|nights?|sad|miss(?:es|ed)|feel\p{L}*|afraid|snor\p{L}+)\b/iu;
/** Known only from living with them, or about the parting: not for an ex's card. */
export const intimate = (fact: string): boolean => INTIMATE.test(plain(fact));

/** Is it said of someone living? After a death nothing on a card may be. */
export function presentTense(text: string): boolean {
  const t = plain(text).replace(/"[^"]*"|\([^)]*\)/gu, " ").trim();
  if (/\b(?:is|are|am|isn't|aren't|has|have|hasn't|haven't|does|do|doesn't|don't|can|can't|will|won't|wants|likes|loves|lives|works|plans|usually \p{L}+s)\b/iu.test(t)) return true;
  const first = /^(?:(?:He|She|They|It)\s+|(?:Always|Usually|Often|Sometimes|Once|Still|Never|Also)\s+)?(\p{L}+)/u.exec(t)?.[1]?.toLowerCase() ?? "";
  return /[^su]s$/u.test(first) && !/^(?:was|his|hers|its|yes|always|sometimes|perhaps)$/u.test(first);
}

const THEN = /\b(?:was|were|had|did|used to|once|\p{L}{2,}ed|grew|kept|taught|made|wrote|sang|ran|built|knew|told|gave|went|came|took|drew|swam|rode|drove|spoke|spent|left|met|won|sold|bought|brought|thought|felt|found|held|read aloud|said|slept|wore|began|fed|bred|led|sent|stood|threw|caught|fought|wove|grown|born|ate|drank|sat|lay|lit|fell|forgot|forgave|got|hid|hung|heard|laid|lent|lost|meant|paid|rang|rose|shook|shone|stole|struck|swept|swore|tore|woke|wept|blew|broke|chose|dug|flew|dreamt|learnt|spelt|knelt|leapt|bent|spun|bit|beat)\b/iu;
/** Said of these days: a thing told with no day may be from long ago. */
const THESE_DAYS = /\b(?:today|tonight|yesterday|tomorrow|now|just|(?:this|last|next) (?:morning|afternoon|evening|night|week|weekend|month)|(?:on |this |next )?(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/iu;
/** What only someone living does. */
const LIVING = "(?:rang|called|phoned|texted|messaged|emailed|replied|answered|visited|dropped by|stopped by|came (?:over|round|by|to dinner|for)|told (?:me|us)|asked (?:me|us)|cooked|is (?:coming (?:over|round|to|for)|visiting|home from|back from|out of|starting|feeling)|starts|started (?:his|her|their|at|work|school))";
/** Dreamed, wished, remembered, told of long ago, or said as the grieving say it. */
const NOT_SO = /\b(?:dream\p{L}*|wish\p{L}*|if|as if|as though|like|imagin\p{L}*|pretend\p{L}*|remember\p{L}*|used to|would|could|might|maybe|perhaps|thought|think\p{L}*|hop(?:e|ed|ing)|feels?|felt|miss\p{L}*|years?|when|before|always|every|once|ago|service|in my (?:head|heart)|ashes|urn|grave\p{L}*|spirit|ghost|heaven|god|lord|angel\p{L}*|peace|voicemail|photos?|videos?|recording|not|never|no longer)\b|n't\b/iu;
const DENIED = new RegExp(`${P} (?:(?:did not|didn't) die|(?:is not|isn't) dead|(?:has not|hasn't) died)\\b(?! to)`, "giu");
/** THE OWNER TAKES IT BACK: a word for the mistake, and that they live ("I was wrong: Kitto is alive and well", "false alarm, Dad didn't die"). */
export function takesBack(text: string, whom: Whom): boolean {
  const marked = markWhom(plain(text), whom);
  if (!/\b(?:(?:i|it|that) (?:was|is|had) (?:it |that )?(?:all )?(?:wrong|mistaken|a mistake|a mix-up)|i got (?:it|that) wrong|i misheard|i misread|my mistake|false alarm|mix-up)\b/iu.test(marked)) return false;
  return sentences(marked).some((s) => new RegExp(`${P} (?:is (?:alive|home and well|safe|fine|okay|ok|well)\\b(?! (?:in|with|at rest))|(?:did not|didn't) die\\b|(?:is not|isn't) dead\\b(?! to)|(?:has not|hasn't) died\\b)`, "iu").test(s) && !/\b(?:dream\p{L}*|wish\p{L}*|if|heaven|god|now that|until|last year)\b/iu.test(s));
}

/**
 * DOES THIS SHOW THEM LIVING, plainly: "Kitto rang this morning", "had lunch with Dad yesterday"? The least a memory
 * must say before a night may bring someone back by it, and few say it: unclear is no, and they stay held. Not "I miss
 * Kitto", "Kitto's cousin brought soup", "I dreamed Kitto came home", nor anything with no day to it.
 */
export function livesOn(text: string, whom: Whom): boolean {
  if (looksLikeLoss(text, whom) !== null) return false;
  if (takesBack(text, whom)) return true;
  if (NOT_SO.test(plain(text))) return false;
  const did = new RegExp(`${P}(?: and (?:\\p{L}+ ){1,3}?| )(?:(?:just|also|then|finally|both) )?${LIVING}\\b|\\b(?:lunch|dinner|breakfast|coffee|supper) with ${P}(?!'s)`, "iu");
  return sentences(markWhom(plain(text), whom)).some((s) => did.test(s) && THESE_DAYS.test(s));
}

const PLAIN_LOSS = new RegExp(
  `(?:${P}|\\b(?:he|she|they))(?:(?:'s| has| had| have)?(?: (?:just|then|now|sadly|suddenly|already|\\p{L}+ly))? (?:died|passed (?:away|on)|drowned|did not make it|didn't make it|took (?:his|her|their) own life|killed (?:him|her|them)self)|(?:'s| is| was| were| has been| had been)(?: (?:just|then|now|sadly|suddenly|already|\\p{L}+ly))? (?:dead|gone|killed|murdered|buried|cremated))\\b|${P}'s (?:\\p{L}+ )?(?:funeral|wake|burial|death|ashes|coffin|grave)\\b|\\b(?:lost|buried|cremated) ${P}|\\b(?:funeral|burial|death|ashes) (?:of|for) ${P}`,
  "iu",
);
/** A death told in plain words ("he died", "Kitto's funeral"), not guessed from any that may mean one: one night's word isn't enough against it. */
export const plainLoss = (text: string, whom: Whom): boolean => looksLikeLoss(text, whom) === "died" && PLAIN_LOSS.test(markWhom(plain(text), whom));

/** A death in the note, somebody else named beside this person, and no plain words for whose: "heard of a death, and sorted the books with Kitto". */
export function unsureWhose(text: string, whom: Whom): boolean {
  if (looksLikeLoss(text, whom) !== "died" || plainLoss(text, whom)) return false;
  const others = [...(whom.owners ?? [])].reduce((t, o) => t.replace(new RegExp(`(?<![\\p{L}])${o.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}(?![\\p{L}])`, "giu"), "I"), markWhom(plain(text), whom));
  // Wide: "Dinner was late" taken for somebody only leaves it to the night.
  return namesIn(others, Infinity, /^(?:'s|,? \p{Ll})/u);
}
/** Is a death of anybody told in this, or someone lost? Wide: it only asks a night whose. */
export function tellsDeath(text: string): boolean {
  return sentences(plain(text).replace(NO_DEATH, " ")).map(withoutThings).some((s) => DEATH.test(s) || new RegExp(`\\b(?:lost|losing)(?: (?:[Mm]y|[Oo]ur|[Hh]is|[Hh]er|[Tt]heir)(?: \\p{L}+)?)?,? ${NAME}|\\b(?:lost|losing) (?:my|our|his|her|their) (?:${ANY_KIN})\\b`, "u").test(s));
}

/** Is it plainly said of then? "Allergic to walnuts." says neither, so it isn't: after a death, nothing doubtful is shown. */
export function pastTense(text: string, names: Iterable<string> = []): boolean {
  // "My father Halvard keeps bees": what he does is what comes after his name.
  const marked = markPerson(text, names);
  const does = [...marked.matchAll(/(?:^(?:my|our) \p{L}+,? )?§,? (.+)/giu)].map((m) => m[1] as string);
  return !presentTense(text) && !does.some((d) => presentTense(d)) && THEN.test(plain(text));
}

/** Are the owner and this person together again? */
export function saysTogetherAgain(text: string, names: Iterable<string>): boolean {
  const parts = sentences(markPerson(text, names));
  return parts.some((s, i) => (s.includes(P) || parts[i - 1]?.includes(P) === true) && !/\b(?:not|never|n't|if|might|maybe|wish\p{L}*)\b/iu.test(s) && new RegExp(`${PAIR}${HAVE} (?:back together|together again|got back together|get back together|getting back together|made (?:it )?up|reconciled|remarried)\\b`, "iu").test(s));
}

// ── fair to them ────────────────────────────────────────────────────────────

const CHARACTER =
  /\b(?:selfish\w*|laz(?:y|iness)|stupid\w*|idiot\w*|dumb|liars?|lies (?:a lot|to|about)|dishonest\w*|manipulat\w+|narcissis\w+|toxic|abusive|cruel\w*|(?:is|was|so|very|really) mean|arrogan\w+|rude\w*|greedy|jealous|crazy(?! about)|insane|pathetic|useless|incompetent|unreliable|untrustworthy|irresponsible|immature|childish|controlling|obnoxious|annoying|coward\w*|hypocrit\w*|jerk|assholes?|bitch\w*|bastard|creepy?|psychopath\w*|sociopath\w*|stubborn\w*|moody|paranoid|(?:short|bad|hot|foul)[- ]temper\w*|hot-?headed|two-faced|cheater|a cheat|good for nothing|can't be trusted|(?:bad|terrible|awful|horrible|lousy|neglectful|poor) (?:person|mother|father|mum|mom|dad|parent|husband|wife|partner|friend|boss|son|daughter|sister|brother|manager|colleague)|difficult(?: person|$|\.)|drama queen|a mess)\b/iu;
const HEALTH =
  /\b(?:diagnos\w+|alcoholi\w+|(?:drinking|drink|drug|gambling|alcohol) (?:problem|habit|issue)s?|(?:problem|trouble|struggles?|struggling) with (?:drink\w*|alcohol|drugs|gambling|food|her weight|his weight)|drinks too much|addict\w*|rehab|sober|overdos\w+|depress\w+|anxiety|panic attacks?|bipolar|schizo\w+|adhd|autis\w+|asperger\w*|ocd|ptsd|anorexi\w+|bulimi\w+|dementia|alzheimer\w*|parkinson\w*|cancer|tumou?r|leuka?emia|diabet\w+|asthma\w*|epilep\w+|arthritis|hiv|syndrome|disorder|disease|illness|(?:is|was|been|falls?|very) (?:ill|sick)|mental health|antidepressants?|medication|chemo\w*|surgery|strokes?|heart (?:attack|condition|trouble|disease)|miscarr\w+|infertil\w+|ivf|pregnan\w+|disabilit\w+|suicid\w+|self-harm\w*|burn(?:ed|t) out|burnout|in therapy)\b/iu;
/** Their work, not their health: "Works with dementia patients." */
const WORK = /^(?:(?:usually|once|still)\s+)?(?:works?|worked|volunteers?|teaches|taught|studies|studied|researches|raises|raised|runs|ran|writes|wrote)\b/iu;
const FORMER_NAME =
  /\b(?:[Ff]ormerly(?: known as| called|,)|[Pp]reviously (?:known as|called|named)|[Uu]sed to be (?:called|known|named)|n[ée]e\b|[Bb]orn as|[Bb]orn \p{Lu}\p{L}+ \p{Lu}|(?:former|old|birth|maiden|previous|dead) ?name|deadname|(?:was|were) (?:once |originally |first )?(?:called|named|known as)|[Cc]hanged (?:her|his|their) name|(?:not|instead of|rather than|no longer) (?:called |named )?["']?\p{Lu}\p{L}+["']?(?=\s*(?:[.,;)]|$)))/u;

/** Is this fact unfair to the person whose card it would be on (decision 20)? Why, or null. Asked when it is written and again when it is shown. */
export function unfair(text: string, saidBy: string | null): string | null {
  const t = plain(text);
  if (CHARACTER.test(t)) return "a judgement of someone's character has no place on their card";
  if (HEALTH.test(t) && !WORK.test(t) && !(HEALTH_SAID_BY_OWNER && saidBy === "owner")) return "no illness, diagnosis or addiction on a card";
  if (FORMER_NAME.test(t)) return "no former names";
  return null;
}

const SENSITIVE =
  /\b(?:leav(?:e|es|ing) (?:her|his|their) (?:husband|wife|partner|boyfriend|girlfriend)|divorc\w+|separat(?:ed|ing|ion)|affair|cheat(?:ed|ing|s) on|broke up|debts?|in debt|bankrupt\w*|owes|fired|laid off|sacked|gay|lesbian|bisexual|transgender|trans|came out|coming out|arrest\w*|jail|prison|convict\w*|police|abus\w+|abortion|undocumented|visa|salary|earns|affairs|unhappy|adopted|custody)\b/iu;
const TOLD_BY = /(?:^|[\s"'(])((?:\p{Lu}[\p{L}'-]+|[Mm]y \p{L}+|[Aa] (?:letter|friend|neighbou?r|colleague|post|message)|[Tt]he (?:letter|neighbou?rs?|others|post|email)|[Ss]omeone|[Ss]omebody|[Pp]eople)) (?:told|tells|says?|said|wrote|writes|claim(?:s|ed)|thinks?|reckons|swears|mention(?:s|ed)|let slip|heard)\b/gu;
const RUMOUR = /\b(?:apparently|supposedly|allegedly|rumou?rs?|(?:I|we)(?:'ve| have)? heard|word is|according to|gossip)\b/iu;

/**
 * Who a memory has it from, when that is neither the owner nor the person:
 * "Tamsin says", "a letter claims", "apparently". Null when it is first hand
 * or can't be told.
 */
export function heardFrom(text: string, names: Iterable<string>, owners: Iterable<string> = []): string | null {
  const own = new Set([...names, ...owners].flatMap((n) => n.toLowerCase().split(/\s+/u)));
  for (const s of sentences(text)) {
    for (const m of s.matchAll(TOLD_BY)) {
      const by = (m[1] as string).replace(/'s$/u, "");
      const word = by.toLowerCase().split(/\s+/u).at(-1) as string;
      // "My sister Pell told me": Pell herself; "My sister said" may be her too, so it isn't held against her.
      if (own.has(word) || /^(?:He|She|They|We|It|I|You|That|This|What|Who|And|But|Then|Mum|Mom|Dad)$/u.test(by) || /^my /iu.test(by)) continue;
      return by;
    }
    const r = RUMOUR.exec(s);
    if (r !== null) return r[0];
  }
  return null;
}
/** Told as talk: "apparently", "I heard", "according to". */
export const rumoured = (text: string): boolean => RUMOUR.test(plain(text));
/** Does it judge what someone is like? */
export const judges = (text: string): boolean => CHARACTER.test(plain(text));
const SAYING = /(\p{L}[\p{L}'-]*)(?: (?:has|had|have|also|just))? (?:told|tells?|telling|says?|said|saying|wrote|writes|claim(?:s|ed)|thinks?|believes?|reckons|swears|insists|mention(?:s|ed)|heard)\b/giu;
/**
 * Is somebody else's word in it: anyone's who isn't the person or the owner?
 * For what is told of someone's health or trouble, so stricter than `heardFrom`:
 * "my sister said", "he told me" and "I was told" count, since they may be anyone.
 */
export function secondHand(text: string, names: Iterable<string>, owners: Iterable<string>): boolean {
  const own = new Set(["i", ...[...names, ...owners].flatMap((n) => n.toLowerCase().split(/\s+/u))]);
  return [...plain(text).matchAll(SAYING)].some((m) => !own.has((m[1] as string).toLowerCase()));
}
/** Does a fact say whose claim it is? */
export const saysWhose = (fact: string): boolean => /\b(?:says?|said|according to|told|tells|claim(?:s|ed)|heard|wrote|writes|thinks?|by (?:his|her|their) own account)\b/iu.test(fact);
export const sensitive = (fact: string): boolean => SENSITIVE.test(plain(fact)) || HEALTH.test(plain(fact));
