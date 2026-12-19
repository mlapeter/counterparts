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
  /** HH:MM clock times. */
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
  /** Money amounts ("$45", "$1,200.50"), digits only. */
  readonly money: ReadonlySet<string>;
  /** Counted things: "unit:value" ("night:3", "ticket:2", "activ:212"), number words read as digits. */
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
  /** Every content word (stemmed) and every number, digits or words: the swap guard's alphabet. */
  readonly tokens: ReadonlySet<string>;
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
  eleven: "11", twelve: "12", twenty: "20", thirty: "30", hundred: "100",
});

/** Rooms and named-place cues: a slot for WHERE. */
const ROOMS = new Set([
  "kitchen", "bathroom", "bedroom", "garage", "basement", "attic", "hallway", "porch", "patio", "laundry", "yard",
  "backyard", "driveway", "upstairs", "downstairs", "cellar", "loft", "shed", "barn",
]);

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
  won: "win:+", wins: "win:+", loses: "win:-",
  increased: "rise:+", rose: "rise:+", decreased: "rise:-", fell: "rise:-",
  enabled: "on:+", disabled: "on:-",
  available: "free:+", unavailable: "free:-",
  healthy: "well:+", sick: "well:-",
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
]);

const HEDGES = /\b(?:seems?|seemingly|guess(?:ed|ing)?|probably|presumably|likely|maybe|perhaps|not asked|inferred|appears? to|might|i think|assum(?:e|ed|ing))\b/;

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
  take(/\b(\d{1,2})\s*(am|pm)\b/gi, (m) => {
    let h = Number(m[1]);
    const ap = (m[2] ?? "").toLowerCase();
    if (ap === "pm" && h < 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
    times.add(`${pad2(h)}:00`);
  });
  take(/\b(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?\b/gi, (m) => {
    let h = Number(m[1]);
    const ap = (m[3] ?? "").toLowerCase();
    if (ap === "pm" && h < 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
    if (h <= 23 && Number(m[2]) <= 59) times.add(`${pad2(h)}:${m[2]}`);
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
  take(/\$\s?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(k|m|million|thousand)?\b/gi, (m) => {
    const v = (m[1] ?? "").replace(/,/g, "").replace(/\.0+$/, "");
    money.add(`${v}${(m[2] ?? "").toLowerCase().charAt(0)}`);
  });
  take(/\b((?:19|20)\d\d)\b(?![.,]\d)/g, (m) => years.add(m[1] ?? m[0]));
  take(/\b(\d+\.\d+)\b/g, (m) => decimals.add(m[1] ?? m[0]));
  take(/\b(\d{1,3}(?:,\d{3})+|\d{2,})\b/g, (m) => numbers.add((m[1] ?? m[0]).replace(/,/g, "")));

  const lower = text.toLowerCase();
  for (const w of lower.match(/[a-z']+/g) ?? []) {
    const k = KIN[w];
    if (k !== undefined) kin.add(k);
    if (ROOMS.has(w)) places.add(w);
    const r = ROLES.has(w) ? w : w.endsWith("s") && ROLES.has(w.slice(0, -1)) ? w.slice(0, -1) : null;
    if (r !== null) roles.add(r);
    const pole = POLES[w];
    if (pole !== undefined) poles.add(pole);
  }
  // Counted things: a number (digits or a word) and the word it counts.
  const numWord = Object.keys(NUMBER_WORDS).join("|");
  // The counted word is a plural noun ("3 nights", "212 active users") or a
  // unit ("1 night", "45 minutes"), one adjective allowed between.
  const qre = new RegExp(
    `(?:^|[^\\w.:/#$-])(\\d{1,3}(?:,\\d{3})+|\\d+|${numWord})\\s+(?:[a-z-]+\\s+)??((?:[a-z-]+[^s\\W]s)|${UNITS})\\b`,
    "g",
  );
  for (const m of lower.matchAll(qre)) {
    const raw = m[1] ?? "";
    const unitWord = m[2] ?? "";
    if (UNIT_SKIP.has(unitWord) || STOP.has(unitWord) || MONTHS[unitWord] !== undefined) continue;
    if (/^(?:19|20)\d\d$/.test(raw)) continue;
    const v = NUMBER_WORDS[raw] ?? raw.replace(/,/g, "");
    const unit = stem(unitWord.replace(/-.*$/, ""));
    const set = (quantities.get(unit) as Set<string> | undefined) ?? new Set<string>();
    set.add(v);
    quantities.set(unit, set);
  }
  // Named places: a capitalised word after a place preposition ("to Denver", "in Boise").
  for (const m of text.matchAll(/\b(?:to|in|at|from|near|visit(?:ing|ed)?)\s+([A-Z][a-z]{2,})\b/g)) {
    const w = (m[1] ?? "").toLowerCase();
    if (PLACE_STOP.has(w) || MONTHS[w] !== undefined || WEEKDAYS[w] !== undefined) continue;
    places.add(w);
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

  const tokens = new Set<string>();
  for (const w of lower.match(/[a-z]+|\d+(?:[.:]\d+)*/g) ?? []) {
    const num = NUMBER_WORDS[w];
    if (num !== undefined) tokens.add(num);
    else if (/^\d/.test(w)) tokens.add(w);
    else if (w.length > 2 && !STOP.has(w)) tokens.add(stem(w));
  }

  return {
    tokens,
    kin, days, weekdays, times, versions, refs, shas, storeIds, runs, fractions, decimals, percents, numbers, paths,
    negated, words,
    done: DONE_MARKERS.test(lower),
    open: OPEN_MARKERS.test(lower),
    years, money, quantities, places, roles, poles, quotes, planned, past, negObject, affObject,
    hedged: HEDGES.test(lower),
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

export interface Comparison {
  /** The first slot both sides fill differently, or null. */
  readonly conflict: string | null;
  /** Every slot both sides fill differently, in the order checked. */
  readonly conflicts: readonly string[];
  /** Words negated on one side and affirmed on the other (the yes/no slot). */
  readonly flipped: readonly string[];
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
  // who
  if (disjoint(pa.kin, pb.kin)) flag("who:kin");
  // when
  if (disjoint(pa.days, pb.days)) flag("when:day");
  if (disjoint(pa.weekdays, pb.weekdays)) flag("when:weekday");
  // which / how many
  if (disjoint(pa.versions, pb.versions)) flag("which:version");
  if (disjoint(pa.fractions, pb.fractions)) flag("how-many:fraction");
  if (disjoint(pa.storeIds, pb.storeIds)) flag("which:memory-ref");
  if (disjoint(pa.runs, pb.runs)) flag("which:run");
  if (disjoint(pa.refs, pb.refs)) flag("which:numbered-item");
  if (disjoint(pa.shas, pb.shas)) flag("which:commit");
  if (disjoint(pa.decimals, pb.decimals)) flag("how-many:value");
  if (disjoint(pa.percents, pb.percents)) flag("how-many:percent");
  if (disjoint(pa.money, pb.money)) flag("how-many:money");
  if (disjoint(pa.years, pb.years)) flag("when:year");
  if (disjoint(pa.times, pb.times)) flag("when:time");
  // Counted things: the same unit with different counts, however many other
  // values the two sides share ("212 active users" vs "236 active users"
  // stays a conflict next to a shared "180 baseline").
  for (const [unit, va] of pa.quantities) {
    const vb = pb.quantities.get(unit);
    if (vb !== undefined && disjoint(va, vb)) {
      flag("how-many:count");
      break;
    }
  }
  // where / who (roles)
  if (disjoint(pa.places, pb.places)) flag("where:place");
  if (disjoint(pa.roles, pb.roles)) flag("who:role");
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
    const keep = first.keep === a.id || first.keep === b.id ? first.keep : fuller(a, b).id;
    return { verdict: "merge", keep, carry: base.verdict === "merge" ? base.carry : null, decidedBy: tag(first.decidedBy), judgeable: true };
  }
  if (wantsNewer) return { verdict: "newer", keep: later(a, b).id, carry: null, decidedBy: tag(first.decidedBy), judgeable: true };
  const split = js.some((j) => j.verdict !== first.verdict || j.confidence !== first.confidence);
  return apartBy(tag(split ? "samples-split" : first.decidedBy));
}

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
  });
  // A soft guard: arithmetic keeps the pair apart, a judge may read it (only
  // when the two were written within a day of each other).
  const soft = (decidedBy: string): SameVerdict => ({
    verdict: "apart",
    keep: null,
    carry: null,
    decidedBy,
    judgeable: gap <= T.JUDGE_WINDOW_MS,
  });

  // --- who, from the store: resolved people on both sides that never meet.
  if (a.people.length > 0 && b.people.length > 0 && !a.people.some((p) => b.people.includes(p))) {
    return apart("who:person");
  }
  // --- who, from the words: son vs daughter differ even unresolved.
  if (cmp.conflict === "who:kin") return apart("who:kin");
  // --- when, from the store: two recorded event days that differ.
  if (a.eventDay !== null && b.eventDay !== null && a.eventDay.slice(0, 10) !== b.eventDay.slice(0, 10)) {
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
    if (c === "when:time" && minTimeGap(A.times, B.times) <= T.TIME_DRIFT_MIN) {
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
  if (doneNow.length > 0 && a.createdAt !== b.createdAt) {
    if (gap <= T.FLIP_WINDOW_MS && cos >= T.COS_FLIP) return laterState("yes-no:plan-done");
    return apart("yes-no:plan-done");
  }
  if (timeDrift) return soft("when:time-drift");
  // --- quoted words: both sides quote, and each quotes something the other
  //     does not. A reworded quote minutes later replaces the old one; other
  //     quotes may be one event quoted in parts, or two things said.
  const qa = [...A.quotes].filter((q) => !B.quotes.has(q));
  const qb = [...B.quotes].filter((q) => !A.quotes.has(q));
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

  const keep = fuller(a, b);
  const other = keep === a ? cmp.onlyB : cmp.onlyA;
  return {
    verdict: "merge",
    keep: keep.id,
    carry: other.length > 0 ? other.join(",") : null,
    decidedBy: reason,
    // A near-copy written the same day stands on arithmetic; the looser
    // tiers are confirmed by the judge when one is present.
    judgeable: reason !== "near-copy" && gap <= T.JUDGE_WINDOW_MS,
  };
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
