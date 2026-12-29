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

export function namesPerson(text: string, names: Iterable<string>): boolean {
  // A cheap first look: most texts name nobody asked about.
  const low = plain(text).toLowerCase();
  const own = [...names];
  return own.some((n) => low.includes(plain(n).trim().toLowerCase())) && markPerson(text, own).includes(P);
}

/** Every way out, back or ending below has one of these: a cheap first look, so most memories are done with it. */
const TURN =
  /\b(?:(?:bring|mention|talk|speak|hear|think|rais|remind|ask|show|tell|separat|divorc|broke|break|split|leav|mov|marriage|wedding|engagement|bur[iy]|lost|los[se]|griev|mourn|estrang|cremat|widow|kill|drown|murder)\p{L}*|rest in peace|keep|forget|enough|no more|limits|die[ds]?|dying|dead|death|deceased|passed|passing|suicide|life|funeral|wake|memorial|obituary|eulogy|ashes|grave\p{L}*|coffin|hospice|grief|make it|made it|save|gone|longer|late|heaven|left|dumped|walked|wants out|ended|over|parted|ex|cut|together|custody|affair|cheated)\b/iu;
export const maySayTurn = (text: string): boolean => TURN.test(text);

// ── "don't bring them up again" ─────────────────────────────────────────────

/** What may follow the name when nothing narrows the ask: "don't mention Sam at the party" is about the party. */
const TAIL = "(?=\\s*(?:[.,;:!?)\\u2014-]|$)|\\s+(?:up\\s*(?:[.,;:!?)]|$)|again|any ?more|ever|to me|with me|around me|please|for (?:now|a (?:while|bit|few \\p{L}+)|some time|the moment|the time being)|this (?:week|month|year|morning|evening|weekend)|tonight|tomorrow|right now|now|today|until|till|unless|at all|here|in here|when|while|if|and|because|or|either)\\b)";
const THEM = `(?:(?:the (?:subject|topic) of |anything (?:more )?about |stuff about |things about |all this about )?${P})(?!'s)`;
const RAISE = `(?:bring(?:ing)? (?:${THEM} up(?!\\s+(?:(?:to|with) (?!me\\b)|the|there|here|on|for (?!now|a |some |the (?:moment|time))))|up ${THEM})|mention(?:ing)? ${THEM}|(?:talk|speak)(?:ing)? (?:to me )?(?:about|of) ${THEM}|ask(?:ing)?(?: me)? about ${THEM}|remind(?:ing)? me (?:of|about) ${THEM}|rais(?:e|ing) ${THEM}|show(?:ing)? me ${THEM}|tell(?:ing)? me about ${THEM})${TAIL}`;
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

/** The sentence that asks for it, in a marked text; null when none does. */
function leaveOutIn(marked: string, owners: Iterable<string>): string | null {
  if (!marked.includes(P)) return null;
  const who = [...owners].filter((o) => o.length > 1).map((o) => o.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"));
  const me = `(?:\\bI|\\b(?:the owner|${["they", ...who].join("|")}))`;
  const all = [...LEAVE_OUT, `${me}(?: (?:really|just|honestly|simply))? ?${UNWILLING} (?:to )?(?:(?:hear|think|talk|speak|talking|hearing|thinking|speaking|be asked|be reminded)(?: any ?more)?(?: to you)? (?:about|of) ${THEM}${TAIL}|${THEM} (?:brought up|mentioned)|(?:you|anyone|people) to ${RAISE})`];
  return sentences(marked).find((s) => s.includes(P) && all.some((re) => new RegExp(re, "iu").test(s))) ?? null;
}

// ── who, when it isn't by name ──────────────────────────────────────────────

/** Who a message may be about without saying the name: what they are to the owner, and what was said just before in that conversation. */
export interface Whom {
  readonly names: Iterable<string>;
  readonly role?: string | null;
  readonly owners?: Iterable<string>;
  readonly before?: string | null;
  /** The family words that are theirs alone among everyone with a card ("dad"), and only in the owner's own words. */
  readonly called?: readonly string[];
  /** The one partner there is a card of: whom "our marriage is over" can only mean. The owner's own words again. */
  readonly sole?: boolean;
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

/** The text with the person as `§`: by name, as "my son" when that word is theirs alone and no other name follows, or as "he" when they were just spoken of. */
function markWhom(text: string, whom: Whom): string {
  let t = markPerson(text, whom.names);
  const kin = (whom.called ?? []).join("|");
  if (kin !== "") {
    const owners = [...(whom.owners ?? [])].filter((o) => o.length > 1).map((o) => `${o.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}'s`);
    const mine = ["my", "our", "the owner's", ...owners].join("|");
    t = t.replace(new RegExp(`(?<![\\p{L}'])(?:${mine}) (?:(?:dear|poor|sweet|little|old) )?(?:${kin})(?![\\p{L}-]|'s (?!${LOSS_NOUN}))(,? §)?`, "giu"), (m: string, own: string | undefined, at: number, whole: string) =>
      own === undefined && new RegExp(`^,? ${NAME}`, "u").test(whole.slice(at + m.length)) ? m : P,
    );
    // "Dad" alone is mine; "his dad", "Rurik's old Dad" are somebody else's.
    if (whom.role === "parent" || whom.role === "grandparent") t = t.replace(new RegExp(`(?<![\\p{L}]|(?:'s|\\b(?:his|her|their|your|the|a|an|my|our|step)) (?:(?:old|late|own|poor|dear|other|elderly|real|birth) )?)(?:${kin})(?![\\p{L}-])`, "giu"), P);
  }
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
const OF_US = /divorc|separat|marriage|wedding|engagement|relationship|broke|break|split/iu;
/** Could this be about them at all? The cheap look, before `wayOut` and `tellsOfEnding`. */
export function mayMean(text: string, whom: Whom): boolean {
  const has = (t: string): boolean => {
    const low = t.toLowerCase().normalize("NFKC");
    for (const n of whom.names) if (low.includes(n.toLowerCase())) return true;
    return false;
  };
  if (has(text) || (whom.role != null && KIN_SAID.get(whom.role)?.test(text) === true) || (whom.role === "partner" && OF_US.test(text))) return true;
  return whom.before != null && has(whom.before) && SPOKEN_OF.test(text);
}

/** Said for good, whatever else is in the sentence: "don't bring him up again, today was awful". */
const FOR_GOOD = /\b(?:again|ever|never|any ?more|at all)\b/iu;
/** A day told of, not a day asked for: "today was awful", "after tonight". */
const DAY_TOLD = /\b(?:(?:after|since|because of|given|about|like) (?:today|tonight|this (?:morning|afternoon|evening|week(?:end)?|month))|(?:today|tonight|this (?:morning|afternoon|evening|week(?:end)?|month))(?:'s\b| (?:was|is|were|has|had|went|felt|hurt|broke|did|just|really|nearly|almost)\b))/giu;
/** For how long one sentence that asks holds, in ms; null for good. When in doubt, for good: a word lifts it. */
const askLasts = (ask: string): number | null => (FOR_GOOD.test(ask) ? null : (LASTS.find(([re]) => re.test(ask.replace(DAY_TOLD, " ")))?.[1] ?? null));
/** The same for an ask only the night could read: as long as its own sentences about them say, the longest. */
export function leaveLasts(text: string, whom: Whom): number | null {
  // The night has said who is meant: any word for what they are will do.
  const kin = whom.role == null ? undefined : KIN[whom.role];
  const lasts = sentences(theyAre(markWhom(text, { ...whom, called: kin === undefined ? [] : [kin] }))).filter((s) => s.includes(P)).map(askLasts);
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

const PAIR = `(?:\\bwe|\\b(?:me|I) and ${P}|${P} and (?:I|me))`;
const HAVE = "(?:'ve| have| had| are|'re| were| just| finally| both| officially| recently| already| also| got| have decided to| decided to| agreed to)*";
const ENDED: readonly string[] = [
  `${PAIR}${HAVE} (?:(?:broke up|broken up|break up|breaking up)(?!\\p{L})|(?:split|splitting) up(?! (?:the|into|our|for|on|by|at))|separat(?:ed|ing)|(?:got|getting|get) (?:a )?divorced?|divorc(?:ed|ing)|split(?=\\s*(?:[.,;!?]|$)| (?:last|in|this))|called it off|ended (?:it|things)|parted ways|(?:n't|not|no longer) (?:be )?(?:together|a couple|married|an item)(?: any ?more)?|over(?=\\s*(?:[.,;!?]|$)))`,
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

/** Where a clause begins, so the name after it is who the verb is about: not "the nurse who raised Kitto died". */
const CLAUSE = "(?:^[\"'(]*|[,;:(\\u2014-]\\s*|\\b(?:that|when|since|after|before|because|but|then|heard|said|says|me|ago|the (?:day|night|morning|evening|week|month|year)) )(?:(?:my|our|dear|poor|sweet|little) ){0,3}";
/** "My friend Kitto died": the word for them, straight before the name. */
const MY = `(?:(?<=\\b(?:my|our) (?:(?:dear|poor|sweet|little) )?)(?:${Object.values(KIN).join("|")}) )?`;
const DIED = "(?: (?:\\p{L}+ly|has|had|just))* (?:died|passed away)\\b(?! (?:laughing|of (?:laughter|embarrassment|boredom)|down|out|off|on (?:me|us)|a little|a bit|inside|in the game|(?:his|her|their) \\p{L}+))";
/** What a family member is called, one of each: "son", never "sons". */
const FAMILY = new Set(["partner", "child", "parent", "sibling", "grandparent", "grandchild", "relative"]);

/** The family word the owner has for them, from a memory that says who they are: "my mum Hedda", "Kitto is my son". */
export function kinWords(text: string, role: string, names: Iterable<string>, owners: Iterable<string>): string[] {
  if (!FAMILY.has(role)) return [];
  const mine = `(?:${["my", "our", "the owner's", ...[...owners].filter((o) => o.length > 1).map((o) => `${o.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}'s`)].join("|")}) (?:[\\p{L}-]+ ){0,2}?`;
  const t = markPerson(plain(text), names);
  return [new RegExp(`(?<![\\p{L}'])${mine}(${KIN[role] as string}),? ${P}`, "giu"), new RegExp(`${P}(?:,|'s| is| was) ${mine}(${KIN[role] as string})(?![\\p{L}'-])`, "giu")].flatMap((re) => [...t.matchAll(re)].map((m) => (m[1] as string).toLowerCase()));
}

/** The owner and this person, over: said of anyone; and what only a partner does. */
const PARTED = new RegExp(`${P}(?:'s| is)(?: now)? (?:my ex\\b|dead to me\\b)|\\bover between (?:${P} and (?:me|I)|me and ${P})(?!\\p{L})`, "iu");
const LEFT = new RegExp(`${P}(?: has| have)? (?:filed for (?:a )?divorce\\b|wants (?:a divorce\\b|out(?=\\s*(?:[.,;!?]|$)))|(?:left|walked out on) (?:me|us)(?=\\s*(?:[.,;!?]|$))|moved out(?= for good|\\s*(?:[.,;!?]|$)))`, "iu");
/** Dreamed, feared, told as a story, or not so. */
const NOT_SO = /\b(?:nearly|almost|could|might|may|would|thought|feared|afraid|worried|dream\p{L}*|dreamt|if|as if|like|imagin\p{L}*|pretend\p{L}*|character|story|novel|in the (?:book|film|movie|show|game|play)|not|never|nobody)\b|n't\b/iu;

/**
 * DOES THIS SAY THAT THEY DIED, or that it is over between them and the owner? Narrow on purpose: "died" or "passed away",
 * said of their own name; or, in the owner's own words, of a family word that is theirs alone (`called`, "my son" with one
 * son's card). Nobody's "he", and no other way of saying it: a line missed for a day is fine, since the night reads every
 * note about them and can say it; a false one on a living friend's card is not.
 */
export function tellsOfEnding(text: string, whom: Whom): "died" | "ended" | null {
  // Somebody else's words in quotes are about somebody else.
  const said = plain(text).replace(/"[^"]*"|“[^”]*”/gu, '""');
  const who = [`${MY}${P}`, ...(whom.called ?? [])].join("|");
  const died = new RegExp(`${CLAUSE}(?:${who})${DIED}`, "iu");
  if (
    sentences(markPerson(said, whom.names)).some((s) => {
      const m = died.exec(s);
      // Only what comes before it makes it a dream or a fear: "he died, and nobody could say why".
      return m !== null && !/\?["')\]]*$/u.test(s.trim()) && !NOT_SO.test(s.slice(0, m.index + m[0].length));
    })
  ) return "died";
  const named = new RegExp(`(?<![\\p{L}])${NAME}`, "u");
  const marked = markWhom(said, { ...whom, before: null });
  // "We're getting divorced", with nobody else named and one partner's card: there is one person it can be.
  const partner = whom.role === "partner";
  const sole = partner && whom.sole === true && !named.test(marked);
  const alone = partner && (sole || marked.includes(P)) && new RegExp(`\\b(?:my|our) marriage(?: to ${P})? (?:is|was) over(?=\\s*(?:[.,;!?]|$))|\\b(?:I'm|we're|I am|we are) getting (?:a )?divorced?\\b|\\bcalled off (?:the|our) (?:wedding|engagement)\\b`, "iu").test(marked.replace(new RegExp(`marriage to ${P}`, "gu"), "marriage"));
  const pair = sole && !marked.includes(P) ? `${P}. ${marked}` : marked;
  return saysEnded(pair, [P]) || alone || PARTED.test(marked) || (partner && LEFT.test(marked)) ? "ended" : null;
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
/** Does a fact say whose claim it is? */
export const saysWhose = (fact: string): boolean => /\b(?:says?|said|according to|told|tells|claim(?:s|ed)|heard|wrote|writes|thinks?|by (?:his|her|their) own account)\b/iu.test(fact);
export const sensitive = (fact: string): boolean => SENSITIVE.test(plain(fact)) || HEALTH.test(plain(fact));
