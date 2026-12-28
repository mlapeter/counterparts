/**
 * Activation — from cues to a scored candidate set.
 *
 * Three channels, and the difference between them is the whole design:
 *
 *   **cue** (lexical, plus TEMPORAL) and **semantic** (embedding) are the
 *   CONVERSATION. Either one makes a memory a candidate at all.
 *
 *   A **temporal cue** — the calendar reached a window a memory remembers — is
 *   folded into the cue channel and into nothing else (SEAMS item D,
 *   `prospective/INTERFACE-GAPS.md` §1). It is "one more cue, like the user typing
 *   'Portland'": same map, same activation number, same background bar, and it
 *   COUNTS AS CUE in `cueFraction`, or hard gate (c) would silently change
 *   meaning. It is emphatically NOT the `arrival` channel below, which shares its
 *   English name and nothing else — wiring a temporal arrival into
 *   `ARRIVAL_WEIGHT` would turn a recency MULTIPLIER into an ADMISSION channel and
 *   break hard gate (a) for every dated memory.
 *   **arrival** (base-level strength) is RECENCY. It modulates a candidate that
 *   the conversation already reached, and it can never create one — which is how
 *   hard gate (a), *an uncued memory is dark whatever its salience*, is enforced
 *   structurally rather than checked: an uncued memory is not fetched, so its
 *   salience arithmetic is never evaluated (§9 G7a).
 *   **hops** (spreading activation, SEAMS item L) MODULATE a candidate the
 *   conversation reached, like arrival, and are excluded from `cueFraction`
 *   altogether — which is what makes "spreading never creates a loud-tier
 *   candidate without a cue" arithmetic rather than a promise. (Until
 *   2026-09-28 hop weight sat in the DENOMINATOR, which also let a hop push a
 *   well-cued memory under the loud tier's cue fraction: a hop can neither buy
 *   the loud tier nor revoke it.)
 *   **Quiet pointers** (association build 2, 2026-09-28 — working default).
 *   `associate/INTERFACE-GAPS.md` §1 named three answers for a hop that reaches
 *   "a memory no cue and no embedding touched"; build 1 took (a), modulate only,
 *   which kept hard gate (a) STRUCTURAL. This build takes (b): such a memory may
 *   join the turn as a footnote-tier POINTER — pattern completion, a partial cue
 *   recovering what goes with it — above `LINK_POINTER_MIN_FRACTION` of the
 *   strongest seed, `maxTier: "footnoted"`, marked `linkOnly`, carrying who
 *   passed it what (`linkedFrom`); the gate shows it only beside a memory the
 *   turn shows that passed it enough (the anchor), at most `LINK_POINTERS_MAX`
 *   a turn. Hard gate (a)
 *   is therefore CHECKED for this one lane rather than structural: the gate
 *   admits a `linkOnly` candidate to its own quiet slots and to nothing else,
 *   and every other uncued candidate is still dark.
 *   **Stamps** (the feeling lane, 2026-09-30, U13 — DELIBERATE ONLY). A
 *   deliberate question about feeling lets the stamps that answer it nominate
 *   their memories, folded into the CUE channel like a temporal cue, so hard
 *   gate (a) stays structural (`feeling-ask.ts`, and the block below).
 *
 * The candidate set is exactly the union of the token index's hits and the vector
 * index's hits. NO MODEL CALL: the turn's vector is an INPUT. Its absence degrades
 * to lexical-only, which is guarantee 1's precise v2 form — the ambient path may
 * consult an embedding, never a generative model, and must degrade rather than
 * fail.
 */
import type { Kind, MemoryPhysics } from "../types.js";
import { TUNABLES as PHYSICS, belowReach, curveSal, salArm, softenedFeeling, strength } from "../physics/index.js";
import type { FeelingRow, Hit, ProseDoc, Store } from "../store/index.js";
import { askedNames, feelingTokens, isFeelingFrameWord, readFeelingAsk, stampCores } from "./feeling-ask.js";
import type { FeelingAskInput } from "./feeling-ask.js";
import { feelingValence, feltDay, reachExempt, rowToPhysics, stemTerm, tokenize } from "../store/index.js";
import { buildCues, informativeness } from "./cues.js";
import type { Cue } from "./cues.js";
import type { RecallTunables, SemanticPath, SemanticTuning } from "./tunables.js";
import { TUNABLES, semanticTuning } from "./tunables.js";
import type { StepClock } from "./steps.js";
import { NO_MOOD, hasMood, moodLift } from "./mood.js";
import type { Mood } from "./mood.js";
import { cosine } from "./prime.js";
import type { PrimeActivation, PrimeSourceKind } from "./prime.js";
import type { CandidateVerdict, Verdict } from "./gate.js";
import { headOf } from "./standing.js";
import { isTold } from "../told.js";
import { isCardFact } from "../store/card-fact.js";
import { latestChapter } from "../handoff/last-here.js";

export interface Candidate {
  readonly id: string;
  readonly kind: Kind;
  readonly doc: ProseDoc;
  readonly physics: MemoryPhysics;
  readonly strength: number;
  /** Salience as the GATE sees it: emotional dimension included only when the
   *  turn itself carries first-person feeling (§9 G10/G11 — emotion is
   *  turn-gated, and that gate is the safety property). */
  readonly sal: number;
  /** The part of `sal` that the current MOOD added (recall G18): 0 unless this
   *  candidate is cued and carried a feeling matching someone's mood. */
  readonly mood: number;
  readonly cue: number;
  /** The portion of `cue` that came from a temporal window (already included in
   *  `cue`; carried separately only so the ceiling below can be decided). */
  readonly temporal: number;
  readonly semantic: number;
  readonly arrival: number;
  /** The part of `cue` learned pairs gave (R3; F1, 2026-10-30, for the row's
   *  "why it showed"), never past `cue` itself. Absent: none. */
  readonly pair?: number;
  /** Spreading activation from `associate/`. In `activation`, never in
   *  `cueFraction`'s numerator, and never able to mint a candidate. */
  readonly hops: number;
  readonly activation: number;
  /** (cue + semantic) / (cue + semantic + arrival) — hard gate (c)'s input. Hops are
   *  in neither half (2026-09-28). */
  readonly cueFraction: number;
  readonly matched: number;
  /** Every matching cue was an ambiguous handle and nothing corroborated it:
   *  it fires at reduced weight (already applied) and TRAINS NOTHING. */
  readonly trains: boolean;
  /** A per-candidate tier CEILING. `"footnoted"` for a candidate whose only cue
   *  is temporal: a remembered date may make a memory quietly available and must
   *  never make it loud (prospective §12 G5). Absent from the gate's other rules
   *  by design — it caps, it never admits. */
  readonly maxTier: "surfaced" | "footnoted";
  /**
   * A STARTER MEMORY (S1, `core/told.ts`): told, not lived. The gate leaves it
   * out of the turn's background, keeps it out of the loud tier, and fills the
   * quiet tier with every lived memory it admitted before any told one. Absent
   * on every lived candidate.
   */
  readonly told?: true;
  /**
   * A QUIET POINTER (association build 2, 2026-09-28): a memory no cue and no
   * embedding reached, brought here ONLY by links from memories that were
   * (`associate/INTERFACE-GAPS.md` §1 answer (b), pattern completion). Its
   * `cue` and `semantic` are 0, its `hops` is what arrived, `maxTier` is
   * `footnoted`, and the gate gives it its own few slots in the quiet tier —
   * never the loud one. Absent on every candidate the conversation reached.
   */
  readonly linkOnly?: true;
  /** For a quiet pointer: which memories passed it activation, and how much
   *  (`associate` `Contribution.from`). The gate shows a pointer only when
   *  enough of it came from memories the turn SHOWS (2026-09-28). */
  readonly linkedFrom?: Readonly<Record<string, number>>;
  /** Nominated by a RANKED question about feeling (2026-09-30, U13): the
   *  softened strength of its strongest stamp that answered. Absent otherwise. */
  readonly feeling?: number;
  /** The part of `cue` its stamps brought (either feeling case). The gate
   *  leaves it out of this turn's background (review of #293, B2). */
  readonly stamp?: number;
  /** Kept only because a stamp brought it, past the cut the words and meaning
   *  made (R1): the gate leaves it out of the background whole. */
  readonly pastCut?: true;
  /**
   * THE CHAIN HEAD WINS (2026-10-11, Group 2): set on a memory a later one
   * settled over — the memory that holds now (`standing.ts#headOf`). The gate
   * inhibits this one when its head is admitted or already in the session.
   */
  readonly head?: string;
  /**
   * Set on a head brought in for the earlier memory the turn reached (the id
   * of that earlier one): it takes the earlier's place, with its numbers, and
   * is left out of the turn's background (it was not reached on its own).
   */
  readonly standsFor?: string;
  /** A head standing in that the words ALSO reached on their own, more weakly
   *  (2026-10-19, an experiment): that reach, which stays in the turn's
   *  background where its dropped direct candidate sat (review of #526), so
   *  the stand-in moves no other memory's bar. Absent otherwise. */
  readonly directReach?: number;
  /** With `directReach`: the head's own salience as the words reached it, for
   *  its own bar (the gate's either-bar rule). Absent otherwise. */
  readonly directSal?: number;
  /** LIFTED BY A LINK (2026-10-11, Group 4 item 7): in the cut only because a
   *  hop raised it — the cut without hops left it out. Absent otherwise. */
  readonly lifted?: true;
  /**
   * PRIMED (context priming, an experiment, 2026-10-19; `prime.ts`): the head
   * start this candidate got from what the session is doing — `link` from the
   * session's sources along links, `train` from the train of thought, each in
   * activation units and already in `activation` (never in `cueFraction`),
   * `from` the kinds of source behind `link`, and `cut` when the cut without
   * priming left it out. The gate keeps `link + train` out of the background
   * and the absolute floors. Absent when nothing primed it.
   */
  readonly prime?: CandidatePrime;
}

/** A candidate's priming (`Candidate.prime`). */
export interface CandidatePrime {
  readonly link: number;
  readonly train: number;
  readonly from: readonly PrimeSourceKind[];
  readonly cut?: true;
  /** The part of `link` that came through a source's TAGS (lane E, `TAGS_PRIME`); absent when none. */
  readonly tag?: number;
  /** The source that gave the most along links or tags (lane E); absent when only the train primed. */
  readonly top?: string;
}

/** The part of a candidate's activation priming gave it; 0 when none. */
export function primeOf(c: { readonly prime?: CandidatePrime | undefined }): number {
  return c.prime === undefined ? 0 : c.prime.link + c.prime.train;
}

/** The channel that gave a primed candidate the most (lane E): links, tags or the train. Ties go to the train, then links. */
export function primeChannel(p: Pick<CandidatePrime, "link" | "train" | "tag">): "link" | "tag" | "train" {
  const tag = p.tag ?? 0;
  const link = p.link - tag;
  if (p.train >= link && p.train >= tag) return "train";
  return link >= tag ? "link" : "tag";
}

/**
 * The injected traversal's shape, structurally `Associate.spreadFrom`. Only
 * `contributions` is required; the rest is what the traversal says about
 * ITSELF — how far it got and why it stopped — carried onto the turn's record
 * (`SpreadStats`) so nobody has to guess what spreading did (2026-09-28).
 */
export type SpreadFn = (
  seeds: readonly { id: string; activation: number }[],
  day: number,
) => {
  contributions: readonly { id: string; activation: number; from?: Readonly<Record<string, number>> }[];
  expanded?: number;
  stop?: string;
  depth?: number;
  waiting?: number;
};

/**
 * CUE LEARNING'S READ (2026-10-24, R3 — an experiment), structurally
 * `Associate.learnedCues`: for each index term asked, the memories wired to
 * it and each pair's weight, faded to `day` (0..`associate.CUE_W_CAP`).
 * Injected, because `recall/` must not import `associate/`.
 */
export type LearnedCuesFn = (
  terms: readonly string[],
  day: number,
) => ReadonlyMap<string, readonly { id: string; weight: number }[]>;

/**
 * What spreading did on one turn — counts only (2026-09-28, association
 * build 1). `computed` is every memory the graph reached; `landed` is how many
 * of those were already candidates and so actually moved a number. Under hops
 * modulate only (`associate/INTERFACE-GAPS.md` §1 answer (a)) a seed receives
 * nothing, so on a turn with no semantic or temporal hit `landed` is 0 by
 * construction — that is the rule, not a fault.
 */
export interface SpreadStats {
  readonly seeds: number;
  readonly expanded: number | null;
  /** `exhausted` / `hop-limit` / `threshold` / `node-limit`, as the traversal
   *  reported it (`threshold` since the best-first walk, 2026-09-28). */
  readonly stop: string | null;
  /** Deepest hop expanded: 1 = seeds only, 2 = got past them. */
  readonly depth: number | null;
  /** When the node budget bound: nodes at or above the threshold still waiting
   *  (2026-09-28). Absent when the traversal did not say. */
  readonly waiting?: number;
  readonly computed: number;
  /** Contributions that landed on a candidate the cut KEPT (what the gate saw). */
  readonly landed: number;
  /** Candidates whose hop score the ceiling cut (`HOP_CEILING` × their own
   *  cue + semantic) — 2026-09-28, counted rather than silent. */
  readonly hopsCapped: number;
  /**
   * The link-only half (association build 2, 2026-09-28). `linkOnly`: memories
   * the graph reached that no cue and no embedding did. `pointerCandidates`: of
   * those, the live ones at or above the pointer threshold
   * (`LINK_POINTER_MIN_FRACTION` of the strongest seed) — every one of them is
   * handed to the gate. What the gate did with them is on the decision, filled
   * in by `Recall.build`: `pointersShown` in the quiet tier, and
   * `pointersUnanchored` refused because too little of what reached them came
   * from a memory the turn shows. The rest (dedup, inhibition, the
   * `LINK_POINTERS_MAX` cap) are in the verdicts, by name.
   */
  readonly linkOnly: number;
  readonly pointerCandidates: number;
  readonly pointersShown?: number;
  readonly pointersUnanchored?: number;
  /** Candidates in the cut only because a hop raised them (`Candidate.lifted`,
   *  2026-10-11), and — filled in by `Recall.build` — how many of those were
   *  SHOWN. Absent on a record written before then. */
  readonly lifted?: number;
  readonly liftedShown?: number;
}

export interface ActivationInput {
  readonly text: string;
  /** The turn's step clock (LT2, 2026-11-09): lapped at each channel, read by nothing that decides. */
  readonly clock?: StepClock;
  readonly vector?: readonly number[] | undefined;
  /** A ranking somebody else already computed — the lagged semantic cue the
   *  worker resolved one turn ago (`session.ts`). Supplied hits REPLACE the
   *  `nearestTo` scan; an empty array is "nothing was near", which degrades. */
  readonly hits?: readonly Hit[] | undefined;
  readonly carried?: readonly string[] | undefined;
  readonly aliases?: ReadonlyMap<string, readonly string[]> | undefined;
  /** Temporal cues from `prospective.arrivals()`: memory id and cue weight.
   *  Folded into `cueScore`, never into `arrival` (see the header). */
  readonly temporal?: readonly { id: string; weight: number }[] | undefined;
  /** INJECTED traversal (`Associate.spreadFrom`), because `recall/` must not
   *  import `associate/`. Seeded with the candidates the conversation reached —
   *  words AND meaning — and their own activation. A contribution to a
   *  candidate modulates it; a contribution to anything else may become a quiet
   *  pointer (bounded, thresholded, footnote tier only — 2026-09-28). */
  readonly spread?: SpreadFn | undefined;
  /** CUE LEARNING (R3): the learned pairs out of this turn's words. Absent: none read. */
  readonly learned?: LearnedCuesFn | undefined;
  readonly day: number;
  /** Whether the turn stated a FIRST-PERSON feeling. Gates emotional salience. */
  readonly selfFelt: boolean;
  /** How each person feels now (`mood.ts#currentMood`). Absent: no mood. */
  readonly mood?: Mood | undefined;
  /** A DELIBERATE question, which may be about feeling (`feeling-ask.ts`).
   *  Absent on every ambient turn, and then the feeling lane never runs. */
  readonly feeling?: FeelingAskInput | undefined;
  readonly maxCandidates: number;
  /** Live memory count, for informativeness (and the cold-start regime when `livedSize` is absent). */
  readonly storeSize: number;
  /** Live memories LIVED — the starter set (`core/told.ts`) left out — for the
   *  cold-start regime (S1 review). Absent: `storeSize`. */
  readonly livedSize?: number | undefined;
  /**
   * Keep memories BELOW REACH (physics `REACH`, 2026-10-10)? Absent or false
   * on an ambient turn — the only caller today — and then they are left out of
   * every channel here: the token and semantic top-K (prefiltered on the
   * ranking cache), the candidates (the exact strength, rechecked), and
   * spreading's landings. A deliberate caller sets it (as does a turn with
   * `feeling`, which only the deliberate ask sets).
   */
  readonly includeBelowReach?: boolean | undefined;
  /** CONTEXT PRIMING (an experiment, 2026-10-19, `prime.ts`): ambient only, set
   *  by `Recall.build` from the session's sources and train. Absent: no priming. */
  readonly prime?: PrimeActivation | undefined;
}

export interface ActivationResult {
  readonly cues: Cue[];
  readonly candidates: Candidate[];
  readonly storeSize: number;
  /** Candidates dropped before scoring because they are not live memory. */
  readonly skipped: number;
  /** True when a vector was supplied but the index answered nothing — the
   *  lexical-only degradation, recorded rather than silent. */
  readonly semanticDegraded: boolean;
  /** Documents whose cue sum hit the per-document ceiling (`CUE_DOC_CAP`).
   *  Reported, not recorded: it is the number `tools/recall-bench` reads to
   *  tell "the cap did the work" from "normalization did the work". It is
   *  deliberately NOT a `RecallDecision` field — that record's field list is a
   *  hashed surface set the parallel run carries ratings across, and a new
   *  column there would invalidate a live instrument mid-run. */
  readonly capped: number;
  /**
   * Which semantic calibration this pass used — the recorded identity, the path,
   * and the floor/weight `semanticTuning` chose — or null when no semantic input
   * came at all. Reported, not recorded (the same reason as `capped`).
   */
  readonly semantic: { identity: string | null; path: SemanticPath; floor: number; weight: number } | null;
  /** What spreading did this turn; null when it did not run (no traversal
   *  injected, or nothing was cued to seed it). */
  readonly spread: SpreadStats | null;
  /** Scored candidates the `maxCandidates` cut left out — counted, never
   *  silent (2026-09-28). */
  readonly dropped: number;
  /** Cues too common to look up (`CUE_FETCH_MIN_IDF`, Lane 0 2026-10-10) —
   *  a count, never the words. Reported, not recorded, for `capped`'s reason. */
  readonly unfetched: number;
  /** Journal copies folded into their own chapter before the cut (2026-09-30,
   *  U13). Reported, not recorded, for `capped`'s reason. */
  readonly collapsed: number;
  /**
   * WHICH journal rows each chapter absorbed (2026-10-15): chapter id → the
   * copies and summaries folded into it. A use of the chapter credits only
   * these, never every summary its episode holds (`Recall#creditCopies`).
   */
  readonly folded: ReadonlyMap<string, readonly string[]>;
  /** Rows the exact recheck found BELOW REACH and left out (2026-10-10) —
   *  candidates and would-be pointers. Reported, not recorded. */
  readonly belowReach: number;
  /** Chapters and frozen full copies an AMBIENT turn left out because their
   *  latest chapter is `JOURNAL_FOOTNOTE_DAYS` or more lived days old
   *  (`journalAged`, FD1 step 5, 2026-11-07) — candidates and would-be
   *  pointers. On the `recall.decision` row as `journalAged`. */
  readonly journalAged: number;
  /** Journal rows (chapters, frozen copies and chapter summaries) among the
   *  scored pool after the chapter fold, and among the candidates the cut
   *  kept, with the cut's size (`of`, quiet pointers not counted) (FD1 step
   *  5): the journal's share of the slots, `kept / of`, read live. */
  readonly journal: { readonly pool: number; readonly kept: number; readonly of: number };
  /** Memories a LEARNED pair reached this turn (R3), whether or not the cut
   *  kept them. Reported, not recorded (`capped`'s reason). */
  readonly learned: number;
  /**
   * The feeling lane (2026-09-30, U13), when the turn was a deliberate ask:
   * whether the question was about feeling, how many of its words named one,
   * how many stamped memories answered, and — by id, for the candidates kept —
   * the softened strength that nominated each. Ids and numbers, never a
   * feeling's word. Null on an ambient turn. Not a decision-record field.
   */
  readonly feeling: FeelingLane | null;
  /** What priming did this turn (2026-10-19): candidates it reached that the
   *  cut kept, how many of those the cut kept only because of it, how many its
   *  ceiling bound, and how many were scored against the train. Null when it
   *  did not run. */
  readonly prime: PrimeStats | null;
}

/** `ActivationResult.prime`. Counts only. */
export interface PrimeStats {
  readonly primed: number;
  readonly cut: number;
  readonly capped: number;
  readonly trainScored: number;
  /** The cosine a candidate had to beat to get a train head start: the
   *  mean over the cut before priming when centring is on and it is above the
   *  embedder's floor, else the floor. Null when no train was scored. */
  readonly trainCentre: number | null;
}

export interface FeelingLane {
  /** A real question about feeling: the answer is ranked by the stamps. */
  readonly ranked: boolean;
  readonly named: number;
  /** Memories whose stamps answered (either tier). */
  readonly pool: number;
  /** Of `pool`, the memories only the second tier (a named word's core) reached. */
  readonly core: number;
  /** Ranked by recorded strength ("most", "ever", "since"…), not softened. */
  readonly strongest: boolean;
  /** Nominated candidates: the strength each was ranked by (softened, or as recorded on `strongest`). */
  readonly strengths: ReadonlyMap<string, number>;
  /** Nominated candidates: their place in the lane's order — tier, strength, the newer stamp (0 = first). */
  readonly order: ReadonlyMap<string, number>;
  /** On a ranked ask: candidates nothing but the feeling words or the meaning reached (item 3, `noTopicOf`). */
  readonly noTopic: ReadonlySet<string>;
}

/**
 * THE SELF PAGE IS NOT A RECALL CANDIDATE (2026-09-18, S1).
 *
 * The page is `self/`'s one row of standing prose about the self, and it is
 * already delivered — whole, first, at every wake. Leaving it in the candidate
 * pool means it can be quoted back to the model on a turn it is ALSO carrying in
 * its own wake, can accrue use credit and association edges for being what it
 * always is, and — since a schema row has no project scope — can surface under a
 * project the owner never wrote it in. It is up to 16 KB against a bounded
 * result, and it is the one row whose surfacing tells the reader nothing they
 * were not already told.
 *
 * The role string is read STRUCTURALLY rather than imported: `recall/` does not
 * depend on `self/`, and a shape check that fails reads as "not the page", which
 * is the direction that only ever costs a candidate slot. The owner of the
 * constant is `self/page.ts#SELF_PAGE_ROLE`.
 *
 * One line to reverse, if the page should come back to mind.
 */
export function isSelfPage(doc: ProseDoc): boolean {
  return doc.type === "schema" && doc.meta["role"] === "page";
}

/** `isSelfPage` by id, for the scan, which holds rows rather than documents. A
 *  page whose prose will not read is not the page for this purpose: the safe
 *  direction is to let it compete, not to drop a row nobody could identify. */
function isPageRow(store: Store, id: string): boolean {
  try {
    return isSelfPage(store.readProse(id));
  } catch {
    return false;
  }
}

/**
 * THE PER-DIRECTORY HANDOFF IS NOT A RECALL CANDIDATE (2026-09-20, E1).
 *
 * A handoff is working context for one directory — "what I was doing here" —
 * delivered as a pointer at the wake of that directory and expandable by id
 * from there. It is not an interpretation of what was learned, it carries no
 * project scope a search could honour, and it expires. Surfacing one inside a
 * turn would put another directory's unfinished business in front of this one.
 *
 * Read STRUCTURALLY for `isSelfPage`'s reason: `recall/` depends on no other
 * core module, and a shape check that fails reads as "not a handoff", which only
 * ever costs a candidate slot. The constant's owner is
 * `handoff/index.ts#HANDOFF_ROLE`.
 */
export function isHandoff(doc: ProseDoc): boolean {
  return doc.type === "schema" && doc.meta["role"] === "handoff";
}

/**
 * AN ENTITY CARD IS NOT A RECALL CANDIDATE (2026-10-11): a card is how a name
 * reaches its memories (subjects, facts mode's subject channel), and a newborn
 * one holds only its name. Read structurally off the row's `meta` column, for
 * `isSelfPage`'s reason; a shape that does not parse reads as "not a card".
 * The constant's owner is `schemas/` (`role: "entity"`). The identity core is
 * one too, and holds only the owner's name.
 */
function isEntityCardRow(row: { meta: string }): boolean {
  if (!row.meta.includes('"role"')) return false;
  try {
    return (JSON.parse(row.meta) as { role?: unknown } | null)?.role === "entity";
  } catch {
    return false;
  }
}

/**
 * A BELIEF IS NOT A RECALL CANDIDATE (wave 2 lane C, 2026-10-21): a belief
 * row (`type: schema`, `meta.role: belief`) is kept out of every candidate,
 * footnote and "came to mind". Since lane E (2026-10-22) beliefs reach a turn
 * through their OWN slot only (`Turn.beliefs`, `BELIEFS_IN_RECALL`), never
 * this pool: left in it, the night's new beliefs would surface as footnotes
 * the day they are born, and the footnote numbers would move. Read off the row's meta column, as a card is. The
 * constant's owner is `schemas/` (`role: "belief"`).
 */
export function isBeliefRow(row: { type: string; meta: string }): boolean {
  if (row.type !== "schema" || !row.meta.includes('"belief"')) return false;
  try {
    return (JSON.parse(row.meta) as { role?: unknown } | null)?.role === "belief";
  } catch {
    return false;
  }
}

/** `isHandoff` by id, for the scan. */
function isHandoffRow(store: Store, id: string): boolean {
  try {
    return isHandoff(store.readProse(id));
  } catch {
    return false;
  }
}

/**
 * Salience with the emotional dimension gated on the turn (§9 G10). When the
 * turn carries first-person feeling, the dimension reads as the memory's full
 * emotional INTENSITY — the stronger of its numeric score and its recorded
 * feelings (physics §5.10) — so a memory that holds its feeling in the
 * `feelings` table is not read as unfelt. Otherwise it is 0, as before.
 */
export function gatedSal(p: MemoryPhysics, selfFelt: boolean): number {
  // Since 2026-10-10 `sal()` no longer averages `emotional` in (review 02 C1),
  // so G10 adds the feeling the way height does — `salArm`, sal + EMO_LIFT x
  // I — and only on a self-felt turn. Decided by g1a-builder, 2026-10-10,
  // lightly held; revisit after ~5 lived days. Why: keep G10 (a feeling
  // matters to the bar only when the turn states one) with the dimension gone.
  // `curveSal`, not `sal`: the old-claims era (2026-10-10) reads the same
  // claim on a felt turn and an unfelt one.
  return selfFelt ? salArm(p) : curveSal(p);
}

/**
 * The row, when this id is live memory that may be recalled at all: not
 * denied (removed), not archived, not superseded, not the self page, a
 * handoff, an entity card or a belief, and (ambient) not BELOW REACH and not
 * an AGED JOURNAL row — `"below-reach"` and `"journal-aged"` say those, so the
 * turn can count each. One test for a candidate, a link-only pointer and a
 * memory a shown one names (see-also, 2026-10-29). Reads only.
 */
export function recallableRow(
  store: Store,
  id: string,
  opts: { readonly denied: ReadonlySet<string>; readonly ambient: boolean; readonly day: number; /** `JOURNAL_FOOTNOTE_DAYS`. */ readonly journalDays?: number },
): ReturnType<Store["row"]> | RecallSkip {
  if (opts.denied.has(id)) return undefined;
  const row = store.row(id);
  // Archive is a state, not a deletion: it keeps its id and simply never
  // surfaces (§4.2 G3). A superseded head forwards; the successor is reached
  // on its own merits, never by dragging the old id along.
  if (row === undefined || row.archived === 1 || row.superseded_by !== null) return undefined;
  // The self page, which is delivered at wake and never here (`isSelfPage`).
  // The prose read is gated on the row's own columns, so only a SCHEMA row of
  // the self kind pays for it — the page, the identity core, and the handful
  // of beliefs held about the self.
  if (row.type === "schema" && row.kind === "self" && isPageRow(store, id)) return undefined;
  // The per-directory handoff (E1), for the page's reason and one of its own:
  // it is already delivered as a pointer at the wake of the directory it
  // belongs to, and it has no project scope of its own that a search could
  // honour — so left in the pool it would surface one directory's working
  // context inside another's turn. Gated on the row's own columns, as above,
  // so only a SCHEMA row of the place kind pays for the prose read.
  if (row.type === "schema" && row.kind === "place" && isHandoffRow(store, id)) return undefined;
  // An entity CARD (2026-10-11, Group 3 part D): the index a name reaches
  // its memories through, a stub that asserts nothing itself. Once cards were
  // born from the names the memories say, a turn naming someone surfaced
  // the stub as a footnote. Off the row's meta column; no prose read.
  if (row.type === "schema" && isEntityCardRow(row)) return undefined;
  // A belief (wave 2 lane C): never a candidate; lane E's slot shows it (`isBeliefRow`).
  if (isBeliefRow(row)) return undefined;
  // A person card's fact (PEOPLE-2): shown on its card only, whatever the switch says.
  if (isCardFact(row)) return undefined;
  // BELOW REACH, exactly (2026-10-10): the ranking cache's prefilter is a
  // pass stale at most; this is the day's own number. Ambient only; never a
  // chapter, a chapter's copy or an entity card (`reachExempt`).
  if (opts.ambient && !reachExempt(row) && belowReach(rowToPhysics(row), opts.day)) return "below-reach";
  // AN AGED CHAPTER (FD1 step 5, 2026-11-07, Mike's ruling: keep the journal
  // forever, old chapters stop costing). Reach-exempt rows never fade, so the
  // journal's share of an ambient turn's fixed slots only grew, and chapter
  // footnotes past a week were rated about 0. Ambient only, an age test and
  // nothing else: no strength, ranking or physics row is read or written
  // (sleep §15 stands), and facts, meaning, reads by id, the wake and the
  // dream never come through here with `ambient` set. Since 2026-12-23 every
  // chapter is (`JOURNAL_FOOTNOTE_DAYS`, 0): the young ones weren't used either.
  if (opts.ambient && journalAged(store, row, opts.day, opts.journalDays ?? TUNABLES.JOURNAL_FOOTNOTE_DAYS)) return "journal-aged";
  return row;
}

/** Why `recallableRow` left an ambient row out, by name, so the turn can count it. */
export type RecallSkip = "below-reach" | "journal-aged";

/**
 * A CHAPTER OR A FROZEN FULL COPY WHOSE LATEST CHAPTER IS `days`
 * (`JOURNAL_FOOTNOTE_DAYS`: 0, so any, since 2026-12-23; the handoff's
 * fortnight, 14, before) OR MORE LIVED DAYS OLD (FD1 step 5,
 * 2026-11-07; decided by the roadmap seat with Mike, lightly held). Dated from the episode's LAST write, the
 * lived day its last engine heading names (`latestChapter`), not its birth:
 * an episode keeps growing. A body with no heading falls back to its birth
 * day. A frozen copy is dated from its chapter, so the pair ages together;
 * from its own body when the chapter is gone. A chapter SUMMARY is not this
 * (it fades like any memory), nor is any other reach-exempt row. Reads only.
 */
export function journalAged(store: Store, row: NonNullable<ReturnType<Store["row"]>>, day: number, days: number): boolean {
  let dated: NonNullable<ReturnType<Store["row"]>>;
  if (row.type === "episode") dated = row;
  else if (row.type === "memory" && reachExempt(row) && row.origin_ref !== null) dated = store.row(row.origin_ref) ?? row;
  else return false;
  if (days <= 0) return true;
  const last = latestChapter(dated.body).day ?? dated.birth_day;
  return Number.isFinite(last) && day - last >= days;
}

export function activate(
  store: Store,
  input: ActivationInput,
  t: RecallTunables,
): ActivationResult {
  const storeSize = input.storeSize;
  // BELOW REACH (2026-10-10, Group 1, review 03 C2): an ambient turn leaves out
  // what has faded below physics' `REACH`. Prefiltered on the ranking cache in
  // the two top-K reads (so a faded row takes no slot), then rechecked exactly
  // in `recallable`, below. Chapters, their copies and the identity band are
  // never below reach here (journal; the core never fades).
  const ambient = input.includeBelowReach !== true && input.feeling === undefined;
  const reachFilter = ambient ? { minStrength: PHYSICS.REACH } : {};
  // A person card's facts take no slot in a search either (`recallableRow` drops them).
  const cardFacts = store.cardFactIds();
  let belowReachCount = 0;
  let journalAgedCount = 0;

  // ── the token channel: one index probe per distinct cue token ────────────
  // Words are grouped by INDEX TERM (v7 cache, 2026-10-19, an experiment —
  // `store/stem.ts`): "bake … baking" is one cue, its df counted once over
  // both forms, so one posting list is never read twice into one score.
  const searchTokens: string[] = [];
  const formsOf = new Map<string, string[]>();
  const addForm = (tok: string): boolean => {
    const key = stemTerm(tok);
    const forms = formsOf.get(key);
    if (forms === undefined) {
      formsOf.set(key, [tok]);
      return true;
    }
    if (!forms.includes(tok)) forms.push(tok);
    return false;
  };
  const seenTok = new Set<string>();
  for (const tok of tokenize(input.text)) {
    if (tok.length < t.MIN_CUE_LENGTH || seenTok.has(tok)) continue;
    seenTok.add(tok);
    searchTokens.push(tok);
    addForm(tok);
    if (searchTokens.length >= t.MAX_CUES * 3) break;
  }
  for (const tok of input.carried ?? []) {
    if (tok.length < t.MIN_CUE_LENGTH || seenTok.has(tok)) continue;
    seenTok.add(tok);
    searchTokens.push(tok);
    addForm(tok);
  }

  // ── rarity FIRST, postings second ───────────────────────────────────────
  //
  // The order is the fix. This pass used to probe the index for every search
  // token and take `df = hits.length` — but `hits` is a top-`PER_CUE_FETCH`,
  // and a bounded top-K's length is `min(trueDf, K)`, never a document
  // frequency. On a 15,421-document index that made every word occurring in 24
  // or more memories measure as equally rare: `the` and `conversation` drew
  // `informativeness` 5.7 against a ceiling of 8.95 where their true
  // frequencies put them at 0-3. §9 G4's "informativeness weighting replaces
  // stop-lists" was therefore true on a fixture (where `trueDf` cannot reach K)
  // and false on the live store — the rule silently switched off as the store
  // grew. `store.docFrequency` counts instead of measuring a limit.
  //
  // Asking for rarity first also means the index is probed only for the tokens
  // that BECAME cues (at most `MAX_CUES`), rather than for every candidate
  // token (up to `MAX_CUES * 3`). Nothing downstream reads a non-cue's
  // postings, so that is an equivalence and strictly less work — it pays for
  // the df query several times over.
  //
  // Asked per index term (its forms joined, so a still-mixed index counts
  // every form), and keyed back by term for `buildCues`.
  const dfByForms = store.docFrequency([...formsOf.values()].map((f) => f.join(" ")));
  const df = new Map<string, number>();
  for (const [key, forms] of formsOf) {
    const n = dfByForms.get(forms.join(" "));
    if (n !== undefined) df.set(key, n);
  }

  const cues = buildCues(
    {
      text: input.text,
      carried: input.carried ?? [],
      ...(input.aliases !== undefined ? { aliases: input.aliases } : {}),
      storeSize,
      df,
      term: stemTerm,
      // EVERYDAY WORDS (2026-10-19, an experiment): the embedder table's
      // weight for each word, which scales its rarity (`cues.ts#everydayFactor`).
      wordNorm: (w: string) => store.wordNorm?.(w) ?? null,
    },
    t,
  );

  /**
   * token -> (memoryId -> the token's LENGTH-NORMALIZED evidence in that
   * document). The store applies the normalization before its own
   * `ORDER BY … LIMIT`, so what arrives here is both scored and SELECTED
   * length-fairly; re-ranking a raw-tf top-24 in this file would have left the
   * long documents holding every slot (see `store/cache.ts#searchIndex`).
   */
  const postings = new Map<string, Map<string, number>>();
  const norm = {
    k1: t.CUE_TF_SATURATION,
    b: t.CUE_LENGTH_NORM,
    oneSided: t.CUE_LENGTH_ONE_SIDED,
  };
  // A WORD IN ALMOST EVERY MEMORY IS NOT LOOKED UP (Lane 0, scale review C4):
  // its postings are the whole store and its weight is near zero. It stays a
  // cue (the record lists it); it fetches nothing. Counted, never named.
  let unfetched = 0;
  for (const cue of cues) {
    if (postings.has(cue.token)) continue;
    const d = df.get(stemTerm(cue.token));
    if (d !== undefined && informativeness(d, storeSize) < t.CUE_FETCH_MIN_IDF) {
      unfetched += 1;
      postings.set(cue.token, new Map());
      continue;
    }
    const byDoc = new Map<string, number>();
    // Every surface form of the cue (`Cue.forms`): the store stems them, and
    // asks for the forms as written too, so an unstemmed row still matches (v7).
    const asked = (cue.forms ?? [cue.token]).join(" ");
    for (const h of store.search(asked, t.PER_CUE_FETCH, norm, { ...reachFilter, without: cardFacts })) byDoc.set(h.id, h.score);
    postings.set(cue.token, byDoc);
  }

  const cueScore = new Map<string, number>();
  const matchCount = new Map<string, number>();
  const unambiguousMatch = new Set<string>();
  /** The single strongest cue each document received — the cap's yardstick. */
  const bestCue = new Map<string, number>();
  for (const cue of cues) {
    const byDoc = postings.get(cue.token);
    if (byDoc === undefined) continue;
    for (const [id, evidence] of byDoc) {
      // `evidence` already carries the tf saturation AND the length
      // normalization, applied by the index (`store/cache.ts#searchIndex`).
      // Applying `tfFactor` again here would saturate a saturated number.
      const add = cue.weight * evidence;
      if (add <= 0) continue;
      cueScore.set(id, (cueScore.get(id) ?? 0) + add);
      bestCue.set(id, Math.max(bestCue.get(id) ?? 0, add));
      matchCount.set(id, (matchCount.get(id) ?? 0) + 1);
      if (!cue.ambiguous) unambiguousMatch.add(id);
    }
  }

  // WHERE THE TIME WENT (LT2): the words, their rarity and their postings.
  input.clock?.lap("cue");

  // ── learned pairs (2026-10-24, R3 cue learning — an experiment) ─────────
  // A word that brought a memory back AND helped, enough times, is wired to
  // it (`associate`'s `cue_edges`). Each of this turn's OWN words (never a
  // carried one) that holds pairs adds `w × share × CUE_PAIR_UNITS × cueUnit`
  // to its memory's cue, where `share` is the word's part of the turn —
  // `cue.weight / Σ` over the turn's own unambiguous words, the same split
  // training uses (`index.ts#cueWordsOf`). Symmetric with the training: a
  // bare "ping" (share 1) reads the pair whole, so a practised one-word habit
  // can come back LOUD; one practised word inside a long prompt about
  // something else reads a sliver, so learning tips a close race there and
  // never overrides the conversation (review of #613: at a flat `w × 6` a
  // 39-word prompt about the house that said "ping" once surfaced the ping
  // memory loud at 13.4, ahead of the memories the prompt was about). The
  // share is rarity's PROPORTION, not rarity again: `w × cue.weight` would
  // count it twice, and the share is 1 for a lone word whatever it is. It IS
  // cue: in `cueScore` (so `cueFraction` counts it and it can make a
  // candidate alone — hard gate (a) unchanged, a learned pair is a cue), in
  // `bestCue` (or a learned-only memory would be capped to zero below), and it
  // trains (a pair is id-addressed, like a temporal cue) unless the word was
  // an ambiguous handle, which fires at its reduced weight. A word too common
  // to look up (`CUE_FETCH_MIN_IDF`) is never a route. Everything after —
  // `recallable` (denied, archived, superseded, below reach), the doc cap,
  // the gate — applies as to any cue. Absent reader: nothing here runs.
  const learnedReached = new Set<string>();
  /** What learned pairs gave each memory: one running sum, only for the row. */
  const pairScore = new Map<string, number>();
  if (input.learned !== undefined && t.CUE_PAIR_UNITS > 0) {
    const pairUnit = t.CUE_PAIR_UNITS * informativeness(1, storeSize);
    const own = cues.filter((c) => !c.carried && c.weight > 0);
    // The turn's weight, over the words training splits a use across: own,
    // unambiguous, one per index term (`cueWordsOf`). An ambiguous word (it
    // trains nothing, but may hold a pair learned while it was clear) takes
    // the share it would have as a clear word, then fires at
    // `AMBIGUOUS_WEIGHT` of it, as it did before the share.
    const byTerm = new Map<string, number>();
    for (const c of own) {
      if (c.ambiguous) continue;
      const term = stemTerm(c.token);
      byTerm.set(term, Math.max(byTerm.get(term) ?? 0, c.weight));
    }
    let turnWeight = 0;
    for (const w of byTerm.values()) turnWeight += w;
    const fetchable = own.filter((c) => {
      const d = df.get(stemTerm(c.token));
      return !(d !== undefined && informativeness(d, storeSize) < t.CUE_FETCH_MIN_IDF);
    });
    let routes: ReadonlyMap<string, readonly { id: string; weight: number }[]> = new Map();
    if (fetchable.length > 0) {
      try {
        routes = input.learned([...new Set(fetchable.map((c) => stemTerm(c.token)))], input.day);
      } catch {
        routes = new Map();
      }
    }
    for (const cue of fetchable) {
      const byDoc = postings.get(cue.token);
      for (const { id, weight } of routes.get(stemTerm(cue.token)) ?? []) {
        const clear = cue.ambiguous ? (t.AMBIGUOUS_WEIGHT > 0 ? cue.weight / t.AMBIGUOUS_WEIGHT : 0) : cue.weight;
        const whole = cue.ambiguous ? turnWeight + clear : turnWeight;
        const share = whole > 0 ? Math.min(1, clear / whole) : 0;
        const add = weight * share * pairUnit * (cue.ambiguous ? t.AMBIGUOUS_WEIGHT : 1);
        if (!(add > 0)) continue;
        cueScore.set(id, (cueScore.get(id) ?? 0) + add);
        pairScore.set(id, (pairScore.get(id) ?? 0) + add);
        bestCue.set(id, Math.max(bestCue.get(id) ?? 0, add));
        // One cue, one match: a word that also matched the text is not counted twice.
        if (byDoc?.has(id) !== true) matchCount.set(id, (matchCount.get(id) ?? 0) + 1);
        if (!cue.ambiguous) unambiguousMatch.add(id);
        learnedReached.add(id);
      }
    }
  }

  input.clock?.lap("learned");

  // ── the per-document ceiling ────────────────────────────────────────────
  // Length normalization damps how loudly ONE cue speaks for a long memory; it
  // does not stop a memory that mentions everything from being touched by
  // twenty cues at once. This is the second half of the same rule: a document's
  // cue evidence may reach `CUE_DOC_CAP` times its own strongest single cue and
  // no further. Three converging cues is corroboration; twenty is coverage, and
  // coverage is a property of the document rather than of the turn.
  //
  // It is applied HERE, to the lexical sum only — before the temporal channel
  // adds to the same map. A temporal cue is id-addressed and has no length, so
  // capping it would be capping the calendar.
  let capped = 0;
  if (t.CUE_DOC_CAP > 0 && Number.isFinite(t.CUE_DOC_CAP)) {
    for (const [id, sum] of cueScore) {
      const ceiling = (bestCue.get(id) ?? 0) * t.CUE_DOC_CAP;
      if (sum > ceiling) {
        cueScore.set(id, ceiling);
        capped += 1;
      }
    }
  }

  // ── the temporal channel: the same map, so one activation number ────────
  // A temporal cue can CREATE a candidate (that is what a cue is) and is counted
  // as cue by `cueFraction` below. Its ceiling is applied when the candidate is
  // assembled, not here — this stage scores, it does not decide tiers.
  //
  // The weight arrives in CUE UNITS and is converted here, for the same reason
  // the gate's floors are: `prospective.CUE_STRENGTH` is 0.5 on v1's normalized
  // scale, and v2's cue channel is a sum of idf x evidence whose size grows with
  // the store. Left absolute, a temporal cue would be worth 0.23 of a
  // maximally-rare word on a seventeen-memory store and 0.056 of one on a
  // fifteen-thousand-memory store — the calendar going quiet as the owner
  // remembers more, which is the exact shape of scar §2.8 in the other
  // direction. Converted, `CUE_STRENGTH` finally means what its comment says:
  // *one more cue, like the user typing "Portland"* — half of one, at full ramp.
  const temporalScore = new Map<string, number>();
  const cueUnit = informativeness(1, storeSize);
  for (const t0 of input.temporal ?? []) {
    if (!(t0.weight > 0)) continue;
    const w = t0.weight * cueUnit;
    temporalScore.set(t0.id, (temporalScore.get(t0.id) ?? 0) + w);
    cueScore.set(t0.id, (cueScore.get(t0.id) ?? 0) + w);
  }

  // The doc cap and the calendar are cue too (LT2).
  input.clock?.lap("cue");

  // ── the embedding channel: an INPUT, never a fetched one ────────────────
  //
  // TWO ways in, one scoring rule. `vector` is the caller's own embedding and
  // this pass ranks it (the deliberate ask, which has no latency budget);
  // `hits` is a ranking somebody else already did — the detached worker, one
  // turn ago (`session.ts`, the lagged semantic cue), because the RANK was what
  // cost 600-1000 ms on a live-sized index (v1's JSON vectors; ~18 ms cold on
  // today's live store, `index.ts#Turn.semanticHits`). Since 2026-10-19 an
  // ambient turn with no fresh lag row passes its own `vector` and is ranked
  // here too. Supplied hits win: a caller that has both meant the resolved one.
  const semScore = new Map<string, number>();
  let semanticDegraded = false;
  const ranked: readonly Hit[] | null =
    input.hits !== undefined
      ? input.hits
      : input.vector !== undefined && input.vector.length > 0
        ? store.nearestTo(input.vector, t.SEMANTIC_TOP_M, { ...reachFilter, without: cardFacts })
        : null;
  // PER-EMBEDDER, PER-PATH (2026-09-23): the floor and weight are chosen for
  // the model box 3 RECORDS — read fresh from the file at every activation
  // (`Store.rankingIdentity`) — on the path this ranking came by: a static
  // table's cosines sit lower and closer together than Voyage's, and a lagged
  // cue can be about the previous subject (`tunables.ts`). A lagged row ranked
  // under another model never reaches here: `loadSessionSemantic` answers
  // `other-model` for it.
  const path: SemanticPath = input.hits !== undefined ? "lagged" : "inline";
  const identity = recordedIdentity(store);
  const tuning: SemanticTuning = semanticTuning(t, identity, path);
  if (ranked !== null) {
    if (ranked.length === 0) semanticDegraded = true;
    const floor = tuning.floor;
    for (const h of ranked.slice(0, t.SEMANTIC_TOP_M)) {
      if (h.score < floor) continue;
      const scaled = floor >= 1 ? h.score : (h.score - floor) / (1 - floor);
      semScore.set(h.id, tuning.weight * scaled);
    }
  }

  // The vector's rank over box 3 and its fusion (LT2); the embed itself is the caller's `embed`.
  input.clock?.lap("semantic");

  // ── assemble: only live, resolvable, non-removed memory ─────────────────
  const denied = new Set(store.deniedIds());
  const ids = new Set<string>([...cueScore.keys(), ...semScore.keys()]);

  // Two passes: SCORE from box 2, then READ the survivors' prose.
  //
  // Every number in the sort key — cue, semantic, arrival, hops — is available
  // from the operational row alone. The prose body is not in that row, and is
  // needed only for whatever the renderer prints. So the ranking happens first and the FILE READS happen only for the
  // candidates that survive `maxCandidates`.
  //
  // This is an equivalence, not a heuristic: same candidates, same order, same
  // `skipped` count. It is here because length normalization widened the union
  // of the token index's hits by an order of magnitude — the old scorer's nine
  // hubs occupied most of every cue's top-`PER_CUE_FETCH`, so the union was
  // small by ACCIDENT, and the accident was the bug. Reading a prose file for
  // each of ~1,000 ids and discarding all but 24 measured ~600 ms of a 1200 ms
  // budget on the live store; it is now 24 reads whatever the union's width.
  interface Scored {
    readonly id: string;
    readonly physics: MemoryPhysics;
    readonly strength: number;
    /** The turn-gated salience the cut's key divides by. */
    readonly sal: number;
    readonly cue: number;
    readonly temporal: number;
    readonly semantic: number;
    readonly arrival: number;
    readonly hops: number;
    readonly activation: number;
    /** The rank the cut uses: activation over the gate's own salience factor. */
    readonly cutKey: number;
    /** A nominated stamp's softened strength (the RANKED feeling lane); 0 otherwise. */
    readonly feeling: number;
    /** The part of `cue` the stamps brought — kept out of the background. */
    readonly stamp: number;
    /** Priming's head start (2026-10-19), already in `activation`. Absent: none. */
    readonly prime?: CandidatePrime;
  }
  /** The row, when this id is live memory that may be recalled at all; the
   *  same test for a candidate, a link-only pointer and a named one
   *  (`recallableRow`, see-also 2026-10-29). */
  /** Starter memories among the rows read (S1), noted as they are read, so no row is read twice for it. */
  const toldSeen = new Set<string>();
  const recallable = (id: string): ReturnType<Store["row"]> => {
    const r = recallableRow(store, id, { denied, ambient, day: input.day, journalDays: t.JOURNAL_FOOTNOTE_DAYS });
    if (r === "below-reach") {
      belowReachCount += 1;
      return undefined;
    }
    if (r === "journal-aged") {
      journalAgedCount += 1;
      return undefined;
    }
    if (isTold(r)) toldSeen.add(id);
    return r;
  };

  // ── a question about feeling: stamps nominate (2026-09-30, U13) ─────────
  // Deliberate only — `input.feeling` is set by the deliberate ask and nothing
  // else, so the ambient turn never reaches this block (§9 G10/G11 stand).
  // `feeling-ask.ts` reads the question. Two cases:
  //
  //   RANKED — a real question about feeling (a feel-word or a named feeling
  //   used about a person). The stamps that answer it (the named feelings', or
  //   every stamp when none is named), of the person asked about, rank their
  //   memories by softened strength; the strongest `FEELING_CANDIDATES_MAX` are
  //   nominated, each bringing `FEELING_CUE_UNITS` cue units × that strength,
  //   and `deliberate.ts` answers them strongest first within each tier.
  //   NAMED ONLY — a feeling word used about no one ("the happy path"). Its
  //   stamps may still find their memories, as an ordinary word would: the
  //   word's rarity among the stamps, once per word. Nothing is reordered.
  //
  // Either way the stamps' cue goes into the CUE channel, the temporal
  // channel's shape: it creates the candidate and counts as cue, and hard gate
  // (a) stays structural — an unstamped memory no word reached is still not
  // fetched. It is kept OUT of the gate's background (`Candidate.stamp`,
  // review of #293 B2): the bar is what the words and meaning found, and the
  // stamps are measured against it, never part of it. Only `recallable` rows
  // are nominated; a chapter and its copy take one slot between them.
  const feelingOf = new Map<string, number>();
  const stampCue = new Map<string, number>();
  /** A nominated memory's place in the lane's order (0 = first). */
  const feelingRank = new Map<string, number>();
  let feelingAsk: { ranked: boolean; named: number; pool: number; core: number; strongest: boolean } | null = null;
  /** The ranked ask, read — kept for the "no topic word" test after the cut (item 3). */
  let rankedFrame: { stored: ReadonlySet<string>; proper: ReadonlySet<string> } | null = null;
  if (input.feeling !== undefined) {
    let stamps: (FeelingRow & { birth_day: number })[] = [];
    try {
      stamps = store.feelingsLive();
    } catch {
      // A store without the table has no stamps; the question goes on without them.
      stamps = [];
    }
    const tokensOf = stamps.map((f) => feelingTokens(f));
    const stored = new Set(tokensOf.flatMap((x) => [...x]));
    const ask = readFeelingAsk(input.text, input.feeling, stored, t.MIN_CUE_LENGTH);
    if (ask.ranked) rankedFrame = { stored, proper: askedNames(input.text) };
    /** memory -> its best stamp: the match tier (0 exact, 1 core), the value it ranks by, its birth day. */
    const best = new Map<string, { tier: 0 | 1; value: number; day: number }>();
    const better = (a: { tier: number; value: number; day: number }, b: { tier: number; value: number; day: number }): boolean =>
      a.tier !== b.tier ? a.tier < b.tier : a.value !== b.value ? a.value > b.value : a.day > b.day;
    /** memory -> the question's feeling words its stamps answer to. */
    const answered = new Map<string, Set<string>>();
    const everyStamp = ask.ranked && ask.named.size === 0;
    if (ask.ranked || ask.named.size > 0) {
      stamps.forEach((f, i) => {
        if (ask.whose !== null && f.whose !== ask.whose) return;
        const answers = tokensOf[i] as Set<string>;
        const hit = [...ask.named].filter((w) => answers.has(w));
        // TIERED (lane 6, item 1): a stamp the question's words name ranks
        // first; on a RANKED ask, a stamp under one of those words' cores
        // ranks after every one of them — "afraid" with no afraid stamp
        // answers with the strongest uneasy ones, and an afraid stamp leads.
        const tier: 0 | 1 | null =
          everyStamp || hit.length > 0 ? 0 : ask.ranked && stampCores(f).some((c) => ask.cores.has(c)) ? 1 : null;
        if (tier === null) return;
        // Softened (how a feeling fades) unless the question asks for the
        // strongest or over all time (lane 6, item 2): then as recorded.
        const soft = softenedFeeling(f.strength, input.day - feltDay(f), feelingValence(f));
        const value = ask.strongest && ask.ranked ? f.strength : soft;
        if (!(value > 0) || !(soft > 0)) return;
        const mine = { tier, value, day: f.birth_day };
        const had = best.get(f.memory_id);
        if (had === undefined || better(mine, had)) best.set(f.memory_id, mine);
        if (hit.length > 0) {
          const words = answered.get(f.memory_id) ?? new Set<string>();
          for (const w of hit) words.add(w);
          answered.set(f.memory_id, words);
        }
      });
      // A named word's rarity AMONG THE STAMPS: how many memories it reaches.
      const stampDf = new Map<string, number>();
      for (const words of answered.values()) for (const w of words) stampDf.set(w, (stampDf.get(w) ?? 0) + 1);
      // Tier, then value, then the newer stamp, then the id.
      const order = [...best].sort((a, b) => (better(a[1], b[1]) ? -1 : better(b[1], a[1]) ? 1 : a[0] < b[0] ? -1 : 1));
      const slots = new Set<string>();
      /** The weakest exact nomination's value: a core-tier stamp brings no more cue than it. */
      let weakestExact = Number.POSITIVE_INFINITY;
      for (const [id, { tier, value }] of order) {
        if (slots.size >= t.FEELING_CANDIDATES_MAX) break;
        const row = recallable(id);
        if (row === undefined) continue;
        const slot = journalCopyOf(row) ?? id;
        if (slots.has(slot)) continue;
        // A core match never brings more cue than the weakest exact one, so it
        // can outrank an exact match in the gate only by its own words.
        const cueValue = tier === 0 ? value : Math.min(value, weakestExact);
        const add = ask.ranked
          ? t.FEELING_CUE_UNITS * cueUnit * cueValue
          : [...(answered.get(id) ?? [])].reduce((sum, w) => sum + informativeness(stampDf.get(w) ?? 1, storeSize), 0);
        if (!(add > 0)) continue;
        slots.add(slot);
        if (tier === 0) weakestExact = Math.min(weakestExact, value);
        if (ask.ranked) {
          feelingOf.set(id, value);
          feelingRank.set(id, feelingRank.size);
        }
        stampCue.set(id, add);
        cueScore.set(id, (cueScore.get(id) ?? 0) + add);
        ids.add(id);
      }
    }
    feelingAsk = {
      ranked: ask.ranked,
      named: ask.named.size,
      pool: best.size,
      core: [...best.values()].filter((b) => b.tier === 1).length,
      strongest: ask.ranked && ask.strongest,
    };
  }

  let scored: Scored[] = [];
  let skipped = 0;
  /** A journal copy (copy id -> its chapter's id), read off box 2's own columns. */
  const copyOf = new Map<string, string>();
  /** Journal rows read into the pool (chapters, copies, summaries), for the slot share. */
  const journalIds = new Set<string>();
  for (const id of ids) {
    const row = recallable(id);
    if (row === undefined) {
      skipped += 1;
      continue;
    }
    const chapter = journalCopyOf(row);
    if (chapter !== null) copyOf.set(id, chapter);
    if (chapter !== null || row.type === "episode") journalIds.add(id);
    const physics = rowToPhysics(row);
    const cue = cueScore.get(id) ?? 0;
    const temporal = temporalScore.get(id) ?? 0;
    const semantic = semScore.get(id) ?? 0;
    const s = strength(physics, input.day);
    const arrival = cue + semantic > 0 ? t.ARRIVAL_WEIGHT * s : 0;
    const activation = cue + semantic + arrival;
    const gatedS = gatedSal(physics, input.selfFelt);
    scored.push({
      id,
      physics,
      strength: s,
      sal: gatedS,
      cue,
      temporal,
      semantic,
      arrival,
      hops: 0,
      activation,
      cutKey: salienceRank(activation, gatedS, t),
      feeling: feelingOf.get(id) ?? 0,
      stamp: stampCue.get(id) ?? 0,
    });
  }
  // ── a chapter and its own copy are ONE result (2026-09-30, U13) ─────────
  // Every journal chapter (`epi_`, `type: "episode"`) is also ingested once as
  // an ordinary self-kind memory with the same body (`self/index.ts#
  // ingestEpisode`: source `episode`, `origin_ref` = the chapter's id). Both
  // matched every cue the text held, so a pair took two of about eight slots
  // in every deliberate answer the U13 session asked. Lateral inhibition does
  // not catch it: it runs only on ADMITTED candidates, and a pair below this
  // turn's bar reached the deliberate dim tier as two rows.
  //
  // WHICH ROW IS SHOWN: the chapter — it carries the title and the `Journal:`
  // label, and it is what the rest of the system calls the account. It is
  // scored as the pair: each channel's STRONGER half (cue, temporal, semantic),
  // the higher salience of the two, and the mood lift of either (the copy is
  // the row that carries `proposal.salience` and most stamps), with arrival
  // from the chapter's own strength. The copy's links are the pair's: a hop to
  // the copy lands on the chapter, and the copy seeds the spread beside it
  // (existing edges point at the copy). The copy leaves the pool HERE, before
  // the cut, so the slot it held goes to the next candidate. A use of a chapter
  // recall showed is also a use of its copy (`Recall.resolveUse`). A copy
  // whose chapter was not reached stays itself.
  let collapsed = 0;
  /** copy id -> the chapter it was folded into, and the reverse. */
  const collapsedInto = new Map<string, string>();
  const absorbed = new Map<string, string[]>();
  /** Of those, the rows the turn itself reached (2026-10-15): a use of the chapter credits these. */
  const reachedFold = new Map<string, string[]>();
  /** Each folded row's own match (cue less stamp, plus meaning), judged once every fold is in. */
  const ownMatch = new Map<string, number>();
  if (copyOf.size > 0) {
    const byId = new Map(scored.map((c) => [c.id, c]));
    const gone = new Set<string>();
    for (const [copyId, chapterId] of copyOf) {
      const copy = byId.get(copyId);
      const chapter = byId.get(chapterId);
      if (copy === undefined || chapter === undefined) continue;
      const cue = Math.max(chapter.cue, copy.cue);
      const temporal = Math.max(chapter.temporal, copy.temporal);
      const pairShare = Math.max(pairScore.get(chapterId) ?? 0, pairScore.get(copyId) ?? 0);
      if (pairShare > 0) pairScore.set(chapterId, pairShare);
      const semantic = Math.max(chapter.semantic, copy.semantic);
      const arrival = cue + semantic > 0 ? t.ARRIVAL_WEIGHT * chapter.strength : 0;
      const activation = cue + semantic + arrival;
      const feeling = Math.max(chapter.feeling, copy.feeling);
      const stamp = copy.cue >= chapter.cue ? copy.stamp : chapter.stamp;
      const sal = Math.max(chapter.sal, copy.sal);
      byId.set(chapterId, { ...chapter, cue, temporal, semantic, arrival, activation, sal, cutKey: salienceRank(activation, sal, t), feeling, stamp });
      collapsedInto.set(copyId, chapterId);
      absorbed.set(chapterId, [...(absorbed.get(chapterId) ?? []), copyId]);
      ownMatch.set(copyId, copy.cue - copy.stamp + copy.semantic);
      // The pair's place in the feeling lane's order is the better half's.
      const rank = Math.min(feelingRank.get(chapterId) ?? Number.POSITIVE_INFINITY, feelingRank.get(copyId) ?? Number.POSITIVE_INFINITY);
      if (Number.isFinite(rank)) feelingRank.set(chapterId, rank);
      matchCount.set(chapterId, Math.max(matchCount.get(chapterId) ?? 0, matchCount.get(copyId) ?? 0));
      if (unambiguousMatch.has(copyId)) unambiguousMatch.add(chapterId);
      gone.add(copyId);
      collapsed += 1;
    }
    // WHICH FOLDED ROWS EARN THE CHAPTER'S USE, judged after every fold, so
    // against the pair's FINAL match (review of #504's fix): a row carried a
    // real share of it — at least half, by words and meaning — not the faint
    // likeness every chapter of a long session has to a turn about another.
    // Judged inside the loop, the bar was the match merged SO FAR, and a weak
    // summary iterated before a strong sibling passed it.
    for (const [chapterId, rows] of foldCredited(absorbed, ownMatch, (chapterId) => {
      const merged = byId.get(chapterId);
      return merged === undefined ? null : merged.cue - merged.stamp + merged.semantic;
    })) reachedFold.set(chapterId, rows);
    scored = scored.filter((c) => !gone.has(c.id)).map((c) => byId.get(c.id) ?? c);
  }
  // SALIENCE BEFORE THE CUT (2026-09-28). The gate lowers a salient candidate's
  // relative bar and raises a dull one's (`gate.ts#modulate`), but it can only
  // do that for candidates that reach it — and the cut to `maxCandidates` used
  // to rank on activation alone, so a salient memory ranked 25th never met the
  // bar that would have let it in. The cut now ranks by what the gate will ask
  // of it: activation over the gate's own salience factor. Mood's lift is NOT
  // in this key — it needs the feelings read, which stays after the cut (below);
  // the turn-gated emotional dimension is.
  //
  // Only where the gate WILL modulate: the relative regime. On a cold-start
  // store, or a turn too thin for a background (`gate.ts#background`), the bar
  // is absolute and salience never lowers it — ranking by salience there would
  // let a quieter memory displace the one the absolute bar would admit, and
  // cold start is stricter, not looser. The regime test mirrors
  // `gate.ts#background`: the gate's sample is the kept candidates with
  // `cue + semantic > 0` (at most `maxCandidates` of them), and a sample with
  // no spread (sd 0) is thin too. Estimated here on the cued candidates an
  // activation-ranked cut would keep.
  //
  // LIVED FIRST IN THE CUT TOO (S1 review): a starter memory (`toldSeen`)
  // ranks after every lived candidate, so on a cold-start store's three slots
  // it never takes a lived match's place before the gate's own lived-first
  // order could see it; and it is outside the sample, as in the gate.
  const toldLast = (a: Scored, b: Scored): number => (toldSeen.has(a.id) ? 1 : 0) - (toldSeen.has(b.id) ? 1 : 0);
  const rankForCut = (list: Scored[]): void => {
    const sample = list
      .filter((c) => !toldSeen.has(c.id) && c.cue - c.stamp + c.semantic > 0)
      .map((c) => c.activation - c.stamp - primeOf(c))
      .sort((x, y) => y - x)
      .slice(0, input.maxCandidates);
    const relative = (input.livedSize ?? storeSize) >= t.COLD_START_MIN_STORE && sample.length >= t.MIN_BACKGROUND_SAMPLE && spreadOf(sample) > 0;
    // The rank leaves the stamps out (review of #293, R1): a nomination must
    // never take a text row's place in the cut, or the gate's background —
    // sampled from what the cut kept — moves. Every row with a stamp is
    // appended after the cut instead (below).
    const key = (c: Scored): number => (c.stamp > 0 ? salienceRank(c.activation - c.stamp, c.sal, t) : c.cutKey);
    list.sort((a, b) =>
      toldLast(a, b) ||
      (relative
        ? key(b) - key(a) || b.activation - b.stamp - (a.activation - a.stamp) || (a.id < b.id ? -1 : 1)
        : b.activation - b.stamp - (a.activation - a.stamp) || (a.id < b.id ? -1 : 1)),
    );
  };
  rankForCut(scored);
  // Assembled, scored, folded and ranked (LT2).
  input.clock?.lap("rank");

  // ── the hop channel (SEAMS item L) ──────────────────────────────────────
  // The SEEDS are the strongest candidates the CONVERSATION reached — words
  // AND meaning (2026-09-28: a semantic hit is as much "what this turn is
  // about" as a cued one) — ranked the way the cut ranks, the top
  // `SPREAD_SEEDS` of them, each with its own activation. Not the whole union:
  // on a big store the union is ~1,000 ids, most of them one weak word away
  // from the turn, and seeding from all of it spread their neighbourhoods
  // instead of the turn's.
  //
  // A seed receives no contribution of its own — a round trip a→b→a would
  // hand a memory its own activation back as new evidence (associate NOTES
  // §6). So what the graph adds goes to two places: a candidate that is NOT a
  // seed (ranked past `SPREAD_SEEDS`; the contribution may lift it into the
  // cut), and a memory that is not a candidate at all (`linkOnly` — a possible
  // quiet pointer, below). Inside the seeds, links do not reorder: that is the
  // conversation's to decide.
  const linkOnlyScore = new Map<string, number>();
  /** Who passed each link-only memory what (`Contribution.from`), for the anchor. */
  const linkOnlyFrom = new Map<string, Readonly<Record<string, number>>>();
  let strongestSeed = 0;
  let hopsCapped = 0;
  let spreadRun: Omit<SpreadStats, "landed" | "pointerCandidates" | "hopsCapped"> | null = null;
  // The cut as it stands BEFORE the hops (2026-10-11): what a hop then lifts
  // into it is marked, so the turn's record can say a link changed what was shown.
  const preHop =
    input.spread === undefined
      ? new Set<string>()
      : new Set(scored.filter((c) => c.cue - c.stamp + c.semantic > 0).slice(0, input.maxCandidates).map((c) => c.id));
  if (input.spread !== undefined && scored.length > 0) {
    const seeds = scored
      .filter((c) => c.cue - c.stamp + c.semantic > 0)
      .slice(0, t.SPREAD_SEEDS)
      .flatMap((c) => [c.id, ...(absorbed.get(c.id) ?? [])].map((id) => ({ id, activation: c.activation })));
    const seedIds = new Set(seeds.map((s) => s.id));
    for (const s of seeds) strongestSeed = Math.max(strongestSeed, s.activation);
    const out = input.spread(seeds, input.day);
    const hopScore = new Map<string, number>();
    for (const c of out.contributions) {
      // A folded copy's share is its chapter's (the pair is one result).
      const to = collapsedInto.get(c.id) ?? c.id;
      if (!(c.activation > 0) || seedIds.has(to)) continue;
      // A candidate is modulated; anything else is link-only. Whether a
      // link-only memory is SHOWN is decided below, after the cut — it has to
      // be live, above the threshold, and among the few.
      if (ids.has(c.id)) hopScore.set(to, (hopScore.get(to) ?? 0) + c.activation);
      else {
        linkOnlyScore.set(c.id, (linkOnlyScore.get(c.id) ?? 0) + c.activation);
        if (c.from !== undefined) {
          const from: Record<string, number> = {};
          for (const [id, a] of Object.entries(c.from)) {
            const k = collapsedInto.get(id) ?? id;
            from[k] = (from[k] ?? 0) + a;
          }
          linkOnlyFrom.set(c.id, from);
        }
      }
    }
    if (hopScore.size > 0) {
      scored = scored.map((c) => {
        const raw = c.cue + c.semantic > 0 ? hopScore.get(c.id) ?? 0 : 0;
        if (raw === 0) return c;
        // THE CEILING (2026-09-28, association build 2): "links suggest, they
        // don't take over", as arithmetic. Contributions sum over every path,
        // so a memory many seeds point at could gather a hop score out of
        // proportion to its own evidence; it is capped at `HOP_CEILING` times
        // what the conversation gave it (cue + semantic), and every cap is
        // counted (`hopsCapped`).
        const ceiling = t.HOP_CEILING * (c.cue + c.semantic);
        const hops = Math.min(raw, ceiling);
        if (raw > ceiling) hopsCapped += 1;
        const activation = c.activation + hops;
        return { ...c, hops, activation, cutKey: salienceRank(activation, c.sal, t) };
      });
      rankForCut(scored);
    }
    spreadRun = {
      seeds: seeds.length,
      expanded: typeof out.expanded === "number" ? out.expanded : null,
      stop: typeof out.stop === "string" ? out.stop : null,
      depth: typeof out.depth === "number" ? out.depth : null,
      computed: out.contributions.length,
      ...(typeof out.waiting === "number" ? { waiting: out.waiting } : {}),
      linkOnly: linkOnlyScore.size,
    };
  }

  // The link walk and its re-rank (LT2).
  input.clock?.lap("spread");

  // ── context priming (an experiment, 2026-10-19; `prime.ts`) ────────────
  // A head start for what the session is doing, added like a hop — after the
  // hops, before the cut, so it can lift a memory INTO the cut — and only to a
  // candidate this turn's words or meaning reached (`cue + semantic > 0`
  // without stamps): priming never mints a candidate. Never to the echo set.
  // Two channels. LINK: `PRIME_LINK_UNITS` cue units per unit of source weight
  // × decayed edge (a folded copy's links are its chapter's). TRAIN: the train
  // of thought's cosine with the candidate's stored vector, on the in-line
  // semantic floor and weight of this store's embedder, at
  // `PRIME_TRAIN_SHARE` of what the turn's own meaning would give, × how much
  // the train holds (`trainWeight`); only the first `PRIME_TRAIN_POOL` in the
  // cut's order are read (a vector each). CENTRED on those candidates (review,
  // 2026-10-19, an experiment — `PRIME_TRAIN_CENTRE`): the cosine to beat is
  // their mean when that is above the floor, so on a steady topic, where every
  // candidate is a little near the train, only the ones nearer than their
  // peers in the cut get a head start — priming picks winners, it does not
  // lift everyone. A lone candidate has no peers to beat and gets none. The sum is
  // capped at `PRIME_CEILING` × the candidate's own cue + semantic.
  let primeRun: { capped: number; trainScored: number; trainCentre: number | null } | null = null;
  const prePrime = new Set<string>();
  if (input.prime !== undefined && scored.length > 0) {
    const pr = input.prime;
    const reached = (c: Scored): boolean => c.cue - c.stamp + c.semantic > 0;
    for (const c of scored.filter(reached).slice(0, input.maxCandidates)) prePrime.add(c.id);
    const trainTuning = semanticTuning(t, identity, "inline");
    const trainScore = new Map<string, number>();
    let trainScored = 0;
    let trainCentre: number | null = null;
    if (pr.train !== null && t.PRIME_TRAIN_SHARE > 0 && pr.trainWeight > 0) {
      // Pass 1: each scored candidate's cosine with the train. The mean is
      // taken over the cut as it stands before priming (the peers a primed
      // memory must beat to take a place), not the whole pool, whose weak
      // tail would pull it down until nearly the whole cut cleared it. The
      // echo set is left out of the mean as it is out of the head start: the
      // session's own writes sit nearest its train and would raise the bar.
      const cosines: { id: string; cos: number }[] = [];
      let peerSum = 0;
      let peers = 0;
      for (const c of scored.filter(reached).slice(0, t.PRIME_TRAIN_POOL)) {
        if (pr.exclude.has(c.id)) continue;
        const v = store.vectorOf(c.id);
        if (v === null) continue;
        const cos = cosine(pr.train, v);
        cosines.push({ id: c.id, cos });
        if (prePrime.has(c.id)) {
          peerSum += cos;
          peers += 1;
        }
      }
      trainScored = cosines.length;
      // Pass 2: the head start, above the higher of the floor and the mean.
      const floor = trainTuning.floor;
      const mean = peers === 0 ? floor : peerSum / peers;
      const bar = t.PRIME_TRAIN_CENTRE > 0 ? Math.max(floor, mean) : floor;
      if (cosines.length > 0) trainCentre = bar;
      for (const { id, cos } of cosines) {
        if (!(cos > bar)) continue;
        const scaled = bar >= 1 ? cos : (cos - bar) / (1 - bar);
        trainScore.set(id, t.PRIME_TRAIN_SHARE * pr.trainWeight * trainTuning.weight * scaled);
      }
    }
    let capped = 0;
    const linkUnit = t.PRIME_LINK_UNITS * cueUnit;
    scored = scored.map((c) => {
      if (!reached(c) || pr.exclude.has(c.id)) return c;
      let linkW = 0;
      let tagW = 0;
      let top: { id: string; weight: number } | null = null;
      const from = new Set<PrimeSourceKind>();
      for (const id of [c.id, ...(absorbed.get(c.id) ?? [])]) {
        const l = pr.link.get(id);
        if (l === undefined) continue;
        linkW += l.weight;
        tagW += l.tag ?? 0;
        if (l.top !== undefined && (top === null || l.top.weight > top.weight)) top = l.top;
        for (const k of l.from) from.add(k);
      }
      const link = linkW * linkUnit;
      const train = trainScore.get(c.id) ?? 0;
      const raw = link + train;
      if (!(raw > 0)) return c;
      const ceiling = t.PRIME_CEILING * (c.cue - c.stamp + c.semantic);
      const scale = raw > ceiling ? ceiling / raw : 1;
      if (raw > ceiling) capped += 1;
      const prime: CandidatePrime = {
        link: link * scale,
        train: train * scale,
        from: [...from].sort(),
        ...(tagW > 0 ? { tag: tagW * linkUnit * scale } : {}),
        ...(top === null || !(link > 0) ? {} : { top: top.id }),
      };
      const activation = c.activation + prime.link + prime.train;
      return { ...c, activation, cutKey: salienceRank(activation, c.sal, t), prime };
    });
    rankForCut(scored);
    primeRun = { capped, trainScored, trainCentre };
  }

  input.clock?.lap("prime");

  // THE CUT IS THE WORDS' AND MEANING'S (review of #293, R1). It is taken over
  // the rows those reached, ranked without their stamps, so it keeps exactly
  // what it keeps with no feeling lane at all; then every row a stamp brought
  // cue to is appended, as quiet pointers are added after it — bounded by
  // `FEELING_CANDIDATES_MAX`, and absent on every turn that did not ask about
  // feeling.
  const top = scored.filter((c) => c.cue - c.stamp + c.semantic > 0).slice(0, input.maxCandidates);
  const topIds = new Set(top.map((c) => c.id));
  const kept = [...top, ...scored.filter((c) => c.stamp > 0 && !topIds.has(c.id))];
  const dropped = scored.length - kept.length;
  const journal = { pool: scored.filter((c) => journalIds.has(c.id)).length, kept: kept.filter((c) => journalIds.has(c.id)).length, of: kept.length };
  // MOOD (recall G18): one batched read, and only when someone has a mood — and only
  // for CUED candidates. An uncued candidate is dark at hard gate (a) before
  // salience is ever read, so it is not even asked (the guarantee is the gate's;
  // this just declines to do work the gate would throw away).
  const mood = input.mood ?? NO_MOOD;
  const feelingsById = hasMood(mood)
    ? store.feelingsOn(kept.filter((c) => c.cue + c.semantic > 0).flatMap((c) => [c.id, ...(absorbed.get(c.id) ?? [])]))
    : new Map<string, never[]>();
  const candidates: Candidate[] = [];
  for (const c of kept) {
    const { id, physics, cue, temporal, semantic, arrival, hops, activation } = c;
    const lift =
      cue + semantic > 0
        ? Math.max(...[id, ...(absorbed.get(id) ?? [])].map((x) => moodLift(feelingsById.get(x), mood, input.day, t)))
        : 0;
    // The turn-gated salience scored above — for a folded pair, the higher half's.
    const gated = c.sal;
    // `readProse` is `read().doc`, so taking the whole read costs nothing.
    const stored = store.read(id);
    const doc = stored.doc;
    candidates.push({
      id,
      kind: physics.kind,
      doc,
      physics,
      strength: c.strength,
      // The mood lift rides salience only: it can lower this candidate's
      // relative bar, never raise its activation or admit it uncued.
      sal: Math.min(1, gated + lift),
      mood: Math.min(1, gated + lift) - gated,
      cue,
      temporal,
      semantic,
      arrival,
      ...((pairScore.get(id) ?? 0) > 0 ? { pair: Math.min(pairScore.get(id) ?? 0, cue) } : {}),
      hops,
      activation,
      // Hops are in NEITHER half (2026-09-28): they can raise a candidate's
      // standing, can never buy it the loud tier, and can no longer REVOKE it
      // either — with hops in the denominator, a neighbour's activation could
      // push a well-cued memory under `MIN_CUE_FRACTION` and footnote it.
      cueFraction: cue + semantic + arrival > 0 ? (cue + semantic) / (cue + semantic + arrival) : 0,
      matched: matchCount.get(id) ?? 0,
      // A temporal cue is id-addressed: no handle is involved, so nothing about
      // it is ambiguous, and an unambiguous cue trains. Without this clause a
      // temporal-only surface would be refused as "ambiguous-handle-trains-
      // nothing" — a true refusal under a false name (scar §2.4). A stamp is
      // id-addressed the same way (the feeling lane).
      trains: unambiguousMatch.has(id) || semantic > 0 || temporal > 0 || c.feeling > 0,
      // §12 G5: temporal ALONE reaches the footnote tier at most.
      maxTier: temporal > 0 && cue - temporal <= 0 && semantic <= 0 ? "footnoted" : "surfaced",
      ...(toldSeen.has(id) ? { told: true as const } : {}),
      ...(c.feeling > 0 ? { feeling: c.feeling } : {}),
      ...(c.stamp > 0 ? { stamp: c.stamp } : {}),
      ...(topIds.has(id) ? {} : { pastCut: true as const }),
      ...(hops > 0 && topIds.has(id) && !preHop.has(id) ? { lifted: true as const } : {}),
      ...(c.prime === undefined || !topIds.has(id)
        ? {}
        : { prime: primeRun !== null && !prePrime.has(id) ? { ...c.prime, cut: true as const } : c.prime }),
    });
  }

  // The cut, the mood read and the kept candidates' prose (LT2).
  input.clock?.lap("read");

  // ── quiet pointers: pattern completion, held to a few (2026-09-28) ──────
  // A memory the words and the meaning did not reach, that the graph did. It
  // is handed to the gate as a possible footnote-tier pointer when it is live,
  // recallable memory and the activation that arrived is at least
  // `LINK_POINTER_MIN_FRACTION` of the strongest seed's — the first cut, and
  // every one of those goes to the gate. The gate decides which are SHOWN: only
  // one a memory the turn shows passed enough to (the anchor, `gate.ts`), then
  // dedup, inhibition, `LINK_POINTERS_MAX`. What the threshold
  // left out is counted on the turn's record (`linkOnly` against
  // `pointerCandidates`), never cut silently.
  const threshold = strongestSeed * t.LINK_POINTER_MIN_FRACTION;
  const pool = [...linkOnlyScore]
    .filter(([, a]) => a >= threshold)
    .sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1));
  let pointerCandidates = 0;
  // A pointer never re-opens a pair the collapse above closed: a copy whose
  // chapter is a candidate, or a chapter whose copy is, is the same result.
  const keptIds = new Set(kept.map((c) => c.id));
  const chaptersKept = new Set(kept.map((c) => copyOf.get(c.id)).filter((x): x is string => x !== undefined));
  // No ceiling of its own (review of #281, finding 4): the gate ranks and
  // admits a pointer by what its SHOWN anchors passed it, never by this
  // number, so a cap here would bind nothing. Its activation is what arrived.
  for (const [id, arrived] of pool) {
    const row = recallable(id);
    if (row === undefined) continue;
    const chapter = journalCopyOf(row);
    if ((chapter !== null && keptIds.has(chapter)) || chaptersKept.has(id)) continue;
    pointerCandidates += 1;
    const physics = rowToPhysics(row);
    const stored = store.read(id);
    candidates.push({
      id,
      kind: physics.kind,
      doc: stored.doc,
      physics,
      strength: strength(physics, input.day),
      // No mood lift: mood modulates what the conversation reached, and this
      // is not that (recall G18).
      sal: gatedSal(physics, input.selfFelt),
      mood: 0,
      cue: 0,
      temporal: 0,
      semantic: 0,
      arrival: 0,
      hops: arrived,
      activation: arrived,
      cueFraction: 0,
      matched: 0,
      // A link is an id, not an ambiguous handle: an expansion of a pointer is
      // a use like any other, and it is what confirms the link.
      trains: true,
      maxTier: "footnoted",
      ...(toldSeen.has(id) ? { told: true as const } : {}),
      linkOnly: true,
      linkedFrom: linkOnlyFrom.get(id) ?? {},
    });
  }

  /**
   * ITEM 3 of lane 6 (2026-10-01): on a RANKED question about feeling, the
   * candidates the stamps did not nominate and that NO TOPIC WORD reached —
   * only the question's feeling words (`isFeelingFrameWord`: feel-words,
   * feeling words, "most"/"strongly"), or only its meaning. A memory ABOUT the
   * feeling system (the wheel, the cores, emotion research) is full of
   * feeling words and has no stamp; `deliberate.ts` answers these below every
   * stamped nomination. A memory a topic word reached ("how did I feel after
   * HAN asked…") or the calendar reached keeps its place.
   */
  function noTopicOf(list: readonly Candidate[], stored: ReadonlySet<string>, proper: ReadonlySet<string>): Set<string> {
    const topic = cues.filter((c) => c.weight > 0 && !isFeelingFrameWord(c.token, stored, proper)).map((c) => postings.get(c.token));
    const out = new Set<string>();
    for (const c of list) {
      if (c.feeling !== undefined || c.linkOnly === true || c.temporal > 0) continue;
      const reached = [c.id, ...(absorbed.get(c.id) ?? [])].some((id) => topic.some((byDoc) => byDoc?.has(id) === true));
      if (!reached) out.add(c.id);
    }
    return out;
  }

  return {
    cues,
    candidates,
    storeSize,
    skipped,
    semanticDegraded,
    capped,
    unfetched,
    semantic: ranked === null ? null : { identity, path, floor: tuning.floor, weight: tuning.weight },
    // `landed` is counted AFTER the cut: a hop on a candidate the cut left out
    // reached nothing the gate saw.
    spread:
      spreadRun === null
        ? null
        : {
            ...spreadRun,
            landed: kept.filter((c) => c.hops > 0).length,
            lifted: candidates.filter((c) => c.lifted === true).length,
            hopsCapped,
            pointerCandidates,
          },
    dropped,
    collapsed,
    folded: reachedFold,
    belowReach: belowReachCount,
    journalAged: journalAgedCount,
    journal,
    learned: learnedReached.size,
    prime:
      primeRun === null
        ? null
        : {
            primed: candidates.filter((c) => c.prime !== undefined).length,
            cut: candidates.filter((c) => c.prime?.cut === true).length,
            capped: primeRun.capped,
            trainScored: primeRun.trainScored,
            trainCentre: primeRun.trainCentre,
          },
    feeling:
      feelingAsk === null
        ? null
        : {
            ...feelingAsk,
            strengths: new Map(candidates.filter((c) => c.feeling !== undefined).map((c) => [c.id, c.feeling as number])),
            order: new Map(
              candidates.filter((c) => c.feeling !== undefined).map((c) => [c.id, feelingRank.get(c.id) ?? Number.MAX_SAFE_INTEGER]),
            ),
            noTopic: rankedFrame === null ? new Set<string>() : noTopicOf(candidates, rankedFrame.stored, rankedFrame.proper),
          },
  };
}

/**
 * How much of a folded pair's match a journal row must carry for a use of the
 * chapter to credit it (2026-10-15): half. A chapter's summary that matched the
 * turn earns its chapter's use; its sibling summaries, which merely sit in the
 * same episode, do not. CAL.
 */
export const FOLD_CREDIT_SHARE = 0.5;

/**
 * THE FOLDED ROWS A CHAPTER'S USE CREDITS (2026-10-15): of each chapter's
 * folded rows (`absorbed`, in fold order), those whose own match is at least
 * `FOLD_CREDIT_SHARE` of the pair's FINAL match (`finalMatch`: cue less
 * stamp, plus meaning, after every fold). Judged after the folds, so the
 * order they folded in cannot let a weak row through (review of e6920860).
 * Pure.
 */
export function foldCredited(
  absorbed: ReadonlyMap<string, readonly string[]>,
  own: ReadonlyMap<string, number>,
  finalMatch: (chapterId: string) => number | null,
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [chapterId, rows] of absorbed) {
    const match = finalMatch(chapterId);
    if (match === null) continue;
    const bar = FOLD_CREDIT_SHARE * match;
    const reached = rows.filter((id) => {
      const m = own.get(id) ?? 0;
      return m > 0 && m >= bar;
    });
    if (reached.length > 0) out.set(chapterId, reached);
  }
  return out;
}

/**
 * The chapter a JOURNAL COPY was minted from, or null for any other row — read
 * off box 2's own columns (`source` + `origin_ref`, stamped by
 * `self/index.ts#ingestEpisode`), so the scan pays no prose read for it. The
 * copy's `meta.episodeId` says the same thing one file read later.
 */
export function journalCopyOf(row: { type: string; source: string | null; origin_ref: string | null }): string | null {
  return row.type === "memory" && row.source === "episode" && row.origin_ref !== null && row.origin_ref.length > 0
    ? row.origin_ref
    : null;
}

/** Population standard deviation — the gate's own (`gate.ts#background`). */
function spreadOf(xs: readonly number[]): number {
  if (xs.length === 0) return 0;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((acc, x) => acc + (x - mean) * (x - mean), 0) / xs.length);
}

/**
 * The cut's rank: activation divided by the factor the gate's relative bar is
 * multiplied by (`gate.ts#modulate`, `1 − SAL_BAR_WEIGHT·(2·sal − 1)`), so the
 * order the cut keeps is the order in which candidates would clear that bar.
 * Guarded so a tunable pushing the factor to zero ranks by activation alone.
 */
export function salienceRank(activation: number, sal: number, t: RecallTunables): number {
  const factor = 1 - t.SAL_BAR_WEIGHT * (2 * sal - 1);
  return factor > 0 ? activation / factor : activation;
}

/**
 * The identity box 3 records for its vectors, read FRESH from the file at every
 * activation (`Store.rankingIdentity`: one primary-key read) — the tag, when
 * this handle may rank against it; null when it may not (a hold, a newer
 * build's cache, a file now another identity's) or when nothing is recorded.
 * Null means the defaults, and in the refused cases the ranking is empty anyway.
 *
 * Fresh, not the handle's open-time verdict (keyless/recall-tune review MINOR 2):
 * a handle whose open was `deferred` by a lost lock, or one with no identity of
 * its own, still ranks real vectors — and gets the calibration of the model
 * that wrote them.
 */
export function recordedIdentity(store: Store): string | null {
  return store.rankingIdentity();
}

// ── see-also from named ids (PP1, 2026-10-29) ──────────────────────────────
// Here rather than a module of its own: the directory plugin flavor is one file
// under its 512 limit.

/**
 * SEE-ALSO FROM NAMED IDS (2026-10-29, PP1; an experiment, switch
 * `SEE_ALSO_NAMED_IDS`).
 *
 * A memory whose text names another memory's id (`mem_…`) brings that memory
 * along when the turn shows it: one footnote line, labelled `See also:`, after
 * everything the gate admitted. The 10-25 ping/pong miss is the case: the
 * note about the miss names the rule, cue learning wires a turn's words only
 * to what the turn showed, so every "pong" answered from the note trained
 * `ping → note` and the rule never came back on its own. Brought along and
 * used, the rule gets the turn's cue credit like any footnote (the gate
 * record is an ordinary footnote's, `trains` true), so the next bare "ping"
 * reaches it by its own learned pair.
 *
 * Read from the texts of what the turn SHOWS — the loud line and the cued
 * footnotes, never a quiet pointer or another see-also (no chains) — in the
 * order the gate ranked them. Each named id is resolved to the memory that
 * holds now (`headOf`), then held to what the turn could have shown at all
 * (`recallableRow`: not removed, archived, superseded, the self page, a
 * handoff, a card or a belief; not below reach) and to what it would not
 * show again (already shown this turn or this session, written by this
 * session, another project's under `RECALL_BY_PROJECT`, closed by the folder
 * setting, habituated, or a candidate the gate inhibited). One per shown memory, `SEE_ALSO_MAX` a
 * turn. Reads only; the caller records.
 */
/** A memory id anywhere in a text, as the store mints them. */
const NAMED_ID = /\bmem_[0-9a-f]{12,16}\b/g;

/** How many named ids one shown memory's text is read for: bounded reads on a
 *  text that names many. The first that may ride along is the one. */
export const SEE_ALSO_NAMES_READ = 4;

/** Verdicts that mean the turn would not show the memory whatever named it. */
const HELD: ReadonlySet<Verdict> = new Set<Verdict>(["inhibited", "echo-skipped", "project-skipped", "dedup-suppressed"]);

/** The ids a text names, first mention first, each once. */
export function namedIds(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(NAMED_ID)) if (!out.includes(m[0])) out.push(m[0]);
  return out;
}

export interface SeeAlsoInput {
  readonly store: Store;
  readonly day: number;
  /** What the turn shows, ids in render order (loud, then footnotes). */
  readonly shown: readonly string[];
  /** Of `shown`, the ones whose text is read: loud and cued footnotes. */
  readonly namers: readonly string[];
  /** Every candidate of the turn, by id (its doc, its verdict). */
  readonly candidates: ReadonlyMap<string, Candidate>;
  readonly verdicts: readonly CandidateVerdict[];
  /** This session's earlier showings. */
  readonly seen: Readonly<Record<string, unknown>>;
  readonly echo?: ReadonlySet<string>;
  /** Another project's work, when `RECALL_BY_PROJECT` holds it back. */
  readonly elsewhere?: (id: string) => boolean;
  /** Closed by the host's folder setting (FI1): a named id doesn't carry it across. */
  readonly closed?: (id: string) => boolean;
  readonly habituated?: ReadonlyMap<string, number>;
  readonly background: number;
  readonly t: RecallTunables;
}

export interface SeeAlso {
  readonly id: string;
  /** The shown memory whose text named it. */
  readonly by: string;
  readonly doc: ProseDoc;
  /** Its verdict as shown: footnoted, via `see-also`. */
  readonly verdict: CandidateVerdict;
}

/** The memories this turn's shown ones bring along. Never throws: a failure brings none. */
export function seeAlso(input: SeeAlsoInput): SeeAlso[] {
  const { store, t } = input;
  if (!t.SEE_ALSO_NAMED_IDS || !(t.SEE_ALSO_MAX >= 1)) return [];
  const max = Math.floor(t.SEE_ALSO_MAX);
  const out: SeeAlso[] = [];
  try {
    const taken = new Set<string>(input.shown);
    const verdictOf = new Map(input.verdicts.map((v) => [v.id, v]));
    let denied: Set<string> | null = null;
    for (const by of input.namers) {
      if (out.length >= max) break;
      const doc = input.candidates.get(by)?.doc;
      if (doc === undefined) continue;
      const names = namedIds(`${doc.title ?? ""}\n${doc.body}`).filter((id) => id !== by).slice(0, SEE_ALSO_NAMES_READ);
      for (const named of names) {
        const id = headOf(store, named) ?? named;
        if (taken.has(id) || id === by) continue;
        if (input.seen[id] !== undefined || input.echo?.has(id) === true || input.habituated?.has(id) === true) continue;
        if (input.elsewhere?.(id) === true) continue;
        const prior = verdictOf.get(id);
        if (prior !== undefined && HELD.has(prior.verdict)) continue;
        denied ??= new Set(store.deniedIds());
        const row = recallableRow(store, id, { denied, ambient: true, day: input.day, journalDays: t.JOURNAL_FOOTNOTE_DAYS });
        if (row === undefined || typeof row === "string") continue;
        // Last, because it reads the setting's file: only of what it would bring.
        if (input.closed?.(id) === true) continue;
        const cand = input.candidates.get(id);
        const physics = cand?.physics ?? rowToPhysics(row);
        const verdict: CandidateVerdict =
          prior !== undefined
            ? { ...prior, verdict: "footnoted", trains: true, via: "see-also", seeAlso: { by } }
            : {
                id,
                kind: row.kind as Kind,
                verdict: "footnoted",
                activation: 0,
                cue: 0,
                temporal: 0,
                semantic: 0,
                arrival: 0,
                hops: 0,
                cueFraction: 0,
                sal: gatedSal(physics, false),
                strength: strength(physics, input.day),
                // An id is an address, not an ambiguous handle: a use of what
                // it brought is a use like any other, and it trains.
                trains: true,
                bar: input.background,
                via: "see-also",
                seeAlso: { by },
              };
        out.push({ id, by, doc: cand?.doc ?? store.readProse(id), verdict });
        taken.add(id);
        break;
      }
    }
    return out;
  } catch {
    return [];
  }
}
