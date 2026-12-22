/**
 * `recall/` — retrieval and priming. Cues → activation → the surfacing gate → a
 * bounded injection, plus the footnote tier, plus noticing afterwards whether a
 * surfaced memory was actually used.
 *
 * The module's spine, and where each piece lives:
 *
 *   `cues.ts`      strip host boilerplate, then rarity-weighted, word-bounded cues
 *   `feeling-ask.ts` a deliberate question about feeling, and what a stamp answers to
 *   `activate.ts`  three channels — cue, semantic, arrival — against the cache box
 *   `gate.ts`      the hard gates, this turn's own background bar, the tiers
 *   `session.ts`   per-session gate state, PERSISTED (the ruling this module exists to honor)
 *   `prime.ts`     context priming, an experiment (2026-10-19): the session's train of thought and sources
 *   `render.ts`    composed budget, explicit trim order, tail sentinel
 *   `tunables.ts`  every knob, in one visible place
 *
 * Two properties are structural here and worth stating at the top:
 *
 * **BUILD and RECORD are separate steps** (contract §5 G3). `build()` is pure with
 * respect to durable state: it reads, scores, gates and composes, and writes
 * nothing — not gate state, not telemetry. `recall()` calls it and then records.
 * That split is what makes guarantee 2 achievable: **a latency-budget abort has
 * zero side effects** — nothing injected, nothing buffered, no telemetry, no fire
 * budget spent. *A slow subconscious is worse than a quiet one.*
 *
 * **NO GENERATIVE MODEL CALL, EVER, on this path.** There is no client, no fetch,
 * no URL in this directory, and a test enumerates that. An embedding may be
 * consulted — but only as an INPUT the caller supplies, and its absence degrades
 * to lexical-only rather than failing (contract §5 G1).
 */
import type { Kind } from "../types.js";
import { TUNABLES as PHYSICS, USE_TIER_WEIGHT, strength } from "../physics/index.js";
import type { CreditOutcome, ReturnOutcome, UseTier } from "../physics/index.js";
import type { ProseDoc, Store } from "../store/index.js";
import { isChapterSummary, stemTerm, tokenize } from "../store/index.js";
import { readerNoteLine } from "../reader-note.js";
import { activate, isBeliefRow, primeOf, seeAlso } from "./activate.js";
import type { Candidate, LearnedCuesFn, SpreadFn, SpreadStats } from "./activate.js";
import type { FeelingAskInput } from "./feeling-ask.js";
import { buildCues, detectAffect, stripBoilerplate } from "./cues.js";
import type { Cue } from "./cues.js";
import { floorUnit, gate } from "./gate.js";
import { habituatedIds } from "./habituation.js";
import { LT3D_ARM, heldIds } from "./demote.js";
import { aboutOwnerPreference, ownerPreference } from "./owner-preference.js";
import { LT3P_ARM, pickPreferences } from "./prefs.js";
import { planPrime, saveTrain } from "./prime.js";
import type { PrimeInput, PrimePlan, TrainState } from "./prime.js";
import type { Background, CandidateVerdict, Verdict } from "./gate.js";
import { NO_MOOD, currentMood } from "./mood.js";
import { ASKED_KIND, askedCueRef, boundTurnCues, loadCueTrained, loadGateState, loadTurnCues, saveCueTrained, saveGateState, saveTurnCues, turnCueRecord, turnCueRef } from "./session.js";
import type { GateRecordInput } from "../store/index.js";
import type { CueWord, GateState, SemanticSource } from "./session.js";
import { FOOTNOTE_HEADER_STEP_1, beliefLine, render } from "./render.js";
import { armOf } from "./arms.js";
import type { TurnArms } from "./arms.js";
import type { BeliefLine } from "./render.js";
import { headOf, standingOf, unsettledCompetition } from "./standing.js";
import { foldLeads } from "./fold-lead.js";
import type { FoldLead } from "./fold-lead.js";
import type { RenderResult, Resolve, Resolved } from "./render.js";
import { StepClock } from "./steps.js";
import { withTunables } from "./tunables.js";
import type { RecallTunables } from "./tunables.js";
import { TOLD_SOURCE } from "../told.js";
import { OWN_PLUMBING_META_KEY } from "../remember/own-plumbing.js";

/** At most this many mood-lifted ids on a decision (`moodMatchedIds`) — the
 *  same cap the credit row puts on `shownNotUsed` (2026-10-14). */
export const MOOD_MATCHED_IDS_CAP = 64;

/** How many near misses a decision row names (`stopCounts`, F1, 2026-10-30); `nearMiss.count` is the whole of them. */
export const NEAR_MISS_IDS_CAP = 3;

/**
 * WHICH GATE KEPT A MEMORY'S WORDS OFF THE TURN (2026-11-13, observation only):
 * a stable short code per gate, in the order the gate applies them
 * (`gate.ts#gate`, then the loud tier's one slot, then the render's bytes).
 * Index order IS stage order: a later code got further. Codes are kept stable
 * once written, since rows are read across releases.
 *
 *   dark      uncued (`dark-uncued`), hard gate (a)
 *   dedup     already shown this session (`dedup-suppressed`)
 *   floor     under the absolute floor (`below-floor`), hard gate (b)
 *   bar       under the turn's admission bar (`below-bar` as a verdict)
 *   echo      this session wrote it (`echo-skipped`)
 *   project   another project's work (`project-skipped`)
 *   temporal  the only cue was a date (`cue-only-temporal`)
 *   told      a starter memory, quiet at most (`told-quiet`)
 *   cold      the store too small to tell (`cold-start-undiscriminating`)
 *   cuefrac   too little of it from cues (`cue-fraction`), hard gate (c)
 *   strong    under the loud tier's strong floor (`below-strong-floor`)
 *   loudbar   under the loud bar (`below-bar` as `loudBlockedBy`)
 *   inhibited a near-duplicate or earlier version of one admitted (`inhibited`)
 *   outranked loud-eligible, but the loud slot went to a stronger one
 *   trimmed   the gate surfaced it and the render cut it for bytes
 */
export const LOUD_GATES = [
  "dark",
  "dedup",
  "floor",
  "bar",
  "echo",
  "project",
  "temporal",
  "told",
  "cold",
  "cuefrac",
  "strong",
  "loudbar",
  "inhibited",
  "outranked",
  "trimmed",
] as const;
export type LoudGate = (typeof LOUD_GATES)[number];

/** One candidate that did not show loud: id, activation, the gate that stopped
 *  it, and — where the gate has one — the threshold it failed (`limit`) and the
 *  number compared to it when that is not `act` (`value`: the cue fraction, or
 *  activation less priming). Two decimals, ids and numbers only. */
export interface LoudRejected {
  readonly id: string;
  readonly gate: LoudGate;
  readonly act: number;
  readonly limit?: number;
  readonly value?: number;
}

/**
 * `by`: the gate that refused the loud tier this turn — the furthest any
 * candidate got (`LOUD_GATES` order), the strongest on a tie; null when a
 * memory showed loud; `empty` when no cued candidate reached the gate. The
 * candidate that set it may well have been shown as a footnote: `by` names
 * how far the turn's best got, not why a memory went unshown.
 * `lead`: that candidate's row, so `by`'s number is on the row (absent when
 * `by` is null or `empty`).
 * `top`: candidates NOT SHOWN AT ALL — neither loud nor a footnote (those
 * are on the row already, under `surfaced` and `footnotes`) — closest to the
 * gate that stopped each first: `value` (or `act`) over `limit` where the
 * gate has a threshold, then the gates without one, furthest stage first and
 * strongest within it. At most `LOUD_REFUSAL_ROWS`, and rows are dropped from
 * the end until the field is under `LOUD_REFUSAL_BYTES` serialized.
 */
export interface LoudRefusal {
  readonly by: LoudGate | "empty" | null;
  readonly lead?: LoudRejected;
  readonly top: readonly LoudRejected[];
}

/** A turn priming ran on and touched nothing (a quiet turn's numbers). */
const NO_PRIME: PrimeSummary = {
  sources: { used: 0, wrote: 0, open: 0 },
  train: false,
  candidates: 0,
  cut: 0,
  capped: 0,
  trainCentre: null,
  shown: 0,
  lifted: 0,
  byLink: 0,
  byTrain: 0,
  byTag: 0,
};

export * from "./cues.js";
export * from "./feeling-ask.js";
export * from "./gate.js";
export * from "./mood.js";
export * from "./rated.js";
export * from "./habituation.js";
export * from "./demote.js";
export * from "./prefs.js";
export * from "./prime.js";
export * from "./render.js";
export * from "./session.js";
export { ledLines } from "./fold-lead.js";
export { SEE_ALSO_NAMES_READ, namedIds, recallableRow, seeAlso } from "./activate.js";
export { STEP_NAMES, StepClock } from "./steps.js";
export type { StepName } from "./steps.js";
export type { SeeAlso, SeeAlsoInput } from "./activate.js";
export * from "./standing.js";
export * from "./recency-ask.js";
export * from "./time-ask.js";
export * from "./tunables.js";
export { activate, isBeliefRow, isHandoff, isSelfPage, gatedSal, primeChannel, primeOf, recordedIdentity, salienceRank } from "./activate.js";
export type { CandidatePrime, FeelingLane, LearnedCuesFn, PrimeStats, SpreadFn, SpreadStats } from "./activate.js";
export type { Candidate, ActivationResult } from "./activate.js";
import type { ActivationResult } from "./activate.js";

/** Telemetry: ids, counts, scores, tiers, reasons. NEVER body text or turn text. */
export interface RecallEvent {
  at: number;
  name: string;
  ref?: string;
  data?: Record<string, string | number | boolean | null>;
}

export interface RecallOptions {
  store: Store;
  /** Overrides on the CAL table. Every one is a calibration claim (scar §2.8). */
  tunables?: Partial<RecallTunables>;
  /** The host's injection ceiling (scar §2.18 — the ceiling is a host capability). */
  budgetBytes?: number;
  /** The latency line for the build pass, ms: past it a turn reads as late (`lateMs`), and is shown all the same. */
  budgetMs?: number;
  onEvent?: (e: RecallEvent) => void;
  /** Injectable clock, so the latency budget is testable without sleeping. */
  now?: () => number;
}

export interface Turn {
  sessionId: string;
  text: string;
  /**
   * WHERE THE TIME WENT (LT2, 2026-11-09): a clock the caller started before
   * its own steps (`Counterpart#recallForTurn` laps the arrivals, the embed and
   * the rest before handing the turn over), lapped through the build and the
   * record. Absent: the build starts its own. Read by nothing that decides.
   */
  clock?: StepClock;
  /** The turn's embedding, supplied by the caller. NEVER fetched here. */
  vector?: readonly number[];
  /**
   * The semantic channel ALREADY RANKED — the lagged cue the detached worker
   * resolved after the previous turn (`session.ts`). It exists because ranking
   * WAS the expensive half: `Store.nearestTo` measured 590-1040 ms over v1's
   * 13,862 JSON-stored vectors (2026-09-04). Since box 3 went to float32 BLOBs
   * (2026-09-05) the same rank measures ~2 ms warm and ~18 ms cold in a fresh
   * hook process on the live store's 2,207 vectors, and ~60 ms p50 / ~160 ms
   * p95 cold at 22,207 (2026-10-19, 25 fresh processes per number, bun on
   * macOS; ~/counterparts-notes/2026-10-19-first-prompt-recall-diagnosis.md).
   * Supplied hits replace the scan; an empty array means "nothing was near"
   * and degrades.
   */
  semanticHits?: readonly { id: string; score: number }[];
  /** Where the semantic input came from, for the decision record. Defaults to
   *  `in-line` when a vector is supplied and `none` when nothing is. */
  semanticSource?: SemanticSource;
  /** The turn a lagged cue was computed from. Provenance, not a knob. */
  semanticFromTurn?: number;
  /** handle -> memory ids; >= 2 ids makes the handle ambiguous (INTERFACE-GAPS #2). */
  aliases?: ReadonlyMap<string, readonly string[]>;
  /** Temporal cues — `prospective.arrivals()`, mapped to `{id, weight}` at the
   *  composition root (`src/core/retrieval.ts`, SEAMS item D). They enter through
   *  the CUE channel and no other; see `activate.ts`'s header for why the word
   *  "arrival" means two different things on the two sides of this seam. */
  temporal?: readonly { id: string; weight: number }[];
  /** Spreading activation (SEAMS item L), injected at the composition root.
   *  Hops MODULATE candidates the conversation already reached, and may add a
   *  few QUIET POINTERS — memories only links reached, footnote tier only
   *  (2026-09-28; the gate's one named lane past hard gate (a)). */
  spread?: SpreadFn;
  /**
   * CUE LEARNING'S READ (2026-10-24, R3 — an experiment): the learned
   * word-to-memory pairs out of some index terms, faded to a lived day,
   * injected at the composition root (`retrieval.ts`, from `associate/`)
   * only while `physics.CUE_LEARNING` is on. A learned pair is one more cue
   * (`activate.ts`). Absent: nothing learned is read.
   */
  learned?: LearnedCuesFn;
  /** Lived day. Defaults to the store's clock (scar E8 — lived, not calendar). */
  day?: number;
  budgetBytes?: number;
  /**
   * Per-turn override of the LATENCY line, which since LT1 (2026-10-30) only
   * decides what `lateMs` reads: nothing is given up past it. No live path sets
   * this today.
   */
  budgetMs?: number;
  /**
   * A DELIBERATE question, which may be about feeling (2026-09-30, U13): who is
   * asking, and the owner's names. Set only by the deliberate ask
   * (the old `mcp/deliberate.ts#answerQuestion` until 2026-10-03; meaning
   * mode's now, when it asks); absent on every ambient turn, so the
   * feeling lane (`activate.ts`, `feeling-ask.ts`) never runs there and the
   * ambient affect gates (§9 G10/G11) are untouched.
   */
  feeling?: FeelingAskInput;
  /**
   * THE ECHO SET (2026-10-19, feedback-loop part C, an experiment): memories
   * this session wrote (since its last compaction, when the host knows one),
   * which are already in its context. Ambient only — set by
   * `Counterpart#recallForTurn` and by nothing on the deliberate path — and
   * the gate turns each away as `echo-skipped` where it would have been shown
   * (`gate.ts`). Absent or empty: nothing is skipped.
   */
  echo?: ReadonlySet<string>;
  /**
   * ANOTHER PROJECT'S WORK (2026-10-21, wave 2 lane G): is this id work from
   * a project other than the turn's folder's? Ambient only — bound by
   * `Counterpart#recallForTurn`. With `RECALL_BY_PROJECT` on the gate turns
   * such a memory away as `project-skipped`; else, with
   * `CROSS_PROJECT_BAR_LIFT` above 1, it faces that lift on its bars.
   */
  elsewhere?: (id: string) => boolean;
  /**
   * A FOLDER THAT DOESN'T EXPORT (FI1, 2026-10-30): is this id closed by the
   * host's folder setting? Asked of what see-also would bring, and of nothing
   * else: a memory the turn's own words reach isn't fenced. Ambient only —
   * bound by `Counterpart#recallForTurn`. Absent: a host with no setting.
   */
  namedClosed?: (id: string) => boolean;
  /**
   * CONTEXT PRIMING (an experiment, 2026-10-19; `prime.ts`): this turn's own
   * vector for the train of thought, one hop along links, and what is open in
   * this folder. Ambient only — set by `Counterpart#recallForTurn` and by
   * nothing on the deliberate path. Absent: priming does not run.
   */
  prime?: PrimeInput;
  /**
   * THE BELIEFS SLOT'S LOOKUP (wave 2 lane E, 2026-10-22): the current
   * beliefs about the subjects this turn's words name, bound by the
   * composition root from `schemas/` (`Schemas#beliefsNamedIn`). Ambient
   * only. Absent, or `BELIEFS_IN_RECALL` off: no slot, and the turn is what it was.
   */
  beliefs?: BeliefsFn;
  /**
   * THE SESSION'S ARMS (2026-11-30, `arms.ts`): which side of each armed
   * change this session runs, and the old arms' "would have" tally. Ambient
   * only — set by `Counterpart#recallForTurn` on a store that opted in.
   * Absent: every change runs "new", the shipped default.
   */
  arms?: TurnArms;
}

/** One belief the lookup offers the slot (lane E). Reads only. */
export interface BeliefOffer {
  readonly id: string;
  /** The subject's name as the slot says it ("" for a nameless one). */
  readonly subject: string;
  readonly statement: string;
  /** Physics' strength today. */
  readonly strength: number;
  /** Memories counted for it. */
  readonly support: number;
  readonly contested: boolean;
}

/** Text (stripped of host boilerplate) and the lived day → the beliefs on the subjects it names. */
export type BeliefsFn = (text: string, day: number) => readonly BeliefOffer[];

/**
 * What the beliefs slot did on one turn (lane E), on the durable decision row:
 * how many beliefs the subjects named offered, which the turn showed (after
 * the floor, the session's dedup, the cap and the render's trim), and their
 * bytes. Null when the slot did not run (off, no lookup, a quiet turn).
 */
export interface BeliefSlotSummary {
  readonly offered: number;
  readonly shown: readonly string[];
  readonly bytes: number;
}

/**
 * What priming did on one turn (2026-10-19, an experiment), on the durable
 * decision row: which kinds of source counted (so "on, nothing primed" reads
 * apart from "off"), whether a train of thought existed, and of the memories
 * SHOWN, how many were primed, by which channel, and how many only because of
 * it (`lifted`). Counts only; which ones are on the rows of `surfaced` and
 * `footnotes` (`primed` there). Null when priming did not run.
 */
export interface PrimeSummary {
  readonly sources: { readonly used: number; readonly wrote: number; readonly open: number };
  readonly train: boolean;
  /** Candidates the cut kept that priming reached. */
  readonly candidates: number;
  /** Of those, kept only because of it. */
  readonly cut: number;
  /** How many the ceiling (`PRIME_CEILING`) bound. */
  readonly capped: number;
  /** The cosine with the train a candidate had to beat for a train head start
   *  (the candidates' mean under centring, or the floor), rounded; null when
   *  no candidate was scored against a train. */
  readonly trainCentre: number | null;
  readonly shown: number;
  readonly lifted: number;
  readonly byLink: number;
  readonly byTrain: number;
  /** Of the shown, how many a source's TAGS primed (lane E, `TAGS_PRIME`;
   *  part of `byLink`, whose channel tag partners ride). */
  readonly byTag: number;
}

export type DecisionReason =
  | "rendered"
  | "empty-turn"
  | "no-candidates"
  | "all-gated"
  | "budget-quiet";

/**
 * The per-turn surfacing decision record — content-by-reference from day one
 * (contract §5 G14, scar §2.20). Ids, counts, scores, reasons. No bodies, and no
 * cue TOKENS either: a cue token is a word the user typed, and turn text is
 * exactly what telemetry may not carry.
 */
export interface RecallDecision {
  readonly sessionId: string;
  readonly turn: number;
  readonly day: number;
  readonly observer: boolean;
  readonly reason: DecisionReason;
  /**
   * Always false since 2026-10-30 (LT1): a slow turn no longer gives up. The
   * field stays because the row has always carried it and readers name it.
   * Rows and logs from before then can say `latency-abort`; none is written now.
   */
  readonly aborted: false;
  readonly storeSize: number;
  readonly background: Background;
  /** Which boilerplate strippers fired, by NAME (§9 G3). */
  readonly stripped: string[];
  readonly cueCount: number;
  readonly ambiguousCueCount: number;
  readonly carriedCueCount: number;
  readonly semanticUsed: boolean;
  readonly semanticDegraded: boolean;
  /**
   * WHERE the semantic channel's input came from, by name — including every way
   * it was dark. The measured failure this closes: both live paths built their
   * turn without a vector, so `semanticUsed: false` was written on every real
   * turn and said nothing about why (scar §2.4 — "did not fire" and "was never
   * asked" are different records).
   *
   * NOT in `RECALL_DECISION_FIELDS`: the durable surface set is hashed to decide
   * whether a human rating carries across a code change (parallel §5 G12), and
   * moving it mid-run would invalidate every carried verdict. This rides the
   * adapter's own `adapter.recall` row instead, like `semanticUsed` before it.
   */
  readonly semanticSource: SemanticSource;
  /** For a lagged cue: the turn it was computed from. Null otherwise. */
  readonly semanticFromTurn: number | null;
  readonly candidates: number;
  readonly verdicts: CandidateVerdict[];
  readonly surfaced: string[];
  readonly footnotes: string[];
  readonly affectFlag: boolean;
  readonly affectReason: string;
  /**
   * How many memories this turn admitted (loud or quiet) that the current mood
   * had lifted (recall G18) — a memory that carried a feeling matching how someone
   * feels now. Counts only; which feeling is never named. 0 on a turn with no
   * mood, and on every quiet turn.
   */
  readonly moodMatched: number;
  /**
   * WHICH admitted memories the mood lifted (2026-10-14, lightly held): the ids
   * behind `moodMatched`, in verdict order, at most `MOOD_MATCHED_IDS_CAP` (the
   * cap `shownNotUsed` has on the credit row) — so a later re-test with mood
   * matching on can compare their use. Ids only; empty whenever `moodMatched`
   * is 0, which is every turn while the mood weights stay 0.
   */
  readonly moodMatchedIds: string[];
  /**
   * How many memories this turn would have shown (loud, footnote or quiet
   * pointer) but did not because this session wrote them — the echo skip
   * (2026-10-19, part C; `Turn.echo`). A count, so a review can see what a
   * long session lost. 0 when no echo set was given.
   */
  readonly echoSkipped: number;
  /** How many this turn would have shown but did not because they are another
   *  project's work (`Turn.elsewhere`, `RECALL_BY_PROJECT`, 2026-10-21). 0 when off. */
  readonly projectSkipped: number;
  /** How many only `CROSS_PROJECT_BAR_LIFT` kept below their bar this turn —
   *  another project's work that would otherwise have shown (2026-10-21). */
  readonly crossProjectLifted: number;
  /**
   * WHAT STOPPED A MEMORY, COUNTED (N1, 2026-10-25 — observation only): beside
   * `echoSkipped` and `projectSkipped`, how many candidates each other
   * mechanism kept from showing this turn, so "why did fewer memories show"
   * is a query over the rows. Every count is read off `verdicts` and the
   * render's `trimmed` after the turn was decided: nothing here is judged by
   * them, and nothing more is read from the store (`stopCounts`). Counts,
   * and since F1 the closest near misses' ids. All 0 on a quiet turn. All five absent when `STOP_COUNTS`
   * is off, so an off turn's row is the row before them.
   *
   * `habituationCut`: turned away `below-bar` that the bar habituation's lift
   * alone stopped — it cleared the bar it would have faced without it. Not
   * one `crossProjectLifted` already counts: each candidate is in one count.
   */
  readonly habituationCut?: number;
  /** `below-bar` within `margin` of the bar it faced (activation ≥ (1 − margin)
   *  × bar; `NEAR_MISS_MARGIN`, the value used recorded here), not already
   *  counted in `habituationCut` or `crossProjectLifted`. `ids` (F1, 2026-10-30):
   *  the closest to their bars, at most `NEAR_MISS_IDS_CAP`; absent when none. */
  readonly nearMiss?: { readonly margin: number; readonly count: number; readonly ids?: readonly string[] };
  /** Admitted past its tier's cap (`capped`, the gate's slots and the quiet
   *  pointers'): ranked, and not fitted. */
  readonly capped?: number;
  /** Admitted to a tier, then cut by the render to fit the turn's bytes (the
   *  `surfaced` and `footnote` lanes of `trimmed`; the beliefs slot gives way
   *  first and never takes a memory's room, so it displaces none). */
  readonly budgetTrimmed?: number;
  /** Lateral inhibition (`inhibited`): an earlier version whose head was
   *  brought in, or a near-duplicate of a stronger admitted one. */
  readonly inhibited?: number;
  /** WHICH GATE REFUSED THE LOUD TIER (2026-11-13, observation only, with the
   *  counts above and under the same switch): `LoudRefusal`, read off the
   *  gate's own verdicts and what the render showed (`loudRefusal`). */
  readonly loudRefusal?: LoudRefusal;
  /** How many olders of an unsettled pair counted at a weight this turn, their
   *  newer a candidate too (E3, 2026-10-24; which ones: `competed` on their
   *  verdicts and shown tier rows). Absent when `UNSETTLED_COMPETES` is off or
   *  the turn never reached the gate, so an off turn's row is as before. */
  readonly pairsCompeted?: number;
  /** What context priming did this turn (2026-10-19, `PrimeSummary`); null when it did not run. */
  readonly primed: PrimeSummary | null;
  /** What the beliefs slot did this turn (lane E, `BeliefSlotSummary`); null when it did not run. */
  readonly beliefs: BeliefSlotSummary | null;
  /**
   * What spreading did this turn (association build 1, 2026-09-28): seeds,
   * nodes expanded, where and why it stopped, contributions computed and how
   * many LANDED on a candidate. Null when it did not run. Counts only. On the
   * durable `recall.decision` row (`RECALL_DECISION_FIELDS`), added to the
   * surface set the way `moodMatched` was — the parallel run it was frozen for
   * is over.
   */
  readonly spread: SpreadStats | null;
  /** Scored candidates the candidate cut left out (never a silent cut). */
  readonly dropped: number;
  /**
   * AGED CHAPTERS (FD1 step 5, 2026-11-07): chapters and frozen full copies
   * this ambient turn left out because their latest chapter is
   * `LAST_HERE_LIFE_DAYS` or more lived days old (`activate.ts#journalAged`).
   * A named skip, counted like below-reach. 0 on a turn that read nothing.
   */
  readonly journalAged: number;
  /**
   * THE JOURNAL'S SHARE (FD1 step 5): journal rows (chapters, frozen copies,
   * chapter summaries) in the scored pool after the chapter fold, in the
   * candidates the cut kept, and how many the cut kept in all (quiet pointers
   * not counted, on either side) — so the slot
   * share is `kept / of`, read live rather than replayed. Counts only.
   */
  readonly journalCandidates: { readonly pool: number; readonly kept: number; readonly of: number };
  /**
   * LT3-D (2026-12-01, an experiment, `demote.ts`): on a turn of a session
   * with an arm for `lt3d-demote`, the memories the hold reached. `held`: the
   * eligible ones the quiet tier took (arm "new": held back, not shown; arm
   * "old": shown as ever, unless the render trimmed them — `footnotes` says).
   * `exempt`: eligible by their ratings, but owner rulings or preferences
   * (`ownerPreference`), and shown. Absent when the turn has no arm for it, or
   * both are empty: a store not opted in writes the row it always did.
   */
  readonly lt3d?: { readonly held: readonly string[]; readonly exempt: readonly string[] };
  /**
   * LT3-P (2026-12-01, an experiment, `prefs.ts`): on a turn of a session
   * with an arm for `lt3p-prefs`, the owner preferences the turn cued into
   * the quiet tier. `picks`: the ones chosen to show in full (arm "old": shown
   * as titles, the shadow pick). `full`: shown in full (arm "new"; also in
   * `surfaced`). `degraded`: picks the render's bytes turned back into titles.
   * `capped`: cued preferences past `LT3P_MAX_PER_TURN`, left titles. Absent
   * when the turn has no arm for it or nothing was cued.
   */
  readonly lt3p?: {
    readonly picks: readonly string[];
    readonly full: readonly string[];
    readonly degraded: readonly string[];
    readonly capped: readonly string[];
  };
  readonly bytes: number;
  readonly budgetBytes: number;
  readonly sentinel: string | null;
  readonly trimmed: { lane: string; id: string | null }[];
  readonly elapsedMs: number;
  /**
   * How far past the latency line (`BUDGET_MS`) this turn's build ran, ms; 0 when
   * it did not (LT1, 2026-10-30). A turn this late used to be thrown away with
   * its answer finished. `lateMs > 0` is what `latency-abort` used to count.
   */
  readonly lateMs: number;
  /**
   * WHERE THE TIME WENT (LT2 part 1, 2026-11-09, measurement only): ms per step
   * of this turn's pass (`steps.ts#STEP_NAMES`), a step that did not run
   * absent. The build's steps sum to about `elapsedMs`; the steps before it
   * (`embed`, `arrivals`, …) and `record` after it are outside `elapsedMs`.
   * Absent when `STEP_TIMING` is off, so an off turn's row is as before.
   */
  readonly steps?: Readonly<Record<string, number>>;
}

export interface RecallResult {
  /** The empty string on a quiet turn — never an empty block. */
  readonly injection: string;
  readonly decision: RecallDecision;
}

export type CreditReason =
  | "credited"
  | "observer"
  | "ambiguous-handle-trains-nothing"
  | "already-credited-at-or-above"
  | "physics-refused";

export interface CreditResult {
  readonly credited: boolean;
  readonly reason: CreditReason;
  readonly tier: UseTier;
  readonly w: number;
  /** Physics' own verdict, when it was consulted, with the return it tried for a credited use. */
  readonly outcome: (CreditOutcome & { readonly ret?: ReturnOutcome | null }) | null;
  /**
   * CUE LEARNING (2026-10-24, R3): the word-to-memory deltas this use earned
   * from the turn that showed the memory — for the caller to hand to
   * `associate/` (recall does not import it). Absent when nothing trains.
   */
  readonly cues?: readonly LearnedCueDelta[];
}

/** One word-to-memory delta (R3), structurally `associate`'s `CueDelta`. `token` is an index term; signed. */
export interface LearnedCueDelta {
  readonly token: string;
  readonly id: string;
  readonly delta: number;
}

/**
 * How much of a full use a credit at this tier trains the cue pairs of the
 * turn that showed the memory (R3): opened, quoted (`referenced`), drawn on
 * (`engaged`) and rated 2–3 (`useful`, `referenced`) fully; rated 1
 * (`ontopic`) a small share; shown and unrated (`shown`), and the display
 * tiers, nothing — training on mere showing would feed the loop (surfaced →
 * wired → surfaced more).
 */
export function cueTrainShare(tier: UseTier, t: RecallTunables): number {
  switch (tier) {
    case "referenced":
    case "engaged":
    case "useful":
      return 1;
    case "ontopic":
      return t.CUE_TRAIN_RATED_ONE;
    default:
      return 0;
  }
}

/**
 * The cue words worth keeping from a turn's cues (R3): this turn's own words
 * (never carried), unambiguous, with weight — every one already a word the
 * index holds (`buildCues` drops a df-0 word: the privacy guard) — as index
 * terms, one entry per term, strongest first.
 */
export function cueWordsOf(cues: readonly Cue[]): CueWord[] {
  const byTerm = new Map<string, number>();
  for (const c of cues) {
    if (c.carried || c.ambiguous || !(c.weight > 0)) continue;
    const term = stemTerm(c.token);
    if (term.length === 0) continue;
    byTerm.set(term, Math.max(byTerm.get(term) ?? 0, c.weight));
  }
  return [...byTerm].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
}

interface BuildOutput {
  decision: RecallDecision;
  /**
   * Which semantic calibration this build used (`ActivationResult.semantic`),
   * when activation ran with a semantic input. NOT a decision-record field (that
   * set is hashed); it rides the recording half's telemetry instead.
   */
  semantic?: ActivationResult["semantic"];
  /**
   * The feeling lane on a deliberate ask (`ActivationResult.feeling`): whether
   * the question was about feeling, and the nominated candidates' softened
   * strengths by id. Like `semantic`, NOT a decision-record field. Absent on an
   * ambient turn and on a quiet build.
   */
  feeling?: ActivationResult["feeling"];
  /** The journal rows each chapter absorbed (`ActivationResult.folded`), for the record step. Absent on a quiet build. */
  folded?: ActivationResult["folded"];
  injection: string;
  state: GateState;
  /** Cue tokens to carry into the next turn. State, not telemetry (see NOTES.md). */
  carry: string[];
  render: RenderResult | null;
  gateStatus: "loaded" | "absent" | "unreadable";
  /** The train of thought to save at the record step (priming, 2026-10-19). Absent: none to save. */
  train?: TrainState;
  /** This turn's cue words, kept at the record step beside what it showed (R3). Absent: none. */
  cueWords?: CueWord[];
}

export class Recall {
  readonly store: Store;
  readonly tunables: RecallTunables;
  /** One predicate, one definition: the store's. Never re-derived here. */
  readonly observer: boolean;

  private readonly budgetBytes: number;
  private readonly budgetMs: number;
  private readonly onEvent: ((e: RecallEvent) => void) | undefined;
  private readonly now: () => number;
  /** Observer-only: gate state that may never be deposited, so it lives here. */
  private readonly volatile = new Map<string, GateState>();

  constructor(opts: RecallOptions) {
    this.store = opts.store;
    this.tunables = withTunables(opts.tunables ?? {});
    this.observer = opts.store.observer;
    this.budgetBytes = opts.budgetBytes ?? this.tunables.BUDGET_BYTES;
    this.budgetMs = opts.budgetMs ?? this.tunables.BUDGET_MS;
    this.onEvent = opts.onEvent;
    this.now = opts.now ?? (() => Date.now());
  }

  // ── the hot path ─────────────────────────────────────────────────────────

  /**
   * BUILD: read, score, gate, compose. Writes nothing durable and emits nothing.
   * Exposed because "build and record are separate steps" is only a real property
   * if the build is separately callable — a private half is a promise, not a seam.
   */
  /** The byte budget a turn gets when it names none (SO1 step 4: the owed line is taken from it). */
  budget(): number {
    return this.budgetBytes;
  }

  build(turn: Turn): BuildOutput {
    const started = this.now();
    // WHERE THE TIME WENT (LT2): the caller's clock when it started one.
    const clock = turn.clock ?? new StepClock();
    const day = turn.day ?? this.store.livedDay();
    const budgetBytes = turn.budgetBytes ?? this.budgetBytes;
    const budgetMs = turn.budgetMs ?? this.budgetMs;

    const loaded = this.observer
      ? { state: this.volatileState(turn.sessionId), status: "loaded" as const }
      : loadGateState(this.store, turn.sessionId, this.tunables.MAX_SESSION_RECORDS);
    const state = loaded.state;
    clock.lap("gateLoad");
    const turnNo = state.turn + 1;

    // The semantic channel's input, judged ONCE: a vector this caller embedded,
    // or a ranking somebody else already did. Both are "the channel had input";
    // the SOURCE says which, and when there was none, why not.
    const semanticOffered =
      (turn.vector !== undefined && turn.vector.length > 0) || turn.semanticHits !== undefined;
    const semanticSource: SemanticSource =
      turn.semanticSource ?? (semanticOffered ? "in-line" : "none");
    const semanticFromTurn = turn.semanticFromTurn ?? null;

    const { text, stripped } = stripBoilerplate(turn.text);
    const affect = detectAffect(text);
    const carriedIn =
      state.carriedFromTurn === turnNo - 1 && state.carriedCues.length > 0
        ? state.carriedCues
        : [];
    // CONTEXT PRIMING (an experiment, 2026-10-19): planned from reads only —
    // the session's sources and its train of thought. Ambient only (the
    // deliberate path never sets `turn.prime`). A failed plan primes nothing.
    let plan: PrimePlan | null = null;
    if (turn.prime !== undefined && (this.tunables.PRIME_LINK_UNITS > 0 || this.tunables.PRIME_TRAIN_SHARE > 0)) {
      try {
        plan = planPrime({
          store: this.store,
          sessionId: turn.sessionId,
          state,
          turnNo,
          day,
          echo: turn.echo,
          prime: turn.prime,
          // The semantic channel is the worker's rank of the previous exchange.
          lagged: turn.vector === undefined && turn.semanticHits !== undefined,
          t: this.tunables,
        });
      } catch {
        plan = null;
      }
    }
    clock.lap("primePlan");

    // HOW LATE THE TURN RAN (LT1, 2026-10-30): read once, when the decision is
    // done, against the line that used to throw the answer away. And where the
    // time went (LT2): whatever ran since the last named step is `rest`.
    const elapsed = (): { elapsedMs: number; lateMs: number; steps?: Readonly<Record<string, number>> } => {
      const elapsedMs = this.now() - started;
      clock.lap("rest");
      return {
        elapsedMs,
        lateMs: Math.max(0, elapsedMs - budgetMs),
        ...(this.tunables.STEP_TIMING ? { steps: clock.snapshot() } : {}),
      };
    };
    const quiet = (
      reason: DecisionReason,
      partial: Partial<RecallDecision> = {},
    ): BuildOutput => ({
      decision: {
        sessionId: turn.sessionId,
        turn: turnNo,
        day,
        observer: this.observer,
        reason,
        aborted: false,
        storeSize: 0,
        background: {
          regime: "absolute-thin-background",
          n: 0,
          mean: 0,
          sd: 0,
          // The floors are in CUE UNITS now (`gate.ts#floorUnit`), and a quiet
          // turn reports `storeSize: 0` — it never counted one. Quoting the
          // floor at that store size is the honest reading of this record: no
          // store, no unit, no bar anything was judged against.
          bar: this.tunables.FLOOR_GLOBAL_UNITS * floorUnit(0),
          strongBar: this.tunables.FLOOR_GLOBAL_UNITS * floorUnit(0),
          floor: this.tunables.FLOOR_GLOBAL_UNITS * floorUnit(0),
        },
        stripped,
        cueCount: 0,
        ambiguousCueCount: 0,
        carriedCueCount: carriedIn.length,
        semanticUsed: semanticOffered,
        semanticDegraded: false,
        semanticSource,
        semanticFromTurn,
        candidates: 0,
        verdicts: [],
        surfaced: [],
        footnotes: [],
        affectFlag: false,
        affectReason: "no-feeling-in-turn",
        moodMatched: 0,
        moodMatchedIds: [],
        echoSkipped: 0,
        projectSkipped: 0,
        crossProjectLifted: 0,
        ...this.stops(turn.sessionId, () => NO_STOPS(this.tunables)),
        ...this.refusal(turn.sessionId, () => loudRefusal([], [], [], this.tunables)),
        primed: plan === null ? null : { ...NO_PRIME, sources: plan.sources, train: plan.activation.train !== null },
        beliefs: null,
        spread: null,
        dropped: 0,
        journalAged: 0,
        journalCandidates: { pool: 0, kept: 0, of: 0 },
        bytes: 0,
        budgetBytes,
        sentinel: null,
        trimmed: [],
        ...elapsed(),
        ...partial,
      },
      injection: "",
      state,
      carry: [],
      render: null,
      gateStatus: loaded.status,
      ...(plan === null ? {} : { train: plan.next }),
    });

    if (text.trim().length === 0) return quiet("empty-turn");

    // THE BELIEFS SLOT (wave 2 lane E): a subject this turn names is enough —
    // read once, before the memories, and shown whatever the footnotes do.
    const beliefPicks = this.pickBeliefs(turn, text, day, state);
    clock.lap("beliefs");
    const withBeliefs = (out: BuildOutput): BuildOutput => this.beliefsOnly(out, beliefPicks, turnNo, budgetBytes);

    // Cold start is STRICTER, not looser: below a minimum store size the variance
    // estimate is meaningless and small stores over-surface (§9 G13).
    // A count, not a list of every live id (Lane 0, scale review C4: 16% of a
    // turn at 10x). The same WHERE (`memoryWhere`).
    const storeSize = this.store.countMemories({ archived: false });
    // COLD START ENDS ON LIVED MEMORIES ONLY (S1 review, ROADMAP 11-03): the
    // starter set (`core/told.ts`) is no evidence the store has grown, so the
    // regime is read on what was lived. Rarity and the floor unit keep the
    // whole store, the population the word counts (`docFrequency`) are taken over.
    const livedSize = this.store.countMemories({ archived: false, notSource: TOLD_SOURCE });
    const maxCandidates =
      livedSize < this.tunables.COLD_START_MIN_STORE
        ? this.tunables.COLD_START_MAX_CANDIDATES
        : this.tunables.MAX_CANDIDATES;
    clock.lap("counts");

    // How each person feels now — only what was RECORDED in the last few hours
    // (recall G18; no classifier). Read on the store's clock, which is the clock the
    // feelings were stamped with.
    // With both mood weights at 0 (2026-10-10, review 02 C3) a mood could lift
    // nothing, so the `feelings` scan is not run; the code stays for a re-test.
    const moodWeighs = this.tunables.MOOD_SAME_WEIGHT > 0 || this.tunables.MOOD_CROSS_WEIGHT > 0;
    const mood = moodWeighs ? currentMood(this.store, this.store.now(), this.tunables) : NO_MOOD;
    clock.lap("mood");

    const act = activate(
      this.store,
      {
        text,
        vector: turn.vector,
        hits: turn.semanticHits,
        carried: carriedIn,
        aliases: turn.aliases,
        temporal: turn.temporal,
        spread: turn.spread,
        ...(turn.learned === undefined || !PHYSICS.CUE_LEARNING ? {} : { learned: turn.learned }),
        day,
        selfFelt: affect.selfFelt,
        mood,
        maxCandidates,
        storeSize,
        livedSize,
        ...(turn.feeling === undefined ? {} : { feeling: turn.feeling }),
        ...(plan === null ? {} : { prime: plan.activation }),
        clock,
      },
      this.tunables,
    );
    // Activation's last stretch: the quiet pointers and its result (LT2).
    clock.lap("pointers");

    const carry = act.cues
      .filter((c) => !c.carried)
      .slice(0, this.tunables.MAX_CUES)
      .map((c) => c.token);
    const cueStats = {
      cueCount: act.cues.length,
      ambiguousCueCount: act.cues.filter((c) => c.ambiguous).length,
      carriedCueCount: carriedIn.length,
      storeSize: act.storeSize,
      semanticDegraded: act.semanticDegraded,
      journalAged: act.journalAged,
      journalCandidates: act.journal,
    };

    if (act.candidates.length === 0) {
      return withBeliefs({ ...quiet("no-candidates", cueStats), carry });
    }

    // THE CHAIN HEAD WINS (2026-10-11, Group 2): an earlier version the turn
    // reached is shown as the memory that holds now (`headsWin`).
    // OUR OWN PLUMBING (2026-11-04, TC1, `remember/own-plumbing.ts`): a row the
    // write read as a refused call or the session's limits is kept for a
    // deliberate recall (a question, an id) and never offered at a prompt.
    // A deliberate feeling ask keeps it, as habituation leaves that ask alone.
    const reached = headsWin(this.store, act.candidates, day);
    clock.lap("settledOver");
    const candidates = turn.feeling === undefined ? reached.filter((c) => !(this.store.row(c.id)?.meta ?? "").includes(`"${OWN_PLUMBING_META_KEY}"`)) : reached;
    clock.lap("plumbing");
    if (candidates.length === 0) return withBeliefs({ ...quiet("no-candidates", cueStats), carry });
    // HABITUATION (an experiment, 2026-10-19, light): who was rated 0 in enough
    // recent sessions. Ambient turns only: a deliberate feeling ask is untouched.
    const habituated = turn.feeling === undefined ? habituatedIds(this.store, day, this.tunables) : new Map<string, number>();
    clock.lap("habituation");
    // LT3-D (2026-12-01, an experiment, `demote.ts`): only a turn whose session
    // carries an arm for it — never `armOf`, whose default "new" would hold on
    // every store. Ambient turns only, never under observer. Owner rulings and
    // preferences are exempt: never held, logged as `exempt` when shown.
    const lt3dArm = turn.feeling === undefined && !this.observer && this.tunables.LT3D_HOLD ? turn.arms?.arms[LT3D_ARM] : undefined;
    const lt3dEligible = lt3dArm === undefined ? null : heldIds(this.store, day, turn.sessionId, this.tunables);
    const preference = new Map<string, boolean>();
    const isPreference = (id: string): boolean => {
      if (!preference.has(id)) {
        let p = true; // unreadable: err toward exempting
        try {
          p = ownerPreference(this.store.row(id), this.store.tagsOf(id).map((t) => t.tag));
        } catch {
          p = true;
        }
        preference.set(id, p);
      }
      return preference.get(id) ?? true;
    };
    const lt3dHold = new Set<string>();
    const lt3dExempt = new Set<string>();
    if (lt3dEligible !== null && lt3dEligible.size > 0) {
      // A CHAIN HEAD STANDS FOR ITS EARLIER VERSIONS (review of #886): holding
      // a head takes down the earlier one it inhibits, so a head is exempt when
      // anything it stands for, or any candidate whose head it is, is a preference.
      const earlierOf = new Map<string, string[]>();
      for (const c of candidates) {
        if (c.head === undefined) continue;
        const list = earlierOf.get(c.head) ?? [];
        list.push(c.id);
        earlierOf.set(c.head, list);
      }
      for (const c of candidates) {
        if (!lt3dEligible.has(c.id)) continue;
        const stands = [...(c.standsFor === undefined ? [] : [c.standsFor]), ...(earlierOf.get(c.id) ?? [])];
        if (isPreference(c.id) || stands.some(isPreference)) lt3dExempt.add(c.id);
        else lt3dHold.add(c.id);
      }
    }
    clock.lap("lt3dHold");
    // AN UNSETTLED PAIR COMPETES (2026-10-24, E3, an experiment): the older of
    // a standing unsettled pair, its newer reached this turn too, counts at a
    // weight in the gate. Off: nothing is read.
    const competing = this.tunables.UNSETTLED_COMPETES
      ? unsettledCompetition(this.store, candidates, day, {
          k: this.tunables.UNSETTLED_COMPETE_K,
          simFloor: this.tunables.UNSETTLED_COMPETE_SIM_FLOOR,
          windowDays: this.tunables.UNSETTLED_COMPETE_WINDOW_DAYS,
        })
      : null;
    clock.lap("competing");

    // "Same as" links among the candidates (S2): a linked pair never hides one side as a near-duplicate.
    let sameAs: ReadonlyMap<string, readonly { readonly other: string }[]> = new Map();
    try {
      sameAs = this.store.sameLinksOf(candidates.map((c) => c.id));
    } catch {
      sameAs = new Map();
    }
    const gated = gate(
      {
        candidates,
        state,
        storeSize: act.storeSize,
        livedSize,
        affectStated: affect.stated,
        turn: turnNo,
        ...(turn.echo === undefined || turn.echo.size === 0 ? {} : { echo: turn.echo }),
        ...(turn.elsewhere !== undefined && this.tunables.RECALL_BY_PROJECT ? { elsewhere: turn.elsewhere } : {}),
        ...(turn.elsewhere !== undefined && !this.tunables.RECALL_BY_PROJECT && this.tunables.CROSS_PROJECT_BAR_LIFT > 1 ? { crossing: turn.elsewhere } : {}),
        ...(habituated.size === 0 ? {} : { habituated }),
        ...(competing === null || competing.size === 0 ? {} : { competing }),
        ...(lt3dHold.size === 0 ? {} : { hold: { ids: lt3dHold, apply: lt3dArm === "new" } }),
        ...(sameAs.size === 0 ? {} : { sameAs }),
      },
      this.tunables,
    );
    clock.lap("gate");

    // SEE-ALSO FROM NAMED IDS (PP1, 2026-10-29, an experiment): a shown
    // memory whose text names another's id brings it along, one each,
    // `SEE_ALSO_MAX` a turn, after everything the gate admitted (so the byte
    // budget trims them first among footnotes; a belief line goes before). Its verdict becomes an ordinary footnote's,
    // `trains` true, marked `via: "see-also"` — the record step and the
    // credit pass then treat it as any footnote: a use trains this turn's
    // words to it. Off, or nothing named: the turn is as before.
    const byId = new Map(candidates.map((c) => [c.id, c]));
    // LT3-D: named ids the hold kept see-also from bringing along (arm "new").
    const seeAlsoHeld = new Set<string>();
    const along = seeAlso({
      store: this.store,
      day,
      shown: [...gated.surfaced, ...gated.footnotes].map((c) => c.id),
      namers: [...gated.surfaced, ...gated.footnotes].filter((c) => c.linkOnly !== true).map((c) => c.id),
      candidates: byId,
      verdicts: gated.verdicts,
      seen: state.surfaced,
      ...(turn.echo === undefined ? {} : { echo: turn.echo }),
      // Never another project's work, under the hard filter OR the higher bar
      // (review of #681): a named id is no way round Mike's "slightly higher
      // bar" for crossing work; personal memories cross as ever.
      ...(turn.elsewhere !== undefined && (this.tunables.RECALL_BY_PROJECT || this.tunables.CROSS_PROJECT_BAR_LIFT > 1)
        ? { elsewhere: turn.elsewhere }
        : {}),
      ...(turn.namedClosed === undefined ? {} : { closed: turn.namedClosed }),
      ...(habituated.size === 0 ? {} : { habituated }),
      // LT3-D: on the hold's arm, a named id brings no held memory along.
      // Its suppressions are recorded, so the row says what the hold kept out this way.
      ...(lt3dArm === "new" && lt3dEligible !== null && lt3dEligible.size > 0
        ? {
            held: (id: string) => {
              const hold = lt3dEligible.has(id) && !isPreference(id);
              if (hold) seeAlsoHeld.add(id);
              return hold;
            },
          }
        : {}),
      background: gated.background.bar,
      t: this.tunables,
    });
    clock.lap("seeAlso");
    const alongIds = new Set(along.map((x) => x.id));
    // The turn's verdicts from here on: a brought-along candidate's own
    // (below its bar, say) is replaced by its see-also one; one no channel
    // reached is added.
    const judged: CandidateVerdict[] = along.length === 0 ? gated.verdicts : [
      ...gated.verdicts.map((v) => along.find((x) => x.id === v.id)?.verdict ?? v),
      ...along.filter((x) => !gated.verdicts.some((v) => v.id === x.id)).map((x) => x.verdict),
    ];

    // LT3-P (2026-12-01, an experiment, `prefs.ts`): the owner preferences the
    // turn cued into the quiet tier, on a session with an arm for it — never
    // `armOf`, whose default "new" would promote on every store. "new" shows
    // them in full; "old" leaves them titles and logs the pick.
    const lt3pArm = turn.feeling === undefined && !this.observer && this.tunables.LT3P_PROMOTE ? turn.arms?.arms[LT3P_ARM] : undefined;
    const lt3p =
      lt3pArm === undefined
        ? null
        : pickPreferences(
            gated.footnotes.map((c) => ({ id: c.id, uncued: c.linkOnly === true || alongIds.has(c.id) })),
            // The narrower pick (Mike, 12-01 08:11): about him or us.
            (id: string) => {
              try {
                return aboutOwnerPreference(this.store.row(id));
              } catch {
                return false;
              }
            },
            this.tunables.LT3P_MAX_PER_TURN,
          );
    const promoted = lt3pArm === "new" && lt3p !== null ? new Set(lt3p.picks) : new Set<string>();

    // A SUMMARY'S LINE LEADS WITH THE FOLDED MEMORY THAT MATCHED (2026-12-22,
    // `fold-lead.ts`): which part, by the summary's id. Never on a memory LT3-P
    // picked, in either arm: its full showing stays as it was, and an open of the
    // pick (the read the arms are compared on) isn't drawn off to the part.
    const leads = this.tunables.FOLD_LEAD
      ? foldLeads({
          store: this.store,
          day,
          shown: [...gated.surfaced, ...gated.footnotes].map((c) => c.id).filter((id) => lt3p === null || !lt3p.picks.includes(id)),
          candidates,
          verdicts: gated.verdicts,
          ...(turn.namedClosed === undefined ? {} : { closed: turn.namedClosed }),
          ...(lt3dArm === "new" ? { held: lt3dHold } : {}),
        })
      : new Map<string, FoldLead>();
    clock.lap("settledOver");

    const docs = new Map<string, ProseDoc>();
    for (const c of candidates) docs.set(c.id, c.doc);
    for (const x of along) docs.set(x.id, x.doc);
    // Quiet pointers render with their one-word label (`FRAMING.linked`).
    const linked = new Set(candidates.filter((c) => c.linkOnly === true).map((c) => c.id));
    const lifted = new Set(candidates.filter((c) => c.lifted === true).map((c) => c.id));
    // A memory's standing in a contradiction (2026-09-29): read once per id per
    // build — the trim loop composes more than once.
    const standings = new Map<string, { prefix: string; suffix: string } | null>();
    const standing = (id: string, led = false): { prefix: string; suffix: string } | null => {
      const key = led ? `led ${id}` : id;
      if (!standings.has(key)) {
        // The render so far is the render's; the lookup is the settled pairs' (LT2).
        clock.lap("render");
        let s: { prefix: string; suffix: string } | null = null;
        try {
          // Its `(earlier: …)` pointers, the best-reached this turn first.
          s = standingOf(this.store, id, { rank: (e) => byId.get(e)?.activation, led });
        } catch {
          s = null;
        }
        standings.set(key, s);
        clock.lap("settledOver");
      }
      return standings.get(key) ?? null;
    };
    // A reader host's own note says whose it is (CX2, `reader-note.ts`), once per id per build.
    const readers = new Map<string, string | null>();
    const readerOf = (id: string): string | null => {
      if (!readers.has(id)) {
        let line: string | null = null;
        try {
          line = readerNoteLine(this.store.row(id));
        } catch {
          line = null;
        }
        readers.set(id, line);
      }
      return readers.get(id) ?? null;
    };
    const resolve: Resolve = (id) => {
      const doc = docs.get(id);
      const base0 = resolveDoc(doc, id);
      const base = promoted.has(id) && doc !== undefined ? { ...base0, body: doc.body } : base0;
      const who = readerOf(id);
      const r = who === null ? base : { ...base, reader: who };
      const led = leads.get(id);
      const st = standing(id, led !== undefined);
      const partNote = led === undefined ? null : readerOf(led.id);
      const lead = led === undefined ? {} : { lead: { id: led.id, title: resolveDoc(docs.get(led.id), led.id).title, titleBytes: this.tunables.FOLD_LEAD_TITLE_BYTES, after: `${led.suffix}${partNote === null ? "" : ` (${partNote})`}`, plain: standing(id) } };
      const withStanding = { ...r, ...lead, ...(st === null ? {} : { standing: { prefix: st.prefix, suffix: st.suffix } }) };
      if (alongIds.has(id)) return { ...withStanding, seeAlso: true, titleBytes: this.tunables.SEE_ALSO_TITLE_BYTES };
      return linked.has(id) ? { ...withStanding, linked: true } : withStanding;
    };

    const rendered = render(
      {
        turn: turnNo,
        affectFlag: gated.affectFlag,
        surfaced: gated.surfaced.map((c) => c.id),
        footnotes: [...gated.footnotes.map((c) => c.id).filter((id) => !promoted.has(id)), ...along.map((x) => x.id)],
        ...(beliefPicks === null || beliefPicks.lines.length === 0 ? {} : { beliefs: beliefPicks.lines }),
        ...(promoted.size === 0 ? {} : { preferences: [...promoted], preferenceBytes: this.tunables.LT3P_FULL_BYTES }),
        budgetBytes,
        gistBytes: this.tunables.GIST_BYTES,
        titleBytes: this.tunables.FOOTNOTE_TITLE_BYTES,
        pressureRatio: this.tunables.BUDGET_PRESSURE,
        // OQ4's arm (`arms.ts`): the old arm's sessions keep step 1's header.
        ...(armOf(turn.arms, "oq4-header") === "old" ? { footnoteHeader: FOOTNOTE_HEADER_STEP_1 } : {}),
      },
      resolve,
    );
    clock.lap("render");
    // Which part each line led with, by id, as rendered (a lead cut for bytes is not one).
    const led = new Set(rendered.led);
    const verdicts = led.size === 0 ? judged : judged.map((v) => (led.has(v.id) ? { ...v, part: (leads.get(v.id) as FoldLead).id } : v));

    const nothingAdmitted =
      gated.surfaced.length === 0 && gated.footnotes.length === 0 && !gated.affectFlag;
    // A turn that handed over only the beliefs slot (lane E) RENDERED: bytes
    // went out, and every reader of `reason` (fired.ts, the narrators, the
    // ring's `recall.quiet`) must not count it as a quiet turn (review of #588).
    const reason: DecisionReason =
      rendered.text !== "" && rendered.beliefs.length > 0
        ? "rendered"
        : nothingAdmitted
          ? "all-gated"
          : rendered.text === ""
            ? "budget-quiet"
            : "rendered";

    // The admitted memories the mood lifted, by id (2026-10-14): `moodMatched`
    // counts them all, `moodMatchedIds` names the first MOOD_MATCHED_IDS_CAP.
    const moodLifted = verdicts
      .filter((v) => (v.verdict === "surfaced" || v.verdict === "footnoted") && (v.mood ?? 0) > 0)
      .map((v) => v.id);
    // What priming did to what was SHOWN (after the render's trim).
    const shownSet = new Set([...rendered.surfaced, ...rendered.preferences, ...rendered.footnotes]);
    const shownPrimed = verdicts.filter((v) => v.primed !== undefined && shownSet.has(v.id) && (v.verdict === "surfaced" || v.verdict === "footnoted"));
    const primed: PrimeSummary | null =
      plan === null
        ? null
        : {
            sources: plan.sources,
            train: plan.activation.train !== null,
            candidates: act.prime?.primed ?? 0,
            cut: act.prime?.cut ?? 0,
            capped: act.prime?.capped ?? 0,
            trainCentre: act.prime?.trainCentre == null ? null : Math.round(act.prime.trainCentre * 10_000) / 10_000,
            shown: shownPrimed.length,
            lifted: shownPrimed.filter((v) => v.primed?.lifted === true).length,
            byLink: shownPrimed.filter((v) => (v.primed?.link ?? 0) > 0).length,
            byTrain: shownPrimed.filter((v) => (v.primed?.train ?? 0) > 0).length,
            byTag: shownPrimed.filter((v) => (v.primed?.tag ?? 0) > 0).length,
          };
    const decision: RecallDecision = {
      sessionId: turn.sessionId,
      turn: turnNo,
      day,
      observer: this.observer,
      reason,
      aborted: false,
      storeSize: act.storeSize,
      background: gated.background,
      stripped,
      cueCount: cueStats.cueCount,
      ambiguousCueCount: cueStats.ambiguousCueCount,
      carriedCueCount: cueStats.carriedCueCount,
      semanticUsed: semanticOffered,
      semanticDegraded: act.semanticDegraded,
      semanticSource,
      semanticFromTurn,
      candidates: act.candidates.length,
      verdicts,
      // Loud only (review of #887): LT3-P's full showings are `lt3p.full`, recorded apart below.
      surfaced: rendered.surfaced,
      footnotes: rendered.footnotes,
      affectFlag: rendered.affectFlag,
      affectReason: gated.affectReason,
      moodMatched: moodLifted.length,
      moodMatchedIds: moodLifted.slice(0, MOOD_MATCHED_IDS_CAP),
      echoSkipped: verdicts.filter((v) => v.verdict === "echo-skipped").length,
      projectSkipped: verdicts.filter((v) => v.verdict === "project-skipped").length,
      // What the lift alone kept back, less what see-also then showed.
      crossProjectLifted: alongIds.size === 0 ? gated.crossLifted.length : gated.crossLifted.filter((id) => !alongIds.has(id)).length,
      // The gate's own verdicts, not the see-also copies: which loud check
      // stopped a memory is the gate's to say (2026-11-13).
      ...this.stops(turn.sessionId, () => stopCounts(verdicts, gated.crossLifted, rendered.trimmed, this.tunables)),
      ...this.refusal(turn.sessionId, () => loudRefusal(gated.verdicts, rendered.surfaced, [...rendered.footnotes, ...rendered.preferences], this.tunables)),
      ...(competing === null ? {} : { pairsCompeted: gated.competed.length }),
      primed,
      beliefs: beliefPicks === null ? null : { offered: beliefPicks.offered, shown: rendered.beliefs, bytes: rendered.beliefBytes },
      // What the gate SHOWED of the pointers activation handed it, after the
      // render's trim: the pointer lane's last number (2026-09-28).
      spread:
        act.spread === null
          ? null
          : {
              ...act.spread,
              pointersShown: rendered.footnotes.filter((id) => linked.has(id)).length,
              liftedShown: [...rendered.surfaced, ...rendered.preferences, ...rendered.footnotes].filter((id) => lifted.has(id)).length,
              pointersUnanchored: verdicts.filter((v) => v.via === "link" && v.verdict === "dark-uncued").length,
            },
      dropped: act.dropped,
      journalAged: act.journalAged,
      journalCandidates: act.journal,
      // LT3-D, logged the same in both arms: what the gate held (or, on "old",
      // would have), plus what see-also would have brought along — on "old"
      // the eligible ids it did bring, on "new" the ones the hold refused.
      ...lt3dField(
        lt3dArm,
        [
          ...gated.held,
          ...(lt3dArm === "new"
            ? [...seeAlsoHeld]
            : lt3dEligible === null
              ? []
              : along.map((x) => x.id).filter((id) => lt3dEligible.has(id) && !isPreference(id))),
        ].filter((id, i, all) => all.indexOf(id) === i),
        gated.footnotes.filter((c) => lt3dExempt.has(c.id)).map((c) => c.id),
        turn.arms,
      ),
      ...lt3pField(lt3pArm, lt3p, rendered.preferences, rendered.trimmed.filter((x) => x.lane === "preference").map((x) => x.id ?? ""), turn.arms),
      bytes: rendered.bytes,
      budgetBytes,
      sentinel: rendered.sentinel,
      trimmed: rendered.trimmed.map((x) => ({ lane: x.lane, id: x.id })),
      ...elapsed(),
    };

    return {
      decision,
      injection: rendered.text,
      state,
      carry,
      render: rendered,
      gateStatus: loaded.status,
      semantic: act.semantic,
      folded: act.folded,
      ...(act.feeling === null ? {} : { feeling: act.feeling }),
      ...(plan === null ? {} : { train: plan.next }),
      ...(PHYSICS.CUE_LEARNING ? { cueWords: cueWordsOf(act.cues) } : {}),
    };
  }

  /**
   * BUILD, then RECORD. The record step is where gate state is persisted and
   * telemetry is emitted. A late turn records like any other (contract §5 G2,
   * since LT1): its answer was already finished, so it is shown.
   */
  recall(turn: Turn): RecallResult {
    // One clock through the build and the record (LT2), the caller's when it has one.
    const clock = turn.clock ?? new StepClock();
    const built = this.build(turn.clock === undefined ? { ...turn, clock } : turn);
    const d = built.decision;

    if (built.gateStatus === "unreadable") {
      this.emit("recall.gate.reset", turn.sessionId, { status: built.gateStatus });
    }

    const next: GateState = {
      ...built.state,
      turn: d.turn,
      lastDay: d.day,
      surfaced: { ...built.state.surfaced },
      affectFiredTurn: d.affectFlag ? d.turn : built.state.affectFiredTurn,
      carriedCues: built.carry,
      carriedFromTurn: d.turn,
    };
    for (const id of d.surfaced) {
      next.surfaced[id] = { turn: d.turn, tier: "surfaced", trains: trainsOf(d.verdicts, id) };
    }
    // LT3-P (`prefs.ts`): a preference shown in full is remembered as a full
    // showing marked as one, so the session doesn't show it again, a quote of
    // it is credited, and a rating of it counts toward the boundary's coverage
    // (`rated.ts#ratedCoverage`) — never as a loud line (`scoreShowings`).
    for (const id of d.lt3p?.full ?? []) {
      next.surfaced[id] = { turn: d.turn, tier: "surfaced", trains: trainsOf(d.verdicts, id), via: "preference" };
    }
    for (const id of d.footnotes) {
      // A quiet pointer is remembered AS one (2026-09-28), so the credit pass
      // can count how many were later expanded — whether they are used at all.
      const via = d.verdicts.find((v) => v.id === id)?.via;
      next.surfaced[id] = {
        turn: d.turn,
        tier: "footnoted",
        trains: trainsOf(d.verdicts, id),
        ...(via === "link" || via === "see-also" ? { via } : {}),
      };
    }
    // THE BELIEFS THE SLOT SHOWED (lane E): their own records, so the slot
    // does not show one twice in a session and a rating may name it.
    if (d.beliefs !== null && d.beliefs.shown.length > 0) {
      const beliefs: Record<string, number> = { ...(next.beliefs ?? {}) };
      for (const id of d.beliefs.shown) beliefs[id] = d.turn;
      next.beliefs = beliefs;
    }
    // WHICH JOURNAL ROWS A SHOWN CHAPTER ABSORBED (2026-10-15): a chapter's
    // use credits these and no others (`creditCopies`) — the summaries of the
    // chapters the turn's cues actually reached, not every chapter's.
    if (built.folded !== undefined && built.folded.size > 0) {
      const folded: Record<string, string> = { ...(next.folded ?? {}) };
      for (const id of [...d.surfaced, ...(d.lt3p?.full ?? []), ...d.footnotes]) for (const row of built.folded.get(id) ?? []) folded[row] = id;
      next.folded = folded;
    }
    // THE TURN'S CUE WORDS, beside what it showed (R3 cue learning): only on
    // a turn that showed a memory, never under observer — in the same write
    // as the gate state, so the record step stays one transaction.
    const cueRow: GateRecordInput[] =
      PHYSICS.CUE_LEARNING && !this.observer && built.cueWords !== undefined && built.cueWords.length > 0 && d.surfaced.length + d.footnotes.length + (d.lt3p?.full.length ?? 0) > 0
        ? [turnCueRecord(this.store, { sessionId: turn.sessionId, ref: turnCueRef(d.turn), turn: d.turn, day: d.day, words: built.cueWords })]
        : [];
    this.persist(next, "recall", cueRow);
    if (cueRow.length > 0) {
      try {
        boundTurnCues(this.store, turn.sessionId, d.turn, this.tunables.MAX_SESSION_RECORDS);
      } catch (err) {
        this.emit("recall.cues.bound.failed", turn.sessionId, { code: err instanceof Error ? err.name : "unknown" });
      }
    }
    // The train of thought moves on with this turn (priming, 2026-10-19). An
    // observer keeps none (an instrument deposits nothing); a lost write costs
    // the train one turn, never the recall.
    if (built.train !== undefined && !this.observer) {
      try {
        saveTrain(this.store, turn.sessionId, built.train, d.day);
      } catch (err) {
        this.emit("recall.prime.save.failed", turn.sessionId, { code: err instanceof Error ? err.name : "unknown" });
      }
    }

    this.emitTelemetry(d, built.render);
    // WHICH PAIR RAN (review MINOR 2): the identity box 3 recorded at this
    // activation, the path, and the floor/weight `semanticTuning` chose — on the
    // telemetry ring, so a live row can say it, beside the decision record.
    if (built.semantic !== undefined && built.semantic !== null) {
      this.emit("recall.semantic.tuning", d.sessionId, {
        turn: d.turn,
        identity: built.semantic.identity,
        path: built.semantic.path,
        floor: built.semantic.floor,
        weight: built.semantic.weight,
        source: d.semanticSource,
      });
    }
    // The record's own time (gate state, the train, telemetry), after the build's
    // `elapsedMs` — so the steps go onto the decision now, `record` included.
    clock.lap("record");
    return { injection: built.injection, decision: d.steps === undefined ? d : { ...d, steps: clock.snapshot() } };
  }

  /**
   * THE BELIEFS SLOT'S PICK (wave 2 lane E, 2026-10-22): what the turn's
   * subjects offer, above `BELIEFS_SLOT_FLOOR` (strictly: a belief born at
   * the ceiling with nothing behind it does not show), not shown earlier this
   * session, strongest first, at most `BELIEFS_SLOT_MAX`, each composed as
   * its line. Null when the slot does not run (off, or no lookup bound). A
   * lookup that throws offers nothing. Reads only.
   */
  private pickBeliefs(turn: Turn, text: string, day: number, state: GateState): { offered: number; lines: BeliefLine[] } | null {
    if (!this.tunables.BELIEFS_IN_RECALL || turn.beliefs === undefined) return null;
    let offers: readonly BeliefOffer[] = [];
    try {
      offers = turn.beliefs(text, day);
    } catch {
      offers = [];
    }
    const seen = state.beliefs ?? {};
    const byId = new Map<string, BeliefOffer>();
    for (const b of offers) if (!byId.has(b.id)) byId.set(b.id, b);
    // HABITUATION (2026-10-19), for belief lines too: one rated 0 in enough
    // recent sessions rests, as a footnote's raised bar would — the slot has
    // no bar to raise, so it is left out until a later 2 or 3 or the window passes.
    const habituated = byId.size === 0 || !(this.tunables.HABITUATION_BAR_LIFT > 0) ? new Map<string, number>() : habituatedIds(this.store, day, this.tunables);
    const picked = [...byId.values()]
      .filter((b) => b.strength > this.tunables.BELIEFS_SLOT_FLOOR && seen[b.id] === undefined && !habituated.has(b.id))
      .sort((a, b) => b.strength - a.strength || (a.id < b.id ? -1 : 1))
      .slice(0, Math.max(0, Math.floor(this.tunables.BELIEFS_SLOT_MAX)));
    return {
      offered: byId.size,
      lines: picked.map((b) => ({ id: b.id, text: beliefLine(b, this.tunables.BELIEF_LINE_BYTES) })),
    };
  }

  /**
   * A TURN WITH NO MEMORY TO SHOW, AND BELIEFS (lane E): the slot alone,
   * rendered under the same budget and sentinel. When it hands bytes over the
   * turn's reason is `rendered` (review of #588: a reader of the reason must
   * not count it as a quiet turn); `beliefs` on the row says it was the slot.
   */
  private beliefsOnly(
    out: BuildOutput,
    picks: { offered: number; lines: BeliefLine[] } | null,
    turnNo: number,
    budgetBytes: number,
  ): BuildOutput {
    if (picks === null) return out;
    if (picks.lines.length === 0) return { ...out, decision: { ...out.decision, beliefs: { offered: picks.offered, shown: [], bytes: 0 } } };
    const rendered = render(
      {
        turn: turnNo,
        affectFlag: false,
        surfaced: [],
        footnotes: [],
        beliefs: picks.lines,
        budgetBytes,
        gistBytes: this.tunables.GIST_BYTES,
        titleBytes: this.tunables.FOOTNOTE_TITLE_BYTES,
        pressureRatio: this.tunables.BUDGET_PRESSURE,
      },
      () => ({ title: "", gist: "" }),
    );
    return {
      ...out,
      injection: rendered.text,
      render: rendered,
      decision: {
        ...out.decision,
        bytes: rendered.bytes,
        sentinel: rendered.sentinel,
        trimmed: rendered.trimmed.map((x) => ({ lane: x.lane, id: x.id })),
        // Bytes went out, so the turn RENDERED (review of #588): the slot alone.
        ...(rendered.text === "" ? {} : { reason: "rendered" as const }),
        beliefs: { offered: picks.offered, shown: rendered.beliefs, bytes: rendered.beliefBytes },
      },
    };
  }

  /**
   * Retrospective reinforcement. Which memories the reply actually USED is the
   * caller's judgment (§9.2 owns that rule and its precision bias); this method
   * routes a decided tier to physics through the store seam and applies the two
   * refusals that belong to the gate state it owns.
   *
   * The footnoted tier is deliberately NOT short-circuited: it goes through
   * `store.reinforce` and comes back `credited: false, reason: "ignorable-tier"`,
   * so "the ignorable tier trains nothing" is proved by the seam that would have
   * trained it, not by an early return that never asked.
   */
  resolveUse(sessionId: string, memoryId: string, tier: UseTier, opts: { cued?: boolean; beliefSlot?: boolean } = {}): CreditResult {
    const w = USE_TIER_WEIGHT[tier];
    // Checked FIRST, before any other work (contract §5 G11, scar E7).
    if (this.observer) {
      this.emit("recall.observer.standdown", memoryId, { site: "resolveUse", tier });
      return { credited: false, reason: "observer", tier, w, outcome: null };
    }

    const { state } = loadGateState(this.store, sessionId, this.tunables.MAX_SESSION_RECORDS);
    const surfaced = state.surfaced[memoryId];
    if (surfaced !== undefined && !surfaced.trains) {
      // Both halves of §9 G5, and this is the consumer scar §2.6 demands: v1
      // documented "ambiguous handles train nothing" in three places, enforced it
      // in one, and a repo-wide grep found ZERO consumers of the flag.
      this.emit("recall.credit.refused", memoryId, {
        reason: "ambiguous-handle-trains-nothing",
        tier,
      });
      return { credited: false, reason: "ambiguous-handle-trains-nothing", tier, w, outcome: null };
    }
    const today = this.store.livedDay();
    const prior = state.credited[memoryId];
    // Never downgrades an already-credited item (contract §5 G10) — WITHIN A
    // LIVED DAY. Owner ruling 2026-09-14 (R2): a session that spans days and
    // uses the same memory on each is a distinct occasion each day, exactly as
    // physics §5.5 counts it; keyed to the session alone, the first consumer
    // of this gate (#99) credited a memory once EVER per session.
    if (prior !== undefined && prior.day === today && USE_TIER_WEIGHT[prior.tier] >= w) {
      this.emit("recall.credit.refused", memoryId, {
        reason: "already-credited-at-or-above",
        tier,
        prior: prior.tier,
      });
      // A cadence refusal still trains the cue pairs (R3: no once-a-day rule):
      // the showing's own record keeps it from training twice.
      const cues = this.cueTraining(sessionId, state, memoryId, cueTrainShare(tier, this.tunables), today);
      return { credited: false, reason: "already-credited-at-or-above", tier, w, outcome: null, ...(cues.length === 0 ? {} : { cues }) };
    }

    // THE CUED EXCEPTION, TIGHTENED (working default 2026-09-26, review of
    // #251): a quoted use is organic whatever the hints lane showed only when
    // recall surfaced the memory LOUD on this same turn — the cue that turn
    // brought. Surfaced earlier in the session, the quote may have come off the
    // wake, and the display decides as for any other use.
    const cued =
      opts.cued === true && surfaced !== undefined && surfaced.tier === "surfaced" && surfaced.turn === state.turn;
    // A HIGHER TIER LIFTS TODAY'S LOWER ONE (2026-10-11, `drewOn`; ported from
    // #371): an engaged credit earlier this lived day, then an expansion, is
    // one day credited at the expansion's tier — not a refusal. This
    // session's record says so here; another session's engaged credit today
    // is found by the store from its return row (`Store#reinforce`).
    const upgradeFrom = upgradeOf(prior, today, w);
    const outcome = this.store.reinforce(memoryId, today, tier, {
      ...(cued ? { cued: true } : {}),
      ...(upgradeFrom === undefined ? {} : { upgradeFrom }),
      // A rating of the beliefs slot (lane E): the one use a belief takes —
      // and only for a belief THIS SESSION'S SLOT SHOWED (review of #588, S1:
      // the public door must not credit a belief no session was shown).
      ...(opts.beliefSlot === true && state.beliefs?.[memoryId] !== undefined ? { beliefSlot: true } : {}),
      // The session it came back in (2026-10-11): the core's recurrence lane counts sessions.
      session: sessionId,
    });
    if (outcome.credited) {
      state.credited[memoryId] = { turn: state.turn, tier, day: today };
    }
    // Only when RECALL showed the chapter this session (review of #293, S4):
    // then it was the collapsed pair. A chapter credited from the wake or the
    // `chapter` tool credits the chapter alone, as before.
    const copies = surfaced !== undefined ? this.creditCopies(state, memoryId, today, tier, cued, sessionId) : 0;
    if (outcome.credited || copies > 0) this.persist(state, "resolveUse");
    this.emit("recall.credit", memoryId, {
      tier,
      w,
      credited: outcome.credited,
      reason: outcome.reason,
    });
    // CUE LEARNING (R3): a credited use trains, and so does one physics
    // refused only for its day cadence (five pings in five sessions train
    // five times). Never the writing session on the birth day (`own-write`,
    // physics' gate, not re-derived), nor an unknown writer on it
    // (`birth-day`), nor a belief, a display tier, or a stale day.
    const cues =
      outcome.credited || outcome.reason === "already-credited-today"
        ? this.cueTraining(sessionId, state, memoryId, cueTrainShare(tier, this.tunables), today)
        : [];
    return {
      credited: outcome.credited,
      reason: outcome.credited ? "credited" : "physics-refused",
      tier,
      w,
      outcome,
      ...(cues.length === 0 ? {} : { cues }),
    };
  }

  /**
   * A RATING OF 0 (R3): the pairs the turn that showed `memoryId` made are
   * depressed by `CUE_TRAIN_RATED_ZERO` of a full use — cue-specific
   * habituation. Returns the (negative) deltas for the caller to hand to
   * `associate/`; nothing under observer, with the switch off, or for a
   * memory this session never showed. Ratings of 0 never reach `resolveUse`
   * (`RATING_TIER[0]` is null), so the rating pass calls this.
   */
  cueDepress(sessionId: string, memoryId: string): LearnedCueDelta[] {
    if (this.observer || !PHYSICS.CUE_LEARNING) return [];
    const { state } = loadGateState(this.store, sessionId, this.tunables.MAX_SESSION_RECORDS);
    if (state.surfaced[memoryId]?.trains === false) return [];
    return this.cueTraining(sessionId, state, memoryId, -this.tunables.CUE_TRAIN_RATED_ZERO, this.store.livedDay());
  }

  /**
   * A DELIBERATE QUESTION'S CUE WORDS (R3): the words of a question whose
   * answer showed memories, kept as an `asked` showing's cue record
   * (`askedCueRef`), so opening one of them later trains the question's words
   * to it. The same cue rules as a turn's (`buildCues` on the question,
   * rarity measured against the index: df > 0 only), carried words none.
   * Nothing under observer or with the switch off. Never throws.
   */
  noteQuestionCues(sessionId: string, question: string, askedAt: number): number {
    if (this.observer || !PHYSICS.CUE_LEARNING) return 0;
    try {
      const { text } = stripBoilerplate(question);
      const words = this.questionCueWords(text);
      if (words.length === 0) return 0;
      saveTurnCues(this.store, { sessionId, ref: askedCueRef(askedAt), turn: askedAt, day: this.store.livedDay(), words });
      return words.length;
    } catch (err) {
      this.emit("recall.cues.save.failed", sessionId, { code: err instanceof Error ? err.name : "unknown", site: "asked" });
      return 0;
    }
  }

  /** The cue words of a text, as an ambient turn would build them (no carry, no aliases). */
  private questionCueWords(text: string): CueWord[] {
    const forms = new Map<string, string[]>();
    for (const tok of tokenize(text)) {
      if (tok.length < this.tunables.MIN_CUE_LENGTH) continue;
      const key = stemTerm(tok);
      const f = forms.get(key) ?? [];
      if (!f.includes(tok)) f.push(tok);
      forms.set(key, f);
    }
    if (forms.size === 0) return [];
    const byForms = this.store.docFrequency([...forms.values()].map((f) => f.join(" ")));
    const df = new Map<string, number>();
    for (const [key, f] of forms) {
      const n = byForms.get(f.join(" "));
      if (n !== undefined) df.set(key, n);
    }
    const storeSize = this.store.countMemories({ archived: false });
    const cues = buildCues(
      { text, carried: [], storeSize, df, term: stemTerm, wordNorm: (w: string) => this.store.wordNorm?.(w) ?? null },
      this.tunables,
    );
    return cueWordsOf(cues);
  }

  /**
   * THE TRAINING (R3): `share` of a full use (negative for a 0 rating) from
   * the showing of `memoryId` this session — the ambient turn that showed it
   * (`state.surfaced`), else the newest deliberate question whose answer did
   * (`asked`) — split over that showing's cue words in proportion to their
   * weights, `CUE_TRAIN_RATE` per full use. Each showing trains a memory at
   * most up to its best share: a second credit of the same showing (an open
   * then a 3) trains only the difference, a 0 after a 3 takes the 3 back and
   * depresses. The record of what trained is written here; the deltas go back
   * to the caller. Nothing when no showing has cue words. Never throws.
   */
  private cueTraining(sessionId: string, state: GateState, memoryId: string, share: number, day: number): LearnedCueDelta[] {
    if (this.observer || !PHYSICS.CUE_LEARNING || share === 0 || !(this.tunables.CUE_TRAIN_RATE > 0)) return [];
    try {
      let ref: string | null = null;
      const shown = state.surfaced[memoryId];
      if (shown !== undefined) {
        if (!shown.trains) return [];
        ref = turnCueRef(shown.turn);
      } else {
        const asked = this.store
          .gateRecords(sessionId, ASKED_KIND)
          .filter((r) => r.ref === memoryId)
          .sort((a, b) => b.turn - a.turn)[0];
        if (asked !== undefined) ref = askedCueRef(asked.turn);
      }
      if (ref === null) return [];
      const words = loadTurnCues(this.store, sessionId, ref);
      if (words === null) return [];
      const trained = loadCueTrained(this.store, sessionId, memoryId);
      const before = trained[ref] ?? 0;
      // Positive: up to the best share, never twice. Negative (a 0): to the
      // depression, from wherever the showing stood.
      const target = share > 0 ? Math.max(before, share) : share;
      const step = target - before;
      if (step === 0) return [];
      const total = words.reduce((s, [, w]) => s + w, 0);
      if (!(total > 0)) return [];
      const deltas = words
        .map(([token, w]) => ({ token, id: memoryId, delta: this.tunables.CUE_TRAIN_RATE * step * (w / total) }))
        .filter((x) => x.delta !== 0 && Number.isFinite(x.delta));
      saveCueTrained(this.store, sessionId, memoryId, { ...trained, [ref]: target }, day);
      this.emit("recall.cues.trained", memoryId, { ref: ref.startsWith("a") ? "asked" : "turn", words: deltas.length, step });
      return deltas;
    } catch (err) {
      this.emit("recall.cues.train.failed", memoryId, { code: err instanceof Error ? err.name : "unknown" });
      return [];
    }
  }

  /**
   * The DELIVERY-side event (scar §2.3: "we rendered it" is not "they received
   * it"). The host calls this with the last line it actually saw in context; a
   * mismatch is the only way to tell a delivered injection from a truncated one.
   */
  noteDelivered(sessionId: string, sentinelSeen: string | null, expected: string | null): boolean {
    const ok = expected !== null && sentinelSeen === expected;
    this.emit("recall.delivered", sessionId, {
      ok,
      sawSentinel: sentinelSeen !== null,
      expected: expected !== null,
    });
    return ok;
  }

  /** Read-only view of the persisted gate state — for tests, replay and the dashboard. */
  gateState(sessionId: string): GateState {
    return this.observer
      ? this.volatileState(sessionId)
      : loadGateState(this.store, sessionId, this.tunables.MAX_SESSION_RECORDS).state;
  }

  events(): RecallEvent[] {
    return this.ring.map((e) => ({ ...e }));
  }

  // ── internals ────────────────────────────────────────────────────────────

  /**
   * A CHAPTER'S USE IS ALSO ITS COPY'S — when recall showed it (2026-09-30,
   * U13). Recall shows a chapter and its own copy as one result — the chapter
   * (`activate.ts`, the collapse) — and a chapter's physics are recorded and
   * never acted on (`JOURNAL_GLOSS`): it sits outside decay. The copy is the
   * memory that fades, so without this the collapse would starve it of every
   * use it used to earn by being shown.
   *
   * SCOPED (review of #293, S4): the caller forwards only when this session's
   * gate state holds the chapter — recall surfaced or footnoted it, which is
   * the collapsed pair. A chapter used off the wake or the `chapter` tool
   * credits itself only, as it always did; forwarding those too would make
   * copies fade SLOWER than before. A chapter read through the deliberate ask
   * leaves no gate state (that path records nothing), so its use credits the
   * chapter only — a copy listed on its own there used to earn that use.
   *
   * Same tier, same once-a-day rule per copy, the copy's OWN `trains` check (a
   * copy this session saw only through an ambiguous handle trains nothing), and
   * physics decides; a copy that throws is skipped and the chapter's own credit
   * stands. Returns how many copies were credited.
   */
  private creditCopies(state: GateState, memoryId: string, today: number, tier: UseTier, cued: boolean, sessionId: string): number {
    let copies: string[];
    try {
      if (this.store.row(memoryId)?.type !== "episode") return 0;
      // A frozen full copy stands for the whole episode and is credited as
      // before; a chapter's SUMMARY only when recall folded it into this
      // chapter this session (2026-10-15) — one use of a long session must
      // not keep every chapter's summary from fading.
      copies = this.store
        .list({ type: "memory", source: "episode", originRef: memoryId, archived: false })
        .filter((id) => {
          const row = this.store.row(id);
          return row !== undefined && (!isChapterSummary(row) || state.folded?.[id] === memoryId);
        });
    } catch {
      return 0;
    }
    const w = USE_TIER_WEIGHT[tier];
    let n = 0;
    for (const copy of copies) {
      if (state.surfaced[copy]?.trains === false) continue;
      const prior = state.credited[copy];
      if (prior !== undefined && prior.day === today && USE_TIER_WEIGHT[prior.tier] >= w) continue;
      const upgradeFrom = upgradeOf(prior, today, w);
      try {
        const out = this.store.reinforce(copy, today, tier, {
          ...(cued ? { cued: true } : {}),
          ...(upgradeFrom === undefined ? {} : { upgradeFrom }),
          session: sessionId,
        });
        this.emit("recall.credit", copy, { tier, w, credited: out.credited, reason: out.reason, via: "chapter" });
        if (!out.credited) continue;
        state.credited[copy] = { turn: state.turn, tier, day: today };
        n += 1;
      } catch {
        continue;
      }
    }
    return n;
  }

  /**
   * The stop counts for the decision row (N1), or none: switched off
   * (`STOP_COUNTS`), or a count that threw. Observation only, so a throw
   * here costs the row its five keys (as off), never the turn its recall —
   * the adapter's guard would otherwise swallow it and the turn go quiet.
   */
  private stops(sessionId: string, count: () => StopCounts): StopCounts {
    if (!this.tunables.STOP_COUNTS) return {};
    try {
      return count();
    } catch (err) {
      this.emit("recall.stopcounts.failed", sessionId, { code: err instanceof Error ? err.name : "unknown" });
      return {};
    }
  }

  /**
   * `loudRefusal` for the decision row, or none: switched off with the stop
   * counts (`STOP_COUNTS`), or a read that threw. Guarded on its own, so a
   * throw here costs the row this one key — never the stop counts beside it,
   * and never the turn its recall.
   */
  private refusal(sessionId: string, make: () => LoudRefusal): { loudRefusal?: LoudRefusal } {
    if (!this.tunables.STOP_COUNTS) return {};
    try {
      return { loudRefusal: make() };
    } catch (err) {
      this.emit("recall.loudrefusal.failed", sessionId, { code: err instanceof Error ? err.name : "unknown" });
      return {};
    }
  }

  private readonly ring: RecallEvent[] = [];

  private emit(
    name: string,
    ref?: string,
    data?: Record<string, string | number | boolean | null>,
  ): void {
    const e: RecallEvent = { at: this.now(), name };
    if (ref !== undefined) e.ref = ref;
    if (data !== undefined) e.data = data;
    this.ring.push(e);
    if (this.ring.length > 500) this.ring.shift();
    this.onEvent?.(e);
  }

  private volatileState(sessionId: string): GateState {
    let s = this.volatile.get(sessionId);
    if (s === undefined) {
      s = loadGateState(this.store, sessionId, this.tunables.MAX_SESSION_RECORDS).state;
      this.volatile.set(sessionId, s);
    }
    return s;
  }

  /**
   * The one write site for gate state. Under observer it stands down BEFORE the
   * store seam is touched and keeps the state in-process instead: an instrument
   * deposits nothing, and every stand-down is observable (observer-mode.md G6).
   */
  private persist(state: GateState, site: string, extra: readonly GateRecordInput[] = []): void {
    if (this.observer) {
      this.volatile.set(state.sessionId, state);
      this.emit("recall.observer.standdown", state.sessionId, { site: `persist:${site}` });
      return;
    }
    saveGateState(this.store, state, this.tunables.MAX_SESSION_RECORDS, extra);
  }

  private emitTelemetry(d: RecallDecision, r: RenderResult | null): void {
    const counts = new Map<Verdict, number>();
    for (const v of d.verdicts) counts.set(v.verdict, (counts.get(v.verdict) ?? 0) + 1);
    for (const [verdict, count] of counts) {
      if (verdict === "surfaced" || verdict === "footnoted") continue;
      this.emit("recall.withheld", undefined, { reason: verdict, count });
    }
    for (const t of d.trimmed) this.emit("recall.trim", t.id ?? undefined, { lane: t.lane });

    if (d.reason === "rendered") {
      // §2.9: context assembly logs WHAT IT SHOWED, by id.
      this.emit("recall.rendered", d.sessionId, {
        turn: d.turn,
        regime: d.background.regime,
        candidates: d.candidates,
        surfaced: d.surfaced.length,
        footnotes: d.footnotes.length,
        affect: d.affectFlag,
        bytes: d.bytes,
        budget: d.budgetBytes,
        // LT3-P's full showings are shown too (`lt3p.full`, not in `surfaced`).
        ids: [...d.surfaced, ...(d.lt3p?.full ?? []), ...d.footnotes].join(","),
        // The beliefs slot's lines (lane E): a turn may render with these alone.
        beliefs: d.beliefs?.shown.length ?? 0,
        elapsedMs: d.elapsedMs,
      });
      if (r?.pressure === true) {
        this.emit("recall.budget.pressure", d.sessionId, {
          bytes: d.bytes,
          budget: d.budgetBytes,
        });
      }
    } else {
      this.emit("recall.quiet", d.sessionId, {
        turn: d.turn,
        reason: d.reason,
        candidates: d.candidates,
        regime: d.background.regime,
      });
    }
  }
}

/** The lower tier credited earlier this lived day that a use at weight `w` lifts, if any. */
function upgradeOf(prior: { tier: UseTier; day: number } | undefined, today: number, w: number): UseTier | undefined {
  if (prior === undefined || prior.day !== today) return undefined;
  const from = USE_TIER_WEIGHT[prior.tier];
  return from > 0 && from < w ? prior.tier : undefined;
}

/**
 * THE CHAIN HEAD WINS AMBIENT RECALL (2026-10-11, Group 2; review 04 change
 * 1, MOD #3). A candidate a later memory settled over (`headOf`) carries its
 * head, and the gate inhibits it when the head is admitted or already in the
 * session. When the turn did not reach the head itself (or reached it more
 * weakly than the earlier one, 2026-10-19), the head is brought
 * in to stand for it — the earlier's numbers (what came to mind), the head's
 * words, and its standing label naming the earlier one (`(earlier: [id])`) —
 * left out of the turn's background. Bounded:
 * one `headOf` per candidate (a few indexed reads); never throws.
 */
export function headsWin(store: Store, candidates: readonly Candidate[], day: number): Candidate[] {
  // A HEAD REACHED ONLY BY A LINK is not the turn reaching it (2026-10-11,
  // Group 2b, left from #420): as a quiet pointer it sat in its own slots,
  // apart from what the words found, so the earlier version the words found
  // was never inhibited and both showed. It is brought in to stand for the
  // earlier one instead, and its link-only candidate is dropped.
  //
  // A HEAD THE WORDS REACHED MORE WEAKLY than the earlier one (2026-10-19, an
  // experiment) stands in for it too, with the earlier's numbers: on its own
  // weak reach it failed its bar while the earlier passed and showed without
  // it. Its direct candidate is dropped; its own reach stays in the turn's
  // background (`directReach`, review of #526). Trying this to see the
  // earlier-shown-without-its-head count go to ~0; check ~10-22; revert by
  // skipping the head whenever `reached` has it, and dropping `directReach`
  // (docs/decisions.d/fix-head-wins-gap-1019.md).
  const reached = new Map(candidates.filter((c) => c.linkOnly !== true).map((c) => [c.id, c]));
  const heads = candidates.map((c): string | null => {
    try {
      return headOf(store, c.id);
    } catch {
      return null;
    }
  });
  // ONE EARLIER PER HEAD stands for it, the STRONGEST the words reached (review
  // of #526): candidates come in the cut's salience order, so taking the first
  // one met let the head stand in at a weaker earlier's numbers while a
  // stronger earlier (a chain A→B→C, or two memories one head settled over)
  // cleared its own bar and showed alone. A link-only earlier claims the head
  // only when no word-reached one does.
  const claimant = new Map<string, Candidate>();
  candidates.forEach((c, i) => {
    const head = heads[i];
    if (head === null || head === undefined) return;
    const prev = claimant.get(head);
    const better =
      prev === undefined ||
      (prev.linkOnly === true && c.linkOnly !== true) ||
      (prev.linkOnly !== true && c.linkOnly !== true && c.activation > prev.activation);
    if (better) claimant.set(head, c);
  });
  const out: Candidate[] = [];
  const brought = new Set<string>();
  candidates.forEach((c, i) => {
    const head = heads[i];
    if (head === null || head === undefined) {
      out.push(c);
      return;
    }
    out.push({ ...c, head });
    if (claimant.get(head) !== c) return;
    // A link-only earlier's arrival is not in the words' units (review of
    // #526): it never displaces a head the words reached.
    const direct = reached.get(head);
    if (direct !== undefined && (c.linkOnly === true || direct.activation >= c.activation)) return;
    try {
      const row = store.row(head);
      // A belief never stands in for a candidate either (lane C: invisible until lane E).
      if (row === undefined || isBeliefRow(row)) return;
      const physics = store.physicsOf(head);
      out.push({
        ...c,
        id: head,
        kind: row.kind as Kind,
        doc: store.readProse(head),
        physics,
        strength: strength(physics, day),
        standsFor: c.id,
        ...(direct !== undefined && direct.pastCut !== true && direct.cue - (direct.stamp ?? 0) + direct.semantic > 0
          ? // The words' reach only: a head start priming gave the direct
            // candidate stays out of the background (review of #530).
            { directReach: direct.activation - (direct.stamp ?? 0) - primeOf(direct), directSal: direct.sal }
          : {}),
      });
      brought.add(head);
    } catch {
      /* an unreadable head: the earlier one shows, labelled */
    }
  });
  return brought.size === 0 ? out : out.filter((c) => !(brought.has(c.id) && c.standsFor === undefined));
}

/** What stopped a memory this turn (N1, 2026-10-25): the counts `RecallDecision` carries. */
export type StopCounts = Pick<RecallDecision, "habituationCut" | "nearMiss" | "capped" | "budgetTrimmed" | "inhibited">;

/** A quiet turn's: nothing reached the gate, so nothing was stopped there. */
function NO_STOPS(t: RecallTunables): StopCounts {
  return { habituationCut: 0, nearMiss: { margin: t.NEAR_MISS_MARGIN, count: 0 }, capped: 0, budgetTrimmed: 0, inhibited: 0 };
}

/** A gate's own verdict, or the loud check it named, as its `LOUD_GATES` code. */
const VERDICT_GATE: Partial<Record<Verdict, LoudGate>> = {
  "dark-uncued": "dark",
  "dedup-suppressed": "dedup",
  "below-floor": "floor",
  "below-bar": "bar",
  "echo-skipped": "echo",
  "project-skipped": "project",
  "cue-only-temporal": "temporal",
  "told-quiet": "told",
  "cold-start-undiscriminating": "cold",
  "cue-fraction": "cuefrac",
  "below-strong-floor": "strong",
};

/**
 * WHY NO MEMORY'S WORDS SHOWED, AND WHAT WENT UNSHOWN (2026-11-13, observation
 * only; the Wren findings' P3). Read after the turn is decided from the gate's
 * own verdicts and the ids the render showed, loud and quiet: no store read,
 * no judgement, nothing here is compared against by any rule. Quiet pointers
 * (`via: "link"`) are left out: they never compete for the loud tier.
 *
 * A candidate's code: its verdict's gate; for one admitted quiet, the loud
 * check that stopped it (`loudBlockedBy`, the loud bar as `loudbar`); for one
 * the gate surfaced, `trimmed` when the render cut it; for one admitted
 * loud-eligible and not surfaced (footnoted or capped with no loud check
 * named), `outranked`; inhibited with no loud check named, `inhibited`. A
 * footnote the render cut for bytes is unshown, and keeps the loud code.
 */
export function loudRefusal(
  verdicts: readonly CandidateVerdict[],
  shownLoud: readonly string[],
  shownQuiet: readonly string[],
  t: Pick<RecallTunables, "LOUD_REFUSAL_ROWS" | "LOUD_REFUSAL_BYTES">,
): LoudRefusal {
  const rowsCap = t.LOUD_REFUSAL_ROWS;
  const bytesCap = t.LOUD_REFUSAL_BYTES;
  const two = (x: number): number => Math.round(x * 100) / 100;
  const loud = new Set(shownLoud);
  const quiet = new Set(shownQuiet);
  type Row = { row: LoudRejected; stage: number; act: number; near: number | null; shown: boolean };
  const rows: Row[] = [];
  for (const v of verdicts) {
    if (v.via === "link" || loud.has(v.id)) continue;
    let gate: LoudGate | undefined;
    if (v.verdict === "surfaced") gate = "trimmed";
    else if (v.loudBlockedBy !== undefined) gate = v.loudBlockedBy === "below-bar" ? "loudbar" : VERDICT_GATE[v.loudBlockedBy];
    else if (v.verdict === "inhibited") gate = "inhibited";
    else if (v.verdict === "footnoted" || v.verdict === "capped") gate = "outranked";
    else gate = VERDICT_GATE[v.verdict];
    if (gate === undefined) continue;
    // The number the gate compared, where it is not the activation itself.
    const compared =
      gate === "cuefrac" ? v.cueFraction : gate === "floor" || gate === "strong" ? v.activation - (v.primed === undefined ? 0 : v.primed.link + v.primed.train) : v.activation;
    const limit = gate === "bar" ? v.bar : v.limit;
    const row: LoudRejected = {
      id: v.id,
      gate,
      act: two(v.activation),
      ...(limit === undefined ? {} : { limit: two(limit) }),
      ...(limit === undefined || two(compared) === two(v.activation) ? {} : { value: two(compared) }),
    };
    rows.push({ row, stage: LOUD_GATES.indexOf(gate), act: v.activation, near: limit !== undefined && limit > 0 ? compared / limit : null, shown: quiet.has(v.id) });
  }
  const furthest = (a: Row, b: Row): number => b.stage - a.stage || b.act - a.act || (a.row.id < b.row.id ? -1 : 1);
  const lead = [...rows].sort(furthest)[0];
  const by: LoudRefusal["by"] = shownLoud.length > 0 ? null : (lead?.row.gate ?? "empty");
  // Closest to its gate first; the gates with no threshold after, furthest first.
  const unshown = rows
    .filter((r) => !r.shown)
    .sort((a, b) => (a.near === null ? 1 : 0) - (b.near === null ? 1 : 0) || (a.near !== null && b.near !== null ? b.near - a.near : 0) || furthest(a, b));
  const top = unshown.slice(0, Math.max(0, rowsCap)).map((r) => r.row);
  const out = (): LoudRefusal => ({ by, ...(by === null || lead === undefined ? {} : { lead: lead.row }), top });
  const size = (x: LoudRefusal): number => new TextEncoder().encode(JSON.stringify(x)).length;
  while (top.length > 0 && size(out()) >= bytesCap) top.pop();
  return out();
}

/**
 * LT3-D's decision-row field (`RecallDecision.lt3d`), and on the control arm
 * the "would have" tally (`TurnArms.would`, written as `armsWould`): how many
 * memories the hold would have taken from this turn. Nothing when the turn
 * has no arm for it or nothing to say.
 */
export function lt3dField(
  arm: string | undefined,
  held: readonly string[],
  exempt: readonly string[],
  arms: TurnArms | undefined,
): { lt3d?: { held: string[]; exempt: string[] } } {
  if (arm === undefined) return {};
  if (arm === "old" && held.length > 0 && arms !== undefined) arms.would[LT3D_ARM] = (arms.would[LT3D_ARM] ?? 0) + held.length;
  if (held.length === 0 && exempt.length === 0) return {};
  return { lt3d: { held: [...held], exempt: [...exempt] } };
}

/**
 * LT3-P's decision-row field (`RecallDecision.lt3p`), and on the control arm
 * the "would have" tally: how many preferences this turn would have shown in
 * full. Nothing when the turn has no arm for it or nothing was picked.
 */
export function lt3pField(
  arm: string | undefined,
  pick: { readonly picks: readonly string[]; readonly capped: readonly string[] } | null,
  full: readonly string[],
  degraded: readonly string[],
  arms: TurnArms | undefined,
): { lt3p?: { picks: string[]; full: string[]; degraded: string[]; capped: string[] } } {
  if (arm === undefined || pick === null) return {};
  if (arm === "old" && pick.picks.length > 0 && arms !== undefined) arms.would[LT3P_ARM] = (arms.would[LT3P_ARM] ?? 0) + pick.picks.length;
  if (pick.picks.length === 0 && pick.capped.length === 0) return {};
  return { lt3p: { picks: [...pick.picks], full: [...full], degraded: [...degraded], capped: [...pick.capped] } };
}

/**
 * WHAT STOPPED A MEMORY THIS TURN, COUNTED (N1, 2026-10-25 — observation
 * only). Read off what the turn already decided: the gate's verdicts (each
 * `below-bar` one carries the bar it faced, lifts included), the ids only the
 * cross-project lift kept back, and the render's trims. No store read, no
 * judgement: a pure count after the fact, so the turn's memories, order and
 * bytes are what they were without it.
 */
export function stopCounts(
  verdicts: readonly CandidateVerdict[],
  crossLifted: readonly string[],
  trimmed: readonly { readonly lane: string }[],
  t: RecallTunables,
): StopCounts {
  const margin = t.NEAR_MISS_MARGIN;
  const crossed = new Set(crossLifted);
  let habituationCut = 0;
  let near = 0;
  // WHICH MEMORIES ALMOST SHOWED (F1, 2026-10-30): the closest to their bars,
  // kept as the count is walked. Ids only, capped; the count stays the whole of it.
  const closest: { id: string; share: number }[] = [];
  let capped = 0;
  let inhibited = 0;
  for (const v of verdicts) {
    if (v.verdict === "capped") capped++;
    else if (v.verdict === "inhibited") inhibited++;
    else if (v.verdict === "below-bar") {
      // One bucket each, beside `crossProjectLifted`: a habituated memory of
      // another project that either lift alone would have kept back (at the
      // defaults, 1.5–1.875 × its plain bar) is the cross-project lift's, the
      // count that came first, and neither habituation's nor a near miss.
      if (crossed.has(v.id)) continue;
      // The bar it faced is plain * (1 + HABITUATION_BAR_LIFT) * crossLift
      // (gate.ts): clearing it without habituation's part is what that part stopped.
      if (v.habituated === true && v.activation >= v.bar / (1 + t.HABITUATION_BAR_LIFT)) habituationCut++;
      else if (v.bar > 0 && v.activation >= (1 - margin) * v.bar) {
        near++;
        closest.push({ id: v.id, share: v.activation / v.bar });
      }
    }
  }
  const budgetTrimmed = trimmed.filter((x) => x.lane === "surfaced" || x.lane === "footnote").length;
  const ids = closest
    .sort((a, b) => b.share - a.share || (a.id < b.id ? -1 : 1))
    .slice(0, NEAR_MISS_IDS_CAP)
    .map((c) => c.id);
  return { habituationCut, nearMiss: { margin, count: near, ...(ids.length === 0 ? {} : { ids }) }, capped, budgetTrimmed, inhibited };
}

/**
 * WHY A SHOWN MEMORY SHOWED, for its row (F1, 2026-10-30): what the words gave,
 * what meaning gave, the part of the words' learned pairs gave, and the bar it
 * cleared. Two decimals: enough to read it against its bar, about 30 bytes a row.
 */
export function whyShown(v: CandidateVerdict): { cue: number; sem: number; pair?: number; bar: number } {
  const two = (x: number): number => Math.round(x * 100) / 100;
  return { cue: two(v.cue), sem: two(v.semantic), ...(v.pair === undefined ? {} : { pair: two(v.pair) }), bar: two(v.bar) };
}

function trainsOf(verdicts: readonly CandidateVerdict[], id: string): boolean {
  return verdicts.find((v) => v.id === id)?.trains ?? true;
}

/**
 * Id → text, at render time only. A missing doc renders as its own id.
 *
 * The journal flag is read off the doc's own `type` — the same field
 * `sleep/types.ts#isJournal` reads off the row — so the label cannot disagree
 * with what the rest of the system calls a chapter, and nothing had to be added
 * to the candidate, the verdict or the decision record to carry it.
 */
function resolveDoc(doc: ProseDoc | undefined, id: string): Resolved {
  if (doc === undefined) return { title: id, gist: id };
  const firstLine = doc.body.split("\n").find((l) => l.trim().length > 0) ?? "";
  const paragraph = doc.body.split(/\n\s*\n/).find((p) => p.trim().length > 0) ?? doc.body;
  return { title: doc.title ?? firstLine, gist: paragraph, journal: doc.type === "episode" };
}

export type { Kind, CandidateVerdict, Verdict, Background, GateState, UseTier, CreditOutcome };
