/**
 * Did a memory mechanism fire, and which rows say so — the ONE judgement the
 * dashboard's lights (`dashboard/web/views/mechanisms.ts`) and the console's
 * short view (`cli/mechanisms.ts`) both call.
 *
 * **Why it exists** (2026-09-26, an experiment). The two surfaces kept their
 * own rules and disagreed on five of the eleven: the console called a bare
 * sleep-cycle row consolidation AND forgetting, counted a deposit row that
 * accepted nothing as salience, and a flush that wrote no link as association.
 * Now the rules are here, once. Each surface keeps its own table of WORDS and
 * its own window (lived days on the dashboard, calendar days in the console),
 * and both hand the window in.
 *
 * **Where it sits.** Beside `fired.ts`, for the reason that file gives: two
 * adapters need it and adapters never import each other. It imports
 * `dashboard/registries.ts` for the same reason `fired.ts` does — a registry,
 * not a view — and nothing else of the dashboard's, so the console loads no
 * dashboard code.
 *
 * **Built / partly / not** is `build` below, one table: the pills' tags and the
 * home page's "N of 12 built" read it. The calls are from
 * `docs/research/mechanism-audit-2026-09-24.md` plus what shipped since (emotion
 * part A, prospective reminders, the entity-card fade). A working default,
 * revisable.
 *
 * Read-only: `eventLog`, two counts, one meta read, and which named memories
 * carry a feeling (Emotion). No row text.
 */
import { cadenceFor, readMarker, MARKER_UNSET } from "../core/sleep/index.js";
import type { Phase } from "../core/sleep/index.js";
import type { EventRow, FeelingRow, ReadOnlyStore } from "../core/store/index.js";
import type { DurableEventName } from "./dashboard/registries.js";

/** A dream's fold, said the same under Consolidation and Interference. */
const FOLD_SAYS: readonly [string, string] = [
  "fold in a dream, memories gathered into what they add up to",
  "folds in a dream, memories gathered into what they add up to",
];

/** How many backing event seqs a verdict keeps. */
export const RECENT_IDS = 3;
/** Ceiling on one name's read inside a window — reported, never silent. */
const WINDOW_CEILING = 50_000;
/** How far back "last fired" looks, per event name, newest first. */
const LOOKBACK = 500;

export type Family = "encoding" | "storage" | "retrieval" | "transformation";
export const FAMILIES: readonly Family[] = ["encoding", "storage", "retrieval", "transformation"];

/** How much of a mechanism is built. Grey with no tag, a "partly built" tag, no tag. */
export type Build = "built" | "partly" | "not";

export type Payload = Record<string, unknown>;

/** A count read off the store's rows rather than the event log (`MechanismEvidence.census`). */
export interface Census {
  readonly key: string;
  readonly count: (store: ReadOnlyStore, sinceDay: number) => number;
  readonly says: readonly [string, string];
}

/** A mechanism's censuses, as a list (none, one, or several). */
export function censusesOf(m: MechanismEvidence): readonly Census[] {
  if (m.census === undefined) return [];
  return "key" in m.census ? [m.census] : m.census;
}

/** One kind of row that proves a mechanism fired. */
export interface Proof {
  /** A name the surfaces can ask for this proof's count by. */
  readonly key: string;
  readonly event: DurableEventName;
  /** The dashboard's words for a unit of it — [one, many]. */
  readonly says: readonly [string, string];
  /** Sum this numeric payload field instead of counting rows; a row whose field
   *  is not a number above zero does not count at all (`fired.ts`'s `positive`
   *  rule: a row that lands whether or not the mechanism acted is not a firing). */
  readonly sum?: string;
  /** With `sum`: these numeric payload fields are taken off it first — a part
   *  of the total that another proof says in words of its own. */
  readonly less?: readonly string[];
  /** Only rows this accepts count. */
  readonly where?: (p: Payload) => boolean;
  /**
   * Only rows whose act STILL STANDS count — for an act the owner can take
   * back after it fired (a dream, undone). Read against the store, so it is
   * asked of a row only after `where` and `sum` said it counts.
   */
  readonly stands?: (store: ReadOnlyStore, row: EventRow) => boolean;
  /**
   * A CONDITION ONLY THE STORE CAN ANSWER (2026-10-14, Emotion): the row
   * counts only when this says so — a deposit whose memory carries a recorded
   * feeling, a turn that brought one to mind. Asked after `where` and `sum`,
   * before `stands`. The row names the memories; whether they carry a feeling
   * is on the store, not in the payload.
   */
  readonly reads?: (store: ReadOnlyStore, p: Payload) => boolean;
}

export interface MechanismEvidence {
  readonly id: string;
  readonly family: Family;
  readonly build: Build;
  /** Empty when not built. */
  readonly proofs: readonly Proof[];
  /**
   * A mechanism whose firing is ARITHMETIC ON A ROW rather than an event (the
   * emotion lift): rows it acted on born inside the window, counted from the
   * store. Backs no event seq. Several, for a mechanism whose work is only
   * on its rows (Schemas, 2026-10-26: beliefs born, adopted, and the memories
   * filed for and against them), each a part of its own.
   */
  readonly census?: Census | readonly Census[];
  /** For a mechanism that is not built: the one plain line shown instead. */
  readonly grey?: string;
  /**
   * THE PROOF THAT SAYS IT DID ITS JOB (2026-10-11, Group 4 item 7; review 06
   * C6, D7): the key of a proof that must count above zero for the mechanism
   * to have fired at all. Its other proofs firing without it is STARVED — the
   * work happened and changed nothing — which a surface shows as amber, not
   * green (Association: links laid, none reached recall).
   */
  readonly vital?: string;
  /**
   * WHEN THE VITAL PROOF'S ABSENCE STARTS TO MEAN SOMETHING (reviewer of #423,
   * 2026-10-11): the window's lived day is at least `livedDays` and the other
   * proofs counted at least `others` in it. Before that, the work happening
   * with no vital proof is YOUNG — a new store has not had time for it — and a
   * surface says so as waiting, not amber. Absent: starved from day one.
   */
  readonly vitalAfter?: { readonly livedDays: number; readonly others: number };
  /**
   * WHAT THE MECHANISM IS HOLDING, when that decides whether it can fire at all
   * (prospective: dated memories). Zero, with nothing fired, means there is
   * truly nothing for it to do.
   */
  readonly held?: {
    readonly count: (store: ReadOnlyStore) => number;
    readonly says: readonly [string, string];
    readonly none: string;
  };
  /** Also count how many firings landed TODAY (the window's `today`). */
  readonly today?: boolean;
  /**
   * The sleep phase it runs in, when it runs on a SCHEDULE (consolidation:
   * every `CADENCE.consolidate` lived days, 1 since 2026-10-24). A quiet week
   * of a phase that ran on time is "next run in N days", not "quiet".
   */
  readonly schedule?: Phase;
}

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

// ── THE TABLE ───────────────────────────────────────────────────────────────
// One row per mechanism, in the site's order. What counts as it firing, in the
// rows the store already keeps; and how much of it is built.
export const MECHANISM_EVIDENCE: readonly MechanismEvidence[] = [
  // ── Encoding ──
  {
    // Salience writes no row of its own: the score is columns on the memory.
    // Every memory is scored at the gate, so the gate's ACCEPTED count is it.
    id: "salience",
    family: "encoding",
    build: "built",
    proofs: [
      { key: "deposit", event: "gate.deposit", sum: "accepted", says: ["memory scored as it was written", "memories scored as they were written"] },
      { key: "chunk", event: "gate.chunk", sum: "accepted", says: ["memory scored from a crash write-up", "memories scored from a crash write-up"] },
    ],
  },
  {
    // PARTLY: emotion part A (2026-09-26) weighs recorded feelings — the lift
    // and the slower fade are arithmetic on the row (the census). Nothing
    // reads feeling from words yet.
    //
    // WHAT COUNTS AS IT FIRING (2026-10-14): a memory SAVED with a feeling,
    // and a turn that brought a memory CARRYING a feeling to mind (either
    // tier). Before, the only event proof was the mood match, which was
    // switched off on purpose on 2026-10-10 (recall's MOOD_*_WEIGHT at 0), so
    // Emotion read 0 every day while feelings were recorded every day. The
    // mood match stays a proof, for the day it comes back on.
    id: "emotional",
    family: "encoding",
    build: "partly",
    proofs: [
      { key: "felt", event: "gate.deposit", sum: "accepted", reads: carriesFeeling, says: ["memory saved with a feeling", "memories saved with a feeling"] },
      {
        key: "feltRecalled",
        event: "recall.decision",
        where: (p) => num(p["surfacedCount"]) + num(p["footnoteCount"]) > 0,
        reads: carriesFeeling,
        says: ["turn brought a memory carrying a feeling to mind", "turns brought memories carrying a feeling to mind"],
      },
      { key: "moodMatched", event: "recall.decision", sum: "moodMatched", says: ["memory a matching mood brought closer", "memories a matching mood brought closer"] },
    ],
    census: {
      key: "weighted",
      count: (store, sinceDay) => store.emotionCensus({ sinceDay }).weighted,
      says: ["new memory held higher and fading slower for the feeling it carries", "new memories held higher and fading slower for the feeling they carry"],
    },
  },
  // ── Storage ──
  {
    id: "decay",
    family: "storage",
    build: "built",
    proofs: [
      // The decay site also records the CROSSING into identity (direction up),
      // which is not a fade; only a move down counts.
      { key: "faded", event: "band.transition", where: (p) => p["site"] === "decay" && p["direction"] !== "up", says: ["memory faded a band", "memories faded a band"] },
      // EXITED (2026-10-10): archived at the floor — still readable by id, never deleted.
      { key: "pruned", event: "memory.pruned", says: ["memory exited (archived at the floor)", "memories exited (archived at the floor)"] },
      // The entity-card fade has no row of its own; it is a count on the cycle row.
      { key: "cards", event: "sleep.cycle", sum: "faded", says: ["unused card faded", "unused cards faded"] },
    ],
    // BELOW REACH (2026-10-10, Group 1, review 03 C3): a state, not an event —
    // how many live memories ambient recall leaves out right now. Counted apart
    // from the exits above, which are archived.
    census: {
      key: "belowReach",
      count: (store) => store.belowReachCount(),
      says: ["memory below reach now", "memories below reach now"],
    },
  },
  {
    // PARTLY (2026-09-29, after the review of #284): similar memories meet
    // now — a dream merges near-copies into one, a dream flags two that
    // disagree, and the slot detector reads a new memory as the newer state of
    // an older one, which fades once the dream confirms it. Not built:
    // similar memories competing when they are recalled (retrieval-induced
    // forgetting). THE DETECTED DOORS ONLY (2026-10-11, Group 2b; review 10
    // C6): what nobody declared. A declared change is Reconsolidation's, so no
    // settle counts under both. A dream's FOLD (2026-10-20) counts here too, as
    // a merge does: the parts it gathers stop competing as separate copies.
    id: "interference",
    family: "storage",
    build: "partly",
    proofs: [
      { key: "dreamMerged", event: "dream.changed", sum: "merge", stands: dreamStands, says: ["near-copy merged in a dream", "near-copies merged in a dream"] },
      { key: "folded", event: "dream.changed", sum: "fold", stands: dreamStands, says: FOLD_SAYS },
      { key: "flagged", event: "contradiction.flagged", says: ["pair that disagrees flagged", "pairs that disagree flagged"] },
      { key: "proposed", event: "contradiction.proposed", says: ["memory read as the newer state of an older one", "memories read as the newer state of older ones"] },
      { key: "faded", event: "contradiction.settled", where: (p) => detectedDoor(p), stands: settleStands, says: ["earlier memory faded under a newer one", "earlier memories faded under newer ones"] },
    ],
  },
  // ── Retrieval ──
  {
    id: "retrieval",
    family: "retrieval",
    build: "built",
    proofs: [
      {
        key: "turns",
        event: "recall.decision",
        where: (p) => num(p["surfacedCount"]) + num(p["footnoteCount"]) > 0,
        says: ["turn brought memories to mind", "turns brought memories to mind"],
      },
      { key: "lookups", event: "mcp.recall", says: ["deliberate look-up", "deliberate look-ups"] },
      { key: "credited", event: "recall.credit", sum: "credited", says: ["memory strengthened by being used", "memories strengthened by being used"] },
    ],
  },
  {
    // PARTLY (audit: built but starved). Since 2026-10-11 (Group 4, review 06
    // C6) the proofs are honest: LINKS LAID is pairs that landed as a link
    // (`deposited`: co-use, contiguity, write-time links), not the rows a flush
    // rewrote, plus the replay's faint trails; and LINKS REACHED RECALL is what
    // a link put in front of the model (pointers shown, candidates a hop lifted
    // into the cut and then shown). Links laid with none reaching recall in the
    // window is amber (`vital`).
    id: "association",
    family: "retrieval",
    build: "partly",
    vital: "reached",
    // Not amber for a new store (reviewer of #423): two weeks of lived days
    // (the window, and one before it for trails to be laid and used) and 20
    // links laid this week, about three a lived day.
    vitalAfter: { livedDays: 14, others: 20 },
    proofs: [
      { key: "links", event: "associate.flush", sum: "deposited", says: ["link laid", "links laid"] },
      // Counted even when the dream is undone (reviewer of #423): an undo
      // takes back what the dreamer chose, not the replay, so the trails stay
      // in the graph and the count says what is there.
      { key: "replayed", event: "dream.begun", sum: "replayLinks", says: ["faint link a dream's replay laid", "faint links a dream's replay laid"] },
      { key: "reached", event: "recall.decision", sum: "linksReached", says: ["memory a link brought to mind", "memories links brought to mind"] },
    ],
  },
  {
    // Built end to end since 2026-09-26 (#243, #247): a date on a note or a
    // session's memories; quiet ones come back as footnotes, plain ones are said.
    id: "prospective",
    family: "retrieval",
    build: "built",
    proofs: [
      { key: "plain", event: "prospective.plain", says: ["reminder said plainly", "reminders said plainly"] },
      { key: "quiet", event: "prospective.fire", says: ["reminder came back as a quiet footnote", "reminders came back as quiet footnotes"] },
    ],
    held: {
      count: (store) => store.datedMemories("0001-01-01", "9999-12-31").length,
      says: ["dated memory held", "dated memories held"],
      none: "Nothing dated yet: a note or a memory given a date comes back around that day.",
    },
    today: true,
  },
  // ── Transformation ──
  {
    // BUILT (2026-09-26, dreaming + consolidation): durability now comes from
    // RETURNS — every spaced return makes a memory fade more slowly, credited
    // the moment it happens (the census) — and the core from its two lanes,
    // decided every lived day (the schedule; every third until 2026-10-24). A dream's merges are
    // consolidation too, and so are its FOLDS (2026-10-20: a fold gathers what
    // belongs together into what it adds up to). The cycle row itself is not a
    // proof (it lands every night).
    //
    // THREE COUNTING GAPS CLOSED (2026-10-20, Mike's "why is Consolidation 0"):
    //   - folds counted nowhere (`dream.changed` keeps a fold under `fold`, not `gist`);
    //   - a RISE was read only at site `consolidate`, which nothing writes: every
    //     crossing is recorded by the decay pass (`sleep/decay.ts`'s header: one
    //     definition of a crossing), so a rise is any move up, whatever its site
    //     (`rose`);
    //   - the exact-copy merge is rare by design (the door turns a repeat in the
    //     same scope away, and leaves no durable row), so it is worded for what
    //     reaches it: a copy written in a second place, merged at sleep.
    id: "consolidation",
    family: "transformation",
    build: "built",
    proofs: [
      { key: "promoted", event: "band.promoted", says: ["memory became core", "memories became core"] },
      { key: "merged", event: "memory.merged", says: ["exact copy merged into the one already held", "exact copies merged into the ones already held"] },
      { key: "dreamMerged", event: "dream.changed", sum: "merge", stands: dreamStands, says: ["near-copy merged in a dream", "near-copies merged in a dream"] },
      { key: "folded", event: "dream.changed", sum: "fold", stands: dreamStands, says: FOLD_SAYS },
      { key: "rose", event: "band.transition", where: (p) => rose(p), says: ["memory rose a band", "memories rose a band"] },
    ],
    census: {
      key: "returns",
      count: (store, sinceDay) => {
        const r = store.returnCounts({ sinceDay });
        return r.awake + r.dream + r.reflection;
      },
      says: ["return that will make a memory fade more slowly", "returns that will make memories fade more slowly"],
    },
    schedule: "consolidate",
  },
  {
    // BUILT (2026-09-26): a few minutes of replay the owner says yes to, by a
    // background agent — merges, links, replays, patterns, flagged
    // contradictions, a journal. A dream is proved by its journal and the
    // changes it made; an ask alone is not a dream.
    id: "dreaming",
    family: "transformation",
    build: "built",
    proofs: [
      // An undone dream is taken back: it no longer lights the mechanism.
      { key: "dreams", event: "dream.journaled", stands: dreamStands, says: ["dream", "dreams"] },
      // A NOMINATION IS A SUGGESTION, NOT A CHANGE (2026-09-27): it moves
      // nothing until a lane promotes the memory awake, so it is said apart —
      // "60 changes dreams made, 3 core suggestions", not "63 changes".
      {
        key: "changes",
        event: "dream.changed",
        sum: "applied",
        less: ["nominate-core"],
        stands: dreamStands,
        says: ["change a dream made", "changes dreams made"],
      },
      { key: "suggestions", event: "dream.changed", sum: "nominate-core", stands: dreamStands, says: ["core suggestion", "core suggestions"] },
    ],
    // v9 (2026-09-27): the waking self after a dream (or on its own) keeps its
    // own record, the `reflections` table, not the event log — so it is
    // counted from the store, like the returns under Consolidation.
    census: {
      key: "reflections",
      count: (store, sinceDay) => store.reflections({ limit: 500 }).filter((r) => r.state === "reflected" && r.day >= sinceDay).length,
      says: ["reflection after a dream", "reflections after dreams"],
    },
  },
  {
    // BUILT (2026-09-29, owner's call after the review of #284): a belief or an
    // identity line is revised under pressure over several days, and an
    // ordinary memory is SETTLED — changed, corrected or open — by a new memory
    // that updates it, a `note` settle, a dream or reflection with a reason, or
    // the owner, with a record and an undo. Noticing a disagreement nobody
    // wrote down near the first memory is the part that stays thin (the dream
    // and the write-time list are the two ways in).
    id: "reconsolidation",
    family: "transformation",
    build: "built",
    proofs: [
      { key: "pressure", event: "revision.pressure", says: ["correction weighed against an old memory", "corrections weighed against old memories"] },
      // DECLARED settles only (2026-10-11, Group 2b): a write's `updates`, a
      // settle, the core's pressure. A settle from before the door said its
      // source reads as declared, as nearly all of them were. A dream's merge
      // and fold write settles of their own; those count once, as the merge or
      // the fold (`dreamSettle`).
      { key: "settled", event: "contradiction.settled", where: (p) => !detectedDoor(p) && !dreamSettle(p), stands: settleStands, says: ["contradiction settled", "contradictions settled"] },
    ],
  },
  {
    // PARTLY (2026-09-26): a dream can write the pattern it sees across
    // memories as a gist of its own (source `dreamed`, starting low). Nothing
    // does it awake yet, and many sessions are not distilled on a schedule.
    id: "episodic-semantic",
    family: "transformation",
    build: "partly",
    proofs: [{ key: "gist", event: "dream.changed", sum: "gist", stands: dreamStands, says: ["pattern dreamed into a memory of its own", "patterns dreamed into memories of their own"] }],
  },
  {
    // BUILT (wave 2 lane C, 0.3.31; read here since 2026-10-26): beliefs about
    // me, us, and the people, projects and places a night's memories name.
    // The night's reflection writes them (`birth_route` `reflection`) and
    // adopts a dream's candidates (`dream`); a session may write one about me
    // or us awake (`session`). Each is born weak and earns its strength from
    // the lived memories filed for it (`belief_support`), and one filed
    // against it presses it (`challengeBelief`, counted under
    // Reconsolidation). The schemas' own events live in the ring, so the
    // light reads the rows: beliefs born in the window by their lived birth
    // day, filings by theirs. A belief carried from v1 (`migrated`) was not
    // born here and is held, not counted as formed. Entity cards are built
    // too (they fade under Forgetting); a card's birth leaves no durable row.
    id: "schema",
    family: "transformation",
    build: "built",
    proofs: [],
    census: [
      {
        key: "born",
        count: (store, sinceDay) => beliefRows(store).filter((r) => r.route !== "dream" && r.route !== "migrated" && r.bornDay >= sinceDay).length,
        says: ["belief formed", "beliefs formed"],
      },
      {
        key: "adopted",
        count: (store, sinceDay) => beliefRows(store).filter((r) => r.route === "dream" && r.bornDay >= sinceDay).length,
        says: ["belief adopted from a dream", "beliefs adopted from a dream"],
      },
      {
        key: "support",
        count: (store, sinceDay) => filings(store, "support", sinceDay),
        says: ["memory filed as support for a belief", "memories filed as support for beliefs"],
      },
      {
        key: "contrary",
        count: (store, sinceDay) => filings(store, "contrary", sinceDay),
        says: ["memory filed against a belief", "memories filed against beliefs"],
      },
    ],
    held: {
      count: (store) => beliefRows(store).length,
      says: ["belief held", "beliefs held"],
      none: "No beliefs yet: the night's reflection forms one when lived memories back it.",
    },
  },
];

/** The events a proof asks the store about (`Proof.reads`): whose memories may carry a feeling. */
export const FELT_EVENTS: ReadonlySet<string> = new Set(
  MECHANISM_EVIDENCE.flatMap((m) => m.proofs.filter((p) => p.reads !== undefined).map((p) => p.event)),
);

/** The window a surface judges over. */
export interface EvidenceWindow {
  /** The lowest lived day a row may carry — the SQL bound, and the census's. */
  readonly sinceDay: number;
  /**
   * The lowest lived day a census counts from, when it is not `sinceDay`: the
   * console reads event rows from a looser lived bound and dates them by the
   * calendar, but a census has only the lived day (review of #629).
   */
  readonly censusSinceDay?: number;
  /** The lived day that counts as today. */
  readonly today: number;
  /** Whether a row falls inside the window. Default: `row.day >= sinceDay`. */
  readonly contains?: (row: EventRow) => boolean;
  /**
   * Which of the window's rows landed TODAY, for `Verdict.firedToday`.
   * Default: `row.day === today` (the lived day). The dashboard hands in the
   * person's calendar day (`store.today()`), which is what "today" means in
   * the sidebar's "Mechanisms today" (2026-10-10). Only rows inside the
   * window are asked, so the window must reach back to the start of today.
   */
  readonly isToday?: (row: EventRow) => boolean;
}

export interface EvidencePart {
  readonly key: string;
  readonly count: number;
  readonly says: readonly [string, string];
}

/** A scheduled mechanism's clock: when its phase last ran, and when it runs next. */
export interface Schedule {
  readonly phase: Phase;
  readonly cadence: number;
  /** The lived day its phase last completed, or null when it never has. */
  readonly lastRanDay: number | null;
  /** Lived days until it is due again; 0 = due at the next session's end. */
  readonly nextInDays: number;
  /** True while the phase is on time: it ran within one cadence of today. */
  readonly onTime: boolean;
}

export interface Verdict {
  readonly id: string;
  readonly family: Family;
  readonly build: Build;
  /** Some proof counted above zero inside the window. */
  readonly fired: boolean;
  /** Every proof's count inside the window (zeros included), census last. */
  readonly parts: readonly EvidencePart[];
  /** The newest backing event seqs, newest first (at most RECENT_IDS). */
  readonly events: readonly number[];
  /** Of the window's firings, how many landed today (only when asked for). */
  readonly today: number | null;
  /**
   * TIMES IT FIRED TODAY (2026-10-10, the sidebar's "Mechanisms today"): the
   * rows that proved it and landed today (`EvidenceWindow.isToday`), counted
   * as ROWS, not amounts: a flush that wrote 8 links is one firing of
   * Association, a deposit of 3 memories one of Salience. A dream's rows (its
   * journal and its changes, `dream.*` under one `ref`) are one firing. Every
   * built mechanism has it (0 when nothing landed today); null when not built.
   */
  readonly firedToday: number | null;
  /** What it holds, when the row declares it; null when unasked or unreadable. */
  readonly held: number | null;
  /** When it did not fire in the window: the newest lived day it ever did. */
  readonly lastFiredDay: number | null;
  /** Set when its other proofs counted in the window and its `vital` one did
   *  not: that proof's key. `fired` is false then. Absent otherwise. */
  readonly starved?: string;
  /** Set instead of `starved` while the store is too young for the vital
   *  proof to be expected (`MechanismEvidence.vitalAfter`): that proof's key.
   *  `fired` is false then too. Absent otherwise. */
  readonly young?: string;
  readonly schedule: Schedule | null;
}

export function payloadOf(row: EventRow): Payload {
  if (row.payload === null) return {};
  try {
    const v: unknown = JSON.parse(row.payload);
    return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Payload) : {};
  } catch {
    return {};
  }
}

/**
 * What makes two rows one firing: a dream's journal row and its changes row
 * are one dream (`dream.*` under the dream's id, `ref`); any other row is its
 * own.
 */
export function firingKey(row: EventRow): string {
  return row.name.startsWith("dream.") && row.ref !== null ? `dream:${row.ref}` : `seq:${row.seq}`;
}

/** The amount this row contributes, or 0 when it does not count. */
/** `amount`, and zero for a row the store says does not count (`Proof.reads`)
 *  or whose act no longer stands (`Proof.stands`). */
export function counted(proof: Proof, row: EventRow, store: ReadOnlyStore): number {
  const p = payloadOf(row);
  const n = amount(proof, p);
  if (n <= 0) return n;
  if (proof.reads !== undefined) {
    try {
      if (!proof.reads(store, p)) return 0;
    } catch {
      // A store that cannot answer is no evidence the row counts.
      return 0;
    }
  }
  if (proof.stands === undefined) return n;
  try {
    return proof.stands(store, row) ? n : 0;
  } catch {
    return n;
  }
}

/**
 * The memories a row names: a deposit's `memoryId`, a turn's two tiers
 * (`surfaced`, `footnotes`: `{ id }` each). No other field is read.
 */
export function memoryIdsOf(p: Payload): string[] {
  const out: string[] = [];
  if (typeof p["memoryId"] === "string") out.push(p["memoryId"]);
  for (const key of ["surfaced", "footnotes"]) {
    const list = p[key];
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const id: unknown = item !== null && typeof item === "object" ? (item as { id?: unknown }).id : item;
      if (typeof id === "string" && !out.includes(id)) out.push(id);
    }
  }
  return out;
}

/**
 * THE FEELINGS ONE BUILD HAS READ (review of #488). Whether a row's memories
 * carry a feeling is asked of hundreds of rows in one build: the week's, a
 * panel's lookback, the "last fired" search, the sidebar's newest rows. Inside
 * `feltScope` the answer is kept per memory id, and each batch of rows is read
 * in ONE `feelingsOn` (`primeFelt`) before its rows are asked. Outside a
 * scope a row reads its own, and nothing is kept between calls, so a
 * long-lived dashboard never answers from a stale read.
 */
const FELT_SCOPES = new WeakMap<ReadOnlyStore, Map<string, readonly FeelingRow[]>>();

/** `fn`, with one feeling read per memory for everything it asks; a scope already open is reused. */
export function feltScope<T>(store: ReadOnlyStore, fn: () => T): T {
  if (FELT_SCOPES.has(store)) return fn();
  FELT_SCOPES.set(store, new Map());
  try {
    return fn();
  } finally {
    FELT_SCOPES.delete(store);
  }
}

/** In one read, the feelings of every memory `rows` name that the open scope has not read yet. No scope: nothing. */
export function primeFelt(store: ReadOnlyStore, rows: readonly EventRow[]): void {
  const known = FELT_SCOPES.get(store);
  if (known === undefined) return;
  const ids = new Set<string>();
  for (const row of rows) {
    if (!FELT_EVENTS.has(row.name)) continue;
    for (const id of memoryIdsOf(payloadOf(row))) if (!known.has(id)) ids.add(id);
  }
  // A failed batch leaves the scope unprimed: each row then asks for itself,
  // inside `counted`'s own catch, so one bad read costs one row, not the build.
  try {
    readFelt(store, known, [...ids]);
  } catch {
    // unprimed
  }
}

function readFelt(store: ReadOnlyStore, into: Map<string, readonly FeelingRow[]>, ids: readonly string[]): void {
  if (ids.length === 0) return;
  const on = store.feelingsOn(ids);
  for (const id of ids) into.set(id, on.get(id) ?? []);
}

/** Of the memories a row names, the ones carrying a recorded feeling, with those feelings, in the row's order. */
export function feltOn(store: ReadOnlyStore, p: Payload): { id: string; feelings: readonly FeelingRow[] }[] {
  const ids = memoryIdsOf(p);
  if (ids.length === 0) return [];
  const known = FELT_SCOPES.get(store) ?? new Map<string, readonly FeelingRow[]>();
  readFelt(store, known, ids.filter((id) => !known.has(id)));
  return ids.flatMap((id) => {
    const feelings = known.get(id) ?? [];
    return feelings.length > 0 ? [{ id, feelings }] : [];
  });
}

function carriesFeeling(store: ReadOnlyStore, p: Payload): boolean {
  return feltOn(store, p).length > 0;
}

/**
 * THE LIVE BELIEFS (Schemas, 2026-10-26): `schema` rows carrying a birth
 * route (v14), which only a belief does, with how and on which lived day each
 * was born. A store before v14 has none.
 */
function beliefRows(store: ReadOnlyStore): { id: string; route: string; bornDay: number }[] {
  if (!store.hasColumn("memories", "birth_route")) return [];
  const out: { id: string; route: string; bornDay: number }[] = [];
  for (const id of store.list({ type: "schema", archived: false })) {
    const row = store.row(id);
    if (row === undefined || row.birth_route === null || row.birth_route === undefined) continue;
    out.push({ id, route: row.birth_route, bornDay: row.birth_day });
  }
  return out;
}

/** Memories filed for (or against) a live belief on a lived day at or after `sinceDay` (`belief_support.day`). */
function filings(store: ReadOnlyStore, stance: "support" | "contrary", sinceDay: number): number {
  let n = 0;
  for (const b of beliefRows(store)) for (const r of store.supportOf(b.id)) if (r.stance === stance && r.day >= sinceDay) n += 1;
  return n;
}

/** A settle's row counts while its pair is still settled — an undo takes it back. */
/**
 * A settle a DETECTED door made (2026-10-11, Group 2b; review 10 C6): a slot
 * proposal confirmed. A dream merge's rows are counted once, as merges
 * (`dreamMerged`), under neither settle proof.
 */
function detectedDoor(p: Payload): boolean {
  // A retelling the engine settled at the write (C1, 2026-12-16) is a detected door too: nobody declared it.
  return p["source"] === "slot" || p["source"] === "retell";
}

/**
 * A settle a DREAM wrote as part of a merge or a fold (the fold since
 * 2026-10-20): one per part it holds over. The dream's work is counted once,
 * as the merge (`dreamMerged`) or the fold (`folded`) under Consolidation and
 * Interference, and not again under Reconsolidation, where one fold of five
 * parts would read as five contradictions settled.
 */
function dreamSettle(p: Payload): boolean {
  return p["source"] === "dream-merge" || p["source"] === "fold";
}

/**
 * A memory that ROSE a band (2026-10-20): any move up, whatever site wrote it
 * (only the decay pass writes them). Not the crossing into identity (cause
 * `promoted`): that is the echo, a lived day later, of the `band.promoted`
 * row already counted as "became core" (`sleep/decay.ts`). Not a `recurve`:
 * the build's constants moved it, not anything the memory lived through.
 */
function rose(p: Payload): boolean {
  return p["direction"] === "up" && p["to"] !== "identity" && p["cause"] !== "promoted" && p["cause"] !== "recurve";
}

function settleStands(store: ReadOnlyStore, row: EventRow): boolean {
  return row.ref === null || store.contradiction(row.ref)?.state === "settled";
}

/** A dream's row counts while the dream is not undone (review of #251). */
function dreamStands(store: ReadOnlyStore, row: EventRow): boolean {
  return row.ref === null || store.dream(row.ref)?.state !== "undone";
}

export function amount(proof: Proof, p: Payload): number {
  if (proof.where !== undefined && !proof.where(p)) return 0;
  if (proof.sum === undefined) return 1;
  let v = num(p[proof.sum]);
  for (const f of proof.less ?? []) v -= num(p[f]);
  return v > 0 ? v : 0;
}

function scheduleOf(store: ReadOnlyStore, phase: Phase, today: number): Schedule {
  const cadence = cadenceFor(phase);
  let lastRanDay: number | null = null;
  try {
    const m = readMarker(store, phase);
    if (m.health === "ok" && m.day !== MARKER_UNSET) lastRanDay = m.day;
  } catch {
    lastRanDay = null;
  }
  if (lastRanDay === null) return { phase, cadence, lastRanDay, nextInDays: 0, onTime: false };
  const nextInDays = Math.max(0, lastRanDay + cadence - today);
  return { phase, cadence, lastRanDay, nextInDays, onTime: today - lastRanDay <= cadence };
}

/**
 * Every mechanism's verdict over one window. One read per event name inside the
 * window, shared by every proof that names it.
 */
export function mechanismEvidence(
  store: ReadOnlyStore,
  window: EvidenceWindow,
): { verdicts: Verdict[]; truncated: boolean } {
  // One feeling read per batch of rows, not per row (`feltScope`).
  return feltScope(store, () => judge(store, window));
}

function judge(store: ReadOnlyStore, window: EvidenceWindow): { verdicts: Verdict[]; truncated: boolean } {
  const contains = window.contains ?? ((row: EventRow) => row.day >= window.sinceDay);
  const isToday = window.isToday ?? ((row: EventRow) => row.day === window.today);
  let truncated = false;
  const windowRows = new Map<string, EventRow[]>();
  const rowsFor = (name: string): EventRow[] => {
    let rows = windowRows.get(name);
    if (rows === undefined) {
      const read = store.eventLog({ name, sinceDay: window.sinceDay, limit: WINDOW_CEILING, order: "desc" });
      if (read.length >= WINDOW_CEILING) truncated = true;
      rows = read.filter(contains);
      primeFelt(store, rows);
      windowRows.set(name, rows);
    }
    return rows;
  };

  const verdicts = MECHANISM_EVIDENCE.map((m): Verdict => {
    const empty = { id: m.id, family: m.family, build: m.build };
    if (m.build === "not") {
      return { ...empty, fired: false, parts: [], events: [], today: null, firedToday: null, held: null, lastFiredDay: null, schedule: null };
    }
    const parts: EvidencePart[] = [];
    const backing: EventRow[] = [];
    let today = 0;
    const firedToday = new Set<string>();
    for (const proof of m.proofs) {
      let total = 0;
      for (const row of rowsFor(proof.event)) {
        const n = counted(proof, row, store);
        if (n > 0) {
          total += n;
          backing.push(row);
          if (row.day === window.today) today += n;
          if (isToday(row)) firedToday.add(firingKey(row));
        }
      }
      parts.push({ key: proof.key, count: total, says: proof.says });
    }
    for (const c of censusesOf(m)) {
      let count = 0;
      try {
        count = c.count(store, window.censusSinceDay ?? window.sinceDay);
      } catch {
        // A store that cannot answer the census simply has no census count.
      }
      parts.push({ key: c.key, count, says: c.says });
    }
    // A store that will not answer reads as unknown (null), never as zero —
    // zero turns the light grey, and a failed read is not evidence of nothing.
    let held: number | null = null;
    if (m.held !== undefined) {
      try {
        held = m.held.count(store);
      } catch {
        held = null;
      }
    }
    const anyPart = parts.some((p) => p.count > 0);
    const vitalCount = m.vital === undefined ? null : (parts.find((p) => p.key === m.vital)?.count ?? 0);
    const without = anyPart && vitalCount === 0 ? m.vital : undefined;
    const others = parts.reduce((t, p) => t + (p.key === m.vital ? 0 : p.count), 0);
    const mature = m.vitalAfter === undefined || (window.today >= m.vitalAfter.livedDays && others >= m.vitalAfter.others);
    const starved = without !== undefined && mature ? without : undefined;
    const young = without !== undefined && !mature ? without : undefined;
    const fired = anyPart && without === undefined;
    const events = backing
      .sort((a, b) => b.seq - a.seq)
      .slice(0, RECENT_IDS)
      .map((r) => r.seq);
    let lastFiredDay: number | null = null;
    if (!fired) {
      // Only the newest LOOKBACK rows of each name are searched.
      for (const proof of m.proofs) {
        const rows = store.eventLog({ name: proof.event, order: "desc", limit: LOOKBACK });
        if (proof.reads !== undefined) primeFelt(store, rows);
        for (const row of rows) {
          if (counted(proof, row, store) > 0) {
            if (lastFiredDay === null || row.day > lastFiredDay) lastFiredDay = row.day;
            break;
          }
        }
      }
    }
    return {
      ...empty,
      fired,
      parts,
      events,
      today: m.today === true ? today : null,
      firedToday: firedToday.size,
      held,
      lastFiredDay,
      schedule: m.schedule === undefined ? null : scheduleOf(store, m.schedule, window.today),
      ...(starved === undefined ? {} : { starved }),
      ...(young === undefined ? {} : { young }),
    };
  });
  return { verdicts, truncated };
}

/** How many of the twelve are built at all ("partly" counts), for a headline. */
export function builtCount(): number {
  return MECHANISM_EVIDENCE.filter((m) => m.build !== "not").length;
}
