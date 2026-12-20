/**
 * SAME — are two memories the same thing? (offline checker, not wired)
 *
 * `dedup.ts` merges by identical body hash and, when a cosine source is
 * injected, by cosine alone (`physics#dedupVerdict`, TAU_DUP). Cosine knows
 * categories, not particulars: "the son skied Tuesday" and "the daughter skied
 * Thursday" read almost the same and are two facts. This module is the other
 * test: **similarity only nominates; particulars decide.**
 *
 * Pure: no I/O. An adapter reads the store and builds a `SameMemory` per side
 * (`tools/same-eval.ts` does it over a read-only store copy). Nothing in the
 * sleep cycle, the dream, session end or hosted calls this yet; wiring is a
 * separate change once the gauntlet's held-back score says it is safe.
 *
 * Verdicts:
 *   - `merge`  every particular both sides name agrees, and enough of them are
 *              shared to say it is one event (often told by two seats in
 *              different words). `keep` is the fuller side; `carry` names the
 *              KINDS of particular only the other side holds (never its text).
 *   - `newer`  the same seat (or the same who/what) wrote it again later and
 *              something moved: a status, a value, a reworded headline. `keep`
 *              is the later side. Recorded through settle ("changed"), never a
 *              blind merge.
 *   - `apart`  any particular both sides name differs, or there is not enough
 *              shared to tell. The default: a missed copy costs space, a wrong
 *              merge costs a memory.
 *   - `skip`   not a candidate at all (episodes, chapters, chapter cards,
 *              reflections, dreams, schema rows), or the store already links
 *              the pair (a declared update, a dream merge or settle, a
 *              contradiction, a supersede). Those are settled elsewhere.
 */

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

export interface SameMemory {
  readonly id: string;
  /** memories.type: memory | episode | schema | ... */
  readonly type: string;
  readonly kind: string;
  /** memories.source: authored | episode | reflection | dreamed | ... */
  readonly source: string | null;
  readonly title: string | null;
  readonly body: string;
  /** self | owner | inferred | null */
  readonly saidBy: string | null;
  /** The project folder it was written in (origin scope). */
  readonly folder: string | null;
  /** The session (seat) that wrote it. */
  readonly session: string | null;
  /** Wall-clock write time, ms since epoch; null when unknown. */
  readonly createdAt: number | null;
  /** happened_on / event_date / occurred_on, the first that is set (YYYY-MM-DD...). */
  readonly eventDay: string | null;
  /** Resolved people (person-card subject ids) the store ties this memory to. */
  readonly people: readonly string[];
  /** meta.updates, when the writer declared one. */
  readonly updates: string | null;
  /** meta carries chapter / chapterSummary / reflection / dream markers. */
  readonly experience: boolean;
}

export interface SamePairInput {
  readonly a: SameMemory;
  readonly b: SameMemory;
  /** cos(v(a), v(b)); null when unknown. */
  readonly cosine: number | null;
  /** How the store already links the pair (e.g. "updates", "dream-merge",
   *  "contradiction", "superseded"); null when it does not. */
  readonly linkedBy: string | null;
  /** Judge samples (independent calls), applied only when arithmetic leaves
   *  the pair judgeable. A merge or newer there needs JUDGE_SAMPLES of them. */
  readonly judge?: SameJudgeOpinion | readonly SameJudgeOpinion[] | null;
}

export type SameVerdictName = "merge" | "newer" | "apart" | "skip";

export interface SameVerdict {
  readonly verdict: SameVerdictName;
  /** merge: the fuller side; newer: the later side; otherwise null. */
  readonly keep: string | null;
  /** merge only: the kinds of particular only the other side holds. */
  readonly carry: string | null;
  /** The deciding particular or rule, short, never memory text. */
  readonly decidedBy: string;
  /** True when no hard particular decided it and a judge may read the pair
   *  (a soft guard kept it apart, or a looser merge tier merged it). */
  readonly judgeable?: boolean;
  /** Ids of the sides that may carry a second item (an anchor, a sentence, a
   *  quote or a "separately" only that side holds): a judge "newer" that
   *  fades such a side would fade that item too. */
  readonly secondItemIn?: readonly string[];
  /** One seat wrote both a moment apart (a batch): two items, never a later state. */
  readonly batchSibling?: boolean;
}

/** A model judge's opinion on one pair (injected; the checker does no I/O). */
export interface SameJudgeOpinion {
  readonly verdict: "merge" | "newer" | "apart";
  readonly confidence: "high" | "low";
  /** The side to keep (merge), one of the pair's ids, or null. */
  readonly keep: string | null;
  /** The deciding particular, as a KIND (e.g. "same-event", "which:instance"), never memory text. */
  readonly decidedBy: string;
}

// ---------------------------------------------------------------------------
// Particulars
// ---------------------------------------------------------------------------

export interface Particulars {
  /** Kin and role words, normalised (son, daughter, wife, ...). */
  readonly kin: ReadonlySet<string>;
  /** MM-DD days named in the text. */
  readonly days: ReadonlySet<string>;
  /** Weekday names (mon..sun). */
  readonly weekdays: ReadonlySet<string>;
  /** HH:MM clock times; "HH:MMz" when the text names a zone (converted to UTC). */
  readonly times: ReadonlySet<string>;
  /** Semantic versions (x.y.z). */
  readonly versions: ReadonlySet<string>;
  /** "#123", "PR 123", "pull/123": numbered items (PRs, issues, cards). */
  readonly refs: ReadonlySet<string>;
  /** Hex commit-ish ids (7+ chars, letters and digits). */
  readonly shas: ReadonlySet<string>;
  /** Store ids named in the text (mem_..., ctr_..., drm_...). */
  readonly storeIds: ReadonlySet<string>;
  /** Run / lap / round / step / attempt identifiers ("run1b", "lap 3"). */
  readonly runs: ReadonlySet<string>;
  /** "N of M" and "N/M" counts, as "N/M". */
  readonly fractions: ReadonlySet<string>;
  /** Decimal values that are not versions or times (scores, money). */
  readonly decimals: ReadonlySet<string>;
  /** Percentages. */
  readonly percents: ReadonlySet<string>;
  /** Remaining whole numbers of 2+ digits (counts, sizes). */
  readonly numbers: ReadonlySet<string>;
  /** File-ish paths (~/x/y, a/b.ts). */
  readonly paths: ReadonlySet<string>;
  /** Words that appear negated ("not X", "don't X", "un-X"), stemmed. */
  readonly negated: ReadonlySet<string>;
  /** Words that appear affirmed (anywhere not negated), stemmed. */
  readonly words: ReadonlySet<string>;
  /** Status: "done" markers present / "open" markers present. */
  readonly done: boolean;
  readonly open: boolean;
  /** Four-digit years not part of a date. */
  readonly years: ReadonlySet<string>;
  /** Money amounts as numbers ("$1.2k" -> "1200~50"; "~tol" marks a rounded or "about" value). */
  readonly money: ReadonlySet<string>;
  /** Counted things keyed by their noun and its modifier ("new volunteer" -> {"22"}), number words read as digits;
   *  "about 140" is "140~7". */
  readonly quantities: ReadonlyMap<string, ReadonlySet<string>>;
  /** Named places after a preposition ("to Denver") and rooms (kitchen, bathroom...). */
  readonly places: ReadonlySet<string>;
  /** Trade and service roles (plumber, accountant, doctor...). */
  readonly roles: ReadonlySet<string>;
  /** Polar words: "axis:+" / "axis:-" (likes/hates, passed/failed, approved/rejected...). */
  readonly poles: ReadonlySet<string>;
  /** Quoted phrases, lower-cased. */
  readonly quotes: ReadonlySet<string>;
  /** Verbs the text plans ("plans to repair" -> repair), stemmed. */
  readonly planned: ReadonlySet<string>;
  /** Past-tense verbs the text reports ("repaired" -> repair), stemmed. */
  readonly past: ReadonlySet<string>;
  /** The first two content words after a negated / affirmed word: what the yes/no is about. */
  readonly negObject: ReadonlyMap<string, readonly string[]>;
  readonly affObject: ReadonlyMap<string, readonly string[]>;
  /** Hedged: a guess or inference ("seems", "probably", "guess", "not asked"). */
  readonly hedged: boolean;
  /** Animals (dog, cat...): a slot for WHO when the subject is a pet. */
  readonly pets: ReadonlySet<string>;
  /** First names in subject or possessive position ("Ondrel starts", "Ondrel's"), lower-cased. */
  readonly names: ReadonlySet<string>;
  /** Relative days the text names: -1 yesterday / last night, 0 today / this morning, 1 tomorrow. */
  readonly relDays: ReadonlySet<number>;
  /** Shares: percents and "N of M" counts as a percent ("9 of 10" -> 90). */
  readonly shares: ReadonlySet<string>;
  /** "this session" / "this seat": the text is about the seat that wrote it. */
  readonly thisSession: boolean;
  /** A discourse cue for a separate item ("separately", "unrelated", "in other news"). */
  readonly separateItem: boolean;
  /** What "another X" / "X again" counts again (stemmed nouns): a second instance. */
  readonly another: ReadonlySet<string>;
  /** Scheduled / booked (a planned event) vs happened / took place (it occurred). */
  readonly scheduled: boolean;
  readonly happened: boolean;
  /** Every content word (stemmed) and every number, digits or words: the swap guard's alphabet. */
  readonly tokens: ReadonlySet<string>;
  /** Months named without a day ("in March"), as "03". */
  readonly months: ReadonlySet<string>;
  /** Capitalised words that do not lead a sentence, lower-cased (an unslotted proper name). */
  readonly caps: ReadonlySet<string>;
}

/** A lookup table with no prototype: "constructor" in a memory is not a key. */
function table<V>(o: Record<string, V>): Readonly<Record<string, V>> {
  return Object.freeze(Object.assign(Object.create(null) as Record<string, V>, o));
}

const KIN: Readonly<Record<string, string>> = table({
  son: "son", sons: "son", daughter: "daughter", daughters: "daughter",
  wife: "wife", husband: "husband", mom: "mother", mum: "mother", mother: "mother",
  dad: "father", father: "father", brother: "brother", brothers: "brother",
  sister: "sister", sisters: "sister", boyfriend: "boyfriend", girlfriend: "girlfriend",
  grandma: "grandmother", grandmother: "grandmother", grandpa: "grandfather", grandfather: "grandfather",
  aunt: "aunt", uncle: "uncle", niece: "niece", nephew: "nephew", cousin: "cousin",
  grandson: "grandson", granddaughter: "granddaughter", stepson: "stepson", stepdaughter: "stepdaughter",
});

const WEEKDAYS: Readonly<Record<string, string>> = table({
  monday: "mon", tuesday: "tue", wednesday: "wed", thursday: "thu", friday: "fri", saturday: "sat", sunday: "sun",
  mon: "mon", tue: "tue", tues: "tue", wed: "wed", thu: "thu", thur: "thu", thurs: "thu", fri: "fri", sat: "sat", sun: "sun",
});

const MONTHS: Readonly<Record<string, number>> = table({
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11,
  dec: 12, december: 12,
});

const NUMBER_WORDS: Readonly<Record<string, string>> = table({
  one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10",
  eleven: "11", twelve: "12", thirteen: "13", fourteen: "14", fifteen: "15", sixteen: "16", seventeen: "17",
  eighteen: "18", nineteen: "19", twenty: "20", thirty: "30", forty: "40", fifty: "50", sixty: "60", seventy: "70",
  eighty: "80", ninety: "90", hundred: "100",
});

/** Pets and animals, normalised (puppy -> dog). */
const PETS: Readonly<Record<string, string>> = table({
  dog: "dog", dogs: "dog", puppy: "dog", pup: "dog", cat: "cat", cats: "cat", kitten: "cat", kitty: "cat",
  horse: "horse", pony: "horse", rabbit: "rabbit", bunny: "rabbit", hamster: "hamster", parrot: "bird", bird: "bird",
  goldfish: "fish", turtle: "turtle", tortoise: "turtle", lizard: "lizard", snake: "snake", goat: "goat",
  chicken: "chicken", chickens: "chicken", hen: "chicken", hens: "chicken",
});

/** Time zones a clock time may name, minutes east of UTC. */
const ZONES: Readonly<Record<string, number>> = table({
  utc: 0, gmt: 0, z: 0, est: -300, edt: -240, cst: -360, cdt: -300, mst: -420, mdt: -360, pst: -480, pdt: -420,
  akst: -540, akdt: -480, hst: -600, ist: 330, cet: 60, cest: 120, bst: 60, eet: 120, eest: 180, wet: 0, west: 60,
  jst: 540, kst: 540, sgt: 480, hkt: 480, aest: 600, aedt: 660, nzst: 720, nzdt: 780,
});

/** "about 140", "~$1,200": a rounded value. */
const APPROX = "about|around|roughly|approximately|approx|nearly|almost|some|~";

/** Value strings: "1200" exact or "1200~50" (within 50). */
function numVal(v: number, tol: number): string {
  const r = (x: number): number => Math.round(x * 100) / 100;
  return tol > 0 ? `${r(v)}~${r(tol)}` : `${r(v)}`;
}
function parseVal(s: string): [number, number] {
  if (/^[a-z]+:/.test(s)) return parseVal(s.slice(s.indexOf(":") + 1));
  const i = s.indexOf("~");
  return i < 0 ? [Number(s), 0] : [Number(s.slice(0, i)), Number(s.slice(i + 1))];
}
/** Two values agree when they are within the larger stated rounding. */
function valuesAgree(x: string, y: string): boolean {
  // A currency (or unit) prefix: "eur:300" and "300" (dollars) are two amounts.
  const cur = (v: string): string => /^[a-z]+:/.exec(v)?.[0] ?? "";
  if (cur(x) !== cur(y)) return false;
  const [a, ta] = parseVal(x);
  const [b, tb] = parseVal(y);
  if (Number.isNaN(a) || Number.isNaN(b)) return x === y;
  return Math.abs(a - b) <= Math.max(ta, tb) + 1e-9;
}
/** Half a unit of the last digit given ("1.2" -> 0.05, "140" -> 0.5). */
function halfUnit(raw: string): number {
  const d = raw.includes(".") ? raw.length - raw.indexOf(".") - 1 : 0;
  return 0.5 / 10 ** d;
}

/** Rooms and named-place cues: a slot for WHERE. */
const ROOMS = new Set([
  "kitchen", "bathroom", "bedroom", "garage", "basement", "attic", "hallway", "porch", "patio", "laundry", "yard",
  "backyard", "driveway", "upstairs", "downstairs", "cellar", "loft", "shed", "barn",
]);

/** Regions (states, provinces, countries): a city in one is the same place told at another level. */
const REGIONS = new Set([
  "alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware", "florida", "georgia",
  "hawaii", "idaho", "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana", "maine", "maryland",
  "massachusetts", "michigan", "minnesota", "mississippi", "missouri", "montana", "nebraska", "nevada", "ohio",
  "oklahoma", "oregon", "pennsylvania", "tennessee", "texas", "utah", "vermont", "virginia", "washington", "wisconsin",
  "wyoming", "carolina", "dakota", "jersey", "hampshire", "mexico", "york", "ontario", "quebec", "alberta", "manitoba",
  "canada", "england", "scotland", "wales", "ireland", "france", "germany", "spain", "portugal", "italy", "india",
  "japan", "china", "australia", "brazil", "europe", "asia", "africa", "netherlands", "sweden", "norway", "denmark",
]);

/** Role words that name a kind of worker loosely: the plumber may be "the contractor". */
const GENERIC_ROLES = new Set(["contractor", "inspector", "coach", "teacher", "tutor", "nurse", "doctor"]);

/** Trade and service roles: a slot for WHO when no person card resolves. */
const ROLES = new Set([
  "plumber", "electrician", "accountant", "doctor", "dentist", "landlord", "lawyer", "contractor", "mechanic",
  "therapist", "vet", "nurse", "teacher", "tutor", "coach", "realtor", "banker", "roofer", "painter", "carpenter",
  "babysitter", "nanny", "pharmacist", "surgeon", "pediatrician", "optometrist", "architect", "inspector",
]);

/** Polar words: each maps to an axis and a sign. Two sides on opposite poles of one axis disagree. */
const POLES: Readonly<Record<string, string>> = table({
  love: "like:+", loves: "like:+", loved: "like:+", likes: "like:+", liked: "like:+", enjoys: "like:+",
  hate: "like:-", hates: "like:-", hated: "like:-", dislikes: "like:-", disliked: "like:-", loathes: "like:-",
  passed: "pass:+", passes: "pass:+", failed: "pass:-", fails: "pass:-",
  approved: "approve:+", approves: "approve:+", accepted: "approve:+", accepts: "approve:+",
  rejected: "approve:-", rejects: "approve:-", declined: "approve:-", declines: "approve:-", denied: "approve:-",
  won: "win:+", wins: "win:+", loses: "win:-", lost: "win:-", lose: "win:-",
  bought: "buy:+", buys: "buy:+", purchased: "buy:+", sold: "buy:-", sells: "buy:-",
  hired: "hire:+", hires: "hire:+", fired: "hire:-", fires: "hire:-",
  opened: "open:+", reopened: "open:+", closed: "open:-",
  increased: "rise:+", rose: "rise:+", decreased: "rise:-", fell: "rise:-",
  enabled: "on:+", disabled: "on:-",
  available: "free:+", unavailable: "free:-",
  healthy: "well:+", sick: "well:-",
  confirmed: "confirm:+", confirms: "confirm:+", reconfirmed: "confirm:+",
  cancelled: "confirm:-", canceled: "confirm:-", cancels: "confirm:-",
  attended: "attend:+", missed: "attend:-", skipped: "attend:-",
});

/** Measures: a number and a unit of weight, length, volume, size, power or temperature. */
const MEASURE = new RegExp(
  `(?:^|[^\\w.:/#$-])(?:(${APPROX})\\s*)?(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)\\s*(kgs?|kilos?|kilograms?|grams?|g|mg|mcg|lbs?|pounds?|oz|ounces?|km|kms|kilometers?|kilometres?|miles?|mi|cm|mm|meters?|metres?|ml|liters?|litres?|l|gallons?|gal|gb|mb|tb|kb|mph|kph|km/h|kwh|kw|watts?|w|degrees?|°[cf]?|inch(?:es)?|in\\.|feet|ft|cups?|tbsp|tsp)(?![\\w])`,
  "g",
);
const MEASURE_UNIT: Readonly<Record<string, string>> = table({
  kg: "kg", kgs: "kg", kilo: "kg", kilos: "kg", kilogram: "kg", kilograms: "kg", gram: "g", grams: "g", g: "g", mg: "mg", mcg: "mcg",
  lb: "lb", lbs: "lb", pound: "lb", pounds: "lb", oz: "oz", ounce: "oz", ounces: "oz", km: "km", kms: "km",
  kilometer: "km", kilometers: "km", kilometre: "km", kilometres: "km", mile: "mi", miles: "mi", mi: "mi",
  meter: "m", meters: "m", metre: "m", metres: "m", liter: "l", liters: "l", litre: "l", litres: "l", l: "l",
  gallon: "gal", gallons: "gal", watt: "w", watts: "w", degree: "deg", degrees: "deg", "°": "deg", "°f": "deg", "°c": "degc",
  inch: "in", inches: "in", in: "in", feet: "ft", cup: "cup", cups: "cup",
});

/** Singular units a count may name. */
const UNITS =
  "night|day|hour|minute|week|month|year|ticket|person|people|user|dollar|mile|kid|child|children|guest|seat|room|bed|bath|item|time";

/** Words that never name a counted thing ("3 of", "2 and"). */
const UNIT_SKIP = new Set([
  "of", "and", "or", "to", "in", "on", "at", "by", "for", "the", "a", "an", "is", "was", "are", "were", "am", "pm",
  "x", "vs", "than", "more", "less", "with", "from", "as", "per", "into", "out", "times", "then", "after", "before",
]);

const PLACE_STOP = new Set([
  "the", "a", "an", "i", "my", "our", "his", "her", "this", "that", "it", "claude", "pr", "ci", "npm", "github",
  // product and service names read like places after "in" / "at" / "from"
  "chrome", "safari", "firefox", "railway", "vercel", "slack", "discord", "reddit", "twitter", "gmail", "google",
  "docs", "drive", "notion", "figma", "linear", "cursor", "codex", "chatgpt", "openai", "anthropic", "haiku",
  "sonnet", "opus", "fable", "desktop", "code", "terminal", "finder", "xcode", "vscode", "macos", "linux", "windows",
  "ios", "android", "iphone", "ipad", "mac", "stripe", "cloudflare", "supabase", "postgres", "sqlite", "bun", "node",
  "typescript", "python", "markdown", "json", "html", "zoom", "teams", "telegram", "whatsapp", "messages", "mail",
  "calendar", "photos", "spotify", "youtube", "amazon", "ebay", "etsy", "airbnb", "uber", "lyft", "excel", "word",
  "sheets", "dropbox", "icloud", "testflight", "app", "store", "web", "api", "cli", "mcp", "sdk",
]);

/** Motion before "to": "flies to Denver" names a place; "mailed the card to Dana" names a recipient. */
const MOTION_TO =
  /\b(?:fl(?:y|ies|ew|ying|ight)|dr(?:ive|ives|ove|iving)|went|go(?:es|ing)?|mov(?:e|es|ed|ing)|travel(?:s|ed|led|ing)?|trip|head(?:s|ed|ing)?|return(?:s|ed|ing)?|relocat(?:e|es|ed|ing)|arriv(?:e|es|ed|ing)|walk(?:s|ed|ing)?|commut(?:e|es|ed|ing))\s+(?:back\s+|out\s+|over\s+|down\s+|up\s+)?(?:to|into)\s+([A-Z][a-z]{2,})/g;
/** A named place with a place word after it ("Elm Street", "Oak clinic"). */
const NAMED_PLACE =
  /\b([A-Z][a-z]{2,})\s+(?:Street|St|Avenue|Ave|Road|Rd|Lane|Ln|Drive|Boulevard|Blvd|Park|Lake|Clinic|clinic|Hospital|hospital|School|school|Mall|Center|Centre|Square|Station|station|Airport|airport|Beach|Valley|Hill|Hills)\b/g;

/** Capitalised words that are not names when they lead a clause. */
const NAME_STOP = new Set([
  "the", "a", "an", "this", "that", "these", "those", "he", "she", "they", "we", "it", "his", "her", "our", "their",
  "my", "your", "its", "owner", "user", "assistant", "everyone", "someone", "nobody", "today", "yesterday",
  "tomorrow", "tonight", "then", "now", "also", "separately", "after", "before", "from", "first", "next", "last",
  "both", "each", "every", "all", "some", "no", "not", "none", "one", "two", "three", "there", "here", "when",
  "while", "what", "who", "why", "how", "and", "but", "or", "so", "if", "it's", "i", "i'm", "release", "build",
  "test", "tests", "run", "runs", "ci", "pr", "prs", "session", "seat", "seats", "note", "memory", "memories",
]);
const NAME_VERB =
  /^(?:is|was|has|had|will|would|can|could|did|does|said|says|told|tells|asked|asks|wants|wanted|starts|started|begins|began|got|gets|went|goes|came|comes|made|makes|took|takes|saw|sees|wrote|writes|sent|sends|left|leaves|turned|turns|moved|moves|loves|likes|hates|needs|[a-z]{3,}(?:ed|es))$/;

/** Weekdays a relay names for itself ("relayed Tuesday"): the day it was told, not the day it happened. */
const RELAY_DATE = /\b(relayed|noted|passed on|written (?:up|down))\s+(?:on\s+)?(?:20\d\d-)?\d{2}-\d{2}\b/gi;
const RELAY_DAY = /(?:relayed|written|noted|logged|posted|reported|recorded|told|passed on)\s+(?:on\s+)?$/i;

const HEDGES =
  /\b(?:seems?|seemingly|guess(?:ed|ing)?|probably|presumably|likely|maybe|perhaps|not asked|inferred|appears? to|might|i think|assum(?:e|ed|ing)|judging (?:by|from)|suggests?|looks like|apparently|from (?:his|her|their|the) (?:[a-z]+ ){0,2}(?:pattern|patterns|history|habits|behaviou?r))\b/;
/** Words before a polar word that flip it ("none of the parts failed" is a pass). */
const POLE_FLIP = /\b(?:none|no|not|never|nothing|nobody|zero|neither|nor|without)\b|n't\b/;

/** "stopped the evening pill": what follows (up to four words) is no longer so. */
const STOP_CLAUSE =
  /\b(?:stopped|quit|ceased|discontinued|gave up|dropped)\s+(?:taking\s+|using\s+|doing\s+)?(?:the\s+|his\s+|her\s+|their\s+|my\s+|our\s+)?((?:[a-z]+\s+){0,3}[a-z]+)/g;
/** Attitudes (likes, wants): a flip is two opinions, not a later state of one thing. */
const ATTITUDES = new Set(["lik", "lov", "want", "prefer", "enjoy", "car", "mind", "trust", "agr", "agre", "hat", "need"]);
const NEGATORS = /\b(?:not|never|no longer|no|isn't|aren't|wasn't|weren't|don't|doesn't|didn't|won't|can't|cannot|hasn't|haven't|hadn't|shouldn't|wouldn't|couldn't)\s+(?:yet\s+|been\s+|be\s+|really\s+|actually\s+|a\s+|an\s+|the\s+)?([a-z]+)/g;
const UN_WORDS = /\b(?:un|in)(played|read|done|resolved|answered|merged|published|sent|seen|tested|finished|checked|verified|opened|shipped|reviewed|signed|paid|confirmed|wired|released)\b/g;
const DONE_MARKERS = /\b(?:done|merged|shipped|published|closed|fixed|landed|deployed|finished|completed|answered|resolved|approved|released|installed|pushed|sent|went live|is live|now live)\b/;
const OPEN_MARKERS = /\b(?:pending|waiting|wait(?:s)? on|not yet|no answer yet|todo|to do|planned|will|next step|blocked|queued|draft|unread|unanswered|asked|proposed|open question|in progress|running)\b/;

const STOP = new Set([
  "the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "at", "by", "with", "from", "is", "was", "are", "were",
  "be", "it", "its", "this", "that", "as", "but", "so", "if", "he", "she", "they", "we", "i", "my", "our", "his", "her",
  "their", "me", "him", "them", "us", "you", "your", "has", "have", "had", "do", "does", "did", "yet", "now", "then",
]);

function stem(w: string): string {
  let s = w;
  if (s.length > 4 && s.endsWith("ies")) s = `${s.slice(0, -3)}y`;
  else if (s.length > 4 && s.endsWith("ied")) s = `${s.slice(0, -3)}y`;
  else if (s.length > 5 && s.endsWith("ing")) s = s.slice(0, -3);
  else if (s.length > 3 && s.endsWith("ed")) s = s.slice(0, -2);
  else if (s.length > 3 && s.endsWith("s") && !s.endsWith("ss")) s = s.slice(0, -1);
  // "like", "likes", "liked" -> "lik": drop a final e so the forms meet.
  return s.length > 3 && s.endsWith("e") ? s.slice(0, -1) : s;
}

/** Marks a word negated by "stopped ..." (the object is the stopped thing itself). */
const STOPPED = "*stopped";

/** Words skipped when looking for what a yes/no is about. */
const OBJ_SKIP = new Set([
  "about", "into", "over", "under", "after", "before", "any", "all", "some", "more", "much", "very", "just", "still",
  "really", "even", "also", "only", "here", "there", "out", "off", "up", "down", "back", "again", "one", "both",
]);

/** The first two content words at or after `from` (same sentence): what a negated or affirmed word is about. */
function firstObject(text: string, from: number): string[] {
  const clause = text.slice(from, from + 80).split(/[.;:!?\n]/)[0] ?? "";
  const out: string[] = [];
  for (const w of (clause.match(/[a-z]+/g) ?? []).slice(0, 6)) {
    if (w.length > 2 && !STOP.has(w) && !OBJ_SKIP.has(w)) out.push(stem(w));
    if (out.length === 2) break;
  }
  return out;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** Extract the particulars a text names. Deterministic, regex-only. */
export function extractParticulars(text: string): Particulars {
  const kin = new Set<string>();
  const days = new Set<string>();
  const weekdays = new Set<string>();
  const times = new Set<string>();
  const versions = new Set<string>();
  const refs = new Set<string>();
  const shas = new Set<string>();
  const storeIds = new Set<string>();
  const runs = new Set<string>();
  const fractions = new Set<string>();
  const decimals = new Set<string>();
  const percents = new Set<string>();
  const numbers = new Set<string>();
  const paths = new Set<string>();
  const negated = new Set<string>();
  const words = new Set<string>();
  const years = new Set<string>();
  const money = new Set<string>();
  const quantities = new Map<string, Set<string>>();
  const places = new Set<string>();
  const roles = new Set<string>();
  const poles = new Set<string>();
  const quotes = new Set<string>();
  const planned = new Set<string>();
  const past = new Set<string>();
  const negObject = new Map<string, string[]>();
  const affObject = new Map<string, string[]>();

  // Work on a copy we blank out as particulars are consumed, so a version's
  // digits are not read again as a decimal and a number.
  let rest = text;
  const take = (re: RegExp, fn: (m: RegExpExecArray) => void): void => {
    rest = rest.replace(re, (...args: unknown[]) => {
      const m = args.slice(0, -2) as unknown as RegExpExecArray;
      fn(m);
      return " ";
    });
  };

  // "(relayed 12-19)", "noted 12-20": the day of the telling, not of the event.
  rest = rest.replace(RELAY_DATE, "$1 ");
  take(/\b(?:mem|ctr|drm|epi|prp|sch|rfl|ent|per)_[0-9a-f]{6,}\b/gi, (m) => storeIds.add(m[0].toLowerCase()));
  take(/(?:~\/|\/Users\/[^/\s]+\/|\b[\w.-]+\/)[\w.\-/]*[\w-]\.[a-z]{1,5}\b|~\/[\w.\-/]+/g, (m) => paths.add(m[0].replace(/^\/Users\/[^/\s]+\//, "~/")));
  take(/\bv?(\d+\.\d+\.\d+)\b/g, (m) => versions.add(m[1] ?? m[0]));
  take(/\b(20\d\d)-(\d{2})-(\d{2})(?:T[\d:.]+Z?)?\b/g, (m) => days.add(`${m[2]}-${m[3]}`));
  take(/\b(\d{2})-(\d{2})\b/g, (m) => {
    const mo = Number(m[1]);
    const d = Number(m[2]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) days.add(`${m[1]}-${m[2]}`);
    else numbers.add(m[1] ?? "").add(m[2] ?? "");
  });
  take(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/gi, (m) => {
    const mo = MONTHS[(m[1] ?? "").toLowerCase()];
    const d = Number(m[2]);
    if (mo !== undefined && d >= 1 && d <= 31) days.add(`${pad2(mo)}-${pad2(d)}`);
  });
  // A clock time; with a zone named ("21:30 UTC", "14:30 MST") it is kept in UTC, marked z.
  const addTime = (h: number, mi: number, zone: string | undefined): void => {
    const off = zone === undefined ? undefined : ZONES[zone.toLowerCase()];
    if (off === undefined) {
      times.add(`${pad2(h)}:${pad2(mi)}`);
      return;
    }
    const t = (((h * 60 + mi - off) % 1440) + 1440) % 1440;
    times.add(`${pad2(Math.floor(t / 60))}:${pad2(t % 60)}z`);
  };
  const ZONE_RE = "(?:\\s*(UTC|GMT|Z|[ECMP][SD]T|AK[SD]T|HST|IST|CES?T|BST|EES?T|WES?T|JST|KST|SGT|HKT|AE[SD]T|NZ[SD]T)\\b)?";
  take(new RegExp(`\\b(\\d{1,2})\\s*(am|pm)\\b${ZONE_RE}`, "gi"), (m) => {
    let h = Number(m[1]);
    const ap = (m[2] ?? "").toLowerCase();
    if (ap === "pm" && h < 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
    addTime(h, 0, m[3]);
  });
  take(new RegExp(`\\b(\\d{1,2}):(\\d{2})(?::\\d{2})?\\s*(am|pm)?\\b${ZONE_RE}`, "gi"), (m) => {
    let h = Number(m[1]);
    const ap = (m[3] ?? "").toLowerCase();
    if (ap === "pm" && h < 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
    if (h <= 23 && Number(m[2]) <= 59) addTime(h, Number(m[2]), m[4]);
  });
  take(/(?:#|\bPR\s*#?|\bpull\/|\bissue\s*#?|\bcard\s*#?)(\d{1,6})\b/gi, (m) => refs.add(m[1] ?? m[0]));
  take(/\b(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b/g, (m) => shas.add(m[0].slice(0, 7)));
  take(/\b(run|lap|round|attempt|wave|phase|step|seed|batch|trial|week|wk|sprint|cohort|episode|season)\s*-?\s*(\d+[a-z]?)\b/gi, (m) => {
    const k = (m[1] ?? "").toLowerCase();
    runs.add(`${k === "wk" ? "week" : k}${(m[2] ?? "").toLowerCase()}`);
  });
  // "Run C", "Lap B": a capital letter names the run.
  take(/\b(Run|Lap|Round|Wave|Phase|Trial|Batch|Arm|Variant|Option|Plan)\s+([A-Z])\b/g, (m) => runs.add(`${(m[1] ?? "").toLowerCase()}${(m[2] ?? "").toLowerCase()}`));
  take(/\b(\d+)\s*(?:of|out of)\s*(\d+)\b/gi, (m) => fractions.add(`${m[1]}/${m[2]}`));
  take(/\b(\d+)\/(\d+)\b/g, (m) => fractions.add(`${m[1]}/${m[2]}`));
  take(/\b(\d+(?:\.\d+)?)\s*%/g, (m) => percents.add(m[1] ?? m[0]));
  // Money as a number: "$1.2k" and "$1,200" are one amount; "$1.2k" is rounded
  // to its last digit, "about $140" to 5%.
  take(new RegExp(`(?:\\b(${APPROX})\\s*)?\\$\\s?(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)\\s*(k|m|million|thousand|bn|billion)?\\b`, "gi"), (m) => {
    const raw = (m[2] ?? "").replace(/,/g, "");
    const unit = (m[3] ?? "").toLowerCase();
    const mult = unit === "k" || unit === "thousand" ? 1e3 : unit === "m" || unit === "million" ? 1e6 : unit === "bn" || unit === "billion" ? 1e9 : 1;
    const v = Number(raw) * mult;
    let tol = mult > 1 ? halfUnit(raw) * mult : 0;
    if (m[1] !== undefined) tol = Math.max(tol, 0.05 * v);
    money.add(numVal(v, tol));
  });
  // Other currencies, by symbol or code, before or after the amount: "eur:300".
  const curOf = (sym: string): string => {
    const t = sym.toLowerCase();
    if (t === "\u20ac" || t.startsWith("eur")) return "eur";
    if (t === "\u00a3" || t === "gbp" || t === "quid") return "gbp";
    if (t === "\u00a5" || t === "jpy" || t === "yen") return "jpy";
    if (t === "\u20b9" || t === "inr" || t.startsWith("rupee")) return "inr";
    if (t === "usd") return "";
    return t.replace(/s$/, "");
  };
  const addMoney = (cur: string, rawIn: string, unitIn: string | undefined, approx: boolean): void => {
    const raw = rawIn.replace(/,/g, "");
    const unit = (unitIn ?? "").toLowerCase();
    const mult = unit === "k" || unit === "thousand" ? 1e3 : unit === "m" || unit === "million" ? 1e6 : 1;
    const v = Number(raw) * mult;
    let tol = mult > 1 ? halfUnit(raw) * mult : 0;
    if (approx) tol = Math.max(tol, 0.05 * v);
    const c = curOf(cur);
    money.add(`${c.length > 0 ? `${c}:` : ""}${numVal(v, tol)}`);
  };
  const AMT = "(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)";
  take(new RegExp(`(?:\\b(${APPROX})\\s*)?(\u20ac|\u00a3|\u00a5|\u20b9|\\b(?:EUR|GBP|JPY|INR|CAD|AUD|CHF|USD|NZD|SEK|NOK|DKK|MXN)\\b)\\s?${AMT}\\s*(k|m|million|thousand)?\\b`, "gi"), (m) =>
    addMoney(m[2] ?? "", m[3] ?? "", m[4], m[1] !== undefined),
  );
  take(new RegExp(`(?:\\b(${APPROX})\\s*)?\\b${AMT}\\s*(k|m|million|thousand)?\\s*(EUR|GBP|JPY|INR|CAD|AUD|CHF|USD|NZD|SEK|NOK|DKK|MXN|euros?|yen|rupees?|quid|pounds? sterling)\\b`, "gi"), (m) =>
    addMoney((m[4] ?? "").replace(/ sterling$/i, "").replace(/^pounds?$/i, "gbp"), m[2] ?? "", m[3], m[1] !== undefined),
  );
  take(/\b((?:19|20)\d\d)\b(?![.,]\d)/g, (m) => years.add(m[1] ?? m[0]));
  take(/\b(\d+\.\d+)\b/g, (m) => decimals.add(m[1] ?? m[0]));
  take(/\b(\d{1,3}(?:,\d{3})+|\d{2,})\b/g, (m) => numbers.add((m[1] ?? m[0]).replace(/,/g, "")));

  const lower = text.toLowerCase();
  const pets = new Set<string>();
  // In-law, ex- and step- kin are other people than the base kin word: read
  // them whole first and blank them, so "mother-in-law" is not also "mother".
  const kinText = lower
    .replace(/\b([a-z]+)[- ]in[- ]laws?\b/g, (w, k: string) => {
      const b = KIN[k];
      if (b === undefined) return w;
      kin.add(`${b}-in-law`);
      return " ";
    })
    .replace(/\b(ex|step|half|god)[- ]?([a-z]+)\b/g, (w, pre: string, k: string) => {
      const b = KIN[k] ?? (k === "kid" || k === "child" ? "child" : k === "partner" ? "partner" : undefined);
      if (b === undefined) return w;
      kin.add(`${pre}-${b}`);
      return " ";
    });
  for (const m of kinText.matchAll(/[a-z]+(?:['\u2019][a-z]*)?/g)) {
    // "son's", "son\u2019s", "sons'": the possessive names the same person.
    const k = KIN[m[0].replace(/['\u2019](?:s)?$/, "")];
    if (k !== undefined) kin.add(k);
  }
  for (const m of lower.matchAll(/[a-z]+(?:['\u2019][a-z]*)?/g)) {
    const w = m[0].replace(/['\u2019](?:s)?$/, "");
    const pet = PETS[w];
    if (pet !== undefined) pets.add(pet);
    if (ROOMS.has(w)) places.add(w);
    const r = ROLES.has(w) ? w : w.endsWith("s") && ROLES.has(w.slice(0, -1)) ? w.slice(0, -1) : null;
    if (r !== null) roles.add(r);
    // "sold out" is about the stock, not a sale by the owner.
    const pole = w === "sold" && /^[\s-]+out\b/.test(lower.slice((m.index ?? 0) + m[0].length)) ? undefined : POLES[w];
    if (pole !== undefined) {
      // "none of the parts failed" is a pass: a negator earlier in the clause flips the pole.
      const before = lower.slice(Math.max(0, (m.index ?? 0) - 60), m.index ?? 0).split(/[.;:!?\n]/).pop() ?? "";
      const flip = POLE_FLIP.test(before.split(/\s+/).filter((x) => x.length > 0).slice(-7).join(" "));
      poles.add(flip ? `${pole.slice(0, -1)}${pole.endsWith("+") ? "-" : "+"}` : pole);
    }
  }
  // Two-word poles: "turned down" an offer, "let the clerk go", "laid off".
  if (/\bturn(?:ed|s)? down\b/.test(lower)) poles.add("approve:-");
  if (/\blet (?:[a-z]+ ){1,4}go\b|\blaid off\b/.test(lower)) poles.add("hire:-");
  if (/\bmade it (?:to|in)\b|\bshowed up\b/.test(lower)) poles.add("attend:+");
  // Counted things: a number (digits or a word) and the word it counts.
  const numWord = Object.keys(NUMBER_WORDS).join("|");
  // The counted word is a plural noun ("3 nights", "212 active users") or a
  // unit ("1 night", "45 minutes"), one adjective allowed between.
  // The key is the noun with its modifier: "22 new volunteers" and "212
  // volunteers" count different things (new ones, all of them), not one thing twice.
  const qre = new RegExp(
    `(?:^|[^\\w.:/#$-])(?:(${APPROX})\\s*)?(\\d{1,3}(?:,\\d{3})+|\\d+|${numWord})\\s+(?:([a-z-]+)\\s+)??((?:[a-z-]+[^s\\W]s)|${UNITS})\\b`,
    "g",
  );
  for (const m of lower.matchAll(qre)) {
    const raw = m[2] ?? "";
    const unitWord = m[4] ?? "";
    if (UNIT_SKIP.has(unitWord) || STOP.has(unitWord) || MONTHS[unitWord] !== undefined) continue;
    if (/^(?:19|20)\d\d$/.test(raw)) continue;
    const n = Number(NUMBER_WORDS[raw] ?? raw.replace(/,/g, ""));
    const v = numVal(n, m[1] !== undefined ? Math.max(1, 0.05 * n) : 0);
    const mod = m[3] !== undefined && !STOP.has(m[3]) && !UNIT_SKIP.has(m[3]) ? `${stem(m[3])} ` : "";
    const unit = `${mod}${stem(unitWord.replace(/-.*$/, ""))}`;
    const set = (quantities.get(unit) as Set<string> | undefined) ?? new Set<string>();
    set.add(v);
    quantities.set(unit, set);
  }
  // Measures: a number and its unit ("12 kg", "2.5 mi", "40mg"), keyed by the unit.
  for (const m of lower.matchAll(MEASURE)) {
    const u = MEASURE_UNIT[(m[3] ?? "").replace(/\.$/, "")] ?? (m[3] ?? "");
    const n = Number((m[2] ?? "").replace(/,/g, ""));
    const v = numVal(n, m[1] !== undefined ? Math.max(halfUnit(m[2] ?? ""), 0.05 * n) : 0);
    const key = `unit:${u}`;
    const set = (quantities.get(key) as Set<string> | undefined) ?? new Set<string>();
    set.add(v);
    quantities.set(key, set);
  }
  // Named places: a capitalised word after a place preposition ("in Boise"),
  // after motion and "to" ("flies to Denver"; "mailed it to Dana" is a
  // recipient), or before a place word ("Elm Street", "the Oak clinic").
  const addPlace = (raw: string | undefined): void => {
    const w = (raw ?? "").toLowerCase();
    if (w.length === 0 || PLACE_STOP.has(w) || MONTHS[w] !== undefined || WEEKDAYS[w] !== undefined) return;
    if (KIN[w] !== undefined || ROLES.has(w)) return;
    places.add(w);
  };
  for (const m of text.matchAll(/\b(?:in|at|from|near|visit(?:ing|ed|s)?)\s+([A-Z][a-z]{2,})\b/g)) addPlace(m[1]);
  for (const m of text.matchAll(MOTION_TO)) addPlace(m[1]);
  for (const m of text.matchAll(NAMED_PLACE)) addPlace(m[1]);
  // Names in subject or possessive position ("Ondrel starts", "Ondrel's
  // shift", "Grandma Ilvane"), not words that also appear in lower case.
  const names = new Set<string>();
  for (const m of text.matchAll(/\b([A-Z][a-z]{2,})(['\u2019]s\b)?(?:\s+([a-z]+))?/g)) {
    const w = (m[1] ?? "").toLowerCase();
    const titled = /\b(?:grandma|grandpa|aunt|uncle|cousin|mr|mrs|ms|dr)\.?\s+$/i.test(text.slice(Math.max(0, (m.index ?? 0) - 10), m.index ?? 0));
    if (m[2] === undefined && !titled && !NAME_VERB.test(m[3] ?? "")) continue;
    if (NAME_STOP.has(w) || PLACE_STOP.has(w) || places.has(w) || MONTHS[w] !== undefined || WEEKDAYS[w] !== undefined) continue;
    if (KIN[w] !== undefined || ROLES.has(w) || PETS[w] !== undefined || POLES[w] !== undefined) continue;
    if (new RegExp(`\\b${w}\\b`).test(text)) continue;
    names.add(w);
  }
  // Quoted phrases (straight or curly); an apostrophe inside a word (i'll) does not close one.
  for (const m of text.matchAll(/(?:^|[\s(:\[])['"\u2018\u201c]((?:[^'"\u2019\u201d\n]|['\u2019](?=[a-z]))[^\n]{2,160}?)['"\u2019\u201d](?=[\s.,;:)!?\]]|$)/g)) {
    const q = (m[1] ?? "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
    if (q.split(" ").length >= 2) quotes.add(q);
  }
  for (const m of lower.matchAll(/\b(?:plan(?:s|ned|ning)?|going|intends?|aims?|wants?|needs?|will|to-do:?)\s+(?:to\s+)?(?:be\s+)?([a-z]{3,})/g)) {
    const w = m[1] ?? "";
    if (!STOP.has(w)) planned.add(stem(w));
  }
  for (const w of lower.match(/\b[a-z]{3,}ed\b/g) ?? []) past.add(stem(w));
  for (const w of text.match(/\b[A-Za-z]+\b/g) ?? []) {
    const l = w.toLowerCase();
    const day = WEEKDAYS[l];
    if (day === undefined) continue;
    // Short forms only when capitalised ("Thu", not "sun" or "wed" in prose).
    if (l.length <= 5 && !/^[A-Z]/.test(w)) continue;
    weekdays.add(day);
  }
  // "relayed Tuesday": the day of the telling, not of the event.
  for (const m of text.matchAll(/\b(?:Mon|Tues?|Wed(?:nes)?|Thu(?:rs?)?|Fri|Satur|Sun)(?:day)?\b/gi)) {
    if (RELAY_DAY.test(text.slice(Math.max(0, (m.index ?? 0) - 24), m.index ?? 0))) {
      const d = WEEKDAYS[m[0].toLowerCase()];
      if (d !== undefined) weekdays.delete(d);
    }
  }
  const relDays = new Set<number>();
  if (/\b(?:yesterday|last night)\b/.test(lower)) relDays.add(-1);
  if (/\b(?:today|tonight|this (?:morning|afternoon|evening))\b/.test(lower)) relDays.add(0);
  if (/\btomorrow\b/.test(lower)) relDays.add(1);
  const another = new Set<string>();
  for (const m of lower.matchAll(/\b(?:another|yet another|one more|a second|a new)\s+(?:[a-z]+\s+)?([a-z]{3,})/g)) another.add(stem(m[1] ?? ""));
  for (const m of lower.matchAll(/\b(?:another|yet another|one more|a second|a new)\s+([a-z]{3,})/g)) another.add(stem(m[1] ?? ""));

  for (const m of lower.matchAll(NEGATORS)) {
    const w = m[1] ?? "";
    if (w.length > 2 && !STOP.has(w)) {
      const sw = stem(w);
      negated.add(sw);
      if (!negObject.has(sw)) negObject.set(sw, firstObject(lower, (m.index ?? 0) + m[0].length));
    }
  }
  // "stopped the evening pill": the thing stopped is negated, word by word.
  for (const m of lower.matchAll(STOP_CLAUSE)) {
    const ws = (m[1] ?? "").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w) && !OBJ_SKIP.has(w));
    for (const w of ws) {
      const sw = stem(w);
      negated.add(sw);
      if (!negObject.has(sw)) negObject.set(sw, [STOPPED]);
    }
  }
  for (const m of lower.matchAll(UN_WORDS)) negated.add(stem(m[1] ?? ""));
  // Affirmed words: every content word, minus the slots that were negated.
  const negSpans = lower.replace(NEGATORS, " ").replace(UN_WORDS, " ").replace(STOP_CLAUSE, " ");
  for (const m of negSpans.matchAll(/[a-z]+/g)) {
    const w = m[0];
    if (w.length > 2 && !STOP.has(w)) {
      const sw = stem(w);
      words.add(sw);
      if (!affObject.has(sw)) affObject.set(sw, firstObject(negSpans, (m.index ?? 0) + w.length));
    }
    const n = NUMBER_WORDS[w];
    if (n !== undefined && n.length >= 2) numbers.add(n);
  }

  // Months named without a day ("in March", "early December"); "may" only after a time preposition.
  const months = new Set<string>();
  for (const m of text.matchAll(/\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\b\.?(?!\s*\d)/g)) {
    const w = (m[1] ?? "").toLowerCase();
    if (w === "may" && !/\b(?:in|of|by|since|until|till|early|late|mid|next|last|this|through)\s+$/i.test(text.slice(Math.max(0, (m.index ?? 0) - 10), m.index ?? 0))) continue;
    if ((w === "march" || w === "mar") && /^\s+(?:on|to|in|into|through)\b/i.test(text.slice((m.index ?? 0) + m[0].length))) continue;
    const mo = MONTHS[w];
    if (mo !== undefined) months.add(pad2(mo));
  }
  // Capitalised words that do not lead a sentence: names, products, places the slots may not know.
  const caps = new Set<string>();
  for (const m of text.matchAll(/\b[A-Z][a-z]{2,}\b/g)) {
    const before = text.slice(0, m.index ?? 0).trimEnd();
    if (before.length === 0 || /[.!?:;\n(\[\-\u2014"'\u201c]$/.test(before)) continue;
    caps.add(m[0].toLowerCase());
  }

  const tokens = new Set<string>();
  for (const w of lower.match(/[a-z]+|\d+(?:[.:]\d+)*/g) ?? []) {
    const num = NUMBER_WORDS[w];
    if (num !== undefined) tokens.add(num);
    else if (/^\d/.test(w)) tokens.add(w);
    else if (w.length > 2 && !STOP.has(w)) tokens.add(stem(w));
  }

  return {
    tokens,
    months,
    caps,
    kin, days, weekdays, times, versions, refs, shas, storeIds, runs, fractions, decimals, percents, numbers, paths,
    negated, words,
    done: DONE_MARKERS.test(lower),
    open: OPEN_MARKERS.test(lower),
    years, money, quantities, places, roles, poles, quotes, planned, past, negObject, affObject,
    hedged: HEDGES.test(lower),
    pets, names, relDays, another,
    shares: new Set([
      ...[...percents].map((x) => String(Math.round(Number(x)))),
      ...[...fractions].map((f) => {
        const [x, y] = f.split("/").map(Number);
        return y !== undefined && x !== undefined && y > 0 && x <= y ? String(Math.round((100 * x) / y)) : `f${f}`;
      }),
    ]),
    // The seat's own lifecycle: "closed this session", "this session ended".
    thisSession: /\b(?:clos|end|wrapp|finish|open|start)(?:ed|s|ing)? (?:this|the current) (?:session|seat|chat)\b|\bthis (?:session|seat|chat) (?:closed|ended|wrapped)\b/.test(lower),
    // A clause that opens on a cue for a separate item.
    separateItem: /(?:^|[.;:!?\n]\s*)(?:separately|unrelated(?:ly)?|on another note|in other news|side note|another thing)\b(?![-\w])/.test(lower),
    scheduled: /\b(?:scheduled|booked (?:for|in)|is set for|upcoming|coming up|is planned|planned for)\b/.test(lower),
    happened: /\b(?:happened|took place|went (?:well|fine|ok|okay|smoothly)|was held|is done|got done|came and went)\b/.test(lower),
  };
}

// ---------------------------------------------------------------------------
// Comparing particulars
// ---------------------------------------------------------------------------

function inter<T>(a: ReadonlySet<T>, b: ReadonlySet<T>): number {
  let n = 0;
  for (const x of a) if (b.has(x)) n += 1;
  return n;
}

/** Both sides name the slot and share nothing in it. */
function disjoint<T>(a: ReadonlySet<T>, b: ReadonlySet<T>): boolean {
  return a.size > 0 && b.size > 0 && inter(a, b) === 0;
}

/**
 * Keyed values: both sides name the slot and EACH holds a value the other
 * lacks. One shared value does not hide a differing one ($45 deposit on both,
 * $300 vs $360 total); a value only one side adds is a union, not a conflict.
 */
function differs<T>(a: ReadonlySet<T>, b: ReadonlySet<T>, eq: (x: T, y: T) => boolean = (x, y) => x === y): boolean {
  if (a.size === 0 || b.size === 0) return false;
  const lacks = (xs: ReadonlySet<T>, ys: ReadonlySet<T>): boolean => [...xs].some((x) => ![...ys].some((y) => eq(x, y)));
  return lacks(a, b) && lacks(b, a);
}

/**
 * A keyed conflict is hard when nothing is shared, or when both sides are
 * short lists (a fact naming one or two days, amounts, counts). Two long
 * lists that share some values and each add others are narratives with
 * context: soft, a judge reads them.
 */
const KEYED_SHORT = 2;
function keyedConflict<T>(a: ReadonlySet<T>, b: ReadonlySet<T>, eq?: (x: T, y: T) => boolean): "hard" | "soft" | null {
  if (!differs(a, b, eq)) return null;
  const e = eq ?? ((x: T, y: T) => x === y);
  const shared = [...a].some((x) => [...b].some((y) => e(x, y)));
  return !shared || (a.size <= KEYED_SHORT && b.size <= KEYED_SHORT) ? "hard" : "soft";
}

/** Clock times agree when equal; a zoned and an unzoned time agree when they differ by whole hours (a zone shift). */
function timesAgree(x: string, y: string): boolean {
  const zx = x.endsWith("z");
  const zy = y.endsWith("z");
  if (zx === zy) return x === y;
  return x.slice(3, 5) === y.slice(3, 5);
}
/** Times close enough to be one moment relayed twice: within the drift, or a zone shift give or take the drift. */
function timesNear(x: string, y: string): boolean {
  if (timesAgree(x, y)) return true;
  if (x.endsWith("z") !== y.endsWith("z")) {
    const d = Math.abs(Number(x.slice(3, 5)) - Number(y.slice(3, 5)));
    return Math.min(d, 60 - d) <= 10;
  }
  return minTimeGap(new Set([x]), new Set([y])) <= SAME_TUNABLES.TIME_DRIFT_MIN;
}

export interface Comparison {
  /** The first slot both sides fill differently, or null. */
  readonly conflict: string | null;
  /** Every slot both sides fill differently, in the order checked. */
  readonly conflicts: readonly string[];
  /** Words negated on one side and affirmed on the other (the yes/no slot). */
  readonly flipped: readonly string[];
  /** when:time conflicts with a time further than TIME_DRIFT_MIN from every time on the other side. */
  readonly timeHard: boolean;
  /** Keyed slots where long lists share some values and each adds others (soft: judge reads). */
  readonly partial: readonly string[];
  /** Strong shared anchors (ids, shas, refs, versions, paths, runs). */
  readonly sharedStrong: number;
  /** All shared particular tokens (strong + days, times, numbers...). */
  readonly sharedAll: number;
  /** sharedAll over the smaller side's particular count (0..1). */
  readonly coverage: number;
  /** Particular kinds only the given side holds (for carry). */
  readonly onlyA: readonly string[];
  readonly onlyB: readonly string[];
  /** Strong anchors only one side names (a second topic rides along). */
  readonly onlyStrongA: number;
  readonly onlyStrongB: number;
}

const STRONG_SLOTS = ["shas", "storeIds", "refs", "versions", "paths", "runs"] as const;
const WEAK_SLOTS = ["days", "times", "fractions", "decimals", "percents", "numbers"] as const;
type Slot = (typeof STRONG_SLOTS)[number] | (typeof WEAK_SLOTS)[number];

function slotSize(p: Particulars, s: Slot): number {
  return p[s].size;
}

/**
 * Where two particular sets disagree. Each rule names a KIND of particular,
 * and fires only when BOTH sides fill that slot: a detail only one side holds
 * is a union (carry it), not a conflict.
 */
export function compareParticulars(pa: Particulars, pb: Particulars): Comparison {
  const conflicts: string[] = [];
  const flag = (name: string): void => {
    if (!conflicts.includes(name)) conflicts.push(name);
  };
  const partial: string[] = [];
  // Keyed slots veto at any list length (a differing amount, count or day is
  // never context); a caller may pass always=false to soften long lists.
  const keyed = <T>(name: string, a: ReadonlySet<T>, b: ReadonlySet<T>, eq?: (x: T, y: T) => boolean, always = true): void => {
    const k = keyedConflict(a, b, eq);
    if (k === "hard" || (k === "soft" && always)) flag(name);
    else if (k === "soft" && !partial.includes(name)) partial.push(name);
  };
  // who
  keyed("who:kin", pa.kin, pb.kin);
  // An in-law, ex- or step- kin on one side against the bare kin word on the
  // other is two people, even when the title repeats the bare word.
  const qualified = (x: Particulars, y: Particulars): boolean =>
    [...x.kin].some((k) => {
      const base = /-in-law$/.test(k) ? k.replace(/-in-law$/, "") : /^(?:ex|step|half|god)-/.test(k) ? k.replace(/^[a-z]+-/, "") : null;
      return base !== null && y.kin.has(base) && !y.kin.has(k);
    });
  if (qualified(pa, pb) || qualified(pb, pa)) flag("who:kin");
  keyed("who:pet", pa.pets, pb.pets);
  // when
  keyed("when:day", pa.days, pb.days);
  if (differs(pa.weekdays, pb.weekdays) && !(inter(pa.days, pb.days) > 0 && !differs(pa.days, pb.days))) {
    flag("when:weekday");
  }
  // which / how many
  keyed("which:version", pa.versions, pb.versions);
  keyed("how-many:fraction", pa.fractions, pb.fractions);
  if (disjoint(pa.storeIds, pb.storeIds)) flag("which:memory-ref");
  keyed("which:run", pa.runs, pb.runs);
  if (disjoint(pa.refs, pb.refs)) flag("which:numbered-item");
  if (disjoint(pa.shas, pb.shas)) flag("which:commit");
  if (disjoint(pa.decimals, pb.decimals)) flag("how-many:value");
  if (disjoint(pa.percents, pb.percents)) flag("how-many:percent");
  // A share told as a percent on one side and "N of M" on the other.
  const pctOnly = (p: Particulars): boolean => p.percents.size > 0 && p.fractions.size === 0;
  const fracOnly = (p: Particulars): boolean => p.fractions.size > 0 && p.percents.size === 0;
  if ((pctOnly(pa) && fracOnly(pb)) || (fracOnly(pa) && pctOnly(pb))) {
    keyed("how-many:share", pa.shares, pb.shares, (x, y) => x === y || Math.abs(Number(x) - Number(y)) <= 2);
  }
  keyed("how-many:money", pa.money, pb.money, valuesAgree, true);
  keyed("when:year", pa.years, pb.years);
  // Clock times: hard when a time on each side is far from every time on the
  // other; a relay's drift (or a zone shift) is soft.
  let timeHard = false;
  if (differs(pa.times, pb.times, timesAgree)) {
    flag("when:time");
    timeHard = differs(pa.times, pb.times, timesNear);
  }
  // Counted things: the same noun (and modifier) with a different count, however
  // many other values the two sides share; a relay's rounding ("about 140") agrees.
  for (const [unit, va] of pa.quantities) {
    const vb = pb.quantities.get(unit);
    if (vb !== undefined) keyed("how-many:count", va, vb, valuesAgree, true);
  }
  // when: months named without a day, against the other side's months (or its days' months).
  // when: months named without a day ("in March" vs "in April"), both sides naming one.
  keyed("when:month", pa.months, pb.months);
  // where / who (roles). A city against its region, or a trade against a
  // loose role word, may be one place or person told at two levels: soft.
  const unmatched = <T>(x: ReadonlySet<T>, y: ReadonlySet<T>): T[] => [...x].filter((v) => !y.has(v));
  const levels = (x: string[], y: string[], loose: (v: string) => boolean): boolean =>
    x.length > 0 && y.length > 0 && ((x.every(loose) && !y.some(loose)) || (y.every(loose) && !x.some(loose)));
  if (differs(pa.places, pb.places) && levels(unmatched(pa.places, pb.places), unmatched(pb.places, pa.places), (v) => REGIONS.has(v))) {
    if (!partial.includes("where:place-level")) partial.push("where:place-level");
  } else keyed("where:place", pa.places, pb.places);
  if (differs(pa.roles, pb.roles) && levels(unmatched(pa.roles, pb.roles), unmatched(pb.roles, pa.roles), (v) => GENERIC_ROLES.has(v))) {
    if (!partial.includes("who:role-level")) partial.push("who:role-level");
  } else keyed("who:role", pa.roles, pb.roles);
  // Names without a person card: soft (seat and tool names read like names too).
  if (differs(pa.names, pb.names) && !partial.includes("who:name")) partial.push("who:name");
  // yes / no without a negator: opposite poles of one axis (loves / hates).
  for (const x of pa.poles) {
    const axis = x.slice(0, -1);
    const other = `${axis}${x.endsWith("+") ? "-" : "+"}`;
    if (pb.poles.has(other) && !pb.poles.has(x) && !pa.poles.has(other)) {
      flag("yes-no:antonym");
      break;
    }
  }
  // yes / no: a word negated on one side and affirmed on the other.
  const flipped: string[] = [];
  for (const w of pa.negated) {
    if (pb.words.has(w) && !pb.negated.has(w) && !pa.words.has(w)) flipped.push(w);
  }
  for (const w of pb.negated) {
    if (pa.words.has(w) && !pa.negated.has(w) && !pb.words.has(w)) flipped.push(w);
  }
  if (flipped.length > 0) flag("yes-no:negation");

  let sharedStrong = 0;
  let onlyStrongA = 0;
  let onlyStrongB = 0;
  for (const s of STRONG_SLOTS) {
    const n = inter(pa[s], pb[s]);
    sharedStrong += n;
    onlyStrongA += pa[s].size - n;
    onlyStrongB += pb[s].size - n;
  }
  let sharedAll = sharedStrong;
  for (const s of WEAK_SLOTS) sharedAll += inter(pa[s], pb[s]);
  let sizeA = 0;
  let sizeB = 0;
  const onlyA: string[] = [];
  const onlyB: string[] = [];
  for (const s of [...STRONG_SLOTS, ...WEAK_SLOTS]) {
    sizeA += slotSize(pa, s);
    sizeB += slotSize(pb, s);
    if ([...pa[s]].some((x) => !(pb[s] as ReadonlySet<string>).has(x))) onlyA.push(s);
    if ([...pb[s]].some((x) => !(pa[s] as ReadonlySet<string>).has(x))) onlyB.push(s);
  }
  const small = Math.min(sizeA, sizeB);
  return {
    conflict: conflicts[0] ?? null,
    conflicts,
    timeHard,
    partial,
    flipped,
    sharedStrong,
    sharedAll,
    coverage: small === 0 ? 0 : sharedAll / small,
    onlyA,
    onlyB,
    onlyStrongA,
    onlyStrongB,
  };
}

// ---------------------------------------------------------------------------
// The verdict
// ---------------------------------------------------------------------------

/** Rows that are experiences or standing claims: never merge candidates. */
export function notACandidate(m: SameMemory): string | null {
  if (m.type === "schema") return "schema-row";
  if (m.type === "episode") return "episode";
  if (m.type !== "memory") return `type:${m.type}`;
  if (m.source === "episode") return "chapter";
  if (m.source === "reflection") return "reflection";
  if (m.source === "dreamed") return "dream";
  if (m.experience) return "experience";
  return null;
}

export const SAME_TUNABLES = {
  /** One event told twice is written within this gap (tier 1). */
  MERGE_WINDOW_MS: 3 * 3_600_000,
  /** Tier 1: close in meaning, at least one shared particular, half the smaller side's particulars shared. */
  COS_CLOSE: 0.85,
  COVERAGE_CLOSE: 0.5,
  /** Tier 2: further in meaning, but a shared strong anchor, 3+ shared particulars, most of them shared, written soon after. */
  COS_ANCHORED: 0.75,
  SHARED_ANCHORED: 3,
  COVERAGE_ANCHORED: 0.75,
  ANCHORED_WINDOW_MS: 3_600_000,
  ANCHORED_LEN_RATIO: 2,
  /** Near-identical text: merges inside a day, still subject to every conflict rule
   *  (a templated weekly or per-run row is near-identical a week apart). */
  COS_NEAR_COPY: 0.95,
  NEAR_COPY_WINDOW_MS: 24 * 3_600_000,
  /** Quoted words reworded this soon, this close: the earlier wording is now wrong (newer). */
  COS_QUOTE_REWRITE: 0.8,
  /** Clock times this close (minutes) may be one event seen twice; further apart they decide. */
  TIME_DRIFT_MIN: 60,
  /** A judge reads only pairs written within this gap. */
  JUDGE_WINDOW_MS: 24 * 3_600_000,
  QUOTE_SWAP_MAX: 2,
  /** A same-seat rewrite (headline reworded minutes later): newer, not merge. */
  COS_REWRITE: 0.9,
  REWRITE_WINDOW_MS: 30 * 60_000,
  /** A same-seat yes/no flip ("not done" -> "done") this close and this soon is a later state. */
  COS_FLIP: 0.8,
  FLIP_WINDOW_MS: 2 * 86_400_000,
  /** Longer texts carry negators about other things; their flips go to judgement. */
  FLIP_MAX_CHARS: 600,
  /** One-for-one swap guard: at most this many unshared tokens on each side, against at least this many shared. */
  SWAP_MAX: 2,
  SWAP_MIN_SHARED: 4,
  /** Prose bundle guard: a sentence of at least this many content words sharing under this fraction with the other side. */
  STRAY_MIN_WORDS: 6,
  STRAY_MAX_OVERLAP: 0.15,
  /** Notes this short state one fact: names in them are who it is about. */
  SHORT_NOTE_CHARS: 240,
  /** A relay by another seat inside this gap may differ in its stamped day or its said-by label (soft). */
  RELAY_WINDOW_MS: 3 * 3_600_000,
  /** Same-batch siblings: one seat writing several rows inside this gap. */
  BATCH_GAP_MS: 90_000,
} as const;

function fullText(m: SameMemory): string {
  return m.title !== null && m.title.length > 0 ? `${m.title}\n${m.body}` : m.body;
}

function later(a: SameMemory, b: SameMemory): SameMemory {
  const ta = a.createdAt ?? 0;
  const tb = b.createdAt ?? 0;
  if (ta !== tb) return ta > tb ? a : b;
  return a.id > b.id ? a : b;
}

function fuller(a: SameMemory, b: SameMemory): SameMemory {
  const la = fullText(a).length;
  const lb = fullText(b).length;
  if (la !== lb) return la > lb ? a : b;
  return later(a, b);
}

/**
 * The checker. Order matters and is the whole design:
 *   1. not a candidate / already linked  -> skip
 *   2. any conflicting particular        -> apart (or newer for a status move)
 *   3. enough shared particulars         -> merge (cross-seat) / newer (same seat)
 *   4. otherwise                         -> apart
 */
export function sameVerdict(input: SamePairInput, pa?: Particulars, pb?: Particulars): SameVerdict {
  const base = arithmeticVerdict(input, pa, pb);
  if (base.judgeable !== true) return base;
  const j = input.judge;
  const opinions: readonly SameJudgeOpinion[] =
    j === undefined || j === null ? [] : Array.isArray(j) ? (j as readonly SameJudgeOpinion[]) : [j as SameJudgeOpinion];
  return applyJudges(base, opinions, input.a, input.b);
}

/** Judge samples a merge needs, each merge/high with a merge kind. */
export const JUDGE_SAMPLES = 2;
/** The judge's own deciding kinds that allow a merge / a newer. Any other kind is apart. */
const MERGE_KINDS = new Set(["same-event", "same-fact-union"]);
const NEWER_KINDS = new Set(["status-moved", "wording-replaced"]);

/**
 * Fold judge samples into a judgeable arithmetic verdict. No judgeable pair
 * merges or turns newer without them: a looser-tier arithmetic merge with
 * fewer than JUDGE_SAMPLES opinions (judge off, budget out, a failed or
 * timed-out call) stays apart. The judge's own deciding kind is binding: a
 * bundle, a which-instance, a different topic, particular or source is apart
 * whatever verdict it came with. A merge needs every sample to say merge with
 * high confidence and a merge kind; a newer likewise, and keeps the later side.
 * The judge never sees a pair a hard particular decided (not judgeable).
 */
export function applyJudges(base: SameVerdict, js: readonly SameJudgeOpinion[], a: SameMemory, b: SameMemory): SameVerdict {
  const tag = (s: string): string => `judge:${s}`;
  const apartBy = (decidedBy: string): SameVerdict => ({ verdict: "apart", keep: null, carry: null, decidedBy, judgeable: true });
  if (js.length === 0) {
    return base.verdict === "merge" || base.verdict === "newer" ? apartBy(`needs-judge:${base.decidedBy}`) : base;
  }
  // A binding kind on any sample: apart, whatever its verdict.
  const blocking = js.find((j) => !MERGE_KINDS.has(j.decidedBy) && !NEWER_KINDS.has(j.decidedBy));
  const first = js[0]!;
  const wantsMerge = js.every((j) => j.verdict === "merge" && j.confidence === "high" && MERGE_KINDS.has(j.decidedBy));
  const wantsNewer = js.every((j) => j.verdict === "newer" && j.confidence === "high" && NEWER_KINDS.has(j.decidedBy));
  if (blocking !== undefined) return apartBy(tag(blocking.decidedBy));
  if (js.length < JUDGE_SAMPLES) {
    return wantsMerge || wantsNewer ? apartBy(tag("one-sample")) : apartBy(tag(first.decidedBy));
  }
  if (wantsMerge) {
    // Where arithmetic saw a second topic (an anchor, a sentence or a quote
    // only one side holds), a "union" merge would fold that topic in: a
    // bundle. There only a one-event reading merges.
    if (BUNDLE_RISK.has(base.decidedBy) && js.some((j) => j.decidedBy !== "same-event")) return apartBy(tag("union-over-second-topic"));
    // A later-state candidate has a particular that moved: newer or apart, never merge.
    if (LATER_STATE.has(base.decidedBy)) return apartBy(tag("no-merge-over-a-moved-particular"));
    // A merge keeps the side every sample names, unless it is plainly the
    // shorter note (then the fuller one); the other side's particulars ride along as carry.
    const named = new Set(js.map((j) => j.keep));
    const pick = named.size === 1 && (first.keep === a.id || first.keep === b.id) ? (first.keep === a.id ? a : b) : null;
    const other = pick === a ? b : a;
    const keep = pick !== null && fullText(pick).length >= KEEP_SHORT_RATIO * fullText(other).length ? pick : fuller(a, b);
    return { verdict: "merge", keep: keep.id, carry: base.verdict === "merge" ? base.carry : null, decidedBy: tag(first.decidedBy), judgeable: true };
  }
  if (wantsNewer) {
    // A newer fades one side: never over a batch sibling or a note that also
    // carries a second item, and only toward the side every sample names as
    // current (a stale relay may be the later-written one).
    if (base.batchSibling === true) return apartBy(tag("newer-over-batch-sibling"));
    const keeps = new Set(js.map((j) => j.keep));
    const keep = first.keep;
    if (keeps.size !== 1 || keep === null || (keep !== a.id && keep !== b.id)) return apartBy(tag("newer-keep-split"));
    const fadedId = keep === a.id ? b.id : a.id;
    if ((base.secondItemIn ?? []).includes(fadedId)) return apartBy(tag("newer-over-bundle"));
    // A status moves from open to done: keeping a still-open note over one
    // that says done keeps the stale relay.
    const [kept, faded] = keep === a.id ? [a, b] : [b, a];
    const pk = extractParticulars(fullText(kept));
    const pf = extractParticulars(fullText(faded));
    if (pk.open && pf.done && !pf.open) return apartBy(tag("newer-keeps-open-over-done"));
    return { verdict: "newer", keep, carry: null, decidedBy: tag(first.decidedBy), judgeable: true };
  }
  const split = js.some((j) => j.verdict !== first.verdict || j.confidence !== first.confidence);
  return apartBy(tag(split ? "samples-split" : first.decidedBy));
}

/** A judge-named keep side shorter than this share of the other is overruled by the fuller side. */
const KEEP_SHORT_RATIO = 0.6;

/** One opinion (kept for callers with a single sample): never enough for a merge or newer. */
export function applyJudge(base: SameVerdict, j: SameJudgeOpinion, a: SameMemory, b: SameMemory): SameVerdict {
  return applyJudges(base, [j], a, b);
}

/** Soft guards that mean one side may carry a second topic of its own. */
const BUNDLE_RISK = new Set(["which:second-topic", "which:second-topic-prose", "which:quote"]);
/** Later-state candidates: a particular moved, so the judge may say newer or apart only. */
const LATER_STATE = new Set(["yes-no:status-moved", "yes-no:plan-done", "which:quote-reworded"]);

function arithmeticVerdict(input: SamePairInput, pa?: Particulars, pb?: Particulars): SameVerdict {
  const { a, b, cosine } = input;
  const T = SAME_TUNABLES;
  const apart = (decidedBy: string): SameVerdict => ({ verdict: "apart", keep: null, carry: null, decidedBy });
  const skip = (decidedBy: string): SameVerdict => ({ verdict: "skip", keep: null, carry: null, decidedBy });

  if (a.id === b.id) return skip("self-pair");
  const exA = notACandidate(a);
  const exB = notACandidate(b);
  if (exA !== null || exB !== null) return skip(`not-candidate:${exA ?? exB}`);
  if (input.linkedBy !== null) return skip(`linked:${input.linkedBy}`);

  const A = pa ?? extractParticulars(fullText(a));
  const B = pb ?? extractParticulars(fullText(b));
  const cmp = compareParticulars(A, B);
  const cos = cosine ?? 0;
  const gap = a.createdAt !== null && b.createdAt !== null ? Math.abs(a.createdAt - b.createdAt) : Number.POSITIVE_INFINITY;
  const sameSeat = a.session !== null && a.session === b.session;
  const newer = (decidedBy: string): SameVerdict => ({ verdict: "newer", keep: later(a, b).id, carry: null, decidedBy });
  // Flags every judgeable verdict carries, so a judge "newer" can be refused
  // whichever soft guard happened to return first.
  const qa = [...A.quotes].filter((q) => !B.quotes.has(q));
  const qb = [...B.quotes].filter((q) => !A.quotes.has(q));
  // A quote only one side holds (two differing quotes are a rewording or two
  // sayings, judged below), a strong anchor only it names, a sentence the
  // other side never touches, or a "separately".
  const secondItemIn = [
    ...(cmp.onlyStrongA > 0 || A.separateItem || (qa.length > 0 && qb.length === 0) || strayClause(fullText(a), B.tokens) ? [a.id] : []),
    ...(cmp.onlyStrongB > 0 || B.separateItem || (qb.length > 0 && qa.length === 0) || strayClause(fullText(b), A.tokens) ? [b.id] : []),
  ];
  const batchSibling = sameSeat && gap <= T.BATCH_GAP_MS;
  const flags = { secondItemIn, batchSibling };
  // A later-state candidate (a yes/no flip about the same thing, planned then
  // done, a quote reworded): the particular differs, so never a merge; on the
  // whole store these read as relays as often as real moves, so arithmetic
  // keeps apart and only a judge may call it newer.
  const laterState = (decidedBy: string): SameVerdict => ({
    verdict: "apart",
    keep: null,
    carry: null,
    decidedBy,
    judgeable: true,
    ...flags,
  });
  // A soft guard: arithmetic keeps the pair apart, a judge may read it (only
  // when the two were written within a day of each other).
  const soft = (decidedBy: string): SameVerdict => ({
    verdict: "apart",
    keep: null,
    carry: null,
    decidedBy,
    judgeable: gap <= T.JUDGE_WINDOW_MS,
    ...flags,
  });

  // --- who, from the store: resolved people on both sides that never meet.
  if (a.people.length > 0 && b.people.length > 0 && !a.people.some((p) => b.people.includes(p))) {
    return apart("who:person");
  }
  // --- who, from the words: son vs daughter differ even unresolved.
  if (cmp.conflict === "who:kin") return apart("who:kin");
  // --- which instance: "closed this session" written by two seats is two sessions.
  if (A.thisSession && B.thisSession && a.session !== null && b.session !== null && a.session !== b.session) {
    return apart("which:this-session");
  }
  // --- which instance: "another letter" when the other side names a letter
  //     and does not say "another" itself: a second instance when the times
  //     or days differ at all, else left to judgement below.
  const anotherOf = (X: Particulars, Y: Particulars): boolean => [...X.another].some((w) => Y.tokens.has(w) && !Y.another.has(w));
  const anotherInstance = anotherOf(A, B) || anotherOf(B, A);
  const apartInTime = (X: Particulars, Y: Particulars): boolean =>
    [...X.times].some((x) => ![...Y.times].some((y) => timesAgree(x, y)) && minTimeGap(new Set([x]), Y.times) >= 15);
  if (anotherInstance && ((A.times.size > 0 && B.times.size > 0 && (apartInTime(A, B) || apartInTime(B, A))) || keyedConflict(A.days, B.days) === "hard")) {
    return apart("which:another-instance");
  }
  // --- names without a person card: in two short notes (one fact each) that
  //     share no name, the names are who the fact is about; in longer notes
  //     they may be seats or tools, left to judgement.
  if (disjoint(A.names, B.names) && Math.max(fullText(a).length, fullText(b).length) <= T.SHORT_NOTE_CHARS) {
    return apart("who:name");
  }
  // --- a separate item, cued in words ("Separately, ..."), on one side only: a bundle.
  if (A.separateItem !== B.separateItem) return apart("which:separate-item");
  // --- when, relative to the writing: "yesterday" and "this morning" are two
  //     days when both were written on the same day.
  if (A.relDays.size > 0 && B.relDays.size > 0 && a.createdAt !== null && b.createdAt !== null) {
    const day = (t: number, off: number): string => new Date(t + off * 86_400_000).toISOString().slice(0, 10);
    const ra = new Set([...A.relDays].map((o) => day(a.createdAt!, o)));
    const rb = new Set([...B.relDays].map((o) => day(b.createdAt!, o)));
    if (differs(ra, rb)) return apart("when:relative-day");
  }
  // --- when, from the store: two recorded event days that differ.
  // A relay written soon after by another seat may stamp the day it relayed
  // (one day off): left to judgement; otherwise the days decide.
  const relayClose = !sameSeat && gap <= T.RELAY_WINDOW_MS;
  if (a.eventDay !== null && b.eventDay !== null && a.eventDay.slice(0, 10) !== b.eventDay.slice(0, 10)) {
    const off = Math.abs(Date.parse(a.eventDay.slice(0, 10)) - Date.parse(b.eventDay.slice(0, 10)));
    if (relayClose && off <= 86_400_000) return soft("when:event-day-relay");
    return apart("when:event-day");
  }
  // --- source: on one seat, the owner's own words and an inference are two takes.
  if (sameSeat && a.saidBy !== null && b.saidBy !== null && (a.saidBy === "owner") !== (b.saidBy === "owner")) {
    return apart("source:said-by");
  }
  // --- source, across seats: what the owner said and what an agent inferred
  //     stay two memories, whoever wrote them down.
  const guessed = (m: SameMemory, p: Particulars): boolean => m.saidBy === "inferred" || (m.saidBy !== "owner" && p.hedged);
  if ((a.saidBy === "owner" && guessed(b, B)) || (b.saidBy === "owner" && guessed(a, A))) {
    // Only the label says inferred (no hedge in the words), another seat, soon
    // after: often a seat relaying what the owner said. Left to judgement.
    if (relayClose && !A.hedged && !B.hedged) return soft("source:owner-vs-relay");
    return apart("source:owner-vs-inferred");
  }
  // --- batch siblings: one seat writing several rows a moment apart, each
  //     about its own item (each declares a different update target).
  if (sameSeat && gap <= T.BATCH_GAP_MS && a.updates !== null && b.updates !== null && a.updates !== b.updates) {
    return apart("which:batch-sibling");
  }
  // --- every other conflicting particular (count, money, year, place, role,
  //     antonym, version, run...) keeps the pair apart; nothing overrides it.
  //     Clock times are the one slot relays drift on: two sightings minutes
  //     apart can be one event, so a small drift is left to judgement.
  let timeDrift = false;
  const hard = cmp.conflicts.filter((c) => {
    if (c === "yes-no:negation") return false;
    if (c === "when:time" && !cmp.timeHard) {
      timeDrift = true;
      return false;
    }
    return true;
  });
  if (hard.length > 0) return apart(hard[0] ?? "conflict");
  // --- yes/no flip, soon, close, and about the same thing: a later state.
  //     "doesn't like piano" vs "likes swimming" is not a flip of one thing;
  //     a negator far from the shared subject is left to judgement.
  if (cmp.flipped.length > 0) {
    const short = Math.max(fullText(a).length, fullText(b).length) <= T.FLIP_MAX_CHARS;
    if (cmp.flipped.some((w) => ATTITUDES.has(w))) return apart("yes-no:attitude");
    if (short && flipIsSameThing(cmp.flipped, A, B, sameSeat)) {
      if (gap <= T.FLIP_WINDOW_MS && cos >= T.COS_FLIP) return laterState("yes-no:status-moved");
      return apart("yes-no:negation");
    }
    return soft("yes-no:negation-elsewhere");
  }
  // --- planned, then done: "plans to repair" then "repaired", same thing.
  const [pe, pl] = (a.createdAt ?? 0) <= (b.createdAt ?? 0) ? [A, B] : [B, A];
  const doneNow = [...pe.planned].filter((v) => pl.past.has(v) && !pe.past.has(v) && !pl.planned.has(v));
  const schedThenHappened = pe.scheduled && !pe.happened && pl.happened;
  if ((doneNow.length > 0 || schedThenHappened) && a.createdAt !== b.createdAt) {
    if (gap <= T.FLIP_WINDOW_MS && cos >= T.COS_FLIP) return laterState("yes-no:plan-done");
    return apart("yes-no:plan-done");
  }
  if (timeDrift) return soft("when:time-drift");
  if (anotherInstance) return soft("which:another-maybe");
  // --- long lists that share some values and each add others; names that differ.
  if (cmp.partial.length > 0) return soft(`${cmp.partial[0]}-partial`);
  // --- quoted words: both sides quote, and each quotes something the other
  //     does not. A reworded quote minutes later replaces the old one; other
  //     quotes may be one event quoted in parts, or two things said.
  if (qa.length > 0 && qb.length > 0) {
    const variant = qa.some((x) => qb.some((y) => quoteVariant(x, y)));
    if (variant && gap <= T.REWRITE_WINDOW_MS && cos >= T.COS_QUOTE_REWRITE) return laterState("which:quote-reworded");
    return soft("which:quote");
  }
  // --- a guess beside a plain statement: may be the same fact, may not.
  if (A.hedged !== B.hedged) return soft("source:hedged");

  // --- a one-for-one swap: the two texts are the same but for one or two
  //     words or numbers on each side (two vs three, kitchen vs bathroom,
  //     planned vs published, one name for another). Whatever kind of
  //     particular the swapped word is, it is the thing that differs.
  const swap = oneForOneSwap(A.tokens, B.tokens);
  if (swap !== null && !(sameSeat && gap <= T.REWRITE_WINDOW_MS)) return apart(swap);

  // --- a strong anchor (commit, PR, version, path, run, memory id) only one
  //     side names: a second topic rides along (a bundle), or one side adds
  //     detail (a union). Arithmetic cannot tell which.
  if (cmp.onlyStrongA + cmp.onlyStrongB > 0) return soft("which:second-topic");

  // --- one seat writing it again within minutes: the old wording is now wrong.
  if (sameSeat) {
    if (batchSibling) return soft("which:batch-sibling");
    if (gap <= T.REWRITE_WINDOW_MS && cos >= T.COS_REWRITE) return newer("same-seat-rewrite");
    return soft("same-seat:not-a-copy");
  }

  let reason: string | null = null;
  if (cos >= T.COS_NEAR_COPY && cmp.sharedAll >= 1 && gap <= T.NEAR_COPY_WINDOW_MS) reason = "near-copy";
  else if (gap <= T.MERGE_WINDOW_MS && cos >= T.COS_CLOSE && cmp.sharedAll >= 1 && cmp.coverage >= T.COVERAGE_CLOSE) {
    reason = "close-and-shared";
  } else if (
    gap <= T.ANCHORED_WINDOW_MS &&
    cos >= T.COS_ANCHORED &&
    cmp.sharedStrong >= 1 &&
    cmp.sharedAll >= T.SHARED_ANCHORED &&
    cmp.coverage >= T.COVERAGE_ANCHORED &&
    lengthRatio(a, b) <= T.ANCHORED_LEN_RATIO
  ) {
    reason = "anchored";
  }
  if (reason === null) return soft(gap > T.MERGE_WINDOW_MS ? "when:written-apart" : "not-enough-shared");

  // --- a prose bundle: one side carries a sentence the other side does not
  //     touch at all (a second topic told in words, with no anchor to see).
  if (strayClause(fullText(a), B.tokens) || strayClause(fullText(b), A.tokens)) {
    return soft("which:second-topic-prose");
  }

  // --- a near-copy stands on arithmetic only when the two texts differ in no
  //     number, no kin or status word and no capitalised word: a slot the
  //     extraction does not know (a currency, a unit, a status) hides there.
  if (reason === "near-copy") {
    const d = nearCopyDiff(A, B);
    if (d !== null) reason = `near-copy-diff:${d}`;
  }
  const keep = fuller(a, b);
  const other = keep === a ? cmp.onlyB : cmp.onlyA;
  return {
    verdict: "merge",
    keep: keep.id,
    carry: other.length > 0 ? other.join(",") : null,
    decidedBy: reason,
    // A clean near-copy written the same day stands on arithmetic; the looser
    // tiers (and a near-copy with a differing number or word) need the judge.
    judgeable: reason !== "near-copy" && gap <= T.JUDGE_WINDOW_MS,
    ...flags,
  };
}

/** Words whose presence on one side only can turn a near-copy into two facts. */
const STATUS_STEMS = new Set(
  [
    "not", "never", "no", "none", "cancel", "cancelled", "confirm", "confirmed", "missed", "made", "before", "after",
    "done", "pending", "waiting", "sold", "bought", "won", "lost", "passed", "failed", "open", "opened", "closed",
    "approved", "rejected", "declined", "started", "stopped", "finished", "late", "early", "ex", "law", "step",
    "half", "former", "late", "postponed", "moved", "delayed", "refund", "refunded", "returned", "broken", "fixed",
    "without", "only", "except", "instead", "again", "another",
  ].map(stem),
);

/** What, beyond shared words, sets two near-copies apart: a number, a kin or status word, a capitalised word. */
function nearCopyDiff(A: Particulars, B: Particulars): string | null {
  const only = (x: ReadonlySet<string>, y: ReadonlySet<string>): string[] => [...x].filter((t) => !y.has(t));
  const diff = [...only(A.tokens, B.tokens), ...only(B.tokens, A.tokens)];
  if (diff.some((t) => /^\d/.test(t))) return "number";
  if (diff.some((t) => STATUS_STEMS.has(t) || KIN[t] !== undefined || KIN[`${t}s`] !== undefined)) return "word";
  const capsOnly = (X: Particulars, Y: Particulars): boolean => [...X.caps].some((c) => !Y.caps.has(c) && !Y.tokens.has(stem(c)));
  if (capsOnly(A, B) || capsOnly(B, A)) return "name";
  return null;
}

/** Closest distance, in minutes of the day, between any time on one side and any on the other. */
function minTimeGap(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  const mins = (t: string): number => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  let best = Number.POSITIVE_INFINITY;
  for (const x of a) {
    for (const y of b) {
      const d = Math.abs(mins(x) - mins(y));
      best = Math.min(best, d, 1440 - d);
    }
  }
  return best;
}

/**
 * A yes/no flip is about the same thing when what one side's word is about
 * (its first content word after it, same clause) is what the other side's
 * word is about too.
 */
function flipIsSameThing(flipped: readonly string[], A: Particulars, B: Particulars, sameSeat: boolean): boolean {
  for (const w of flipped) {
    const [neg, aff] = A.negated.has(w) && B.words.has(w) ? [A, B] : [B, A];
    const on = neg.negObject.get(w) ?? [];
    const oa = aff.affObject.get(w) ?? [];
    // A stopped thing ("stopped the evening pill") names its object in full.
    if (on[0] === STOPPED) continue;
    // Nothing after the word on either side ("the drill is not done." /
    // "the drill is done."): the subject comes before it, as in a status line
    // one seat keeps. Across seats that is too little to tie the two together.
    if (on.length === 0 && oa.length === 0 && sameSeat) continue;
    // Nothing after it on one side only: about what, unknown.
    if (on.length === 0 || oa.length === 0) return false;
    // Otherwise the first thing one side's word is about must be what the
    // other side's word is about too (within its next two content words).
    const n0 = on[0] ?? "";
    const a0 = oa[0] ?? "";
    if (!(oa.includes(n0) || on.includes(a0))) return false;
  }
  return true;
}

/** Two quotes that are one wording edited: the same words but one or two swapped. */
function quoteVariant(x: string, y: string): boolean {
  const xs = new Set(x.split(" "));
  const ys = new Set(y.split(" "));
  const i = inter(xs, ys);
  const ox = xs.size - i;
  const oy = ys.size - i;
  return i >= 2 && ox >= 1 && oy >= 1 && ox <= SAME_TUNABLES.QUOTE_SWAP_MAX && oy <= SAME_TUNABLES.QUOTE_SWAP_MAX;
}

/**
 * Small unshared sets on BOTH sides against a large shared set: a word was
 * swapped, not added. A retelling by another seat differs in many words on
 * both sides; a union (one side adds detail) has an empty unshared set on the
 * other side.
 */
function oneForOneSwap(a: ReadonlySet<string>, b: ReadonlySet<string>): string | null {
  const onlyA = [...a].filter((x) => !b.has(x));
  const onlyB = [...b].filter((x) => !a.has(x));
  const shared = a.size - onlyA.length;
  if (onlyA.length === 0 || onlyB.length === 0) return null;
  if (onlyA.length > SAME_TUNABLES.SWAP_MAX || onlyB.length > SAME_TUNABLES.SWAP_MAX) return null;
  if (shared < SAME_TUNABLES.SWAP_MIN_SHARED) return null;
  const numeric = [...onlyA, ...onlyB].some((x) => /^\d/.test(x));
  return numeric ? "swap:number" : "swap:word";
}

function contentTokens(text: string): string[] {
  const out: string[] = [];
  for (const w of text.toLowerCase().match(/[a-z]+|\d+(?:[.:]\d+)*/g) ?? []) {
    const num = NUMBER_WORDS[w];
    if (num !== undefined) out.push(num);
    else if (/^\d/.test(w)) out.push(w);
    else if (w.length > 2 && !STOP.has(w)) out.push(stem(w));
  }
  return out;
}

/**
 * True when some sentence of `text` with enough content words shares almost
 * none of them with the other side's tokens.
 */
function strayClause(text: string, other: ReadonlySet<string>): boolean {
  for (const sentence of text.split(/(?<=[.;!?])\s+|\n+/)) {
    const toks = contentTokens(sentence);
    if (toks.length < SAME_TUNABLES.STRAY_MIN_WORDS) continue;
    const hit = toks.filter((t) => other.has(t)).length;
    if (hit / toks.length < SAME_TUNABLES.STRAY_MAX_OVERLAP) return true;
  }
  return false;
}

function lengthRatio(a: SameMemory, b: SameMemory): number {
  const la = fullText(a).length;
  const lb = fullText(b).length;
  return Math.max(la, lb) / Math.max(1, Math.min(la, lb));
}
