/**
 * `Counterpart` — the composition root: one brain over one data dir.
 *
 * Every module below this file is deliberately ignorant of its neighbours, and
 * every seam between them is already closed and proved (`docs/SEAMS.md` items
 * 1–3 and A–N). What was still missing was a place where all of them are
 * assembled ONCE, so an adapter composes a brain instead of re-deriving the
 * wiring — which is how a caller "forgets the map and silently loses the safety
 * half that rides along with it" (recall/INTERFACE-GAPS §2, scar §2.6).
 *
 * **This file is wiring. It states no rule of its own.**
 *
 * That is not a style note, it is a mechanized property: `test/counterpart.test.ts`
 * scans this source with comments and string literals stripped and fails on any
 * numeric literal other than 0 or 1. Every number that governs behaviour —
 * budgets, floors, chunk sizes, candidate limits, retention — arrives as an
 * argument or as an import from the module that owns it. A threshold invented
 * here would be a threshold with no home, no CAL marking and no test
 * (scar §2.8), and a host ceiling invented here would be scar §2.18 exactly.
 *
 * The four things this file DOES decide, all of them structural:
 *
 *   1. **Construction order.** `associate` exists before `schemas`, because
 *      `SchemasOptions.retarget` (SEAMS E) is the callback that keeps a
 *      successor from being born cold.
 *   2. **The gates are always wired.** `bridge.batteryGate()` on the authored
 *      front door, `bridge.episodeGate()` on `self/` (SEAMS H — self's own
 *      default REFUSES, and this is what makes that unreachable in production),
 *      and `bridge.gateSweepChunk()` on the fallback, chunk-level (SEAMS 1).
 *   3. **The channel is engine-set.** `"authored"` for the session-end dump and
 *      the jot; `"fallback"` for anything a transcript sweep produced. No
 *      author field and no interpreter output can move it (SEAMS N).
 *   4. **The host's ceiling travels as an argument.** `wake(budgetBytes)` is
 *      where the host reports it; the same number is what `runCycle` hands the
 *      renderer at the boundary. Absent, the briefing REFUSES to render and says
 *      so — an invented ceiling is the failure scar §2.18 records.
 */
import { randomUUID } from "node:crypto";

import { Associate, appendPendingCues, appendPendingDeltas, claimPending, releasePending } from "./associate/index.js";
import type { CoactivateResult, CueDelta, CueFlushReport, Credited, FlushReport, PairDelta, PendingClaim } from "./associate/index.js";
import { READ_TODAY_AT_START, horizonFor } from "./briefing.js";
import { episodeGate } from "./bridge.js";
import { Dreams, NIGHT_LINE_READ, Reflections, nightLine } from "./dream/index.js";
import type { NightNames } from "./dream/night-line.js";
import { meetingDay } from "./onboarding.js";
import { isReaderHostRow } from "./reader-note.js";
import type { VectorSource } from "./bridge.js";
import type { MintResult } from "./mint.js";
import { isObserver } from "./observer.js";
import type { Stance } from "./observer.js";
import { PLAIN_CROSS_AFTER_LIVED_DAYS, Prospective, recurrenceOf } from "./prospective/index.js";

/** The meta key a day with nothing unsaid to cross is memoised under (`Counterpart#plainCrossing`, round 3 of #780). */
export const PLAIN_CROSS_NONE_KEY = "prospective.cross.none";
/** One of my own checks (SO1 step 3's "mine" class): it waits for its folder, never crosses. */
const MY_CHECK = /CHECK-AFTER|\bCheck due\b|\bCheck ~|\bExperiment check\b/i;
import type { PlainDue } from "./prospective/index.js";
import {
  ASKED_KIND,
  ASKED_MAX,
  askedTurn,
  Recall,
  replacementGone,
  headOf,
  judgedThrough,
  loadGateState,
  inLineSemantic,
  loadSessionSemantic,
  stripBoilerplate,
  wakeOpenIds,
  PRIME_TEXT_CHARS,
  markJudged,
  saveSessionSemantic,
  RATED_MAX_PER_CALL,
  RATED_ROW_IDS_MAX,
  ledLines,
  rateableSet,
  ratedCoverage,
  readRatings,
  planRatedUse,
  refreshHabituation,
  NO_RATED_USE,
  RATED_SAME_TURN_ROWS,
  isBeliefRow,
  beliefLine,
  StepClock,
} from "./recall/index.js";
import { DREW_ON_MAX_PER_BOUNDARY, resolveReferences } from "./recall/reference.js";
import { armsFor } from "./recall/arms.js";
import type { TurnArms } from "./recall/arms.js";
import type { ReferenceCandidate } from "./recall/reference.js";
import type {
  CreditResult,
  GateState,
  RatedResult,
  RatedUseSummary,
  ShownEntry,
  StoredRating,
  RecallDecision,
  Turn as RecallTurn,
  RecallResult,
  SemanticReason,
} from "./recall/index.js";
import {
  SpanBuffer,
  TUNABLES as REMEMBER,
  errCode,
} from "./remember/index.js";
import type {
  BoundaryKind,
  BoundaryRecord,
  CaptureResult,
  InterpretFn,
  Proposal,
  ProposalSource,
  SubmitResult,
  SweepChunk,
  SweepReport,
  Turn as CapturedTurn,
  UpdatesResolution,
} from "./remember/index.js";
import { redactSecrets, scanSecrets } from "./encode/index.js";
import { redactTitle } from "./encode/secrets.js";
import { TUNABLES as SCHEMAS_TUNABLES } from "./schemas/tunables.js";
import { similarity as textSimilarity } from "./remember/updates.js";
import { OWN_PLUMBING_META_KEY } from "./remember/own-plumbing.js";
import { REFLECT_TUNABLES } from "./dream/reflect.js";
import type { SchemaSlice as EncodeSchemaSlice } from "./encode/index.js";
import { composeTurn } from "./retrieval.js";
import { applyRevision } from "./revision.js";
import type { RevisionApplication } from "./revision.js";
import {
  CORRECTED_REASON,
  settle as settleContradiction,
  settleMovedReminders,
  undo as undoContradiction,
  writeNeighbours,
} from "./reconsolidation.js";
import type { AskFolders, HeldUpdate, Neighbour, SettleInput, SettleOutcome, SlotOutcome, UndoOutcome } from "./reconsolidation.js";
import { Schemas, supportWeightText } from "./schemas/index.js";
import {
  HANDOFF_CLEARED_EVENT,
  HANDOFF_SHOWN_EVENT,
  HANDOFF_WRITTEN_EVENT,
  HANDOFF_REFUSED_EVENT,
  HANDOFF_RESERVE_MARGIN_BYTES,
  reserveBytes,
  Handoffs,
  laterQuote,
  isHandoffRow,
  staleWords,
} from "./handoff/index.js";
import type { Handoff, HandoffRefusal, HandoffWrite, PlansSince, PointerSince } from "./handoff/index.js";
import { chapterRungBytes, handoffsListed, liveHandoffRows, standsLadder } from "./handoff/index.js";
import type { HandoffListed, LastHereFacts, StandsHandoff, StandsRung, StandsSaid } from "./handoff/index.js";
import { CLAIM_CHAPTER, askFromStretch, chapterClaims, claimUnwritten, sessionStretch, sessionsHere } from "./coverage/index.js";
import { DAY_SUMMARY_HELD_EVENT, ELSEWHERE_TITLES_MAX, elsewhereNamedIn, LAST_HERE_LIFE_DAYS, LAST_HERE_NOROOM_EVENT, chaptersBySession, chaptersHere, chaptersOn, chaptersWrittenOn, elsewhereLine, LATER_HERE_TRIED, sinceElsewhereLines, stampWords, todayElsewhereLines, todaySoFarForms, todaySoFarSummaryForms, YESTERDAY_UNDATED_AT_START, yesterdayLine, yesterdayShorter, yesterdaySummaryForms } from "./handoff/last-here.js";
import type { DaySummaryHeldWhat, DaySummaryHeldWhy } from "./handoff/last-here.js";
import type { ChaptersOnDate, TodayChapter } from "./handoff/last-here.js";
import { CONDITION_LINE, quoted, sharingAsks } from "./said-line.js";
import type { ChapterHere, HereSession, LastHere, LaterHere, MemoryHere, SinceElsewhere, TodayElsewhere } from "./handoff/last-here.js";
import { LAST_EXCHANGE_HANDLE, LAST_EXCHANGE_LINE_MAX_BYTES, exchangeLikely, lastExchange, quoteOf } from "./handoff/last-exchange.js";
import type { LastExchange } from "./handoff/last-exchange.js";
import { addDays, datedSentence, daySpan, daysBetween, isDay, localDate, localStamp, localStampAfter, startOfLocalDay, yearOf } from "./time.js";
import type { Recurrence } from "./time.js";
import { CARD_LIMITS } from "./person-cards-show.js";
import { NOTHING_DISPLACED, OPEN_HEADING, makeRoom, startCards, startSeats } from "./person-cards-start.js";
import type { StartCardsShown } from "./person-cards-start.js";
import { WAKE_BYTE_COUNTS } from "./self/briefing.js";
import { EPISODE_REGROWN_REASON, leftAs } from "./leaving.js";
import type { LeftAs } from "./leaving.js";
import {
  BRIEFING_KEY,
  briefingStale,
  wakeBehind,
  wakeShown,
  NIGHT_WRITER_MEMORY_MAX,
  NIGHT_WRITER_TOOL,
  PREFACE_RESERVE_BYTES,
  Self,
  byteLength,
  markWakeBehind,
  nearDue,
  pageRoomNote,
  pastRoomWords,
  readSentinel,
  settledOver,
  threadsShown,
  spliceBeforeSentinel,
  withHeadFields,
  WORK_OVERFLOW_EVENT,
  PROJECT_LINE_EVENT,
  rotateWork,
  workHere,
  workHereBlock,
  projectLineHeading,
  workHereBytes,
  writerInstruction,
  fitNightWriter,
  isWorkMemory,
  projectFolders,
  projectFolder,
  craftSince,
  craftBornDay,
  CRAFT_SINCE_KEY,
  isDirectoryScope,
  threadPlace,
  folderName,
  WAKE_CATCH_UP_MAX_MEMORIES,
  STILL_OPEN_TITLE_CHARS,
} from "./self/index.js";
import type {
  BriefingResult,
  ChapterAsk,
  IngestResult,
  PageRevision,
  PageVersion,
  PageWriteOptions,
  PageWriterDue,
  PageWriterMode,
  PageWriterOutcome,
  PageWriterRun,
  PageWriterStatus,
  ProjectLineReason,
  SelfPage,
  ComingUpItem,
  StillOpenItem,
  ThreadReader,
  WakeDelivery,
  WakeResult,
  WakeTrigger,
  WriterInput,
} from "./self/index.js";
import { acceptsReflectedFeeling, keepCore, ownerNames, retireCore } from "./sleep/index.js";
import { DAYS_END_JOURNAL_SHARE, MERGE_DEPTH, WRITER_JOURNAL_CHARS, WRITER_JOURNAL_SHARE, daySummaries, isOfDay, journalBlockChars } from "./self/writer.js";
import { chapterSummaries } from "./self/summaries.js";
import { claimKey, cutSentences, pageClaims, readStoredPage } from "./self/page.js";
import { noteJournalCopy, syncJournalCopy } from "./self/journal-file.js";
import { carryHandoffMentions, MENTION_CUT_BODY, MENTION_CUT_REASON, MENTION_CUT_REVISE_REASON, NO_MENTIONS, dropMentions, holdsKey, findMentions, markMentions, pendingKeys, pendingMentions, readMentionItems, recheckEarlierHandoffs, recordMentions, shownBody } from "./self/mentions.js";
import type { DayTold, MentionItem, Mentions, PendingKeys } from "./self/mentions.js";
import { cutTitles, isChapterRow, readTitleCuts, restoreTitles, titleCutRows } from "./self/deleted-titles.js";
import { intactSetDowns, setDownHolds, setDownNote } from "./self/set-down.js";
import { listsAsMany, withNightLine, withTodaySoFar } from "./self/briefing.js";
import type { WriterJournal } from "./self/writer.js";
import type { SetDownTouched } from "./self/set-down.js";
import { dayJournal } from "./dream/slices.js";
import { NOTHING_CLOSED, closedToNight, isNightRow, memoryClosedTo, memoryFolder, originalsGone, reminderHeldBack } from "./dream/slices.js";
import type { FolderOn } from "./dream/slices.js";
import { DREAM_TUNABLES } from "./dream/tunables.js";
import { SELF_TUNABLES } from "./self/tunables.js";
import { pagesToJoin } from "./sync/page.js";
import { UNDATED_LAST, WAKE_SHAPE_KEY, headlessOf, owedForTurn, readCues, readElsewhere, shapedDelivery, sinceHere, readCuesAhead, summaryLessPage } from "./counterpart-wake-shape.js";
import { listedCues } from "./counterpart-coming-up.js";
import { comingUpAt } from "./counterpart-coming-up-lane.js";
import type { AheadListed } from "./counterpart-coming-up.js";
import { happenedAlready } from "./counterpart-wake-news.js";
import type { Cue, ElsewhereListed, SinceItem } from "./counterpart-wake-shape.js";
import type { CoreDecision, CoreDecisionActor } from "./sleep/index.js";
import type { CyclePartial, CycleReport } from "./sleep/index.js";
import { earlierHandoffOf, ABOUT_MARKS, CORE_ABOUT_MARKS, Store, aboutMarkOf, chosenDir, rowTombstoned, hashText, indexTextOf } from "./store/index.js";
import type {
  AboutMark,
  AddFeelingsResult,
  Inherited,
  FeelingInput,
  StoreEvent,
  TraitInput,
  MemoryRow,
  MemoryStatus,
} from "./store/index.js";
import { TUNABLES as PHYSICS, band as bandOf, fadeOf } from "./physics/index.js";
import type { UseTier } from "./physics/index.js";
import type { Kind } from "./types.js";
import { settlesWhenOf } from "./types.js";
import { withNewer } from "./recall/standing.js";
import { isKnownSession, livedOn } from "./types.js";
import {
  SELF_BRIEFING_EVENT,
  CAPTURE_FAILED_EVENT,
  SEMANTIC_LAG_EVENT,
  RECALL_DECISION_EVENT,
  RECALL_RATED_EVENT,
  recallDecisionRecord,
  ASSOCIATE_FLUSH_EVENT,
  AWAKE_SUPPORT_EVENT,
  SUBJECTS_BACKFILL_META,
  REGROWN_RELINK_META,
  CORRECTED_RELINK_META,
} from "./counterpart-events.js";
import type { AdapterDurableEventName } from "./counterpart-events.js";
import type {
  CounterpartEvent,
  CounterpartOptions,
  WakeHere,
  WakeOutcome,
  WakeSession,
  PlainReminder,
  CreditReferencesInput,
  CreditSummary,
  CreditHow,
  DrewOnResult,
  ShownLanes,
  PendingApplyReport,
  SessionEndDepositContext,
  DepositResult,
  DepositContext,
  ChapterResult,
  MarkAboutOutcome,
  SessionEndInput,
  SessionEndReport,
  ContiguityPass,
  AtWritePass,
  RebriefReport,
  WakeRefreshReport,
  CardsAtStart,
  SweepEntry,
  SweepSkipped,
  SweepWake,
  SentFacts,
  DepositFacts,
  ThreadRefusal,
  ReminderCarryPlan,
  DepositReminder,
} from "./counterpart-types.js";
import * as boundaryPart from "./counterpart-boundary.js";
import { rowIds } from "./counterpart-boundary.js";
import * as sweepPart from "./counterpart-sweep.js";
import * as depositPart from "./counterpart-deposit.js";
import * as projectsPart from "./counterpart-projects.js";
import { reviseTold } from "./told.js";
import type { ToldSurface } from "./told.js";
import { laneHeld, noteLaneShown, noteRaised, ownerParked } from "./owner-waits.js";

// What moved to the counterpart-*.ts parts, re-exported so every import of this file still resolves.
export {
  GATE_CHUNK_EVENT,
  GATE_CHUNK_FIELDS,
  GATE_DEPOSIT_EVENT,
  GATE_DEPOSIT_FIELDS,
  RECALL_DECISION_EVENT,
  SWEEP_GATE_EVENT,
  SWEEP_WAKE_EVENT,
  SLEEP_CYCLE_EVENT,
  SLEEP_CYCLE_HELD_EVENT,
  SELF_BRIEFING_EVENT,
  PRIMACY_STANDDOWN_EVENT,
  PRIMACY_DELIVER_EVENT,
  WAKE_INJECTED_EVENT,
  WAKE_DELIVERED_EVENT,
  RECALL_DELIVERED_EVENT,
  EPISODE_ASK_EVENT,
  BOUNDARY_EVENT,
  AUTHORSHIP_ASK_EVENT,
  ADAPTER_ASK_EVENT,
  EMBED_BACKFILL_EVENT,
  SEMANTIC_LAG_EVENT,
  RECALL_CREDIT_EVENT,
  RECALL_RATED_EVENT,
  ASSOCIATE_FLUSH_EVENT,
  CONTIGUITY_CURSOR_META,
  SUBJECTS_BACKFILL_META,
  REGROWN_RELINK_META,
  CORRECTED_RELINK_META,
  SPAWN_REFUSED_EVENT,
  SPAWN_FAILED_EVENT,
  RUNNER_FAILED_EVENT,
  HOOK_CLAIM_LOST_EVENT,
  WRITE_UP_FAILED_EVENT,
  NIGHT_WRITE_UP_EVENT,
  CAPTURE_FAILED_EVENT,
  SPAWN_STARTED_EVENT,
  MCP_RECALL_EVENT,
  MCP_PART_EVENT,
  MCP_OVERSIZE_EVENT,
  MCP_SPILLED_EVENT,
  MCP_WRITE_EVENT,
  ENVELOPE_OVERCAP_EVENT,
  NOTICE_DROPPED_EVENT,
  ENVELOPE_GAVE_WAY_EVENT,
  INJECTION_OVERBUDGET_EVENT,
  CHECKOUT_EVENT,
  SNAPSHOT_TAKEN_EVENT,
  SNAPSHOT_FAILED_EVENT,
  SNAPSHOT_ROTATED_EVENT,
  STORE_EXPORT_EVENT,
  RECALL_DECISION_FIELDS,
  surfaceSetFields,
} from "./counterpart-events.js";
export type {
  GateChunkField,
  GateDepositField,
  DeliveryWarningName,
  AdapterDurableEventName,
  SurfaceSetField,
} from "./counterpart-events.js";
export type {
  MarkAboutOutcome,
  SweepWakeReason,
  CreditHow,
  DrewOnResult,
  ContiguityPass,
  AtWritePass,
  CreditReferencesInput,
  CreditSummary,
  ShownLanes,
  PendingApplyReport,
  CounterpartEvent,
  LiveVectors,
  CounterpartOptions,
  WakeOutcome,
  WakeHere,
  WakeSession,
  SentFacts,
  FactField,
  DepositFacts,
  DepositTags,
  DepositContext,
  SessionEndDepositContext,
  DepositReason,
  PlainReminder,
  DepositResult,
  ThreadRefusal,
  DepositReminder,
  SweepEntry,
  SweepSkipped,
  SessionEndInput,
  ChapterResult,
  SessionEndReport,
  RebriefReport,
  WakeRefreshReport,
  EpisodeReconcileReport,
} from "./counterpart-types.js";

/** The boundary's `drewOn` cap, decided in `recall/reference.ts`. */
export { DREW_ON_MAX_PER_BOUNDARY };

// The bound on ids an event row names lives with the other shared shapes
// (`types.ts#boundedIds`); re-exported for the adapters that write such rows.
export { ROW_IDS_MAX, boundedIds } from "./types.js";

// The seat (2026-10-20): the interface whoever answers the memory's own asks
// implements (`seat.ts`), here so a host reaches it through the package entry.
export { SEAT_TOOLS, SPLIT_DREAM_TOOLS, SPLIT_REFLECTION_TOOLS, seatAsk, seatTools } from "./seat.js";
export type { Seat, SeatAct, SeatAnswer, SeatAsk, SeatTool } from "./seat.js";

// The core from beliefs (wave 2 lane F, 2026-10-22, `self.CORE_FROM_BELIEFS`):
// a reading, here so a host (the harness's compare) reaches it through the package entry.
export { beliefCoreCandidates, coreBeliefFloors, coreBeliefMiss, coreFromBeliefs, livedSupportDays } from "./self/measures.js";
export type { CoreBelief, CoreBeliefFloors, CoreFromBeliefs } from "./self/measures.js";

// The starter memories (S1, `told.ts`): the one writer that plants the set in a
// store its caller has just created, here so a host that makes its own stores
// (hosted's signup, the harness's week) reaches it through the package entry.
export { plantTold } from "./told.js";
/** The sentence that names a dated memory's date (`time.ts`, 2026-11-17): what "Coming up" says it by, for a host's own frame. */
export { datedSentence, sentenceNamingDate } from "./time.js";
export type { DatedOptions } from "./time.js";
/** What counts as a folder's WORK (`self/work.ts`), for a host or the harness measuring folder separation by the product's own rule. */
export { craftBornDay, craftSince, isWorkMemory } from "./self/work.js";
export type { ToldSurface } from "./told.js";

const EVENT_RING = REMEMBER.CONSUMED_LEDGER_MAX;

/**
 * A use whose STRENGTH credit was refused only for its day cadence — recall's
 * once-per-lived-day gate, or physics' birth-day / own-write / stale-day / already-today —
 * still counts as co-activation for links (2026-09-28, associate NOTES §8).
 */
/**
 * A PLAIN REMINDER'S `what` (2026-11-17, after #840): the title, else the first
 * line, folded — unless that lead names another day and a later sentence names
 * the reminder's own (`time.ts#datedSentence`, the rule "Coming up" says it by).
 * The living journal's Tomás memory opened "On 1 Oct … listed Elena's grey 2014
 * CR-V" and was told on the 16th as the CR-V; the Marisol sentence is what the
 * day is. A repeat keeps its lead.
 */
function plainWhat(doc: Parameters<typeof recurrenceOf>[0] & { readonly title?: string | null; readonly body: string }, eventDate: string): string {
  const title = doc.title?.trim() ?? "";
  const line = doc.body.split("\n").map((l) => l.trim()).find((l) => l.length > 0) ?? "";
  const lead = (title.length > 0 ? title : line).replace(/\s+/g, " ").trim();
  if (lead.length === 0) return lead;
  return datedSentence(doc.body, eventDate, title, { recurring: recurrenceOf(doc) }) ?? lead;
}

/** An unordered pair's key (`rateShown`'s once-per-stretch co-use links). */
function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function linksDespite(r: CreditResult): boolean {
  if (r.reason === "already-credited-at-or-above") return true;
  if (r.reason !== "physics-refused") return false;
  const why = r.outcome?.reason;
  return why === "birth-day" || why === "own-write" || why === "stale-day" || why === "already-credited-today";
}

/** How deep `Counterpart#nightOriginFolders` follows night rows made of night rows: as deep as day's end follows a merge to its day. */
const NIGHT_ORIGINS_DEPTH = MERGE_DEPTH;

export class Counterpart {
  readonly store: Store;
  readonly spans: SpanBuffer;
  readonly associate: Associate;
  readonly schemas: Schemas;
  readonly self: Self;
  readonly recall: Recall;
  readonly prospective: Prospective;
  /** Working context per directory (E1) — never memory. See `handoff/`. */
  readonly handoffs: Handoffs;
  /** Dreaming (2026-09-26, `dream/`): the ask, the bundle, the changes, the journal, undo. */
  readonly dreams: Dreams;
  /** Reflection (2026-09-27, `dream/reflect.ts`): the waking self — entry, page, share, marks. */
  readonly reflections: Reflections;
  /** One predicate, one definition: the store's. Never re-derived here. */
  readonly observer: boolean;

  /** Undefined when no embedder was wired, and under observer. See below. */
  private readonly vectors: VectorSource | undefined;
  /** The host's `pageWriter.mode` (`session` when absent): who runs the nightly writer. */
  private readonly pageWriterModeOpt: PageWriterMode;
  /** "Same as" links on (S2; `CounterpartOptions.sameLinks`): false on a host that set them off. */
  readonly sameLinksOn: boolean;
  /** "Coming up" names the next dated items (`CounterpartOptions.comingUpAhead`): false everywhere but hosted. */
  readonly comingUpAhead: boolean;
  /** The package version this process runs, when the adapter said (`CounterpartOptions.build`). */
  private readonly build: string | null;
  private reportedBudget: number | null;
  private readonly onEvent: ((e: CounterpartEvent) => void) | undefined;
  private readonly nowFn: () => number;
  private readonly ring: CounterpartEvent[] = [];
  /**
   * THE BRIEFING COLLECTOR, and the seam `self.briefing` is written from.
   *
   * Null except for the span of one `runCycle()` call. `self/` emits
   * `self.briefing.trim` per trimmed id and `self.briefing.rendered` with the
   * lane counts; both arrive through the SELF relay wired in the constructor
   * below — not through `selfRenderer`'s own `onEvent`, which carries only the
   * no-budget refusal. Arming a field for the cycle and reading it after is the
   * cheapest seam that is also honest about scope: the alternative, filtering
   * this root's ring afterwards, cannot tell this boundary's render from the
   * previous one in a long-lived process, and the alternative on the other side
   * — appending from inside `self/` — is not available at all, because `self/`
   * holds no store handle and must not grow one (SEAMS G).
   */
  private briefingEvents: CounterpartEvent[] | null = null;
  /** What the night may not read, as the host's folder setting last said (`fenceNight`). */
  private nightClosed: ReadonlySet<string> = NOTHING_CLOSED;
  /**
   * WHAT THE WAKE BEING DELIVERED LISTS UNDER "Still open:" (2026-10-10), set
   * for the length of one delivery when the wake was assembled at session
   * start (`assembleWake`): the handoff's "since" line reads it in place of
   * the published bundle's (`THREADS_SHOWN_KEY`), so it leaves out what THIS
   * wake says is open. Null otherwise.
   */
  private deliveredThreads: Set<string> | null = null;
  /** True for the length of one delivery; the chapter walk it made, kept
   *  for the rest of it (`chaptersInWindow`). */
  private delivering = false;
  /**
   * EACH EPISODE ONCE, AND AT LEAST ONCE (2026-10-20, review of #536): the
   * episode a delivery's Yesterday line left to "Last here" (`yesterdayFor`),
   * and whether the line is to keep it after all — set by `wake` when the
   * splice would carry no "Last here" (`carriesLastHere`). Delivery-scoped.
   */
  private yesterdayLeftOut: string | null = null;
  private yesterdayKeepsNewest = false;
  private deliveryWalk: { day: number; chapters: Map<string, ChapterHere> } | null = null;

  private constructor(opts: CounterpartOptions) {
    // THE PATH GUARD, BEFORE ANYTHING OPENS (scar §2.13), and the folder read
    // from the caller's own options (`paths.ts#chosenDir`): what reaches the
    // store below is rebuilt, and a mistake in the argument would be gone.
    const dir = chosenDir(opts);
    this.observer = isObserver(opts);
    this.pageWriterModeOpt = opts.pageWriterMode ?? "session";
    this.sameLinksOn = opts.sameLinks !== "off";
    this.comingUpAhead = opts.comingUpAhead === true;
    this.build = typeof opts.build === "string" && opts.build.length > 0 ? opts.build : null;
    this.onEvent = opts.onEvent;
    this.nowFn = opts.now ?? ((): number => Date.now());
    this.reportedBudget = opts.budgetBytes ?? null;

    this.store = Store.open({
      observer: this.observer,
      // THE PROVENANCE CLOCK, handed down (§I7). One clock per session, and the
      // store is the thing that writes dates — so it gets the same function the
      // recall, self, prospective and span-buffer halves already got, and a
      // seeded or replayed brain stops stamping the run day on every row.
      now: this.nowFn,
      dir,
      ...(opts.embed === undefined ? {} : { embed: opts.embed }),
      ...(opts.retentionDays === undefined ? {} : { retentionDays: opts.retentionDays }),
      ...(opts.snapshotsDir === undefined ? {} : { snapshotsDir: opts.snapshotsDir }),
      ...(opts.timeZone === undefined ? {} : { timeZone: opts.timeZone }),
      ...(opts.personCards === "off" ? { personCards: "off" as const } : {}),
      ...(opts.walPages === undefined ? {} : { walPages: opts.walPages }),
      onEvent: (e: StoreEvent) => this.relay("store", e),
    });

    // THE VECTOR SOURCE (bridge `VectorSource`), assembled from the two halves
    // the host injected and the ONE thing only this file holds: the store the
    // context slice is read from. Absent both halves it stays undefined and the
    // gates behave exactly as they did before an embedder existed.
    //
    // NOT UNDER OBSERVER. An instrument opens no sockets: embedding a text is
    // egress, it costs money, and observer mode's rule is that a stood-down
    // instrument leaves the world as it found it (docs/observer-mode.md, scar
    // E7). The stand-down is visible — `novelty.reason` stays `no-chunk-vector`.
    const embed = opts.embed;
    const live = opts.vectors;
    this.vectors =
      this.observer || (embed === undefined && live === undefined)
        ? undefined
        : {
            vector: async (title, content) =>
              live === undefined
                ? embed?.(indexTextOf(title, content)) ?? null
                : live.vector(indexTextOf(title, content)),
            // One batched call for a whole chunk's mints. Without a live half
            // there is nothing to warm — the cache is whatever it already was.
            warm: async (items) => {
              if (live === undefined) return;
              await live.warm(items.map((i) => indexTextOf(i.title, i.content)));
            },
            // E(m): the K nearest memories this brain already holds. K is
            // `physics/`'s CAL number, imported — a size chosen here would be a
            // threshold with no home (the rule at the top of this file).
            context: (vec) => this.store.neighbourVectors(vec, PHYSICS.K_NEAREST),
          };

    // SEAMS E: `schemas/` may not import `associate/`, so the retarget callback
    // is injected — which means the edge graph must exist FIRST. Without this
    // line a revision leaves its successor cold (scar §2.2, live until wired).
    this.associate = new Associate({
      store: this.store,
      onEvent: (e) => this.relay("associate", e),
    });
    this.schemas = Schemas.open({
      store: this.store,
      retarget: (oldId, newId, day) => {
        this.associate.retargetOnSupersede(oldId, newId, day);
      },
      onEvent: (e) => this.relay("schemas", { at: e.at, name: e.event, ...(e.ref === undefined ? {} : { ref: e.ref }), ...(e.data === undefined ? {} : { data: e.data }) }),
    });
    // v12 (2026-10-03): WHAT A MEMORY NAMES, linked at every write. The store
    // cannot import `schemas/`, so the finder is handed to it here, and every
    // door that writes a memory — this file's, `dream/`'s, `self/`'s — links
    // through the same one. Then, once per store, the memories written before.
    this.store.findSubjectsWith((text) => this.schemas.subjectsIn(text));
    if (!this.observer) this.backfillSubjects();
    // Once per store, the links regrown chapter copies were left holding
    // before a regrowth carried them (2026-10-09).
    if (!this.observer) this.relinkRegrownCopies();
    // …and the links corrected memories were left holding before the one
    // door carried them (2026-10-11, Group 2b).
    if (!this.observer) this.relinkCorrected();
    // Once per store, the memories whose reminder moved before a move wrote
    // its own row (2026-10-11, Group 2b): each steps back behind its holder.
    if (!this.observer) settleMovedReminders(this.store, { retarget: this.retargetLinks });
    // Once per store, the starter memories v2 changed, where still in v1's
    // words (HD1, 2026-11-04; `told.ts#reviseTold`). After the subject finder
    // above: a revise relinks what the new words name. And once per change of
    // surface, the starters still in the other surface's words (EX1: a hosted
    // export opened locally), when this door says which surface it serves.
    if (!this.observer) this.reviseToldOnce(opts.toldSurface);
    // SEAMS H: the REAL battery, so `self/`'s refusing default is unreachable.
    this.self = new Self({
      store: this.store,
      gate: episodeGate(),
      // The relay, plus the one tap the durable briefing row is read from. The
      // tap is inert whenever `briefingEvents` is null, which is everywhere but
      // inside a boundary's cycle.
      onEvent: (e) => {
        if (this.briefingEvents !== null && e.name.startsWith(SELF_BRIEFING_EVENT)) {
          this.briefingEvents.push({ ...e });
        }
        this.relay("self", e);
      },
      onMemoryMinted: (m) => this.creditNamedIn(m.title, m.body, m.day, m.id, "episode"),
      // A CHAPTER'S SUMMARY stands for the chapter's words (2026-10-15): the
      // cards they name are credited to it and linked to it as subjects, as
      // the full copy's were — a summary names fewer people than its chapter.
      onSummaryNamed: (m) => this.summaryNamed(m),
      // SEAMS E once more: a regrown chapter copy inherits its archived copy's
      // links, as a revision's successor and a dream merge's memory do.
      retarget: (oldId, newId, day) => {
        this.associate.retargetOnSupersede(oldId, newId, day);
      },
      now: this.nowFn,
      ...(opts.selfTunables === undefined ? {} : { tunables: opts.selfTunables }),
      // A (2026-12-04): the story reserve, with the look-back, on the host's word.
      ...(opts.lookBack === true ? { storyReserve: true } : {}),
    });
    this.recall = new Recall({
      store: this.store,
      ...(this.reportedBudget === null ? {} : { budgetBytes: this.reportedBudget }),
      onEvent: (e) => this.relay("recall", e),
      now: this.nowFn,
      ...(opts.recallTunables === undefined ? {} : { tunables: opts.recallTunables }),
    });
    // CRAFT TRAVELS FROM TODAY ON (review of #572): the first writable open
    // with `PROJECTS_TRAVEL` on records the lived day; skills born before it
    // keep their folder (`self/work.ts#craftSince`). Once per store.
    if (!this.observer && this.self.tunables.PROJECTS_TRAVEL && this.store.getMeta(CRAFT_SINCE_KEY) === undefined) {
      try {
        this.store.setMeta(CRAFT_SINCE_KEY, String(this.store.livedDay()));
      } catch {
        /* the next open records it */
      }
    }
    this.prospective = new Prospective({
      store: this.store,
      onEvent: (e) => this.relay("prospective", e),
      now: this.nowFn,
    });
    // The same battery the journal and the self page pass (SEAMS H): a handoff
    // is prose written in a hurry at the end of a session, which is exactly the
    // kind of text a credential gets pasted into.
    this.handoffs = new Handoffs({
      store: this.store,
      gate: episodeGate(),
      observer: this.observer,
      onEvent: (e) => this.relay("handoff", e),
      now: this.nowFn,
      // The "since" line beside the pointer (2026-10-09): nothing a later one
      // settled over.
      settled: () => settledOver(this.store),
      // …and nothing the published wake already lists under "Still open:"
      // (review of #332): one place for an open question.
      listed: () => this.deliveredThreads ?? threadsShown(this.store),
      // A handoff that mentions a deleted memory, shown without those sentences until the night (DEL1).
      shown: (h) => {
        const keys = pendingKeys(this.store).handoffs.get(h.id);
        if (keys === undefined) return h;
        const cut = cutSentences(h.body, (x) => keys.has(claimKey(x)));
        if (cut.cut === 0) return h;
        return cut.body.trim().length === 0 ? null : { ...h, body: cut.body, bytes: byteLength(cut.body) };
      },
    });
    this.spans = new SpanBuffer({
      dir: this.store.dir,
      observer: this.observer,
      day: () => this.store.livedDay(),
      now: this.nowFn,
      onEvent: (e) => this.relay("remember", e),
      // The raw buffer crosses the same secrets scan a memory does (SX1), before
      // anything is hashed or written: a turn at Stop, a note's own line.
      redact: (text) => scanSecrets(text, "raw"),
    });

    // DREAMING. Every word a dream writes is REDACTED of credentials before it
    // is stored — the secrets scan the battery runs, without the battery's
    // length and shape gates: a dream's words are a rewording of memories that
    // already crossed the full battery, and a one-line journal, a nomination's
    // reason or a merged sentence is short by nature (the full gate refused
    // them `content-too-short`). Text that was nothing but a credential is
    // refused. A merge hands its originals' links to the merged memory through
    // `associate/`'s retarget, which had no caller until now.
    // WHAT A STALE BUNDLE IS READ AS (WS1, 2026-12-09): a fresh assembly
    // with the deny-list, for a reader that names no folder (the dashboard,
    // the dream), so every gate that fails closed for an unknown reader does.
    this.self.onStaleWake(() => this.staleAssembly());
    this.dreams = new Dreams({
      store: this.store,
      observer: this.observer,
      gate: (text) => {
        const redacted = redactSecrets(text);
        return redacted.replace(/\[REDACTED[^\]]*\]/g, "").trim().length === 0
          ? { ok: false, reason: "only-a-credential" }
          : { ok: true, text: redacted };
      },
      page: () => this.self.nightPage()?.body ?? null,
      // Through the one read of the bundle (WS1): never the words of a memory held or removed since it was composed.
      // Nor the page's sentences a night isn't shown: the wake carries the page whole.
      wake: () => (this.self.nightCuts() ? null : (this.self.publishedText() ?? null)),
      today: () => this.store.today(),
      holds: (at) => meetingDay(this.store, at),
      retarget: (oldId, newId, day) => {
        this.associate.retargetOnSupersede(oldId, newId, day);
      },
      // A dream's links go through the edge module's rules (2026-09-28).
      link: (pairs, weight, day) => this.associate.propose(pairs, weight, day),
      emit: (name, ref, data) => this.emit(name, ref, data),
      ownerName: () => this.ownerDisplayName(),
      closed: () => this.nightClosed,
    });

    // REFLECTION (2026-09-27). The same credential scan as a dream's words.
    // The page is rewritten through the one seam (`Self#revisePage`), BY
    // `reflection` since 2026-09-28 — its own author, not the nightly
    // writer's: the writer runs just before it in the same nightly run, both
    // may write the page for now, and the version history tells them apart.
    // It records no page-writer run any more (that row was what made the old
    // SessionStart writer stand down; the writer is in the run now, and the
    // row would say the writer revised on a night it may have refused).
    this.reflections = new Reflections({
      store: this.store,
      observer: this.observer,
      gate: (text) => {
        const redacted = redactSecrets(text);
        return redacted.replace(/\[REDACTED[^\]]*\]/g, "").trim().length === 0
          ? { ok: false, reason: "only-a-credential" }
          : { ok: true, text: redacted };
      },
      page: () => this.self.nightPage()?.body ?? null,
      pageInfo: () => {
        const p = this.self.nightPage();
        return p === null ? null : { version: p.version, by: p.by, revisedOn: p.revisedOn, bytes: p.bytes };
      },
      pageWrites: opts.pageWriterMode !== "off",
      pageRoom: () => this.self.nightRoom(this.self.tunables.PAGE_ROOM_BYTES),
      // The host's morning-share setting (2026-11-13, an experiment): absent, on and uncapped.
      ...(opts.shares === undefined && opts.sharesPerWeek === undefined
        ? {}
        : { shares: { mode: opts.shares === "off" ? ("off" as const) : ("on" as const), ...(opts.sharesPerWeek === undefined ? {} : { perWeek: opts.sharesPerWeek }) } }),
      // A (2026-12-04): the look-back and the story reserve, on the host's word. Absent: neither.
      ...(opts.lookBack === true ? { lookBack: { reserve: () => this.self.storyReserve() } } : {}),
      today: () => this.store.today(),
      closed: () => this.nightClosed,
      ownerName: () => this.ownerDisplayName(),
      dreamLine: (dreamId) => this.dreams.handBackOf(dreamId),
      writePage: (body, o) => {
        const common = {
          by: "reflection" as const,
          reason: o.reason,
          session: o.session,
          ...(o.model === null ? {} : { model: o.model }),
        };
        // The page with its short version, or — `body: null` — the short
        // version alone, added to the page as it stands (2026-10-10).
        const written =
          body === null
            ? this.self.addPageShort(o.short ?? "", { ...common, ...(o.ifVersion === undefined ? {} : { ifVersion: o.ifVersion }) })
            : this.self.revisePage(body, {
                ...common,
                ...(o.short === undefined ? {} : { short: o.short }),
                ...(o.trace === undefined ? {} : { trace: o.trace }),
                ...(o.setDown === undefined || o.setDown.length === 0 ? {} : { setDown: o.setDown }),
              });
        const roomNote = pageRoomNote(
          written,
          this.self.tunables.PAGE_ROOM_BYTES,
          "call finish again with page.short alone (the entry and the page stand)",
        );
        // HELD TO ITS LANE, SAID (2026-10-23, `self.PAGE_SPLIT`): the sections
        // it sent that the page writer's, kept as they stood.
        const kept = written.laneKept ?? [];
        const laneNote =
          kept.length === 0
            ? null
            : `Kept as it stood: ${kept.map((h) => (h.startsWith("the words") ? h : `"## ${h}"`)).join(", ")} — tonight the reflection writes "## Core" alone, and day's end the rest.`;
        // WHAT IT SET DOWN, SAID (PG1, `self/set-down.ts`).
        const setDownSaid = setDownNote(written.setDown);
        const note = [roomNote, laneNote, setDownSaid].filter((n): n is string => n !== null && n.length > 0).join(" ") || null;
        return written.written && written.version !== null
          ? { ok: true, version: written.version, note, ...(written.traced === undefined ? {} : { unmatched: written.traced.unmatched }) }
          : written.reason === "past-room"
            ? // HELD TO THE ROOM (2026-10-20): the numbers and the words to cut by.
              {
                ok: false,
                reason: written.reason,
                bytes: written.bytes,
                limit: written.overRoom ?? this.self.tunables.PAGE_ROOM_BYTES,
                note: pastRoomWords(written.bytes, written.overRoom ?? this.self.tunables.PAGE_ROOM_BYTES),
              }
            : written.reason === "too-large"
            ? { ok: false, reason: written.reason, bytes: written.bytes, limit: this.self.tunables.PAGE_MAX_BYTES, note }
            : { ok: false, reason: written.reason, note };
      },
      emit: (name, ref, data) => this.emit(name, ref, data),
      // BELIEFS (wave 2 lane C, 2026-10-21): what it is shown on the subjects
      // in play, and the doors it births, files and retires through.
      schemas: this.schemas,
    });

    if (opts.identity !== undefined) this.self.ensureIdentityCore(opts.identity);
  }

  static open(opts?: CounterpartOptions): Counterpart {
    return new Counterpart(arguments.length === 0 ? {} : (opts as CounterpartOptions));
  }

  close(): void {
    this.store.close();
  }

  /** The ceiling the host reported, or null. Checkable, never assumed (§2.18). */
  budgetBytes(): number | null {
    return this.reportedBudget;
  }

  events(name?: string): CounterpartEvent[] {
    return this.ring.filter((e) => name === undefined || e.name === name).map((e) => ({ ...e }));
  }

  // ── wake ───────────────────────────────────────────────────────────────────

  /**
   * Read what the previous boundary published, and record what the host says it
   * can carry. Zero model calls, zero network, no state written (§1 G1); the
   * ranking's cost was paid by the previous boundary. A DELIVERY assembles the
   * lanes that are plain reads for this moment (`assembleWake`, 2026-10-10).
   *
   * The ceiling is REPORTED here rather than configured here. A host that
   * reports none gets a tripwire event and a brain that will refuse to render a
   * briefing at the next boundary — loudly, rather than composing to a number
   * nobody chose.
   *
   * **`here` is the handoff pointer's whole reason to be a parameter** (E1). One
   * bundle is published per store and read by sessions in every directory, so
   * WHICH directory this session opened in is a delivery-time fact, like the
   * date and the store's size. `self/` knows nothing about scopes and gains
   * nothing here: the pointer is composed by `handoff/`, spliced by
   * `self/briefing.ts#spliceBeforeSentinel`, and joined to the two at this root,
   * which is the one place that holds both.
   */
  wake(budgetBytes?: number, delivery?: WakeDelivery, here?: WakeHere): WakeOutcome {
    if (budgetBytes === undefined) {
      this.emit("counterpart.budget.unreported", undefined, { had: this.reportedBudget });
    } else {
      this.reportedBudget = budgetBytes;
      this.emit("counterpart.budget.reported", undefined, { budgetBytes });
    }
    // THE WAKE'S SHAPE (WK2, 2026-10-30; `self.WAKE_SHAPE`, off by default): one
    // composer for this delivery, from reads only, replacing the road below.
    // Null — no budget or date, a ceiling too small, anything that throws —
    // takes the road below, as if the switch were off, and a ring event says so.
    if (delivery !== undefined && this.reportedBudget !== null && this.wakeShapeOn()) {
      const shaped = this.shapedWake(delivery, here, this.reportedBudget);
      if (shaped !== null) {
        this.emit("counterpart.wake", undefined, {
          ok: shaped.result.ok,
          reason: shaped.result.reason,
          bytes: shaped.result.bytes,
          preface: shaped.result.preface !== null,
          budgetBytes: this.reportedBudget,
        });
        return {
          ...shaped.result,
          budgetBytes: this.reportedBudget,
          lined: shaped.lined,
          threads: shaped.threads,
          stillOpenShown: shaped.threads,
          ...(shaped.tagged ? { tagged: true } : {}),
          ...(shaped.cards === undefined ? {} : { cards: shaped.cards }),
          shape: { sections: shaped.sections, page: shaped.page, assembled: true },
        };
      }
    }
    // `delivery` present means THIS read is an injection: the bundle gets the
    // preface that states which system, which day, which date and what size —
    // the facts the body was composed too early to know. A read that is not a
    // delivery (the dashboard, replay) gets the published bundle untouched.
    // THE WAKE ASSEMBLED NOW (2026-10-10): at a delivery, "Still open",
    // "Arriving:", the Yesterday line and the page are read for this moment
    // and composed by the same rules as the published bundle, around what
    // it showed of the stateful lanes (`assembleWake`). Null — a bundle an
    // older build published, no budget, another ceiling, anything that
    // throws — delivers the published bundle as it always was.
    let withPointer: WakeResult;
    // The ids the assembled wake listed as a line (#489 C): the host's
    // adapter writes them to the lookup ledger, since a wake writes nothing.
    let lined: readonly string[] = [];
    // The open threads it kept (context priming, 2026-10-19): the host records
    // them for this session, as part of what is open here.
    let threads: readonly string[] = [];
    let tagged = false;
    let assembledHere = false;
    let openShown: readonly string[] = [];
    let cards: StartCardsShown | null = null;
    this.delivering = delivery !== undefined;
    try {
      this.yesterdayLeftOut = null;
      this.yesterdayKeepsNewest = false;
      let assembled = delivery === undefined ? null : this.assembleWake(delivery, here);
      // A BUNDLE OLDER THAN A HOLD OR A REMOVAL (WS1) is never delivered as it
      // is: where the assembly declined (no budget, no date, another
      // ceiling), it is assembled again under the published room, for this
      // reader, with the deny-list. Null even so: `Self#wake` reads it
      // through `publishedText`, which stands the least wake in for it.
      const relaxed = delivery !== undefined && assembled === null && briefingStale(this.store);
      if (relaxed) assembled = this.assembleWake(delivery, here, true);
      // THE PUBLISHED BUNDLE DELIVERED AS IT IS (P1, 2026-10-25) takes the
      // same "Might be relevant" read as the assembly: a chapter's summary
      // from a folder this reader may not be shown is taken out. A delivery
      // that names no folder fails closed (`hintKeptOut` with nothing known).
      // What "Coming up" names (`comingUpAhead`) is said there, not under "Might be relevant" too.
      const coming = this.comingUpAhead && assembled === null && delivery?.date !== undefined ? comingUpAt(this, delivery.date, here) : null;
      const keptOut = (id: string): boolean => coming?.named.has(id) === true || this.hintKeptOut(id, here ?? {});
      // And its Yesterday line (review of P1; self INTERFACE-GAPS §14): the
      // published one names every folder's chapters, for no reader; this
      // reader's gated line takes its place (`yesterdayFor` with a reader, the
      // assembly's gate), and a start with no date gets none. Asked by
      // `Self#wake` only when it delivers the published bundle.
      const dayForms = (): string[] => {
        const y = this.yesterdayFor(delivery?.date, { here });
        return y.yesterday === undefined ? [] : [y.yesterday, ...(y.yesterdayShorter ?? [])];
      };
      let result = delivery === undefined ? this.self.wake() : this.self.wake(delivery, assembled?.text, keptOut, dayForms, coming?.lane);
      const lean = delivery === undefined || assembled === null ? null : this.leanerWake(result, assembled, delivery, here, relaxed);
      if (delivery !== undefined && lean !== null) {
        assembled = lean;
        this.namesAlone = true;
        result = this.self.wake(delivery, lean.text);
      }
      this.deliveredThreads = assembled === null ? null : new Set(assembled.kept.threads);
      // AT LEAST ONCE (review of #536): the Yesterday line left its newest
      // episode to "Last here", but when the splice will carry no "Last here"
      // (no room this time, measured on 10 of 61 full-wake ceilings with no
      // handoff here) the episode would be in no line. The wake is then
      // assembled again with the line keeping it — reads only, so the second
      // assembly costs time and writes nothing.
      if (delivery !== undefined && assembled !== null && this.yesterdayLeftOut !== null && !this.carriesLastHere(result, here)) {
        // The line's own no-room row, as the splice would have left it.
        this.noteLastHereNoRoom(this.yesterdayLeftOut, { budget: this.reportedBudget, was: result.bytes, besideHandoff: false });
        this.yesterdayKeepsNewest = true;
        const again = this.namesAlone ? this.self.withNamesAlone(() => this.assembleWake(delivery, here, relaxed)) : this.assembleWake(delivery, here, relaxed);
        if (again !== null) {
          assembled = again;
          result = this.self.wake(delivery, again.text);
          this.deliveredThreads = new Set(again.kept.threads);
        }
      }
      lined = assembled?.lined ?? [];
      threads = assembled?.kept.threads ?? [];
      assembledHere = assembled !== null;
      // What this delivery listed under "Still open" (the putty): the published bundle's when it went as it was.
      // None when the bundle was stale and nothing assembled (WS2): `publishedText` stood the least wake in, which lists none.
      openShown = delivery === undefined || !result.ok || (relaxed && assembled === null) ? [] : assembled !== null ? threads : [...threadsShown(this.store)];
      withPointer = delivery === undefined ? result : this.addHandoffPointer(result, here);
      // THE PROJECT LINE (lane E, an experiment): last, in what room is left.
      if (delivery !== undefined) withPointer = this.withProjectLine(withPointer, here);
      // PERSON CARDS (PEOPLE-2; off by default), in their own room.
      if (delivery !== undefined && here?.cards !== undefined && withPointer.ok) {
        const placed = this.withStartCards(withPointer, here, here.cards, openShown);
        withPointer = placed.result;
        cards = placed.cards;
        const took = new Set(cards?.displaced.open.ids ?? []);
        if (took.size > 0) {
          lined = lined.filter((id) => !took.has(id));
          threads = threads.filter((id) => !took.has(id));
          openShown = openShown.filter((id) => !took.has(id));
        }
      }
      // ONE TAG (2026-10-20): the host's fields go into the head tag AFTER
      // the furniture is spliced, and only when the whole still fits the
      // ceiling; otherwise the head is left as it was and the host carries
      // them in a tag of its own (`tagged` false). After, not before (review
      // of #536): put in first, they took the room "Last here" was spliced
      // into, and since the Yesterday line leaves that line's episode to it,
      // the episode was then in no line at all — on 8 of 61 ceilings from
      // 8,700 to 9,300 in a full fixture. The fields are cosmetic; the line
      // is not.
      const fields = here?.headFields ?? [];
      if (delivery !== undefined && withPointer.ok && fields.length > 0) {
        const head = withHeadFields(withPointer.text, fields);
        const budget = this.reportedBudget;
        if (head.applied && (budget === null || head.bytes <= budget)) {
          withPointer = { ...withPointer, text: head.text, bytes: head.bytes, sentinel: head.sentinel };
          tagged = true;
        }
      }
    } finally {
      this.deliveredThreads = null;
      this.namesAlone = false;
      this.delivering = false;
      this.deliveryWalk = null;
      this.yesterdayLeftOut = null;
      this.yesterdayKeepsNewest = false;
    }
    this.emit("counterpart.wake", undefined, {
      ok: withPointer.ok,
      reason: withPointer.reason,
      bytes: withPointer.bytes,
      preface: withPointer.preface !== null,
      budgetBytes: this.reportedBudget,
    });
    return {
      ...withPointer,
      budgetBytes: this.reportedBudget,
      lined,
      threads,
      ...(delivery === undefined ? {} : { stillOpenShown: openShown }),
      ...(tagged ? { tagged } : {}),
      ...(cards === null ? {} : { cards }),
      ...(delivery === undefined ? {} : { shape: { ...boundaryPart.wakeShape(withPointer.text), assembled: assembledHere } }),
    };
  }

  /**
   * IS THE WAKE'S SHAPE ON FOR THIS STORE (WK2)? The store's own word
   * (`counterparts wake-shape on|off`, `WAKE_SHAPE_KEY`), else `self.WAKE_SHAPE`.
   * A meta row, so one store can read it on every host at once. Never throws: a
   * store that will not answer is the switch's default.
   */
  wakeShapeOn(): boolean {
    try {
      const said = (this.store.getMeta(WAKE_SHAPE_KEY) ?? "").trim();
      if (said === "on") return true;
      if (said === "off") return false;
    } catch {
      /* the default, below */
    }
    return this.self.tunables.WAKE_SHAPE;
  }

  /** The shaped delivery, or null for the road below; what threw is a ring event. */
  private shapedWake(delivery: WakeDelivery, here: WakeHere | undefined, budget: number): ReturnType<typeof shapedDelivery> {
    const started = performance.now();
    try {
      const out = shapedDelivery(this, delivery, here, budget);
      if (out === null) this.emit("counterpart.wake.shape.declined", undefined, { budget });
      else this.emit("counterpart.wake.shaped", undefined, { ms: performance.now() - started, bytes: out.result.bytes, page: out.page ?? "" });
      return out;
    } catch (err) {
      this.emit("counterpart.wake.shape.failed", undefined, { code: errCode(err) });
      return null;
    }
  }

  /** The head tag with the host's fields, when the whole still fits (ONE TAG), or null. */
  private headFieldsOn(result: WakeResult, fields: readonly string[], budget: number | null): WakeResult | null {
    const head = withHeadFields(result.text, fields);
    if (!head.applied || (budget !== null && head.bytes > budget)) return null;
    return { ...result, text: head.text, bytes: head.bytes, sentinel: head.sentinel };
  }

  /**
   * THE WAKE, ASSEMBLED AT SESSION START (2026-10-10; Mike approved the option
   * that day, details b2's and random-f8's). The published bundle was composed
   * at the last turn-end — the evening before, for a morning's first sessions
   * — so its Yesterday line named the day before yesterday, and a note's open
   * question or reminder waited for the next render. Now the lanes that are
   * plain reads are read for THIS moment and THIS date: "Still open" (an
   * indexed read of the open memories), "Arriving:" (`prospective/`'s horizon
   * for the session's date), the Yesterday line (`yesterdayFor`) and the page;
   * "Who I am", craft and "Nearby" are what the published bundle showed,
   * because showing them writes state the turn-end owns (the rotation's
   * stamps, Nearby's habituation). Plus the "Today, elsewhere" line
   * (`elsewhereFor`). Composed by `Self#assemble` under the published room,
   * by the published rules (`ROOM_ORDER`, the page's ladder).
   *
   * Reads only (self CONTRACT §5 G1): no scan of the store, no model, no
   * embedding, no write — a ring event says what it cost. Null when there is
   * nothing to assemble from or anything throws; the caller then delivers the
   * published bundle, exactly as before. A damaged published bundle is
   * delivered as found, so its damage stays readable.
   */
  private assembleWake(delivery: WakeDelivery, here?: WakeHere, relaxed = false): BriefingResult | null {
    // RELAXED (WS1): for a published bundle older than a hold or a removal,
    // which may not be delivered as it is. The room is the published one
    // (`WakeShown`: its ceiling and budget), whatever the host reported or
    // did not, and the date is today's when the delivery named none.
    const shown = relaxed ? wakeShown(this.store) : null;
    const budget = relaxed ? (shown?.ceiling ?? null) : this.reportedBudget;
    const at = delivery.date ?? (relaxed ? this.store.today() : undefined);
    if (budget === null || at === undefined || !isDay(at)) return null;
    const started = performance.now();
    try {
      const stored = this.store.getMeta(BRIEFING_KEY);
      if (stored === undefined || stored.length === 0 || !readSentinel(stored).intact) return null;
      const day = this.store.livedDay();
      // Read today, so a plain reminder is due today only on its own date
      // (2026-10-20, `horizonFor`'s `readToday`), not the day before it too.
      const read = horizonFor(this.prospective, at, day, { readToday: READ_TODAY_AT_START });
      const asked = here?.ownDatesOnly === true ? this.ownDates(read, here) : read;
      // FIRST CLAIM ON THE SESSION-START ROOM (2026-10-12, RANDOM's ruling,
      // lightly held): a dated item due today or within the next few days
      // takes room before "Last here", "Last said here", "Today, elsewhere"
      // and the older handoffs (`HorizonItem.near`). Not one in its grace
      // days (RANDOM, review of #445): "was due" waits its ordinary turn. Bounded by date, so
      // a long lane of far dates does not empty the furniture.
      const horizon = asked.items.map((i) => (nearDue(i.due, at) ? { ...i, near: true } : i));
      const out = this.self.assemble({
        day,
        at,
        ceilingBytes: budget,
        publishedHash: hashText(stored),
        horizon,
        ...(asked.more.length === 0
          ? {}
          : { horizonMore: asked.more, horizonMoreItems: asked.moreItems.map((i) => (nearDue(i.due, at) ? { ...i, near: true } : i)) }),
        ...this.dayLinesFor(at, here),
        ...this.elsewhereFor(at, here),
        // Whoever reads: a delivery that names no folder keeps out every
        // other folder's summary (P1: fail closed where the reader is unknown).
        hintKeptOut: (id: string) => this.hintKeptOut(id, here ?? {}),
        // "Still open" for this reader (O2): this folder's first, another
        // folder's work left out; a delivery naming no folder fails closed.
        reader: this.threadReader(here?.scope, here?.exportsFrom),
        // Still open on the raise schedule (the putty, 2026-11-13; `owner-waits.ts#laneHeld`).
        laneHeld: laneHeld(this.store, day),
      });
      if (out === null) return null;
      this.emit("counterpart.wake.assembled", undefined, {
        ms: performance.now() - started,
        bytes: out.bytes,
        threads: out.kept.threads.length,
        horizon: out.kept.horizon.length,
        elsewhere: out.elsewhere !== undefined,
        page: out.page?.rung ?? "",
        // What it counted rather than listed, and what it left unsaid
        // (2026-10-12). Ring only: a session start writes no `self.briefing` row.
        counted: Object.values(out.more).reduce((n, k) => n + (k ?? 0), 0),
        untold: Object.values(out.untold).reduce((n, k) => n + (k ?? 0), 0),
        quiet: Object.values(out.quiet).reduce((n, k) => n + (k ?? 0), 0),
      });
      return out;
    } catch (err) {
      this.emit("counterpart.wake.assemble.failed", undefined, { code: errCode(err) });
      return null;
    }
  }

  /** What is coming up without another folder's work (`WakeHere.ownDatesOnly`): listed and counted alike. */
  private ownDates(read: ReturnType<typeof horizonFor>, here: WakeHere): ReturnType<typeof horizonFor> {
    const away = this.plainAway([...read.items.map((i) => i.id), ...read.more], here.scope, here.exportsFrom);
    const mine = (i: { readonly id: string }): boolean => !away.has(i.id);
    return { items: read.items.filter(mine), more: read.more.filter((id) => !away.has(id)), moreItems: read.moreItems.filter(mine), toldItems: read.toldItems.filter(mine) };
  }

  /**
   * A STALE BUNDLE, ASSEMBLED FOR A READER THAT IS NOT A DELIVERY (WS1): the
   * dashboard's views and the night's dream read the published bundle with no
   * folder and no date. Today's date, the published room, no folder (so a
   * gate that fails closed does). Reads only; the delivery state the assembly
   * leaves is put back, so a read between deliveries changes none of it.
   */
  private staleAssembly(): string | null {
    const left = this.yesterdayLeftOut;
    const keeps = this.yesterdayKeepsNewest;
    try {
      return this.assembleWake({}, undefined, true)?.text ?? null;
    } finally {
      this.yesterdayLeftOut = left;
      this.yesterdayKeepsNewest = keeps;
    }
  }

  /**
   * THE "TODAY, ELSEWHERE" LINE for a session starting on `at` in
   * `here.scope` (2026-10-10): the other directories worked in today, from
   * the host's session registry (when, live or ended), the store's count of
   * memories written there today, and today's newest chapter there.
   *
   * THE GATES, held firmly (the brief's privacy lines):
   *   - a directory is named only when the host's scope setting lets its
   *     chapters be named elsewhere (`exportsFrom`) — with no way to ask,
   *     there is no line;
   *   - this session's own directory, this session, and the nightly run's
   *     directory (the store's own) are never named — "Last here" and the
   *     handoffs speak for this directory — except, since 2026-10-20, the
   *     other sessions still open in it, by id and work titles, in a clause
   *     of their own ("Here, also open:", `hereSessions`);
   *   - a chapter's title only on the "About me, from another directory"
   *     line's gate: a copy marked about me, us or the owner — never one the
   *     line already names;
   *   - memories as counts, and since 2026-10-20 (Mike's go, an experiment)
   *     one or two of today's by title a directory (`elsewhereTitles`): never
   *     one marked about me, us or the owner, this session's own, or one this wake
   *     lists under "Still open"; never a word of a span or a handoff's body.
   *
   * Empty when there is nothing to say; never throws.
   */
  private elsewhereFor(at: string, here?: WakeHere): { elsewhere?: string; elsewhereShorter?: string[] } {
    const gate = this.elsewhereGate(here);
    if (gate === null) return {};
    try {
      const { named, reader } = gate;
      const zone = this.store.zone();
      const since = startOfLocalDay(at, zone);
      const until = startOfLocalDay(addDays(at, 1), zone);
      type Dir = { scope: string; firstAt: number | null; lastAt: number | null; live: boolean; chapter: ChapterHere | null; memories: number; titles: MemoryHere[] };
      const dirs = new Map<string, Dir>();
      const dirOf = (scope: string): Dir => {
        const key = gate.norm(scope);
        let d = dirs.get(key);
        if (d === undefined) {
          d = { scope: key, firstAt: null, lastAt: null, live: false, chapter: null, memories: 0, titles: [] };
          dirs.set(key, d);
        }
        return d;
      };
      // AN OPEN DIRECTORY IS ITS OPEN SESSIONS (2026-10-26, the 07:14 wake that
      // read "~/counterparts-site open since 10-25 … (live)" for a session
      // started at 05:30): a session that ended this morning after a start
      // yesterday is in today's window too, and folding its start into the
      // live one's said yesterday's. A directory with a session still open says
      // the open ones' first start and last turn — as "Since you started" does
      // — and one with none open says the day's whole span, as before.
      const open = new Map<string, { firstAt: number; lastAt: number }>();
      for (const s of here?.sessions?.() ?? []) {
        if (s.session === reader || s.lastAt < since || s.startedAt >= until || !named(s.scope)) continue;
        const d = dirOf(s.scope);
        d.firstAt = d.firstAt === null ? s.startedAt : Math.min(d.firstAt, s.startedAt);
        d.lastAt = d.lastAt === null ? s.lastAt : Math.max(d.lastAt, s.lastAt);
        d.live = d.live || s.live;
        if (!s.live) continue;
        const o = open.get(d.scope);
        open.set(d.scope, o === undefined ? { firstAt: s.startedAt, lastAt: s.lastAt } : { firstAt: Math.min(o.firstAt, s.startedAt), lastAt: Math.max(o.lastAt, s.lastAt) });
      }
      for (const [key, o] of open) {
        const d = dirs.get(key);
        if (d !== undefined) Object.assign(d, o);
      }
      for (const { scope, count } of this.store.memoryCountsByScopeSince(since)) {
        if (named(scope)) dirOf(scope).memories = count;
      }
      // What "Still open" may list in this wake is that lane's to name (the
      // store's read leaves every open thread out too, review of #543).
      for (const [scope, titles] of this.elsewhereTitles(gate, since, until, new Set(this.store.openThreadIds()))) {
        if (dirs.has(scope)) dirOf(scope).titles = titles;
      }
      const chapters = this.chaptersInWindow(this.store.livedDay());
      // The chapter the "About me, from another directory" line names — with
      // the chapters "Last here" names in this directory set aside, as that
      // line sets them aside (`lastHereFacts`) — is not named twice.
      const hereIds = new Set(this.chaptersHereFor(here?.scope ?? "", reader, chapters).map((f) => f.chapter.id));
      const aboutMe = this.selfChapterElsewhere(chapters, hereIds, reader, here?.exportsFrom);
      for (const c of chapters.values()) {
        if (c.scope === null || c.writtenAt < since || c.writtenAt >= until || hereIds.has(c.id)) continue;
        if (c.id === aboutMe?.id || !gate.crosses(c)) continue;
        const d = dirOf(c.scope);
        if (d.chapter === null || d.chapter.writtenAt < c.writtenAt) d.chapter = c;
      }
      // This folder's other open sessions (2026-10-20), the same title gates.
      const mine = this.hereSessions(gate, here?.sessions?.() ?? [], since, until, { skip: new Set(this.store.openThreadIds()), startedSince: false });
      const lines = todayElsewhereLines([...dirs.values()] as TodayElsewhere[], zone, mine, this.nowFn(), undefined, [...gate.ours]);
      if (lines === null) return {};
      return lines.shorter.length === 0 ? { elsewhere: lines.line } : { elsewhere: lines.line, elsewhereShorter: lines.shorter };
    } catch {
      return {};
    }
  }

  /**
   * THE ONE GATE FOR BOTH ELSEWHERE LINES — "Today, elsewhere" in the wake and
   * "Since you started" at a prompt (2026-10-11: one gate, so the two cannot
   * drift apart). Null with no way to ask the host's scope setting: then
   * nothing crosses.
   *   - `named`: a directory is named only when the scope setting lets its
   *     chapters be named elsewhere (`exportsFrom`); this session's own
   *     directory and the nightly run's (the store's own) never are.
   *   - `crosses`: a chapter's title only on the "About me, from another
   *     directory" line's gate — a copy marked about me, us or the owner, not
   *     the reader's own, from a directory `named` lets through.
   * Memories cross as counts, and since 2026-10-20 one or two by title a
   * directory (`elsewhereTitles`): a directory `named` lets through, not this
   * session's own, and not a row the store's read leaves out — marked about
   * me, us or the owner, identity, a chapter's copy, the nightly run's. The
   * callers read no word of a span and no handoff.
   */
  private elsewhereGate(here?: WakeHere): {
    named(scope: string): boolean;
    crosses(c: ChapterHere): boolean;
    norm(scope: string): string;
    reader: string | null;
    /** This session's own directory, normalized ("" when none). */
    own: string;
    /** Every folder of its project, normalized, `own` among them (2026-10-21). */
    ours: ReadonlySet<string>;
  } | null {
    const exportsFrom = here?.exportsFrom;
    if (exportsFrom === undefined) return null;
    const norm = (scope: string): string => scope.trim().replace(/\/+$/, "");
    const own = norm(here?.scope ?? "");
    // A JOINED FOLDER IS HERE (2026-10-21, `PROJECTS_TRAVEL`): the folders of
    // this one's project are never named elsewhere; their work is "Work
    // here", and their open sessions are this folder's (`hereSessions`).
    const ours = new Set(own.length === 0 ? [] : projectFolders(this.store, own, this.self.tunables.PROJECTS_TRAVEL, exportsFrom).map(norm));
    const reader = here?.session ?? null;
    const allowed = new Map<string, boolean>();
    const named = (scope: string): boolean => {
      const key = norm(scope);
      if (key.length === 0 || key === own || ours.has(key) || key === norm(this.store.dir)) return false;
      let open = allowed.get(key);
      if (open === undefined) {
        try {
          open = exportsFrom(scope) === true;
        } catch {
          open = false;
        }
        allowed.set(key, open);
      }
      return open;
    };
    const crosses = (c: ChapterHere): boolean => {
      if (c.scope === null || c.aboutMe !== true) return false;
      if (reader !== null && c.session === reader) return false;
      return named(c.scope);
    };
    return { named, crosses, norm, reader, own, ours };
  }

  /**
   * THE MEMORIES AN ELSEWHERE LINE NAMES BY TITLE (2026-10-20, Mike's go,
   * lightly held, an experiment): for each directory `gate` lets through, the
   * one or two (`ELSEWHERE_TITLES_MAX`) written in `[since, until)` that say
   * most about the work there — work only (`self/work.ts#isWorkMemory`, the
   * wake's own rule), one with a `status` mark first (planned, proposed,
   * asked or done: work in progress, or finished today), newest first within
   * each, and nothing else — no chit-chat, nothing personal, a status mark
   * or not
   * (`Store#memoryTitlesByScopeSince`, which also leaves out what may never
   * cross). Not this session's own, and not one in `skip`. Keyed by the gate's normalized directory. Reads the
   * columns only; throws only what the store throws.
   */
  private elsewhereTitles(
    gate: { named(scope: string): boolean; norm(scope: string): string; reader: string | null },
    since: number,
    until: number,
    skip: ReadonlySet<string> = new Set(),
  ): Map<string, MemoryHere[]> {
    const out = new Map<string, (MemoryHere & { tier: number })[]>();
    for (const m of this.store.memoryTitlesByScopeSince(since, { until, perScope: ELSEWHERE_TITLES_MAX })) {
      if (skip.has(m.id) || (gate.reader !== null && m.session === gate.reader) || !gate.named(m.scope)) continue;
      // Work, by the wake's own rule of what work is; a status mark puts it
      // first, never makes a personal memory work (review of #543: an
      // unmarked person or self memory, or Desktop chat's unmarked fact).
      // An unmarked skill still counts here though craft travels (2026-10-21):
      // what a folder did today is named by its craft as much as its work.
      if (!isWorkMemory({ about: m.about, kind: m.kind as Kind, originScope: m.scope, journal: false })) continue;
      if (replacementGone(this.store, m.id)) continue;
      const key = gate.norm(m.scope);
      const held = out.get(key) ?? [];
      held.push({ id: m.id, title: m.title, at: m.at, tier: m.tier });
      out.set(key, held);
    }
    const chosen = new Map<string, MemoryHere[]>();
    for (const [key, held] of out) {
      held.sort((a, b) => a.tier - b.tier || b.at - a.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      chosen.set(key, held.slice(0, ELSEWHERE_TITLES_MAX).map(({ id, title, at }) => this.memoryHere(id, title, at)));
    }
    return chosen;
  }

  /** A memory another folder's or session's line names, and what the line may say of it (`core/said-line.ts`). */
  private memoryHere(id: string, title: string, at: number): MemoryHere {
    const found = this.store.row(id);
    const row = found === undefined ? undefined : withNewer(this.store, id, found);
    return { id, title, at, ...(row === undefined ? {} : { says: (words: string) => (this.namesAlone && quoted(row, words) !== CONDITION_LINE ? words : quoted(row, words)) }) };
  }

  /**
   * THE OTHER SESSIONS OPEN IN THIS FOLDER (2026-10-20, Mike's go via the
   * coordinator, an experiment): the commoner case of parallel work, several
   * sessions in one folder at once, which both elsewhere lines skipped by
   * design. Each live session in `gate.own` — not this one, not the nightly
   * run's (the store's own folder) — with up to two of its memories written
   * in `[since, until)` by the same title rules as another folder's
   * (`Store#memoryTitlesByScopeSince` by session, `isWorkMemory`, not in
   * `skip`), filed in this folder. The folder's own scope needs no asking:
   * a session here reads this folder's work anyway. `startedSince`: the
   * start is said only when it falls inside the window ("Since you started").
   * Throws only what the store throws.
   */
  private hereSessions(
    gate: { norm(scope: string): string; reader: string | null; own: string; ours: ReadonlySet<string> },
    sessions: readonly WakeSession[],
    since: number,
    until: number,
    opts: { readonly skip?: ReadonlySet<string>; readonly startedSince: boolean },
  ): HereSession[] {
    const own = gate.own;
    if (own.length === 0 || own === gate.norm(this.store.dir)) return [];
    // This folder, or another of its project's (2026-10-21).
    const here = (scope: string): boolean => {
      const key = gate.norm(scope);
      return key === own || gate.ours.has(key);
    };
    const live = sessions.filter(
      (s) => s.live && s.session !== gate.reader && s.startedAt < until && here(s.scope),
    );
    if (live.length === 0) return [];
    const ids = [...new Set(live.map((s) => s.session))];
    const titles = new Map<string, (MemoryHere & { tier: number })[]>();
    for (const m of this.store.memoryTitlesByScopeSince(since, { until, perScope: ELSEWHERE_TITLES_MAX, sessions: ids })) {
      if (m.session === null || opts.skip?.has(m.id) === true || !here(m.scope)) continue;
      if (!isWorkMemory({ about: m.about, kind: m.kind as Kind, originScope: m.scope, journal: false })) continue;
      const held = titles.get(m.session) ?? [];
      held.push({ id: m.id, title: m.title, at: m.at, tier: m.tier });
      titles.set(m.session, held);
    }
    const out: HereSession[] = [];
    for (const id of ids) {
      const s = live.filter((x) => x.session === id).sort((a, b) => b.lastAt - a.lastAt)[0];
      if (s === undefined) continue;
      const held = (titles.get(id) ?? []).sort((a, b) => a.tier - b.tier || b.at - a.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      out.push({
        session: id,
        // Another folder of this project says which (review of #572).
        ...(gate.norm(s.scope) === own ? {} : { scope: gate.norm(s.scope) }),
        model: s.model ?? null,
        startedAt: opts.startedSince && s.startedAt < since ? null : s.startedAt,
        lastAt: s.lastAt,
        titles: held.slice(0, ELSEWHERE_TITLES_MAX).map(({ id: mid, title, at }) => this.memoryHere(mid, title, at)),
      });
    }
    return out;
  }

  /**
   * THE "SINCE YOU STARTED" LINE (2026-10-11; option C of the fresh-wake
   * brief, which Mike approved 2026-10-10): for a session already open in
   * `here.scope`, what changed in the other directories inside `window` —
   * from when it last heard (its wake, or the last such line) until now: a
   * session there that started and is still open, one that ended, a chapter,
   * and how many memories — and since 2026-10-20 one or two of them by title
   * (`elsewhereTitles`), written inside `window`, so a title one line named
   * the next does not name again. A directory where only time passed is not named.
   *
   * The same gate as "Today, elsewhere" (`elsewhereGate`), and the same reads:
   * the host's registry, the store's counts, the fortnight's chapter walk.
   * Reads only — no model, no embedding, no write. Both ends of the window are
   * the CALLER's, so the hook's clock decides. The line and its shorter forms
   * (`handoff/last-here.ts#sinceElsewhereLines`), or null when there is
   * nothing to say; never throws.
   */
  sinceElsewhere(
    window: { readonly since: number; readonly until: number; readonly started: boolean },
    here: WakeHere,
  ): { line: string; shorter: string[] } | null {
    const gate = this.elsewhereGate(here);
    if (gate === null || !(window.until > window.since)) return null;
    try {
      const { named, reader } = gate;
      const { since, until } = window;
      type Dir = { scope: string; startedAt: number | null; live: boolean; endedAt: number | null; chapter: ChapterHere | null; memories: number; titles: MemoryHere[] };
      const dirs = new Map<string, Dir>();
      const dirOf = (scope: string): Dir => {
        const key = gate.norm(scope);
        let d = dirs.get(key);
        if (d === undefined) {
          d = { scope: key, startedAt: null, live: false, endedAt: null, chapter: null, memories: 0, titles: [] };
          dirs.set(key, d);
        }
        return d;
      };
      for (const s of here.sessions?.() ?? []) {
        if (s.session === reader || s.startedAt >= until || !named(s.scope)) continue;
        const ended = s.endedAt ?? null;
        const startedSince = s.live && s.startedAt >= since;
        const endedSince = ended !== null && ended >= since && ended < until;
        if (!startedSince && !endedSince && !s.live) continue;
        const d = dirOf(s.scope);
        d.live = d.live || s.live;
        if (startedSince) d.startedAt = Math.max(d.startedAt ?? 0, s.startedAt);
        if (endedSince) d.endedAt = Math.max(d.endedAt ?? 0, ended);
      }
      for (const { scope, count } of this.store.memoryCountsByScopeSince(since)) {
        if (named(scope)) dirOf(scope).memories = count;
      }
      for (const [scope, titles] of this.elsewhereTitles(gate, since, until)) {
        if (dirs.has(scope)) dirOf(scope).titles = titles;
      }
      for (const c of this.chaptersInWindow(this.store.livedDay()).values()) {
        if (c.scope === null || c.writtenAt < since || c.writtenAt >= until || !gate.crosses(c)) continue;
        const d = dirOf(c.scope);
        if (d.chapter === null || d.chapter.writtenAt < c.writtenAt) d.chapter = c;
      }
      const mine = this.hereSessions(gate, here.sessions?.() ?? [], since, until, { startedSince: true });
      return sinceElsewhereLines([...dirs.values()] as SinceElsewhere[], { at: since, started: window.started, now: until }, this.store.zone(), mine, [...gate.ours]);
    } catch {
      return null;
    }
  }

  /**
   * THE PER-DIRECTORY POINTER, spliced into the delivered bundle above its tail
   * sentinel — or not, in which case the bundle is returned exactly as `self/`
   * produced it, byte for byte.
   *
   * Five ways to get nothing, and four of them are the ordinary case and stay
   * silent: no directory was named, the bundle is not a clean render (a damaged
   * bundle is delivered as found, so the damage stays readable), this directory
   * has no handoff, or the one it has has run out.
   *
   * The FIFTH leaves a durable row — `handoff.refused{reason:"no-room"}`,
   * deduped per row per lived day. The boundary reserves room whenever a live
   * pointer exists and the ceiling is big enough for the share rule, so no room
   * means one of two things and both are worth a trace: the bundle was composed
   * before that reserve existed (one boundary's lag, which is how every wake
   * fact behaves), or this host's ceiling is too small for the share rule and
   * the pointer will never be carried here. It was ring-only, and every hook is
   * its own process, so the exact failure the brief asked to be findable — the
   * pointer stops being delivered and nothing says so — was real for the whole
   * window (adversarial review MINOR-1).
   *
   * `handoff.shown` is written here and only here: after the splice, so the row
   * says a pointer was DELIVERED rather than that one existed.
   *
   * SEVERAL HANDOFFS (2026-09-30): a directory holds one per writing session,
   * and the block shows them newest first (WK1, 2026-10-30: with "Last here" and
   * "Last said here", the newest's lead up to five lines and the others a line
   * each, `handoff/#standsLadder`). The rungs
   * come widest first, and the first that fits the ceiling is delivered — so a
   * reserve sized for fewer than the directory now holds (the one-boundary lag,
   * when a new author appears) shows fewer rather than none. `no-room` is
   * written when the rung carried no handoff, or nothing fit. Each handoff shown
   * in full gets its own `handoff.shown` row; each its own words' bytes, and the
   * newest the rest of the line's cost that is not "Last here"'s.
   */
  private addHandoffPointer(result: WakeResult, here?: WakeHere): WakeResult {
    const plan = this.pointerPlan(result, here);
    if (plan.kind === "as-found") return result;
    if (plan.kind === "work-only") return this.withWorkHere(result, null, plan.work, plan.budget, plan.scope);
    const { scope, rungs, hasLastHere, exchangeBytes, lastHereId, newest, budget, work, smallest, fits } = plan;
    for (const rung of rungs) {
      const spliced = fits(rung.block);
      if (spliced === null) continue;
      const total = spliced.bytes - result.bytes;
      if (rung.shown.length > 0) {
        // Each shown handoff its own words; the newest the rest of the line's
        // cost (the head, the door, the "since" line), less "Last here"'s part
        // and the about-me line, which are not the handoff's.
        const others = rung.handoffBytes.slice(1).reduce((n, b) => n + b, 0);
        const notHandoff = rung.chapterBytes + rung.aboutMeBytes;
        rung.shown.forEach((h, i) => {
          this.handoffs.noteShown(h, {
            bytes: i === 0 ? Math.max(rung.handoffBytes[0] ?? 0, total - others - notHandoff) : (rung.handoffBytes[i] ?? 0),
            session: here?.session ?? null,
            among: rung.live,
            ...(i === 0 ? { plans: rung.plans.length } : {}),
          });
        });
      } else if (newest !== undefined) {
        this.noteHandoffNoRoom(newest, smallest?.bytes ?? result.bytes, budget, result.bytes);
      }
      if (rung.chapter) {
        this.emit("counterpart.lasthere.shown", undefined, { bytes: rung.chapterBytes, lines: 1 });
      } else if (hasLastHere) {
        // The handoff was carried and "Last here"'s part was not.
        this.noteLastHereNoRoom(lastHereId, { budget, was: result.bytes, besideHandoff: rung.shown.length > 0 });
      }
      if (exchangeBytes !== null) this.emit(rung.said ? "counterpart.lastexchange.shown" : "counterpart.lastexchange.noroom", undefined, { bytes: exchangeBytes });
      // A memory the "since" line names is not named again in the work lines
      // above it (2026-10-09).
      const named = rung.plans;
      const lines = work.lines.filter((l) => !named.some((id) => l.endsWith(`(${id})`)));
      return this.withWorkHere(result, rung.block, { lines, found: work.found - (work.lines.length - lines.length) }, budget, scope);
    }
    if (newest !== undefined) this.noteHandoffNoRoom(newest, smallest?.bytes ?? result.bytes, budget, result.bytes);
    if (hasLastHere) this.noteLastHereNoRoom(lastHereId, { budget, was: result.bytes, besideHandoff: false });
    if (exchangeBytes !== null) this.emit("counterpart.lastexchange.noroom", undefined, { bytes: exchangeBytes });
    return this.withWorkHere(result, null, work, budget, scope);
  }

  /**
   * WOULD THIS DELIVERY CARRY "LAST HERE"? (2026-10-20, review of #536.) The
   * same choice `addHandoffPointer` makes (`pointerPlan`, the first block
   * that fits), asked without writing anything — so the wake can tell, before
   * it splices, whether the Yesterday line may leave the line's newest
   * episode to it. True when there is no such line to carry.
   */
  private carriesLastHere(result: WakeResult, here?: WakeHere): boolean {
    try {
      const plan = this.pointerPlan(result, here);
      if (plan.kind !== "full" || !plan.hasLastHere) return true;
      for (const rung of plan.rungs) {
        if (plan.fits(rung.block) === null) continue;
        return rung.chapter;
      }
      return false;
    } catch {
      return false;
    }
  }

  /** This delivery says its lines as short as they go (`leanerWake`). */
  private namesAlone = false;

  /**
   * NO LINE LOST TO A LONGER ONE, AT THE DELIVERY (2026-12-23): the bundle is
   * composed before the folder's block and "Work here" are spliced in, so a "…"
   * or an id in it could cost one of theirs. Near the ceiling the wake is
   * assembled again with its items said as short as they go, and that one is
   * taken when it lists more, keeps more of the page or leaves room for more of
   * what is spliced. Null: the first stands. Reads only (rings aside); never throws.
   */
  private leanerWake(result: WakeResult, first: BriefingResult, delivery: WakeDelivery, here: WakeHere | undefined, relaxed: boolean): BriefingResult | null {
    const budget = this.reportedBudget;
    if (budget === null || !result.ok || budget - result.bytes >= this.self.tunables.HINTS_FILL_LEAVES) return null;
    const alone = <T>(make: () => T): T => {
      this.namesAlone = true;
      try {
        return make();
      } finally {
        this.namesAlone = false;
      }
    };
    // What the preface and its counts add is the same for both.
    const added = result.bytes - first.bytes;
    const carries = (b: BriefingResult): { rung: number; work: number; all: boolean } => {
      this.reportedBudget = budget - added;
      try {
        const plan = this.pointerPlan({ ...result, text: b.text, bytes: b.bytes }, here);
        if (plan.kind === "as-found") return { rung: 0, work: 0, all: true };
        const rungs = plan.kind === "full" ? plan.rungs : [];
        const at = plan.kind === "full" ? rungs.findIndex((r) => plan.fits(r.block) !== null) : -1;
        const block = rungs[at]?.block;
        const fits = (k: number): boolean => {
          const shown = workHereBlock(plan.work.lines.slice(0, k));
          const s = spliceBeforeSentinel(b.text, block === undefined ? shown : `${shown}\n\n${block}`);
          return s.applied && (plan.budget === null || s.bytes <= plan.budget);
        };
        let work = plan.work.lines.length;
        while (work > 0 && !fits(work)) work -= 1;
        return { rung: at < 0 ? rungs.length : at, work, all: at <= 0 && (at === 0 || rungs.length === 0) && work === plan.work.lines.length };
      } finally {
        this.reportedBudget = budget;
      }
    };
    try {
      const a = carries(first);
      // Nothing trimmed and all of it fits: no second assembly.
      if (a.all && first.trimmed.length === 0) return null;
      const lean = alone(() => this.self.withNamesAlone(() => this.assembleWake(delivery, here, relaxed)));
      if (lean === null || lean.text === first.text) return null;
      // Taken for an item more only when it costs none (review of ed2c1db23).
      if (!listsAsMany(lean, first)) return null;
      if (!listsAsMany(first, lean)) return lean;
      const b = alone(() => carries(lean));
      return b.rung < a.rung || (b.rung === a.rung && b.work > a.work) ? lean : null;
    } catch {
      return null;
    }
  }

  /**
   * WHAT THE POINTER'S SPLICE WILL TRY, widest first, and how it fits — reads
   * only (the ring aside), shared by `addHandoffPointer`, which then records
   * what it carried, and `carriesLastHere`, which only asks.
   */
  private pointerPlan(
    result: WakeResult,
    here?: WakeHere,
  ):
    | { kind: "as-found" }
    | { kind: "work-only"; scope: string; budget: number | null; work: { lines: string[]; found: number } }
    | {
        kind: "full";
        scope: string;
        /** "Where this folder stands", widest first (`handoff/#standsLadder`). */
        rungs: StandsRung[];
        /** There is a chapter (or a later session) here for "Last here"'s part. */
        hasLastHere: boolean;
        /** The last exchange's own words, in bytes, or null when there is none. */
        exchangeBytes: number | null;
        lastHereId: string | null;
        newest: Handoff | undefined;
        budget: number | null;
        work: { lines: string[]; found: number };
        smallest: ReturnType<typeof spliceBeforeSentinel> | null;
        fits: (block: string) => ReturnType<typeof spliceBeforeSentinel> | null;
      } {
    const scope = here?.scope?.trim() ?? "";
    if (scope.length === 0 || !result.ok) return { kind: "as-found" };
    // ONE chapter walk for the whole delivery (the line, its no-room row, and
    // each handoff's "since then: a newer chapter here"): a session start waits on it.
    let chapters: Map<string, ChapterHere> = new Map();
    let allHere: ReturnType<Counterpart["chaptersHereFor"]> = [];
    try {
      chapters = this.chaptersInWindow(this.store.livedDay());
      allHere = this.chaptersHereFor(scope, null, chapters);
    } catch {
      chapters = new Map();
      allHere = [];
    }
    // THIS FOLDER'S HANDOFFS, newest first, each with when it was written, the
    // newest with how current it is, and what was planned here since.
    let handoffs: StandsHandoff[] = [];
    let plans: PlansSince | null = null;
    try {
      // A host with no use for handoffs (`WakeHere.withoutHandoffs`) reads none.
      const hs = here?.withoutHandoffs === true ? [] : this.handoffs.readAll(scope);
      handoffs = hs.map((h, i) => {
        let since: PointerSince | null = null;
        if (i === 0) {
          try {
            since = this.handoffSince(h, scope, here, allHere);
          } catch {
            since = null;
          }
        }
        return { handoff: h, at: this.handoffs.writtenAt(h), since };
      });
      const first = hs[0];
      plans = first === undefined ? null : this.handoffs.plansSince(scope, first);
    } catch {
      // A store that will not answer is not a reason to fail a wake (§1 G7).
      handoffs = [];
      plans = null;
    }
    // LAST HERE (2026-09-30): the session that last wrote a chapter in this
    // directory, finished or not. An episode the body above already names
    // (the Yesterday line) is not named again below it (2026-10-20, each
    // episode once). A session nobody attended (`claude -p`, the SDK) is never
    // the line's (review of #636): the host's registry says which, read once here.
    const headless = this.headlessHere(here);
    const named = (id: string): boolean => result.text.includes(id);
    const facts = this.lastHereFacts(scope, here?.session ?? null, chapters, here?.exportsFrom, named, headless);
    // LAST SAID HERE (2026-10-11): the last exchange in this directory — the
    // first thing given up after the about-me line (`handoff/#standsLadder`).
    // Not a session nobody attended (review of #636): quoted beside "Last here" it
    // was a lesser line, and in this block it would lead (WK1).
    const exchange = here === undefined ? null : this.lastExchangeSaid(here);
    const said = exchange !== null && headless.has(exchange.session) ? null : exchange;
    // Which chapter the line would name first, for its durable no-room row.
    const reader = here?.session ?? null;
    // Only for "Last here"'s own part: the about-me line alone names no
    // chapter here, and its drop is not this row's (review of #311, NIT).
    const hasLastHere = facts.chapter !== null || facts.later !== null;
    // A later session with no chapter is named first, so its no-room row is
    // that session's, not the chapter's below it (review of #636).
    const lastHereId = !hasLastHere
      ? null
      : facts.later !== null
        ? facts.later.later.session
        : (allHere.find((c) => reader === null || c.chapter.session !== reader)?.chapter.id ?? null);
    const newest = handoffs[0]?.handoff;
    const budget = this.reportedBudget;
    // WHERE THIS FOLDER STANDS (WK1, 2026-10-30; ROADMAP's call, for Mike's
    // review): the handoffs, "Last here" and "Last said here" are one line,
    // grouped by session and led by the newest (`handoff/#standsLadder`).
    const rungs = standsLadder({
      handoffs,
      plans,
      ...facts,
      said,
      day: this.store.livedDay(),
      reader,
      named,
      names: this.namesAlone,
    });
    // THIS DIRECTORY'S WORK (2026-10-01, lane 8): the craft lane, composed
    // here because the stored bundle has no directory. It goes ABOVE whatever
    // handoff block is chosen, in the room that block leaves — the handoff and
    // "Last here" are chosen first and never give way to it (`withWorkHere`).
    // A memory the elsewhere line printed above already names — another
    // session here at work on it (2026-10-20) — is that line's, not repeated
    // as a work line; one the line gave up for room is still a work line.
    // Craft from another folder only where the host's setting lets that
    // folder be named elsewhere; with no way to ask, none (2026-10-21).
    const work = this.workHereLines(scope, elsewhereNamedIn(result.text), here?.exportsFrom ?? (() => false));
    if (rungs.length === 0) return { kind: "work-only", scope, budget, work };
    const fits = (block: string): ReturnType<typeof spliceBeforeSentinel> | null => {
      const spliced = spliceBeforeSentinel(result.text, block);
      return spliced.applied && (budget === null || spliced.bytes <= budget) ? spliced : null;
    };
    // The rungs give way in `handoff/#standsLadder`'s order. A bundle that is not a
    // clean render is delivered as found.
    if (!spliceBeforeSentinel(result.text, rungs[0]?.block ?? "").applied) return { kind: "as-found" };
    // What `no-room` reports: the SMALLEST rung with a handoff, which is the
    // one that decided there was no room for it (review of #295, NIT-3).
    const last = [...rungs].reverse().find((r) => r.shown.length > 0);
    const smallest = last === undefined ? null : spliceBeforeSentinel(result.text, last.block);
    const exchangeBytes = said === null ? null : byteLength(`Last said ${said.when}: "${said.quote}" — recall "${said.handle}".`);
    return { kind: "full", scope, rungs, hasLastHere, exchangeBytes, lastHereId, newest, budget, work, smallest, fits };
  }

  /**
   * THE LAST EXCHANGE IN `here.scope` (2026-10-11; Mike's design of
   * 2026-10-10, "pull, not push"): what was last said to another session in
   * this directory, and its last text reply, inside about a day — read from
   * the span buffer alone (`handoff/last-exchange.ts`). The wake's "Last said here" line
   * and the `last exchange` recall handle both ask here, so the two cannot
   * disagree. Reads only; nothing is stored; nothing crosses directories.
   * Null when there is none; never throws.
   */
  lastExchange(here: WakeHere): LastExchange | null {
    const scope = here.scope?.trim() ?? "";
    if (scope.length === 0) return null;
    let sessions: readonly WakeSession[] = [];
    try {
      sessions = here.sessions?.() ?? [];
    } catch {
      sessions = [];
    }
    return lastExchange({
      buffer: this.spans,
      scope,
      reader: here.session ?? null,
      now: this.nowFn(),
      sessions: sessions.map((s) => ({ session: s.session, scope: s.scope, lastAt: s.lastAt })),
      // WITH THE WAKE'S SHAPE ON (WK2; #687's review): an unattended session's
      // words aren't a person's, in the door as in the wake.
      ...(this.wakeShapeOn() ? { skip: headlessOf(sessions) } : {}),
    });
  }

  /**
   * "STILL OPEN"'S LINES, SHOWN (the putty, 2026-11-13): the ids a delivered
   * wake listed under "Still open" (`WakeOutcome.threads`, either road) are
   * raised on the item's chain (`owner-waits.ts#noteLaneShown`), so the lane
   * lists each again only on its 3/7/14 steps, then parks it. The host calls
   * this for a session's own wake, never a night's. Under observer, nothing.
   * How many it raised; never throws.
   */
  noteStillOpenShown(ids: readonly string[], session: string): number {
    if (this.observer || session.length === 0 || ids.length === 0) return 0;
    try {
      return noteLaneShown(this.store, ids, { day: this.store.livedDay(), session });
    } catch {
      return 0;
    }
  }

  /**
   * EVERYTHING "STILL OPEN" CARRIES, today (2026-10-25, the O1 builder;
   * `Self#stillOpen`): what the `still open` recall handle lists — the open
   * threads the carry rule keeps (`self/identity.ts#openCarry`) and the core
   * memories being reconsidered, in the wake's order; then the parked ones
   * (P2, 2026-10-28: untouched `OPEN_CARRY_DAYS` lived days), listed after
   * and marked, and `parked` counts them.
   * Reads only: nothing it lists is touched, so listing cannot keep a thread
   * carried. Empty on a store that cannot answer; never throws. `here` (O2,
   * 2026-10-26): the folder asking and the host's setting, read as the wake
   * there reads them (`threadReader`); absent, every folder's threads.
   */
  stillOpen(here?: { scope?: string; exportsFrom?: (scope: string) => boolean }, closed: ReadonlySet<string> = NOTHING_CLOSED): { items: StillOpenItem[]; parked: number; comingUp: ComingUpItem[]; ahead?: AheadListed } {
    let open: { items: StillOpenItem[]; parked: number };
    try {
      const day = this.store.livedDay();
      open = this.self.stillOpen(day, here === undefined ? undefined : this.threadReader(here.scope, here.exportsFrom), ownerParked(this.store, day));
    } catch {
      open = { items: [], parked: 0 };
    }
    return { ...open, ...(this.comingUpAhead ? this.comingUpAheadList(here, closed) : { comingUp: this.comingUpList(here) }) };
  }

  /**
   * "COMING UP" WHOLE, FOR THIS FOLDER (WK2, 2026-10-30; the `coming up` handle,
   * the door the shaped wake's count names): what is due today, then overdue
   * (owed), then passed (a dated fact whose day went by, nobody owing it), then later, this folder's and the personal ones; then other folders' the
   * host's setting lets be named. A closed folder's are neither listed nor
   * counted. Each by whole title. Reads only; empty on a store that cannot
   * answer; never throws.
   */
  comingUp(here?: { scope?: string; exportsFrom?: (scope: string) => boolean }, closed: ReadonlySet<string> = NOTHING_CLOSED): { today: Cue[]; overdue: Cue[]; passed: Cue[]; later: Cue[]; otherFolders: Cue[]; ahead?: AheadListed } {
    try {
      // A told plain reminder past its day is still owed here (2026-11-18): the lookup lists it, the wake doesn't.
      const at = this.store.today();
      const { cues: all, ahead } = this.comingUpAhead ? this.aheadListed(at, here, closed, false) : { cues: readCues(this, at, here, { includeTold: true }), ahead: undefined };
      const by = (c: Cue): string => c.due ?? UNDATED_LAST;
      const lastBy = (c: Cue): string => (c.due === null ? UNDATED_LAST : (daySpan(c.due)?.last ?? c.due));
      return {
        today: all.filter((c) => c.today && c.mine),
        // Overdue by the day it became overdue: a range by its last day (2026-11-16).
        // Only what someone owes is overdue (`Cue#owed`, 2026-11-18); a dated fact whose day went by is `passed`, in the same order.
        overdue: all.filter((c) => c.past && c.mine && c.owed).sort((a, b) => lastBy(b).localeCompare(lastBy(a))),
        passed: all.filter((c) => c.past && c.mine && !c.owed).sort((a, b) => lastBy(b).localeCompare(lastBy(a))),
        later: all.filter((c) => !c.today && !c.past && c.mine).sort((a, b) => (ahead === undefined ? by(a).localeCompare(by(b)) : 0)),
        otherFolders: all.filter((c) => !c.mine),
        ...(ahead === undefined ? {} : { ahead }),
      };
    } catch {
      return { today: [], overdue: [], passed: [], later: [], otherFolders: [] };
    }
  }

  /**
   * "ELSEWHERE" WITH ROOM, FOR THIS READER (2026-10-30; the `elsewhere` handle, the
   * door the shaped wake's `+N more folders` names): the section's own read
   * (`readElsewhere`). A closed folder is neither listed nor counted. Reads only;
   * empty on a store that cannot answer; never throws.
   */
  elsewhere(here: WakeHere): ElsewhereListed[] {
    try {
      return readElsewhere(this, this.store.today(), here);
    } catch {
      return [];
    }
  }

  /**
   * WHAT CAME AFTER THE NEWEST HANDOFF HERE, AND YESTERDAY'S CHAPTERS HERE (WK2):
   * the rest of the `handoffs` door, for the wake's `+N` under "Since, here" and
   * "Yesterday here". Reads only; empty on a store that cannot answer; never throws.
   */
  sinceNewestHere(scope: string, exportsFrom?: (scope: string) => boolean): { since: SinceItem[]; yesterday: { id: string; title: string | null }[] } {
    const s = scope.trim().replace(/\/+$/, "");
    if (s.length === 0) return { since: [], yesterday: [] };
    try {
      const day = this.store.livedDay();
      const newest = this.handoffs.readAll(s, day)[0];
      const newestAt = newest === undefined ? null : this.handoffs.writtenAt(newest);
      const yest = addDays(this.store.today(), -1);
      const since = newest === undefined ? startOfLocalDay(yest, this.store.zone()) : (newestAt ?? startOfLocalDay(newest.writtenOn, this.store.zone()));
      const chapters = this.chaptersHereFor(s, null, this.chaptersInWindow(day)).map((f) => f.chapter);
      const later = sinceHere(this, s, since, { handoffSession: newest?.session ?? null, handoffAt: newestAt, reader: null, lead: "", chapters, folders: projectFolders(this.store, s, this.self.tunables.PROJECTS_TRAVEL, exportsFrom) });
      const yesterday = chaptersOn(this.store, yest, { fromDay: Math.max(0, day - LAST_HERE_LIFE_DAYS) })
        .filter((c) => (c.scope ?? "").trim().replace(/\/+$/, "") === s)
        .map((c) => ({ id: c.id, title: c.title }));
      return { since: later.items.map(({ rank: _r, ...item }) => item), yesterday };
    } catch {
      return { since: [], yesterday: [] };
    }
  }

  /**
   * "COMING UP"'S DATED ITEMS FOR TODAY, by title (WK1, 2026-10-30): the
   * horizon a session start asks for (`horizonFor`, read today), listed or
   * counted alike — the door the wake's "Coming up" count names, beside
   * "Still open"'s. Empty on a store that cannot answer; never throws.
   */
  private comingUpList(here?: { scope?: string; exportsFrom?: (scope: string) => boolean }): ComingUpItem[] {
    try {
      const at = this.store.today();
      const day = this.store.livedDay();
      const asked = horizonFor(this.prospective, at, day, { readToday: READ_TODAY_AT_START });
      // The told ones too (2026-11-18), as the `coming up` door lists them: still owed, so overdue.
      const list = this.self.comingUpList([...asked.items, ...asked.moreItems, ...asked.toldItems], at, day);
      // With the wake's shape on, this door honours the closed fence as its count does (WK2).
      if (here === undefined || !this.wakeShapeOn()) return list;
      const open = new Set(readCues(this, at, here, { includeTold: true }).map((c) => c.id));
      return list.filter((c) => open.has(c.id));
    } catch {
      return [];
    }
  }

  /** What a handle lists with `comingUpAhead`, read once and bounded (`listedCues`); `closed`: what this night may not read. */
  private aheadListed(at: string, here: { scope?: string; exportsFrom?: (scope: string) => boolean } | undefined, closed: ReadonlySet<string>, far: boolean): { cues: Cue[]; ahead: AheadListed } {
    const read = readCuesAhead(this, at, here, { includeTold: true });
    return listedCues({ cues: read.cues.filter((c) => !closed.has(c.id)), rest: read.rest }, at, { far });
  }

  /** `comingUpList` with `comingUpAhead` (2026-12-22): the overdue, then what passed, then today's, then the nearest ahead, past the look-ahead too. */
  private comingUpAheadList(here: { scope?: string; exportsFrom?: (scope: string) => boolean } | undefined, closed: ReadonlySet<string>): { comingUp: ComingUpItem[]; ahead?: AheadListed } {
    try {
      const { cues, ahead } = this.aheadListed(this.store.today(), here, closed, true);
      const lastDay = (c: Cue): string => daySpan(c.due)?.last ?? c.due ?? "";
      const past = cues.filter((c) => c.past).sort((a, b) => lastDay(a).localeCompare(lastDay(b)) || (a.id < b.id ? -1 : 1));
      const inOrder = [...past.filter((c) => c.owed), ...past.filter((c) => !c.owed), ...cues.filter((c) => c.today), ...cues.filter((c) => !c.today && !c.past)];
      const comingUp = inOrder.map((c) => ({
        id: c.id,
        title: c.title.length <= STILL_OPEN_TITLE_CHARS ? c.title : `${c.title.slice(0, STILL_OPEN_TITLE_CHARS - 1).trimEnd()}…`,
        ...(c.due === null ? {} : { due: c.due }),
        ...(c.every === null ? {} : { every: c.every }),
        ...(c.past && c.owed ? { overdue: true as const } : {}),
        ...(c.past && !c.owed ? { passed: true as const } : {}),
        ...(c.unconfirmed === true ? { unconfirmed: true as const } : {}),
      }));
      return { comingUp, ahead };
    } catch {
      return { comingUp: [] };
    }
  }

  /**
   * THIS FOLDER'S LIVE HANDOFFS, newest first (WK1, 2026-10-30): what the
   * `handoffs here` recall handle lists, so the wake's line can count the rest
   * and still leave each one reachable to expand or retire, without printing
   * bare ids. Reads only. Empty on a store that cannot answer; never throws.
   */
  handoffsHere(scope: string): HandoffListed[] {
    const s = scope.trim();
    if (s.length === 0) return [];
    try {
      const day = this.store.livedDay();
      return handoffsListed(this.handoffs.readAll(s, day), day);
    } catch {
      return [];
    }
  }

  /**
   * WHO READS "STILL OPEN" (O2, 2026-10-26): `scope`'s folders — it first,
   * then the folders joined to it as one project that the host's setting
   * (`exportsFrom`) lets be named elsewhere, as "Work here" reads them
   * (`self/work.ts#projectFolders`). No folder named: none, so every folder's
   * work is left out (fail closed, as `hintKeptOut`). A store that will not
   * answer: the folder alone (`projectFolders`).
   */
  private threadReader(scope: string | undefined, exportsFrom?: (scope: string) => boolean): ThreadReader {
    const own = (scope ?? "").trim();
    if (own.length === 0) return { folders: [] };
    return { folders: projectFolders(this.store, own, this.self.tunables.PROJECTS_TRAVEL, exportsFrom) };
  }

  /** The wake's last exchange for `here`, in the words "where this folder
   *  stands" says it (`handoff/#standsLadder`), or null. Never throws. Any session
   *  in the folder gets it — except under observer, whose wake must not point
   *  at a handle that stands down (review of #392). */
  private lastExchangeSaid(here: WakeHere): StandsSaid | null {
    if (this.observer) return null;
    try {
      const ex = this.lastExchange(here);
      if (ex === null) return null;
      return {
        session: ex.session,
        at: ex.said.at,
        when: localStampAfter(ex.said.at, this.nowFn(), this.store.zone()),
        quote: quoteOf(ex.said.text),
        handle: LAST_EXCHANGE_HANDLE,
      };
    } catch {
      return null;
    }
  }

  /**
   * THIS DIRECTORY'S WORK LINES, best first (`self/work.ts#workHere`), or none
   * — with the switch off, with no directory, or with a store that will not
   * answer. What a later memory settled over is left out, as every lane but
   * identity leaves it out. Up to `WORK_HERE_POOL` are ranked and today's
   * `WORK_HERE_MAX` chosen from them (`rotateWork`, 2026-10-02); `found` is
   * how many were ranked, for the overflow row. `craftFrom`: may craft
   * written in that folder be a line here (2026-10-21) — the delivery passes
   * the host's setting; the boundary's reserve, which cannot know, every
   * folder. Never throws.
   */
  private workHereLines(
    scope: string,
    skip: ReadonlySet<string> = new Set(),
    craftFrom: (scope: string) => boolean = () => true,
    // A caller asking for many folders in one breath reads this once
    // (`workReserveBytes`): a store-wide walk, the same answer for each.
    settledIds?: ReadonlySet<string>,
  ): { lines: string[]; found: number } {
    const t = this.self.tunables;
    if (!t.CRAFT_AT_DELIVERY || scope.trim().length === 0) return { lines: [], found: 0 };
    try {
      const day = this.store.livedDay();
      const settled = settledIds ?? settledOver(this.store);
      // PROJECTS (2026-10-21, `PROJECTS_TRAVEL`): every folder of this one's
      // project is here, and craft from a folder `craftFrom` lets be named
      // elsewhere may take a few of the lines.
      const travels = t.PROJECTS_TRAVEL;
      const ranked = workHere(this.store, scope, {
        day,
        max: t.WORK_HERE_MAX,
        pool: t.WORK_HERE_POOL,
        excerpt: t.WORK_HERE_EXCERPT,
        skip: skip.size === 0 ? settled : new Set([...settled, ...skip]),
        year: yearOf(this.store.today()),
        // The project's folders the host lets be named elsewhere, this one always.
        folders: projectFolders(this.store, scope, travels, craftFrom),
        craftTravels: travels,
        craftSince: craftSince(this.store),
        // The store-wide "How I work" lane carries craft when it is on.
        craftHere: !t.CRAFT_IN_WAKE,
        ...(t.CRAFT_IN_WAKE ? {} : { craft: { max: t.WORK_HERE_CRAFT_MAX, from: craftFrom } }),
      });
      return { lines: rotateWork(ranked, t.WORK_HERE_MAX, day), found: ranked.length };
    } catch {
      return { lines: [], found: 0 };
    }
  }

  /**
   * MORE WORK THAN THIS WAKE CARRIED (2026-10-02): the ring event, and one
   * durable row per directory per lived day (`WORK_OVERFLOW_EVENT`), so doctor
   * and the dashboard can say the lines rotate or had no room. Never under
   * observer; never throws.
   */
  private noteWorkOverflow(scope: string, opts: { found: number; shown: number; budget: number | null; was: number }): void {
    const max = this.self.tunables.WORK_HERE_MAX;
    const cause = opts.shown < Math.min(opts.found, max) ? "room" : "cap";
    this.emit("counterpart.work.overflow", undefined, { cause, found: opts.found, shown: opts.shown });
    if (this.observer) return;
    try {
      const day = this.store.livedDay();
      this.store.appendEvent({
        name: WORK_OVERFLOW_EVENT,
        day,
        dedupKey: `${WORK_OVERFLOW_EVENT}:${cause}:${scope}:${String(day)}`,
        payload: { scope, cause, found: opts.found, shown: opts.shown, max, budget: opts.budget ?? 0, bytes: opts.was },
      });
    } catch {
      /* an overflow that cannot be recorded still rotated */
    }
  }

  /**
   * THE DELIVERY'S FOOT: the work lines that fit, widest first, above the
   * chosen handoff `block` (or alone when there is none), spliced in ONE go
   * above the sentinel. The block was chosen against the bundle without the
   * work lines, so they can only take room it left; when not even one line
   * fits, the block is spliced alone, exactly as before, and a ring event
   * says the lines had no room. With no lines and no block, the bundle is
   * returned untouched. Never throws.
   */
  private withWorkHere(
    result: WakeResult,
    block: string | null,
    work: { lines: readonly string[]; found: number },
    budget: number | null,
    scope: string,
  ): WakeResult {
    const { lines, found } = work;
    const spliced = (text: string): WakeResult | null => {
      const s = spliceBeforeSentinel(result.text, text);
      if (!s.applied || (budget !== null && s.bytes > budget)) return null;
      return { ...result, text: s.text, bytes: s.bytes, sentinel: s.sentinel };
    };
    for (let k = lines.length; k > 0; k--) {
      const shown = workHereBlock(lines.slice(0, k));
      const out = spliced(block === null ? shown : `${shown}\n\n${block}`);
      if (out === null) continue;
      this.emit("counterpart.work.shown", undefined, { lines: k, of: lines.length, bytes: out.bytes - result.bytes });
      if (found > k) this.noteWorkOverflow(scope, { found, shown: k, budget, was: result.bytes });
      return out;
    }
    if (lines.length > 0) {
      this.emit("counterpart.work.noroom", undefined, { lines: lines.length, budget, was: result.bytes });
      this.noteWorkOverflow(scope, { found, shown: 0, budget, was: result.bytes });
    }
    if (block === null) return result;
    const s = spliceBeforeSentinel(result.text, block);
    return s.applied ? { ...result, text: s.text, bytes: s.bytes, sentinel: s.sentinel } : result;
  }

  /**
   * THE WAKE'S PROJECT LINE (wave 2 lane E, 2026-10-22; design §7, an
   * experiment — it has to earn its room; `self.WAKE_PROJECT_LINE`): in a
   * folder that belongs to a project (lane G, `projectOf`) with beliefs above
   * `WAKE_PROJECT_LINE_FLOOR`, its strongest (at most `WAKE_PROJECT_LINE_MAX`),
   * each with its strength word, support count and id, under one heading
   * naming the project. Spliced LAST, above the sentinel, in the room the
   * delivery left: widest first, inside `WAKE_PROJECT_LINE_BYTES` and the
   * reported ceiling; when not one line fits, the wake goes without it and a
   * ring event says so (`counterpart.project.noroom`). Reads only, but for
   * its own durable row (`PROJECT_LINE_EVENT`, the 10-29 read): one per wake
   * delivered in a project's folder, shown or not and why. Never throws.
   */
  private withProjectLine(result: WakeResult, here?: WakeHere): WakeResult {
    const t = this.self.tunables;
    const scope = here?.scope?.trim() ?? "";
    if (!t.WAKE_PROJECT_LINE || !result.ok || scope.length === 0 || !isDirectoryScope(scope)) return result;
    let name = "";
    let projectId = "";
    let held = 0;
    let picked: { id: string; line: string }[] = [];
    try {
      const project = projectsPart.projectOf(this.store, scope);
      if (project === null) return result;
      name = project.name;
      projectId = project.id;
      const day = this.store.livedDay();
      const standing = this.schemas.beliefStanding(project.id, day);
      held = standing.length;
      picked = standing
        .filter((b) => b.strength > t.WAKE_PROJECT_LINE_FLOOR)
        .slice(0, Math.max(0, Math.floor(t.WAKE_PROJECT_LINE_MAX)))
        .map((b) => ({ id: b.id, line: `- ${beliefLine({ ...b, subject: "" }, this.recall.tunables.BELIEF_LINE_BYTES)}` }));
    } catch {
      return result;
    }
    const budget = this.reportedBudget;
    const note = (shown: { k: number; bytes: number } | null, reason: ProjectLineReason): void =>
      this.noteProjectLine({ scope, project: projectId, session: here?.session ?? null, reason, lines: shown?.k ?? 0, of: picked.length, held, bytes: shown?.bytes ?? 0, budget, was: result.bytes, ids: shown === null ? [] : picked.slice(0, shown.k).map((p) => p.id) });
    if (picked.length === 0) {
      note(null, "below-floor");
      return result;
    }
    const lines = picked.map((p) => p.line);
    for (let k = lines.length; k > 0; k--) {
      const block = [projectLineHeading(name), ...lines.slice(0, k)].join("\n");
      if (byteLength(block) > t.WAKE_PROJECT_LINE_BYTES) continue;
      const s = spliceBeforeSentinel(result.text, block);
      if (!s.applied) {
        note(null, "no-sentinel");
        return result;
      }
      if (budget !== null && s.bytes > budget) continue;
      this.emit("counterpart.project.shown", undefined, { lines: k, of: lines.length, bytes: s.bytes - result.bytes });
      note({ k, bytes: s.bytes - result.bytes }, "shown");
      return { ...result, text: s.text, bytes: s.bytes, sentinel: s.sentinel };
    }
    this.emit("counterpart.project.noroom", undefined, { lines: lines.length, budget, was: result.bytes });
    note(null, "no-room");
    return result;
  }

  /**
   * PERSON CARDS ON THIS ROAD (`person-cards-start.ts`): under everything else,
   * in spare room, then in what "Today, elsewhere" and "Still open" can give.
   * Neither a budget nor a host's ceiling known: nothing gives way. Never throws.
   */
  private withStartCards(result: WakeResult, here: WakeHere, on: CardsAtStart, open: readonly string[]): { result: WakeResult; cards: StartCardsShown | null } {
    const none = { result, cards: null };
    try {
      const seats = startSeats(this, result.text, { ...on, ...(here.scope === undefined ? {} : { scope: here.scope }) });
      if (seats.people.length === 0) return none;
      const fields = here.headFields ?? [];
      const headCost = fields.length === 0 ? 0 : byteLength(`${fields.join(" ")} `) + WAKE_BYTE_COUNTS;
      const most = Math.min(this.reportedBudget ?? Infinity, on.ceiling ?? Infinity);
      const spare = Math.max(0, most - result.bytes - headCost - WAKE_BYTE_COUNTS);
      const today = this.store.today();
      const held = (id: string): boolean => {
        const on = this.store.row(id)?.event_date ?? null;
        return on !== null && on <= today;
      };
      const give = (need: number): ReturnType<typeof makeRoom> => makeRoom(result.text, need, open, { open: OPEN_HEADING, elsewhere: "Today, elsewhere:" }, held);
      // The most those two can give: all they have, found by asking for less until they can.
      let room: number = CARD_LIMITS.START_BYTES;
      while (room > spare && give(room - spare) === null) room -= CARD_LIMITS.START_STEP;
      room = Math.max(room, Math.min(spare, CARD_LIMITS.START_BYTES));
      const made = startCards(seats, room);
      if (made === null) return { result, cards: { picked: [], block: "", bytes: 0, room, displaced: { open: NOTHING_DISPLACED, elsewhere: NOTHING_DISPLACED } } };
      const bytes = byteLength(`${made.block}\n\n`);
      const from = bytes > spare ? give(bytes - spare) : { text: result.text, open: NOTHING_DISPLACED, elsewhere: NOTHING_DISPLACED };
      if (from === null) return none;
      const s = spliceBeforeSentinel(from.text, made.block);
      if (!s.applied || (this.reportedBudget !== null && s.bytes > this.reportedBudget)) return none;
      return { result: { ...result, text: s.text, bytes: s.bytes, sentinel: s.sentinel }, cards: { picked: made.picked, block: made.block, bytes, room, displaced: { open: from.open, elsewhere: from.elsewhere } } };
    } catch {
      return none;
    }
  }

  /** The project line's durable row (`PROJECT_LINE_EVENT`). Never under observer; an append that fails costs the row, never the wake. */
  private noteProjectLine(p: {
    scope: string;
    project: string;
    session: string | null;
    reason: ProjectLineReason;
    lines: number;
    of: number;
    held: number;
    bytes: number;
    budget: number | null;
    was: number;
    ids: readonly string[];
  }): void {
    if (this.observer) return;
    try {
      this.store.appendEvent({
        name: PROJECT_LINE_EVENT,
        day: this.store.livedDay(),
        ref: p.project,
        payload: {
          scope: p.scope,
          ...(p.session === null || p.session.length === 0 ? {} : { session: p.session }),
          shown: p.reason === "shown",
          reason: p.reason,
          lines: p.lines,
          of: p.of,
          held: p.held,
          bytes: p.bytes,
          budget: p.budget ?? 0,
          was: p.was,
          ids: [...p.ids],
        },
      });
    } catch {
      /* a line that cannot be recorded still showed, or did not */
    }
  }

  /**
   * The "Last here" line could not be carried at this ceiling: the ring
   * event, and since 2026-10-01 a durable row (`LAST_HERE_NOROOM_EVENT`), one
   * per chapter per lived day, so the dashboard's wake bar can say so. Never
   * under observer; never throws.
   */
  private noteLastHereNoRoom(chapterId: string | null, opts: { budget: number | null; was: number; besideHandoff: boolean }): void {
    this.emit("counterpart.lasthere.noroom", chapterId ?? undefined, { budget: opts.budget, was: opts.was, besideHandoff: opts.besideHandoff });
    if (this.observer || chapterId === null) return;
    try {
      const day = this.store.livedDay();
      this.store.appendEvent({
        name: LAST_HERE_NOROOM_EVENT,
        day,
        ref: chapterId,
        dedupKey: `${LAST_HERE_NOROOM_EVENT}:${chapterId}:${String(day)}`,
        payload: { budget: opts.budget ?? 0, bytes: opts.was, besideHandoff: opts.besideHandoff },
      });
    } catch {
      /* a drop that cannot be recorded is still a drop */
    }
  }

  /** The handoff could not be carried at this ceiling: a ring event and the
   *  durable `no-room` row, as the pointer has always left. */
  private noteHandoffNoRoom(h: Handoff, bytes: number, budget: number | null, was: number): void {
    this.emit("counterpart.handoff.noroom", h.id, { bytes, budget, was });
    this.handoffs.noteNoRoom(h, { bytes, budget: budget ?? 0 });
  }

  /**
   * WHAT "LAST HERE" KNOWS, as facts for "where this folder stands"
   * (`handoff/#standsLadder`): the newest chapter here (from a session other than
   * the reader's), or the later session with none of its own and that chapter
   * before it, and the about-me line from another folder. `chapters` is passed
   * by a caller asking for every directory at once, so the episode walk is
   * one; `headless` is the sessions the host says nobody attended, which the
   * line passes over. Never throws.
   */
  private lastHereFacts(
    scope: string,
    reader: string | null,
    chapters?: ReadonlyMap<string, ChapterHere>,
    exportsFrom?: (scope: string) => boolean,
    named?: (id: string) => boolean,
    headless?: ReadonlySet<string>,
  ): LastHereFacts {
    const none: LastHereFacts = { chapter: null, later: null, aboutMe: null };
    try {
      const all = chapters ?? this.chaptersInWindow(this.store.livedDay());
      // ONE WALK of this folder's sessions for the chapters and the later
      // session both (review of #636: it was read twice per scope).
      const here = sessionsHere(this.spans, scope);
      const found = this.chaptersHereFor(scope, reader, all, here);
      const zone = this.store.zone();
      const entries = found.map((f) => ({
        entry: {
          chapter: f.chapter,
          when: `${stampWords(localStamp(f.firstAt, zone))}–${stampWords(localStampAfter(f.lastAt, f.firstAt, zone))}`,
          // `09-30 17:50` → `Sep 30`.
          date: stampWords(localStamp(f.chapter.writtenAt, zone).split(" ")[0] ?? ""),
        },
        at: f.lastAt,
      }));
      // When this delivery found no room for the line and its Yesterday line
      // took the newest episode back (`yesterdayKeepsNewest`), the line is
      // not tried again: room the re-assembly freed would only repeat it.
      // A LATER SESSION WITH NO CHAPTER (S2, 2026-10-26): when the folder's
      // newest session is newer than every chapter here, the line names it
      // first — with what of it is written up — and the newest chapter after
      // it, rather than that chapter as if nothing happened since.
      const later = this.yesterdayKeepsNewest ? null : this.laterHere(scope, reader, found, all, here, headless);
      const first = entries[0] ?? null;
      // ABOUT ME, FROM ANOTHER DIRECTORY (2026-10-01): one more line, given up
      // first; alone when nothing was written here.
      const away = this.selfChapterElsewhere(all, new Set(found.map((f) => f.chapter.id)), reader, exportsFrom);
      const aboutMe = away === null || named?.(away.id) === true ? null : elsewhereLine(away, stampWords(localStamp(away.writtenAt, zone).split(" ")[0] ?? ""), reader, [scope]);
      return {
        chapter: later !== null || this.yesterdayKeepsNewest ? null : first,
        later: later === null ? null : { later, at: later.at ?? 0, before: first },
        aboutMe,
      };
    } catch {
      return none;
    }
  }

  /** The sessions the host's registry says nobody attended (`WakeSession.headless`). Never throws. */
  private headlessHere(here?: WakeHere): ReadonlySet<string> {
    try {
      return new Set((here?.sessions?.() ?? []).filter((s) => s.headless === true).map((s) => s.session));
    } catch {
      return new Set();
    }
  }

  /**
   * THE NEWEST SESSION HERE, when it is newer than every chapter here and
   * wrote none (S2, 2026-10-26) — not the reader, inside the line's fortnight
   * — with when it was here and its newest live memory (a write-up of it, or
   * a note it made; never the night's own output filed under it, `isNightRow`),
   * or null. Its times are the folder's own turn-ends and
   * pieces (`coverage/#sessionsHere`), as a chapter's session's are. Throws
   * only what the store throws; the caller wraps it.
   */
  private laterHere(
    scope: string,
    reader: string | null,
    found: readonly { chapter: ChapterHere; lastAt: number }[],
    chapters: ReadonlyMap<string, ChapterHere>,
    here: ReturnType<typeof sessionsHere> = sessionsHere(this.spans, scope),
    headless?: ReadonlySet<string>,
  ): LaterHere | null {
    const newestChapter = found.reduce((m, f) => Math.max(m, f.lastAt), -Infinity);
    const day = this.store.livedDay();
    const now = this.nowFn();
    const norm = (s: string): string => s.trim().replace(/\/+$/, "");
    let denied: Set<string> | null = null;
    let tried = 0;
    for (const s of here) {
      // Newest first: past the newest chapter, or the line's fortnight (in
      // lived days, and in calendar days too), nothing later is left.
      if (s.lastAt <= newestChapter) return null;
      if (s.lastDay !== null && day - s.lastDay >= LAST_HERE_LIFE_DAYS) return null;
      if (now - s.lastAt >= LAST_HERE_LIFE_DAYS * 86_400_000) return null;
      // Not the reader; and a session that wrote a chapter — here or in the
      // directory its row names — is that chapter's line, never this one.
      if (s.session === reader || chapters.has(s.session)) continue;
      // Nor one nobody attended (review of #636): a `claude -p` run is not
      // where the person left off. Passed before the count, so a run of them
      // cannot hide the person's session behind them.
      if (headless?.has(s.session) === true) continue;
      // A few at most: each costs a memory lookup.
      if (++tried > LATER_HERE_TRIED) return null;
      denied ??= new Set(this.store.deniedIds());
      let memory: LaterHere["memory"] = null;
      let unquoted = false;
      let at = -Infinity;
      for (const id of this.store.list({ type: "memory", archived: false, originSession: s.session })) {
        if (denied.has(id)) continue;
        const row = this.store.row(id);
        if (row === undefined || row.superseded_by !== null || row.body.trim().length === 0) continue;
        // NOT THE NIGHT'S OWN WORDS (L2, 2026-10-26; S2 tier 2 finding 1): a
        // dream's gist, fold or merge and a reflection's entry are filed under
        // the session the night launched in, which says nothing of what was
        // said in it. Its own notes and its write-ups (filed under the
        // session they write up) are what the line quotes.
        if (isNightRow(row)) continue;
        // Nor our own plumbing (TC1, `remember/own-plumbing.ts`): kept for recall, never where the person left off.
        if ((row.meta ?? "").includes(`"${OWN_PLUMBING_META_KEY}"`)) continue;
        // THIS FOLDER'S OWN (S2 review): a session at work in two folders
        // made its notes, and its write-ups are filed, under each folder; a
        // memory from the other one — or from none recorded — is not this
        // line's to quote (`memoryFolder`, the privacy read's).
        const folder = this.memoryFolder(row);
        if (folder === null || norm(folder) !== norm(scope)) continue;
        const born = row.created_at ?? 0;
        if (born <= at) continue;
        // Nor an earlier version whose replacement was deleted (2026-12-23).
        if (replacementGone(this.store, id)) continue;
        // Nor one whose request about who may be told the quote would drop: the next newest, or none (2026-12-23).
        const quote = laterQuote(withNewer(this.store, id, row));
        if (quote === null) {
          unquoted = true;
          continue;
        }
        at = born;
        memory = { id, ...quote };
      }
      // Something to show for it: words still held here, or a memory. A
      // session that only ended a turn here (nothing captured) is passed over.
      if (!s.held && memory === null && !unquoted) continue;
      const zone = this.store.zone();
      return { session: s.session, when: `${stampWords(localStamp(s.firstAt, zone))}–${stampWords(localStampAfter(s.lastAt, s.firstAt, zone))}`, memory, ...(memory === null && unquoted ? { unquoted } : {}), at: s.lastAt };
    }
    return null;
  }

  /**
   * THE NEWEST CHAPTER ABOUT ME FROM ANOTHER DIRECTORY, inside the fortnight
   * (2026-10-01, random-f2's item 6): not one shown here already, not the
   * reader's own, and with a live copy marked `me`, `us` or `owner`
   * (`ChapterHere.aboutMe`, read with the walk's one grouped query). Null when
   * none; throws only what the store throws.
   */
  private selfChapterElsewhere(
    chapters: ReadonlyMap<string, ChapterHere>,
    here: ReadonlySet<string>,
    reader: string | null,
    exportsFrom?: (scope: string) => boolean,
  ): ChapterHere | null {
    // Only from a directory the host says may be read elsewhere (its scope
    // setting is on). With no way to ask, nothing crosses.
    if (exportsFrom === undefined) return null;
    let best: ChapterHere | null = null;
    for (const c of chapters.values()) {
      if (here.has(c.id) || (reader !== null && c.session === reader)) continue;
      if (c.scope === null || c.aboutMe !== true) continue;
      if (best !== null && best.writtenAt >= c.writtenAt) continue;
      let open = false;
      try {
        open = exportsFrom(c.scope);
      } catch {
        open = false;
      }
      if (!open) continue;
      best = c;
    }
    return best;
  }

  /**
   * THE CHAPTERS "LAST HERE" WOULD NAME for this directory, newest first, with
   * when each session was here — not the reader's own. What the wake's line
   * prints and what recall's question about time means by "the most recent
   * session" (2026-09-30), so the two cannot disagree. Throws only what the
   * store throws; callers wrap it.
   */
  chaptersHereFor(
    scope: string,
    reader: string | null,
    chapters?: ReadonlyMap<string, ChapterHere>,
    here?: ReturnType<typeof sessionsHere>,
  ): { chapter: ChapterHere; firstAt: number; lastAt: number }[] {
    const day = this.store.livedDay();
    const all = chapters ?? this.chaptersInWindow(day);
    if (all.size === 0) return [];
    const only = new Set(all.keys());
    // The folder's sessions when the caller has read them already: per
    // session the same as the `only` walk, which keeps each session whole.
    const walked = here === undefined ? sessionsHere(this.spans, scope, { only }) : here.filter((s) => only.has(s.session));
    const sessions = new Map(walked.map((s) => [s.session, s] as const));
    return chaptersHere(all, { scope, claimed: chapterClaims(this.spans, scope), sessions }, day, { reader });
  }

  /**
   * THE WAKE'S "YESTERDAY" LINE (2026-10-01, build 3), for a render whose
   * calendar date is `at`: the chapters written the day before, by title and
   * id, the date in the line (`handoff/last-here.ts#yesterdayLine`). Undefined
   * without a date or a chapter that day; never throws — a store that will not
   * answer composes the wake without it.
   *
   * Its SHORTER FORMS ride beside it (review of #350, 2026-10-09): fewer
   * titles, the rest by count, for the wake to step down only when "Still
   * open" would otherwise list nothing (`handoff/last-here.ts#yesterdayShorter`).
   *
   * AT A SESSION START, GATED (2026-10-11; self INTERFACE-GAPS §14 files the rest):
   * `reader` is the session the line is for, and another directory's chapter
   * is named by title and id only on the "About me, from another directory"
   * line's gate — a copy marked about me, us or the owner, and that
   * directory's scope setting on (`WakeHere.exportsFrom`; no way to ask, or a
   * chapter whose row recorded no directory, and it is not named). One this
   * session's own directory wrote is named as before. The rest are said by
   * folder, where "Today, elsewhere" may name it, and otherwise not at all
   * (2026-10-18; a bare count from 2026-10-11).
   * Without `reader` — the turn-end's and `rebrief`'s published render, which
   * no one session reads — the line is store-wide, as it was.
   */
  private yesterdayFor(at: string | undefined, reader?: { here: WakeHere | undefined }): { yesterday?: string; yesterdayShorter?: string[] } {
    if (at === undefined || !isDay(at)) return {};
    try {
      const date = addDays(at, -1);
      const fromDay = Math.max(0, this.store.livedDay() - LAST_HERE_LIFE_DAYS + 1);
      // EACH EPISODE ONCE (2026-10-20, Mike's go, lightly held): at a session
      // start, the episode "Last here" names first is left to that line,
      // which says when and how it began (`lastHereNewest`); it is neither
      // listed nor counted here. Every other one of yesterday's is this
      // line's, and the furniture below leaves out what this line names.
      // Unless the delivery found "Last here" has no room this time
      // (`yesterdayKeepsNewest`, review of #536): then it is this line's.
      const newest = reader === undefined || this.yesterdayKeepsNewest ? null : this.lastHereNewest(reader.here);
      const listed = chaptersOn(this.store, date, { fromDay });
      const all = listed.filter((c) => c.id !== newest);
      if (all.length < listed.length) this.yesterdayLeftOut = newest;
      const day = reader === undefined ? all : all.filter((c) => this.nameableHere(c.scope ?? null, c.aboutMe === true, reader.here));
      // The ones left out, BY FOLDER (2026-10-18, the wake-polish builder):
      // only a folder the "Today, elsewhere" line may name (`elsewhereGate`)
      // — the rest are not said, as that line does not say them.
      const places = new Map<string, number>();
      let ours: readonly string[] = [];
      if (reader !== undefined && day.length < all.length) {
        const gate = this.elsewhereGate(reader.here);
        ours = gate === null ? [] : [...gate.ours];
        const kept = new Set(day.map((c) => c.id));
        for (const c of all) {
          const scope = c.scope ?? null;
          if (kept.has(c.id) || scope === null || gate === null || !gate.named(scope)) continue;
          const key = gate.norm(scope);
          places.set(key, (places.get(key) ?? 0) + 1);
        }
      }
      // The reader's own folders at 0 sessions: never named, only weighed for a name they share (FS1).
      const own = places.size === 0 ? [] : ours.map((scope) => ({ scope, sessions: 0 }));
      const elsewhere = [...[...places].map(([scope, sessions]) => ({ scope, sessions })), ...own];
      // Undated at a session start, read under its `Now:` line (2026-10-16).
      const dated = reader === undefined || !YESTERDAY_UNDATED_AT_START;
      // DAY'S END'S SUMMARY LEADS (2026-10-24, lane W1, `self.YESTERDAY_FROM_SUMMARY`,
      // read at use): at a session start only, and only past the privacy
      // gate (`daySummaryShown`). Otherwise the chapter list, as before.
      // Less what the page already tells (2026-12-04, `summaryLessPage`): one telling of a moment.
      const shown = reader === undefined || !SELF_TUNABLES.YESTERDAY_FROM_SUMMARY ? null : this.daySummaryShown(date, reader.here);
      const told = shown === null ? null : summaryLessPage(shown, this.self.page()?.body ?? "", date);
      if (told !== null) {
        const [widest, ...narrower] = yesterdaySummaryForms(told, day, date, elsewhere, dated);
        if (widest === undefined) return {};
        return narrower.length === 0 ? { yesterday: widest } : { yesterday: widest, yesterdayShorter: narrower };
      }
      const line = yesterdayLine(day, date, undefined, elsewhere, dated);
      if (line === null) return {};
      const shorter = yesterdayShorter(day, date, elsewhere, dated);
      return shorter.length === 0 ? { yesterday: line } : { yesterday: line, yesterdayShorter: shorter };
    } catch {
      return {};
    }
  }

  /**
   * THE LINES UNDER THE FRAMING AT A SESSION START (2026-10-24, lane W1):
   * the Yesterday line (`yesterdayFor`) and, under it, "Today so far here"
   * (`todaySoFarFor`), as one piece of furniture with one ladder of forms
   * (`self/briefing.ts#withTodaySoFar`). With no "Today so far" line this is
   * the Yesterday line exactly. Never throws.
   *
   * "LAST NIGHT:" BETWEEN THEM (2026-10-25, the wake-polish builder;
   * `self.NIGHT_LINE`, read at use): what the night did, or that it was
   * quiet, or that none ran (`nightLineFor`), in the same furniture and the
   * last of it to give way (`self/briefing.ts#withNightLine`).
   */
  private dayLinesFor(at: string, here: WakeHere | undefined): { yesterday?: string; yesterdayShorter?: string[]; todaySoFarSummaries?: string[] } {
    const y = this.yesterdayFor(at, { here });
    const today = this.todaySoFarFor(at, here, y.yesterday ?? "");
    return withNightLine(withTodaySoFar(y, today.forms, today.summaries), SELF_TUNABLES.NIGHT_LINE ? this.nightLineFor(at) : null);
  }

  /**
   * THE "LAST NIGHT:" LINE for a session starting on `at` (2026-10-25,
   * `dream/night-line.ts#nightLine`): what `counterparts night` reads — the
   * newest dream and its change counts, the newest reflection, the latest
   * headless run's row and the dreaming setting. Reads only, four indexed
   * reads; no journal, no model. Null when there is nothing to say or
   * anything throws. The newest `NIGHT_LINE_READ` dreams and reflections,
   * not one (L1, 2026-10-25): before the day's run the line names the latest
   * FINISHED night, which an abandoned dream may sit in front of.
   */
  private nightLineFor(at: string, named?: NightNames): string | null {
    try {
      // Each dream's changes counted only when the line names it (review of
      // #626): `Dreams#counts` reads every change row, and a session start
      // would otherwise read them for all `NIGHT_LINE_READ` dreams.
      const counter = this.dreams;
      const dreams = this.store.dreams({ limit: NIGHT_LINE_READ }).map((d) => {
        let counts: Record<string, number> | null = null;
        return {
          id: d.id,
          date: d.date,
          state: d.state,
          get counts(): Record<string, number> {
            return (counts ??= counter.counts(d.id));
          },
        };
      });
      const reflections = this.reflections.list(NIGHT_LINE_READ).map((r) => ({ id: r.id, date: r.date, state: r.state, entry_id: r.entry_id, page_version: r.page_version }));
      return nightLine({
        today: at,
        now: this.nowFn(),
        dream: dreams[0] ?? null,
        reflection: reflections[0] ?? null,
        dreams,
        reflections,
        run: this.dreams.nightRun(),
        setting: this.dreams.setting(),
        ...(named === undefined ? {} : { named }),
      });
    } catch {
      return null;
    }
  }

  /**
   * "TODAY SO FAR HERE" (2026-10-24, lane W1; Mike's go 17:45, lightly held;
   * `self.TODAY_SO_FAR`, read at use): for a session starting on `at` in
   * `here.scope`, today's chapters written in THIS folder — the row's own
   * directory, the same rule as the Yesterday line's own-folder chapters
   * (`nameableHere`) — each by time, title, id and the start of its
   * session-written summary (`self/summaries.ts`). The line's forms, widest
   * first (`handoff/last-here.ts#todaySoFarForms`), or none.
   *
   * EACH EPISODE ONCE, as the Yesterday line: the episode "Last here" names
   * first is that line's (`lastHereNewest`, unless this delivery found no room
   * for it — `yesterdayKeepsNewest`), and one the Yesterday line names by id
   * (an episode written on both days) is that line's. Not the reader's own
   * session's. "Last here"'s "Before it" and "+N more here" leave out what this
   * line names (they skip any id the wake already carries).
   *
   * Other folders are not this line's: "Today, elsewhere" says them, under its
   * own gate, and the "About me, from another directory" line names an
   * about-me chapter from there — so no chapter is named by both.
   *
   * Reads only: the walk the wake already made, one chapter read for the date
   * (`chaptersOn`) and one grouped read of the summaries. Never throws.
   */
  private todaySoFarFor(at: string, here: WakeHere | undefined, yesterday: string): { forms: string[]; summaries: string[] } {
    const none = { forms: [], summaries: [] };
    if (!SELF_TUNABLES.TODAY_SO_FAR || here === undefined || (here.scope ?? "").trim().length === 0) return none;
    try {
      const day = this.store.livedDay();
      const fromDay = Math.max(0, day - LAST_HERE_LIFE_DAYS + 1);
      const newest = this.yesterdayKeepsNewest ? null : this.lastHereNewest(here);
      const named = new Set([...yesterday.matchAll(/\((epi_[0-9a-f]+)\)/g)].map((m) => m[1]));
      const walk = new Map([...this.chaptersInWindow(day).values()].map((c) => [c.id, c] as const));
      const reader = here.session ?? null;
      const mine = chaptersOn(this.store, at, { fromDay }).filter(
        (c) => this.nameableHere(c.scope ?? null, false, here) && !named.has(c.id) && !(reader !== null && walk.get(c.id)?.session === reader),
      );
      const listed = mine.filter((c) => c.id !== newest);
      if (listed.length === 0) return none;
      if (listed.length < mine.length && newest !== null) this.yesterdayLeftOut = newest;
      const zone = this.store.zone();
      // A summary held or removed is not told (WS2).
      const summaries = chapterSummaries(this.store, listed.map((c) => c.id), { withoutDenied: true });
      const written = (c: ChaptersOnDate): number => walk.get(c.id)?.writtenAt ?? c.createdAt;
      const chapters: TodayChapter[] = [...listed]
        .sort((a, b) => written(a) - written(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .map((c) => {
          const held = summaries.get(c.id);
          const last = held === undefined ? undefined : held.get(Math.max(...held.keys()));
          const at = walk.get(c.id)?.writtenAt;
          return {
            id: c.id,
            title: c.title,
            time: at === undefined ? "" : (localStamp(at, zone).split(" ")[1] ?? ""),
            summary: last?.body ?? "",
          };
        });
      const forms = todaySoFarForms(chapters);
      return { forms, summaries: todaySoFarSummaryForms(chapters, forms) };
    } catch {
      return none;
    }
  }

  /**
   * MAY DAY'S END'S SUMMARY OF `date` BE SHOWN IN A WAKE FOR `here`? Its text
   * when so, else null (2026-10-24, lane W1; the brief's privacy gate, held
   * firmly). Day's end reads the WHOLE day — every chapter of it, store-wide,
   * and the day's strongest memories, whatever folder wrote them
   * (`dream/slices.ts#dayJournal`, `pageWriterInput`; its recall reaches the
   * store too), short of a folder that doesn't export at the night it ran
   * (`dream/slices.ts`, 2026-10-30) — so what it cites does not bound what its
   * words drew on, and a folder set off since was read while it was on. It is
   * shown only when ALL of:
   *
   *   - every memory it cites comes from this folder or one whose scope
   *     setting is on, and records its folder (its chapter's, for a chapter's
   *     summary: `memoryFolder`) — whatever its mark, since Y2 (2026-10-25,
   *     Mike's go, lightly held): the summary may mention other folders' work,
   *     as "Today, elsewhere" names their work by title. Until then only a
   *     cite marked about me, us or the owner crossed (`nameableHere`). A cite
   *     that no longer reads (removed, forgotten), is denied, or is not a
   *     memory fails it. A cite the night wrote (a dream's merge or gist, a
   *     reflection's entry) may be filed under no folder or the night's, so it
   *     is read by its originals' folders (`nightOriginFolders`), and fails
   *     when any original is not open or cannot be told (review of Y2);
   *   - every chapter written that day (`chaptersWrittenOn`, unbounded by
   *     birth day, archived and merged episodes included) comes from this
   *     folder or one whose scope setting is on, and records its folder;
   *   - every memory of that day AS DAY'S END PICKS THEM (`writer.ts#isOfDay`:
   *     lived that day, a second-hand write-up the next morning included, or a
   *     dream's merge of such) that existed when the summary was told, archived
   *     and merged rows included, the night's own merges, gists and reflections
   *     read by their originals' folders as a cite is, comes from this folder or
   *     one whose scope setting is on, and records its folder.
   *
   * The store is read as day's end SAW it, not as the night left it: the
   * dream archives and merges after day's end has read the day (review of
   * #614), and a row born after the summary was told cannot be in it. Nor is
   * a row written that day but lived on another handed to it (2026-10-30, the
   * 10-29 summary: a write-up of an earlier day, from a folder set off since,
   * was filed that morning and hid the day for everyone): day's end does not
   * pick by when a row was written. What it cannot see: a memory erased since
   * (its row is gone), and whatever day's end's recall reached, on any day, in
   * a folder that was on that night — a summary's cites are the only bound on
   * that. A folder closed that night was not readable at all (`dream/slices.ts`).
   *
   * One rule for all three: a folder the owner has turned off, paused or set
   * to observe (`exportsFrom` false) holds the summary back wherever it shows
   * in that day, and the wake falls back to the chapter list. No way to ask
   * the scope setting (`exportsFrom` absent) and nothing from another folder
   * passes. Stricter than the brief's floor (cites, plus chapters only when
   * nothing is cited) because the prose can carry a private folder's day
   * without citing it. Never throws: a store that will not answer shows no
   * summary. A summary held back says so in one row per date and cause
   * (`noteDaySummaryHeld`), kinds only.
   */
  private daySummaryShown(date: string, here: WakeHere | undefined): string | null {
    try {
      const told = daySummaries(this.store, { sinceDay: Math.max(0, this.store.livedDay() - LAST_HERE_LIFE_DAYS) }).find((s) => s.about === date);
      if (told === undefined || told.text.trim().length === 0) return null;
      const norm = (s: string): string => s.trim().replace(/\/+$/, "");
      const own = norm(here?.scope ?? "");
      const exportsFrom = here?.exportsFrom;
      const open = (scope: string | null): boolean => {
        if (scope === null || norm(scope).length === 0) return false;
        if (own.length > 0 && norm(scope) === own) return true;
        if (exportsFrom === undefined) return false;
        try {
          return exportsFrom(scope) === true;
        } catch {
          return false;
        }
      };
      const held = (what: DaySummaryHeldWhat, why: DaySummaryHeldWhy): null => {
        this.noteDaySummaryHeld(date, what, why);
        return null;
      };
      /** Why these folders may not be read here, or null when they all may. */
      const shut = (folders: readonly (string | null)[] | null): DaySummaryHeldWhy | null => {
        if (folders === null) return "night-origins";
        for (const f of folders) {
          if (open(f)) continue;
          return f === null || norm(f).length === 0 ? "no-folder" : exportsFrom === undefined ? "no-setting" : "folder-closed";
        }
        return null;
      };
      const zone = this.store.zone();
      // THE STORE AS DAY'S END SAW IT, NOT AS THE NIGHT LEFT IT (review of
      // #614): archived and merged rows count too — the night's dream archives
      // and merges after day's end has read them — and a chapter or memory
      // with no folder recorded fails, as it does in `nameableHere`. A memory
      // written from a chapter reads its chapter's folder (`memoryFolder`).
      for (const id of this.store.list({ type: "episode" })) {
        const row = this.store.row(id);
        if (row === undefined || chaptersWrittenOn(row, date, zone) === 0) continue;
        const why = shut([row.origin_scope]);
        if (why !== null) return held("chapter", why);
      }
      // The day's memories exactly as day's end picks them (`writer.ts#dayMemories`,
      // `isOfDay`: the day LIVED, so a second-hand write-up the next morning is
      // that day's, and a row written that day about another day is not), born
      // before the summary was told. The night's own rows (a merge, a gist, a
      // reflection's entry) may be filed under no folder or the night's, so they
      // are read by their originals' folders (`nightOriginFolders`, review of
      // Y2): a night that ran early in the day may have merged an older memory
      // of a folder since set off, and day's end reads that merge as the day's.
      const denied = new Set(this.store.deniedIds());
      // A LINE THE PAGE SET DOWN (2026-12-23) has no folder, and is no part of the
      // day: day's end isn't handed one. A summary the code marked as written
      // without them (`apart`) passes over them, and over nothing else. Asked
      // again here, since the reflection may set lines down after the day was
      // told: one that repeats a line, or tried to cite one, holds, and so does any
      // when somebody asked for a line to go.
      const lineWhy = setDownHolds(this.store, date, told.text) ?? (told.apart === "no" ? "set-down" : null);
      if (lineWhy !== null) return held("memory", lineWhy);
      const setDown = told.apart === "yes" ? intactSetDowns(this.store, date) : new Set<string>();
      for (const id of this.store.list({ type: "memory", learnedOnFrom: date })) {
        const row = this.store.row(id);
        if (row === undefined || (row.created_at !== null && row.created_at > told.at) || !isOfDay(this.store, row, date)) continue;
        if (setDown.has(id) && !denied.has(id)) continue;
        const why = shut(isNightRow(row) ? this.nightOriginFolders(row, denied) : [this.memoryFolder(row)]);
        if (why !== null) return held("memory", why);
      }
      // THE CITES, BY FOLDER ALONE (2026-10-25, Y2): the same `open` as the
      // day's chapters and memories above — whatever the cite's mark. Until
      // Y2 only a cite marked about me, us or the owner crossed folders
      // (`nameableHere`), so day's end, which tells the whole day, almost
      // never showed for someone who works in several (10-24: one ~/motelier
      // `work` cite held it in ~/counterparts).
      // A cite the NIGHT wrote (a dream's merge or gist, a reflection's
      // entry) may be filed under no folder or the night's (FS1: a dream's
      // under its sources' shared folder): it is read by its originals' folders instead
      // (`nightOriginFolders`, review of Y2), and fails when any of them is
      // not open or cannot be told.
      for (const id of told.cites) {
        if (denied.has(id)) return held("cite", "denied");
        const row = this.store.row(id);
        if (row === undefined || row.type !== "memory") return held("cite", "gone");
        const why = shut(isNightRow(row) ? this.nightOriginFolders(row, denied) : [this.memoryFolder(row)]);
        if (why !== null) return held("cite", why);
      }
      return told.text;
    } catch {
      this.noteDaySummaryHeld(date, "store", "unreadable");
      return null;
    }
  }

  /**
   * A DAY'S SUMMARY WAS HELD BACK, AND BY WHAT KIND OF CAUSE (2026-10-30): one
   * durable row per date and cause (`DAY_SUMMARY_HELD_EVENT`), so a wake that
   * falls back to the chapter list is not silent. Kinds only: no words of the
   * summary, no folder, no id. It writes only when a summary exists and was
   * held, at a session start; the gate is the only caller. Never under
   * observer; never throws.
   */
  private noteDaySummaryHeld(about: string, what: DaySummaryHeldWhat, why: DaySummaryHeldWhy): void {
    try {
      this.emit("counterpart.daysummary.held", undefined, { about, what, why });
      if (this.observer) return;
      this.store.appendEvent({
        name: DAY_SUMMARY_HELD_EVENT,
        day: this.store.livedDay(),
        dedupKey: `${DAY_SUMMARY_HELD_EVENT}:${about}:${what}:${why}`,
        payload: { about, what, why },
      });
    } catch {
      /* a row that cannot be recorded still held the summary back */
    }
  }

  /**
   * IS THIS "NEARBY" ITEM KEPT OUT OF A WAKE FOR `here`? (review of Y2,
   * 2026-10-25; the brief's privacy lines.) The published bundle chooses its
   * hints store-wide, for no reader, so a chapter's summary — the chapter's
   * own account of the work — from a folder the owner set off, paused or to
   * observe was listed in every other folder's wake. Kept out: a chapter's
   * summary (`source` episode, written from a chapter) whose folder
   * (`memoryFolder`) is another folder whose scope setting is not on, or any
   * other folder when the setting cannot be read (`exportsFrom` absent) — and,
   * for a reader that names no folder (`here.scope` absent), every summary
   * that recorded one (P1: fail closed). Read on both roads to a wake's hints:
   * the assembly (`Self#assemble`) and the published bundle delivered as it is
   * (`Self#wake`, `briefing-delivery.ts#hintsForReader`). One
   * whose chapter recorded no folder (from before folders) is kept, as
   * before: there is no folder to ask about. A store that will not answer
   * keeps it out.
   *
   * ANY OTHER HINT (2026-12-23) from a folder whose setting IS READ and is not
   * on (off, paused, observer) is kept out as well; until then it was listed in
   * every other folder's wake (self INTERFACE-GAPS §14). By the fence's own
   * rule (`dream/slices.ts#memoryClosedTo`): a night's row by its originals'
   * folders, one that is gone passed over; with none left, by its own. Where the
   * setting cannot be read, these stay: they are the person's memories, not a
   * folder's account of its work, and most hosts' readers name no folder.
   *
   * WHATEVER IT IS MARKED, as "Coming up" is (#697) and a plain reminder is
   * not (`reminderHeldBack`: the person's own is told from a closed folder).
   * That exception was made for a reminder asked for on a real date and said
   * once, where silence misses the day (prospective NOTES, 2026-10-30). A hint
   * is a standing list nobody asked for, shown chat after chat, and recall
   * still finds what it leaves out, so it takes the list's rule.
   */
  private hintKeptOut(id: string, here: WakeHere): boolean {
    try {
      const row = this.store.row(id);
      if (row === undefined || row.type !== "memory") return false;
      const norm = (s: string): string => s.trim().replace(/\/+$/, "");
      const own = norm(here.scope ?? "");
      if (row.source !== "episode" || !(row.origin_ref ?? "").startsWith("epi_")) {
        const setting = here.exportsFrom;
        if (setting === undefined) return false;
        const on = (f: string): boolean => norm(f) === own || setting(f) === true;
        if (memoryClosedTo(this.store, row, on)) return true;
        if (!isNightRow(row) || !originalsGone(this.store, row)) return false;
        const folder = this.memoryFolder(row);
        return folder !== null && norm(folder).length > 0 && !on(folder);
      }
      const folder = this.memoryFolder(row);
      if (folder === null) return false;
      if (own.length > 0 && norm(folder) === own) return false;
      return here.exportsFrom === undefined || here.exportsFrom(folder) !== true;
    } catch {
      return true;
    }
  }

  /**
   * THE FOLDERS A NIGHT ROW'S WORDS CAME FROM, for a privacy read (review of
   * Y2, 2026-10-25): a dream's merge (`meta.mergedFrom`), a dream's gist or
   * fold (`meta.sources`), a reflection's entry (`meta.cites`) — each is
   * filed under its sources' shared folder or none (FS1; a reflection's entry
   * under the night's), so its own `origin_scope` can't say whose memories it
   * rewords. Its originals are followed, a
   * night row among them through its own, `NIGHT_ORIGINS_DEPTH` deep, as
   * `self/writer.ts#isOfDay` follows a merge to its day; an archived original
   * reads as any row does. Null — the caller fails the cite — when it names
   * no originals, when one is gone, denied, or neither a memory nor a
   * chapter, or past the depth; an original with no folder recorded comes
   * back null in the list, and the caller's `open` fails it. Never throws.
   */
  private nightOriginFolders(row: { meta: string }, denied: ReadonlySet<string>, depth = 0): (string | null)[] | null {
    if (depth >= NIGHT_ORIGINS_DEPTH) return null;
    try {
      const meta = JSON.parse(row.meta) as Record<string, unknown>;
      const ids = new Set<string>();
      for (const key of ["mergedFrom", "sources", "cites"]) {
        const v = meta[key];
        if (Array.isArray(v)) for (const x of v) if (typeof x === "string" && x.length > 0) ids.add(x);
      }
      if (ids.size === 0) return null;
      const out: (string | null)[] = [];
      for (const id of ids) {
        if (denied.has(id)) return null;
        const orig = this.store.row(id);
        if (orig === undefined) return null;
        if (orig.type === "episode") {
          out.push(orig.origin_scope !== null && orig.origin_scope.trim().length > 0 ? orig.origin_scope : null);
          continue;
        }
        if (orig.type !== "memory") return null;
        if (!isNightRow(orig)) {
          out.push(this.memoryFolder(orig));
          continue;
        }
        const deeper = this.nightOriginFolders(orig, denied, depth + 1);
        if (deeper === null) return null;
        out.push(...deeper);
      }
      return out;
    } catch {
      return null;
    }
  }

  /**
   * THE FOLDER A MEMORY WAS WRITTEN IN, for a privacy read (2026-10-25, Y1):
   * its own `origin_scope`; else, for a memory written from a chapter (its
   * `origin_ref` an episode's id), that chapter's. Chapter-written memories
   * were born with no folder until Y1 (`self/index.ts#putSummary`), while
   * the chapter itself always recorded one — so this reads the rows already
   * written without a migration. Null when neither says: the caller's gate
   * fails it, as before. Never throws.
   */
  private memoryFolder(row: { type: string; origin_scope: string | null; origin_ref: string | null }): string | null {
    return memoryFolder(this.store, row);
  }

  /**
   * THE EPISODE "LAST HERE" NAMES FIRST in a wake for `here` — the newest
   * chapter written in its directory by another session, as
   * `lastHereFacts` reads it — or null: no directory, none here, or a store
   * that will not answer. Never throws.
   */
  private lastHereNewest(here: WakeHere | undefined): string | null {
    const scope = here?.scope?.trim() ?? "";
    if (scope.length === 0) return null;
    try {
      return this.chaptersHereFor(scope, here?.session ?? null, this.chaptersInWindow(this.store.livedDay()))[0]?.chapter.id ?? null;
    } catch {
      return null;
    }
  }

  /**
   * May a chapter born in `scope` be named, by title and id, in a wake for
   * `here`? Its own directory's, yes; another's only on the "About me, from
   * another directory" gate (`selfChapterElsewhere`): about me, us or the
   * owner, and that directory's scope setting on. No directory recorded, or
   * no way to ask, and it is not. Never throws.
   */
  private nameableHere(scope: string | null, aboutMe: boolean, here: WakeHere | undefined): boolean {
    if (scope === null) return false;
    const norm = (s: string): string => s.trim().replace(/\/+$/, "");
    const own = norm(here?.scope ?? "");
    if (own.length > 0 && norm(scope) === own) return true;
    const exportsFrom = here?.exportsFrom;
    if (!aboutMe || exportsFrom === undefined) return false;
    try {
      return exportsFrom(scope) === true;
    } catch {
      return false;
    }
  }

  /** Every session's latest chapter among the episodes born inside the
   *  fortnight — the SQL bound on the walk (review of #300 MINOR-5). */
  private chaptersInWindow(day: number): Map<string, ChapterHere> {
    // One walk per delivery (2026-10-10): the "Today, elsewhere" line and
    // the handoff pointer read the same chapters.
    if (this.delivering && this.deliveryWalk?.day === day) return this.deliveryWalk.chapters;
    // A chapter's sentences about a deleted memory stay out of its lines until they are cut (DEL2).
    let pending: PendingKeys | null = null;
    try {
      pending = pendingKeys(this.store);
    } catch {
      pending = null;
    }
    const keys = pending;
    // A chapter whose title a delete cut is listed by its id alone (`UNTITLED_CHAPTER`), never by its first words.
    const untitled = titleCutRows(this.store);
    const out = chaptersBySession(this.store, {
      fromDay: Math.max(0, day - LAST_HERE_LIFE_DAYS + 1),
      ...(keys === null || keys.chapters.size === 0 ? {} : { shown: (id: string, body: string) => shownBody(this.store, id, body, keys) }),
      ...(untitled.size === 0 ? {} : { untitled }),
    });
    if (this.delivering) this.deliveryWalk = { day, chapters: out };
    return out;
  }

  /**
   * HOW CURRENT THIS DIRECTORY'S POINTER IS, at delivery (2026-09-30): when
   * it was written, in the store's zone, and why it may be out of date
   * (`handoffStale`) — one sentence, for each handoff shown (2026-10-18; the
   * work since and how much of it was written up left the wake line that day,
   * for doctor and `counterparts coverage` to say). Null when the write time
   * is unknown: the line then says the date alone, as it always did.
   */
  private handoffSince(
    h: Handoff,
    scope: string,
    here?: WakeHere,
    allHere?: ReturnType<Counterpart["chaptersHereFor"]>,
  ): PointerSince | null {
    const writtenAt = this.handoffs.writtenAt(h);
    if (writtenAt === null) return null;
    const zone = this.store.zone();
    return { written: localStamp(writtenAt, zone), stale: this.handoffStale(h, scope, writtenAt, here, allHere) };
  }

  /**
   * WHY THIS HANDOFF MAY BE OUT OF DATE, at delivery (2026-10-01, random-f2's
   * item 1: a handoff still said it was waiting on a fix
   * the morning after that fix was installed). Two facts already recorded, and no
   * judging whether what it waited on happened: the release that wrote it —
   * the row's own stamp, else the version its session opened with — is older
   * than the one installed now; or a session other than its writer wrote a
   * chapter in this directory after it. Null when neither; never throws.
   */
  private handoffStale(
    h: Handoff,
    scope: string,
    writtenAt: number,
    here?: WakeHere,
    allHere?: ReturnType<Counterpart["chaptersHereFor"]>,
  ): string | null {
    try {
      let writtenWith = h.build ?? null;
      if (writtenWith === null && h.session !== null && here?.openedWith !== undefined) {
        try {
          writtenWith = here.openedWith(h.session);
        } catch {
          writtenWith = null;
        }
      }
      let newerChapter = false;
      try {
        newerChapter = (allHere ?? this.chaptersHereFor(scope, null)).some(
          (c) => c.chapter.session !== h.session && c.chapter.writtenAt > writtenAt,
        );
      } catch {
        newerChapter = false;
      }
      // How old, in calendar days of the store's zone (2026-10-18): what a
      // person means by "two days old", which lived days are not.
      let age: number | null = null;
      try {
        const zone = this.store.zone();
        age = daysBetween(localDate(writtenAt, zone), localDate(this.store.now(), zone));
      } catch {
        age = null;
      }
      return staleWords({ writtenWith, installed: here?.installed ?? null, newerChapter, age });
    } catch {
      return null;
    }
  }

  /**
   * WRITE THIS SESSION'S HANDOFF FOR THIS DIRECTORY — the one seam, reached
   * today by the optional `handoff` field on the `session_end` tool. No second
   * ask and no second pacer: the field rides the ask that already exists
   * (self/CONTRACT's scar). One live row per directory per session; `model`
   * is the writing session's, from host state, so the wake can say who.
   */
  writeHandoff(
    body: string,
    ctx: { scope: string; session?: string | null; model?: string | null; build?: string | null; day?: number },
  ): HandoffWrite {
    return this.store.door(() => {
      return this.handoffBehind(
        this.handoffs.write({
          body,
          scope: ctx.scope,
          ...(ctx.session === undefined ? {} : { session: ctx.session }),
          ...(ctx.model === undefined ? {} : { model: ctx.model }),
          ...(ctx.build === undefined ? {} : { build: ctx.build }),
          ...(ctx.day === undefined ? {} : { day: ctx.day }),
        }),
      );
    });
  }

  /**
   * A HANDOFF CHANGED, SO THE WAKE IS BEHIND IT (2026-10-10): the bundle's
   * room for the handoff pointer is sized at render time, so a new, retired
   * or cleared handoff waited for the next lived day to get its room or give
   * it back. The mark is set here because `handoff/` does not import `self/`.
   * Only on a write that landed: a refusal changed nothing.
   */
  private handoffBehind(out: HandoffWrite): HandoffWrite {
    if (out.written) markWakeBehind(this.store, "handoff");
    if (out.earlier !== undefined && out.id !== null) {
      try {
        carryHandoffMentions(this.store, out.id, out.earlier, this.nowFn());
      } catch (err) {
        this.emit("counterpart.handoff.mentions.failed", out.earlier, { error: errCode(err) });
      }
    }
    return out;
  }

  /**
   * RETIRE ONE HANDOFF IN THIS DIRECTORY BY ITS ID, whoever wrote it — the
   * `session_end` tool's `retireHandoff` field. See `Handoffs.retire`.
   */
  retireHandoff(id: string, ctx: { scope: string; session?: string | null; day?: number }): HandoffWrite {
    return this.store.door(() => {
      return this.handoffBehind(
        this.handoffs.retire(id, {
          scope: ctx.scope,
          ...(ctx.session === undefined ? {} : { session: ctx.session }),
          ...(ctx.day === undefined ? {} : { day: ctx.day }),
        }),
      );
    });
  }

  // ── a deleted memory's mentions (DEL1, 2026-12-10, `self/mentions.ts`) ──

  /**
   * WHERE ELSE A DELETED MEMORY IS MENTIONED, found now and recorded (keys and
   * places, never words), for the delete's answer and the night. `doc` is the
   * memory's words while they can still be read (a hold, or before the
   * console's erase); null finds it by its id only. The wake is behind: it
   * leaves those sentences out from now on. Never throws: what fails finds
   * nothing.
   */
  recordMentionsOf(id: string, doc: { title?: string | null; body: string } | null, now = false): Mentions {
    try {
      if (this.observer) return NO_MENTIONS;
      const found = findMentions(this.store, id, doc === null ? null : { title: doc.title ?? null, body: doc.body }, readStoredPage(this.store), this.daysTold());
      // "Remove it now" cuts what says it in its own words too, which otherwise waits for the erase.
      const item = recordMentions(this.store, id, now ? { ...found, page: [...found.page, ...(found.quoted ?? [])] } : found, this.nowFn());
      if (item !== null) markWakeBehind(this.store, "removal");
      return found;
    } catch {
      return NO_MENTIONS;
    }
  }

  /** The page's sentences, as they stand on it, that a delete asked the night to write without. */
  mentionedOnPage(): string[] {
    try {
      const keys = pendingKeys(this.store).page;
      if (keys.size === 0) return [];
      const page = this.self.page();
      return page === null ? [] : pageClaims(page.body).filter((s) => keys.has(claimKey(s)));
    } catch {
      return [];
    }
  }

  /**
   * CUT WHAT A DELETED MEMORY'S MENTIONS STILL SAY (DEL1): "remove it now"
   * (`ids`: that memory) and the night's last word (`night`: every one
   * waiting, then settled). The page through its own door (`Self#cutPage`),
   * a chapter summary revised (archived when nothing is left), a handoff
   * revised (retired when nothing is left). While the memory's words can
   * still be read the places are looked for again first, so a sentence
   * written since is found too. Never throws; counts what it cut.
   */
  cutMentions(opts: { ids?: readonly string[]; by: "session" | "owner"; night: boolean; session?: string | null }): { items: number; page: number; summaries: number; handoffs: number; chapters: number; settled: number; pageWaits: boolean } {
    try {
      const cut: string[] = [];
      const out = this.store.door(() => this.cutMentionsIn(opts, cut));
      for (const row of cut) this.chapterFile(row);
      return out;
    } catch {
      return { items: 0, page: 0, summaries: 0, handoffs: 0, chapters: 0, settled: 0, pageWaits: false };
    }
  }

  /** `cutChapters`: gets the chapters it cut. Their files are written after the door, which may still undo the rows. */
  private cutMentionsIn(opts: { ids?: readonly string[]; by: "session" | "owner"; night: boolean; session?: string | null }, cutChapters: string[]): { items: number; page: number; summaries: number; handoffs: number; chapters: number; settled: number; pageWaits: boolean } {
    const out = { items: 0, page: 0, summaries: 0, handoffs: 0, chapters: 0, settled: 0, pageWaits: false };
    if (this.observer) return out;
    try {
      const want = opts.ids === undefined ? null : new Set(opts.ids);
      if (opts.night) recheckEarlierHandoffs(this.store, this.nowFn());
      const pending = pendingMentions(this.store).filter((i) => want === null || want.has(i.id));
      if (pending.length === 0) return out;
      // Looked for again while the words are there (a hold's window): the record only adds.
      for (const i of pending) {
        const doc = this.store.heldProse(i.id);
        if (doc !== null) recordMentions(this.store, i.id, findMentions(this.store, i.id, { title: doc.title ?? null, body: doc.body }, readStoredPage(this.store), this.daysTold()), this.nowFn());
      }
      const ids = pending.map((i) => i.id);
      const items = readMentionItems(this.store).filter((i) => ids.includes(i.id));
      const reason = MENTION_CUT_REVISE_REASON;
      // A PAGE HELD PAST ITS ROOM WAITS TO BE KEPT (`Self#keepHeldPage`, at a
      // run's end or a later boundary): a cut now would move the page's
      // version, and the keep would then refuse, losing the night's page. The
      // page's sentences wait (the wake still leaves them out); the next cut
      // takes them, after the keep.
      const pageKeys = new Set(items.flatMap((i) => i.page));
      out.pageWaits = pageKeys.size > 0 && this.self.heldPageWaiting();
      if (!out.pageWaits) {
        const page = this.self.cutPage(pageKeys, { by: opts.by, reason, deniedIds: ids, ...(opts.session === undefined ? {} : { session: opts.session }) });
        if (page !== null && page.written) out.page = 1;
      }
      const merge = (pick: (i: MentionItem) => Readonly<Record<string, readonly string[]>>): Map<string, Set<string>> => {
        const m = new Map<string, Set<string>>();
        for (const i of items) for (const [row, ks] of Object.entries(pick(i))) m.set(row, new Set([...(m.get(row) ?? []), ...ks]));
        return m;
      };
      const denied = new Set(this.store.deniedIds());
      for (const [row, keys] of merge((i) => i.summaries)) {
        if (denied.has(row) || this.store.row(row)?.archived === 1) continue;
        try {
          const body = this.store.readProse(row).body;
          const cut = cutSentences(body, (x) => keys.has(claimKey(x)));
          if (cut.cut === 0) continue;
          const model = this.store.row(row)?.model ?? null;
          // NOTHING LEFT: the words are blanked before the row is archived, so
          // an archived summary read by its id says nothing of it.
          this.store.revise(row, { body: cut.body.trim().length === 0 ? MENTION_CUT_BODY : cut.body, reason, ...(model === null ? {} : { model }) });
          if (cut.body.trim().length === 0) this.store.archive(row, MENTION_CUT_REASON);
          out.summaries += 1;
        } catch {
          /* one summary that will not read is left as it was */
        }
      }
      const cutHandoffs = new Set<string>();
      for (const [row, keys] of merge((i) => i.handoffs)) {
        if (denied.has(row)) continue;
        const live = liveHandoffRows(this.store).find((r) => r.id === row);
        // An earlier version of one is cut in place: it is archived already, and in no wake.
        const of = live === undefined ? this.earlierHandoffOf(row) : null;
        if (live === undefined && of === null) continue;
        try {
          const body = this.store.readProse(row).body;
          const cut = cutSentences(body, (x) => keys.has(claimKey(x)));
          if (cut.cut === 0) continue;
          // The words left are still the writing session's: its model stays on the row.
          const model = this.store.row(row)?.model ?? null;
          const empty = cut.body.trim().length === 0;
          this.store.revise(row, { body: empty ? MENTION_CUT_BODY : cut.body, reason, ...(model === null ? {} : { model }) });
          if (live !== undefined && empty) this.retireHandoff(row, { scope: live.scope, ...(opts.session === undefined ? {} : { session: opts.session }) });
          else if (live !== undefined) markWakeBehind(this.store, "handoff");
          // Counted once with its earlier versions, as the delete's answer names it.
          cutHandoffs.add(of ?? row);
          out.handoffs = cutHandoffs.size;
        } catch {
          /* one handoff that will not read is left as it was */
        }
      }
      // THE JOURNAL (DEL2): a chapter's sentences that mention it are cut from
      // the episode, its headings kept; a journal left with no sentence at all
      // told only of it, and is blanked and archived as a summary is.
      for (const [row, keys] of merge((i) => i.chapters)) {
        if (denied.has(row)) continue;
        const r = this.store.row(row);
        if (r === undefined || r.archived === 1) continue;
        try {
          const body = this.store.readProse(row).body;
          const cut = cutSentences(body, (x) => keys.has(claimKey(x)));
          if (cut.cut === 0) continue;
          const empty = pageClaims(cut.body).length === 0;
          // Not new writing: the journal keeps when it was last written.
          this.store.revise(row, { body: empty ? MENTION_CUT_BODY : cut.body, reason, touch: false, ...(r.model === null ? {} : { model: r.model }) });
          if (empty) this.store.archive(row, MENTION_CUT_REASON);
          cutChapters.push(row);
          out.chapters += 1;
        } catch {
          /* one journal that will not read is left as it was */
        }
      }
      // SETTLED ONLY WHERE NOTHING OF IT IS LEFT: an item is settled when no
      // place it names still holds one of its sentences — a page that waits,
      // a revise that threw, a summary that would not read keep it waiting.
      const settled = new Set<string>();
      if (opts.night || want !== null) {
        const page = this.self.page();
        for (const i of readMentionItems(this.store).filter((x) => ids.includes(x.id))) {
          const pk = new Set(i.page);
          const still =
            (page !== null && (holdsKey(page.body, pk) || (page.short !== null && holdsKey(page.short.body, pk)))) ||
            Object.entries(i.summaries).some(([row, ks]) => this.placeHolds(row, ks, true)) ||
            Object.entries(i.handoffs).some(([row, ks]) => this.placeHolds(row, ks, false)) ||
            Object.entries(i.chapters).some(([row, ks]) => this.placeHolds(row, ks, true));
          if (!still) settled.add(i.id);
        }
      }
      markMentions(this.store, ids, this.nowFn(), settled);
      out.items = ids.length;
      out.settled = settled.size;
      markWakeBehind(this.store, "removal");
      this.emit("self.mentions.cut", undefined, { items: out.items, page: out.page, summaries: out.summaries, handoffs: out.handoffs, chapters: out.chapters, settled: out.settled, pageWaits: out.pageWaits, night: opts.night });
      return out;
    } catch {
      return out;
    }
  }

  /**
   * A chapter's own file in `journal/` says what the chapter says now (2027-01-01): until then a cut was in the store
   * alone, and the file kept the deleted memory's words. Never throws; a file that would not be written is a durable row
   * (doctor reads it), and the next boundary tries it again (`self/journal-file.ts#syncCutCopies`).
   */
  private chapterFile(row: string): void {
    noteJournalCopy(this.store, syncJournalCopy(this.store, row), { day: this.store.livedDay(), site: "cut" });
  }

  /** Of these rows, the chapters'. */
  private chapterFiles(rows: readonly string[] = []): void {
    for (const row of rows) if (this.store.row(row)?.type === "episode") this.chapterFile(row);
  }

  /** The handoff this row is an earlier version of (`EARLIER_OF_META`), or null. */
  private earlierHandoffOf(id: string): string | null {
    const row = this.store.row(id);
    return row === undefined ? null : earlierHandoffOf(row);
  }

  /** Does this summary or handoff, live and readable, still hold one of `keys`? An unreadable one does, for safety. */
  private placeHolds(row: string, keys: readonly string[], summary: boolean): boolean {
    try {
      const r = this.store.row(row);
      if (!summary && this.earlierHandoffOf(row) !== null) {
        return !this.store.deniedIds().includes(row) && holdsKey(this.store.readProse(row).body, new Set(keys));
      }
      if (r === undefined || r.archived === 1) return false;
      if (!summary && liveHandoffRows(this.store).every((h) => h.id !== row)) return false;
      return holdsKey(this.store.readProse(row).body, new Set(keys));
    } catch {
      return true;
    }
  }

  /** The day's-end summaries as told (DEL1's day places), most recent first. Never throws. */
  private daysTold(): DayTold[] {
    try {
      // Unhidden: a sentence an earlier delete hid may mention this memory too, and must be recorded as its own.
      return daySummaries(this.store, { unhidden: true }).map((d) => ({ about: d.about, text: d.text }));
    } catch {
      return [];
    }
  }

  /**
   * A DELETED MEMORY'S TITLE OFF WHAT QUOTES IT, AT ONCE (DEL2, 2026-12-15,
   * `self/deleted-titles.ts`): a chapter, or a chapter summary, titled with
   * the memory's title (exact or near-exact) loses that title now — a title
   * is a name, not prose, so it does not wait for the night. A `revise`, so
   * the old title is the version before it and an undo puts it back
   * (`restoreTitlesOf`). The record holds ids only. `doc` is the memory's
   * words while they can be read; null finds nothing. Counts what it cut, by
   * kind. Never throws.
   */
  cutTitlesOf(id: string, doc: { title?: string | null; body: string } | null): { chapters: number; summaries: number } {
    try {
      const out = this.store.door(() => this.cutTitlesOfIn(id, doc));
      // After the door, which may still undo the rows.
      if (out.chapters > 0) this.chapterFiles(readTitleCuts(this.store).get(id));
      return out;
    } catch {
      return { chapters: 0, summaries: 0 };
    }
  }

  private cutTitlesOfIn(id: string, doc: { title?: string | null; body: string } | null): { chapters: number; summaries: number } {
    if (this.observer) return { chapters: 0, summaries: 0 };
    const out = cutTitles(this.store, id, doc);
    if (out.chapters + out.summaries > 0) {
      markWakeBehind(this.store, "removal");
      this.emit("self.mentions.titles.cut", id, { chapters: out.chapters, summaries: out.summaries });
    }
    return out;
  }

  /**
   * AN UNDO PUTS THE TITLES BACK (DEL2): each row whose title the delete cut,
   * when nothing has titled it since, gets the title from the version the cut
   * kept. The record for `id` goes. Counts what it restored. Never throws.
   */
  restoreTitlesOf(id: string): number {
    try {
      const rows = readTitleCuts(this.store).get(id);
      const restored = this.store.door(() => this.restoreTitlesOfIn(id));
      if (restored > 0) this.chapterFiles(rows);
      return restored;
    } catch {
      return 0;
    }
  }

  private restoreTitlesOfIn(id: string): number {
    if (this.observer || !readTitleCuts(this.store).has(id)) return 0;
    const restored = restoreTitles(this.store, id);
    if (restored > 0) markWakeBehind(this.store, "removal");
    this.emit("self.mentions.titles.restored", id, { restored });
    return restored;
  }

  /** An undo's half (DEL1): the item goes, the wake is whole again. What it was, for the answer. */
  dropMentionsOf(id: string): MentionItem | null {
    try {
      if (this.observer) return null;
      const gone = dropMentions(this.store, id, this.nowFn());
      if (gone !== null) markWakeBehind(this.store, "removal");
      return gone;
    } catch {
      return null;
    }
  }

  /**
   * RETIRE THIS SESSION'S HANDOFF FOR THIS DIRECTORY — the same seam, reached
   * by sending the `session_end` field present and empty. Others' stand. See
   * `Handoffs.clear`.
   */
  clearHandoff(ctx: { scope: string; session?: string | null; day?: number }): HandoffWrite {
    return this.store.door(() => {
      return this.handoffBehind(
        this.handoffs.clear(ctx.scope, {
          ...(ctx.session === undefined ? {} : { session: ctx.session }),
          ...(ctx.day === undefined ? {} : { day: ctx.day }),
        }),
      );
    });
  }

  /** A named, durable refusal raised by a door — see `Handoffs.refuseWrite`. */
  refuseHandoff(
    reason: HandoffRefusal,
    ctx: { session?: string | null; day?: number } = {},
  ): HandoffWrite {
    return this.handoffs.refuseWrite(reason, ctx);
  }

  /** This directory's NEWEST live handoff, whoever wrote it, or null. A read:
   *  writes nothing. */
  readHandoff(scope: string): Handoff | null {
    return this.handoffs.read(scope);
  }

  /** Every live handoff for this directory, one per session, newest first. */
  readHandoffs(scope: string): Handoff[] {
    return this.handoffs.readAll(scope);
  }

  /**
   * WHAT THE COMPOSITION MUST LEAVE FOR DELIVERY — the preface always, and the
   * handoff pointer only while some directory holds a live one.
   *
   * Conditional, and that is the whole point: a store that has never had a
   * handoff composes its wake to exactly the number it composed before this
   * module existed, so "with no handoff written the wake is byte-identical to
   * master" is a property of the code rather than of a careful reading.
   *
   * Unconditional would be the simpler line and the wrong one in the other
   * direction too: a full store trimmed to `budget - PREFACE_RESERVE` already
   * fills the ceiling, so a pointer spliced at delivery would be dropped at
   * every wake and the only symptom would be `handoff.shown` going quiet.
   *
   * **Who pays, and how much, is `handoff/#reserveBytes`'s to decide**, and the
   * ceiling is passed in because it is half of that decision: the reserve is
   * store-wide while the pointer is per-directory, so on a small ceiling a
   * session that will be shown nothing would otherwise lose memories for it
   * (adversarial review MAJOR-1, measured). This root's only job is to hand over
   * the live blocks and the budget.
   *
   * The scan is bounded by the number of DIRECTORIES the owner has worked in —
   * a handful — and it never throws: a store that will not answer reserves
   * nothing, which composes the wake that master composes.
   *
   * **The "Last here" line rides the same reserve (2026-09-30).** Per
   * directory, each of its blocks is a candidate on its own and beside each of
   * that directory's handoff rungs, exactly as delivery tries them; the share
   * rule still takes the widest that passes, so the line can never make the
   * pointer cost more than the eighth it could already. With no handoff and
   * no line to carry — no chapter here inside the fortnight, and no later
   * session that wrote none (review of #636) — the reserve is zero as before.
   */
  private wakeReserveBytes(
    budgetBytes: number,
    work = this.workReserveBytes(budgetBytes),
    handoff = this.handoffRoom(budgetBytes).reserve,
  ): number {
    return PREFACE_RESERVE_BYTES + handoff + work;
  }

  /**
   * THE HANDOFF POINTER'S AND "LAST HERE"'S TERM of `wakeReserveBytes`, on
   * its own (2026-10-10): the composition lends it to "Arriving:" and "Still
   * open"'s first item after "Work here" and the Yesterday line's titles
   * (`self/briefing.ts#ROOM_ORDER`), and the delivery then drops "Last here"
   * first and shows fewer handoffs in what is left. Never throws.
   *
   * WHAT IS LENT STOPS AT THE NEWEST HANDOFF (review of #367): `lend` is the
   * reserve less every directory's smallest rung — its newest handoff alone,
   * with the margin — so the delivery shows fewer handoffs in full, never
   * none: the next session's instructions are not room "Arriving:" or
   * "Still open" takes. `keep`, the rest of the reserve, is lent to a plain
   * reminder due the day the wake is read and to nothing else
   * (`self/briefing.ts#ROOM_ORDER`'s `handoffsKept`): a promise with its day
   * on it outranks the pointer. With no handoff, all of it is `lend` (it is
   * "Last here"'s).
   */
  private handoffRoom(budgetBytes: number): { reserve: number; lend: number; keep: number } {
    const norm = (s: string): string => s.trim().replace(/\/+$/, "");
    const blocks: number[] = [];
    let byScope = new Map<string, number[]>();
    try {
      byScope = this.handoffs.liveBlockBytesByScope();
    } catch {
      byScope = new Map();
    }
    const handoffBytes = new Map<string, number[]>();
    for (const [scope, rungs] of byScope) {
      handoffBytes.set(norm(scope), [...(handoffBytes.get(norm(scope)) ?? []), ...rungs]);
      blocks.push(...rungs);
    }
    try {
      // With no chapter in the fortnight too (review of #636): the line then
      // names a later session that wrote none, and wants its room as much.
      const chapters = this.chaptersInWindow(this.store.livedDay());
      for (const scope of this.spans.scopes()) {
        // Sized as if every directory's chapters may cross, and as if any
        // session may be the line's, a headless one too: the reserve is a
        // bound, and the boundary cannot read the host's scope setting or
        // its registry.
        const lines = chapterRungBytes(this.lastHereFacts(scope, null, chapters, () => true), this.store.livedDay(), null);
        for (const l of lines) {
          blocks.push(l);
          for (const h of handoffBytes.get(norm(scope)) ?? []) blocks.push(l + 1 + h);
        }
      }
    } catch {
      /* no chapter lines is the reserve as it was */
    }
    const reserve = reserveBytes(blocks, budgetBytes);
    let kept = 0;
    for (const rungs of handoffBytes.values()) {
      const smallest = Math.min(...rungs.filter((b) => b > 0));
      if (Number.isFinite(smallest)) kept = Math.max(kept, smallest + HANDOFF_RESERVE_MARGIN_BYTES);
    }
    const lend = Math.max(0, reserve - kept);
    return { reserve, lend, keep: reserve - lend };
  }

  /**
   * THE ROOM THE WORK LINES NEED (2026-10-01, lane 8), beside the handoff's
   * and under the same share rule (`handoff/#reserveBytes`): the widest
   * directory's whole block, with the margin, while it is at most an eighth
   * of the budget; nothing past that, and nothing with the switch off or no
   * work anywhere. Its OWN term, not a rung of the handoff's: the handoff
   * block alone already sits near the eighth at the owner's ceiling, so a
   * combined candidate would never pass and the lines would never be carried.
   * What it takes comes out of the stored lanes by their trim order — Nearby
   * first. Never throws.
   *
   * **"LAST SAID HERE" RIDES THIS TERM (2026-10-11)**: its bound
   * (`LAST_EXCHANGE_LINE_MAX_BYTES` and a newline) alone and beside each
   * directory's block, when a session was at work in any directory inside the
   * line's window — a bound, since the boundary cannot know who opens the
   * next session where. Under the same share rule, so the term is still one
   * of `self/briefing.ts#DELIVERY_SHARED_RESERVES` and the page's limit still
   * holds. Here ON PURPOSE: this is the room the page borrows before it steps
   * down a rung (`Self#build`), so the line is never the reason the page is
   * shorter, and the lanes above "Work here" in `ROOM_ORDER` come first too;
   * what is left of it at a delivery is the line's, chosen before the work
   * lines (`addHandoffPointer`). Measured, docs/IMPROVEMENTS.md.
   */
  private workReserveBytes(budgetBytes: number): number {
    const said = this.exchangeWithin() ? LAST_EXCHANGE_LINE_MAX_BYTES + 1 : 0;
    const blocks: number[] = said > 0 ? [said] : [];
    if (!this.self.tunables.CRAFT_AT_DELIVERY) return reserveBytes(blocks, budgetBytes);
    try {
      // Once, not once per folder (2026-10-30): at every turn's end this walked
      // every settled pair once per folder that ever held experience, 540 ms of
      // the worker's 790 on the owner's 35 folders and 766 settled pairs.
      const settled = settledOver(this.store);
      for (const scope of this.spans.scopes()) {
        const { lines } = this.workHereLines(scope, undefined, undefined, settled);
        if (lines.length === 0) continue;
        blocks.push(workHereBytes(lines));
        if (said > 0) blocks.push(workHereBytes(lines) + said);
      }
      return reserveBytes(blocks, budgetBytes);
    } catch {
      return reserveBytes(said > 0 ? [said] : [], budgetBytes);
    }
  }

  /** Was a session at work in any directory inside "Last said here"'s window
   *  — not the store's own, where only the nightly run turn-ends? Never throws. */
  private exchangeWithin(): boolean {
    try {
      const now = this.nowFn();
      const norm = (s: string): string => s.trim().replace(/\/+$/, "");
      const own = norm(this.store.dir);
      return this.spans.scopes().some((scope) => norm(scope) !== own && exchangeLikely(this.spans, scope, now));
    } catch {
      return false;
    }
  }

  /** The DELIVERY-side record, distinct from the render-side one (scar §2.3). */
  noteWakeDelivered(sentinelSeen: string | null, expected: string | null): boolean {
    return this.self.noteDelivered(sentinelSeen, expected);
  }

  // ── the turn ───────────────────────────────────────────────────────────────

  /**
   * A turn boundary: append what is new, advance the cursor. Microseconds, no
   * model call, and it cannot throw — `SpanBuffer.capture` swallows its own
   * failures and returns a reason (§2 G1/G12).
   */
  captureSpans(input: { session: string; scope: string; turns: readonly CapturedTurn[] }): CaptureResult {
    const out = this.spans.capture(input);
    if (out.reason === "IO_FAILED") this.noteCaptureFailed(input.session);
    return out;
  }

  /**
   * A TURN THE BUFFER WOULD NOT TAKE, as a durable row (2026-09-30). The
   * buffer holds no store, so its failure is read off its own ring — the
   * newest `remember.write.failed` or `remember.capture.failed`, which this
   * synchronous call just emitted — and written here. Never throws.
   */
  private noteCaptureFailed(session: string): void {
    if (this.observer) return;
    const failed = this.spans
      .events()
      .reverse()
      .find((e) => e.name === "remember.write.failed" || e.name === "remember.capture.failed");
    const site = failed?.data?.["site"];
    const code = failed?.data?.["code"];
    try {
      this.store.appendEvent({
        name: CAPTURE_FAILED_EVENT,
        day: this.store.livedDay(),
        payload: {
          session,
          site: typeof site === "string" ? site : "capture",
          code: typeof code === "string" ? code : "UNKNOWN",
          date: this.store.today(),
        },
      });
    } catch (err) {
      this.emit("counterpart.capture.record.failed", undefined, { code: errCode(err) });
    }
  }

  /** An in-the-moment jot, riding in the buffer with ordinary spans. */
  captureJot(input: { session: string; scope: string; text: string }): CaptureResult {
    return this.spans.jot(input);
  }

  /**
   * Compose one turn's recall with ALL THREE borrowed channels bound
   * (`src/core/retrieval.ts`, SEAMS C/D/L): the alias map from `schemas/`, the
   * temporal cues from `prospective/`, the hop function from `associate/`. A
   * missing `at` means no temporal channel — a lived day is not a date.
   */
  recallForTurn(
    turn: RecallTurn,
    opts: {
      at?: string;
      /** Memory ids whose temporal cue is held back THIS turn: plain items the
       *  host is saying outright in the same breath (2026-09-26 review), so the
       *  model is not handed the same date twice in one turn. */
      withhold?: ReadonlySet<string>;
      /** No temporal cues at all THIS turn (2026-10-12): a turn nobody will
       *  read — the headless nightly run's own — must not spend the fires a
       *  person's day is owed. */
      noCues?: boolean;
      /** THE ECHO SKIP'S WINDOW (2026-10-19, feedback-loop part C), epoch ms:
       *  the host's last compaction of this conversation. Memories this
       *  session wrote at or after it are not handed back; absent, every one
       *  it wrote. */
      echoSince?: number;
      /** When the session began, epoch ms, when the host knows: bounds the
       *  echo read to the lived days since, and filters nothing. */
      sessionFrom?: number;
      /** The directory this session works in (context priming, 2026-10-19):
       *  its live handoffs are part of what is open here. Absent: none read. */
      scope?: string;
      /** The host's folder setting, read when first asked (FI1, 2026-10-30):
       *  what a named id may not carry across. Absent: a host with none. */
      foldersOn?: () => FolderOn;
      /** A person is at this turn (SO1 step 4's relevance lane, 2026-11-09): what
       *  waits on the owner and the turn touches may come up, and is recorded as
       *  raised. Absent or false: a host's or an agent's turn, and nothing does. */
      attended?: boolean;
      /** The host's folder setting as the wake reads it (`exportsFrom`), for where an item may come up. */
      exportsFrom?: (scope: string) => boolean;
      /** SESSION ARMS (2026-11-30, `recall/arms.ts`): this store opted in
       *  (`"sessionArms": true`). Absent or false: every change runs "new"
       *  and the decision row carries no `arms`. */
      arms?: boolean;
    } = {},
  ): RecallResult {
    // THE TEMPORAL CUES ARE COMPUTED HERE, not inside `composeTurn`, for one
    // reason: the window each one came from has to survive the turn, so the
    // arrivals the gate actually admitted can SPEND their fire budget below.
    // `composeTurn` skips its own read when `turn.temporal` is already set, so
    // this is the same channel and the same ceiling (§12 G1, G5) — one read of
    // `arrivals()`, never two.
    // WHERE THE TIME WENT (LT2, 2026-11-09): one clock from here through the
    // record, lapped at each step (`recall/steps.ts`); read by nothing that decides.
    const clock = turn.clock ?? new StepClock();
    const arrived =
      opts.at === undefined || turn.temporal !== undefined
        ? null
        : opts.noCues === true
          ? []
          : this.prospective.arrivals({
            at: opts.at,
            ...(turn.day === undefined ? {} : { day: turn.day }),
            sessionId: turn.sessionId,
          }).arrivals.filter((a) => opts.withhold?.has(a.memoryId) !== true);
    const cued: RecallTurn =
      arrived === null ? turn : { ...turn, temporal: arrived.map((a) => ({ id: a.memoryId, weight: a.cueWeight })) };
    clock.lap("arrivals");
    const echo = turn.echo ?? this.echoOf(turn.sessionId, opts.echoSince, opts.sessionFrom);
    const echoed: RecallTurn = echo.size === 0 ? cued : { ...cued, echo };
    clock.lap("echo");
    const placed: RecallTurn = turn.elsewhere !== undefined ? echoed : this.withElsewhere(echoed, opts.scope);
    const withCues: RecallTurn = this.withNamedFence(placed, opts.foldersOn, opts.scope);
    clock.lap("place");
    const meant = this.withSemantic(withCues);
    clock.lap("embed");
    const prime = this.withPrime(meant, opts.scope);
    // A session with no id to hash would put every such turn on one arm: none.
    const turnArms =
      opts.arms === true && prime.arms === undefined && isKnownSession(turn.sessionId)
        ? armsFor(turn.sessionId, opts.at ?? this.store.today())
        : null;
    const primed: RecallTurn = turnArms === null ? prime : { ...prime, arms: turnArms };
    clock.lap("primeContext");
    // `retrieval.ts#recallTurn` in two steps, so the binding is timed apart.
    const composed = composeTurn(primed, {
      schemas: this.schemas,
      prospective: this.prospective,
      associate: this.associate,
      ...(opts.at === undefined ? {} : { at: opts.at }),
    });
    clock.lap("compose");
    // WAITING ON THE OWNER, AND THIS TURN TOUCHES IT (SO1 step 4, point 2): one
    // line after the recall block, its bytes taken from recall's room first.
    const owed =
      opts.attended === true && !this.observer && opts.scope !== undefined && isDirectoryScope(opts.scope) && isKnownSession(turn.sessionId)
        ? owedForTurn(this, { text: stripBoilerplate(turn.text).text, scope: opts.scope, ...(opts.exportsFrom === undefined ? {} : { exportsFrom: opts.exportsFrom }) })
        : null;
    clock.lap("owed");
    const owedBytes = owed === null ? 0 : byteLength(`${owed.line}\n`);
    const room = (composed.budgetBytes ?? this.recall.budget()) - owedBytes;
    const result = this.recall.recall({ ...composed, budgetBytes: Math.max(0, room), clock });
    this.recordDecision(result.decision, opts.at ?? null, primed.arms);
    if (arrived !== null && opts.at !== undefined) this.spendArrivals(arrived, result.decision, opts.at);
    if (owed === null || room < 0) return result;
    // Shown only once the latch is this turn's: of two sessions racing, one raises it.
    if (!noteRaised(this.store, owed.item, { day: this.store.livedDay(), session: turn.sessionId, via: "turn" })) return result;
    return { ...result, injection: result.injection.length === 0 ? owed.line : `${result.injection}\n${owed.line}` };
  }

  /**
   * ANOTHER PROJECT'S WORK, FOR AMBIENT RECALL (2026-10-21, wave 2 lane G;
   * `recall/tunables.ts#CROSS_PROJECT_BAR_LIFT`, on at 1.25 — Mike's "a
   * slightly higher bar" — and the hard filter `RECALL_BY_PROJECT`, off):
   * with either on and a folder to read, the turn carries a check the gate
   * asks of what it would show — a memory that is work (`self/work.ts#isWorkMemory`, craft
   * travelling as `PROJECTS_TRAVEL` says) written in a folder outside this
   * one's project (`projectFolders`). A memory with no folder, personal, or
   * craft is never another project's. Off, or with no folder: the turn as it
   * was. Reads only.
   */
  private withElsewhere(turn: RecallTurn, scope: string | undefined): RecallTurn {
    const t = this.recall.tunables;
    if (!(t.RECALL_BY_PROJECT || t.CROSS_PROJECT_BAR_LIFT > 1) || scope === undefined || !isDirectoryScope(scope)) return turn;
    return { ...turn, elsewhere: this.anotherProjects(scope) };
  }

  /** Is this memory another project's work, read from `scope` (`withElsewhere`'s rule)? None is, with no folder. Facts mode asks it too (`facts-part.ts`). */
  anotherProjects(scope: string | undefined): (id: string) => boolean {
    if (scope === undefined || !isDirectoryScope(scope)) return () => false;
    const travels = this.self.tunables.PROJECTS_TRAVEL;
    const ours = new Set(projectFolders(this.store, scope, travels));
    const since = craftSince(this.store);
    const elsewhere = (id: string): boolean => {
      const row = this.store.row(id);
      if (row === undefined || row.origin_scope === null) return false;
      const origin = projectFolder(row.origin_scope);
      if (origin.length === 0 || ours.has(origin)) return false;
      // THE WAKE'S OWN RULE, EXACTLY (review of #579): the meta read once, a
      // journal copy as `workHere` tells one (`meta.episodeId`), the mark
      // through `aboutMarkOf`, and a revised skill's first-learned day.
      let meta: Readonly<Record<string, unknown>>;
      try {
        meta = this.store.readProse(id).meta;
      } catch {
        return false;
      }
      const journal = typeof meta["episodeId"] === "string";
      const bornDay = row.kind === "skill" ? craftBornDay(meta, row.birth_day) : row.birth_day;
      return isWorkMemory({ about: aboutMarkOf(row.about), kind: row.kind as Kind, originScope: row.origin_scope, journal, bornDay }, { craftTravels: travels, craftSince: since });
    };
    return elsewhere;
  }

  /**
   * WHAT A NAMED ID MAY NOT CARRY ACROSS (FI1, 2026-10-30): a memory in a folder
   * that doesn't export, or a night's row resting on one, by the fence's own
   * rule (`dream/slices.ts#memoryClosedTo`). See-also asks, and only of a memory
   * no word of the turn reached otherwise; the setting is read once, on the first
   * ask. A turn with a setting that won't read brings no memory from another folder.
   */
  private withNamedFence(turn: RecallTurn, foldersOn: (() => FolderOn) | undefined, scope: string | undefined): RecallTurn {
    if (foldersOn === undefined) return turn;
    let on: FolderOn | undefined;
    const namedClosed = (id: string): boolean => {
      const row = this.store.row(id);
      if (row === undefined) return false;
      on ??= foldersOn();
      return memoryClosedTo(this.store, row, on, scope);
    };
    return { ...turn, namedClosed };
  }

  /**
   * CONTEXT PRIMING'S INPUT (an experiment, 2026-10-19; `recall/prime.ts`):
   * this turn's own vector for the train of thought — the in-line one when
   * the semantic channel embedded the turn, else the turn's stripped text
   * embedded now (~0.5 ms on the local table; null with no embedder) — and
   * what is open in this folder, read only on the turn the session has not
   * read it yet: the open threads this session's wake listed and this
   * directory's live handoffs (not memories: their text's vector joins the
   * train). The link channel is bound by the composition root
   * (`retrieval.ts`). A turn whose session is not a known one, or that
   * already carries `prime`, is left as it is. Never throws into the turn.
   */
  private withPrime(turn: RecallTurn, scope: string | undefined): RecallTurn {
    if (turn.prime !== undefined || !isKnownSession(turn.sessionId)) return turn;
    let vector: readonly number[] | null = null;
    try {
      vector =
        turn.vector !== undefined && turn.vector.length > 0
          ? turn.vector
          : this.store.textVector(stripBoilerplate(turn.text).text.trim().slice(0, PRIME_TEXT_CHARS));
    } catch {
      vector = null;
    }
    const sessionId = turn.sessionId;
    const open = (): { ids: string[]; vectors: { vector: number[]; weight: number }[] } => {
      const ids = wakeOpenIds(this.store, sessionId);
      const vectors: { vector: number[]; weight: number }[] = [];
      if (scope !== undefined && scope.trim().length > 0) {
        try {
          // Weighted by age in lived days (review, 2026-10-19): a handoff
          // lives 14, and last week's should not open every session here
          // with its train for all of them.
          const today = this.store.livedDay();
          const decay = this.recall.tunables.PRIME_HANDOFF_DAY_DECAY;
          for (const h of this.handoffs.readAll(scope)) {
            const weight = h.writtenDay === null ? 0 : decay ** Math.max(0, today - h.writtenDay);
            if (!(weight > 0)) continue;
            const v = this.store.textVector(stripBoilerplate(h.body).text.trim().slice(0, PRIME_TEXT_CHARS));
            if (v !== null && v.length > 0) vectors.push({ vector: v, weight });
          }
        } catch {
          /* an unread handoff primes nothing */
        }
      }
      return { ids, vectors };
    };
    return { ...turn, prime: { vector, open } };
  }

  /**
   * WHAT THIS SESSION WROTE, AS AMBIENT RECALL'S ECHO SET (2026-10-19,
   * feedback-loop part C — an experiment, check on ~10-22): live memories whose `origin_session`
   * is this one, born at or after `since` (the host's last compaction) when
   * given. They are already in the model's context, so a footnote or a "came
   * to mind" line naming one hands the conversation back to itself. The
   * deliberate ask never reads this. Ids only. A memory a server wrote before
   * it knew its session (`UNBOUND_SESSION`) is not this session's here and
   * can still echo — under-skipping, the safe direction. Never throws into
   * the turn: a failed read is no echo set, and the turn recalls as before.
   */
  /** One calendar day, ms — the echo read's day bound. */
  private static readonly ECHO_DAY_MS = 86_400_000;

  private echoOf(sessionId: string, since: number | undefined, sessionFrom: number | undefined): ReadonlySet<string> {
    if (!isKnownSession(sessionId)) return new Set();
    try {
      // The read is bounded to the lived days the window can span: a lived
      // day moves at most once per calendar day, so `elapsed days + 1` back
      // from today cannot miss a row born inside the window.
      const from = since ?? sessionFrom;
      const fromDay =
        from === undefined ? undefined : this.store.livedDay() - Math.ceil(Math.max(0, this.store.now() - from) / Counterpart.ECHO_DAY_MS) - 1;
      return new Set(this.store.sessionMemoryIds(sessionId, { ...(since === undefined ? {} : { sinceAt: since }), ...(fromDay === undefined ? {} : { fromDay }) }));
    } catch (err) {
      this.emit("counterpart.recall.echo.failed", sessionId, { code: errCode(err) });
      return new Set();
    }
  }

  /**
   * `Prospective.fire()`'s LIVE CALLER (2026-09-26; until today the only one was
   * `tools/demo/seed.ts`, so a dated memory would have been re-offered every
   * turn of its window). A fire is a surfacing that HAPPENED (prospective NOTES
   * §6): an arrival is spent only when the gate put its memory in this turn's
   * surfaced or footnoted set — which is what makes brake 1 (once per lived
   * day) and brake 2 (`FIRES_PER_WINDOW`) real. A late turn is shown, so it
   * spends like any other (recall §5 G2); an observer's `fire()` stands
   * down on its own (§5 G9). Never throws into the turn: a lost fire row costs
   * one extra polite mention, never the recall (§12 G12).
   */
  private spendArrivals(
    arrived: readonly { memoryId: string; windowKey: string }[],
    decision: RecallDecision,
    at: string,
  ): void {
    if (arrived.length === 0) return;
    // LT3-P's full showings (`lt3p.full`) were shown too.
    const shown = new Set<string>([...decision.surfaced, ...(decision.lt3p?.full ?? []), ...decision.footnotes]);
    for (const a of arrived) {
      if (!shown.has(a.memoryId)) continue;
      try {
        this.store.door(() => {
          const first = this.prospective.occurrenceUndelivered(a.memoryId, a.windowKey);
          const fired = this.prospective.fire({
            memoryId: a.memoryId,
            windowKey: a.windowKey,
            at,
            day: decision.day,
            sessionId: decision.sessionId,
          });
          if (fired.fired && first) this.creditOccurrence(a.memoryId, a.windowKey, decision.day, "quiet");
        });
      } catch (err) {
        this.emit("counterpart.prospective.fire.failed", a.memoryId, { code: errCode(err) });
      }
    }
  }

  /**
   * A REPEAT IS KEPT ALIVE BY COMING ROUND (owner decision 2026-10-09, held
   * lightly). The first delivery of each occurrence of a repeating date — a
   * quiet fire the gate admitted, or a plain line the host claimed — counts as
   * one use of the memory, the way rehearsal keeps a memory: `store.reinforce`,
   * the seam recall's credit ends in, at the `surfaced` tier. Surfaced and not
   * referenced: it was shown, nothing says the reply used it, and a schedule
   * earns no RETURN (`physics#creditReturn` refuses `not-referenced`), so a
   * daily repeat never walks the core's slow lane on the calendar alone. Once
   * per occurrence (`Prospective.occurrenceUndelivered`, asked before the
   * delivery); a one-off date, or a repeat whose `recurring` was dropped, is
   * never credited here. Physics keeps its own refusals (birth day, already
   * credited today). Never throws into the turn.
   */
  private creditOccurrence(memoryId: string, windowKey: string, day: number, via: "quiet" | "plain" | "done" | "moved"): void {
    try {
      const out = this.store.reinforce(memoryId, day, "surfaced");
      this.emit("counterpart.prospective.occurrence.credited", memoryId, {
        window: windowKey,
        via,
        credited: out.credited,
        reason: out.reason,
        day,
      });
    } catch (err) {
      this.emit("counterpart.prospective.occurrence.failed", memoryId, { window: windowKey, code: errCode(err) });
    }
  }

  /**
   * PLAIN REMINDERS DUE TODAY, NOT YET CLAIMED — a read. The owner-decided
   * exception to "a cue, not a command" (prospective CONTRACT §3): an item its
   * author marked plain is SAID on its day, to the person and to the model,
   * once per beat. A host that can tell whether its line will actually reach
   * the person reads here and claims (`claimPlainReminder`) only what it is
   * certainly about to show — "mark only what is certainly leaving", the
   * update notice's rule (2026-09-26 review). `plainReminders` is the two in
   * one, for a host with no such question.
   *
   * `what` is the memory's title, else the first line of its body, with its
   * whitespace folded — the handle a person recognizes — unless that lead
   * names another day and a later sentence names this one's (`plainWhat`,
   * 2026-11-17). How long a line may be
   * and the sentence around it are the host adapter's to decide. Never throws:
   * any failure is an empty list.
   */
  plainDueToday(input: { at: string; scope?: string; folders?: () => FolderOn | undefined }): PlainReminder[] {
    if (this.observer) return [];
    const out: PlainReminder[] = [];
    // The reader's fence for what may settle a reminder (review of #734), the
    // news line's rule: this folder's rows always, another's only when it is
    // on. Asked only when a done row could settle one; `folders` absent or
    // answering nothing is every folder on, as `plainHeldBack`'s caller reads it.
    let fence: FolderOn | undefined | null = null;
    const here = (input.scope ?? "").trim().replace(/\/+$/, "");
    const open = (r: MemoryRow): boolean => {
      if (fence === null) fence = input.folders?.();
      return fence === undefined || !memoryClosedTo(this.store, r, fence, here.length === 0 ? undefined : here);
    };
    try {
      for (const due of this.prospective.plainDue({ at: input.at })) {
        // ALREADY HAPPENED (WF1, 2026-11-03): a newer done memory says so, as
        // the shop that launched a day early did; nobody is told it's today.
        if (happenedAlready(this.store, due.memoryId, input.at, { open }) !== null) continue;
        let what = "";
        let asks: readonly string[] = [];
        try {
          const doc = this.store.asShown().readProse(due.memoryId);
          what = plainWhat(doc, due.eventDate);
          asks = sharingAsks(withNewer(this.store, due.memoryId, doc));
        } catch {
          continue;
        }
        if (what.length === 0) continue;
        out.push({ ...due, what, ...(asks.length === 0 ? {} : { asks }) });
      }
    } catch (err) {
      this.emit("counterpart.prospective.plain.failed", undefined, { code: errCode(err) });
    }
    return out;
  }

  /**
   * WHICH OF THESE MEMORIES' PLAIN REMINDERS THIS READER IS NOT TOLD (2026-10-30):
   * a closed folder's work (`dream/slices.ts#reminderHeldBack`), asked of the one
   * rule Coming up's fence uses. A read. A reminder held back is simply not offered
   * to the delivery: no claim, no latch, no credit, so the next read after its
   * folder turns on finds it, on its day or as a late beat inside its grace. Past
   * the grace it is gone, as any reminder nobody could be told. Never throws.
   */
  plainHeldBack(ids: readonly string[], on: FolderOn, scope: string): ReadonlySet<string> {
    const here = scope.trim().replace(/\/+$/, "");
    const held = new Set<string>();
    for (const id of ids) {
      try {
        const row = this.store.row(id);
        if (row !== undefined && reminderHeldBack(this.store, row, on, here)) held.add(id);
      } catch {
        held.add(id);
      }
    }
    return held;
  }

  /**
   * WHICH OF THESE PLAIN REMINDERS ARE ANOTHER FOLDER'S, NOT THIS READER'S TO BE
   * TOLD (SO1 step 3, 2026-11-07, with Mike: what reached motelier was plain
   * things to do from other folders). A reminder written in another folder —
   * work, or marked world — is said in its own folder (and the folders joined to
   * it as one project), as Coming up's place reads it (`self/work.ts#threadPlace`,
   * the reader's folders as Still open's, `threadReader`). Held back like a
   * closed folder's: not offered, so not claimed, not latched, not spent, and its
   * own folder's first wake that day still tells it whole. Marked me, us or owner,
   * or with no folder: told everywhere, as before. A reader with no folder (a
   * claude.ai chat) is told only the personal ones (the roadmap's call, fix round
   * of #780): no folder's work is its to be told. A read. Never throws: a row that
   * won't read is not held.
   */
  plainAway(ids: readonly string[], scope: string | undefined, exportsFrom?: (scope: string) => boolean): ReadonlySet<string> {
    const away = new Set<string>();
    try {
      const folders = new Set(this.threadReader(scope, exportsFrom).folders.map(projectFolder).filter((f) => f.length > 0));
      const rule = { craftTravels: this.self.tunables.PROJECTS_TRAVEL, craftSince: craftSince(this.store) };
      for (const id of ids) {
        try {
          const row = this.store.row(id);
          if (row === undefined) continue;
          if (threadPlace({ about: row.about ?? null, kind: row.kind as Kind, originScope: row.origin_scope ?? null, journal: false }, folders, rule) === "out") away.add(id);
        } catch {
          continue;
        }
      }
    } catch {
      return away;
    }
    return away;
  }

  /**
   * THE FALLBACK, SO A REAL DEADLINE CAN'T GO SILENT (SO1 step 3 fix round,
   * 2026-11-07, the roadmap's call): another folder's work reminder (or one marked
   * world) that went unsaid through its window, because its folder had no session,
   * crosses ONCE, `PLAIN_CROSS_AFTER_LIVED_DAYS` lived days past its last day. A
   * lived day is a calendar day a person had a session: `lived` gives those days, read
   * once, and only when something is unsaid, from the log's presence rows (round 3: the registry prunes
   * after a week), and today counts. Not a closed folder's (the caller's
   * `plainHeldBack` still holds those), not one that already happened, not one
   * marked done, and not one of my own checks (CHECK-AFTER, "Check due", "Check ~",
   * "Experiment check" in its title or settles-when: those wait for their folder).
   * `crossFrom` names its folder. A read; `claimPlainReminder` claims it, once
   * across every folder.
   *
   * MEMOISED PER STORE PER DAY (round 3): a day with nothing unsaid is written
   * down (`PLAIN_CROSS_NONE_KEY`) and every later ask that day costs one meta
   * read. What could make one unsaid later the same day — a reminder written
   * today for a day already past — was written after its day, which never counts.
   * Never throws.
   */
  plainCrossing(input: { at: string; lived: () => ReadonlySet<string> }): PlainReminder[] {
    if (this.observer) return [];
    const out: PlainReminder[] = [];
    try {
      if (this.store.getMeta(PLAIN_CROSS_NONE_KEY) === input.at) return out;
      const unsaid = this.prospective.plainUnsaid({ at: input.at });
      if (unsaid.length === 0) {
        try {
          this.store.setMeta(PLAIN_CROSS_NONE_KEY, input.at);
        } catch {
          /* a memo, nothing more */
        }
        return out;
      }
      const lived = new Set([...input.lived(), input.at]);
      const livedSince = (day: string): number => [...lived].filter((d) => d > day && d <= input.at).length;
      const nowhere = new Set<string>();
      for (const due of unsaid) {
        const row = this.store.row(due.memoryId);
        if (row === undefined || row.status === "done") continue;
        const facts = { about: row.about ?? null, kind: row.kind as Kind, originScope: row.origin_scope ?? null, journal: false };
        // Only what waits for a folder: a personal one was told wherever a session ran.
        if (threadPlace(facts, nowhere) !== "out") continue;
        if (livedSince(due.lastDay) < PLAIN_CROSS_AFTER_LIVED_DAYS) continue;
        let title = "";
        let what = "";
        let asks: readonly string[] = [];
        let settles = "";
        try {
          const doc = this.store.asShown().readProse(due.memoryId);
          title = doc.title?.trim() ?? "";
          what = plainWhat(doc, due.eventDate);
          asks = sharingAsks(withNewer(this.store, due.memoryId, doc));
          settles = settlesWhenOf(doc.meta) ?? "";
        } catch {
          continue;
        }
        if (what.length === 0) continue;
        if (MY_CHECK.test(title) || MY_CHECK.test(settles)) continue;
        if (happenedAlready(this.store, due.memoryId, input.at, {}) !== null) continue;
        const folder = this.memoryFolder(row) ?? row.origin_scope ?? "";
        out.push({ ...due, what, ...(asks.length === 0 ? {} : { asks }), crossFrom: folderName(folder) });
      }
    } catch (err) {
      this.emit("counterpart.prospective.plain.failed", undefined, { code: errCode(err) });
    }
    return out;
  }

  /**
   * Claim one plain beat: TRUE only when this call wrote the latch
   * (`Prospective.claimPlain`), so two processes racing for the same beat
   * cannot both show it. Show the line only on true. Never throws.
   */
  claimPlainReminder(reminder: PlainDue & { readonly crossFrom?: string }, input: { at: string; day?: number; session?: string }): boolean {
    try {
      return this.store.door(() => this.claimPlainReminderIn(reminder, input));
    } catch (err) {
      // The door itself: the store was busy for as long as it waits.
      this.emit("counterpart.prospective.plain.failed", reminder.memoryId, { code: errCode(err) });
      return false;
    }
  }

  private claimPlainReminderIn(reminder: PlainDue & { readonly crossFrom?: string }, input: { at: string; day?: number; session?: string }): boolean {
    if (this.observer) return false;
    try {
      const day = input.day ?? this.store.livedDay();
      // A crossing has its own latch, once across every folder, and is no beat.
      if (reminder.crossFrom !== undefined) {
        return this.prospective.claimCross(reminder, { at: input.at, day, ...(input.session === undefined ? {} : { session: input.session }) });
      }
      // Asked BEFORE the claim, which is itself what would make it false.
      const first = this.prospective.occurrenceUndelivered(reminder.memoryId, reminder.windowKey);
      const claimed = this.prospective.claimPlain(reminder, {
        at: input.at,
        day,
        ...(input.session === undefined ? {} : { session: input.session }),
      });
      if (claimed && first) this.creditOccurrence(reminder.memoryId, reminder.windowKey, day, "plain");
      // TOLD ON ITS DAY, IT LEAVES "ARRIVING:" (2026-09-29) — and the wake
      // published before the telling still lists it, until something
      // re-renders. A day's first render can come before the day's first tell
      // (a late session's turn ending after midnight), and on 2026-10-09 a
      // reminder said outright on the 8th was still under "Arriving:" the next
      // morning. So the telling marks the wake behind, and the next turn-end
      // worker re-renders it (`refreshWake`).
      if (claimed && reminder.beat !== "opens") markWakeBehind(this.store, "told");
      return claimed;
    } catch (err) {
      this.emit("counterpart.prospective.plain.failed", reminder.memoryId, { code: errCode(err) });
      return false;
    }
  }

  /**
   * PLAIN REMINDERS DUE TODAY, each already CLAIMED (`plainDueToday`, then
   * `claimPlainReminder` on each) — so the caller shows every one it gets
   * back, and a second process asking the same morning gets none. For a host
   * that shows whatever it reads; the Claude Code hooks instead claim only
   * what their envelope will carry (`bin/hook.ts#deliverTurn`).
   */
  plainReminders(input: { at: string; day?: number }): PlainReminder[] {
    return this.plainDueToday({ at: input.at }).filter((r) => this.claimPlainReminder(r, input));
  }

  /**
   * THE FOURTH BORROWED CHANNEL, and the one that had no wiring: the lagged
   * semantic cue.
   *
   * `Turn.vector` existed from the first commit of `recall/` and neither live
   * path ever set it — the hook built its turn without one, the deliberate tool
   * built its own — so the store's embeddings were consulted by nothing live
   * (measured 2026-09-04). This is where that ends, and it is here rather than
   * in an adapter for the same reason the alias map is: a caller that forgets a
   * channel loses it silently, and this composition root is the one place all of
   * them meet.
   *
   * A CALLER-SUPPLIED input always wins — the deliberate ask embeds its own
   * question in line and must not be overridden by a stale conversational cue.
   *
   * NO FRESH LAG ROW, NO DARK CHANNEL (2026-10-19): any turn without a fresh
   * lag row — a session's first prompt (`none`), a row from an earlier turn
   * (`stale`), or one the worker could not use (`other-model`, `unreadable`,
   * `no-text`, `embed-failed`) — embeds its own text and ranks it in line (`session.ts#inLineSemantic`), recorded as
   * `in-line`, or `in-line-skipped` when box 3 is past the count guard. With no
   * vector to be had (no embedder, an empty box 3) the lag's word stands.
   *
   * THIS TURN'S MEANING, EVERY TURN (2026-10-25, `recall/tunables.ts#SEMANTIC_THIS_TURN`,
   * on; an experiment, check ~2026-11-01): a FRESH lag row no longer wins either.
   * The turn embeds its own text in line, so the meaning lookup is about what was
   * just asked, not the exchange before it. Past the count guard a fresh lag row
   * is used as before (`lagged`, with its `semanticFromTurn`), so a huge store
   * loses nothing; with no fresh row there, `in-line-skipped`. Off: the paragraph
   * above, exactly. The worker still writes its row after every turn; with the
   * switch on, this reads it only as that fallback.
   */
  private withSemantic(turn: RecallTurn): RecallTurn {
    if (turn.vector !== undefined || turn.semanticHits !== undefined) return turn;
    const lag = loadSessionSemantic(this.store, turn.sessionId);
    if (lag.source !== "lagged" || this.recall.tunables.SEMANTIC_THIS_TURN) {
      const own = inLineSemantic(this.store, turn.text, this.recall.tunables.SEMANTIC_INLINE_MAX_VECTORS);
      if (own !== null && "vector" in own) return { ...turn, vector: own.vector, semanticSource: "in-line" };
      // Skipped with a fresh lag row ready (the switch on, a store past the guard): the lag stands.
      if (own !== null && lag.source !== "lagged") return { ...turn, semanticSource: "in-line-skipped" };
    }
    return {
      ...turn,
      ...(lag.hits === null ? {} : { semanticHits: lag.hits }),
      semanticSource: lag.source,
      ...(lag.fromTurn === null ? {} : { semanticFromTurn: lag.fromTurn }),
    };
  }

  /**
   * Record the lagged semantic cue for the NEXT turn: rank the vector the caller
   * embedded, and store the top-M slice as this session's gate state.
   *
   * The RANK lives here, in the detached caller's process, because it was the
   * expensive half — `Store.nearestTo` measured 590-1040 ms over v1's 13,862
   * JSON vectors in 2026-09 — and the point of the lag was that the hot path
   * spent none of that. (Float32 BLOBs since 2026-09-05: ~18 ms cold at the
   * live store's 2,207 vectors, 2026-10-19 — which is why a turn with no fresh
   * row now ranks in line, `withSemantic`. The lag stays where it works.) `SEMANTIC_TOP_M` is `recall/`'s own number, read off the gate
   * rather than restated by an adapter: a slice size chosen at the caller would
   * be a threshold with no home.
   *
   * It writes on EVERY call, including the ones with no vector, so the next
   * turn's decision can say *why* the channel was dark by name.
   */
  noteSessionSemantic(input: {
    sessionId: string;
    reason: SemanticReason;
    vector?: readonly number[] | null;
    model?: string | null;
  }): { stored: boolean; hits: number; reason: SemanticReason; turn: number | null } {
    const vec = input.vector ?? null;
    const reason: SemanticReason =
      input.reason === "ok" && (vec === null || vec.length === 0) ? "embed-failed" : input.reason;
    const hits =
      reason === "ok" && vec !== null
        ? // The turn's lagged semantic cue is AMBIENT: below-reach rows take
          // no slot (2026-10-10, physics `REACH`; `cache.ts#reachJoin`).
          this.store.nearestTo(vec, this.recall.tunables.SEMANTIC_TOP_M, { minStrength: PHYSICS.REACH, without: this.store.cardFactIds() })
        : [];
    if (this.observer) {
      // An instrument leaves the world as it found it, and says so (G6).
      this.emit(SEMANTIC_LAG_EVENT, input.sessionId, { reason, hits: hits.length, stored: false });
      return { stored: false, hits: hits.length, reason, turn: null };
    }
    // The turn this cue is FOR: the session's served count right now, which the
    // next turn's `loadSessionSemantic` compares against to expire it after one.
    const served = loadGateState(this.store, input.sessionId).state.turn;
    try {
      saveSessionSemantic(this.store, {
        sessionId: input.sessionId,
        turn: served,
        lastDay: this.store.livedDay(),
        reason,
        model: input.model ?? null,
        dim: vec?.length ?? 0,
        hits,
      });
    } catch {
      // A lock lost to a concurrent hook costs the CUE, never the run.
      this.emit(SEMANTIC_LAG_EVENT, input.sessionId, { reason, hits: hits.length, stored: false });
      return { stored: false, hits: hits.length, reason, turn: served };
    }
    this.emit(SEMANTIC_LAG_EVENT, input.sessionId, { reason, hits: hits.length, stored: true });
    return { stored: true, hits: hits.length, reason, turn: served };
  }

  /**
   * THE DURABLE RECORD of one turn's surfacing decision — the same seam
   * `gate.chunk` is written through, for the same reason: the store a run leaves
   * behind is the only evidence it leaves, and §17.3's comparison surface was
   * reachable only from a live process (replay INTERFACE-GAPS §7).
   *
   * **An observer stands down at the store seam** and says so in the
   * in-process event, exactly as `recall/`'s own gate-state write does
   * (observer-mode.md G6): a stood-down instrument stays distinguishable
   * from a broken hook (scar §2.4). A late turn is written like any other, with
   * its `lateMs` (recall §5 G2, since LT1, 2026-10-30).
   *
   * No `dedupKey` — deliberately. A turn number restarts at 1 whenever gate
   * state is reset or evicted, so a `session:turn` latch would swallow a genuine
   * second decision; and this is per-turn telemetry, which is exactly what the
   * log's existing retention window is for. No retention rule is added here.
   */
  private recordDecision(d: RecallDecision, date: string | null, arms?: TurnArms): void {
    let durable = !this.observer;
    if (durable) {
      // Guarded like `noteAdapterEvent`: a lock lost to the detached worker
      // must cost the ROW, never the turn's injection — a throw here would be
      // swallowed by the adapter's guard and take the recall down with it.
      try {
        this.store.appendEvent({
          name: RECALL_DECISION_EVENT,
          day: d.day,
          ref: d.sessionId,
          payload: recallDecisionRecord(d, { date, ...(arms === undefined ? {} : { arms }) }),
        });
      } catch (err) {
        durable = false;
        this.emit("counterpart.recall.decision.failed", d.sessionId, { code: errCode(err) });
      }
    }
    this.emit("counterpart.recall.decision", d.sessionId, {
      turn: d.turn,
      reason: d.reason,
      surfaced: d.surfaced.length,
      footnotes: d.footnotes.length,
      bytes: d.bytes,
      durable,
      standdown: durable ? null : "observer",
    });
  }

  /** Retrospective reinforcement for ONE memory the reply actually used. */
  resolveUse(sessionId: string, memoryId: string, tier: UseTier, opts: { cued?: boolean; beliefSlot?: boolean } = {}): CreditResult {
    const r = this.recall.resolveUse(sessionId, memoryId, tier, opts);
    // CUE LEARNING (R3): what the use earned for the words of the turn that
    // showed it, to the pending file the worker applies (`publishCues`).
    if (r.cues !== undefined && r.cues.length > 0) this.publishCues(r.cues);
    return r;
  }

  /**
   * CUE LEARNING'S HALF OF THE CREDIT PASS (R3, 2026-10-24 — an experiment):
   * word-to-memory deltas, buffered and drained to the pending file exactly
   * as `publishCoactivation` drains pairs — no database lock for association
   * on the hook path (I38). The worker applies them at its next boundary
   * (`applyPendingAssociations`), so the next turn in any session after that
   * sees the learning. An observer writes nothing. Never throws. Returns how
   * many deltas reached the file.
   */
  private publishCues(deltas: readonly CueDelta[]): number {
    if (this.observer) {
      this.emit("counterpart.associate.standdown", undefined, { site: "cues" });
      return 0;
    }
    const started = this.store.now();
    let drained: CueDelta[] = [];
    let day = 0;
    try {
      day = this.store.livedDay();
      this.associate.depositCues(deltas);
      drained = this.associate.drainCues();
    } catch (err) {
      this.emit("counterpart.associate.cues.failed", undefined, { code: errCode(err) });
      return 0;
    }
    if (drained.length === 0) return 0;
    const append = appendPendingCues(this.store.dir, drained, { day, at: started });
    this.emit("counterpart.associate.pending", undefined, {
      day,
      site: "cues",
      pairs: drained.length,
      written: append.pairs,
      dropped: append.droppedPairs + (append.ok ? 0 : drained.length - append.pairs),
      code: append.code,
      elapsedMs: this.store.now() - started,
    });
    return append.pairs;
  }

  /**
   * THE MEMORIES A DELIBERATE QUESTION'S ANSWER SHOWED, for one session
   * (Release B, 2026-10-03): recorded as `asked` gate records, so that
   * quoting one's words in a reply credits it at the boundary
   * (`creditReferences`). A list shown credits nothing on its own. Written
   * through the store's gate-record door, so an observer's store refuses it
   * (the caller swallows that, as it does every telemetry write).
   */
  noteAsked(sessionId: string, ids: readonly string[], opts: { question?: string } = {}): void {
    if (ids.length === 0) return;
    const day = this.store.livedDay();
    const at = askedTurn(this.store.now());
    this.store.setGateRecords(
      [...new Set(ids)].map((id) => ({ sessionId, kind: ASKED_KIND, ref: id, turn: at, lastDay: day, tier: "asked", trains: true })),
    );
    // THE QUESTION'S WORDS (R3 cue learning): kept beside what its answer
    // showed, so opening one later wires them to it. The search itself
    // trains nothing (recall CONTRACT item 8); the open after it does.
    if (opts.question !== undefined) this.recall.noteQuestionCues(sessionId, opts.question, at);
  }

  /**
   * THE CREDIT SEAM, decided and applied in one call (recall §9.2; INTERFACE-GAPS
   * §5, closed). Candidates are what this session surfaced LOUD — read from the
   * gate state, bodies from prose — plus whatever the assistant expanded by id.
   * Decision is `reference.ts` (pure); credit is `resolveUses` (the gate state's
   * two refusals, then physics). Nothing here trains on a footnote, a wake line
   * or a name in prose.
   */
  creditReferences(sessionId: string, input: CreditReferencesInput): CreditSummary {
    const day = this.store.livedDay();
    const now = input.now ?? Date.now;
    const state = this.recall.gateState(sessionId);
    const candidates: ReferenceCandidate[] = [];
    let unreadable = 0;
    let budgetExceeded = false;
    // The prose reads are under the same deadline as the compare: a loud
    // candidate never read is reported by the resolver as skipped-for-budget,
    // not silently absent. (In practice the gate state's record cap bounds
    // this loop, and loud surfacing is rare; the deadline is the tripwire.)
    for (const [id, rec] of Object.entries(state.surfaced)) {
      if (rec.tier !== "surfaced" || !rec.trains) continue;
      if (input.deadline !== undefined && now() > input.deadline) {
        budgetExceeded = true;
        candidates.push({ id, tier: "surfaced", body: "" });
        continue;
      }
      try {
        candidates.push({ id, tier: "surfaced", body: this.store.readProse(id).body });
      } catch {
        unreadable += 1;
      }
    }
    // WHAT A DELIBERATE QUESTION SHOWED (Release B, 2026-10-03): its answer's
    // memories, with their words, are quotable as a loud surfacing is — the
    // owner's 09-14 rule (opening or quoting credits) on the deliberate path.
    // Not `cued`: the display decides, as for an expansion. A memory already a
    // candidate is not added twice.
    const have = new Set(candidates.map((c) => c.id));
    let asked: { ref: string; turn: number }[] = [];
    try {
      asked = this.store
        .gateRecords(sessionId, ASKED_KIND)
        .sort((a, b) => b.turn - a.turn)
        .slice(0, ASKED_MAX);
    } catch {
      asked = [];
    }
    for (const rec of asked) {
      if (have.has(rec.ref)) continue;
      have.add(rec.ref);
      if (input.deadline !== undefined && now() > input.deadline) {
        budgetExceeded = true;
        candidates.push({ id: rec.ref, tier: "surfaced", body: "" });
        continue;
      }
      try {
        candidates.push({ id: rec.ref, tier: "surfaced", body: this.store.readProse(rec.ref).body });
      } catch {
        unreadable += 1;
      }
    }
    const refs = resolveReferences({
      assistantTurns: input.assistantTurns,
      expansions: input.expansions,
      candidates,
      ...(input.deadline === undefined ? {} : { deadline: input.deadline }),
      ...(input.now === undefined ? {} : { now: input.now }),
    });
    // SHOWN, AND NOT USED (2026-10-09). Recall predicts on every turn that what
    // it shows will help the reply, and until now a miss left no record per
    // memory. The ambient showings since the last boundary that judged are
    // scored once, here: used when a reply expanded or quoted them (whether or
    // not credit then landed), otherwise listed. Measurement only. A boundary
    // whose slice holds no reply and no expansion judges nothing (review of
    // #329): a capture that failed or found nothing new is not a reply that
    // ignored what it was shown.
    const replied = input.assistantTurns.length > 0 || input.expansions.length > 0;
    const showings = this.scoreShowings(sessionId, state, refs.uses, day, replied);
    // An expansion is an ADDRESS the assistant typed into a tool call, and a
    // well-shaped address can still name nothing: a typo, or a memory removed
    // since it was footnoted. Physics would throw on it (`requireRow`) and take
    // the whole boundary's credit down as `failed` — the reason the daily's
    // readers alarm on. A bad address is a refusal, counted, not a failure.
    const refused: Record<string, number> = {};
    const refuse = (why: string): void => {
      refused[why] = (refused[why] ?? 0) + 1;
    };
    const uses = refs.uses.filter((u) => {
      const row = this.store.row(u.memoryId);
      if (row === undefined) {
        refuse("unknown-id");
        return false;
      }
      // `store.row` still answers for an archived row (merged, pruned): a
      // stale footnote expanded after its memory left must not revive it.
      if (row.archived === 1) {
        refuse("archived");
        return false;
      }
      // A HANDOFF TAKES NO CREDIT (E1). It is the one row a session is invited
      // to expand by id from its own wake, and crediting that would be the
      // system reinforcing itself for handing something over: `uses` and
      // `reinforced_days` would climb on working context, and
      // `physics#promotionEligibility` — reinforcement on N distinct lived days
      // — is exactly the door that turns a row into identity. Refused by name so
      // the boundary's row says it happened rather than swallowing it.
      if (isHandoffRow(this.store, u.memoryId)) {
        refuse("handoff");
        return false;
      }
      return true;
    });
    // ONE USE AT A TIME, each inside its own try. `resolveUse` reaches physics
    // through `requireRow`, which consults the deny-list `store.row` does not:
    // an id at removal stage `dark` passes the filter above and throws REMOVED
    // there. Before this, one throw mid-batch left earlier credits standing,
    // later uses never attempted, coactivation never run, and the row reading
    // `failed` for a boundary that half-succeeded (review of #99, finding 1).
    // A throw is a refusal keyed by its code; the batch goes on.
    const ids: string[] = [];
    const how: CreditHow[] = [];
    const coactivated: Credited[] = [];
    let credited = 0;
    /** Uses whose strength credit was refused for its day cadence and that
     *  joined the turn's links anyway (2026-09-28) — counted, so the decoupling
     *  is visible on the credit row. */
    let linkedDespite = 0;
    for (const u of uses) {
      try {
        // A QUOTED use was a loud candidate recall surfaced on a turn's own cue
        // this session: organic, whatever the wake's hints lane was showing. An
        // EXPANDED id may have been read off the wake — the display decides
        // whether it is a return (physics §5.11).
        const r = this.resolveUse(sessionId, u.memoryId, "referenced", u.how === "quoted" ? { cued: true } : {});
        // LINKS DO NOT INHERIT THE ONCE-A-DAY RULE (2026-09-28; associate NOTES
        // §8). Strength is credited once per lived day; a PAIR is a different
        // question — a memory used on turn 1 and again on turn 5 beside a new
        // one was thought together with it. So every use that was refused only
        // for its day cadence still joins this turn's pair set. What stays out:
        // an ambiguous handle (it trains nothing, edges included — §9 G5), an
        // observer, and a use that threw. Pairs are still at most once per turn:
        // `coactivate` takes each id once.
        if (r.credited || linksDespite(r)) coactivated.push({ id: u.memoryId, tier: "referenced" });
        if (!r.credited && linksDespite(r)) linkedDespite += 1;
        if (r.credited) {
          credited += 1;
          ids.push(u.memoryId);
          how.push(u.how);
          continue;
        }
        // The physics enum where physics refused, recall's own reason
        // otherwise — both are closed sets the daily can split on.
        refuse(r.outcome?.reason ?? r.reason);
      } catch (err) {
        refuse(errCode(err));
      }
    }
    if (coactivated.length > 0) this.publishCoactivation(coactivated, day);
    const reason: CreditSummary["reason"] = refs.budgetExceeded || budgetExceeded
      ? "budget-exceeded"
      : credited > 0
        ? "credited"
        : candidates.length === 0 && refs.uses.length === 0
          ? "no-candidates"
          : "nothing-to-credit";
    const expandedIds = refs.uses.filter((u) => u.how === "expanded").map((u) => u.memoryId);
    const pointersExpanded = expandedIds.filter((id) => state.surfaced[id]?.via === "link").length;
    const summary: CreditSummary = {
      reason,
      day,
      expandedIds,
      pointersExpanded,
      considered: refs.considered,
      expanded: refs.expanded,
      quoted: refs.quoted,
      credited,
      unresolvedHandles: refs.unresolvedHandles,
      skippedForBudget: refs.skippedForBudget,
      unreadable,
      refused,
      ids,
      how,
      linkedDespite,
      shown: showings.shown,
      unused: showings.unused,
      shownNotUsed: showings.shownNotUsed,
      judgedThrough: showings.judgedThrough,
    };
    this.emit("counterpart.credit", sessionId, {
      reason,
      day,
      considered: summary.considered,
      expanded: summary.expanded,
      quoted: summary.quoted,
      credited,
      linkedDespite,
      pointersExpanded,
      shown: showings.shown.loud + showings.shown.footnotes + showings.shown.pointers,
      shownNotUsed: showings.shownNotUsed.length,
    });
    return summary;
  }

  /**
   * THE `drewOn` FIELD (2026-10-11): the session SAYS which memories it was
   * shown that shaped what it did or said, on `session_end` or `chapter`, and
   * each is credited at the `engaged` tier — half a use, a half-weight
   * `engaged` return, no core-lane day (since 2026-10-19, an experiment: a
   * full use with an awake return — physics `W_ENGAGED`). The successor to #371's matcher, which
   * guessed at it from rare title words (hand-read precision 0.17–0.33, parked
   * 2026-10-10). Built by the drewOn builder, 2026-10-11, from Mike's 10-10
   * direction, lightly held.
   *
   * THE ONE GUARD: only an id this session was actually SHOWN counts — what
   * recall's per-session record holds: the ambient footnotes and loud
   * memories (`surfaced`) and what a deliberate question's answer showed
   * (`asked`). Anything else is refused `not-shown` and nothing is credited
   * for it. The wake is not in that record (it is published per store, not
   * per session), so a wake line is credited by opening it, as before.
   *
   * Then, each by name: an id that names nothing, an archived row, a handoff
   * (E1), and — never revived by engagement — a superseded memory or one faded
   * under a newer one (synthesis collision G) — unless this session replaced
   * it, or the memory that did was born this lived day (F6b, 2026-10-20:
   * `replacedHere`, credited as drawn on). At most
   * `DREW_ON_MAX_PER_BOUNDARY` land per boundary, the first in the order
   * given; the rest come back `capped`. Once per lived day per memory is
   * recall's and physics' own rule (`already-credited-at-or-above`,
   * `already-credited-today`): an id this session opened or quoted today is
   * already credited above this tier. An open later the same day lifts an
   * engaged credit to a full use (`physics#creditUse`'s `upgradeFrom`).
   *
   * A DATED memory named here was ACTED ON (2026-10-11, review 07 C3; wired
   * by the group-5 builder, lightly held): once an id passes the guards
   * above — shown, live, not replaced — its open reminder window is stopped
   * (`Prospective#actedOn`, the referenced-stop), whether or not the credit
   * itself lands under the cap or the once-a-day rule: the session said it
   * used it, and a reminder already used should not come back as a footnote.
   * Needs the calendar day the host is on (`opts.at`); without one, nothing
   * is stopped. A plain reminder keeps its day (`actedOn`).
   *
   * Under observer stance nothing is read or written: every id comes back
   * refused `observer`.
   */
  /**
   * The memory that now stands for `id` (`recall/standing.ts#headOf`: its
   * successor, or the memory settled over it), when this session wrote it or
   * it was born on lived day `day` — the session replaced it itself (F6b,
   * 2026-10-20). Null otherwise, or when no head can be read.
   */
  private replacedHere(id: string, sessionId: string, day: number): string | null {
    try {
      const head = headOf(this.store, id);
      if (head === null) return null;
      const row = this.store.row(head);
      if (row === undefined) return null;
      return row.origin_session === sessionId || row.birth_day === day ? head : null;
    } catch {
      return null;
    }
  }

  creditDrewOn(sessionId: string, named: readonly string[], opts: { at?: string; opened?: Iterable<string> } = {}): DrewOnResult {
    const day = this.store.livedDay();
    const ids = [...new Set(named.map((id) => id.trim()).filter((id) => id.length > 0))];
    const credited: string[] = [];
    const refused: { id: string; reason: string }[] = [];
    const capped: string[] = [];
    const actedOn: string[] = [];
    const replacedHere: { id: string; by: string }[] = [];
    let linked = 0;
    const done = (): DrewOnResult => ({ day, named: ids.length, credited, refused, capped, actedOn, linked, ...(replacedHere.length === 0 ? {} : { replacedHere }) });
    if (this.observer) {
      for (const id of ids) refused.push({ id, reason: "observer" });
      return done();
    }
    const state = this.recall.gateState(sessionId);
    const shown = new Set(Object.keys(state.surfaced));
    try {
      for (const rec of this.store.gateRecords(sessionId, ASKED_KIND)) shown.add(rec.ref);
    } catch {
      // An unreadable `asked` record narrows what counts as shown; never wider.
    }
    // What this boundary already credited this way: the other tool's answer
    // to the same ask shares the cap.
    const members: Credited[] = [];
    let slots =
      DREW_ON_MAX_PER_BOUNDARY -
      Object.values(state.credited).filter((c) => c.tier === "engaged" && c.day === day && c.turn === state.turn).length;
    for (const id of new Set(ids.map(this.linesOf(sessionId, ids, shown, opts.opened)))) {
      const refuse = (reason: string): void => {
        refused.push({ id, reason });
      };
      if (!shown.has(id)) {
        refuse("not-shown");
        continue;
      }
      const row = this.store.row(id);
      if (row === undefined) {
        refuse("unknown-id");
        continue;
      }
      if (row.archived === 1) {
        refuse("archived");
        continue;
      }
      if (isHandoffRow(this.store, id)) {
        refuse("handoff");
        continue;
      }
      // ENGAGEMENT NEVER REVIVES WHAT A NEWER MEMORY REPLACED (ported from
      // #371; synthesis collision G). Opening an old memory on purpose still
      // credits it, as before.
      //
      // UNLESS THIS SESSION REPLACED IT (F6b, 2026-10-20, lightly held): the
      // memory that replaced it was written by this session, or on this lived
      // day. Then the stale memory is what made the session catch and fix the
      // record — it was drawn on, and nothing here revives it: the settle or
      // supersession that this session itself made still stands, and still
      // ranks the new one first. The OLD one is credited, not the head: the
      // head was written by this session (`creditUse`'s `own-write`, since
      // 2026-10-24) or born today (`birth-day` when its writer is unknown),
      // so redirecting would credit nothing, or credit a memory the session
      // never saw.
      const replacedAs = row.superseded_by !== null ? "superseded" : fadeOf({ fade: row.fade }) < 1 ? "faded-under-newer" : null;
      if (replacedAs !== null) {
        const by = this.replacedHere(id, sessionId, day);
        if (by === null) {
          refuse(replacedAs);
          continue;
        }
        replacedHere.push({ id, by });
      }
      if (opts.at !== undefined && row.event_date !== null) {
        try {
          const at = opts.at;
          if (this.store.door(() => this.prospective.actedOn(id, at, day)).length > 0) actedOn.push(id);
        } catch (err) {
          // A lost stop costs one more polite footnote, never the credit (§12 G12).
          this.emit("counterpart.drewOn.actedOn.failed", id, { code: errCode(err) });
        }
      }
      if (slots <= 0) {
        capped.push(id);
        continue;
      }
      try {
        const r = this.resolveUse(sessionId, id, "engaged");
        // THE DEPOSIT (2026-10-11, Group 4 item 1; review 06 C1): what the
        // session drew on together was thought together, so the named
        // memories enter one pair set at the REFERENCED tier — a co-use, one
        // `HEBB_RATE` per pair, homeostasis bounding it at the flush. Strength
        // is the engaged tier's (a full use since 2026-10-19, an experiment).
        // As in `creditReferences`, a memory refused only for its day cadence
        // (opened earlier today, born today) still joins the pair set. The set
        // holds at most DREW_ON_MAX_PER_BOUNDARY (reviewer of #423): a refusal
        // for cadence spends no credit slot, so without this bound a session
        // naming twenty memories it had opened would send 190 full-rate pairs.
        if ((r.credited || linksDespite(r)) && members.length < DREW_ON_MAX_PER_BOUNDARY) members.push({ id, tier: "referenced" });
        if (r.credited) {
          credited.push(id);
          slots -= 1;
          continue;
        }
        refuse(r.outcome?.reason ?? r.reason);
      } catch (err) {
        refuse(errCode(err));
      }
    }
    if (members.length > 1) linked = this.publishCoactivation(members, day);
    this.emit("counterpart.drewOn", sessionId, {
      day,
      named: ids.length,
      credited: credited.length,
      refused: refused.length,
      capped: capped.length,
      actedOn: actedOn.length,
      linked,
    });
    return done();
  }

  /**
   * A summary's line may lead with the folded memory that matched
   * (`recall/fold-lead.ts`), so its first id is the part's while the showing on
   * record is the summary's. A part's id named back (`rated`, `drewOn`) means
   * that line: this gives the id to read each as. An id shown, credited or
   * opened itself (`opened`: what the adapter's tools handed the session) stays, and so does a part whose summary is named by its own id in the same call.
   */
  private linesOf(sessionId: string, named: readonly string[], shown: { has(id: string): boolean }, opened: Iterable<string> = []): (id: string) => string {
    if (!named.some((id) => id.length > 0 && !shown.has(id))) return (id) => id;
    const led = ledLines(this.store, sessionId, RECALL_DECISION_EVENT);
    const own = new Set(named);
    // Opened, and credited for it at an earlier boundary: known after a restart too.
    const itself = new Set([...opened, ...Object.keys(this.recall.gateState(sessionId).credited)]);
    return (id) => {
      const line = shown.has(id) || itself.has(id) ? undefined : led.get(id);
      return line === undefined || !shown.has(line) || own.has(line) ? id : line;
    };
  }

  /** `rated` entries, each given by a part's id read as its line's (`linesOf`). */
  private ratedByPart(sessionId: string, entries: readonly unknown[], shown: { has(id: string): boolean }): readonly unknown[] {
    const idOf = (e: unknown): string => {
      const raw = e !== null && typeof e === "object" ? (e as { id?: unknown }).id : undefined;
      return typeof raw === "string" ? raw.trim() : "";
    };
    const line = this.linesOf(sessionId, entries.map(idOf), shown);
    return entries.map((e) => (line(idOf(e)) === idOf(e) ? e : { ...(e as object), id: line(idOf(e)) }));
  }

  /**
   * THE `rated` FIELD (2026-10-14; Mike's call, lightly held): the session
   * scores the memories it was shown, 0–3, on `session_end` —
   * `recall/rated.ts` holds the anchors, the lanes and the validation. One
   * durable `recall.rated` row per call.
   *
   * AN EXPERIMENT SINCE 2026-10-19 (the feedback loop; check ~10-22; revert
   * by reverting the PR): trying the scores as use. Over the stretch since the session's
   * previous rating row (`useRatings`, `rated.ts#planRatedUse`): each rating
   * is a use at its tier through `resolveUse` (its once-a-lived-day rule and
   * lift), each ambient showing left unrated a glimpse; the stretch's co-used
   * memories are linked at `CO_USE_DEPOSIT` and those shown on one turn at
   * `SHOWN_TOGETHER_DEPOSIT` (the pending file, as the credit pass's pairs);
   * and the habituation note is rebuilt (`recall/habituation.ts`). Still no
   * judged mark, no reminder window, no `Prospective`.
   *
   * The guard on what may be RATED is the shown set: the gate state's
   * `surfaced` (loud, footnotes, pointers), the session's `asked` records, and
   * `opened` — what the adapter's tools handed this session (by-address
   * opens; a `remember` result's neighbours). A memory shown and since
   * replaced can still be scored, and its score is recorded; what is CREDITED
   * or linked is checked as `creditDrewOn` checks it (unknown, archived, a
   * handoff, superseded, faded under a newer one: not credited, by name).
   *
   * `drewOn` is what the same call's `drewOn` CREDITED (the adapter passes its
   * credited ids, never what was merely named — review of #492); an id
   * credited as drawn on at this boundary (the gate state's engaged credit on
   * this turn, this day — what `chapter`'s field did) counts too. Each rating
   * says whether its id was one.
   *
   * Coverage: the footnotes and quiet pointers whose turn is past the
   * session's previous rating row's `turn` (0 when none) — every footnote
   * shown since it last rated — and how many of those this call rated. Loud
   * lines show no id, so they are rateable but not counted.
   *
   * A call whose every entry is refused writes no row (and so moves no
   * coverage window). Under observer stance nothing is read or written: every
   * entry comes back refused `observer`. A lost write costs the row
   * (`recorded: false`), never the call.
   */
  rateShown(
    sessionId: string,
    entries: readonly unknown[],
    opts: { opened?: Iterable<string>; drewOn?: Iterable<string>; at?: string } = {},
  ): RatedResult {
    const day = this.store.livedDay();
    if (this.observer) {
      return {
        day,
        sent: entries.length,
        rated: [],
        refused: entries.map((e, index) => {
          const raw = e !== null && typeof e === "object" ? (e as { id?: unknown }).id : undefined;
          return { id: typeof raw === "string" ? raw.trim() : "", index, reason: "observer" as const };
        }),
        replaced: [],
        coverage: { shown: 0, rated: 0 },
        drewOnUnrated: [],
        recorded: false,
        used: NO_RATED_USE,
      };
    }
    const state = this.recall.gateState(sessionId);
    let asked: string[] = [];
    try {
      asked = this.store.gateRecords(sessionId, ASKED_KIND).map((r) => r.ref);
    } catch {
      // An unreadable `asked` record narrows what may be rated; never wider.
    }
    // The beliefs slot's lines are rateable too (lane E), as their own lane.
    const shown = rateableSet(state.surfaced, asked, opts.opened ?? [], state.beliefs ?? {});
    const drewOn = new Set([...(opts.drewOn ?? [])].map((id) => id.trim()).filter((id) => id.length > 0));
    for (const [id, c] of Object.entries(state.credited)) {
      if (c.tier === "engaged" && c.day === day && c.turn === state.turn) drewOn.add(id);
    }
    const { rated, refused, replaced } = readRatings(this.ratedByPart(sessionId, entries, shown), shown, drewOn);
    let floor = 0;
    /**
     * Co-use pairs this session already linked ON THIS TURN (review of #525):
     * a retried call, or one that re-rates what the turn's earlier call rated,
     * is the same stretch, and a pair is linked once per stretch.
     */
    const linkedThisTurn = new Set<string>();
    try {
      const prev = this.store.eventLog({ name: RECALL_RATED_EVENT, ref: sessionId, order: "desc", limit: RATED_SAME_TURN_ROWS });
      const payloads = prev.map((row) => JSON.parse(row.payload ?? "null") as { turn?: unknown; coUse?: { ids?: unknown } } | null);
      const p = payloads[0] ?? null;
      if (p !== null && typeof p.turn === "number" && Number.isFinite(p.turn)) floor = p.turn;
      for (const q of payloads) {
        if (q === null || q.turn !== state.turn) break;
        const ids = Array.isArray(q.coUse?.ids) ? q.coUse.ids.filter((x): x is string => typeof x === "string") : [];
        for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) linkedThisTurn.add(pairKey(ids[i] as string, ids[j] as string));
      }
    } catch {
      // Unreadable: coverage counts from the session's start — more shown, never fewer.
    }
    const coverage = ratedCoverage(shown, rated, floor);
    const ratedIds = new Set(rated.map((r) => r.id));
    const drewOnUnrated = [...drewOn].filter((id) => !ratedIds.has(id));
    const byReason: Record<string, number> = {};
    for (const r of refused) byReason[r.reason] = (byReason[r.reason] ?? 0) + 1;
    let recorded = false;
    // THE SCORES COUNT (the 2026-10-19 experiment), before the row, so the row can say what
    // they did. A call with nothing kept credits and links nothing, as it
    // writes nothing.
    let used: RatedUseSummary = NO_RATED_USE;
    if (rated.length > 0) {
      try {
        used = this.useRatings(sessionId, state, shown, rated, floor, drewOn, day, linkedThisTurn);
      } catch (err) {
        this.emit("counterpart.rated.use.failed", sessionId, { code: errCode(err) });
      }
    }
    // NOTHING KEPT, NO ROW (review of #492): a call whose every entry was
    // refused writes nothing, so it cannot move the next call's coverage
    // window. Its refusals ride on the answer and the in-process event.
    if (rated.length > 0) try {
      const seq = this.store.appendEvent({
        name: RECALL_RATED_EVENT,
        day,
        ref: sessionId,
        payload: {
          session: sessionId,
          ...(opts.at === undefined ? {} : { date: opts.at }),
          day,
          turn: state.turn,
          // What the coverage below counts from: the previous rating row's turn.
          since: floor,
          ratings: rated.slice(0, RATED_MAX_PER_CALL),
          ratingsTotal: rated.length,
          refused: byReason,
          refusedIds: refused.slice(0, RATED_ROW_IDS_MAX).map((r) => r.id),
          replaced: replaced.length,
          coverage: { shown: coverage.shown, rated: coverage.rated },
          drewOnNamed: drewOn.size,
          drewOnUnrated: drewOnUnrated.slice(0, RATED_ROW_IDS_MAX),
          // What the scores did (2026-10-19): uses by tier, what was not
          // credited and why, and the pairs sent to be linked.
          credited: used.credited,
          notCredited: used.notCredited,
          returnRefused: used.returnRefused,
          coUse: used.coUse,
          together: used.together,
        },
      });
      recorded = seq > 0;
    } catch (err) {
      this.emit("counterpart.rated.failed", sessionId, { code: errCode(err) });
    }
    // The habituation note, rebuilt from the rows this one now belongs to.
    if (recorded) used = { ...used, habituated: refreshHabituation(this.store, day, this.recall.tunables) };
    this.emit("counterpart.rated", sessionId, {
      day,
      sent: entries.length,
      rated: rated.length,
      refused: refused.length,
      shown: coverage.total.shown,
      covered: coverage.total.rated,
      recorded,
      credited: used.credited.shown + used.credited.ontopic + used.credited.useful + used.credited.referenced,
      coUsePairs: used.coUse.pairs,
      together: used.together,
    });
    return { day, sent: entries.length, rated, refused, replaced, coverage: coverage.total, drewOnUnrated, recorded, used };
  }

  /**
   * WHAT THE SCORES DO (an experiment, 2026-10-19; check ~10-22). Over the
   * stretch past `floor` (`rated.ts#planRatedUse`):
   *
   *   - every graded use goes through `resolveUse` — the gate state's
   *     refusals (an ambiguous handle trains nothing; never downgrades within
   *     a lived day), the lift from a lower tier, physics' once a lived day —
   *     after the row checks `creditDrewOn` makes (unknown, archived, a
   *     handoff, superseded, faded under a newer one);
   *   - the co-used set (rated 3, otherwise used in the stretch, rated 2; at
   *     most `CO_USE_MAX_MEMBERS`) is linked pairwise at `CO_USE_DEPOSIT`,
   *     and memories shown on one turn of the stretch, none rated 0, at
   *     `SHOWN_TOGETHER_DEPOSIT` — written to the pending file the worker
   *     applies, exactly as the credit pass's pairs (`publishDeposits`). A
   *     memory refused only for its day cadence still links (`linksDespite`).
   *
   * "Otherwise used" is what this session credited past `floor` at the
   * referenced or engaged tier (an open, a quote, `drewOn` at an earlier
   * boundary) and what this call's `drewOn` credited.
   */
  private useRatings(
    sessionId: string,
    state: GateState,
    shown: ReadonlyMap<string, ShownEntry>,
    rated: readonly StoredRating[],
    floor: number,
    drewOn: ReadonlySet<string>,
    day: number,
    linkedThisTurn: ReadonlySet<string> = new Set(),
  ): RatedUseSummary {
    const otherwise: string[] = [];
    for (const [id, c] of Object.entries(state.credited)) {
      if (c.turn > floor && (c.tier === "referenced" || c.tier === "engaged")) otherwise.push(id);
    }
    for (const id of drewOn) if (!otherwise.includes(id)) otherwise.push(id);
    const t = this.associate.tunables;
    const plan = planRatedUse({ shown, rated, floor, otherwiseUsed: otherwise, maxMembers: t.CO_USE_MAX_MEMBERS });
    const credited = { shown: 0, ontopic: 0, useful: 0, referenced: 0 };
    const notCredited: Record<string, number> = {};
    const refuse = (why: string): void => {
      notCredited[why] = (notCredited[why] ?? 0) + 1;
    };
    const returnRefused: Record<string, number> = {};
    /** Ids that may be linked: their row passed, and nothing said they train nothing. */
    const linkable = new Set<string>();
    const rowRefusal = (id: string): string | null => {
      const row = this.store.row(id);
      if (row === undefined) return "unknown-id";
      if (row.archived === 1) return "archived";
      if (isHandoffRow(this.store, id)) return "handoff";
      if (row.superseded_by !== null) return "superseded";
      if (fadeOf({ fade: row.fade }) < 1) return "faded-under-newer";
      return null;
    };
    for (const c of plan.credits) {
      const why = rowRefusal(c.id);
      if (why !== null) {
        refuse(why);
        continue;
      }
      // A LINE OF THE BELIEFS SLOT (lane E): a use of the belief, once a
      // lived day, through the store's one door for it — never a support
      // filing (nothing here files one) — and nothing at all for a belief
      // about me or us.
      const beliefSlot = shown.get(c.id)?.lane === "beliefs";
      if (beliefSlot && this.schemas.aboutMeBelief(c.id)) {
        refuse("belief-about-me");
        continue;
      }
      try {
        const r = this.resolveUse(sessionId, c.id, c.tier, beliefSlot ? { beliefSlot: true } : {});
        if (r.credited || linksDespite(r)) linkable.add(c.id);
        const ret = r.outcome?.ret ?? null;
        if (ret !== null && !ret.counted) returnRefused[ret.reason] = (returnRefused[ret.reason] ?? 0) + 1;
        if (r.credited && (c.tier === "shown" || c.tier === "ontopic" || c.tier === "useful" || c.tier === "referenced")) {
          credited[c.tier] += 1;
        } else if (!r.credited) {
          refuse(r.outcome?.reason ?? r.reason);
        }
      } catch (err) {
        refuse(errCode(err));
      }
    }
    // A RATING OF 0 depresses the cue pairs of the turn that showed it (R3):
    // cue-specific habituation, through the same pending file.
    for (const r of rated) {
      if (r.score !== 0 || rowRefusal(r.id) !== null) continue;
      try {
        const down = this.recall.cueDepress(sessionId, r.id);
        if (down.length > 0) this.publishCues(down);
      } catch (err) {
        this.emit("counterpart.associate.cues.failed", r.id, { code: errCode(err) });
      }
    }
    // What the stretch otherwise used was credited when it was used; it links if its row still may.
    for (const id of plan.coUse) {
      if (!linkable.has(id) && rowRefusal(id) === null && state.surfaced[id]?.trains !== false) linkable.add(id);
    }
    const members = plan.coUse.filter((id) => linkable.has(id));
    const coUse: PairDelta[] = [];
    for (let i = 0; i < members.length; i++) {
      for (let j = i + 1; j < members.length; j++) {
        const a = members[i] as string;
        const b = members[j] as string;
        // Once per pair per stretch: an earlier call on this turn linked it.
        if (!linkedThisTurn.has(pairKey(a, b))) coUse.push({ a, b, delta: t.CO_USE_DEPOSIT });
      }
    }
    const together: PairDelta[] = plan.together
      .filter(([a, b]) => linkable.has(a) && linkable.has(b))
      .map(([a, b]) => ({ a, b, delta: t.SHOWN_TOGETHER_DEPOSIT }));
    const sent = this.publishDeposits(
      [
        { deltas: coUse, site: "rated.co-use" },
        { deltas: together, site: "rated.shown-together" },
      ],
      day,
    );
    return {
      credited,
      notCredited,
      returnRefused,
      coUse: { members: members.length, capped: plan.coUseCapped, pairs: sent[0] ?? 0, ids: members },
      together: sent[1] ?? 0,
      habituated: null,
    };
  }

  /**
   * Deposits at weights the caller chose (`Associate#deposit`), drained to the
   * pending file the worker applies — `publishCoactivation`'s path, one append
   * for all of them. Returns, per group, how many pairs the buffer took; all
   * zero when the append failed (the loss is evented, as there).
   */
  private publishDeposits(groups: readonly { deltas: readonly PairDelta[]; site: string }[], day: number): number[] {
    if (this.observer) {
      this.emit("counterpart.associate.standdown", undefined, { site: "deposit" });
      return groups.map(() => 0);
    }
    const started = this.store.now();
    const taken: number[] = [];
    let deltas: PairDelta[] = [];
    try {
      for (const g of groups) taken.push(g.deltas.length === 0 ? 0 : this.associate.deposit(g.deltas, g.site).pairs);
      deltas = this.associate.drain();
    } catch (err) {
      this.emit("counterpart.associate.deposit.failed", undefined, { code: errCode(err) });
      return groups.map(() => 0);
    }
    if (deltas.length === 0) return taken;
    const append = appendPendingDeltas(this.store.dir, deltas, { day, at: started });
    this.emit("counterpart.associate.pending", undefined, {
      day,
      site: "deposit",
      pairs: deltas.length,
      written: append.pairs,
      dropped: append.droppedPairs + (append.ok ? 0 : deltas.length - append.pairs),
      code: append.code,
      elapsedMs: this.store.now() - started,
    });
    return append.ok ? taken : groups.map(() => 0);
  }

  /**
   * One boundary's score of recall's ambient showings (2026-10-09; Hawkins
   * "2a", measurement only). The stretch is every memory this session's gate
   * state records as shown after the session's `judged` mark — loud,
   * footnoted, or footnoted as a quiet pointer — and the mark then moves to the
   * session's newest recall turn, so the next boundary scores only what came
   * after. A showing used at a later boundary than its own is still counted
   * once as not used here, and then as used there (`expandedIds`, or a quote):
   * the score is of the reply it was shown for. A deliberate answer's memories
   * (`asked`) are not ambient and are not in the gate state's `surfaced`.
   *
   * Never throws: a mark that cannot be read scores from the session's start,
   * one that cannot be written is re-scored next time — both say more misses,
   * never fewer, and neither costs the boundary its credit. Under observer the
   * mark is not written (an instrument deposits nothing).
   *
   * `replied` false (the slice held no reply and no expansion): nothing is
   * scored and the mark stays, so the showings wait for the first boundary
   * that read a reply (review of #329).
   */
  private scoreShowings(
    sessionId: string,
    state: GateState,
    uses: readonly { memoryId: string }[],
    day: number,
    replied: boolean,
  ): { shown: ShownLanes; unused: ShownLanes; shownNotUsed: string[]; judgedThrough: number } {
    let from = 0;
    try {
      from = judgedThrough(this.store, sessionId);
    } catch {
      from = 0;
    }
    const used = new Set(uses.map((u) => u.memoryId));
    const shown = { loud: 0, footnotes: 0, pointers: 0 };
    const unused = { loud: 0, footnotes: 0, pointers: 0 };
    const shownNotUsed: { id: string; turn: number }[] = [];
    if (!replied) return { shown, unused, shownNotUsed: [], judgedThrough: from };
    for (const [id, rec] of Object.entries(state.surfaced)) {
      if (rec.turn <= from) continue;
      // LT3-P's full showings are neither loud lines nor footnotes: its own table reads them (review of #887).
      if (rec.via === "preference") continue;
      const lane = rec.tier === "surfaced" ? "loud" : rec.via === "link" ? "pointers" : "footnotes";
      shown[lane] += 1;
      if (used.has(id)) continue;
      unused[lane] += 1;
      shownNotUsed.push({ id, turn: rec.turn });
    }
    shownNotUsed.sort((a, b) => a.turn - b.turn || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const through = Math.max(from, state.turn);
    if (through > from && !this.observer) {
      try {
        markJudged(this.store, sessionId, through, day);
      } catch (err) {
        this.emit("counterpart.credit.judged.failed", sessionId, { code: errCode(err) });
      }
    }
    return { shown, unused, shownNotUsed: shownNotUsed.map((s) => s.id), judgedThrough: through };
  }

  /**
   * THE HEBBIAN HALF OF THE CREDIT PASS — buffered here, written down elsewhere.
   *
   * `coactivate()` accumulates pair deltas in an in-process `DeltaBuffer` (the
   * declared durability exemption, `associate/CONTRACT.md` §5 G11) and `flush()`
   * turns them into edge rows. On a host whose every hook is a fresh process
   * those two halves are in different processes: this pass runs inside a Stop
   * hook, and `sessionEnd` runs in the worker that Stop spawns. For the whole
   * of the parallel run the buffer therefore died at hook exit — the owner's
   * store carried 430 edges, every one stamped with the import's lived day,
   * through 214 credit passes (mechanism inventory 2026-09-17 §3 S3).
   *
   * So the pass DRAINS its buffer to a file and the worker applies it
   * (`associate/pending.ts`). It does not flush, and it does not append a
   * durable row. Both were writes, and this path meets the detached worker's
   * own write lock: an adversarial probe measured 5.3 s of blocking apiece
   * under a held lock — I38's exact scenario, `database is locked` in 3 of 8
   * runs — with the drained deltas then recorded nowhere. **No database lock is
   * taken for association on the hook path at all**; the reads `coactivate`
   * makes (the deny-list, the member rows) are reads.
   *
   * CONTAINED, because a hook may not fail its host (adapter CONTRACT §5 G2).
   * `coactivate` reads the graph, and the append is a filesystem write; both are
   * wrapped, so neither can climb into the adapter's outer catch and mark a
   * boundary `failed` whose physics credit had already landed. An append that
   * fails costs the pass's deltas and leaves an in-process event as the only
   * record of it — the one loss this redesign does not close, and it is a disk
   * that refused a kilobyte rather than a lock somebody else was holding.
   *
   * An observer buffers nothing (`associate/` G7) and writes no file: the
   * stand-down returns before the directory is so much as created. It is
   * evented in process, so it stays distinguishable from a hook that broke
   * (observer-mode.md G6, scar §2.4).
   */
  private publishCoactivation(members: readonly Credited[], day: number): number {
    const started = this.store.now();
    let co: CoactivateResult | null = null;
    let deltas: PairDelta[] = [];
    let thrown: string | null = null;
    try {
      co = this.associate.coactivate(members);
      deltas = this.associate.drain();
    } catch (err) {
      thrown = errCode(err);
    }
    if (this.observer) {
      this.emit("counterpart.associate.standdown", undefined, { site: "pending" });
      return 0;
    }
    const eligible = co?.members.filter((m) => m.reason === "eligible").length ?? 0;
    const append =
      deltas.length === 0
        ? { ok: thrown === null, lines: 0, pairs: 0, droppedPairs: 0, code: thrown }
        : appendPendingDeltas(this.store.dir, deltas, { day, at: started });
    this.emit("counterpart.associate.pending", undefined, {
      day,
      members: co?.members.length ?? members.length,
      eligible,
      // What was drained, and what reached the file. They differ only when the
      // append failed, and then the difference IS the loss.
      pairs: deltas.length,
      written: append.pairs,
      dropped: append.droppedPairs + (append.ok ? 0 : deltas.length - append.pairs),
      code: append.code,
      elapsedMs: this.store.now() - started,
    });
    // What reached the file: the pairs a later boundary can land.
    return append.pairs;
  }

  /**
   * THE WORKER'S HALF — take what the hooks left on disk and write the edges.
   *
   * Called from `sessionEnd`, which runs in the detached worker: the process
   * that already holds the operational database's write lock, and the one place
   * where waiting on it costs nobody a turn. Each claim file is its own unit of
   * work (`pending.ts#claimPending` renames it aside), and the file is removed
   * only after its deltas have landed — an apply that meets a busy database
   * leaves the claim exactly where it is and the next boundary's worker retries
   * it, so nothing is lost and the eventual row says how old the carried work
   * was.
   *
   * ONE FLUSH PER CLAIM, stamped with the newest lived day the claim carries.
   * Splitting a claim by day would mean a claim whose first group landed and
   * whose second failed, and a retry of that claim would then apply the first
   * group twice — the one direction `associate/CONTRACT.md` §5 G4 rules out.
   * The cost is that a claim spanning two days stamps the older day's pairs with
   * the newer day, which happens only when no worker ran for a day.
   *
   * A run that carried nothing writes no row (see `ASSOCIATE_FLUSH_EVENT`). An
   * observer claims nothing: the stand-down is checked before the rename.
   */
  applyPendingAssociations(opts: { now?: number; staleMs?: number; session?: string } = {}): PendingApplyReport {
    const idle: PendingApplyReport = {
      reason: "nothing-pending",
      claims: 0,
      passes: 0,
      pairs: 0,
      rows: 0,
      blocked: 0,
      evicted: 0,
      swept: 0,
      dropped: 0,
      pendingDropped: 0,
      corrupt: 0,
      stuck: 0,
      oldestMs: 0,
    };
    if (this.observer) {
      this.emit("counterpart.associate.standdown", undefined, { site: "apply" });
      return { ...idle, reason: "observer" };
    }
    const now = opts.now ?? this.store.now();
    let claims: PendingClaim[] = [];
    try {
      claims = claimPending(this.store.dir, {
        now,
        ...(opts.staleMs === undefined ? {} : { staleMs: opts.staleMs }),
      });
    } catch (err) {
      this.emit("counterpart.associate.claim.failed", undefined, { code: errCode(err) });
      return { ...idle, reason: "failed" };
    }
    if (claims.length === 0) return idle;

    const out = {
      ...idle,
      reason: "flushed" as PendingApplyReport["reason"],
      claims: claims.length,
      oldestMs: Math.max(
        0,
        ...claims.map((c) => (c.oldestAt === null ? 0 : now - c.oldestAt)),
      ),
    };
    let failure: string | null = null;
    const linked: string[] = [];
    const cueOut: { deltas: number; rows: number; dropped: number; stopped?: number; swept?: number } = { deltas: 0, rows: 0, dropped: 0 };
    for (const claim of claims) {
      out.passes += claim.passes;
      out.pairs += claim.deltas.length;
      out.pendingDropped += claim.droppedPairs;
      out.corrupt += claim.corrupt;
      let report: FlushReport | null = null;
      let threw: string | null = null;
      try {
        this.associate.absorb(claim.deltas);
        report = this.associate.flush(claim.day ?? this.store.livedDay());
      } catch (err) {
        threw = errCode(err);
      }
      if (report !== null) {
        out.rows += report.rows;
        out.blocked += report.blocked;
        out.evicted += report.evictions.length;
        out.swept += report.swept;
        out.dropped += report.dropped;
        linked.push(...(report.linkedIds ?? []));
      }
      // `busy` is not applied either, and it is the subtle one: `flush()`
      // returns it WITHOUT draining, so the claim's deltas were never
      // published. Removing the file there would drop them on the floor.
      const applied =
        threw === null && report !== null && report.reason !== "failed" && report.reason !== "busy";
      if (!applied) {
        // THE CLAIM STAYS. Its deltas are gone from this process's buffer (the
        // drain precedes the publish, by design) but they are still on disk,
        // which is the whole point of the file.
        failure = threw ?? report?.code ?? "UNKNOWN";
        out.dropped += threw === null ? 0 : claim.deltas.length;
        continue;
      }
      // CUE PAIRS (R3), in the same unit of work and AFTER the claim's pairs
      // landed: a claim whose pairs failed stays on disk with its cue deltas
      // unapplied (nothing absorbed), and a cue write that fails here is
      // dropped and counted rather than keeping the claim — keeping it would
      // apply its pairs twice. At most once for both halves (G4).
      if (claim.cues.length > 0) {
        cueOut.deltas += claim.cues.length;
        let cueReport: CueFlushReport | null = null;
        try {
          this.associate.absorbCues(claim.cues);
          cueReport = this.associate.flushCues(claim.day ?? this.store.livedDay());
        } catch (err) {
          this.emit("counterpart.associate.cues.failed", undefined, { code: errCode(err), site: "apply" });
        }
        // R3S: what the stop-list dropped, only while it holds a word.
        if (cueReport?.stopped !== undefined) cueOut.stopped = (cueOut.stopped ?? 0) + cueReport.stopped;
        if (cueReport !== null && cueReport.reason === "flushed") {
          cueOut.rows += cueReport.rows;
          // FD1 step 2: the pairs the flush's sweep let go, for doctor's Growth line.
          if (cueReport.swept > 0) cueOut.swept = (cueOut.swept ?? 0) + cueReport.swept;
        }
        else {
          cueOut.dropped += claim.cues.length;
          // A busy flush left them buffered; this process ends soon, and the claim goes: drop them, counted.
          this.associate.drainCues();
        }
      }
      const released = releasePending(claim);
      if (released.stuck) {
        // A claim that cannot be removed will be applied again by a later run:
        // doubling, which G4 rules out. Counted here rather than hidden, and
        // recorded in `associate/INTERFACE-GAPS.md` §3.
        out.stuck += 1;
        this.emit("counterpart.associate.claim.stuck", undefined, { code: released.code });
      }
    }
    if (failure !== null) out.reason = "failed";
    else if (out.pairs === 0 && cueOut.deltas === 0) out.reason = "nothing-buffered";

    // The lived day is a database read; a busy database must not lose the row
    // over it (second review, 2026-09-17), so the newest day a claim carried
    // stands in, and the row says which it used.
    let rowDay: number | null = null;
    try {
      rowDay = this.store.livedDay();
    } catch {
      rowDay = null;
    }
    const data: Record<string, unknown> = {
      reason: out.reason,
      day: rowDay ?? Math.max(0, ...claims.map((c) => c.day ?? 0)),
      dayFrom: rowDay === null ? "claim" : "clock",
      claims: out.claims,
      passes: out.passes,
      pairs: out.pairs,
      rows: out.rows,
      blocked: out.blocked,
      evicted: out.evicted,
      swept: out.swept,
      dropped: out.dropped,
      pendingDropped: out.pendingDropped,
      corrupt: out.corrupt,
      stuck: out.stuck,
      oldestMs: out.oldestMs,
      // LINKS LAID (2026-10-11, Group 4 item 7): co-use pairs that landed —
      // not `rows`, which counts both directions and every sibling a touched
      // node's decay rewrote. What the dashboard's "links made" sums.
      deposited: Math.max(0, out.pairs - out.blocked - out.dropped),
      // CUE LEARNING (R3): word-to-memory deltas carried, pair rows written, deltas lost.
      ...(cueOut.deltas === 0 ? {} : { cueDeltas: cueOut.deltas, cueRows: cueOut.rows, cueDropped: cueOut.dropped }),
      ...(cueOut.stopped === undefined ? {} : { cueStopped: cueOut.stopped }),
      ...(cueOut.swept === undefined ? {} : { cueSwept: cueOut.swept }),
      ...rowIds(linked),
      // The APPLYING session (2026-10-11): the boundary whose worker carried
      // these claims. A claim may hold lines several sessions credited.
      ...(isKnownSession(opts.session) ? { session: opts.session } : {}),
    };
    if (failure !== null) data["error"] = failure;
    this.emit("counterpart.associate.applied", undefined, {
      reason: out.reason,
      claims: out.claims,
      pairs: out.pairs,
      rows: out.rows,
      dropped: out.dropped,
      oldestMs: out.oldestMs,
    });
    try {
      this.store.appendEvent({
        name: ASSOCIATE_FLUSH_EVENT,
        day: Number(data["day"]),
        payload: data,
      });
    } catch (err) {
      this.emit("counterpart.associate.flush.unrecorded", undefined, { code: errCode(err) });
    }
    return cueOut.deltas === 0 ? out : { ...out, cues: cueOut };
  }

  /**
   * The same as `resolveUse`, for the whole set a reply used — and then the
   * Hebbian half: what fired together in one reply is buffered as
   * co-activation, flushed at the boundary. `associate/` refuses a set of
   * fewer than two on its own terms.
   */
  resolveUses(
    sessionId: string,
    uses: readonly { memoryId: string; tier: UseTier }[],
  ): CreditResult[] {
    const results: CreditResult[] = [];
    const credited: Credited[] = [];
    for (const use of uses) {
      const result = this.resolveUse(sessionId, use.memoryId, use.tier);
      results.push(result);
      // The same rule as `creditReferences` (2026-09-28): links do not inherit
      // the once-a-day credit cadence.
      if (result.credited || linksDespite(result)) credited.push({ id: use.memoryId, tier: use.tier });
    }
    this.associate.coactivate(credited);
    return results;
  }

  // ── the authored front door ────────────────────────────────────────────────

  /** The experiencer's end-of-session dump. Channel: `authored` (SEAMS N). */
  async submitSessionEnd(draft: unknown, ctx: SessionEndDepositContext): Promise<DepositResult> {
    // A WRITE-UP LANDED — this door is the one both the Stop ask's answer and
    // the next-session write-up take — so the wake is behind it (2026-09-30,
    // `self/behind.ts`). The host re-fires Stop after the answer, and that
    // Stop's worker catches the wake up. The mark is set in `deposit` since
    // 2026-10-10, for every door; this one names it `write-up`.
    return this.deposit(draft, "session-end", ctx);
  }

  /**
   * Feelings on a memory (schema v7, `store/feelings.ts`), through the SECRETS
   * half of the battery: `carried_by` and an `other` word are words about the
   * moment, and a credential must not land in them any more than in a body.
   * Once stored they weigh (emotion part A): physics reads the strongest one
   * beside the row (§5.10) and recall reads recent ones as the mood (G18).
   * Throws what the store throws (`FEELING_INVALID`).
   */
  addFeelings(memoryId: string, inputs: readonly FeelingInput[], opts: { model?: string } = {}): AddFeelingsResult {
    return this.store.door(() => {
      // The emotion too (2026-09-28): an emotion that carries a phrase is split
      // and its tail lands in `carried_by`, so it crosses the same scan.
      const clean = inputs.map((f) => ({
        ...f,
        ...(typeof f.emotion === "string" ? { emotion: redactSecrets(f.emotion) } : {}),
        ...(typeof f.carriedBy === "string" ? { carriedBy: redactSecrets(f.carriedBy) } : {}),
        ...(typeof f.otherWord === "string" ? { otherWord: redactSecrets(f.otherWord) } : {}),
      }));
      return this.store.addFeelings(memoryId, clean, opts);
    });
  }

  /**
   * Trait nudges on a memory (folded into v9, `store/traits.ts`), through the
   * same SECRETS half of the battery: `carried_by` is words about the moment.
   * Display only — nothing in the core reads them. Throws what the store
   * throws (`TRAIT_INVALID`).
   */
  addTraits(memoryId: string, inputs: readonly TraitInput[], opts: { model?: string } = {}): { ids: readonly string[]; repairs: readonly { index: number; note: string }[] } {
    return this.store.door(() => {
      const clean = inputs.map((t) => ({
        ...t,
        ...(typeof t.carriedBy === "string" ? { carriedBy: redactSecrets(t.carriedBy) } : {}),
      }));
      return this.store.addTraits(memoryId, clean, opts);
    });
  }

  /**
   * SETTLE A CONTRADICTION (2026-09-29, `reconsolidation.ts`) — an existing
   * pair, or two memories by `holds` and `over` — with the `why` through the
   * SECRETS half of the battery: a reason is words, and a credential must not
   * land in the trail any more than in a body.
   */
  settleContradiction(input: SettleInput): SettleOutcome {
    return this.store.door(() => {
      return settleContradiction(
        this.store,
        {
          ...input,
          ...(typeof input.why === "string" ? { why: redactSecrets(input.why) } : {}),
        },
        { retarget: this.retargetLinks },
      );
    });
  }

  /** Undo a settle (`reconsolidation.ts#undo`), the reason through the same scan. */
  undoContradiction(input: Parameters<typeof undoContradiction>[1]): UndoOutcome {
    return this.store.door(() => {
      return undoContradiction(
        this.store,
        {
          ...input,
          ...(typeof input.why === "string" ? { why: redactSecrets(input.why) } : {}),
        },
        { retarget: this.retargetLinks },
      );
    });
  }

  /** SEAMS E for the one door (2026-10-11): a memory that leaves recall hands its links to the one that holds. */
  private readonly retargetLinks = (oldId: string, newId: string, day: number): void => {
    this.associate.retargetOnSupersede(oldId, newId, day);
  };

  /**
   * The nearest few live memories of one just written (`reconsolidation.ts
   * #writeNeighbours`), for the write's result — minus the memory it updates.
   */
  writeNeighbours(id: string, opts: { exclude?: readonly string[]; session?: string | null; limit?: number; openAsk?: boolean; askFolders?: AskFolders }): Neighbour[] {
    try {
      return writeNeighbours(this.store, {
        id,
        ...(opts.openAsk === undefined ? {} : { openAsk: opts.openAsk }),
        ...(opts.askFolders === undefined ? {} : { askFolders: opts.askFolders }),
        ...(opts.limit === undefined ? {} : { limit: opts.limit }),
        ...(opts.exclude === undefined ? {} : { exclude: opts.exclude }),
        ...(opts.session === undefined ? {} : { session: opts.session }),
      });
    } catch {
      // A neighbour search that fails costs the list, never the write.
      return [];
    }
  }

  /**
   * A SESSION'S RARE BELIEF (wave 2 lane C3, 2026-10-21): written in the
   * moment beside the memory that carries it — the owner's words about me or
   * us (testimony), my own real choice, or a vivid moment (a memory FELT at
   * least `BELIEF_SESSION_VIVID` at the time, by its recorded feelings: the
   * caller's own `emotional` score is not read). On the self subject, born
   * weak (route `session`), that memory its first support; at most
   * `BELIEF_SESSION_BIRTHS_PER_DAY` a lived day; the statement kept to
   * `MAX_BELIEF_CHARS`. One that says what a belief already says is refused
   * with that belief's id (review of #583: eight repeats from eight memories
   * had pumped a belief's support to 8 in one session), and — #583 → B1,
   * 2026-10-24 — its memory is filed as support for that belief, AT MOST ONCE
   * PER BELIEF PER SESSION (the memory's `origin_session`, the same session
   * physics' spread reads; any support row from that session counts, the
   * belief's own birth row included). An unknown or unbound session (`mcp`)
   * falls back to once per belief per lived day. The outcome rides beside the
   * refusal as `support`. Off with `schemas.AWAKE_SUPPORT_ON_DUPLICATE`
   * (nothing filed, as before). All of it off with `schemas.BELIEFS_BIRTH`.
   */
  sessionBelief(input: { memoryId: string; statement: string; about?: "me" | "us" }): {
    ok: boolean;
    reason: "born" | "near-duplicate" | "beliefs-off" | "observer" | "memory-unknown" | "not-testimony-choice-or-vivid" | "statement-required" | "limit-reached" | string;
    id: string | null;
    note?: string;
    support?: { filed: true; route: string | null; weight: number } | { filed: false; reason: string };
  } {
    return this.store.door(() => this.sessionBeliefIn(input));
  }

  private sessionBeliefIn(input: { memoryId: string; statement: string; about?: "me" | "us" }): {
    ok: boolean;
    reason: "born" | "near-duplicate" | "beliefs-off" | "observer" | "memory-unknown" | "not-testimony-choice-or-vivid" | "statement-required" | "limit-reached" | string;
    id: string | null;
    note?: string;
    support?: { filed: true; route: string | null; weight: number } | { filed: false; reason: string };
  } {
    if (this.observer) return { ok: false, reason: "observer", id: null };
    if (!SCHEMAS_TUNABLES.BELIEFS_BIRTH) return { ok: false, reason: "beliefs-off", id: null, note: "Beliefs are off: none was written." };
    const row = this.store.row(input.memoryId);
    if (row === undefined || row.type !== "memory") return { ok: false, reason: "memory-unknown", id: null };
    const vivid = (row.feeling_peak_lived ?? 0) >= SCHEMAS_TUNABLES.BELIEF_SESSION_VIVID;
    if (row.said_by !== "owner" && row.said_by !== "self" && !vivid) {
      return { ok: false, reason: "not-testimony-choice-or-vivid", id: null, note: "A belief is written in the moment only from the owner's words (saidBy owner), my own choice (saidBy self), or a strongly felt moment; the reflection can draw it later." };
    }
    const flat = redactSecrets(input.statement).replace(/\s+/g, " ").trim();
    if (flat.length === 0) return { ok: false, reason: "statement-required", id: null };
    const max = REFLECT_TUNABLES.MAX_BELIEF_CHARS;
    const statement = flat.length > max ? flat.slice(0, max).trim() : flat;
    // A memory pasted in is not a belief drawn from it (review of #577).
    if (textSimilarity(statement, row.body) > SCHEMAS_TUNABLES.BELIEF_PASTED) {
      return { ok: false, reason: "pasted-from-memory", id: null, note: "The belief is the memory's own words: say the claim it shows, in a line of your own." };
    }
    const day = this.store.livedDay();
    const me = this.schemas.ensureSelfSubject();
    const near = this.schemas.nearestBelief(me, statement);
    if (near !== null) {
      if (!SCHEMAS_TUNABLES.AWAKE_SUPPORT_ON_DUPLICATE) {
        return { ok: false, reason: "near-duplicate", id: near.id, note: `It says what ${near.id} says. The memory stands; tonight's reflection may count it for that belief.` };
      }
      return { ok: false, reason: "near-duplicate", id: near.id, ...this.awakeSupport(near.id, input.memoryId, row.origin_session, day) };
    }
    const today = this.store
      .list({ type: "schema", archived: false })
      .filter((id) => {
        const r = this.store.row(id);
        return r !== undefined && r.birth_route === "session" && r.birth_day === day;
      }).length;
    if (today >= SCHEMAS_TUNABLES.BELIEF_SESSION_BIRTHS_PER_DAY) {
      return { ok: false, reason: "limit-reached", id: null, note: `At most ${String(SCHEMAS_TUNABLES.BELIEF_SESSION_BIRTHS_PER_DAY)} beliefs are written in the moment a day; the reflection can draw this one tonight.` };
    }
    const made = this.schemas.addBelief({
      entityId: me,
      statement,
      day,
      birthRoute: "session",
      channel: "authored",
      groundedIn: [input.memoryId],
      about: input.about === "us" ? "us" : "me",
    });
    if (!made.ok || made.id === null) return { ok: false, reason: made.reason, id: null };
    const filed = this.schemas.fileSupport({ beliefId: made.id, memoryId: input.memoryId, stance: "support", day });
    const cut = statement.length < flat.length ? ` The statement was kept to its first ${String(max)} characters.` : "";
    return { ok: true, reason: "born", id: made.id, note: `Born weak, backed by this memory (${String(filed.route)}).${cut}` };
  }

  /**
   * `sessionBelief`'s near-duplicate, counted (B1, 2026-10-24): the memory
   * filed as support for the belief it repeats, unless this memory already
   * counts for it, or a support row from the same session (unknown or
   * unbound: from the same lived day) already does — the #583 cap.
   */
  private awakeSupport(beliefId: string, memoryId: string, session: string | null, day: number): {
    note: string;
    support: { filed: true; route: string | null; weight: number } | { filed: false; reason: string };
  } {
    const out = this.awakeSupportOutcome(beliefId, memoryId, session, day);
    // Kept for the check after (docs/CHECK-AFTER.md, B1): the schemas' own
    // events live in the ring and the process log, not the store.
    try {
      this.store.appendEvent({
        name: AWAKE_SUPPORT_EVENT,
        day,
        ref: beliefId,
        payload: {
          memoryId,
          session: isKnownSession(session) ? session : null,
          ...(out.support.filed ? { filed: true, route: out.support.route, weight: out.support.weight } : { filed: false, reason: out.support.reason }),
        },
      });
    } catch (err) {
      this.emit("counterpart.belief.awake-support.unrecorded", beliefId, { code: errCode(err) });
    }
    return out;
  }

  private awakeSupportOutcome(beliefId: string, memoryId: string, session: string | null, day: number): {
    note: string;
    support: { filed: true; route: string | null; weight: number } | { filed: false; reason: string };
  } {
    const later = "the reflection may count it later.";
    const rows = this.store.supportOf(beliefId).filter((r) => r.stance === "support");
    if (rows.some((r) => r.memoryId === memoryId)) {
      return { note: `It says what ${beliefId} says; this memory already counts for it.`, support: { filed: false, reason: "already-counted" } };
    }
    const known = isKnownSession(session);
    const counted = known ? rows.some((r) => r.session === session) : rows.some((r) => r.bornDay === day || r.day === day);
    if (counted) {
      return known
        ? { note: `It says what ${beliefId} says; already counted from this session; ${later}`, support: { filed: false, reason: "counted-this-session" } }
        : { note: `It says what ${beliefId} says; already counted today (this session is not known, so once a day); ${later}`, support: { filed: false, reason: "counted-today" } };
    }
    const filed = this.schemas.fileSupport({ beliefId, memoryId, stance: "support", day, via: "awake-duplicate" });
    if (!filed.ok) {
      return { note: `It says what ${beliefId} says. The memory stands; it was not counted (${filed.reason}); ${later}`, support: { filed: false, reason: filed.reason } };
    }
    return { note: `It says what ${beliefId} says; this memory now counts for it (${String(filed.route)}, ${supportWeightText(filed.weight)}).`, support: { filed: true, route: filed.route, weight: filed.weight } };
  }

  /**
   * THE OWNER SAYS A BELIEF IS WRONG (wave 2 lane C3, 2026-10-21; lane D's
   * "this is wrong" calls it): his words become a memory, said by him, that
   * updates the belief — and a belief born under lane C is settled
   * `corrected` at once through the settle door (`revision.ts`, the owner's
   * correction), its history kept. A migrated belief takes it as pressure.
   */
  async correctBelief(input: { beliefId: string; text: string; session: string; scope: string; at?: string }): Promise<DepositResult | { readonly deposited: false; readonly reason: "not-a-belief"; readonly memoryId: null }> {
    const row = this.store.row(input.beliefId);
    // Only a belief (review of #583): the self subject, a card or a memory is not one to correct here.
    if (row === undefined || !isBeliefRow(row)) return { deposited: false, reason: "not-a-belief", memoryId: null };
    const about = row.about === "me" || row.about === "us" ? row.about : "owner";
    // HIS WORDS ARE THE ACT (review of #583): the button may send only
    // "That's wrong.", which the battery's length floor refuses. The memory
    // says what it answers, the belief's own words beside his — a whole
    // record, and over the floor — while every other gate still reads it.
    const content = `${this.ownerDisplayName() ?? "The owner"} said this belief is wrong — "${row.body}": ${input.text.trim()}`;
    return this.submitJot(
      { content, updates: input.beliefId },
      {
        session: input.session,
        scope: input.scope,
        ...(input.at === undefined ? {} : { at: input.at }),
        facts: { saidBy: "owner" },
        about,
      },
    );
  }

  /** An in-the-moment deliberate deposit. Channel: `authored`. Always covers
   *  its own session's words: `cover` is not taken here, and is dropped if a
   *  caller outside TypeScript sends it. */
  async submitJot(draft: unknown, ctx: DepositContext): Promise<DepositResult> {
    return this.deposit(draft, "jot", {
      session: ctx.session,
      scope: ctx.scope,
      // The door's own day (2026-10-22): what a `done` closes, when the
      // server's clock and the store's disagree (`counterpart-deposit.ts#closeOccurrenceFor`).
      ...(ctx.at === undefined ? {} : { at: ctx.at }),
      ...(ctx.ownSpanHash === undefined ? {} : { ownSpanHash: ctx.ownSpanHash }),
      ...(ctx.model === undefined ? {} : { model: ctx.model }),
      ...(ctx.facts === undefined ? {} : { facts: ctx.facts }),
      ...(ctx.saidByUnread === true ? { saidByUnread: true } : {}),
      ...(ctx.tags === undefined ? {} : { tags: ctx.tags }),
      ...(ctx.people === undefined ? {} : { people: ctx.people }),
      ...(ctx.about === undefined ? {} : { about: ctx.about }),
      ...(ctx.night === true ? { night: true } : {}),
      // A reader host's write (CX2, `reader-note.ts`).
      ...(ctx.host === undefined ? {} : { host: ctx.host }),
      ...(ctx.readerSelf === undefined ? {} : { readerSelf: ctx.readerSelf }),
      ...(ctx.readerMeta === undefined ? {} : { readerMeta: ctx.readerMeta }),
      ...(ctx.relayedFrom === undefined ? {} : { relayedFrom: ctx.relayedFrom }),
    });
  }

  // ── episodes ───────────────────────────────────────────────────────────────

  /**
   * ONE ask, and the advance is committed before it blocks (§13 G3–G4).
   * `scope` hands the pacer this session's unwritten stretch there
   * (`coverage/`, 2026-09-30); without it, turns and bytes decide alone.
   */
  episodeAsk(
    sessionId: string,
    substance: { turns: number; bytes: number },
    day?: number,
    opts: { rebase?: boolean; scope?: string } = {},
  ): ChapterAsk {
    const { scope, ...pace } = opts;
    let stretch: ReturnType<typeof sessionStretch> = null;
    if (scope !== undefined && scope.length > 0 && sessionId.length > 0) {
      try {
        stretch = sessionStretch(this.spans, sessionId, [scope]);
      } catch {
        stretch = null;
      }
    }
    const now = this.nowFn();
    return this.self.openChapter(sessionId, substance, day, {
      ...pace,
      ...(stretch === null
        ? {}
        : {
            unwritten: {
              pieces: stretch.pieces,
              minutes: stretch.minutes,
              due: (lastAskAt: number | null) => askFromStretch(stretch, lastAskAt, now),
            },
          }),
    });
  }

  /**
   * Append a chapter to the day's journal — THROUGH THE BATTERY.
   *
   * FOUND BY THE CALLER-UNIVERSALITY TEST (SEAMS queued item 12, scar §2.7): the
   * episode's own prose is a durable ingestion entrance, and `self/` gates only
   * `ingestEpisode`, not `appendChapter`. So a credential written into a chapter
   * landed in canonical prose and stayed there even though the memory minted
   * from it was redacted — "a gate covers every ingestion path AND every side
   * channel", with the journal as the side channel. The gate is the same one
   * SEAMS H wired; wiring it at this entrance too is composition, not a new
   * rule. Filed in `INTERFACE-GAPS.md` §3: `self/` should take the gate the way
   * `ingestEpisode` does, so this cannot be forgotten by the next caller.
   */
  appendEpisode(
    sessionId: string,
    text: string,
    /** `model`: the model writing this chapter, when the host knows it.
     *  `scope`: the project it was written in — the one whose unwritten pieces
     *  it writes up (`coverage/`); without it, a chapter claims nothing.
     *  `about`: what the session was about, carried to the chapter's summary
     *  (2026-10-01, `self/index.ts#appendChapter`). `summary`: the chapter's
     *  summary memory in the session's words (2026-10-15), gated by `self/`.
     *  `newDayOpens`: `self/episodes.ts#appendChapter`. */
    opts: { day?: number; title?: string; happenedOn?: string; model?: string; scope?: string; about?: AboutMark; summary?: string; host?: string; newDayOpens?: boolean; drewOn?: readonly string[] } = {},
  ): ChapterResult {
    const verdict = episodeGate()({ text, handles: [], sessionId });
    if (!verdict.ok) {
      this.emit("counterpart.episode.chapter.refused", sessionId, {
        gate: verdict.gate,
        reason: verdict.reason,
      });
      return {
        appended: false,
        reason: "gate-refused",
        gate: { gate: verdict.gate, reason: verdict.reason },
        episodeId: null,
        chapter: 0,
        created: false,
        summary: null,
      };
    }
    // The GATE's text, never the draft — the same rule ingestion follows.
    const body = verdict.text !== undefined && verdict.text.length > 0 ? verdict.text : text;
    const { scope } = opts;
    // A value taken out of the text goes from the title too; only here is the text still whole. A title left empty is not sent.
    const { title, ...untitled } = opts;
    const kept = title === undefined ? "" : redactTitle(title, text);
    const written = this.self.appendChapter(sessionId, body, kept === "" && (title ?? "").trim() !== "" ? untitled : opts.title === undefined ? opts : { ...opts, title: kept });
    // A CHAPTER WRITES THE SESSION'S STRETCH UP (2026-09-30): a claim naming
    // the episode and the chapter, with no proposal behind it, in the one file
    // the coverage ledger reads — in the project it was written in only.
    if (written.reason === "appended" && written.episodeId !== null && !this.observer && scope !== undefined && scope.length > 0) {
      claimUnwritten(this.spans, {
        session: sessionId,
        scope,
        by: CLAIM_CHAPTER,
        ref: `${written.episodeId}#${String(written.chapter)}`,
      });
    }
    // AND IT PUTS THE WAKE BEHIND: the "Last here" line it makes needs its
    // room reserved, and a bundle composed before it may have none — so the
    // turn-end worker re-renders (`refreshWake`), as it does for a write-up
    // (review of #300 MAJOR-2).
    if (written.reason === "appended" && !this.observer) markWakeBehind(this.store, "write-up");
    return {
      appended: written.reason === "appended",
      reason: written.reason,
      gate: null,
      episodeId: written.episodeId,
      chapter: written.chapter,
      created: written.created,
      summary: written.summary,
    };
  }

  /**
   * THE WORDS A CHAPTER'S SUMMARY STANDS FOR (2026-10-15): the cards the
   * chapter names are credited (`credit`) and linked to the summary as its
   * subjects, beside the ones its own words name. Writer-only; fail-open — a
   * summary that loses its links keeps its words.
   */
  private summaryNamed(m: { id: string; text: string; day: number; credit: boolean }): void {
    if (this.observer) return;
    if (m.credit) this.creditNamedIn(null, m.text, m.day, m.id, "episode");
    try {
      const subjects = this.schemas.subjectsIn(m.text);
      if (subjects.length > 0) this.store.linkSubjects(subjects.map((subjectId) => ({ memoryId: m.id, subjectId })), "write");
    } catch (err) {
      this.emit("counterpart.summary.subjects.failed", m.id, { code: errCode(err) });
    }
  }

  /** Through the REAL battery: a first-person reflection is not exempt (SEAMS H). */
  ingestEpisode(input: { sessionId: string; day?: number; handles?: readonly string[] }): IngestResult {
    return this.self.ingestEpisode(input);
  }

  /**
   * How an archived row LEFT — replaced by a newer reading, let go, or removed
   * (`leaving.ts`, the one table the `status` census and the dashboard read).
   * A door on the composition root, so an adapter asks it through the object it
   * already holds.
   */
  leftAs(reason: string | null, superseded = false): LeftAs | null {
    return leftAs(reason, superseded);
  }

  /** The owner's name as written on the identity core (not lower-cased), or null. */
  ownerDisplayName(): string | null {
    for (const id of this.store.list({ type: "schema", kind: "self", archived: false })) {
      try {
        const meta = this.store.readProse(id).meta;
        if (meta["role"] === "entity" && typeof meta["name"] === "string" && meta["name"].trim().length > 0) {
          return meta["name"].trim();
        }
      } catch {
        continue;
      }
    }
    return null;
  }

  // ── the core: what it holds, and the owner's door out of it ────────────────

  /**
   * THE CORE, as the owner reads it (2026-09-26): every identity-band memory,
   * with the lane that carried it there (when a promotion recorded one) and
   * whether it is on the page's row; plus the recent nominations dreams made.
   * A read.
   */
  coreList(): {
    core: { id: string; kind: string; lane: string | null; day: number | null; body: string | null }[];
    nominated: { id: string; day: number; reason: string | null; dream: string | null }[];
    demoted: { id: string; day: number; reason: string | null }[];
    /** Core memories being reconsidered (2026-10-11): still core, waiting on a decision. `reason` is the category. */
    reconsidering: { id: string; day: number; reason: string | null }[];
  } {
    const core: ReturnType<Counterpart["coreList"]>["core"] = [];
    for (const id of this.store.list({ archived: false })) {
      const row = this.store.row(id);
      if (row === undefined || row.promoted_identity !== 1) continue;
      const promoted = this.store.asShown().coreEvents({ memoryId: id, action: "promoted", limit: 1 })[0];
      let body: string | null = null;
      try {
        const doc = this.store.asShown().readProse(id);
        body = (doc.title ?? doc.body).split("\n")[0] ?? "";
      } catch {
        body = null;
      }
      core.push({
        id,
        kind: row.kind,
        lane: promoted?.lane ?? null,
        day: promoted?.day ?? null,
        body,
      });
    }
    const nominated = this.store
      .asShown()
      .coreEvents({ action: "nominated" })
      .map((e) => ({ id: e.memory_id, day: e.day, reason: e.reason, dream: e.dream_id }));
    // Each retired memory once, by its latest retire, and not one put back
    // in the core since (review of #542: a restored memory, or a confirmed
    // retire, was listed twice).
    const seenDemoted = new Set<string>();
    const demoted = this.store
      .asShown()
      .coreEvents({ action: "demoted" })
      .filter((e) => {
        if (seenDemoted.has(e.memory_id)) return false;
        seenDemoted.add(e.memory_id);
        return this.store.coreDemoted(e.memory_id);
      })
      .map((e) => ({ id: e.memory_id, day: e.day, reason: e.reason }));
    const reconsidering = this.store.asShown().coreReconsidering().map((r) => ({ id: r.id, day: r.day, reason: r.reason }));
    return { core, nominated, demoted, reconsidering };
  }

  /**
   * THE DEMOTE DOOR (owner decision 2026-09-26): send a core memory back to
   * ordinary fading, and record why — `sleep/core-standing.ts#retireCore`,
   * which a reflection's `core` part calls too. The owner's by default; since
   * 2026-10-11 (Group 3 part A, item 14) also mine awake (`actor: "self"`):
   * either of us may retire a core memory, flagged or not.
   */
  demoteCore(id: string, opts: { reason: string; actor?: CoreDecisionActor }): { ok: boolean; reason: string } {
    return this.store.door(() => {
      const out = retireCore(this.store, { id, reason: opts.reason, actor: opts.actor ?? "owner" });
      if (out.ok) this.emit("counterpart.core.demoted", id, { day: this.store.livedDay() });
      return out;
    });
  }

  /**
   * THE KEEP DOOR (2026-10-11, Group 3 part A): decide that a core memory
   * stays — the answer to "being reconsidered", the owner's or mine awake.
   * `sleep/core-standing.ts#keepCore`: a `reaffirmed` row with the why; a flag
   * is lifted and not raised again for what the memory is.
   */
  keepCore(id: string, opts: { why: string; actor?: CoreDecisionActor }): CoreDecision {
    return this.store.door(() => {
      const out = keepCore(this.store, { id, why: opts.why, actor: opts.actor ?? "owner" });
      if (out.ok) this.emit("counterpart.core.kept", id, { day: this.store.livedDay() });
      return out;
    });
  }

  /**
   * PROJECTS (2026-10-21, wave 2 lane G): which folders are one piece of
   * work, so a folder's "Work here" reads them all (`self/work.ts`). Bodies
   * in `counterpart-projects.ts`. Reads work under observer; a join or a
   * leave refuses there at the store's seam.
   */
  projects(): projectsPart.ProjectView[] {
    return projectsPart.listProjects(this.store);
  }

  /** The project `folder` belongs to, or null when it is its own. */
  projectOf(folder: string): projectsPart.ProjectView | null {
    return projectsPart.projectOf(this.store, folder);
  }

  /** Joins `folder` to a project — by its name, or by another folder — as the owner, or the night on his yes. */
  joinProject(input: { folder: string; project: string; by: "owner" | "night" }): projectsPart.JoinOutcome {
    return this.store.door(() => {
      const out = projectsPart.joinProject(this.store, input);
      if (out.ok && out.changed) this.emit("counterpart.project.joined", out.project.id, { by: input.by, born: out.born });
      return out;
    });
  }

  /** `folder` is its own project again. */
  leaveProject(folder: string): { left: string | null; folder: string } {
    return this.store.door(() => {
      const out = projectsPart.leaveProject(this.store, folder);
      if (out.left !== null) this.emit("counterpart.project.left", out.left, {});
      return out;
    });
  }

  /**
   * THE ABOUT DOOR (2026-10-11, the about-marks lane): change what a memory
   * is about. One path for the owner's door (`counterparts about`, which the
   * dashboard runs) and the session's (`remember`'s `remark`), through
   * `store.setAbout` — so the record is the one a reflection's re-mark writes:
   * the column, who set it, and a `core_events` row with the mark it replaced
   * and the why. An archived memory may be marked (the mark counts if it
   * comes back); an earlier version forwards to the current one. By `self`,
   * a dream's or a reflection's words move only toward work or world, as the
   * reflection's do. Refusals come back as reasons, never thrown.
   *
   * `night` (2026-10-11): the call comes from a night run's child (a dream or
   * a reflection whose user allowed `remember`). The owner's `--reflected-feeling
   * off` closes the core to the night's own judgment, and the reflection's
   * re-marks already honour it (`dream/reflect.ts`, `door-closed-work-or-world-only`);
   * a night child's `remark` is the same judgment by another door, so it is
   * held to the same rule: only work or world. An AWAKE session's re-mark is
   * not the reflection's, and the switch does not reach it.
   */
  markAbout(input: { id: string; mark: string; by: "owner" | "self"; why?: string | null; night?: boolean }): MarkAboutOutcome {
    return this.store.door(() => this.markAboutIn(input));
  }

  private markAboutIn(input: { id: string; mark: string; by: "owner" | "self"; why?: string | null; night?: boolean }): MarkAboutOutcome {
    if (this.observer) return { ok: false, reason: "observer", detail: "This is an observer; it reads and changes nothing." };
    const mark = input.mark.trim();
    if (!(ABOUT_MARKS as readonly string[]).includes(mark)) {
      return { ok: false, reason: "about-is-me-us-owner-work-or-world", detail: `"${mark}" is not a mark: use one of ${ABOUT_MARKS.join(", ")}.` };
    }
    const asked = input.id.trim();
    const missing: MarkAboutOutcome = { ok: false, reason: "unknown-id", detail: `No memory ${asked} in this store.` };
    let id: string;
    try {
      id = this.store.resolve(asked);
    } catch {
      return missing;
    }
    const row = this.store.row(id);
    if (row === undefined || rowTombstoned(row)) return missing;
    if (row.type !== "memory") return { ok: false, reason: "not-a-memory", detail: `${asked} is a ${row.type}, not a memory; only a memory is marked.` };
    const core = (CORE_ABOUT_MARKS as readonly string[]).includes(mark);
    // A reader host's note about itself never becomes me or us (CX2, `reader-note.ts`).
    if (input.by === "self" && (mark === "me" || mark === "us") && isReaderHostRow(row)) {
      return {
        ok: false,
        reason: "reader-self-note",
        detail: `${id} is a note another model wrote about itself (or about itself and the owner); it is not about me or us (the owner can mark it anything).`,
      };
    }
    if (input.by === "self") {
      if (core && (row.source === "dreamed" || row.source === "reflection")) {
        return {
          ok: false,
          reason: row.source === "dreamed" ? "dreamed-is-a-suggestion" : "reflection-does-not-mark-itself",
          detail: `${id} was written by a ${row.source === "dreamed" ? "dream" : "reflection"}; only work or world may be set on it (the owner can mark it anything).`,
        };
      }
      if (core && input.night === true && !acceptsReflectedFeeling(this.store)) {
        return {
          ok: false,
          reason: "door-closed-work-or-world-only",
          detail: "The owner has closed the core to the night's own judgment: from a night run, a mark may only move toward work or world.",
        };
      }
    }
    const notes: string[] = [];
    // Through the SECRETS half of the battery, as a settle's why and the
    // reflection's: a reason is words, and a credential must not land in the
    // trail any more than in a body.
    const why = redactSecrets((input.why ?? "").trim());
    if (input.by === "self" && why.length === 0) notes.push("No why was given; the mark records that. Say why next time.");
    if (row.kind === "skill" && core) notes.push("A skill memory is the craft and never becomes core, whatever its mark.");
    if (row.archived === 1) notes.push("It is archived: the mark is kept, and counts if it comes back.");
    const set = this.store.setAbout(id, mark as AboutMark, {
      by: input.by,
      why: why.length > 0 ? why : input.by === "self" ? "no why given" : null,
    });
    return {
      ok: true,
      id,
      ...(id !== asked ? { forwardedFrom: asked } : {}),
      mark: mark as AboutMark,
      before: set.before,
      changed: set.changed,
      archived: row.archived === 1,
      why: why.length > 0 ? why : null,
      ...(notes.length > 0 ? { note: notes.join(" ") } : {}),
    };
  }

  // ── the self page ──────────────────────────────────────────────────────────

  /** The written page, or null while none has been written. A pure read. */
  selfPage(): SelfPage | null {
    return this.self.page();
  }

  /** Every earlier state of the page, newest first. A pure read. `bodies: false`
   *  skips the per-version file read, for a caller that wants the shape only. */
  selfPageVersions(opts: { bodies?: boolean } = {}): PageVersion[] {
    return this.self.pageVersions(opts);
  }

  /** How many earlier states, without reading one of them off disk. */
  selfPageVersionCount(): number {
    return this.self.pageVersionCount();
  }

  /** Put an earlier version back — an ordinary revision, so itself versioned. */
  restorePage(seq: number, opts: { reason?: string; day?: number } = {}): PageRevision {
    return this.self.restorePage(seq, opts);
  }

  /**
   * Unwrite the page — the OWNER's door, and deliberately not reachable from any
   * MCP tool. A session that could unwrite the page could erase the self between
   * two turns.
   */
  clearPage(opts: { reason: string; day?: number }): PageRevision {
    return this.self.clearPage(opts);
  }

  /**
   * THE ONE DOOR TO THE PAGE — the MCP tool, the owner's console and the nightly
   * writer (S2) all arrive here, and they arrive THROUGH THE BATTERY.
   *
   * The gate is the journal's, and the reason is the journal's (SEAMS H, found
   * by the caller-universality test): the page is canonical prose that is
   * injected into every session from here on, so a credential written into it
   * would be the most durable place on the machine to leave one. It is applied
   * inside `self/`, on the gate this root injected, so there is ONE refusal path
   * and one durable row — and `self/`'s refusing default (`NO_GATE`) stays the
   * behaviour of a page door nobody wired a battery into.
   */
  revisePage(body: string, opts: PageWriteOptions): PageRevision {
    return this.self.revisePage(body, opts);
  }

  /** Add a short version to the page as it stands (2026-10-10) — the same seam, the same battery. */
  addPageShort(short: string, opts: Omit<PageWriteOptions, "short" | "reason"> & { reason?: string }): PageRevision {
    return this.self.addPageShort(short, opts);
  }

  // ── the nightly page writer (S2) ───────────────────────────────────────────

  /**
   * IS THE PAGE OWED A REVISION for the day just gone? Pure; the caller that
   * acts on it writes the claim. `off` and `observer` are named refusals, not a
   * bare false, so a mechanism that is standing down says which kind it is.
   */
  pageWriterDue(opts: { mode: PageWriterMode; today?: string }): PageWriterDue {
    return this.self.pageWriterDue(opts);
  }

  /**
   * WHAT THE NIGHTLY WRITER IS HANDED — the page as it stands and the day just
   * gone, bounded and ordered by salience.
   *
   * Nothing is held back by default. PROTECTED rows are not held back here, and
   * that is the one deliberate difference from the crash fallback's wake:
   * `sweepWake` hides them because its reader is about to propose new
   * memories from a transcript and must not restate permanent ink as
   * discovery, while this reader's whole job is to write about the self. The
   * page itself is governed by `PAGE_ON_EGRESS` where it goes out at all; in
   * session mode it is already in the session's own wake.
   *
   * Pass `omit` to hold rows back; what it holds back is counted onto the
   * run's row.
   */
  pageWriterInput(opts: {
    about: string;
    today?: string;
    day?: number;
    budgetBytes?: number;
    /** Most memories carried (the tunable's when absent). */
    max?: number;
    omit?: (m: { id: string; protectedRow: boolean }) => boolean;
    /** PG1: the set-downs named back, read once by the caller (`Self#setDownsBack`). */
    setDownsBack?: readonly SetDownTouched[];
  }): WriterInput {
    const budget = opts.budgetBytes ?? this.self.tunables.PAGE_WRITER_MEMORY_BYTES;
    // WHAT THE NIGHT MAY NOT READ (`fenceNight`) is held back and counted on the run's row.
    const closed = this.nightClosed;
    const asked = opts.omit;
    // Nor A READER HOST'S OWN NOTE (CX2; `us` too since option B, 2026-11-10,
    // `reader-note.ts`): another model's words about itself, or itself and the
    // owner, are never the counterpart's page. Counted on the run's row too.
    const omit = (m: { id: string; protectedRow: boolean }): boolean =>
      closed.has(m.id) || isReaderHostRow(this.store.row(m.id)) || asked?.(m) === true;
    // DAY'S END READS THE DAY AS TOLD (2026-10-23, `self.DAYS_END_INPUT`, read
    // at use): every chapter of the day by its summary, a line each with its
    // address, in most of the room, and the day's few strongest memories with
    // their ids in the rest. Off: the ranked list and the fitted journal below.
    if (SELF_TUNABLES.DAYS_END_INPUT) {
      const told = this.writerJournal({
        about: opts.about,
        day: opts.day ?? this.store.livedDay(),
        room: Math.floor(budget * DAYS_END_JOURNAL_SHARE),
        summaries: true,
      });
      return this.self.pageWriterInput({
        ...opts,
        omit,
        max: Math.min(opts.max ?? this.self.tunables.PAGE_WRITER_MEMORY_MAX, SELF_TUNABLES.DAYS_END_MEMORIES),
        budgetBytes: Math.max(0, budget - (told?.chars ?? 0)),
        ...(told === null ? {} : { journal: told }),
        daysEnd: true,
      });
    }
    // THE DAY'S JOURNAL (2026-10-15), in a room of its own taken out of the
    // same budget: the chapters across sessions, a line each (its summary
    // when the session wrote one) and the most important whole. It used to
    // reach the writer only as full chapter copies among the memories.
    const journal = this.writerJournal({
      about: opts.about,
      day: opts.day ?? this.store.livedDay(),
      room: Math.min(WRITER_JOURNAL_CHARS, Math.floor(budget * WRITER_JOURNAL_SHARE)),
    });
    return this.self.pageWriterInput({
      ...opts,
      omit,
      budgetBytes: Math.max(0, budget - (journal?.chars ?? 0)),
      ...(journal === null ? {} : { journal }),
    });
  }

  /**
   * THE NIGHT'S FENCE (2026-10-30, `dream/slices.ts`): the host's word on which
   * folders export, read by the door of each night call (the dream and reflect
   * tools, a night's recall), and what that closes. Day's end, the dream, the
   * reflection and the tagging read it. No word (a host with no folder setting):
   * nothing is closed. A walk of the store, for a night's calls only. Returns
   * the closed set; never throws.
   */
  fenceNight(on: FolderOn | undefined): ReadonlySet<string> {
    try {
      this.nightClosed = on === undefined ? NOTHING_CLOSED : closedToNight(this.store, on);
      // A night that reads my page without what stays here (`Self#nightPage`) reads no memory that stays either, whatever its folder.
      // Nor does the nightly run ever, page or not.
      const stays = this.self.nightAlone || this.self.nightCuts() ? this.store.keptHere() : [];
      if (stays.length > 0) this.nightClosed = new Set([...this.nightClosed, ...stays]);
    } catch {
      this.nightClosed = NOTHING_CLOSED;
    }
    return this.nightClosed;
  }

  /** The day's journal for the page writer (`dream/slices.ts#dayJournal`), or null when there is none or it will not read. Pure. */
  private writerJournal(input: { about: string; day: number; room: number; summaries?: boolean }): WriterJournal | null {
    try {
      const day = dayJournal(this.store, {
        about: input.about,
        room: input.room,
        owner: ownerNames(this.store),
        day: input.day,
        lineBytes: DREAM_TUNABLES.LINE_BYTES,
        entryChars: DREAM_TUNABLES.ENTRY_CHARS,
        ...(input.summaries === true ? { summaries: true } : {}),
        closed: this.nightClosed,
      });
      if (day.entries === 0) return null;
      const entries = day.chapters.flatMap((c) =>
        c.entries.map((e) => ({ episode: c.id, title: c.title, chapter: e.chapter, fidelity: e.fidelity, text: e.text, chars: e.chars })),
      );
      // What the block spends on them, measured as it renders (framing included).
      const journal = { entries, total: day.entries, notShown: day.notShown, ...(input.summaries === true ? { summaries: true } : {}) };
      return { ...journal, chars: journalBlockChars(input.about, journal) };
    } catch {
      return null;
    }
  }

  /** The run's durable row — the only thing S2 writes that is not the page. */
  recordPageWriterRun(run: {
    about: string;
    mode: PageWriterMode;
    outcome: PageWriterOutcome;
    detail?: string;
    bytesBefore?: number;
    bytesAfter?: number;
    considered?: number;
    omitted?: number;
    day?: number;
    dedupKey?: string;
    session?: string;
    run?: string;
    summary?: string;
    summaryCites?: readonly string[];
    drewOnSetDown?: boolean;
  }): boolean {
    return this.self.recordPageWriterRun(run);
  }

  /** How a date came out, with the derivation named. Pure. */
  pageWriterStatus(about: string, today?: string): PageWriterStatus {
    return this.self.pageWriterStatus(about, today);
  }

  /** Every recorded attempt, newest first. Pure. */
  pageWriterRuns(opts: { about?: string; limit?: number } = {}): PageWriterRun[] {
    return this.self.pageWriterRuns(opts);
  }

  /** Is that night's claim still open? What the page's door asks before it
   *  writes `by: "writer"` rather than `by: "session"`. Pure. */
  pageWriterClaimOpen(about: string, today?: string): boolean {
    return this.self.pageWriterClaimOpen(about, today);
  }

  // ── the nightly run's writer (2026-09-28) ──────────────────────────────────

  /** The nightly run's open writer claim for this session, or null. What the
   *  page's door reads to label a write `writer`. Pure. */
  nightClaimFor(session: string): PageWriterRun | null {
    return this.self.nightClaimFor(session);
  }

  /**
   * CLAIM THE NIGHT FOR THE NIGHTLY RUN'S WRITER — called by the run's writer
   * phase (the MCP server's `dream writer`), the run's first part. The writer
   * moved out of the wake into the run: writer, then dream, then reflection,
   * one background agent (the owner's order, 2026-09-28). The claim is the
   * ordinary `asked` row for the night (`about` = yesterday's local calendar
   * date, or after empty days the last day lived that no night closed:
   * `pageWriterNight`), carrying the SESSION and the run — which is what
   * lets the page's door record the writer's `self_page` write `by: "writer"`
   * (`nightClaimFor`). A claim this session already holds is reused (a run
   * started again claims nothing twice).
   *
   * Only in `session` mode, the default: `off` writes nothing. Never throws.
   */
  claimNightWriter(input: { session: string; run: string }): { claimed: boolean; about: string; reason: string } {
    try {
      if (this.observer) return { claimed: false, about: "", reason: "observer" };
      const mode = this.pageWriterModeOpt;
      if (mode !== "session") return { claimed: false, about: "", reason: "off" };
      const open = this.self.nightClaimFor(input.session);
      if (open !== null) return { claimed: true, about: open.about, reason: "claimed-earlier" };
      const due = this.self.pageWriterDue({ mode: "session" });
      if (!due.due) {
        // A NIGHT THE WRITER LOOKED AT AND HAD NOTHING TO READ is written down
        // (review of #271): a `skipped` row, which never closes a night, so
        // doctor does not read a store used every other day as a writer that
        // stopped. One per night and reason.
        if (due.reason === "no-memories" || due.reason === "asks-spent") {
          this.self.recordPageWriterRun({
            about: due.about,
            mode: "session",
            outcome: "skipped",
            detail: due.reason,
            session: input.session,
            run: input.run,
            dedupKey: `self.page.writer.ran:night:${due.about}:${due.reason}`,
          });
        }
        return { claimed: false, about: due.about, reason: due.reason };
      }
      const built = this.nightWriterFitted({ about: due.about, session: input.session, tool: NIGHT_WRITER_TOOL }).built;
      const ok = this.self.recordPageWriterRun({
        about: due.about,
        mode: "session",
        outcome: "asked",
        detail: `nightly run ${input.run}, attempt ${String(due.attempt)}`,
        bytesBefore: built.page?.bytes ?? 0,
        considered: built.memories.length,
        omitted: built.omitted,
        session: input.session,
        run: input.run,
      });
      return { claimed: ok, about: due.about, reason: ok ? "claimed" : "unrecorded" };
    } catch (err) {
      return { claimed: false, about: "", reason: err instanceof Error ? err.name : "UNKNOWN" };
    }
  }

  /**
   * THE RUN MOVED PAST THE WRITER WITHOUT A WRITE (review of #271): this
   * session's open claim is closed as `nothing-to-say` — or as `failed` when
   * the session's write was refused and not sent again (review of #358) — so
   * the night is answered and a later `self_page` write by the session is an
   * ordinary amendment, not the writer's. Called at the phase after the writer (the
   * dream's `begin`, the reflection's `begin`). Nothing when there is no open
   * claim — the writer wrote, or never claimed. Never throws.
   */
  closeNightWriter(input: { session: string; phase: string }): boolean {
    try {
      if (this.observer) return false;
      const open = this.self.nightClaimFor(input.session);
      if (open === null) return false;
      const page = this.self.page();
      // A REFUSED WRITE IS NOT "NOTHING TO SAY" (review of #358). A refusal
      // keeps the claim open so the same run can send the page again; a run
      // that moved on instead had something to say and did not get it
      // written, so the night closes as `failed`, carrying the refusal — for a
      // page refused for length, its bytes and how far over the limit it was.
      // Closed as `nothing-to-say`, it read as a quiet night and doctor went
      // green over a page that was never written.
      const refused = this.self
        .pageWriterRuns({ about: open.about })
        .find((r) => r.outcome === "refused" && (r.at > open.at || (r.at === open.at && r.seq > open.seq)));
      return this.self.recordPageWriterRun({
        about: open.about,
        mode: open.mode,
        outcome: refused === undefined ? "nothing-to-say" : "failed",
        detail:
          refused === undefined
            ? `the run moved on to ${input.phase} without writing`
            : `${refused.detail === "" ? "refused" : refused.detail}; not sent again before the run moved on to ${input.phase}`,
        bytesBefore: open.bytesBefore,
        bytesAfter: page === null ? 0 : byteLength(page.body),
        considered: open.considered,
        omitted: open.omitted,
        session: input.session,
        run: open.run,
      });
    } catch {
      return false;
    }
  }

  /**
   * WHAT THE NIGHTLY RUN'S WRITER IS HANDED, through a tool result (the dream
   * tool's `writer` phase) rather than the wake: the instruction, the page
   * WHOLE (the background agent never got the wake), and the day — no
   * injection ceiling, so no `no-room`. Null reason when this session holds no
   * open claim. Pure: it reads and composes.
   */
  nightWriter(input: { session: string; tool: string }):
    | { ok: true; about: string; text: string; considered: number; dropped: number; omitted: number; version: number | null }
    | { ok: false; reason: string } {
    const claim = this.self.nightClaimFor(input.session);
    if (claim === null) return { ok: false, reason: "no-claim" };
    const { built, text } = this.nightWriterFitted({ about: claim.about, session: input.session, tool: input.tool });
    return {
      ok: true,
      about: claim.about,
      text,
      considered: built.memories.length,
      dropped: built.dropped,
      omitted: built.omitted,
      version: built.page?.version ?? null,
    };
  }

  /**
   * The night's day for the writer, fitted to one tool result
   * (`self/writer.ts#fitNightWriter`, 2026-10-02) — the claim and the block
   * count the same memories. Pure: it reads and composes.
   */
  private nightWriterFitted(input: { about: string; session: string; tool: string }): {
    built: ReturnType<Counterpart["pageWriterInput"]>;
    text: string;
  } {
    // The set-downs named back (PG1), read once for every fitting try; none
    // that names a memory the night may not read.
    const closed = this.nightClosed;
    const setDownsBack = this.self.setDownsBack(this.self.nightPage()?.body ?? null).filter((t) => !closed.has(t.id) && (t.by_memory === undefined || !closed.has(t.by_memory)));
    // WHAT A DELETE ASKED TO BE WRITTEN WITHOUT (DEL1): the page's own sentences, by their keys.
    // One it isn't shown is cut at the run's end (`cutMentions`).
    const shown = new Set(pageClaims(this.self.nightPage()?.body ?? "").map(claimKey));
    const forget = this.mentionedOnPage().filter((s) => shown.has(claimKey(s)));
    const apart = pagesToJoin(this.store, "writer", !SELF_TUNABLES.PAGE_SPLIT);
    return fitNightWriter(
      (budgetBytes) => this.pageWriterInput({ about: input.about, budgetBytes, max: NIGHT_WRITER_MEMORY_MAX, setDownsBack }),
      (built) => {
        // THE STORY RESERVE (A): told the room it is held to, and why. Off: the room, as before.
        const reserve = this.self.storyReserve();
        return writerInstruction(built, {
          tool: input.tool,
          session: input.session,
          pageInline: true,
          forget,
          ...(apart.length === 0 ? {} : { apart }),
          room: this.self.nightRoom(reserve === null ? this.self.tunables.PAGE_ROOM_BYTES : reserve.room),
          ...(reserve === null || reserve.held === 0 ? {} : { reserve: { held: reserve.held, full: reserve.full, first: reserve.first } }),
        });
      },
    );
  }

  /** The unaskable tail — bounded and measured, never pretended away (§2 G12). */
  noteOrphanTail(
    sessionId: string,
    substance: { turns: number; bytes: number },
    day?: number,
    opts: { rebase?: boolean } = {},
  ): void {
    this.self.noteOrphanTail(sessionId, substance, day, opts);
  }

  /**
   * THE NARROW DURABLE SEAM FOR AN ADAPTER (SEAMS K's log).
   *
   * An adapter's own telemetry lives in an in-process ring that dies with the
   * hook process, which is fine for everything the adapter can re-derive — and
   * useless for a claim about a RUN. "v2 stood down 14 times today" has to be
   * countable out of the store after the fact, or it is a hope. So exactly the
   * two names above may cross into box 2, addressed by name and carrying their
   * own calendar date in the payload.
   *
   * Most of these ACCUMULATE (a day has many hooks) and pass no `dedupKey`. The
   * exception, added 2026-09-11 with the spawn-seam records (I32): a caller may
   * supply one, and then the row lands AT MOST ONCE for that key — the store's
   * `INSERT OR IGNORE` latch. A refusal that repeats at every boundary needs
   * exactly one row per reason per date; the count belongs in the adapter's
   * persisted counter, not in three hundred identical rows.
   *
   * **A deduped write is a SUCCESS.** `appendEvent` returns 0 when the latch
   * refused, and "the row is already durable" is the outcome the caller asked
   * for — reporting it as a failure would make an adapter retry something that
   * cannot be retried, or emit a failure line for a healthy path.
   *
   * Returns whether the fact is durable, and never throws — an observer refuses
   * at the store's own seam, and a stand-down that threw would cost the boundary
   * that follows it.
   */
  /**
   * `data` is ids, counts, bytes, reasons, flags — and, since `recall.credit`,
   * nested lists and maps of those. NEVER body text (store §5 G10). The type
   * was a flat record until 2026-09-14 and that flatness was part of how G10
   * was mechanized; it is now an instruction at this seam, so a caller adding a
   * field here owes the same check the flat type used to make for free.
   */
  noteAdapterEvent(
    name: AdapterDurableEventName,
    data: Record<string, unknown>,
    opts: { dedupKey?: string } = {},
  ): boolean {
    if (this.observer) {
      this.emit("counterpart.adapter.standdown", undefined, { name });
      return false;
    }
    try {
      const seq = this.store.appendEvent({
        name,
        day: this.store.livedDay(),
        payload: data,
        ...(opts.dedupKey === undefined ? {} : { dedupKey: opts.dedupKey }),
      });
      // 0 with a latch means "already there", which is durable; 0 without one
      // would be a store that wrote nothing, and there is no such path.
      return seq > 0 || opts.dedupKey !== undefined;
    } catch (err) {
      this.emit("counterpart.adapter.event.failed", undefined, { name, code: errCode(err) });
      return false;
    }
  }

  // ── boundaries ─────────────────────────────────────────────────────────────

  /**
   * Every session-ending path is a boundary (§2 G5, adapter CONTRACT §3): normal
   * stop, session end, and pre-compaction all land here, and all three raise the
   * ask. Compaction destroying the transcript must not destroy the day.
   *
   * An appender, not a thinker: no model call, no cycle, no throw.
   */
  boundary(input: { session: string; scope: string; kind: BoundaryKind }): BoundaryRecord {
    return this.spans.boundary(input);
  }

  /**
   * The heavy half, run detached by whoever owns detachment: sweep, then sleep.
   *
   * Order is behaviour. The crash fallback runs FIRST, so anything it recovers is
   * inside the boundary that decays it, consolidates it and re-renders the
   * briefing around it. Then the Hebbian buffer flushes — which on a host that
   * runs this detached finds an empty buffer, because the credit pass ran in a
   * different process; that call is the flush for a caller living in ONE
   * process, such as the demo seeder or the replay driver, and the sweep's own
   * credit if it ever gains one. THEN the carried co-activation the hooks left
   * on disk (`applyPendingAssociations`), which is where the host's own learned
   * association is actually written: the hook appends, this process applies, and
   * a claim it cannot apply waits for the next boundary. Then the cycle, whose LAST
   * content write is `self.boundary()` through `briefing.selfRenderer` (SEAMS G),
   * carrying the ceiling the HOST reported and refusing to invent one — minus
   * the room the wake's delivery preface will take at injection. That
   * subtraction is HERE and nowhere else: the preface is composed at wake
   * (`self/briefing.ts`), so this root is the one place that knows both numbers,
   * and reserving is the difference between a wake that fits the host's cliff
   * and one that blows it by its own first line every day.
   */
  sessionEnd(input?: SessionEndInput): Promise<SessionEndReport> {
    return boundaryPart.sessionEnd(this, input);
  }

  /**
   * TEMPORAL CONTIGUITY — the boundary's half (association build 2,
   * 2026-09-28). Reads the memories written since the last pass
   * (`CONTIGUITY_CURSOR_META`), and for each session that has one, that
   * session's memories in write order; `associate/contiguity.ts` plans the
   * adjacent pairs that touch a new memory, and `Associate.contiguity` buffers
   * them for this boundary's flush.
   *
   * THE CURSOR MOVES FIRST, before anything is buffered: a flush that then
   * fails drops this pass's deltas (bounded loss), and a crash after the flush
   * cannot re-plan pairs that already landed — at most once, the direction
   * `associate/CONTRACT.md` §5 G4 chooses. A cursor that cannot be written
   * means nothing is buffered; the memories wait for the next boundary.
   *
   * Fail-open, like every other step of the boundary: a pass that throws is a
   * `failed` report and the boundary goes on. An observer does nothing.
   *
   * This public door buffers and returns; the boundary itself goes through
   * `bufferContiguity` so it can keep the planned pairs and say, after its
   * flush, which of them landed (`contiguityOutcome`).
   */
  contiguityPass(): ContiguityPass {
    return boundaryPart.contiguityPass(this);
  }

  private bufferContiguity(): { pass: ContiguityPass; pairs: readonly PairDelta[] } {
    return boundaryPart.bufferContiguity(this);
  }

  private linkAtWrite(
    fresh: readonly { id: string; session: string; at: number; bornDay: number }[],
    day: number,
  ): AtWritePass | null {
    return boundaryPart.linkAtWrite(this, fresh, day);
  }

  private jotsAmong(fresh: readonly { id: string; bornDay: number }[]): Set<string> {
    return boundaryPart.jotsAmong(this, fresh);
  }

  private contiguityOutcome(
    planned: { pass: ContiguityPass; pairs: readonly PairDelta[] },
    edges: FlushReport,
  ): ContiguityPass {
    return boundaryPart.contiguityOutcome(this, planned, edges);
  }

  private recordBoundaryFlush(edges: FlushReport, contiguity: ContiguityPass, session?: string): boolean {
    return boundaryPart.recordBoundaryFlush(this, edges, contiguity, session);
  }

  private clearContiguityPending(): void {
    return boundaryPart.clearContiguityPending(this);
  }

  /**
   * RE-RENDER THE WAKE NOW — the owner's lever, and nothing else.
   *
   * The briefing is re-rendered at the day's first boundary and again only when
   * a page write or a write-up puts it behind (`refreshWake`), so a change to
   * the lane rules merged mid-day is invisible until one of those, and an owner
   * who wants their wake regenerated would have to wait (measured 2026-09-04,
   * the day the identity share shipped). This is the same render the sleep step
   * runs — `briefing.selfRenderer`, SEAMS G, one renderer and not a second — and
   * it reserves the delivery preface's room exactly as `sessionEnd` does,
   * because a rebrief that spent the whole ceiling would blow it by its own
   * first line at the next wake.
   *
   * What it deliberately does NOT do: advance the clock, advance any sleep
   * marker, or run any other sleep phase. Decay, consolidation, dedup and prune
   * are the boundary's work and stay the boundary's; this republishes the
   * bundle over the store as it is. A marker moved here would silently cost the
   * next boundary its own re-render (scar E8: a marker is a completion record).
   * It does catch the wake up to a pending mark (`refreshWake`), since it
   * renders the store as it is.
   */
  rebrief(input?: { budgetBytes?: number; at?: string }): RebriefReport {
    return boundaryPart.rebrief(this, input);
  }

  /**
   * CATCH THE WAKE UP (2026-09-30) — re-render and republish when the wake is
   * behind (`self/behind.ts`: the page was written, a write-up landed), or
   * when the caller names a trigger of its own (the nightly run's end, which
   * renders whatever its state). Nothing to catch up to: nothing rendered,
   * `current`.
   *
   * The same render as `rebrief` — one renderer, the preface reserved, no
   * marker moved, no other sleep phase — with a budget or not at all: the
   * no-budget refusal stands. Called where a process holding the host's
   * ceiling next runs: the turn-end worker (`runner.ts`, after the cycle) and
   * the nightly process (`night-run.ts`, after the child returns). Not at
   * SessionStart, whose wake ranks nothing and writes nothing (self CONTRACT
   * §5 G1) — except on a store with no wake budget whose bundle is behind
   * (`catchUpWake`). Its `self.briefing` row
   * says `refresh` and which triggers.
   *
   * AND WHEN ANOTHER BUILD PUBLISHED IT (2026-10-02, `version`): the first
   * turn-end after an install re-renders the wake the old version composed,
   * so a question the new code closes leaves "Still open" for every session
   * after that one, not at the next lived day.
   */
  refreshWake(input?: { budgetBytes?: number; at?: string; trigger?: WakeTrigger; publishedRoom?: boolean }): WakeRefreshReport {
    return boundaryPart.refreshWake(this, input);
  }

  /**
   * A WAKE READS THE STORE AS IT IS NOW (the day: GAUNTLET-R4, 2026-12-20; the writes: 2026-12-22). A store whose wake
   * has no budget of its own (hosted's claude.ai and ChatGPT stores: the budget is opt-in,
   * `hosted/src/tenants.ts#wakeBudgetBytes`) delivers the bundle the last worker published, and a wake starts its
   * worker after it is composed. So the day's first wake read yesterday's bundle, and a second chat the same day read
   * the one from before the first chat's saves.
   *
   * Called before the wake is composed. The bundle is rendered again when:
   *   - it was composed for a date before `at`, or says no date (trigger `day`);
   *   - `writes` is set (a host that refreshes after a write), a write put it behind (`wakeIsBehind`), and the store is small (`WAKE_CATCH_UP_MAX_MEMORIES`). This is the
   *     net for a chat opened before the worker that follows a write has run (`hosted/src/refresh.ts`); a larger store
   *     takes the bundle that worker made.
   *
   * Rendered in the room the bundle was composed in (`WakeShown.ceiling`; none, nothing is invented), as
   * `refreshWake` renders. Null when there is nothing to catch up (a few meta reads) — no bundle, no ceiling,
   * observer — or anything throws.
   */
  catchUpWake(at: string, writes = false): WakeRefreshReport | null {
    if (this.observer || this.reportedBudget !== null || !isDay(at)) return null;
    try {
      const bundle = this.store.getMeta(BRIEFING_KEY);
      if (bundle === undefined || bundle.length === 0) return null;
      const shown = wakeShown(this.store);
      if (shown === null || shown.ceiling === null) return null;
      const today = shown.hash === hashText(bundle) && shown.at !== undefined && shown.at >= at;
      if (today && (!writes || !this.wakeIsBehind() || this.store.liveRowCount() > WAKE_CATCH_UP_MAX_MEMORIES)) return null;
      return this.refreshWake({ at, publishedRoom: true, ...(today ? {} : { trigger: "day" as const }) });
    } catch (err) {
      // Said, never silent (review of #1063): the wake goes on with the published bundle.
      this.emit("counterpart.wake.day-catch-up.failed", undefined, { error: err instanceof Error && err.name.length > 0 ? err.name : "UNKNOWN" });
      return null;
    }
  }

  /**
   * Has a write put the published bundle behind (`self/behind.ts`: a memory, a write-up, a handoff, the page, a
   * removal), or was a memory held or removed since (`briefingStale`)? False with no bundle yet. Meta reads only.
   */
  wakeIsBehind(): boolean {
    return this.store.getMeta(BRIEFING_KEY) !== undefined && (wakeBehind(this.store) !== null || briefingStale(this.store));
  }

  private republish(
    input: { budgetBytes?: number; at?: string; publishedRoom?: boolean },
    why: "rebrief" | "refresh",
    triggers: readonly WakeTrigger[],
  ): RebriefReport {
    return boundaryPart.republish(this, input, why, triggers);
  }

  /**
   * THE CRASH FALLBACK — the only remaining transcript-reading path, and the one
   * that must not lose the day, since it runs precisely when the experiencer
   * never got the pen. The model call is INJECTED: streaming, token headroom,
   * retries and detachment belong to the adapter that owns the host
   * (`remember/INTERFACE-GAPS` §3).
   *
   * By default every scope holding experience is swept, not only the one whose
   * boundary fired — a project never revisited would otherwise keep captured
   * spans forever (§2 G9).
   */
  sweepFallback(entry: SweepEntry): Promise<SweepReport[]> {
    return sweepPart.sweepFallback(this, entry);
  }

  private recordSweepGate(
    reports: readonly SweepReport[],
    date: string | null,
    reason?: "ran" | SweepSkipped["skipped"],
  ): void {
    return sweepPart.recordSweepGate(this, reports, date, reason);
  }

  private takeBriefingEvents(): readonly CounterpartEvent[] {
    return boundaryPart.takeBriefingEvents(this);
  }

  private recordSleepCycle(
    report: CycleReport | null,
    date: string,
    briefing: readonly CounterpartEvent[],
    threwCode: string | null,
    partial?: CyclePartial | null,
  ): void {
    return boundaryPart.recordSleepCycle(this, report, date, briefing, threwCode, partial);
  }

  private recordSelfBriefing(
    briefing: readonly CounterpartEvent[],
    date: string,
    reason?: "rendered" | "rebrief" | "refresh",
    triggers?: readonly WakeTrigger[],
  ): void {
    return boundaryPart.recordSelfBriefing(this, briefing, date, reason, triggers);
  }

  private sweepSlices(): Promise<{ slices: EncodeSchemaSlice[]; elided: number }> {
    return sweepPart.sweepSlices(this);
  }

  private sweepWake(override?: number): SweepWake {
    return sweepPart.sweepWake(this, override);
  }

  private recordSweepWake(wake: SweepWake | null, chunks: number, date: string | null): void {
    return sweepPart.recordSweepWake(this, wake, chunks, date);
  }

  private wrapSweepInterpret(
    interpret: InterpretFn,
    slices: readonly EncodeSchemaSlice[],
    vectorFor: (chunk: SweepChunk) => Promise<number[] | null | undefined>,
    fenceNonce: string,
    wakeText: () => string | null,
  ): InterpretFn {
    return sweepPart.wrapSweepInterpret(this, interpret, slices, vectorFor, fenceNonce, wakeText);
  }

  private sweepCardBlock(
    chunk: SweepChunk,
    chunkKey: string,
    slices: readonly EncodeSchemaSlice[],
    vectorFor: (chunk: SweepChunk) => Promise<number[] | null | undefined>,
    fenceNonce: string,
  ): Promise<string | null> {
    return sweepPart.sweepCardBlock(this, chunk, chunkKey, slices, vectorFor, fenceNonce);
  }

  // ── internals ──────────────────────────────────────────────────────────────

  private recordDeposit(
    result: SubmitResult,
    ctx: DepositContext,
    source: ProposalSource,
    mint: { id: string } | null,
  ): void {
    return depositPart.recordDeposit(this, result, ctx, source, mint);
  }

  private deposit(draft: unknown, source: ProposalSource, ctx: SessionEndDepositContext): Promise<DepositResult> {
    return depositPart.deposit(this, draft, source, ctx);
  }

  private proposeSlotFor(
    id: string,
    p: Proposal,
    session: string,
    siblings: readonly string[],
  ): Extract<SlotOutcome, { ok: true }> | null {
    return depositPart.proposeSlotFor(this, id, p, session, siblings);
  }

  private guardUpdate(p: Proposal, ctx: DepositContext): Promise<HeldUpdate | null> {
    return depositPart.guardUpdate(this, p, ctx);
  }

  private closesOrRedates(p: Proposal, target: string, row: MemoryRow, sent: SentFacts | undefined): boolean {
    return depositPart.closesOrRedates(this, p, target, row, sent);
  }

  private recordHold(
    held: HeldUpdate,
    holds: string,
    source: ProposalSource,
    ctx: SessionEndDepositContext,
    day: number,
  ): void {
    return depositPart.recordHold(this, held, holds, source, ctx, day);
  }

  private carryAbout(p: Proposal, sent: string | null | undefined): (NonNullable<Inherited["about"]>) | null {
    return depositPart.carryAbout(this, p, sent);
  }

  private carryFacts(p: Proposal, sent: SentFacts | undefined, targetDated?: boolean, livedDay?: string | null): DepositFacts | null {
    return depositPart.carryFacts(this, p, sent, targetDated, livedDay);
  }

  private closeThread(
    p: Proposal,
    successor: string,
  ): { from: string; closed: boolean; refused?: ThreadRefusal } | null {
    return depositPart.closeThread(this, p, successor);
  }

  private carryReminder(p: Proposal, sentStatus?: MemoryStatus | null, writerDay?: string | null): ReminderCarryPlan {
    return depositPart.carryReminder(this, p, sentStatus, writerDay);
  }

  /** The open row a thread named by `id` lives on, as `carryThread` finds it (`counterpart-deposit.ts#openThreadOf`), or null. */
  openThreadOf(id: string): string | null {
    return depositPart.openThreadOf(this, id);
  }

  private reminderHolder(target: string, followThread = true): string | null {
    return depositPart.reminderHolder(this, target, followThread);
  }

  private moveReminder(carry: ReminderCarryPlan, successor: string): DepositReminder {
    return depositPart.moveReminder(this, carry, successor);
  }

  private applySweep(
    raw: readonly unknown[],
    chunk: SweepChunk,
    slices?: readonly EncodeSchemaSlice[],
    vectorFor?: (chunk: SweepChunk) => Promise<number[] | null | undefined>,
  ): Promise<void> {
    return sweepPart.applySweep(this, raw, chunk, slices, vectorFor);
  }

  private applyDeclaredRevision(
    proposal: Proposal,
    mint: MintResult,
    door: string,
    session?: string | null,
    awake?: boolean,
  ): RevisionApplication | null {
    return sweepPart.applyDeclaredRevision(this, proposal, mint, door, session, awake);
  }

  private resolveUpdatesFor(scope: string, declared: string | null, content: string): Promise<UpdatesResolution> {
    return sweepPart.resolveUpdatesFor(this, scope, declared, content);
  }

  private relay(module: string, event: { at: number; name: string; ref?: string; data?: Record<string, string | number | boolean | null> }): void {
    const out: CounterpartEvent = { at: event.at, name: event.name };
    if (event.ref !== undefined) out.ref = event.ref;
    out.data = { ...(event.data ?? {}), module };
    this.push(out);
  }


  private creditNamedIn(title: string | null, body: string, day: number, memoryId: string, door: string): void {
    return depositPart.creditNamedIn(this, title, body, day, memoryId, door);
  }

  /**
   * THE v12 BACKFILL (2026-10-03): the memories written before subject links
   * existed, linked once to the live cards they name (`via: backfill`), by
   * the rule a write uses (`Schemas#subjectLinksForAll`). Latched by its
   * record in meta (`SUBJECTS_BACKFILL_META`), read first, so every open
   * after the first costs one meta read; idempotent if it is cut short (a
   * link that exists stays as it was found). Writer-only. Fail-open: a store
   * whose backfill fails opens all the same, and tries again next open.
   */
  private backfillSubjects(): void {
    try {
      if (this.store.getMeta(SUBJECTS_BACKFILL_META) !== undefined) return;
      const started = this.nowFn();
      const found = this.schemas.subjectLinksForAll();
      const added = found.links.length === 0 ? 0 : this.store.linkSubjects(found.links, "backfill");
      this.store.setMeta(
        SUBJECTS_BACKFILL_META,
        JSON.stringify({ at: this.nowFn(), ms: this.nowFn() - started, memories: found.memories, links: added, cards: found.cards }),
      );
      this.emit("counterpart.subjects.backfill", undefined, { memories: found.memories, links: added, cards: found.cards });
    } catch (err) {
      this.emit("counterpart.subjects.backfill.failed", undefined, { code: errCode(err) });
    }
  }

  /**
   * THE LINKS REGROWN COPIES WERE LEFT HOLDING, carried once (2026-10-09).
   * Until then a chapter copy archived `episode-regrown` kept every link it
   * had learned, and an archived row conducts nothing: the owner's store held
   * 260 of its 1,200 edge rows on such copies on 10-02. Each copy's links go
   * to its chapter's live copy (`origin_ref`, the chapter's id) by the rule a
   * regrowth now uses at the time — `associate.retargetOnSupersede`: the
   * weight as it stands today, `max`, both ways — so a link that has faded
   * below the floor since carries nothing. Read from the edge table, so the
   * pass is as long as the links are, not as long as the store. Latched like
   * the v12 backfill (its record in meta, read first); idempotent if cut
   * short; writer-only; fail-open, tried again next open.
   *
   * Review of #329: a copy a removal has taken dark carries nothing (its rows
   * wait for the chase, and must not outlive it on the live copy), and the
   * reads are one per kind, not one per row: `origin_ref` has no index, and a
   * `list({ originRef })` per chapter cost 2.3 s of a 2.8 s pass on a
   * 15k-row store (`store.copiesOf` is the one-scan read the wake uses).
   */
  private relinkRegrownCopies(): void {
    try {
      if (this.store.getMeta(REGROWN_RELINK_META) !== undefined) return;
      const started = this.nowFn();
      const day = this.store.livedDay();
      const denied = new Set(this.store.deniedIds());
      const archived = new Set(this.store.list({ type: "memory", archived: true }));
      let removed = 0;
      const stale: { id: string; episode: string | null }[] = [];
      for (const src of new Set(this.store.allEdges().map((e) => e.src))) {
        if (!archived.has(src)) continue;
        const row = this.store.row(src);
        if (row === undefined || row.archived !== 1 || row.archived_reason !== EPISODE_REGROWN_REASON) continue;
        if (denied.has(src)) {
          removed += 1;
          continue;
        }
        stale.push({ id: src, episode: row.origin_ref });
      }
      // Each chapter's live copy. There is one, unless the chapter's copy was
      // itself taken out since; were there two, the latest written.
      const episodes = stale.flatMap((s) => (s.episode === null ? [] : [s.episode]));
      const held = episodes.length === 0 ? new Map<string, { id: string }[]>() : this.store.copiesOf(episodes);
      const liveCopy = new Map<string, string | null>();
      for (const [episode, found] of held) {
        const ids = found.map((f) => f.id).filter((id) => !denied.has(id));
        liveCopy.set(
          episode,
          ids.length === 0 ? null : ids.reduce((a, b) => ((this.store.row(b)?.created_at ?? 0) > (this.store.row(a)?.created_at ?? 0) ? b : a)),
        );
      }
      let copies = 0;
      let edges = 0;
      let noLiveCopy = 0;
      let failed = 0;
      for (const { id: src, episode } of stale) {
        const to = episode === null ? null : (liveCopy.get(episode) ?? null);
        if (to === null) {
          noLiveCopy += 1;
          continue;
        }
        const out = this.associate.retargetOnSupersede(src, to, day);
        // The edge module answers a failed write rather than throwing it.
        if (out.reason === "failed") {
          failed += 1;
          continue;
        }
        copies += 1;
        edges += out.pairs;
      }
      this.emit("counterpart.regrown.relink", undefined, { copies, edges, noLiveCopy, removed, failed, day });
      // A pass a failed write cut short is NOT latched, so the next open tries
      // again (`max` makes the second carry of what did land a no-op).
      if (failed > 0) return;
      this.store.setMeta(
        REGROWN_RELINK_META,
        JSON.stringify({ at: this.nowFn(), ms: this.nowFn() - started, day, copies, edges, noLiveCopy, removed }),
      );
    } catch (err) {
      this.emit("counterpart.regrown.relink.failed", undefined, { code: errCode(err) });
    }
  }

  /**
   * THE LINKS CORRECTED MEMORIES WERE LEFT HOLDING, carried once (2026-10-11,
   * Group 2b). Until the one door, a `corrected` settle archived the old
   * memory and kept its links on it, so the sweep of rows archived for good
   * left `corrected` out (Group 4). Each standing `corrected` settle's old
   * memory hands its links to the memory that holds now (`headOf`, else the
   * pair's holder), by the carry a settle now makes. Latched like the
   * regrown pass, which the sweep reads before it takes `corrected`; not
   * latched when a write failed, so the next open tries again.
   */
  private relinkCorrected(): void {
    try {
      if (this.store.getMeta(CORRECTED_RELINK_META) !== undefined) return;
      const day = this.store.livedDay();
      let carried = 0;
      let failed = 0;
      for (const p of this.store.contradictions({ state: "settled", limit: 100_000 })) {
        if (p.how !== "corrected" || p.via !== null || p.over === null || p.holds === null) continue;
        const over = this.store.row(p.over);
        if (over === undefined || over.archived !== 1 || over.archived_reason !== CORRECTED_REASON) continue;
        const holder = this.store.row(p.holds);
        const to = holder !== undefined && holder.archived === 0 && holder.superseded_by === null ? p.holds : headOf(this.store, p.holds);
        if (to === null) continue;
        const out = this.associate.retargetOnSupersede(p.over, to, day);
        if (out.reason === "failed") failed += 1;
        else carried += 1;
      }
      this.emit("counterpart.corrected.relink", undefined, { carried, failed, day });
      if (failed > 0) return;
      this.store.setMeta(CORRECTED_RELINK_META, JSON.stringify({ at: this.nowFn(), day, carried }));
    } catch (err) {
      this.emit("counterpart.corrected.relink.failed", undefined, { code: errCode(err) });
    }
  }

  /** `told.ts#reviseTold` from an open: one meta read once done; a failure never fails the open, and the next one tries again. */
  private reviseToldOnce(opening: ToldSurface | undefined): void {
    try {
      const out = reviseTold(this.store, opening);
      if (out !== null) this.emit("counterpart.told.revise", undefined, { revised: out.revised.length, kept: out.kept, failed: out.failed });
    } catch (err) {
      this.emit("counterpart.told.revise.failed", undefined, { code: errCode(err) });
    }
  }

  private emit(
    name: string,
    ref?: string,
    data?: Record<string, string | number | boolean | null>,
  ): void {
    const event: CounterpartEvent = { at: this.nowFn(), name };
    if (ref !== undefined) event.ref = ref;
    if (data !== undefined) event.data = data;
    this.push(event);
  }

  private push(event: CounterpartEvent): void {
    this.ring.push(event);
    if (this.ring.length > EVENT_RING) this.ring.shift();
    this.onEvent?.(event);
  }
}
