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

/** Every way out or ending below has one of these: a cheap first look, so most memories are done with it. */
const TURN =
  /\b(?:(?:bring|mention|talk|speak|hear|think|rais|remind|ask|show|tell)\p{L}*[^.!?\n]{0,60}|leav\p{L}+|keep|forget|enough|no more|die[ds]?|dead|death|passed|passing|killed|buried|burial|funeral|wake|memorial|obituary|eulogy|ashes|grave\p{L}*|lost|loss|gone|longer|broke\p{L}*|break\p{L}*|split\p{L}*|separat\p{L}+|divorc\p{L}+|left|dumped|ended|over|parted|ex|estranged|cut|together|speak)\b/iu;
export const maySayTurn = (text: string): boolean => TURN.test(text);

// ── "don't bring them up again" ─────────────────────────────────────────────

/** What may follow the name when nothing narrows the ask: "don't mention Sam at the party" is about the party. */
const TAIL = "(?=\\s*(?:[.,;:!?)\\u2014-]|$)|\\s+(?:up\\s*(?:[.,;:!?)]|$)|again|any ?more|ever|to me|with me|around me|please|for (?:now|a (?:while|bit|few \\p{L}+)|some time|the moment|the time being)|this (?:week|month|year|morning|evening|weekend)|tonight|right now|now|today|until|unless|at all|here|in here|when|while|if|and|because|or|either)\\b)";
const THEM = `(?:(?:the (?:subject|topic) of |anything (?:more )?about |stuff about |things about |all this about )?${P})(?!'s)`;
const RAISE = `(?:bring(?:ing)? (?:${THEM} up(?!\\s+(?:to (?!me\\b)|the|there|here|with|on|for (?!now|a |some |the (?:moment|time))))|up ${THEM})|mention(?:ing)? ${THEM}|(?:talk|speak)(?:ing)? (?:to me )?(?:about|of) ${THEM}|ask(?:ing)?(?: me)? about ${THEM}|remind(?:ing)? me (?:of|about) ${THEM}|rais(?:e|ing) ${THEM}|show(?:ing)? me ${THEM}|tell(?:ing)? me about ${THEM})${TAIL}`;
/** Where an ask begins: a sentence, a clause, or after "please", "asked me", "I want you". */
const ASK = "(?:^|[,;:\\u2014-]\\s*|\\b(?:please|so|and|but|just|also|again|now|let's|ok|okay|(?:asked|told|wants?|wanted|like|need|needs|beg|begged)(?: me| you| us)?|can you|could you|would you) )";
const NEVER = "(?:don't|do not|dont|never|not to|never to|to not|to stop|to never|not|stop|quit|no need to|please stop|try not to)";
const UNWILLING = "(?:(?:don't|do not|doesn't|does not|didn't|never|no longer) (?:want|wish|like|care|need|wanna)(?: to)?|can't bear to|cannot bear to|'d rather not|would rather not|(?:'m|am|is|'s) (?:done|finished|tired of|sick of|through|not ready to)(?: with)?)";
const LEAVE_OUT: readonly string[] = [
  `${ASK}${NEVER} (?:ever |even |keep |start |go |always )?${RAISE}`,
  `${ASK}(?:leave|leaving|keep|keeping) ${THEM} out(?:\\s*(?:[.,;:!?)]|$)|\\s+(?:please|from now on|now|for now|entirely|completely|altogether)\\b| of (?:it|this|that|things|our|these|here|the conversation|your)\\b)`,
  `(?<!(?:n't|not|never|to) )(?:^|[,;:\\u2014-]\\s*|\\b(?:please|just|so|and|let's) )forget (?:all )?(?:about )?${THEM}(?=\\s*(?:[.,;:!?)\\u2014-]|$)|\\s+(?:now|please|entirely|completely|for good|altogether)\\b)`,
  `\\b(?:no more (?:about|of)|enough (?:about|of)) ${THEM}${TAIL}`,
];

/** Did someone ask that this person not be brought up? `owners`: the owner's own names, for a memory told of them. */
export function asksToLeaveOut(text: string, names: Iterable<string>, owners: Iterable<string> = []): boolean {
  const marked = markPerson(text, names);
  if (!marked.includes(P)) return false;
  const who = [...owners].filter((o) => o.length > 1).map((o) => o.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"));
  const me = `(?:\\bI|\\b(?:the owner|${["they", ...who].join("|")}))`;
  const all = [...LEAVE_OUT, `${me}(?: (?:really|just|honestly|simply))? ?${UNWILLING} (?:to )?(?:(?:hear|think|talk|speak|talking|hearing|thinking|speaking|be asked|be reminded)(?: any ?more)?(?: to you)? (?:about|of) ${THEM}${TAIL}|${THEM} (?:brought up|mentioned))`];
  return sentences(marked).some((s) => s.includes(P) && all.some((re) => new RegExp(re, "iu").test(s)));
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
  `${PAIR}${HAVE} (?:broke up|broken up|break up|breaking up|(?:split|splitting) up(?! (?:the|into|our|for|on|by))|separat(?:ed|ing)|(?:got|getting|get) (?:a )?divorced?|divorc(?:ed|ing)|split(?=\\s*(?:[.,;!?]|$)| (?:last|in|this))|called it off|ended (?:it|things)|parted ways|(?:n't|not|no longer) (?:be )?(?:together|a couple|married|an item)(?: any ?more)?|over(?=\\s*(?:[.,;!?]|$)))`,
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

/** Is it said of someone living? After a death nothing on a card may be. */
export function presentTense(text: string): boolean {
  const t = plain(text).replace(/"[^"]*"|\([^)]*\)/gu, " ").trim();
  if (/\b(?:is|are|am|isn't|aren't|has|have|hasn't|haven't|does|do|doesn't|don't|can|can't|will|won't|wants|likes|loves|lives|works|plans|usually \p{L}+s)\b/iu.test(t)) return true;
  const first = /^(?:(?:He|She|They|It)\s+|(?:Always|Usually|Often|Sometimes|Once|Still|Never|Also)\s+)?(\p{L}+)/u.exec(t)?.[1]?.toLowerCase() ?? "";
  return /[^su]s$/u.test(first) && !/^(?:was|his|hers|its|yes|always|sometimes|perhaps)$/u.test(first);
}

const THEN = /\b(?:was|were|had|did|used to|once|\p{L}{2,}ed|grew|kept|taught|made|wrote|sang|ran|built|knew|told|gave|went|came|took|drew|swam|rode|drove|spoke|spent|left|met|won|sold|bought|brought|thought|felt|found|held|read aloud|said|slept|wore|began|fed|bred|led|sent|stood|threw|caught|fought|wove|grown|born|ate|drank|sat|lay|lit|fell|forgot|forgave|got|hid|hung|heard|laid|lent|lost|meant|paid|rang|rose|shook|shone|stole|struck|swept|swore|tore|woke|wept|blew|broke|chose|dug|flew|dreamt|learnt|spelt|knelt|leapt|bent|spun|bit|beat)\b/iu;
/** Is it plainly said of then? "Allergic to walnuts." says neither, so it isn't: after a death, nothing doubtful is shown. */
export function pastTense(text: string, names: Iterable<string> = []): boolean {
  // "My father Halvard keeps bees": what he does is what comes after his name.
  const marked = markPerson(text, names);
  const does = [...marked.matchAll(/(?:^(?:my|our) \p{L}+,? )?§,? (.+)/giu)].map((m) => m[1] as string);
  return !presentTense(text) && !does.some((d) => presentTense(d)) && THEN.test(plain(text));
}

/** "My wife Oda ..." on the card of someone it is over with. */
export const saysTheyArePartners = (text: string): boolean => /\b(?:my|our) (?:wife|husband|partner|girlfriend|boyfriend|spouse|fianc[ée]e?)\b/iu.test(plain(text));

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
const TOLD_BY = /(?:^|[\s"'(])((?:\p{Lu}[\p{L}'-]+|[Mm]y \p{L}+|[Aa] (?:letter|friend|neighbou?r|colleague|post|message)|[Tt]he (?:letter|neighbou?rs?|others|post|email)|[Ss]omeone|[Ss]omebody|[Pp]eople)) (?:told|says?|said|wrote|writes|claim(?:s|ed)|thinks?|reckons|swears|mentioned|let slip|heard)\b/gu;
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
export const saysWhose = (fact: string): boolean => /\b(?:says?|said|according to|told|claim(?:s|ed)|heard|wrote|writes|thinks?|by (?:his|her|their) own account)\b/iu.test(fact);
export const sensitive = (fact: string): boolean => SENSITIVE.test(plain(fact)) || HEALTH.test(plain(fact));
