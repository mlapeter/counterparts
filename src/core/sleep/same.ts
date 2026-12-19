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
  /** Every content word (stemmed) and every number, digits or words: the swap guard's alphabet. */
  readonly tokens: ReadonlySet<string>;
}

const KIN: Readonly<Record<string, string>> = {
  son: "son", sons: "son", daughter: "daughter", daughters: "daughter",
  wife: "wife", husband: "husband", mom: "mother", mum: "mother", mother: "mother",
  dad: "father", father: "father", brother: "brother", brothers: "brother",
  sister: "sister", sisters: "sister", boyfriend: "boyfriend", girlfriend: "girlfriend",
  grandma: "grandmother", grandmother: "grandmother", grandpa: "grandfather", grandfather: "grandfather",
  aunt: "aunt", uncle: "uncle", niece: "niece", nephew: "nephew", cousin: "cousin",
  grandson: "grandson", granddaughter: "granddaughter", stepson: "stepson", stepdaughter: "stepdaughter",
};

const WEEKDAYS: Readonly<Record<string, string>> = {
  monday: "mon", tuesday: "tue", wednesday: "wed", thursday: "thu", friday: "fri", saturday: "sat", sunday: "sun",
  mon: "mon", tue: "tue", tues: "tue", wed: "wed", thu: "thu", thur: "thu", thurs: "thu", fri: "fri", sat: "sat", sun: "sun",
};

const MONTHS: Readonly<Record<string, number>> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11,
  dec: 12, december: 12,
};

const NUMBER_WORDS: Readonly<Record<string, string>> = {
  one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10",
};

const NEGATORS = /\b(?:not|never|no longer|isn't|aren't|wasn't|weren't|don't|doesn't|didn't|won't|can't|cannot|hasn't|haven't|hadn't|shouldn't|wouldn't|couldn't)\s+(?:yet\s+|been\s+|be\s+|really\s+|actually\s+|a\s+|an\s+|the\s+)?([a-z]+)/g;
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
  else if (s.length > 5 && s.endsWith("ing")) s = s.slice(0, -3);
  else if (s.length > 3 && s.endsWith("ed")) s = s.slice(0, -2);
  else if (s.length > 3 && s.endsWith("s") && !s.endsWith("ss")) s = s.slice(0, -1);
  // "like", "likes", "liked" -> "lik": drop a final e so the forms meet.
  return s.length > 3 && s.endsWith("e") ? s.slice(0, -1) : s;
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
    times.add(`${pad2(h)}:${m[2]}`);
  });
  take(/(?:#|\bPR\s*#?|\bpull\/|\bissue\s*#?|\bcard\s*#?)(\d{1,6})\b/gi, (m) => refs.add(m[1] ?? m[0]));
  take(/\b(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b/g, (m) => shas.add(m[0].slice(0, 7)));
  take(/\b(run|lap|round|attempt|wave|phase|step|seed|batch|trial)\s*-?\s*(\d+[a-z]?)\b/gi, (m) => runs.add(`${(m[1] ?? "").toLowerCase()}${(m[2] ?? "").toLowerCase()}`));
  take(/\b(\d+)\s*(?:of|out of)\s*(\d+)\b/gi, (m) => fractions.add(`${m[1]}/${m[2]}`));
  take(/\b(\d+)\/(\d+)\b/g, (m) => fractions.add(`${m[1]}/${m[2]}`));
  take(/\b(\d+(?:\.\d+)?)\s*%/g, (m) => percents.add(m[1] ?? m[0]));
  take(/\$?\b(\d+\.\d+)\b/g, (m) => decimals.add(m[1] ?? m[0]));
  take(/\b(\d{1,3}(?:,\d{3})+|\d{2,})\b/g, (m) => numbers.add((m[1] ?? m[0]).replace(/,/g, "")));

  const lower = text.toLowerCase();
  for (const w of lower.match(/[a-z']+/g) ?? []) {
    const k = KIN[w];
    if (k !== undefined) kin.add(k);
  }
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
    if (w.length > 2 && !STOP.has(w)) negated.add(stem(w));
  }
  for (const m of lower.matchAll(UN_WORDS)) negated.add(stem(m[1] ?? ""));
  // Affirmed words: every content word, minus the slots that were negated.
  const negSpans = lower.replace(NEGATORS, " ").replace(UN_WORDS, " ");
  for (const w of negSpans.match(/[a-z]+/g) ?? []) {
    if (w.length > 2 && !STOP.has(w)) words.add(stem(w));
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
  let conflict: string | null = null;
  const flag = (name: string): void => {
    if (conflict === null) conflict = name;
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
  // yes / no: a word negated on one side and affirmed on the other.
  for (const w of pa.negated) {
    if (pb.words.has(w) && !pb.negated.has(w) && !pa.words.has(w)) {
      flag("yes-no:negation");
      break;
    }
  }
  for (const w of pb.negated) {
    if (pa.words.has(w) && !pa.negated.has(w) && !pb.words.has(w)) {
      flag("yes-no:negation");
      break;
    }
  }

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
    conflict,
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
  /** Near-identical text: merges across any gap, still subject to every conflict rule. */
  COS_NEAR_COPY: 0.95,
  /** A same-seat rewrite (headline reworded minutes later): newer, not merge. */
  COS_REWRITE: 0.9,
  REWRITE_WINDOW_MS: 30 * 60_000,
  /** A same-seat yes/no flip ("not done" -> "done") this close and this soon is a later state. */
  COS_FLIP: 0.85,
  FLIP_WINDOW_MS: 2 * 86_400_000,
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
  // --- batch siblings: one seat writing several rows a moment apart, each
  //     about its own item (each declares a different update target).
  if (sameSeat && gap <= T.BATCH_GAP_MS && a.updates !== null && b.updates !== null && a.updates !== b.updates) {
    return apart("which:batch-sibling");
  }
  // --- yes/no flip on one seat, soon, about the same thing: a later state.
  if (cmp.conflict === "yes-no:negation" && sameSeat && gap <= T.FLIP_WINDOW_MS && cos >= T.COS_FLIP) {
    return newer("yes-no:status-moved");
  }
  if (cmp.conflict !== null) return apart(cmp.conflict);

  // --- a strong anchor (commit, PR, version, path, run, memory id) only one
  //     side names: a second topic rides along. Merging would mix two things.
  if (cmp.onlyStrongA + cmp.onlyStrongB > 0) return apart("which:second-topic");

  // --- a one-for-one swap: the two texts are the same but for one or two
  //     words or numbers on each side (two vs three, kitchen vs bathroom,
  //     planned vs published, one name for another). Whatever kind of
  //     particular the swapped word is, it is the thing that differs.
  const swap = oneForOneSwap(A.tokens, B.tokens);
  if (swap !== null && !(sameSeat && gap <= T.REWRITE_WINDOW_MS)) return apart(swap);

  // --- one seat writing it again within minutes: the old wording is now wrong.
  if (sameSeat) {
    if (gap <= T.REWRITE_WINDOW_MS && cos >= T.COS_REWRITE) return newer("same-seat-rewrite");
    return apart("same-seat:not-a-copy");
  }

  let reason: string | null = null;
  if (cos >= T.COS_NEAR_COPY && cmp.sharedAll >= 1) reason = "near-copy";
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
  if (reason === null) return apart(gap > T.MERGE_WINDOW_MS ? "when:written-apart" : "not-enough-shared");

  // --- a prose bundle: one side carries a sentence the other side does not
  //     touch at all (a second topic told in words, with no anchor to see).
  if (strayClause(fullText(a), B.tokens) || strayClause(fullText(b), A.tokens)) {
    return apart("which:second-topic-prose");
  }

  const keep = fuller(a, b);
  const other = keep === a ? cmp.onlyB : cmp.onlyA;
  return { verdict: "merge", keep: keep.id, carry: other.length > 0 ? other.join(",") : null, decidedBy: reason };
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
