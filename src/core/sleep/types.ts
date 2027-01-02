/**
 * `sleep/` — the shapes the cycle is made of.
 *
 * Two rules govern everything here:
 *
 *   1. **Every outcome names its reason.** "Did not run", "ran and found nothing",
 *      and "failed" are three different records, never one falsy value
 *      (CONTRACT §5 G6, scar §2.4). A bare count in a report is not a monitor.
 *   2. **Records are content-by-reference.** Ids, counts, kinds, days, verdicts.
 *      Never a body, and — for prune records specifically — never a content hash
 *      either (§5 G8, scar §2.20).
 *
 * The store is typed as a STRUCTURAL interface, not as the concrete `Store` class:
 * sleep uses eleven methods, a test needs to fault-inject one of them, and a
 * narrow seam is the difference between "prove the guarantee" and "fight the
 * class". The real `Store` satisfies it structurally, unchanged.
 */

import { SELF_PAGE_ROLE_SPELLED, isChapterSummary } from "../store/operational.js";
import type { Band, Kind, MemoryPhysics } from "../types.js";
import type { InterferedRecord } from "./interfere.js";
import type { SameLinkRecord } from "./links.js";
import type { ClosedRecord } from "./close.js";
import type {
  EventLogCensus,
  EventPruneReport,
  MemoryRow,
  PruneReport as VersionPruneReport,
  ProseType,
  StoredMemory,
  VersionRow,
} from "../store/index.js";
import type {
  PromotionCrossing,
  PromotionReason,
  PruneRecord,
  PruneReason,
  SymmetryCheck,
} from "../physics/index.js";

// ---------------------------------------------------------------------------
// The store seam
// ---------------------------------------------------------------------------

/**
 * Exactly what the cycle needs from `store/`, and nothing else. Note what is
 * ABSENT and cannot be added: there is no delete, no unlink, no remove. The
 * floor prune is archival because there is no other verb to reach for.
 */
export interface SleepStore {
  readonly dir: string;
  readonly observer: boolean;

  // reads
  livedDay(): number;
  getMeta(key: string): string | undefined;
  list(filter?: {
    type?: ProseType;
    kind?: Kind;
    band?: Band;
    archived?: boolean;
    /** Born on or after this lived day (`birth_day`). A store that ignores it lists more; callers still check the row. */
    bornFromDay?: number;
  }): string[];
  row(id: string): MemoryRow | undefined;
  read(id: string): StoredMemory;
  /** v9: one memory's counted returns, OPTIONAL — a promotion's record names
   *  their sources where the port has it. */
  returnsOf?(id: string): readonly { source: string; day?: number; session?: string | null; at?: number }[];
  /**
   * The standing pairs that name these memories (v10, `core/reconsolidation.ts`),
   * OPTIONAL: the core's recurrence lane walks a memory's SLOT along them
   * (2026-10-11). Absent: a memory's slot is itself.
   */
  contradictionsOf?(ids: readonly string[]): Map<string, readonly { a: string; b: string; state: string; how: string | null; source: string; over: string | null; holds?: string | null; created_at?: number }[]>;
  versions(id: string): VersionRow[];
  deniedIds(): string[];
  /** Every id a person's card lists as a fact (`Store#onCardIds`). Optional: a store with no cards has none. */
  onCardIds?(): ReadonlySet<string>;
  /** Sync is on, or was (`Store#hasSynced`). Optional: a store without it is alone. */
  hasSynced?(): boolean;

  /**
   * The turn-down (2026-10-10, review 13 C2), OPTIONAL so this port stays
   * satisfiable by any store-shaped object: the live rows whose next-change day
   * has come or is unknown, and the days written back. A port without them is
   * walked whole every lived day, as before.
   */
  turnDownDue?(day: number): string[];
  /** Rows born on lived day `day`, by kind, chapters left out — the census's one grouped read (optional). */
  bornOn?(day: number): { kind: Kind; n: number }[];
  setNextChangeDays?(rows: readonly { id: string; day: number }[]): void;
  clearNextChangeDays?(): void;

  // writes
  advanceClock(date: string): number;
  setMeta(key: string, value: string): void;
  /**
   * One meta row read, changed and written in ONE transaction (`Store#updateMeta`),
   * OPTIONAL: the cycle's lease is taken through it (`lease.ts`, 2026-10-21). A
   * port without it runs its cycle unleased, and says so in the ring.
   */
  updateMeta?(key: string, fn: (current: string | undefined) => string | null | undefined): string | null | undefined;
  /** The store's clock, ms (OPTIONAL; the lease falls back to `Date.now()`). */
  now?(): number;
  archive(id: string, reason: string): void;
  updatePhysics(id: string, patch: Partial<MemoryPhysics>): void;
  setBand(id: string, band: Band, day: number): void;
  pruneSupersededVersions(): VersionPruneReport;
  /**
   * Recall's per-session gate rows past the store's window (SEAMS item B),
   * OPTIONAL like the log below: a port without `gate_session` has none to
   * sweep. Called inside the `versions` phase, beside the version prune and on
   * its clock (2026-11-03; nothing on a live path called it from 10-13 to then).
   */
  pruneGateSessions?(): VersionPruneReport;
  /**
   * The durable event log (SEAMS item K), OPTIONAL so this port stays satisfiable
   * by any store-shaped object. Where it exists, each prune / promotion / merge
   * record is appended beside its meta row, which is what makes the three
   * queryable (INTERFACE-GAPS.md §3) without disturbing §5 G8's ordering: the
   * meta row is still written FIRST and still gates the move.
   *
   * `dedupKey` carries the same per-id record key, so a replayed day appends
   * nothing a second time (§5 G3) — the log is append-only and idempotent at once.
   */
  appendEvent?(input: {
    name: string;
    day: number;
    ref?: string | null;
    dedupKey?: string | null;
    payload?: Record<string, unknown> | null;
  }): number;
  /**
   * READING that same log, OPTIONAL for the same reason. The symmetry counter
   * (physics guarantee 12) is a question about the WHOLE history, not about one
   * cycle: `SYMMETRY_MIN_SAMPLE` is 20 moves, and a quiet day produces a
   * handful. So the verdict is recomputed at every cycle end from the durable
   * band-transition rows rather than from a counter somebody has to remember to
   * increment — the log is the counter. A port without it gets no verdict and
   * says so, which is `never-asked`, not health.
   */
  eventLog?(filter?: {
    name?: string;
    ref?: string;
    sinceDay?: number;
    limit?: number;
  }): { name: string; day: number; ref: string | null; payload: string | null }[];
  /**
   * Box 3's ranking table (SEAMS item J), OPTIONAL for the same reason as
   * `appendEvent`. Where the port provides it, the decay tick materializes
   * strength/band THROUGH THE STORE instead of into `strength-cache.ts`'s side
   * file — which is what gave box 3 two owners and one rebuild story
   * (INTERFACE-GAPS.md §1). `rebuildCache()` drops the table with the rest.
   */
  setRanking?(rows: readonly { id: string; strength: number; band: Band; day: number }[]): void;
  rankingAll?(): Map<string, { id: string; strength: number; band: Band; day: number }>;
  /**
   * SWEEPING that same log, OPTIONAL for the same reason as `appendEvent`: a
   * port with no durable log has nothing to sweep, and the `log` phase says so
   * by name (`no-durable-event-log`) rather than pretending it ran. `limit` is
   * the cycle's per-pass cap, oldest rows first; latched rows (`dedupKey`) are
   * the store's to keep at any age, not this module's to ask for. The census is
   * the READ half: an observer's report and the kept-by-kind count come from it,
   * and it never crosses the write seam.
   */
  pruneEvents?(opts?: { limit?: number }): EventPruneReport;
  /** FD1 step 2: recall turns past the per-turn rows' short window, deleted; the count. */
  pruneRecallTurns?(): number;
  eventLogCensus?(): EventLogCensus;
  /**
   * The CORE's history (schema v8, 2026-09-26), OPTIONAL like the log. Where
   * the port has it, a promotion is also written here with its lane, and an
   * owner's demotion read from here keeps the lanes from re-promoting the
   * memory; a port without it demotes nothing and records the crossing in the
   * meta row and the event log only.
   */
  appendCoreEvent?(input: {
    memoryId: string;
    action: "promoted" | "demoted" | "nominated" | "reconsidering" | "reaffirmed";
    day: number;
    lane?: string | null;
    reason?: string | null;
    dreamId?: string | null;
    actor?: string | null;
  }): number;
  coreDemoted?(id: string): boolean;
  /** A core memory's latest promotion, demotion, flag or reaffirmation (2026-10-11), OPTIONAL like the rest of the core's history. */
  coreStanding?(id: string): { readonly action: string; readonly day: number; readonly reason: string | null; readonly actor: string | null } | undefined;
  /** A memory's core history, newest first, OPTIONAL: whether a keep still stands reads it (2026-10-11). */
  coreEvents?(filter: { memoryId?: string; limit?: number }): readonly { readonly action: string; readonly actor: string | null }[];
  /** A memory's feelings — whose, the word and its core, its strength and who
   *  recorded it are all this port reads (the recognition lane, wheel v2; the
   *  fast lane's "strongly felt", 2026-10-10). Absent: no
   *  feeling counts. */
  feelingsFor?(id: string): readonly {
    readonly whose: string;
    /** The core it was stored under: the word's default strength is read
     *  under it (`consolidate.ts#feelingIsStrong`, 2026-10-10). */
    readonly core: string;
    readonly emotion: string;
    readonly other_word: string | null;
    readonly strength: number;
    readonly source: string | null;
    /** When it was recorded (MW1: the latest recording is what "strongly felt" reads). Absent: one moment. */
    readonly created_at?: number;
  }[];
}

// ---------------------------------------------------------------------------
// Phases
// ---------------------------------------------------------------------------

/**
 * Phase order is BEHAVIOR, not implementation (CONTRACT §3 G5). The three
 * consequences that must survive, in this list's own terms:
 *
 *   - `decay` runs after the boundary's own writes — the cycle is spawned at a
 *     session end, so a same-lived-day reinforcement is already persisted when
 *     the strength cache is materialized.
 *   - revision-dependent work (`prune`, `dedup`, `versions`) runs after
 *     `consolidate`, so it sees this boundary's own supersedes and promotions.
 *   - `fade` runs right after `prune`, so a card whose last beliefs were
 *     pruned tonight is free to fade tonight (its floors permitting).
 *   - `births` runs right after `fade` (2026-10-11): a name whose card faded
 *     tonight is a faded card's name, so the tally leaves it to come back the
 *     way a faded card does — when a new memory names it.
 *   - `tags` runs right after `births` (2026-10-21, wave 2 lane B): a card
 *     born tonight lends its name as a tag tonight. The topic births are part
 *     of `births` and read the merges this phase left, a night later.
 *   - `briefing` is the cycle's final CONTENT write. `log` runs after it and
 *     writes no content: it deletes telemetry rows past the retention window
 *     (§5 G16), and it is last so "what the cycle forgot" and "what the log
 *     dropped" are two reports, never one budget doing half of each
 *     (NOTES.md §13).
 */
export const PHASES = [
  "clock",
  "decay",
  "consolidate",
  "prune",
  "fade",
  "births",
  "tags",
  "interfere",
  "close",
  "dedup",
  "links",
  "versions",
  "briefing",
  "log",
] as const;

export type Phase = (typeof PHASES)[number];

/** Three outcomes that a boolean cannot tell apart, plus the failure arm. */
export type PhaseStatus = "ran" | "ran-nothing-found" | "did-not-run" | "failed";

export type PhaseReason =
  | "completed"
  | "nothing-to-do"
  | "already-done-today"
  | "not-due-this-cadence"
  | "observer-report"
  | "no-render-fn"
  | "no-fade-fn"
  | "no-births-fn"
  | "no-tags-fn"
  | "no-interfere-fn"
  | "no-close-fn"
  | "no-links-fn"
  | "no-durable-event-log"
  | "failed";

export interface PhaseReport {
  readonly phase: Phase;
  readonly status: PhaseStatus;
  /** Always present. A phase that reports no reason is a phase nobody can debug. */
  readonly reason: PhaseReason;
  /** How many items the phase looked at. */
  readonly examined: number;
  /**
   * How many items it acted on. Under observer this is the count it WOULD have
   * acted on — `status` stays `did-not-run` so the two can never be confused.
   */
  readonly changed: number;
  /** Skips, categorized. Each category is its own number (§3, v1 §11 G5). */
  readonly skipped: Readonly<Record<string, number>>;
  /** The work budget this phase was given. */
  readonly budget: number;
  /** True when the budget stopped the phase before its candidates ran out. */
  readonly budgetExhausted: boolean;
  /**
   * Items left undone because the budget ran out. A BUDGET IS NOT A DEBT
   * (§3, v1 §5 G4): this number is reported, and it is never carried forward as
   * arrears — the marker still advances, and tomorrow starts fresh.
   */
  readonly skippedForBudget: number;
  /**
   * Rows whose canonical column this phase reconciled with the arithmetic —
   * present on the decay phase (U8) and absent everywhere else. It is counted
   * into `changed` (a reconciled row IS a row the phase acted on) and reported
   * separately, because "869 rows the table had wrong" and "869 rows that
   * crossed a band" are different facts (scar §2.4).
   */
  readonly reconciled?: number;
  /**
   * The superseded versions this phase let go — present on the `versions`
   * phase when it ran under apply, absent everywhere else. The same number as
   * its `examined` and `changed`, named so a durable reader need not know that
   * (#728's check, 2026-11-18).
   */
  readonly versionsPruned?: number;
  /** Recall's gate-row sweep inside the `versions` phase: see `GateSweep`. */
  readonly gate?: GateSweep;
  readonly markerBefore: number;
  readonly markerAfter: number;
  /** Machine-readable failure code. Present only when `status === "failed"`. */
  readonly error?: string;
}

// ---------------------------------------------------------------------------
// Crash injection — how the mid-cycle kill is proven
// ---------------------------------------------------------------------------

export type StepStage = "start" | "item" | "work-done" | "marked";

export interface CycleStep {
  readonly phase: Phase;
  readonly stage: StepStage;
  /** Item index within the phase, for `stage === "item"`. */
  readonly index?: number;
  readonly id?: string;
}

/**
 * The one error class `runCycle` does NOT degrade. Degrade-don't-abort (§5 G6)
 * means a phase failure logs and the cycle continues — but a process kill is not
 * a phase failure, and a test that could not tell them apart would prove nothing
 * about crash resumption. Throwing this from `onStep` simulates the watchdog's
 * hard kill: it propagates out of the cycle untouched, leaving markers exactly
 * where the completed work left them.
 */
export class CycleKilled extends Error {
  readonly phase: Phase;
  readonly stage: StepStage;
  readonly index: number | undefined;

  constructor(step: CycleStep) {
    super(`CYCLE_KILLED ${step.phase}/${step.stage}`);
    this.name = "CycleKilled";
    this.phase = step.phase;
    this.stage = step.stage;
    this.index = step.index;
  }
}

/**
 * WHAT A CYCLE THAT DIES CARRIES OUT WITH IT.
 *
 * Degrade-don't-abort covers a phase that throws; it does not cover a throw from
 * OUTSIDE a phase body — a marker advance, the clock, a hard kill from `onStep`.
 * When one of those escapes there is no `CycleReport`, and a recorder with
 * nothing to read writes a row of zeroes: seven phases that ran, a briefing that
 * trimmed six elements, and a row that says `failed: 0, promoted: 0`. A week
 * later that reads as a quiet clean night. It is the fabricated-zero failure
 * (scar §2.4) arriving through an exception.
 *
 * So the escaping error carries the reports the cycle HAD, plus where the kill
 * landed when the thrower said. The attachment is a symbol property, not a
 * field: the error belongs to whoever threw it, and this must never collide with
 * something they put there themselves.
 */
export interface CyclePartial {
  /** The phases that reached a verdict before the throw, in executed order. */
  readonly phases: readonly PhaseReport[];
  /** Every phase the cycle STARTED, which is one longer when it died mid-phase. */
  readonly order: readonly Phase[];
  /** Where the kill landed, when the error said (`CycleKilled` does). */
  readonly phase?: Phase;
  readonly stage?: StepStage;
}

const CYCLE_PARTIAL = Symbol.for("counterparts.sleep.cyclePartial");

export function attachCyclePartial(err: unknown, partial: CyclePartial): void {
  if (err === null || (typeof err !== "object" && typeof err !== "function")) return;
  try {
    Object.defineProperty(err, CYCLE_PARTIAL, {
      value: partial,
      enumerable: false,
      configurable: true,
    });
  } catch {
    // A frozen error is still an error. Losing the attachment costs detail on
    // one row; throwing here would replace the exception the caller must see.
  }
}

export function cyclePartial(err: unknown): CyclePartial | null {
  if (err === null || (typeof err !== "object" && typeof err !== "function")) return null;
  const v = (err as Record<symbol, unknown>)[CYCLE_PARTIAL];
  return v === undefined ? null : (v as CyclePartial);
}

// ---------------------------------------------------------------------------
// Telemetry
// ---------------------------------------------------------------------------

/** Ids, counts, kinds, days, reasons. Never body text (§5 G8, scar §2.20). */
export interface SleepEvent {
  readonly at: number;
  readonly name: string;
  readonly ref?: string;
  readonly data?: Readonly<Record<string, string | number | boolean | null>>;
}

// ---------------------------------------------------------------------------
// Per-phase records
// ---------------------------------------------------------------------------

/** The §5.3 crossing record, plus the id physics does not carry. */
export interface PromotionRecord extends PromotionCrossing {
  readonly id: string;
  /**
   * v9: the awake-class returns behind it, by source — an organic use
   * (`awake`) or a reflection that cited it (`reflection`). Absent on a
   * record written before v9.
   */
  readonly returnSources?: { readonly awake: number; readonly reflection: number };
  /** v9: every awake-class return it had came from a reflection. */
  readonly reflectionOnly?: boolean;
  /**
   * v9 (review of #256): the fast lane was met only because it reads feelings
   * a reflection recorded later (`CORE_FAST_ACCEPTS_REFLECTED_FEELING` open);
   * with that door closed it would not have crossed tonight.
   */
  readonly feelingRecordedLater?: boolean;
  /**
   * 2026-10-02 (review of #317): with `feelingRecordedLater`, whose later
   * feeling could have carried it — a reflection's, an ordinary session's
   * feeling-now (`awake`), or both. Absent on a record written before, or when
   * the feelings could not be read: then it was a reflection's.
   */
  readonly feelingRecordedLaterBy?: readonly ("reflection" | "awake")[];
}

/** A prune record as persisted: physics' record, plus the id it belongs to. */
export interface PrunedRecord {
  readonly id: string;
  readonly record: PruneRecord;
}

export interface MergeRecord {
  readonly event: "memory.merged";
  readonly day: number;
  readonly candidateId: string;
  readonly originalId: string;
  readonly reason: string;
  readonly usesDelta: number;
  /**
   * What the merge did to the original's physics: `uses-only` (owner ruling
   * 2026-09-14, R1 — a merge is a re-encounter on the record, not engagement,
   * so it never counts a reinforced day and can never promote a memory by
   * itself), or `not-applied` under observer.
   */
  readonly credit: string;
}

/**
 * ONE BAND CROSSING, WITH ITS DIRECTION — guarantee 12's missing input.
 *
 * Before this existed the decay pass reported rows CHANGED and nothing said
 * which way they went, so `physics.symmetryCheck` — the tripwire written
 * because v1 ran 279 up-moves against zero down-moves for three days and
 * nothing fired — was enforced in one place and consumed by nobody. A counter
 * nobody feeds is a tripwire that cannot trip (scar §2.10).
 *
 * `site` says which pass moved it, because the two are different facts: the
 * decay materialization reads a band off the arithmetic, while the identity
 * crossing is an explicit decision with a persisted record.
 */
export interface BandTransition {
  readonly id: string;
  readonly kind: Kind;
  readonly from: Band;
  readonly to: Band;
  readonly direction: "up" | "down";
  readonly site: "decay" | "consolidate";
  readonly day: number;
  /**
   * WHY IT MOVED (2026-10-10, the up-ratchet tripwire): `curve` for a move
   * down (the design); for a move up, `promoted` (into the core), `input` (an
   * input of the curve was written since the last reading — a use, a return,
   * a replay, a feeling, a claim, a fade; store v13's trigger cleared the
   * row's next-change day), `held` (a dated memory, whose standing turns on
   * the calendar), else `unexplained` — a strength that rose by itself, which
   * the arithmetic should never do (`physics#symmetryCheck`). Either way,
   * `recurve` on the pass a new curve arrives (review of #372): the build's
   * constants moved it, and the tripwire counts it neither up nor down
   * (`decay.ts#bandMoveCause`).
   */
  readonly cause: "curve" | "promoted" | "input" | "held" | "unexplained" | "recurve";
}

export const BAND_TRANSITION_EVENT = "band.transition";
/** The transition row's payload fields, in order — a G12 surface-set component
 *  (parallel-run CONTRACT §5 G12), pinned by `satisfies` at the append site. */
export const BAND_TRANSITION_FIELDS = ["kind", "from", "to", "direction", "site", "cause"] as const;
export type BandTransitionField = (typeof BAND_TRANSITION_FIELDS)[number];

/** The per-id, per-day latch: a replayed day re-appends nothing (§5 G3). */
export function bandTransitionKey(t: BandTransition): string {
  return `${BAND_TRANSITION_EVENT}:${t.id}:${t.day}:${t.from}:${t.to}`;
}

/**
 * Records one crossing in the durable log, beside the phase's own telemetry.
 * `ctx.apply` guards it: an observer counts crossings and writes none.
 */
export function recordBandTransition(ctx: PhaseCtx, t: BandTransition): void {
  ctx.event("sleep.band.moved", t.id, {
    kind: t.kind,
    from: t.from,
    to: t.to,
    direction: t.direction,
    site: t.site,
    cause: t.cause,
    day: t.day,
  });
  if (!ctx.apply) return;
  ctx.store.appendEvent?.({
    name: BAND_TRANSITION_EVENT,
    day: t.day,
    ref: t.id,
    dedupKey: bandTransitionKey(t),
    payload: { kind: t.kind, from: t.from, to: t.to, direction: t.direction, site: t.site, cause: t.cause } satisfies Record<
      BandTransitionField,
      unknown
    >,
  });
}

/** Created-versus-exited, per kind, every cycle (§5 G13, scar §2.17). */
export interface KindCensus {
  readonly created: number;
  readonly exited: number;
}

// ---------------------------------------------------------------------------
// The cycle report
// ---------------------------------------------------------------------------

export interface CycleReport {
  readonly day: number;
  readonly date: string;
  readonly observer: boolean;
  /** The phase order actually executed — asserted, never assumed (§5 G5). */
  readonly order: readonly Phase[];
  readonly phases: readonly PhaseReport[];
  readonly promoted: readonly PromotionRecord[];
  readonly pruned: readonly PrunedRecord[];
  readonly merged: readonly MergeRecord[];
  /** Entity cards the fade phase archived this cycle (or, under observer, would have). Ids only. */
  readonly faded: readonly string[];
  /**
   * Routine work memories the interference phase faded under a newer one this
   * cycle (or, under observer, would have): ids only (2026-11-07, FD1 step 3).
   * Not exits — each stays live, faded, and leaves later through the prune.
   */
  readonly interfered: readonly InterferedRecord[];
  /**
   * Open items the close phase closed this cycle (or, under observer, would
   * have): ids, the memory that showed each done, the rule (2026-11-07, SO1
   * step 1). Not exits: each stays live, its flag false.
   */
  readonly closed: readonly ClosedRecord[];
  /**
   * "Same as" links the links phase laid this cycle (or, under observer, would
   * have): ids and the rule (S2, 2026-12-20). Nothing merged, faded or archived.
   */
  readonly linked?: readonly SameLinkRecord[];
  /** Band crossings THIS cycle, by direction (guarantee 12's input). */
  readonly bandTransitions: readonly BandTransition[];
  /**
   * The symmetry verdict per kind, computed at cycle end over the WHOLE durable
   * transition history. Read `reason`, never `ok` alone: below
   * `SYMMETRY_MIN_SAMPLE` the verdict is `never-asked` with `ok: true`, and
   * "was never asked" is not "is healthy" (scar §2.4).
   */
  readonly symmetry: readonly SymmetryCheck[];
  /** A kind with a zero exit count after bake-in is a defect (§5 G13). */
  readonly census: Readonly<Record<Kind, KindCensus>>;
  readonly events: readonly SleepEvent[];
  /**
   * PRESENT ONLY WHEN THIS CYCLE STOOD ASIDE (2026-10-21, `lease.ts`): another
   * cycle held the store's lease. Found held at the start, no phase ran and
   * `order`/`phases` are empty. Taken over while it ran (`lostAt`, the fence,
   * review of #581), they are the phases it finished before it stopped, and the
   * night is the other cycle's. `symmetry` was not computed; `census` is the
   * day's births read as they stand. Who holds it, as far as the row says (all
   * null when the row was gone by the time it looked).
   */
  readonly held?: {
    readonly owner: string | null;
    readonly pid: number | null;
    readonly since: number | null;
    readonly until: number | null;
    /** The phase the fence stopped it before (or after, for the last); absent when it never started. */
    readonly lostAt?: Phase;
  };
}

export function phaseReport(report: CycleReport, phase: Phase): PhaseReport {
  const found = report.phases.find((p) => p.phase === phase);
  if (found === undefined) throw new Error(`no report for phase ${phase}`);
  return found;
}

// ---------------------------------------------------------------------------
// What one phase is handed, and what it hands back
// ---------------------------------------------------------------------------

export interface PhaseCtx {
  readonly store: SleepStore;
  readonly day: number;
  /**
   * FALSE under observer. Every write in every phase is guarded by it, so the
   * read-only report walks the identical code path and computes the identical
   * verdicts — it simply never reaches a `WRITE_METHOD`. An observer that
   * *attempted* a write and caught the refusal would be relying on the store's
   * stand-down instead of proving its own (observer-mode.md G4).
   */
  readonly apply: boolean;
  readonly budget: number;
  /** Telemetry + the crash seam. Throwing `CycleKilled` from here kills the run. */
  step(stage: StepStage, detail?: { index?: number; id?: string }): void;
  event(name: string, ref?: string, data?: Record<string, string | number | boolean | null>): void;
}

export interface PhaseOutcome {
  examined: number;
  changed: number;
  skipped: Record<string, number>;
  budgetExhausted: boolean;
  skippedForBudget: number;
  /**
   * OPTIONAL, and only the decay phase sets it: rows whose CANONICAL column the
   * phase brought back to the arithmetic, as opposed to items it acted on
   * (`changed`). It rides the outcome rather than the phase's own result type
   * because `runPhase` is what writes the report, and a number that never
   * reaches the report reaches nothing durable either — which was exactly U8's
   * defect (`decay.ts#DecayResult.bandsReconciled`).
   */
  reconciled?: number;
  /** OPTIONAL, versions phase only: see `PhaseReport.versionsPruned`. */
  versionsPruned?: number;
  /** OPTIONAL, versions phase only: see `GateSweep`. */
  gate?: GateSweep;
}

/**
 * WHAT RECALL'S GATE SWEEP DID, on the `versions` phase (#728's check,
 * 2026-11-18). Its `sleep.gate.*` events reach only the in-memory ring and a
 * host `onEvent` that persists nothing, so this is how the sweep's result
 * reaches the durable `sleep.cycle` row. Three cases a reader can tell apart:
 * the field ABSENT (the phase did not run under apply, or the port has no
 * `pruneGateSessions`); `{ pruned, cutoffDay }` when the sweep ran, 0 included;
 * `{ error }` when it threw — swallowed, so the phase itself still stands.
 */
export type GateSweep =
  | { readonly pruned: number; readonly cutoffDay: number }
  | { readonly error: string };

export function emptyOutcome(): PhaseOutcome {
  return { examined: 0, changed: 0, skipped: {}, budgetExhausted: false, skippedForBudget: 0 };
}

/** Counts a named skip reason. Reasons are enumerated, never summed into one. */
/**
 * THE JOURNAL IS NOT SUBJECT TO FORGETTING, and this is the one predicate that
 * says so — read by every phase rather than re-spelled in four.
 *
 * An episode is the owner's first-person account and the SOURCE of memories:
 * "context and source, in that order, ingested ONCE as an ordinary memory"
 * (`self/episodes.ts`). Forgetting applies to what was minted FROM an episode,
 * never to the episode itself — the memory decays, consolidates, is merged and
 * is eventually pruned like anything else, and the account it came from stays
 * readable in the owner's own directory (constitution 6: the owner owns the
 * data, in prose readable in any editor; 7: memory changes like human memory,
 * which is a claim about MEMORIES).
 *
 * Measured 2026-09-04 on the live store: all 224 migrated episodes sit in the
 * episodic band with zero on every salience dimension, so the prune pass would
 * have archived the entire journal at the floor — and an archived episode stops
 * reconciling, so the memories it had not yet minted would never exist. The
 * same shape as the dedup finding a day earlier: phases that walk "every row"
 * were written when every row was a memory.
 */
export function isJournal(row: MemoryRow): boolean {
  return row.type === "episode";
}

/**
 * A SCHEMA ROW IS NOT A DUPLICATE CANDIDATE — read by `dedup.ts`, and by
 * nothing else.
 *
 * Deliberately NOT the shape of `isJournal`, which every phase reads. Elements
 * fade, take pressure, cross bands and are revised: they belong to decay,
 * consolidate and prune exactly as memories do. The one phase they do not
 * belong to is dedup, because "these two say the same thing, so they are one
 * thing" is a claim about NOTES, and an element is a standing claim with its
 * own machinery for changing — `schemas/` §5.6 (a belief changes only when a
 * challenger's force beats its inertia, and the old version is kept with
 * lineage), §5 G1 (no operation edits a belief), §5 G4 (near collisions refuse
 * LOUDLY rather than merging). Duplicates among beliefs are that module's
 * question; a sleep phase archiving one is generalization by blending, which
 * constitution line 12 and the schemas contract both refuse by name.
 *
 * Probe H, filed on 2026-09-04 (NOTES §12) and closed here: an `addBelief`
 * whose statement is X and an ordinary memory whose body is X, born the same
 * lived day, with no revision anywhere. G9b cannot reach it — no accommodation
 * row is involved — and `mem_` sorts before `sch_`, so the belief was archived
 * `merged` and `beliefs(entity)` read empty. On a migrated store the DIRECTION
 * of the loss is certain and its COUNT is not: `tools/migrate/apply.ts` minted
 * every migrated element at the IMPORT day while migrated memories kept their
 * v1 birth day, so the memory is never younger and the element always loses —
 * but a collision needs two distinct v1 items whose gated text is
 * byte-identical, and only a scan of the store can say how many there are.
 */
export function isSchemaRow(row: MemoryRow): boolean {
  return row.type === "schema";
}

/**
 * AN ENTITY CARD LEAVES THROUGH THE FADE PHASE, NOT THE FLOOR PRUNE — read by
 * `prune.ts`. The card's own row is a stub at salience zero, so physics alone
 * lets it go after its dwell; `schemas/` adds what physics cannot see (beliefs
 * still attached, the calendar, slower people) and `fade.ts` runs it. Beliefs
 * and current-state rows stay ordinary prune candidates. Read structurally —
 * `meta.role` — rather than by importing `schemas/` (NOTES §17).
 */
/**
 * A CHAPTER'S COPY — the ordinary memory every journal chapter is also
 * ingested as (`self/index.ts#ingestEpisode`: source `episode`, `origin_ref`
 * the chapter's id). Journal, not a memory to forget (2026-10-10, review 03
 * C4a): the decay pass and the prune both skip it, as they skip the chapter.
 * Read off the row's own columns, the shape `recall/activate.ts#journalCopyOf`
 * reads (sleep does not import recall).
 *
 * NOT A CHAPTER'S SUMMARY (2026-10-15, Mike): the per-chapter summary memory
 * that replaced the full copy has the same columns, and it is an ordinary
 * memory that fades and leaves like one — only the frozen full copies written
 * before it stay exempt (`store/operational.ts#isChapterSummary`).
 */
export function isJournalCopy(row: Pick<MemoryRow, "type" | "source" | "origin_ref" | "meta">): boolean {
  return row.type === "memory" && row.source === "episode" && row.origin_ref !== null && row.origin_ref.length > 0 && !isChapterSummary(row);
}

/**
 * The handoff's shape, spelled here because sleep imports nothing but types,
 * physics and store (a structural test): `handoff/index.ts`'s `HANDOFF_ROLE`,
 * `HANDOFF_KIND`, `HANDOFF_META_WRITTEN_DAY` and `HANDOFF_LIFE_DAYS`, which
 * `test/strength.test.ts` holds equal to these.
 */
export const HANDOFF_SHAPE = { role: "handoff", kind: "place", writtenDay: "writtenDay", lifeDays: 14 } as const;

/**
 * A HANDOFF ROW (`handoff/index.ts#isHandoffDoc`): a schema row of the place
 * kind whose meta says `role: handoff`. Read structurally, like
 * `isEntityCard`.
 */
export function isHandoffRow(row: Pick<MemoryRow, "type" | "kind" | "meta">): boolean {
  if (row.type !== "schema" || row.kind !== HANDOFF_SHAPE.kind || !row.meta.includes(HANDOFF_SHAPE.role)) return false;
  try {
    const meta = JSON.parse(row.meta) as { role?: unknown } | null;
    return meta !== null && typeof meta === "object" && meta.role === HANDOFF_SHAPE.role;
  } catch {
    return false;
  }
}

/**
 * A handoff STILL LIVE on lived day `day` — written fewer than
 * `HANDOFF_LIFE_DAYS` lived days ago (`handoff/index.ts#expired`, the same
 * arithmetic). The prune never archives one (2026-10-10, review 03 C4b): its
 * own expiry is its clock, and under a 14-day dwell the floor could otherwise
 * take a pointer a session is still revising. An EXPIRED handoff is left to the
 * prune, as the handoff module has always said. A handoff with no recorded day
 * has expired (`expired`'s rule).
 */
export function isLiveHandoffRow(row: Pick<MemoryRow, "type" | "kind" | "meta">, day: number): boolean {
  if (!isHandoffRow(row)) return false;
  try {
    const written = (JSON.parse(row.meta) as Record<string, unknown>)[HANDOFF_SHAPE.writtenDay];
    return typeof written === "number" && Number.isFinite(written) && HANDOFF_SHAPE.lifeDays - (day - written) > 0;
  } catch {
    return false;
  }
}

/**
 * THE SELF PAGE (`self/page.ts#SELF_PAGE_ROLE`): a schema row of the self
 * kind whose meta says `role: page`. Never pruned (2026-10-10, review of
 * #372): `protected` already blocks the floor, and the prune skips it by name
 * too, so a page whose flag were ever lost is still kept. Read structurally.
 */
export function isSelfPageRow(row: Pick<MemoryRow, "type" | "kind" | "meta">): boolean {
  if (row.type !== "schema" || row.kind !== "self" || !row.meta.includes(SELF_PAGE_ROLE_SPELLED)) return false;
  try {
    const meta = JSON.parse(row.meta) as { role?: unknown } | null;
    return meta !== null && typeof meta === "object" && meta.role === SELF_PAGE_ROLE_SPELLED;
  } catch {
    return false;
  }
}

export function isEntityCard(row: MemoryRow): boolean {
  if (row.type !== "schema") return false;
  try {
    const meta = JSON.parse(row.meta) as { role?: unknown } | null;
    return meta !== null && typeof meta === "object" && meta.role === "entity";
  } catch {
    return false;
  }
}

/**
 * A BELIEF ROW (wave 2 lane C, 2026-10-21): `type: schema`, `meta.role:
 * belief`. Kept out of the core lanes (`consolidate.ts`): a belief about me
 * reaches the core only by lane F's view, behind `self.CORE_FROM_BELIEFS`
 * (`self/measures.ts#coreFromBeliefs`), and is never promoted. The role's
 * owner is `schemas/`.
 */
export function isBeliefRow(row: Pick<MemoryRow, "type" | "meta">): boolean {
  if (row.type !== "schema" || !row.meta.includes('"belief"')) return false;
  try {
    const meta = JSON.parse(row.meta) as { role?: unknown } | null;
    return meta !== null && typeof meta === "object" && meta.role === "belief";
  } catch {
    return false;
  }
}

export function countSkip(out: PhaseOutcome, reason: string, n = 1): void {
  out.skipped[reason] = (out.skipped[reason] ?? 0) + n;
}

// ---------------------------------------------------------------------------
// Re-exports the callers of this module need
// ---------------------------------------------------------------------------

export type { PromotionCrossing, PromotionReason, PruneRecord, PruneReason, SymmetryCheck };
export type { MemoryRow, StoredMemory, VersionPruneReport };
