/**
 * The store seam.
 *
 * TWO boxes behind one object, since the floor (schema v6, 2026-09-20):
 *   2. canonical      — `counterparts.sqlite`   (box 2, `operational.ts`)
 *   3. rebuildable    — `cache/cache.sqlite`    (box 3, `cache.ts`)
 *
 * Box 1 — `prose/**.md`, one markdown file per memory — is gone. `memories`
 * carries `title`, `body` and `meta`, and `versions` carries its own copy of the
 * three, so a memory and its history are one row and one transaction. Markdown
 * is an EXPORT (`render.ts`), and `ProseDoc` is still the read shape, which is
 * why `physics/`, `recall/`, `associate/`, `prospective/`, `encode/` and most of
 * `sleep/` never learned the floor moved.
 *
 * What that buys, in the words of the scars it closes: a crash can no longer
 * leave a row whose words are missing (there is no window between "commit the
 * row" and "publish the file"), removing a memory is one transaction rather than
 * a file chase, a backup is one file, and a copied store cannot read or delete
 * the source store's words because there are none outside the database (I22,
 * whose mechanism is deleted and whose criterion is kept).
 *
 * Every write crosses `mutate()`: it checks the observer stance FIRST, then opens a
 * transaction on box 2. That ordering is the point — an instrument refuses before it
 * has staged a byte, and a future caller inherits the refusal instead of having to
 * remember it (observer-mode.md G3, contract §5 G1).
 *
 * There is no delete/remove/unlink/rm export or method anywhere in this module, for
 * prose or anything else. Removal is an owner operation on a structurally distinct
 * path — see `owner-op-seam.ts`; the store's half of it is the append-only removal
 * record plus the deny-list consulted at load and rebuild (§16 G1, G7, G12).
 *
 * The deny-list is consulted HERE, at the seam, so every module inherits the
 * refusal instead of having to remember it: `read`/`readProse`/`physicsOf`/
 * `readVersion` raise a named `REMOVED` rather than an ENOENT on a chased file,
 * `resolve` stops at a removed id instead of dangling past it, and `put` refuses
 * to reuse one. `row()` is the deliberate exception — it is the raw box-2
 * accessor, and an instrument reading the skeleton of a removed memory is how the
 * owner sees that something WAS here (constitution 16).
 */
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { mkdirPrivate, storeNeedsTightening, tightenStore } from "./private.js";
import { randomBytes } from "node:crypto";
import type { Band, Kind, MemoryPhysics, Salience } from "../types.js";
import { SETTLES_WHEN_META_KEY, WRITTEN_UP_BY_META_KEY, isKnownSession, isModelId } from "../types.js";
import {
  addDays,
  daysBetween,
  isCalendarDate,
  isDay,
  isoInstant,
  localDate,
  resolveZone,
  startOfLocalDay,
  utcDate,
} from "../time.js";
import type { Recurrence } from "../time.js";
import { checkFeelings } from "./feelings.js";
import type { AddFeelingsResult, FeelingInput, FeelingRow, FeelingSource } from "./feelings.js";
import { checkTraitsRepaired } from "./traits.js";
import type { TraitRepair } from "./traits.js";
import type { TraitInput, TraitRead, TraitRow, TraitSource } from "./traits.js";
import { PARTIAL_RETURN_SOURCES, USE_TIER_WEIGHT, creditReturn, creditUse, partialSourceOf, sal } from "../physics/index.js";
import type { CreditOutcome, ReturnOutcome, UseTier } from "../physics/index.js";
import type { Db, Hold, Statement, WalFold } from "./db.js";
import { BUSY_TIMEOUT_MS, foldWal, isLocked, wroteOn } from "./db.js";
export { dropTriggersAndViews, readImmutable } from "./db.js";
import { StoreError } from "./errors.js";
import { isObserver } from "../observer.js";
import { isReaderHostRow } from "../reader-note.js";
import type { Stance } from "../observer.js";
import {
  BIRTH_ROUTES,
  BUILD_LOG_PREFIX,
  CLAIMS_ERA_CUTOFF_KEY,
  CLAIMS_ERA_RECORDED_KEY,
  CONFIDENTIAL_RETIRED_IDS,
  CONFIDENTIAL_RETIRED_KEY,
  DEFAULT_RETENTION_DAYS,
  EVENTS_ROLLED_EVENT,
  SHORT_RETENTION_DAYS,
  SHORT_RETENTION_NAMES,
  OCCURRENCE_OF_META,
  EARLIER_OF_META,
  RECURRING_META,
  earlierHandoffOf,
  SCHEMA_VERSION,
  SUBJECT_KINDS,
  buildLogKeys,
  deterministicSubjectKind,
  olderFirst,
  openOperational,
  readIndexesMissing,
  buildReadIndexes as buildReadIndexesIn,
  parseBuildLog,
  rowToPhysics,
  rowTombstoned,
  runningBuild,
  settingsInForce,
  withBuild,
  CARD_TOMBSTONE_PREFIX,
} from "./operational.js";
import { NOT_CARD_FACT, PERSON_CARD_SWITCHES, idsOnCards, isCardFact } from "./card-fact.js";
import type { BuildLogLine } from "./operational.js";
import type {
  ContradictionRow,
  CoreEventRow,
  DreamAskRow,
  DreamChangeRow,
  DreamRow,
  EdgeRow,
  EventRow,
  FeelingPeak,
  GateSessionRow,
  BirthRoute,
  FolderProjectRow,
  MemoryRow,
  MigrationNote,
  ProspectiveRow,
  RecallTurnRow,
  ReflectionRow,
  RemovalRow,
  ReturnRow,
  SettleRow,
  SubjectKind,
  TagMergeRow,
  VersionRow,
  WakeDisplayRow,
} from "./operational.js";
import { grantOwnerOps } from "./owner-op-seam.js";
import { ERASED_TO_KEY, FILES_ASKED_KEY, FILES_OWED_KEY, FIRST_MARK_KEY, OLD_REFLECTION_WORDS_KEY, clearErasedCandidates, clearRedactedDetails, emptiedBefore, erasedSoFar } from "./reflection-words.js";
import { shownStore } from "./shown.js";
import { rollbackHeld } from "./rollback-hold.js";
import {
  DATABASE_FILE,
  LAYOUT,
  PRE_ROWS_READABLE_BY,
  assertLayoutClassified,
  assertSafeDataDir,
  chosenDir,
  dataDir,
  paths,
  preRowsLeftoversAreEmpty,
  preRowsMarkersIn,
} from "./paths.js";
import {
  folderOf,
  ID_PREFIX,
  assertIdWellFormed,
  bodyForStorage,
  hashText,
  parseMeta,
  serializeMeta,
} from "./prose.js";
import type { ProseDoc, ProseType } from "./prose.js";
import { quotedOnPage } from "./night-words.js";
import { PAGE_ROWS, pageTextWithout } from "./page-words.js";
import {
  DEFAULT_LENGTH_NORM,
  NEIGHBOURS_KEPT,
  writeNeighbours,
  decodeVector,
  deindexDoc,
  forgetAvgDocLen,
  forgetDoc,
  forgetNeighbours,
  markVectorsFollowWords,
  vectorsFollowWords,
  docFrequency,
  embeddingCount,
  indexDoc,
  indexTerms,
  indexedDocCount,
  nearest,
  nearestVectors,
  heldExits,
  cacheAhead,
  coverPostings,
  cacheVacuumDue,
  cacheVacuumState,
  vacuumCacheNow,
  recordCacheVacuum,
  recordCacheVacuumFailed,
  recordCacheVacuumTried,
  CACHE_VACUUM_MAX_BYTES,
  CACHE_VACUUM_TRIED_META_KEY,
  heldEmbedder,
  openCache,
  postingsCovered,
  searchRefusal,
  reconcileEmbedder,
  recordedEmbedder,
  resetCache,
  restemBatch,
  searchIndex,
  setEmbedding,
  termIndexReady,
  TERMS_CURSOR_META_KEY,
  TERMS_META_KEY,
  EMBEDDER_HELD_META_KEY,
  EMBEDDER_META_KEY,
  EMBEDDER_REBUILD_META_KEY,
} from "./cache.js";
import { STEMMER_VERSION } from "./stem.js";
import { Doing, bornDrafts, isCard } from "../sync/describe.js";
import { needsOf, wordsOf } from "../sync/kinds.js";
import type { Note } from "../sync/describe.js";
import { FROM_COMPUTER_META, settingTravels } from "../sync/defaults.js";
import { MADE_OF_KEPT, MADE_OF_ONLY_HERE, ONLY_HERE, hangsOnOnlyHere, madeFromAll, onlyHereFor } from "../sync/made-from.js";
import { handedTo } from "../sync/handed.js";
import { tidyHanded } from "../sync/note-handed.js";
import { NightWords, cutForQueue, cutQueued } from "../sync/night-words.js";
import { aboutHere } from "../sync/handlers/about.js";
import { recorderOver } from "../sync/record.js";
import { settlePage } from "../sync/page-copy-again.js";
import { introduce } from "../sync/starters.js";
import { SAYS_UNNAMED, saysUnnamed, waitingNow } from "../sync/waiting.js";
import type { Staying, Waiting } from "../sync/waiting.js";
import { FOLDERS_UNREAD, NO_ADDRESS, STATE, SyncTables, hasSynced, noteUnrecorded, readJson, syncOn } from "../sync/tables.js";
import type { UseMark } from "../sync/tables.js";
import type { ActionDraft, AnyAction, StrengthCarried, VersionAsWritten } from "../sync/types.js";
import { summarizeDay } from "../event-rollup.js";
import type { RollupRow, RolledDay } from "../event-rollup.js";
import type { CacheVacuumState, EmbedderIdentity, EmbedderVerdict, Hit, LengthNorm, VectorRefusal } from "./cache.js";
import {
  ABOUT_SETTERS,
  occurredOnOf,
  saidByOf,
  statusOf,
  carryAboutMark,
  carryWriteFacts,
  ABOUT_MARKS,
  aboutMarkOf,
} from "./marks.js";
import type { SaidBy, MemoryStatus, AboutMark, AboutSetter } from "./marks.js";
import { memoryWhere, notSourceCountSql } from "./shapes.js";
import type {
  Embedder,
  StoreEvent,
  StoreOptions,
  SchemaVersions,
  PutInput,
  EdgeInput,
  ProspectiveInput,
  GateRecordInput,
  PruneReport,
  EventInput,
  EventPruneReport,
  RankingRow,
  RemovalNote,
  RebuildOptions,
  RebuildReport,
  MemoryFilter,
  SubjectLinkVia,
  StoredMemory,
  DatedMemory,
  RecurringMemory,
  RecallRow,
  Tombstone,
  DreamShownRow,
  EventLogFilter,
  EventCount,
  EventLogCensus,
} from "./shapes.js";
import {
  indexTextOf,
  EMBED_FAILED_PREFIX,
  noVector,
  indexText,
  EMBED_SKIP_AFTER,
  notForEmbedding,
} from "./index-text.js";
import * as memoryReads from "./reads-memories.js";
import * as markReads from "./reads-marks.js";
import * as historyReads from "./reads-history.js";
import * as wave2 from "./wave2.js";
import * as tagReads from "./tag-reads.js";
import type { CardLink, TagUse, UnkindedCard, UntaggedMemory } from "./tag-reads.js";

/** A belief gains no return of any kind (lane C, physics §5.13): the refusal, its fields unchanged. */
/** The author's instant when one was given and is one, else now. */
function authoredOr(at: number | undefined, now: number): number {
  return at !== undefined && Number.isFinite(at) ? at : now;
}

function beliefReturnRefused(source: "dream" | "reflection"): ReturnOutcome {
  return {
    counted: false,
    reason: "a-belief",
    source,
    gap: 0,
    weight: 0,
    next: { returns: 0, returnDays: 0, firstReturnDay: null, lastReturnDay: null, lastDreamDay: null },
  };
}

/** The partial return sources (`physics#PARTIAL_RETURN_SOURCES`), quoted for an `IN (...)` list. Constants, never input. */
const PARTIAL_SOURCES_SQL = Object.keys(PARTIAL_RETURN_SOURCES)
  .map((source) => `'${source}'`)
  .join(", ");

// What moved to marks.ts, shapes.ts and index-text.ts (2026-10-11), re-exported so every import of the store still resolves.
export {
  SAID_BY,
  STATUSES,
  saidByOf,
  statusOf,
  occurredOnOf,
  ABOUT_MARKS,
  CORE_ABOUT_MARKS,
  IDENTITY_ABOUT_MARKS,
  IDENTITY_KINDS,
  PLAN_STATUSES,
  ABOUT_SETTERS,
  aboutMarkOf,
  inheritFrom,
  foldMarkFrom,
} from "./marks.js";
export type {
  SaidBy,
  MemoryStatus,
  WriteFacts,
  AboutMark,
  AboutSetter,
  InheritSource,
  Inherited,
} from "./marks.js";
export { recurrenceOfRow } from "./shapes.js";
export type {
  StoreEvent,
  Embedder,
  StoreOptions,
  PutInput,
  SubjectLinkVia,
  StoredMemory,
  DatedMemory,
  RecurringMemory,
  RecallRow,
  PruneReport,
  EventPruneReport,
  DreamShownRow,
  EventLogFilter,
  EventCount,
  EventLogCensus,
  RebuildReport,
  RebuildOptions,
  EdgeInput,
  ProspectiveInput,
  GateRecordInput,
  EventInput,
  SchemaVersions,
  RankingRow,
  Tombstone,
  RemovalNote,
  MemoryFilter,
} from "./shapes.js";
export { EMBED_FAILED_PREFIX, EMBED_SKIP_AFTER, indexTextOf, noVector } from "./index-text.js";
export { STEMMER_VERSION, stemTerm } from "./stem.js";

export * from "./errors.js";
export * from "../observer.js";
// A reader host's note about itself (CX2): re-exported so `sleep/`, which
// imports only types, physics and the store, can keep it out of the core.
export { isCounterpartIdentityRow, isReaderHostRow, isReaderSelfRow } from "../reader-note.js";
export * from "./paths.js";
export * from "./private.js";
export * from "./prose.js";
export * from "./render.js";
export * from "./feelings.js";
export * from "./traits.js";
export type { Db, Statement, WalFold } from "./db.js";
export type { WorkEventRow } from "./reads-memories.js";
export type {
  ContradictionRow,
  SettleRow,
  CoreEventRow,
  DreamAskRow,
  DreamChangeRow,
  DreamRow,
  ReflectionRow,
  ReturnRow,
  WakeDisplayRow,
  MemoryRow,
  MemoryTagRow,
  TagMergeRow,
  BeliefSupportRow,
  FolderProjectRow,
  RecallTurnRow,
  SubjectKind,
  BirthRoute,
  FeelingPeak,
  VersionRow,
  EdgeRow,
  EventRow,
  GateSessionRow,
  ProspectiveRow,
  RemovalRow,
  TombstoneRow,
  MigrationNote,
} from "./operational.js";
export {
  ROLLBACK_HOLD_DIR,
  ROLLBACK_HOLD_FILE,
  readRollbackHold,
  rollbackHeld,
  rollbackHoldPath,
  writeRollbackHold,
} from "./rollback-hold.js";
export type { RollbackHold } from "./rollback-hold.js";
export { normalizeTag } from "./wave2.js";
export type { CardLink, TagUse, UnkindedCard, UntaggedMemory } from "./tag-reads.js";
export type { CueEdgeRow, CueEdgeWrite, RecallTurnInput, SupportInput, SupportRead } from "./wave2.js";
export type { BuildLogLine, ChapterSummaryKind, SettingInForce } from "./operational.js";
export {
  PRE_MIGRATION_NAME_RE,
  PRE_MIGRATION_TAG,
  assertPreMigrationTarget,
  preMigrationDir,
  preMigrationName,
  preMigrationVersions,
  realpathDeep,
  vacuumInto,
} from "./pre-migration.js";
export {
  ADDED_COLUMNS,
  CREATED_TRIGGERS,
  DEFAULT_RETENTION_DAYS,
  EVENTS_ROLLED_EVENT,
  SHORT_RETENTION_DAYS,
  SHORT_RETENTION_NAMES,
  isPreRowsDatabase,
  OBSERVER_READ_FLOOR,
  pendingMigration,
  peekMeta,
  SCHEMA_VERSION,
  V8_UPGRADE_KEY,
  V9_UPGRADE_KEY,
  V10_UPGRADE_KEY,
  V11_UPGRADE_KEY,
  V12_UPGRADE_KEY,
  V13_UPGRADE_KEY,
  V14_UPGRADE_KEY,
  SUBJECT_KINDS,
  BIRTH_ROUTES,
  backfillSubjectKinds,
  birthKindSubjectKind,
  deterministicSubjectKind,
  retireConfidentialColumn,
  CLAIMS_ERA_CUTOFF_KEY,
  CLAIMS_ERA_RECORDED_KEY,
  CONFIDENTIAL_RETIRED_KEY,
  BUILD_LOG_PREFIX,
  BUILD_UNKNOWN,
  buildLogKeys,
  parseBuildLog,
  readBuildFrom,
  runningBuild,
  setRunningBuild,
  settingsInForce,
  setSettingsInForce,
  withBuild,
  CLAIMED_DEFAULT_SPELLED,
  ERA_WRITTEN_AT_META,
  backfillRecordedDays,
  datedHold,
  eraCarriedFrom,
  eraClaimOf,
  reachExempt,
  CHAPTER_SUMMARY_META,
  chapterSummaryKind,
  isChapterSummary,
  carriedPairId,
  refileFeelingsV11,
  refileStrayV10Cores,
  restoreFeelingsV10,
  olderFirst,
  rowToPhysics,
  rowTombstoned,
} from "./operational.js";
export {
  tokenize,
  indexTerms,
  lookupTerms,
  termIndexReady,
  TERMS_META_KEY,
  TERMS_CURSOR_META_KEY,
  cosine,
  CACHE_SCHEMA_VERSION,
  DEFAULT_LENGTH_NORM,
  backfillLengths,
  avgDocLen,
  convertVectorBatch,
  countNonFinite,
  decodeVector,
  encodeVector,
  vectorFormats,
  EMBEDDER_META_KEY,
  EMBEDDER_REBUILD_META_KEY,
  EMBEDDER_HELD_META_KEY,
  heldExits,
  heldEmbedder,
  identityTag,
  parseIdentityTag,
  recordedEmbedder,
  schemaAhead,
} from "./cache.js";
export type { EmbedderIdentity, EmbedderVerdict, RecordedEmbedder, VectorRefusal } from "./cache.js";
export type { ConvertBatchReport, Hit, LengthNorm, VectorFormatCensus } from "./cache.js";
// The seam's TYPES travel as one unit (cli/INTERFACE-GAPS §3). The chase itself
// does not: `chaseRemoved` is importable only from `owner-op-seam.js`, by the one
// directory the caller-universality test allows (§16 G1–G2).
export type {
  ChaseReport,
  OwnerRemovalOutcome,
  OwnerRemovalPort,
  OwnerRemovalRequest,
} from "./owner-op-seam.js";

/**
 * HOW OFTEN A REMINDER DATE COMES ROUND (2026-10-09, the owner's design, held
 * lightly): `daily`, `weekly`, `monthly` or `yearly` (`time.ts#RECURRENCES`),
 * anchored on the memory's `event_date`, in the memory's meta bag under this
 * key — beside `remind`, and for the same reason: NO SCHEMA BUMP, so a store
 * written with it opens in a build that never heard of it, which reads the
 * anchor as a one-off date already passed. Only a DAY repeats; on a month, a
 * range or a year the key is inert. `prospective/` is its reader.
 */
export { EARLIER_OF_META, OCCURRENCE_OF_META, RECURRING_META, earlierHandoffOf };

/**
 * THE DAY THIS STORE CAME INTO EXISTENCE — one meta row, written once.
 *
 * The finding (new-user findings #8, 2026-09-21): `doctor`'s Authorship line
 * reports a seven-day window and printed `2026-09-15→2026-09-21` on a store made
 * that morning — a week the store did not exist for. A reading that names a
 * window it could not have observed is the diagnostic telling its reader
 * something that is not so, which is the one thing a diagnostic may not do.
 *
 * Nothing in the store knew its own age. `livedDay` is the PHYSICS clock (the
 * worker advances it, and it is 0 on a store whose worker has never run),
 * `lastActiveDate` is empty until a boundary, and the meta table carried no date
 * at all. `store.started` exists but only `start-fresh` writes it.
 *
 * **Written only by the open that CREATED the file** (`fresh`, and never under
 * observer), and `INSERT OR IGNORE` on top of that, so a store that was already
 * there is never stamped with a day it did not begin on — the same rule
 * `install` keeps for `store.started`. A store made before this key existed
 * simply does not have it, and every reader must treat it as unknown rather than
 * as "today".
 */
export const STORE_CREATED_KEY = "store.created";

/**
 * HOW LONG A CHAT'S DELETE WAITS BEFORE THE ERASE (HD1, 2026-11-04; Mike's
 * yes, lightly held): 24 hours of WALL-CLOCK time, never lived days — the CLI
 * CONTRACT's rule for any cooling-off (a day away must still be a day of
 * second thoughts). Inside it the memory is hidden and `released` brings it
 * back; after it the owner-side sweep erases it (`sweepHeldRemovals`, `adapters/cli/`).
 */
export const REMOVAL_HOLD_MS = 24 * 60 * 60 * 1000;

/**
 * One memory's `removal_record` rows, grouped: true when its newest `held`
 * is newer than its newest `released` (HD1). Shared by every deny-list read so
 * the rule is written once.
 */
const HELD_HAVING =
  "COALESCE(MAX(CASE WHEN stage = 'held' THEN seq END), 0) > COALESCE(MAX(CASE WHEN stage IN ('released', 'restored') THEN seq END), 0)";

/** And taken dark since it was last brought back, if it ever was (`liftDenial`). */
const ERASED_HAVING =
  "COALESCE(MAX(CASE WHEN stage IN ('dark', 'chased', 'complete') THEN seq END), 0) > COALESCE(MAX(CASE WHEN stage = 'restored' THEN seq END), 0)";

/** What one `Store#vacuumCache` came to (L1 step 2, 2026-12-01). */
export interface CacheVacuumReport {
  /** `vacuumed`; `not-due` (today's is done, or too few rows moved); `cache-ahead`
   *  (a newer build's file, never rewritten here); `low-disk` (under twice the
   *  file free beside it or in the temporary directory); `too-large` (over
   *  `CACHE_VACUUM_MAX_BYTES`); `busy` (another writer held the lock; no wait);
   *  `failed` (anything else, named in `code`). The last three but `busy` count
   *  as a failed day. */
  readonly reason: "vacuumed" | "not-due" | "cache-ahead" | "low-disk" | "too-large" | "busy" | "failed";
  readonly ms: number;
  /** Embedding rows written since the last VACUUM, when read. */
  readonly drift?: number;
  readonly bytesBefore?: number;
  readonly bytesAfter?: number;
  /** The fold after it could not finish (a reader held the log); the next writer's close does. */
  readonly foldBusy?: boolean;
  /** False when the VACUUM landed and its mark did not: the next run does it again. */
  readonly marked?: boolean;
  readonly code?: string;
}

/** Box 2 `meta`: ids whose index write found box 3 locked, for the worker (`Store#reindexPending`). A JSON array. */
export const INDEX_PENDING_META_KEY = "cacheIndexPending";
/**
 * THE INDEX IS OWED AN ERASE, said in box 2 `meta` for all of them together, by a value no two writes share: since when,
 * and a random tail (`indexOwedSince`). Written as an erase begins (`Store#noteRows`) and again in the very write that
 * blanks a row (`chaseRemoved`). Found already there, the whole index is rebuilt. It goes only when it still says what it
 * said before the rows were read for the index (`Store#reindexSince`): a row blanked since then has changed it, whoever
 * blanked it, and whoever finishes first.
 */
export const ERASING_META_KEY = "cacheErasing";
/** In both files: the last write, with sync on, that the index was part of (`Store#together`). */
const LAST_DOOR_KEY = "index.lastDoor";
export { FILES_OWED_KEY };
/** Since when the index has been owed an erase; null when it isn't. 0: owed, and nothing says since when. */
export function indexOwedSince(store: Pick<Store, "getMeta">): number | null {
  const v = store.getMeta(ERASING_META_KEY);
  return v === undefined ? null : Number.parseInt(v, 10) || 0;
}

/** Work in pieces: whoever runs it may let others go first at each `yield`. */
export type Steps<T> = Generator<void, T>;
/** All of it, now. */
export function drain<T>(steps: Steps<T>): T {
  for (;;) {
    const step = steps.next();
    if (step.done === true) return step.value;
  }
}
/** About how long one piece of an erase's work on the index takes, in ms. On a server everybody waits that long. */
const PIECE_MS = 25;
/** How long a save waits for an index somebody else is writing (`Store#hardlyWaiting`). */
const INDEX_WAIT_MS = 500;
/** What it then left is tried again by the same process after so long, and after longer each time, up to a minute. */
const INDEX_AGAIN_MS = 1_000;
const INDEX_AGAIN_MOST_MS = 60_000;
/** At most so many at once: whoever runs this keeps others waiting. The rest at the next try. */
const INDEX_AGAIN_IDS = 20;

/** Says when a piece has lasted long enough, and begins the next. */
function pieces(ms: number): () => boolean {
  let from = performance.now();
  return () => {
    const now = performance.now();
    if (now - from < ms) return false;
    from = now;
    return true;
  };
}

/** `Store#noteRows`. */
export interface EraseMark {
  readonly whole: boolean;
  readonly rows: ReadonlyMap<string, string>;
  /** What the note said then (`ERASING_META_KEY`). */
  readonly owed: string;
}
interface Reindexed {
  readonly rebuilt: boolean;
  readonly removed: number;
  readonly reindexed: number;
}
/** At most this many wait; beyond it the oldest fall to the vector backfill (and a rebuild for their words). */
const INDEX_PENDING_MAX = 1000;

function parsePending(value: string | undefined): string[] {
  if (value === undefined) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function withPending(list: readonly string[], id: string): string[] {
  const next = list.filter((x) => x !== id);
  next.push(id);
  return next.slice(-INDEX_PENDING_MAX);
}

/** A thrown error's SQLite code (or name), for a skip's row. */
function errorCode(err: unknown): string {
  const code = (err as { code?: unknown } | null | undefined)?.code;
  if (typeof code === "string") return code;
  return err instanceof Error ? err.name : "UNKNOWN";
}

/** A file's size in bytes, or null when it cannot be read. */
function fileSize(path: string): number | null {
  try {
    return statSync(path).size;
  } catch {
    return null;
  }
}

/**
 * "SAME AS" LINKS (S2, 2026-12-20): two memories that tell one thing, both
 * kept, each pointing at the other. Stored in v13's `derivations` table, which
 * was pre-provisioned with a free-text `how` and that nothing wrote: no DDL,
 * no store-format bump. `child` is the later (the relay), `parent` the earlier
 * (the original); read both ways. The owner's removal already deletes a
 * removed memory's rows on either side (`owner-op-seam.ts`).
 */
export const SAME_LINK_HOW = { relay: "same:relay", night: "same:night" } as const;
export type SameLinkVia = keyof typeof SAME_LINK_HOW;
/** One "same as" link as read from one side: the other memory, and what laid it. */
export interface SameLink {
  readonly other: string;
  readonly via: SameLinkVia;
}

export const WRITE_METHODS = [
  "put",
  "putMany",
  "revise",
  // 2026-10-15: the journal's append, which keeps no version (§5 G5's deviation).
  "appendBody",
  "supersede",
  "archive",
  "updatePhysics",
  "reinforce",
  "setBand",
  "carryInto",
  "carryCraftBorn",
  "link",
  "linkMany",
  "setProspective",
  "addFeelings",
  "addTraits",
  "advanceClock",
  "setMeta",
  "setMetaMany",
  "updateMeta",
  "setGateRecords",
  "pruneGateSessions",
  "rewriteGateValues",
  "appendEvent",
  "pruneEvents",
  // FD1 step 2: the per-turn table's sweep, beside the log's.
  "pruneRecallTurns",
  "setRanking",
  "pruneSupersededVersions",
  "appendRemovalRecord",
  "liftDenial",
  "rebuildCache",
  "noteRows",
  "reindexSince",
  "pruneDeadIndex",
  // v7 cache (2026-10-19, an experiment): the worker's re-stem of the word index.
  "restemIndex",
  // The worker's covering index on the word index (LT1, 2026-10-30).
  "coverPostingsIndex",
  // L1 step 2 (2026-12-01): the worker's read indexes on box 2, and its cache VACUUM.
  "buildReadIndexes",
  "vacuumCache",
  "reindexPending",
  "embedOne",
  // v8 (2026-09-26, dreaming + consolidation).
  "replayReturn",
  "recordHintDisplay",
  "supersedeInto",
  "restoreSuperseded",
  "restoreEdge",
  // 2026-09-28 (association build 1): the flush sweeps edge rows that carry nothing.
  "sweepEdges",
  // 2026-10-11 (Group 4): rows with an endpoint archived for good.
  "sweepArchivedEdges",
  "retractFeelings",
  "retractDreamReturns",
  "retractDreamNominations",
  "appendCoreEvent",
  "openDream",
  "updateDream",
  "recordDreamChange",
  "markDreamChangeUndone",
  "setDreamAsk",
  // 2026-09-28 (the nightly run): start a left-behind run again.
  "reclaimDreamAsk",
  // v9 (2026-09-27, reflection + core by meaning).
  "reflectReturn",
  "setAbout",
  "openReflection",
  "updateReflection",
  // v10 (2026-09-29, contradictions).
  "flagContradiction",
  "markContradictionRaised",
  "withdrawContradiction",
  "settleContradiction",
  "undoContradictionSettle",
  // 2026-10-11 (Group 2): the slot detector's proposal, its withdrawal and that undo.
  "proposeContradiction",
  "withdrawProposal",
  "reinstateProposal",
  // v12 (2026-10-03): a card's birth and the backfill link what names it.
  "linkSubjects",
  // v13 (2026-10-10, the turn-down): derived bookkeeping and box 3.
  "dropRanking",
  "setNextChangeDays",
  "clearNextChangeDays",
  // 2026-10-19 (the feedback loop): a derived note in box 3 (recall's habituation).
  "setCacheNote",
  // 2026-10-21 (the card twins): a put whose precondition is asked under the write lock.
  "putUnless",
  // 2026-12-26 (a handoff written again): the words it replaces, kept as their own entry.
  "reviseKeeping",
  // v14 (2026-10-21, wave 2's one bump): pre-provisioned, no caller yet.
  "tagMemory",
  "untagMemory",
  "dropTakenOver",
  "recordTagMerge",
  "undoTagMerge",
  "setSubjectKind",
  "ensureSelfSubject",
  "setBeliefFields",
  "fileSupport",
  "unfileSupport",
  "setFolderProject",
  "clearFolderProject",
  "recordRecallTurn",
  // v15 (2026-10-24, R3 cue learning): the cue flush's writes and sweep, and a gate kind's own lifetime.
  "writeCueEdges",
  "sweepCueEdges",
  "dropGateRecords",
  // S2 (2026-12-20): a "same as" link, in v13's pre-provisioned `derivations` table (no DDL).
  "linkSame",
  // v16 (2027-01-01, sync): a door's writes with their actions, sync's own steps, and a dated use mark.
  "withAction",
  "syncStep",
  "creditMark",
  // What the first merge sends with a memory, and a correction that lost to a later one.
  "adoptHistory",
  "keepVersion",
  "clearOldReflectionWords",
  "inOneWrite",
] as const;

export type WriteMethod = (typeof WRITE_METHODS)[number];

/**
 * THE READ HALF OF `Store`, as a type (dashboard INTERFACE-GAPS §4) — so code
 * that only observes can be typed against it and "an instrument cannot reach a
 * write method" is a compile error rather than a source scan.
 *
 * Defined by SUBTRACTION from `WRITE_METHODS`, not by listing the reads: the
 * totality test holds that list equal to the set of sites that enter `mutate`,
 * so a write method added tomorrow drops out of this type the day it is
 * listed, and a read added tomorrow appears in it with no edit here.
 *
 * Two more are left out though neither is a durable write, because neither is
 * a reader's to call: `close()` ends a handle the reader does not own (and on a
 * writable handle it folds the write-ahead log — see `close`), and
 * `guardWrites()` installs or REMOVES the guard a composition root put on the
 * handle. `Omit` over a class keeps only its public members, and a `Store` is
 * assignable to this type, so a real handle passes wherever one is asked for.
 *
 * A type, not a wrapper: it narrows what a caller can NAME, and a cast gets
 * round it. The stance (`observer: true`) is still what the seam refuses on.
 */
export type ReadOnlyStore = Omit<Store, WriteMethod | "close" | "guardWrites" | "findSubjectsWith">;
const EVENT_RING = 500;

/**
 * The write sites whose change somebody on another computer would miss
 * (2027-01-01): where an older build's write on a synced store leaves its mark
 * (`core/sync/tables.ts#noteUnrecorded`). Not the librarian's, and not the
 * bookkeeping's: those never travel.
 */
const SYNCED_SITES: ReadonlySet<WriteMethod> = new Set<WriteMethod>([
  "put", "putUnless", "putMany", "revise", "reviseKeeping", "appendBody", "supersede", "supersedeInto", "restoreSuperseded", "reinforce",
  "setProspective", "addFeelings", "addTraits", "setAbout", "tagMemory", "untagMemory", "recordTagMerge", "undoTagMerge", "linkSame",
  "flagContradiction", "proposeContradiction", "settleContradiction", "undoContradictionSettle", "appendRemovalRecord",
  "openDream", "updateDream", "openReflection", "updateReflection", "setSubjectKind", "setBeliefFields", "fileSupport", "unfileSupport",
  "setFolderProject", "clearFolderProject",
]);

/**
 * The DURABLE row an open writes when the identity check changed something
 * (a reset, a new hold, an adoption, a released hold). Box 2's event log, so
 * doctor and tomorrow can read what the open did to box 3's vectors.
 */
export const EMBEDDER_RECONCILED_EVENT = "store.embedder.reconciled";

/** The durable row an open writes after it migrated the schema: from, to, and the copy. */
export const STORE_MIGRATED_EVENT = "store.migrated";

/** The ring event an at-open tightening leaves (R1, `private.ts`): how many
 *  paths lost their group and other bits, and the ones the filesystem kept. */
export const STORE_TIGHTENED_EVENT = "store.modes.tightened";

/**
 * The durable row a writable open leaves when it found the word index EMPTY
 * beside live rows and rebuilt it (EX1, 2026-11-04): how many rows it indexed.
 * `doctor` reads it; the open never fails for want of it.
 */
export const INDEX_REBUILT_AT_OPEN_EVENT = "store.index.rebuilt-at-open";

/** Box 3's note that a rebuild found every live row tokenless: the live count it saw (EX1). */
const INDEX_TOKENLESS_META_KEY = "index.tokenlessLive";

/** How many of the newest indexed ids the at-open check looks up (EX1). */
const INDEX_SAMPLE = 8;

/** Rows per box-3 transaction in the at-open inline refill. CAL. */
const REFILL_BATCH = 500;
/**
 * Wall budget for the at-open inline refill, checked between batches. CAL:
 * measured 2026-09-23 (store NOTES) — a static table refills ~a thousand
 * memories in well under this, and the worker's backfill finishes a larger
 * store at the next boundary.
 */
const REFILL_BUDGET_MS = 1500;

/** An `EmbedderVerdict` as telemetry: tags and counts, never text. */
function verdictData(v: EmbedderVerdict): Record<string, string | number | boolean | null> {
  switch (v.kind) {
    case "none":
      return { kind: v.kind };
    case "tagged":
      return { kind: v.kind, tag: v.tag, adopted: v.adopted };
    case "reset":
      return { kind: v.kind, from: v.from, to: v.to, dropped: v.dropped };
    case "held":
      return { kind: v.kind, recorded: v.recorded, configured: v.configured, rows: v.rows };
    case "match":
      return v.released === true ? { kind: v.kind, tag: v.tag, released: true } : { kind: v.kind, tag: v.tag };
    case "cache-ahead":
      return { kind: v.kind, found: v.found, expected: v.expected };
    case "deferred":
      return { kind: v.kind, reason: v.reason };
  }
}

/**
 * The lived day a skill was first learned, carried across its revisions
 * (`Store#carryCraftBorn`); `self/work.ts` reads it for craft's start.
 */
export const CRAFT_BORN_META = "craftBornDay";

export class Store {
  readonly dir: string;
  readonly observer: boolean;
  readonly retentionDays: number;
  private readonly ops: Db;
  private readonly cache: Db;
  private readonly embed: Embedder | undefined;
  /** `StoreOptions.indexLater`. */
  private readonly indexLater: boolean;
  /**
   * The embedder's word weights (`Embedder.wordNorm`), kept apart from `embed`
   * because the open may switch the VECTOR channel off (held, ahead) and the
   * table's word weights are still the table's (2026-10-19, an experiment).
   */
  private readonly wordNormFn: ((word: string) => number | null) | undefined;
  /**
   * The identity this handle writes and ranks under — `opts.embed.identity`,
   * never under observer. Kept past open because the at-open check is not
   * enough for a handle that lives all session (re-review MAJOR A): every
   * vector write and every ranking re-reads the file's claim against it.
   */
  private readonly identity: EmbedderIdentity | undefined;
  /**
   * What the at-open identity check found (cache v5). `none` when this process
   * configured no identified embedder. `held` means box 3 holds another paid
   * model's vectors and this handle neither writes vectors nor ranks against
   * them until the owner confirms the drop. `cache-ahead` means box 3 was
   * written by a newer build: the same two refusals, and the version is left
   * as found.
   */
  readonly embedderVerdict: EmbedderVerdict;
  /** The migration this open ran, and the copy taken before it; null when none. */
  readonly migration: MigrationNote | null;
  /** Did this open create the store's file? Two processes opening a new store at once can both say yes. */
  readonly created: boolean;
  /** The provenance clock (§I7). The ONE `Date.now` in this file is its default. */
  private readonly nowFn: () => number;
  /** The configured zone, as given; `zone()` resolves it per call. */
  private readonly configuredZone: string | undefined;
  private readonly onEvent: ((e: StoreEvent) => void) | undefined;
  private readonly ring: StoreEvent[] = [];

  /** Settings read as unset here: person cards' two switches, on a host with no cards (`StoreOptions.personCards`). */
  private readonly unread: ReadonlySet<string>;

  /**
   * This opener's host has no person cards at all (`StoreOptions.personCards: "off"`), which is not the same as a store
   * whose person switched them off: there they exist and the words for them make sense. What speaks to a model asks
   * this before saying "card" (2026-12-31).
   */
  readonly noCardsHere: boolean;

  private constructor(opts: StoreOptions) {
    // The guard runs on EVERY path, explicit or defaulted — an explicit `dir`
    // reaching mkdirSync unchecked is how a test once deposited a skeleton
    // inside the live v1 store (found by the caller-universality build, fixed
    // at this root the same day).
    this.dir = chosenDir(opts);
    this.observer = isObserver(opts);
    this.retentionDays = opts.retentionDays ?? DEFAULT_RETENTION_DAYS;
    this.noCardsHere = opts.personCards === "off";
    this.unread = new Set(this.noCardsHere ? PERSON_CARD_SWITCHES : []);
    this.embed = opts.embed;
    this.indexLater = opts.indexLater === true;
    this.wordNormFn = opts.embed?.wordNorm;
    this.nowFn = opts.now ?? Date.now;
    this.configuredZone = opts.timeZone;
    this.onEvent = opts.onEvent;

    // ── THE PRE-ROWS REFUSAL, AND IT IS THE FIRST THING THAT HAPPENS ───────
    //
    // Before `fresh`, before the first `mkdirSync`, before `openOperational`,
    // before `assertLayout` — because every one of those writes something, and
    // the whole promise of this refusal is that a store written by an older
    // floor is left BYTE-IDENTICAL by an attempt to open it.
    //
    // The hazard it closes is the one thing in this rebuild that could destroy
    // the owner's live memory. `openOperational` migrates any store below
    // `SCHEMA_VERSION`; a v5 store reaching it would get `body` NULL on every
    // row while its words sat in ~16,000 markdown files this build cannot see,
    // and it would then be stamped v6 — unreadable by the build that CAN read
    // it. There is no migration and there is not going to be one (owner ruling
    // 6): the cut-over carries nothing and he starts as a new user.
    //
    // ORDER MATTERS TWICE OVER. `assertLayout()` would also refuse a v5 store,
    // on the unclassified `prose/` — but only after the database had been
    // opened and a blank `counterparts.sqlite` minted beside the old one, and a
    // refusal that names the layout instead of the floor is the wrong sentence
    // for somebody looking at three weeks of memory.
    //
    // It reads FILENAMES, never the old database (`preRowsMarkersIn`): since F1
    // the live store is in WAL, so an open-and-close to read its schema version
    // could checkpoint and remove its `-wal` — moving the bytes of the store
    // this exists to leave alone. `openOperational` carries the SECOND lock,
    // for a v5 database wearing the v6 name, where the file is already open and
    // that argument no longer applies.
    const preRows = preRowsMarkersIn(this.dir);
    if (preRows.length > 0) {
      throw new StoreError("STORE_PRE_ROWS", {
        dir: this.dir,
        // ALL of them, not the first: a refusal that named only
        // `operational.sqlite` never mentioned the 16,000 files under `prose/`,
        // which is the part the owner would want named.
        found: preRows.join(", "),
        expected: SCHEMA_VERSION,
        ...preRowsRemedy(this.dir, preRows),
      });
    }

    // A ROLLBACK'S HOLD, SECOND, for the first one's reason: nothing below may
    // run on a store `counterparts rollback` took back to an older schema. A
    // writer would upgrade it again, and an observer would build this build's
    // cache beside it, which the older build then refuses (`rollback-hold.ts`).
    if (opts.releaseRollbackHold !== true) {
      const hold = rollbackHeld(this.dir);
      if (hold !== null) {
        const h = hold === "unreadable" ? null : hold;
        // No database under the hold: the rollback stopped before its copy
        // went in. The older version is NOT the way on there (it has no hold
        // to read, and would start a blank store); `--undo` is.
        const halfway = !existsSync(join(this.dir, DATABASE_FILE));
        throw new StoreError("STORE_ROLLED_BACK", {
          dir: this.dir,
          from: h?.from ?? null,
          to: h?.to ?? null,
          at: h === null ? null : isoInstant(h.at),
          snapshot: h?.snapshot ?? null,
          aside: h?.aside ?? null,
          halfway,
          remedy: halfway
            ? "A rollback of this store stopped before its copy went in, so there is no database here and the " +
              `newer store is set aside${h === null ? "" : ` in ${h.aside}`}. Run counterparts rollback --dir ${this.dir} --undo ` +
              "to put it back. Don't install the older version first: it would start a blank store here."
            : `This store was rolled back${h === null ? "" : ` to schema v${h.to}`} with counterparts rollback, ` +
              "so this build leaves it alone: install the version you went back to, or run " +
              `counterparts rollback --dir ${this.dir} --upgrade-again to upgrade it again ` +
              "(or --undo to put the newer store back).",
        });
      }
    }

    // AN INSTRUMENT WRITES NOTHING AT OPEN when there is a store to read.
    //
    // The old constructor ran the DDL and four meta upserts on every open,
    // whatever the stance — and a write at open takes SQLite's write lock, which
    // is how a live `counterparts backup` threw "database is locked" while a
    // session held an open transaction (live-verify 2026-08-25; CLI CONTRACT §5
    // G8 says a backup never throws). An up-to-date store now opens clean, and a
    // store that is a schema BEHIND refuses under observer by name rather than
    // migrating itself out from under the process that owns it.
    //
    // An ABSENT store refuses under observer too (cli INTERFACE-GAPS §7, closed
    // 2026-08-26). There is no lock to contend for there — but "an instrument
    // that MINTS a data dir by looking at one is a wart" (`statusCommand`), and
    // a stood-down hook with an unreadable config was exactly the caller that
    // would quietly deposit a skeleton store on a machine that had none. Same
    // named refusal as the schema-behind case: to a reader, "not created yet"
    // and "not migrated yet" are one condition — nothing here to read.
    const fresh = !existsSync(paths.operational(this.dir));
    this.created = fresh;
    if (this.observer && fresh) {
      throw new StoreError("STORE_UNINITIALIZED", {
        path: paths.operational(this.dir),
        expected: SCHEMA_VERSION,
      });
    }
    // ONE DIRECTORY, either way: box 3's. `prose/`, `versions/` and `tmp/` went
    // with the floor — the canonical box is a single file SQLite makes itself,
    // and there is nothing left to stage. Box 3's container is made even under
    // observer, and only because it is DECLARED rebuildable: an instrument
    // needs somewhere to open the cache, and materializing the cache's own
    // directory changes no canonical state and takes no canonical lock.
    mkdirPrivate(paths.cacheDir(this.dir));
    let migration = null as MigrationNote | null;
    this.ops = openOperational(paths.operational(this.dir), {
      initialize: !this.observer,
      // For the v7 migration's clamp of `lastActiveDate` (review S1).
      localToday: localDate(this.nowFn(), resolveZone(this.configuredZone)),
      retentionDays: this.retentionDays,
      ...(opts.walPages === undefined ? {} : { walPages: opts.walPages }),
      ...(opts.snapshotsDir === undefined ? {} : { snapshotsDir: opts.snapshotsDir }),
      ...(opts.releaseRollbackHold === true ? { freshMigrationCopy: true } : {}),
      onMigrated: (note) => {
        migration = note;
      },
    });
    this.migration = migration;
    this.cache = openCache(paths.cache(this.dir));
    // THE AT-OPEN IDENTITY CHECK (cache v5, roadmap C1). Once per open, never
    // per call, and never under observer: an instrument has no embedder, and
    // "a recorded identity with no configured embedder" keeps the rows as they
    // are.
    //
    // A cache from a NEWER build is checked first and wins over everything:
    // no reconcile (it could drop rows or write a tag), no vectors written, no
    // ranking — whatever this process configured. Named, never silent.
    //
    // A HOLD IS THE FILE'S, NOT THE HANDLE'S (review of #190, MAJOR 1): a
    // handle with no identity — the MCP server's, the dashboard's, the
    // console's — reads the durable marker and refuses to rank exactly as the
    // handle that wrote it does. Either way a held or ahead handle has its
    // embedder withdrawn, so no vector is written beside another model's.
    const identity = this.observer ? undefined : opts.embed?.identity;
    this.identity = identity;
    const ahead = cacheAhead(this.cache);
    const held = ahead === null && identity === undefined ? heldEmbedder(this.cache) : null;
    // A DECISION that lost box 3's write lock past the busy timeout costs the
    // tag for this open, never the open (re-review NIT 1): `deferred`, the
    // embedder withdrawn, and the next open decides again.
    const reconcile = (id: EmbedderIdentity): EmbedderVerdict => {
      try {
        return reconcileEmbedder(this.cache, id);
      } catch (err) {
        if (!isLocked(err)) throw err;
        return { kind: "deferred", reason: "locked" };
      }
    };
    this.embedderVerdict =
      ahead !== null
        ? { kind: "cache-ahead", found: ahead.found, expected: ahead.expected }
        : identity !== undefined
          ? reconcile(identity)
          : held !== null
            ? {
                kind: "held",
                recorded: recordedEmbedder(this.cache)?.tag ?? null,
                configured: held,
                rows: embeddingCount(this.cache),
                fresh: false,
              }
            : { kind: "none" };
    if (
      this.embedderVerdict.kind === "held" ||
      this.embedderVerdict.kind === "cache-ahead" ||
      this.embedderVerdict.kind === "deferred"
    ) {
      this.embed = undefined;
    }
    if (this.embedderVerdict.kind === "cache-ahead") {
      this.emit("cache.schema.ahead", undefined, verdictData(this.embedderVerdict));
    } else if (this.embedderVerdict.kind !== "none" && this.embedderVerdict.kind !== "match") {
      this.emit("cache.embedder.reconciled", undefined, verdictData(this.embedderVerdict));
    }
    // THE DAY THIS STORE BEGAN (`STORE_CREATED_KEY`, new-user finding 8). Only
    // the open that CREATED the file writes it, and `OR IGNORE` on top of that:
    // a store that was already here must never be stamped with a day it did not
    // begin on. Under observer nothing is written at all — an instrument that
    // minted this row would be writing at open, which is the rule two comments
    // up. The provenance clock, so a seeded test dates it as it dates everything
    // else.
    if (fresh && !this.observer) {
      this.ops.run(
        "INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)",
        STORE_CREATED_KEY,
        // The person's day (2026-09-25); a store made before this carries UTC.
        this.today(),
      );
    }
    // THE OLD-CLAIMS ERA's cutoff (2026-10-10, `operational.ts#CLAIMS_ERA_CUTOFF_KEY`),
    // recorded ONCE, at the first writable open by a build that knows it: on a
    // v12 store that is this same open, the one that just migrated it to v13;
    // on a store already at v13, its next open; on a new store, its birth.
    // Read first, written only when absent — a write at every open would take
    // the write lock (the "database is locked" scar above). Keyed on the
    // RECORDED marker, so a switch turned off stays off. A lost lock costs the
    // record for this open, never the open: the next writable open records it.
    if (!this.observer) {
      try {
        const recorded = this.ops.get<{ value: string }>("SELECT value FROM meta WHERE key = ?", CLAIMS_ERA_RECORDED_KEY);
        if (recorded === undefined) {
          const at = String(this.nowFn());
          this.ops.transaction(() => {
            // Asked again under the write lock (review of #377): another opener
            // may have recorded it since the read above, and an owner may have
            // turned it off since — a second insert would switch it back on.
            if (this.ops.get("SELECT 1 FROM meta WHERE key = ?", CLAIMS_ERA_RECORDED_KEY) !== undefined) return;
            this.ops.run("INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)", CLAIMS_ERA_RECORDED_KEY, at);
            this.ops.run("INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)", CLAIMS_ERA_CUTOFF_KEY, at);
          });
        }
      } catch (err) {
        if (!isLocked(err)) throw err;
      }
    }
    // THE CONFIDENTIAL MARK'S RETIREMENT (2026-10-21, `CONFIDENTIAL_RETIRED_KEY`),
    // counted ONCE at the first writable open by this build, as the claims era
    // above is recorded: read first, written only when absent, asked again
    // under the write lock. A lost lock costs the record for this open, never
    // the open. Since v14 the column is gone: the upgrade that dropped it
    // counted it first (`operational.ts#retireConfidentialColumn`), so the row
    // is already here on an upgraded store; a store born at v14 has nothing
    // to count and records 0, as a store born at v13 did.
    if (!this.observer) {
      try {
        if (this.ops.get("SELECT 1 FROM meta WHERE key = ?", CONFIDENTIAL_RETIRED_KEY) === undefined) {
          this.ops.transaction(() => {
            if (this.ops.get("SELECT 1 FROM meta WHERE key = ?", CONFIDENTIAL_RETIRED_KEY) !== undefined) return;
            const live = "confidential = 1 AND archived = 0 AND superseded_by IS NULL";
            const column = this.hasColumn("memories", "confidential");
            const count = column ? (this.ops.get<{ n: number }>(`SELECT COUNT(*) AS n FROM memories WHERE ${live}`)?.n ?? 0) : 0;
            const ids =
              count === 0
                ? []
                : this.ops
                    .all<{ id: string }>(`SELECT id FROM memories WHERE ${live} ORDER BY id LIMIT ?`, CONFIDENTIAL_RETIRED_IDS)
                    .map((r) => r.id);
            const record = { count, ids, at: this.nowFn(), day: this.today() };
            this.ops.run("INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)", CONFIDENTIAL_RETIRED_KEY, JSON.stringify(record));
          });
        }
      } catch (err) {
        if (!isLocked(err)) throw err;
      }
    }
    // THE BUILD LOG (2026-10-22, `operational.ts#BUILD_LOG_PREFIX`): the
    // first writable open by a build this store has not seen records the
    // lived day it arrived and the settings it ran with — once per build,
    // never rewritten. Read first, written only when absent, asked again
    // under the write lock, as the claims era above. A lost lock costs the
    // record for this open, never the open: the next writable open records it.
    if (!this.observer) {
      try {
        const keys = buildLogKeys(runningBuild());
        if (this.ops.get("SELECT 1 FROM meta WHERE key = ?", keys.since) === undefined) {
          this.ops.transaction(() => {
            if (this.ops.get("SELECT 1 FROM meta WHERE key = ?", keys.since) !== undefined) return;
            this.ops.run("INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)", keys.since, String(this.livedDay()));
            this.ops.run("INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)", keys.settings, JSON.stringify(settingsInForce()));
          });
        }
      } catch (err) {
        if (!isLocked(err)) throw err;
      }
    }
    // The owner-op capability. Handed to the seam module, never to a caller:
    // holding a Store gives you no way to destroy anything, and `ownerMutate`
    // routes the chase through the same stance check every write crosses.
    grantOwnerOps(this, {
      dir: this.dir,
      ownerMutate: (site, fn) => {
        this.assertWritable(site);
        return this.ops.transaction(() => fn(this.ops));
      },
      read: (fn) => fn(this.ops),
      over: () => pieces(this.pieceMs),
      oweIndex: () => this.setMeta(ERASING_META_KEY, this.owedNow()),
      rawRow: (id) => this.row(id),
      isDenied: (id) => this.isDenied(id),
      // The narrowest possible route to box 3, and the LEXICAL half only: it
      // rewrites `doc_tokens` / `doc_lens` for one id from that id's own prose,
      // and leaves the `embeddings` row exactly where it is (`indexDoc` writes a
      // vector only when it is HANDED one, and it is not handed one here). A
      // restore must never make a paid embedding call, and it must never drop a
      // vector it cannot recompute.
      //
      // It exists because `archive()` is on its way to DEINDEXING (PR #64,
      // `overnight/df-live-rows`, counts document frequency over live rows by
      // removing archived rows from the index). Without this, whichever of the
      // two lands second leaves `unarchiveMerged` restoring a row that is live,
      // listed in `beliefs(entity)`, and invisible to lexical recall — with no
      // cheap repair, since a cache rebuild without an embedder drops every
      // vector on the store. Harmless on a master where `archive()` still
      // leaves the index alone: re-indexing an already-indexed row from its own
      // prose is a write of the same rows.
      reindexLexical: (id) => {
        const row = this.row(id);
        if (row === undefined || this.indexLater) return;
        indexDoc(this.cache, id, indexTextOf(row.title, row.body));
      },
    });
    this.assertLayout();
    this.afterReconcile(identity);
    // AN EMPTY WORD INDEX BESIDE LIVE ROWS IS REBUILT HERE (EX1, 2026-11-04):
    // a hosted "Download my memory" file, or any `counterparts.sqlite` put in
    // place by hand, arrives with no `cache/`, and until now only
    // `verify --rebuild` filled one. Every writable door crosses this line.
    if (!this.observer && !this.indexLater) this.reindexIfEmpty();
    if (migration !== null) this.noteMigration(migration);
    // PRIVATE TO ITS USER (R1, `private.ts`): a store an older build left
    // readable by others is tightened the first time a writer opens it. Two
    // stats when it is already tight, no write at open either way, and a chmod
    // the filesystem refuses is a line in the ring, never a refusal.
    if (!this.observer && process.platform !== "win32") this.tightenIfOpen(opts);
  }

  /** Live rows, the denominator both checks below read; and a wake's, for how much a render would cost. One COUNT. */
  liveRowCount(): number {
    return this.ops.get<{ n: number }>("SELECT COUNT(*) AS n FROM memories WHERE archived = 0 AND superseded_by IS NULL")?.n ?? 0;
  }

  /**
   * TRUE when the word index (box 3's `doc_lens`) holds nothing while the
   * store has live rows that would give it entries: observer-safe, two COUNTs
   * and a `cache_meta` read. The shape of a store file moved in without its
   * cache (a hosted export opened locally, EX1), which answers "Nothing found"
   * to every question until the index is rebuilt. A store whose live rows
   * give no index entry at all (every one in a script the tokenizer keeps
   * nothing of) is not empty in that sense: a writable open that rebuilt and
   * still found nothing stamps the count it saw (`INDEX_TOKENLESS_META_KEY`),
   * and the same count reads as settled.
   */
  wordIndexEmpty(): boolean {
    if (indexedDocCount(this.cache) > 0) return false;
    const live = this.liveRowCount();
    if (live === 0) return false;
    const stamped = this.cache.get<{ value: string }>("SELECT value FROM cache_meta WHERE key = ?", INDEX_TOKENLESS_META_KEY)?.value;
    return stamped !== String(live);
  }

  /**
   * A WORD INDEX THAT BELONGS TO ANOTHER FILE (EX1 review): a store file put
   * in place of another inside the same folder keeps the old `cache/`, whose
   * index is full of the old store's ids. Nothing was empty, so nothing
   * rebuilt, and every question answered from the wrong memory. The check: the
   * newest indexed ids (`doc_lens` by rowid, so the last written; at most
   * `INDEX_SAMPLE` primary-key reads) are looked up among this file's rows,
   * and the index is the other file's when NONE of them is here. Cheapest
   * honest test, and why: no store id exists to compare (a hosted download
   * carries none, and adding one would be a format change for this); a count
   * comparison can't tell two stores of the same size apart; and a sample
   * that must miss entirely won't fire on one stray row an older build left
   * indexed. It catches an OLDER copy of the same store put back over a newer
   * cache only when at least `INDEX_SAMPLE` rows were indexed since that copy
   * was made: fewer, and some sampled id is still in the copy.
   */
  private indexFromAnotherFile(): boolean {
    const sample = this.cache.all<{ memory_id: string }>(`SELECT memory_id FROM doc_lens ORDER BY rowid DESC LIMIT ${String(INDEX_SAMPLE)}`);
    if (sample.length === 0) return false;
    for (const r of sample) {
      if (this.ops.get("SELECT 1 FROM memories WHERE id = ?", r.memory_id) !== undefined) return false;
    }
    return true;
  }

  /**
   * THE AT-OPEN REBUILD of an empty or another file's word index (EX1). The
   * same rows `rebuildCache` indexes (live, not denied), the LEXICAL HALF
   * ONLY: no vector of this store is dropped (a reset tag or an inline refill
   * this open made stays) and none is computed here, because an embedder at
   * open runs with no budget and a hook would wait on every row of an
   * imported store; the worker's backfill gives them vectors, as it does any
   * row without one. Another file's index is reset first, keeping the vector
   * table and its tag, and the vectors of ids this file doesn't hold are
   * deleted. All in one box-3 transaction, re-asked under its lock. A cache from a newer build,
   * or a lock past the busy timeout, costs this open the rebuild, never the
   * open: the next writable open asks again. Rows that give no entry at all
   * leave the index empty: then the count is stamped, no event is written, and
   * the next open doesn't rescan.
   */
  private reindexIfEmpty(): void {
    try {
      if (cacheAhead(this.cache) !== null) return;
      // The cheap look first, outside any lock: the steady state ends here.
      if (!this.indexFromAnotherFile() && !this.wordIndexEmpty()) return;
      let wrote: { indexed: number; live: number; foreign: boolean; droppedVectors: number } | null = null;
      // ALL OF IT IN ONE box-3 TRANSACTION (review of d5f328c9): the reset,
      // the orphan sweep and the words, with both questions asked again under
      // the write lock. Six openers at once on a file dropped into a used
      // folder used to interleave a reset with another's rebuild and leave a
      // few rows indexed for good; now the first one through does the work,
      // and the rest find this file's index and write nothing, not even an event.
      this.cache.transaction(() => {
        const foreign = this.indexFromAnotherFile();
        if (!foreign && !this.wordIndexEmpty()) return;
        const denied = new Set(this.deniedIds());
        let dropped = 0;
        if (foreign) {
          resetCache(this.cache, { keepEmbeddings: true });
          const canonical = new Set(this.ops.all<{ id: string }>("SELECT id FROM memories").map((r) => r.id));
          const del = this.cache.prepare("DELETE FROM embeddings WHERE memory_id = ?");
          for (const r of this.cache.all<{ memory_id: string }>("SELECT memory_id FROM embeddings")) {
            if (canonical.has(r.memory_id) && !denied.has(r.memory_id)) continue;
            del.run(r.memory_id);
            dropped += 1;
          }
        }
        const rows = this.ops.all<{ id: string; title: string | null; body: string }>(
          "SELECT id, title, body FROM memories WHERE archived = 0 AND superseded_by IS NULL ORDER BY id",
        );
        for (const row of rows) {
          if (denied.has(row.id)) continue;
          indexDoc(this.cache, row.id, indexTextOf(row.title, row.body));
        }
        const indexed = indexedDocCount(this.cache);
        if (indexed === 0) {
          this.cache.run("INSERT OR REPLACE INTO cache_meta (key, value) VALUES (?, ?)", INDEX_TOKENLESS_META_KEY, String(rows.length));
        }
        wrote = { indexed, live: rows.length, foreign, droppedVectors: dropped };
      });
      const done = wrote as { indexed: number; live: number; foreign: boolean; droppedVectors: number } | null;
      // Nothing written (another opener did it), or only the tokenless stamp: no event.
      if (done === null || (done.indexed === 0 && !done.foreign)) return;
      this.emit(INDEX_REBUILT_AT_OPEN_EVENT, undefined, done);
      try {
        this.appendEvent({ name: INDEX_REBUILT_AT_OPEN_EVENT, day: this.livedDay(), payload: done });
      } catch {
        // A lost lock costs the row, never the open; the index is rebuilt either way.
      }
    } catch (err) {
      this.emit("store.index.rebuild-at-open.failed", undefined, { locked: isLocked(err) });
    }
  }

  private tightenIfOpen(opts: StoreOptions): void {
    try {
      if (!storeNeedsTightening(this.dir, opts.snapshotsDir ?? null)) return;
      const report = tightenStore(this.dir, opts.snapshotsDir ?? null, opts.chmod);
      this.emit(STORE_TIGHTENED_EVENT, undefined, {
        tightened: report.tightened,
        skipped: report.skipped.length,
        skippedPaths: report.skipped.slice(0, 5).join(", "),
      });
    } catch {
      // Modes are kept where the filesystem lets us; never a reason to fail an open.
    }
  }

  /** The durable row for a migration this open ran, naming the copy taken first. */
  private noteMigration(note: MigrationNote): void {
    const data = { from: note.from, to: note.to, snapshot: note.snapshot, reused: note.reused, dir: note.dir };
    this.emit(STORE_MIGRATED_EVENT, undefined, data);
    try {
      this.appendEvent({ name: STORE_MIGRATED_EVENT, day: this.livedDay(), payload: data });
    } catch {
      // A lost lock costs the row, never the open; the copy is on disk either way.
    }
  }

  /**
   * What an open does AFTER the identity check wrote something — and only then;
   * the steady state (a match, `none`, a standing hold) writes nothing here.
   *
   *   1. **A durable row** (`EMBEDDER_RECONCILED_EVENT`) for every transition:
   *      a reset (and how many vectors it dropped), a NEW hold (with the two
   *      exits), an adoption, a released hold. Through box 2's event log, not
   *      only the in-process ring — the hook's composition root passes no
   *      `onEvent`, and a drop nobody can read tomorrow is the §2.4 failure.
   *   2. **The skip list starts over for a new identity** (review MINOR 3): an
   *      id the old embedder gave up on (a Voyage 400, a table with no token
   *      for an emoji) is offered to the new one. `embed.failed.<id>` counters
   *      are not keyed by identity, so a reset is when they stop meaning
   *      anything.
   *   3. **Inline refill**, for an embedder that can: every live memory is
   *      missing its vector and a static table computes them in-process for
   *      nothing. The tag went down FIRST (inside `reconcileEmbedder`), so a
   *      process that dies part-way leaves rows that all match their tag, and
   *      the worker's backfill finishes the rest.
   */
  private afterReconcile(identity: EmbedderIdentity | undefined): void {
    if (this.observer) return;
    const v = this.embedderVerdict;
    const newIdentity = v.kind === "reset" || (v.kind === "tagged" && v.tag !== null && v.adopted === 0);
    const durable =
      v.kind === "reset" ||
      v.kind === "deferred" ||
      (v.kind === "held" && v.fresh) ||
      (v.kind === "tagged" && v.adopted > 0) ||
      (v.kind === "match" && v.released === true);
    if (durable) {
      try {
        this.appendEvent({
          name: EMBEDDER_RECONCILED_EVENT,
          day: this.livedDay(),
          payload: { ...verdictData(v), ...(v.kind === "held" ? { exits: heldExits(v.recorded) } : {}) },
        });
      } catch {
        // A lost lock costs the row, never the open (§5 G2's spirit).
      }
    }
    if (newIdentity) {
      try {
        const moves: [string, string][] = [];
        for (const [key, value] of this.metaWithPrefix(EMBED_FAILED_PREFIX)) {
          if (value !== "0") moves.push([key, "0"]);
        }
        if (moves.length > 0) this.setMetaMany(moves);
      } catch {
        // Same bargain: the counters are a retry hint, not memory.
      }
    }
    if (!this.indexLater && identity?.rebuild === "inline" && (v.kind === "reset" || (v.kind === "tagged" && v.tag !== null))) {
      this.refillVectorsInline();
    }
  }

  /** `open()` is the default store; `open(undefined)` is a missing value, and refused (`paths.ts#chosenDir`). */
  static open(opts?: StoreOptions): Store {
    return new Store(arguments.length === 0 ? {} : (opts as StoreOptions));
  }

  private closed = false;

  /**
   * Close both boxes. A handle that WROTE folds the write-ahead log of each box
   * it wrote to first (`db.ts#foldWal`, cli INTERFACE-GAPS §13), so a clean close
   * leaves a `-wal` of zero bytes (or none) rather than one at its high-water
   * size.
   *
   * **Only a box this handle wrote** (`db.ts#wroteOn`, SQLite's
   * `total_changes()` on this connection — row changes only). A writable handle
   * that only read — a dry run, a report opened without `observer` — leaves the
   * files exactly as it found them, which is what the dry-run suites' byte
   * fingerprints assert; a log some other process left is that process's to
   * fold on ITS close. A schema-only write (an open that migrated or tagged,
   * changing no row) does not fold either; the next writer's close does.
   *
   * **Never under observer.** A checkpoint moves committed pages from the `-wal`
   * into the database file — bytes of the canonical box change even though no
   * row does — and the byte-identity suites hash the file WITH its `-wal`
   * around an instrument's open and close to prove it wrote nothing (NOTES §8).
   * An instrument does not ASK for a fold. But its close is a real one
   * (`db.ts`, since 2026-10-11), and when it is the LAST connection on a file,
   * SQLite itself folds whatever log is left as it closes: no row changes, the
   * database file's bytes can. Under node:sqlite that was always so; under bun
   * it was hidden because no close here really closed.
   *
   * **Never waits, never throws.** A reader holding an older snapshot (the MCP
   * server, the worker, the dashboard) makes the fold partial: whatever could be
   * copied is, the log keeps its size, and the ring carries
   * `store.wal.checkpoint` with `busy: true`. One event per box either way,
   * emitted AFTER both handles are closed so a listener cannot write a frame
   * back into a log that was just folded.
   *
   * A second call returns at once: nothing folds and neither handle is closed
   * again. (A `Db` ignores a second close itself since 2026-10-11, and refuses
   * any statement after the first with `DB_CLOSED`.)
   */
  close(): void {
    if (this.closed) return;
    const folds: [string, WalFold][] = [];
    if (!this.observer) {
      if (wroteOn(this.ops)) folds.push(["store", foldWal(this.ops)]);
      if (wroteOn(this.cache)) folds.push(["cache", foldWal(this.cache)]);
    }
    this.closed = true;
    if (this.againAt !== null) clearTimeout(this.againAt);
    this.ops.close();
    this.cache.close();
    for (const [box, f] of folds) {
      try {
        this.emit("store.wal.checkpoint", undefined, {
          box,
          busy: f.busy,
          log: f.log,
          checkpointed: f.checkpointed,
          ...(f.error === undefined ? {} : { error: f.error }),
        });
      } catch {
        // A listener that throws costs its own event, never the close.
      }
    }
  }

  /** Prepared once, on first use; see `schemaVersions`. */
  private schemaReads: { store: Statement; cache: Statement } | undefined;

  /**
   * THE SCHEMA STAMPS ON DISK NOW, read fresh on this store's own two
   * connections — two primary-key lookups, no transaction, no write, and
   * nothing that changes under observer.
   *
   * `SCHEMA_AHEAD` is decided ONCE, at open (`operational.ts#openOperational`),
   * and that is right for every process that opens a store and closes it again
   * within one event. It is not enough for one that stays open: a hook running
   * newer code can migrate the file underneath it, and nothing on the handle it
   * already holds would say so. This is how such a process asks.
   *
   * It SEES the other process's migration because neither read runs inside a
   * transaction: each one starts a fresh read on the connection and so reads
   * whatever was last committed, WAL or not. Prepared once and kept, so the
   * steady-state cost is two statement steps (measured, ~3 µs — the MCP
   * adapter's NOTES). It may THROW — a table another build dropped, a
   * disk that went away — and the caller decides what that means; the only
   * caller today refuses its tool rather than guess.
   */
  schemaVersions(): SchemaVersions {
    this.schemaReads ??= {
      store: this.ops.prepare("SELECT value FROM meta WHERE key = 'schemaVersion'"),
      cache: this.cache.prepare("SELECT value FROM cache_meta WHERE key = 'schemaVersion'"),
    };
    return {
      store: this.schemaReads.store.get<{ value: string }>()?.value ?? null,
      cache: this.schemaReads.cache.get<{ value: string }>()?.value ?? null,
    };
  }

  // ── the seam ───────────────────────────────────────────────────────────────

  /**
   * The one place a write becomes durable. Stance first, transaction second: an
   * observer refuses before any staging, and a partial multi-row change is
   * impossible because box 2 rolls back as a unit.
   */
  private mutate<T>(site: WriteMethod, fn: () => T): T {
    this.assertWritable(site);
    return this.ops.transaction(() => {
      const out = fn();
      if (!this.applying && SYNCED_SITES.has(site)) {
        noteUnrecorded(this.ops, this.nowFn());
        // The librarian's are meant to stay. A door that forgot to open one is found by this (`test/sync-a-record.test.ts`).
        if (this.doing === null && syncOn(this.ops)) this.emit("store.sync.outside-a-door", undefined, { site });
      }
      return out;
    });
  }

  /**
   * A DOOR'S WRITES AND THE ACTIONS THAT TELL OF THEM, together or not at all
   * (2027-01-01, `core/sync/record.ts`). `write` is what the door does today.
   * What it did is read off the writes themselves (`core/sync/describe.ts`),
   * unless the door says it itself: `describe` is asked once `write` is done
   * and replaces this door's own notes, and `noted()` gives it those, as
   * drafts, for a door that only adds to them (a night's fixed ids). A door
   * opened inside another is part of it: one transaction, and its actions come
   * with the outer one's.
   *
   * WITH SYNC OFF THIS IS `write()`: no transaction round it, and `describe` is
   * never called. Whether it is on is asked each time and never kept, since the
   * memory server holds this store for a whole session. Turned on by another
   * process while `write` ran: recorded just after instead, in its own write.
   *
   * For a caller with sync on: everything in `write` is one transaction, so it
   * is synchronous, and nothing slow (an embedder) belongs in it. A `write`
   * that returns a promise doesn't compile: it would commit before it wrote.
   * Files aren't in the transaction (the buffer's ledger): write those after
   * (`recordingNow`).
   */
  withAction<T>(
    write: () => T,
    describe?: (result: T, noted: () => readonly ActionDraft[]) => readonly ActionDraft[],
    ..._synchronous: T extends PromiseLike<unknown> ? [never] : []
  ): T {
    if (this.observer) this.assertWritable("withAction");
    if (this.applying) return write();
    const outer = this.doing;
    const mine = new Doing();
    const run = (): T => {
      this.doing = mine;
      try {
        return write();
      } finally {
        this.doing = outer;
      }
    };
    const draftsOf = (of: Doing): readonly ActionDraft[] => of.drafts(this, new SyncTables(this.ops), (did, err) => this.untold(did, err));
    const say = (result: T): void => {
      if (describe === undefined) return;
      const noted = mine.own();
      const drafts = (): readonly ActionDraft[] => describe(result, () => draftsOf(noted));
      // Asked now, while what it tells of is as the door left it; with sync off, only if it is on by the end.
      const now = this.recording ? drafts() : null;
      mine.says(() => now ?? drafts());
    };
    if (outer !== null) {
      const inner = (): T => {
        const result = run();
        say(result);
        return result;
      };
      // Undone alone when it throws and the outer door goes on; its notes go with it.
      let result: T;
      try {
        result = this.recording ? this.together("withAction", inner) : inner();
      } catch (err) {
        if (this.recording) this.undone?.();
        throw err;
      }
      outer.take(mine);
      return result;
    }
    const queue = (result: T): void => {
      const tables = new SyncTables(this.ops, undefined, this.goesAs());
      // Asked again under the write lock: it may have been turned off since.
      if (!tables.on()) return;
      say(result);
      this.keepFenced(tables, mine.bornIds());
      // ASKED OF EVERY MEMORY AN ACTION NAMES, each time: one from before sync, touched before the rows were first read,
      // is written down nowhere yet.
      const recorder = recorderOver(tables, this.nowFn, (r) => this.heldBack(r) !== null);
      for (const draft of draftsOf(mine)) {
        if (this.saysKept(draft)) continue;
        for (const s of introduce(this, tables, draft)) if (recorder.record(s.draft) !== null) s.sent();
        for (const card of this.release(tables, draft)) recorder.record(card);
        recorder.record(draft);
      }
    };
    if (!syncOn(this.ops)) {
      const result = run();
      if (syncOn(this.ops)) this.together("withAction", () => queue(result));
      return result;
    }
    this.recording = true;
    try {
      return this.together("withAction", () => {
        const out = run();
        queue(out);
        return out;
      });
    } catch (err) {
      this.undone?.();
      throw err;
    } finally {
      this.recording = false;
    }
  }

  /**
   * ASKED WHEN A DOOR WAS UNDONE: whoever keeps rows in memory (the cards'
   * index, `schemas/`) reads them again, or it would go on naming one that was
   * never saved. One slot.
   */
  whenUndone(fn: (() => void) | null): void {
    this.undone = fn;
  }
  private undone: (() => void) | null = null;

  /**
   * A TRANSACTION THAT TAKES THE WORD INDEX WITH IT. The index is another file,
   * and it is written while the door is open, because a save looks for its own
   * words before it is done (does it retell an older memory, or update one?).
   * So its writes are held in a transaction of their own, from the first of
   * them, and end with the door: undone with it, or by a process killed half-way.
   * Left behind, they would make the same words saved again look already known.
   *
   * The index ends just before the store: cut between the two, an erased
   * memory's words are gone, and the worst left is words no memory has. The next
   * write with sync on puts those right (`indexCutShort`).
   */
  private together<T>(site: WriteMethod, fn: () => T): T {
    const outer = this.indexing;
    if (outer !== null) {
      try {
        return this.mutate(site, fn);
      } catch (err) {
        // Undone alone, and the door round it goes on.
        this.indexBack(outer);
        throw err;
      }
    }
    const mine: Indexing = { hold: null, busy: null, touched: new Set(), late: new Set(), undone: new Set() };
    this.indexing = mine;
    let out: T;
    let kept = false;
    try {
      out = this.mutate(site, () => {
        this.indexCutShort();
        const done = fn();
        try {
          if (mine.hold !== null) this.markDoor(mine.touched);
          mine.hold?.keep();
          kept = mine.hold !== null;
        } catch (err) {
          for (const id of mine.touched) this.deferIndex(id, errorCode(err));
        }
        return done;
      });
    } catch (err) {
      this.indexing = null;
      mine.hold?.drop();
      forgetAvgDocLen(this.cache);
      if (kept) this.indexBack(mine);
      throw err;
    }
    this.indexing = null;
    // Every one of them, and then the first error, as `indexOne` throws it with no door open.
    let threw: { readonly err: unknown } | null = null;
    for (const id of mine.late) {
      try {
        this.indexAsItStands(id);
      } catch (err) {
        threw ??= { err };
      }
    }
    for (const id of mine.undone) this.reindexUndone(id);
    if (threw !== null) throw threw.err;
    return out;
  }
  private indexing: Indexing | null = null;

  /**
   * The last write's mark goes into both files with it. Not the same in both:
   * the process died between the two, so what it had written to the index is
   * brought in line with the rows. Asked under the store's write lock, when no
   * other process can be between them. Never throws: a write isn't lost for it.
   */
  private indexCutShort(): void {
    try {
      if (!syncOn(this.ops)) return;
      const said = this.cache.get<{ value: string }>("SELECT value FROM cache_meta WHERE key = ?", LAST_DOOR_KEY)?.value;
      if (said === undefined) return;
      const { door, ids } = JSON.parse(said) as { door: string; ids: string[] };
      if (this.syncRead((t) => t.get(LAST_DOOR_KEY)) === door) return;
      for (const id of ids) if (this.indexHeld(id)) this.indexAsItStands(id);
    } catch (err) {
      this.emit("cache.index.cut-short", undefined, { code: errorCode(err) });
    }
  }

  private markDoor(ids: ReadonlySet<string>): void {
    if (!syncOn(this.ops)) return;
    const door = randomBytes(8).toString("hex");
    this.cache.run("INSERT OR REPLACE INTO cache_meta (key, value) VALUES (?, ?)", LAST_DOOR_KEY, JSON.stringify({ door, ids: [...ids] }));
    new SyncTables(this.ops).set(LAST_DOOR_KEY, door);
  }

  /** What was undone had written to the index, as the rows stand now. Never throws: the door's own error is the one to hear. */
  private indexBack(of: Indexing): void {
    for (const id of of.touched) {
      try {
        this.indexAsItStands(id);
      } catch {
        /* the worker's catch-up, or the next rebuild */
      }
    }
    of.late.clear();
    of.undone.clear();
  }

  /** The index is the open door's to write now; false: locked, and the id waits for the worker (`deferIndex`). */
  private indexHeld(id: string): boolean {
    const now = this.indexing;
    if (now === null) return true;
    try {
      // One short wait for the whole door, which keeps everybody else from writing (`hardlyWaiting`).
      if (now.busy === null) now.hold ??= this.hardlyWaiting(() => this.cache.hold());
    } catch (err) {
      if (!isLocked(err)) throw err;
      now.busy = errorCode(err);
    }
    if (now.busy !== null) {
      this.deferIndex(id, now.busy);
      this.indexAgainSoon(id);
      return false;
    }
    now.touched.add(id);
    return true;
  }

  private indexAsItStands(id: string): void {
    const row = this.isDenied(id) ? undefined : this.row(id);
    if (row === undefined || row.archived === 1 || row.superseded_by !== null) deindexDoc(this.cache, id);
    else this.indexOneNow(this.docOf(row));
  }

  /** A door an observer may stand at: it opens none and reads on. Anyone else's is `withAction`. */
  door<T>(write: () => T, ..._synchronous: T extends PromiseLike<unknown> ? [never] : []): T {
    return this.observer ? write() : (this.withAction as (w: () => T) => T)(write);
  }

  /** A door is open and its writes wait for its end, so a file that says they landed is written after it. */
  recordingNow(): boolean {
    return this.recording;
  }

  /** No door is open round a write that is an act of its own. Never under an observer: its `door` opens none, and would ask for ever. */
  private bare(): boolean {
    return this.doing === null && !this.applying && !this.observer;
  }

  /** The open door's notes, or null. */
  private doing: Doing | null = null;
  /** An open door's transaction is running: sync was on when it opened. */
  private recording = false;

  /** What a write did, for the door that is open. Nothing without one. */
  private note(n: Note): void {
    if (!this.applying) this.doing?.add(n);
  }

  /** Writes that are part of one the caller tells of itself. */
  private quietly<T>(fn: () => T): T {
    const was = this.doing;
    if (was !== null) this.doing = new Doing();
    try {
      return fn();
    } finally {
      this.doing = was;
    }
  }

  /** A change that couldn't be told of: the write stands, and the next send reads the rows since (`gapSince`). */
  private untold(did: string, err: unknown): void {
    this.ops.run("INSERT OR IGNORE INTO sync_state (key, value) VALUES (?, ?)", STATE.GAP_SINCE, String(this.nowFn()));
    this.emit("store.sync.untold", undefined, { did, error: err instanceof StoreError ? err.code : (err as Error).name });
  }

  /**
   * WHICH FOLDERS KEEP THEIR MEMORIES ON THIS COMPUTER (2027-01-01): asked of
   * the folder a new memory was written in, once sync is on. The fences are the
   * host's (`adapters/scopes.ts`), so the host gives the question. One slot.
   * Null: they can't be read just now. An opener that never says counts as that
   * too, so a forgotten line holds memories back and never sends one.
   */
  fenceWith(fenced: (folder: string) => boolean | null, since: (folder: string) => number | null = () => null): void {
    this.fenced = fenced;
    this.fencedSince = since;
    this.fenceGiven = true;
  }
  private fenceGiven = false;
  /** Since when a folder has kept its memories here, as its setting says; null when it doesn't, or can't be told. */
  private fencedSince: (folder: string) => number | null = () => null;
  folderFencedSince(folder: string): number | null {
    try {
      return folder === "" ? null : this.fencedSince(folder);
    } catch {
      return null;
    }
  }
  private fenced: (folder: string) => boolean | null = () => null;

  /** Does this folder keep its memories here? Null when that can't be told now: nothing of it may be sent. */
  folderFenced(folder: string): boolean | null {
    if (folder === "") return false;
    const read = this.foldersRead?.get(folder);
    if (read !== undefined) return read;
    let now: boolean | null = null;
    try {
      now = this.fenced(folder);
    } catch {
      /* it can't be told */
    }
    this.foldersRead?.set(folder, now);
    return now;
  }

  /**
   * DOES THIS MEMORY STAY ON THIS COMPUTER, and why; null when it may travel.
   * For whoever reads the store's own rows to send them (`sync/merge/rows.ts`),
   * whoever sends, and the recorder. With sync on, the answer is written down,
   * so one that couldn't be told is asked again; and one whose folder was set
   * to keep while its entries waited to go has them taken back. Settings that
   * can't be read take nothing back: its entries wait (`staying`).
   *
   * ITS OWN FOLDER, AND WHAT IT WAS MADE FROM (`sync/made-from.ts`): a night's
   * merge of a memory that stays has its words, whatever folder it is filed in.
   */
  heldBack(id: string): string | null {
    const kept = this.syncRead((t) => t.whyHere(id)) ?? null;
    if (kept !== null) return kept;
    const row = this.row(id);
    if (row === undefined) return null;
    const own = this.folderFenced(folderOf(row));
    const made = own === true ? null : this.madeOfKept(row);
    const why = own === true ? "fenced" : made === MADE_OF_KEPT || made === MADE_OF_ONLY_HERE ? made : own === null ? FOLDERS_UNREAD : made;
    if (why === null || this.wentAlready(row, why)) return null;
    if (!this.observer && syncOn(this.ops)) {
      this.syncStep((t) => {
        t.keepHere(id, why, this.nowFn());
        if (why === FOLDERS_UNREAD) return;
        t.takeBack(id, this.nowFn());
        // And what said a word of it without naming it: another name on a card, a tag only it has.
        t.takeOut(t.notGone(SAYS_UNNAMED).filter((r) => ((a) => a !== null && saysUnnamed(this, t, a) === "kept")(readJson(r.action))), this.nowFn());
      });
    }
    return why;
  }

  /**
   * Does it stay here, or does what is new about it wait, as its folder and the
   * memories it was made from are set now (`sync/waiting.ts`)? Asked also of one
   * the account has, which `heldBack` lets go.
   */
  staying(id: string): Staying {
    const row = this.row(id);
    const held = this.heldBack(id);
    if (held !== null) return held === FOLDERS_UNREAD ? "unread" : "kept";
    if (row === undefined) return null;
    const own = this.folderFenced(folderOf(row));
    let off = own === true;
    if (own === null) return "unread";
    for (const x of madeFromAll(this, row)) {
      const why = this.syncRead((t) => t.whyHere(x)) ?? null;
      // What it hangs on that is only here, `heldBack` has asked. Its folder counts by itself.
      const kept = onlyHereFor(why) ? null : why;
      const from = kept === null ? this.row(x) : undefined;
      const fenced = kept === null ? from !== undefined && this.folderFenced(folderOf(from)) : kept === FOLDERS_UNREAD ? null : kept !== NO_ADDRESS;
      if (fenced === null) return "unread";
      off ||= fenced;
    }
    return off ? "off" : null;
  }

  /** Memories that stay here with sync on, for any reason but a missing git address. */
  keptHere(): readonly string[] {
    return this.syncRead((t) => (t.on() ? t.db.all<{ id: string }>("SELECT memory_id AS id FROM sync_local WHERE why != ?", NO_ADDRESS).map((r) => r.id) : [])) ?? [];
  }

  /** The folders here that don't plainly send: kept (true), or not to be told (null). */
  foldersSet(): readonly (readonly [folder: string, keeps: boolean | null])[] {
    return this.ops
      .all<{ folder: string | null }>("SELECT DISTINCT COALESCE(origin_scope, CASE WHEN type = 'schema' AND json_valid(meta) THEN json_extract(meta, '$.scope') END) AS folder FROM memories ORDER BY 1")
      .flatMap(({ folder }) => (typeof folder !== "string" ? [] : [[folder, this.folderFenced(folder)] as const]))
      .filter(([, keeps]) => keeps !== false);
  }
  /** Is there one, or a memory that stays here for any reason? */
  foldersStay(): boolean {
    return (this.syncRead((t) => t.db.get("SELECT 1 FROM sync_local LIMIT 1")) ?? undefined) !== undefined || this.foldersSet().length > 0;
  }

  /** Each folder's setting is read once while `fn` runs. */
  foldersOnce<T>(fn: () => T): T {
    if (this.foldersRead !== null) return fn();
    this.foldersRead = new Map();
    try {
      return fn();
    } finally {
      this.foldersRead = null;
    }
  }
  private foldersRead: Map<string, boolean | null> | null = null;

  /** What may go of an entry as it is queued: a night's short words stay when the night had a memory that does (`sync/night-words.ts`). */
  private goesAs(): (t: SyncTables, a: AnyAction) => AnyAction | null {
    let words: NightWords | null = null;
    return (t, a) => cutForQueue((words ??= new NightWords(this)), t, a);
  }
  /** What a session saved, what it was credited with using, and what it was handed of what stays here (`sync/handed.ts`). */
  sessionHad(session: string): string[] {
    return this.ops.all<{ id: string }>("SELECT id FROM memories WHERE origin_session = ? UNION SELECT memory_id AS id FROM returns WHERE session = ?", session, session).map((r) => r.id).concat(handedTo(this, session));
  }
  private syncTables(): SyncTables {
    const t: SyncTables = new SyncTables(this.ops, (enough) => waitingNow(this, t, enough).entries, this.goesAs());
    return t;
  }

  /** It came from another computer, or the account may have it: what becomes of it has to follow. */
  private wentAlready(row: MemoryRow, why: string): boolean {
    return typeof parseMeta(row.meta, row.id)[FROM_COMPUTER_META] === "string" || this.syncRead((t) => (why === FOLDERS_UNREAD ? t.queued(row.id) : t.travelled(row.id))) === true;
  }

  /**
   * Do the person's other computers have it? Then it goes on as it did, whatever memory that is only here it was made
   * from (`hangsOnOnlyHere`): nothing in it is a secret of a folder's.
   */
  othersHave(row: MemoryRow): boolean {
    return !onlyHereFor(this.syncRead((t) => t.whyHere(row.id))) && this.wentAlready(row, ONLY_HERE);
  }

  /** Was it made from a memory that stays here, or (`FOLDERS_UNREAD`) from one of which that can't be told now? Whether or not it went itself. */
  private madeOfKept(row: MemoryRow): typeof MADE_OF_KEPT | typeof MADE_OF_ONLY_HERE | typeof FOLDERS_UNREAD | null {
    let unread = false;
    for (const x of madeFromAll(this, row)) {
      let why = this.syncRead((t) => t.whyHere(x)) ?? null;
      const alone = onlyHereFor(why);
      if (alone) why = null;
      const from = why === null ? this.row(x) : undefined;
      if (from !== undefined) {
        const fenced = this.folderFenced(folderOf(from));
        why = fenced === false ? null : fenced ? "fenced" : FOLDERS_UNREAD;
        // One that is only here went once, and they have it no more.
        if (why !== null && !alone && this.wentAlready(from, why)) why = null;
      }
      if (why === FOLDERS_UNREAD) unread = true;
      // A handoff kept for want of a git address is no secret of its folder's.
      else if (why !== null && why !== NO_ADDRESS) return MADE_OF_KEPT;
    }
    return hangsOnOnlyHere(this, row) ? MADE_OF_ONLY_HERE : unread ? FOLDERS_UNREAD : null;
  }

  /**
   * A change that says words of a memory made from one that stays: a belief or a
   * merge the others have already, given a new wording from it. They keep the
   * wording they had. A change that only names it (a use, an archive) goes.
   */
  private saysKept(draft: ActionDraft): boolean {
    return (draft.words ?? wordsOf(draft.kind, draft.payload as never)).some((id) => {
      const row = this.row(id);
      return row !== undefined && this.madeOfKept(row) === MADE_OF_KEPT;
    });
  }

  /** A card first written for a memory that stays says a name from it, so it stays too, until something that travels names it (`release`). */
  private keepFenced(tables: SyncTables, born: readonly string[]): void {
    let why: string | null = null;
    let travels = false;
    const cards: string[] = [];
    for (const id of born) {
      const row = this.row(id);
      if (row === undefined) continue;
      if (isCard(row)) cards.push(id);
      else {
        const held = this.heldBack(id);
        if (held === null) travels = true;
        else why = held;
      }
    }
    if (why !== null && !travels) for (const id of cards) tables.keepHere(id, why, this.nowFn());
  }

  /** A card made from memories already saved stays when every one of them does (`keepFenced` is for those of one save). */
  keepWithThese(card: string, from: readonly string[]): void {
    if (this.observer || !syncOn(this.ops)) return;
    const whys = from.map((id) => this.heldBack(id));
    const why = whys.includes(FOLDERS_UNREAD) ? FOLDERS_UNREAD : whys[0];
    if (why !== undefined && why !== null && whys.every((w) => w !== null)) this.syncStep((t) => t.keepHere(card, why, this.nowFn()));
  }

  /** What `draft` names that stayed only because nothing that travels had named it: its cards go first. */
  private release(tables: SyncTables, draft: ActionDraft): readonly ActionDraft[] {
    const people = (draft.payload as { memory?: { subjects?: readonly string[] } }).memory?.subjects ?? [];
    const refs = [...new Set([...(draft.needs ?? needsOf(draft.kind, draft.payload as never)), ...(draft.words ?? wordsOf(draft.kind, draft.payload as never)), ...people])];
    const here = refs.filter((r) => this.heldBack(r) !== null);
    if (here.length === 0 || here.length === refs.length) return [];
    if (!here.every((id) => ((r) => r !== undefined && isCard(r))(this.row(id)))) return [];
    for (const id of here) tables.unkeep(id);
    return here.flatMap((id) => bornDrafts(this, tables, id));
  }

  /**
   * How many memories wait because the folder settings couldn't be read, or have
   * something new that wasn't sent for it. For status. An opener with no settings
   * of its own (doctor) hears what the last round found: asked by it, no folder
   * could be told.
   */
  heldForFolders(): number {
    return this.waitForFolders()[0];
  }
  /** And how many the account has, with something new that waits here because their folder has been turned off since. */
  heldForOffFolders(): number {
    return this.waitForFolders()[1];
  }
  private waitForFolders(round = false): readonly [unread: number, off: number] {
    return this.syncRead((t) => {
      // Who doesn't send has no say in it, and hears what the round wrote.
      if (!this.fenceGiven && !round) return [0, 1].map((i) => Number((t.get(STATE.FOLDERS_WAITING) ?? "").split(" ")[i]) || 0) as [number, number];
      const unread = new Set(t.heldUnread().filter((id) => ((r) => r !== undefined && !isCard(r))(this.row(id))));
      let off = 0;
      for (const [id, why] of waitingNow(this, t).memories) if (why === "unread") unread.add(id);
      else off += 1;
      return [unread.size, off] as const;
    }) ?? [0, 0];
  }
  /** Once a round, before it sends: the count for who can't ask, and a night told of without what waits for a folder that is off. */
  private noteWaiting(): void {
    this.syncStep((t) => {
      settlePage(this, t);
      tidyHanded(this, t);
      cutQueued(this, t);
    });
    const all: Waiting | null = this.syncRead((t) => waitingNow(this, t));
    const said = ((n) => (n[0] + n[1] === 0 ? null : n.join(" ")))(this.waitForFolders(true));
    const off = [...(all?.entries ?? [])].filter(([, why]) => why === "off").map(([id]) => id);
    this.syncStep((t) => {
      if ((t.get(STATE.FOLDERS_WAITING) ?? null) !== said) t.set(STATE.FOLDERS_WAITING, said);
      for (const id of off) t.db.run("UPDATE sync_queue SET action = json_remove(action, '$.night'), rev = rev + 1 WHERE action_id = ? AND json_extract(action, '$.night') IS NOT NULL", id);
    });
  }

  /**
   * ASK AGAIN ABOUT WHAT WAITED for the folder settings. One whose folder
   * sends may go: the rows are read again at the next round (`STATE.GAP_SINCE`),
   * as they stand by then. One whose folder keeps stays. Each round, before its
   * rows. Answers how many were let go.
   */
  settleHeldFolders(): number {
    if (this.observer || !syncOn(this.ops)) return 0;
    const gone = (this.syncRead((t) => t.heldUnread().length) ?? 0) === 0 ? 0 : this.askHeldAgain();
    this.readAgainIfSet();
    this.noteWaiting();
    return gone;
  }
  /** Rows that weren't read for how their folders were set (`STATE.FOLDERS_OWED`): read again once any is set otherwise. */
  private readAgainIfSet(): void {
    const owed = this.syncRead((t) => t.get(STATE.FOLDERS_OWED));
    if (owed === undefined || owed === null) return;
    const was = JSON.parse(owed) as { folders: unknown; again: boolean };
    if (JSON.stringify(was.folders) === JSON.stringify(this.foldersSet())) return;
    this.syncStep((t) => {
      t.set(STATE.FOLDERS_OWED, null);
      if (was.again) t.set(STATE.ROWS_OWED, "again");
      else if (t.get(STATE.GAP_SINCE) === undefined) t.set(STATE.GAP_SINCE, String(this.nowFn()));
    });
  }
  private askHeldAgain(): number {
    return this.syncStep((t) => {
      let gone = 0;
      const cards: string[] = [];
      const asked: string[] = [];
      for (const id of t.heldUnread()) {
        const row = this.row(id);
        if (row !== undefined && isCard(row)) {
          cards.push(id);
          continue;
        }
        // Each is asked afresh below, and may have been made from another of these.
        t.unkeep(id);
        if (row === undefined) t.keepHere(id, "fenced", this.nowFn());
        else asked.push(id);
      }
      for (const id of asked) if (this.heldBack(id) === null) gone += 1;
      for (const id of cards) {
        const whys = this.ops.all<{ memory_id: string }>("SELECT memory_id FROM memory_subjects WHERE subject_id = ?", id).map((m) => t.whyHere(m.memory_id));
        if (whys.some((w) => w === null)) t.unkeep(id);
        else if (!whys.includes(FOLDERS_UNREAD)) {
          t.unkeep(id);
          t.keepHere(id, "fenced", this.nowFn());
        }
      }
      if (gone > 0 && t.get(STATE.GAP_SINCE) === undefined) t.set(STATE.GAP_SINCE, String(this.nowFn()));
      return gone;
    });
  }

  /**
   * ONE WRITE OF SYNC'S OWN (`core/sync/`): its tables, and whatever store
   * writes `fn` makes, in one transaction; inside another, a savepoint.
   * `applying`: what is written came from another computer, so no door under
   * it records anything.
   */
  syncStep<T>(fn: (tables: SyncTables) => T, opts: { applying?: boolean } = {}): T {
    const was = this.applying;
    return this.together("syncStep", () => {
      this.applying = was || opts.applying === true;
      try {
        return fn(this.syncTables());
      } finally {
        this.applying = was;
      }
    });
  }

  /** Sync's tables, to read. Null for a file from before format 16: sync is off there. */
  syncRead<T>(fn: (tables: SyncTables) => T): T | null {
    return this.hasTable("sync_state") ? fn(this.syncTables()) : null;
  }

  /** Sync is on here, or was: what other computers wrote is here (`core/sync/tables.ts#hasSynced`). */
  hasSynced(): boolean {
    return hasSynced(this.ops);
  }

  /** What is being written came from another computer (`syncStep`). */
  private applying = false;

  /** `chaseRemoved` and `unarchiveMerged` are not Store methods — they are the
   *  owner-op seam's, and they cross the same stance check, which is why their
   *  site names are spelled here. */
  private assertWritable(site: WriteMethod | "chaseRemoved" | "unarchiveMerged" | "unarchiveTwin"): void {
    if (this.observer) {
      // Telemetry is the deliberate exception: a stood-down instrument must be
      // distinguishable from a broken hook (observer-mode.md G5/G6, scar §2.4).
      this.emit("store.observer.standdown", undefined, { site });
      throw new StoreError("OBSERVER_REFUSED", { site });
    }
    // The caller's own check, when it installed one (`guardWrites`): AFTER the
    // stance, so an instrument's refusal stays the observer's, and BEFORE any
    // transaction, so a write it refuses has staged nothing.
    this.writeGuard?.(site);
  }

  /**
   * READ AND WRITE WITH NOBODY IN BETWEEN: `fn` inside one write transaction, which another process's erase waits for.
   * For a write that puts back what it has just read (my page, 2027-01-02).
   *
   * THE INDEX COMES AFTER THE COMMIT, as an undo's does (`reindexUndone`). Inside, each save of a set-down could wait for a
   * busy index while nobody else could save, and an index made anew meanwhile couldn't see the rows. Inside they only go
   * on the index's list, with the write itself: ended in between, the worker indexes them.
   */
  inOneWrite<T>(fn: () => T): T {
    // An open door of sync's is one write already, and has its own way with the index (`indexHeld`).
    if (this.toIndex !== null || this.recording) return this.mutate("inOneWrite", fn);
    const ids = (this.toIndex = new Set<string>());
    let out: T;
    try {
      out = this.mutate("inOneWrite", () => {
        const made = fn();
        for (const id of ids) this.pendIndex(id);
        return made;
      });
    } finally {
      this.toIndex = null;
    }
    let busy = false;
    for (const id of ids) {
      try {
        // One wait for a busy index, not one for each.
        if (!busy) busy = this.hardlyWaiting(() => this.reindexThese([id])).failed > 0;
      } catch {
        busy = true;
      }
      if (busy) this.indexAgainSoon(id);
      else for (const w of this.writtenMeanwhile) w.add(id);
    }
    return out;
  }

  /** What a write inside `inOneWrite` saved, to be indexed once that is committed. */
  private toIndex: Set<string> | null = null;

  /** The one slot `guardWrites` fills. */
  private writeGuard: ((site: string) => void) | null = null;

  /**
   * A CHECK RUN BEFORE EVERY WRITE THIS STORE MAKES — every `WRITE_METHODS` site
   * and the owner-op seam's, through `assertWritable`, after the stance check
   * and before the transaction. It refuses by THROWING; whatever it throws is
   * what the writer sees, and nothing has been staged.
   *
   * It exists for the one long-lived caller (2026-09-23, roadmap E, #187
   * re-review N5): the MCP server holds this store for a whole session while
   * the hooks, on a newer build, may migrate it. Its tools check the schema
   * stamps on entry, but a deposit can `await` (the embedder, at write time)
   * between that check and its writes; the guard re-reads the stamps at the
   * moment each write happens (`schemaVersions`, ~3 µs). One slot; null
   * removes it. The store itself decides nothing with it.
   */
  guardWrites(check: ((site: string) => void) | null): void {
    this.writeGuard = check;
  }

  private emit(
    name: string,
    ref?: string,
    data?: Record<string, string | number | boolean | null>,
  ): void {
    const event: StoreEvent = { at: this.nowFn(), name };
    if (ref !== undefined) event.ref = ref;
    if (data !== undefined) event.data = data;
    this.ring.push(event);
    if (this.ring.length > EVENT_RING) this.ring.shift();
    this.onEvent?.(event);
  }

  /**
   * The provenance clock's instant, and the calendar date it falls on.
   *
   * TWO CLOCKS, and this is the second one. `livedDay()` above is the physics
   * clock — how much EXPERIENCE has passed, which is what decay and
   * consolidation run on. These two say WHEN IN THE WORLD, which is what a
   * memory's provenance is made of. A caller that wants "the date this store
   * thinks it is" asks here rather than reading the ambient clock, so a seeded,
   * replayed or migrated store dates its rows by the run it is replaying.
   *
   * `today()` is the person's calendar day — the LOCAL date of `now()` in
   * `zone()` (docs/time.md, 2026-09-25). It was UTC until then, on the reasoning
   * NOTES 2026-09-05 records: provenance and the hooks' dates on one calendar.
   * They moved together, so they are still on one — the local one.
   */
  now(): number {
    return this.nowFn();
  }

  today(): string {
    return localDate(this.nowFn(), this.zone());
  }

  /** The zone this store reads a person's day in: the configured one, else the
   *  machine's current zone, resolved now (`time.ts#resolveZone`). */
  zone(): string {
    return resolveZone(this.configuredZone);
  }

  /** Copies, ordered oldest first. Optionally filtered by name. */
  events(name?: string): StoreEvent[] {
    return this.ring.filter((e) => name === undefined || e.name === name).map((e) => ({ ...e }));
  }

  /** Contract §5 G11: a top-level path nobody classified fails loudly. */
  assertLayout(): void {
    assertLayoutClassified(readdirSync(this.dir));
  }

  backupSet(): string[] {
    return LAYOUT.filter((e) => e.backup).map((e) => e.name);
  }

  // ── writes ─────────────────────────────────────────────────────────────────

  put(input: PutInput): string {
    const doc = this.mutate("put", () => this.insertOne(input));
    this.note({ did: "born", id: doc.id });
    this.indexOne(doc);
    this.emit("store.put", doc.id, { type: doc.type, kind: input.kind, hash: hashText(doc.body) });
    return doc.id;
  }

  /**
   * A PUT WHOSE PRECONDITION IS ASKED UNDER THE WRITE LOCK (2026-10-21, the card
   * twins). `unless` runs INSIDE the write transaction — `BEGIN IMMEDIATE`, so a
   * second process doing the same waits on the busy timeout and then reads what
   * the first committed — and the row is inserted only if it returned false.
   * True stages nothing and returns null.
   *
   * For a row two processes may mint at once from one stale view: an entity
   * card, which `Schemas` judges against an index read at open
   * (`Schemas#birth`). A check made before the transaction can still race; this
   * one cannot. `unless` reads through this store and must not write.
   */
  putUnless(input: PutInput, unless: () => boolean): string | null {
    const doc = this.mutate("putUnless", () => (unless() ? null : this.insertOne(input)));
    if (doc === null) return null;
    this.note({ did: "born", id: doc.id });
    this.indexOne(doc);
    this.emit("store.put", doc.id, { type: doc.type, kind: input.kind, hash: hashText(doc.body) });
    return doc.id;
  }

  /**
   * Atomic by default: one bad input and NOTHING lands. `isolate: true` opts into
   * per-item persistence isolation (§16 G6) — the failure is logged and skipped and
   * the rest persist. Two different promises; the caller picks, out loud.
   */
  putMany(inputs: readonly PutInput[], opts: { isolate?: boolean } = {}): string[] {
    const landed = this.mutate("putMany", () => {
      const out: { doc: ProseDoc; input: PutInput }[] = [];
      for (const input of inputs) {
        try {
          // A SAVEPOINT PER ITEM under `isolate`, not a bare call. The insert
          // used to be preceded by a file stage that validated everything
          // first, so a throw happened before any row was written; now the
          // validation and the INSERT are in the same method, and a failure
          // after the INSERT — a constraint, a foreign key, anything a later
          // reviewer adds below it — would otherwise be swallowed here and
          // COMMITTED by the outer transaction. `Db.transaction` nests as
          // SAVEPOINT / ROLLBACK TO, so per-item isolation is structural
          // (§16 G6) rather than a property of the current line order.
          out.push({ doc: this.isolatedInsert(input, opts.isolate === true), input });
        } catch (err) {
          if (!opts.isolate) throw err;
          this.emit("store.put.skipped", input.id, {
            reason: err instanceof StoreError ? err.code : "UNKNOWN",
          });
        }
      }
      return out;
    });
    for (const s of landed) this.note({ did: "born", id: s.doc.id });
    for (const s of landed) {
      this.indexOne(s.doc);
      this.emit("store.put", s.doc.id, {
        type: s.doc.type,
        kind: s.input.kind,
        hash: hashText(s.doc.body),
      });
    }
    return landed.map((s) => s.doc.id);
  }

  /** `insertOne`, inside its own savepoint when the caller asked for isolation. */
  private isolatedInsert(input: PutInput, isolate: boolean): ProseDoc {
    return isolate ? this.ops.transaction(() => this.insertOne(input)) : this.insertOne(input);
  }

  /**
   * In-place content revision. The prior version is written in the SAME
   * transaction as the update (§16 G4) — not before it, because there is no
   * longer a before: the version is a row, not a file copied out of the way.
   *
   * `learnedOn` / `happenedOn` are the PROVENANCE half, and they travel this same
   * door on purpose (§I7, `NOTES.md` 2026-09-05): correcting a date is a change to
   * canonical content, so it keeps the prior version exactly the way a body change
   * does — constitution 7, nothing is silently overwritten and the old date stays
   * readable in the version. **That is why `versions` carries `learned_on` and
   * `happened_on` of its own**, which the floor plan did not ask for: with the
   * dates read off the live row instead, one correction would have silently
   * rewritten every version behind it.
   */
  revise(
    id: string,
    patch: {
      body?: string;
      /** A new title, or `null` to take it off (DEL2: a title that quoted a deleted memory). */
      title?: string | null;
      meta?: Record<string, unknown>;
      learnedOn?: string;
      happenedOn?: string;
      /** A new reminder date, or `null` to clear it (a reschedule, a cancel). */
      eventDate?: string | null;
      /** v12: the writer's three fields, or `null` to clear one. Absent keeps it. */
      occurredOn?: string | null;
      saidBy?: SaidBy | null;
      status?: MemoryStatus | null;
      /** Who wrote the new words (see `PutInput.model`). A revise that changes
       *  the BODY and names no model records NULL: the words are no longer the
       *  last model's. A revise that leaves the body alone keeps the model. */
      model?: string;
      reason?: string;
      /** The author's instant, for a correction made on another computer (`PutInput.authoredAt`): when the
       *  old words stopped being current and the new ones were written. Absent: now. */
      authoredAt?: number;
      /**
       * A precondition asked of the row INSIDE the write transaction
       * (`BEGIN IMMEDIATE`, `putUnless`'s pattern): true writes nothing and
       * the revise returns 0. For a revise two processes may make at once from
       * one stale read (the starter memories' one-time revision, HD1).
       */
      unless?: (row: { title: string | null; body: string; revision: number; archived: number; superseded_by: string | null }) => boolean;
      /**
       * `false`: the row's `updated_at` stays as it was (DEL2). For a change
       * that is not new writing — a title taken off, or put back, because of a
       * deleted memory — so a chapter written days ago does not read as
       * written today. The version row is written all the same.
       */
      touch?: boolean;
    },
  ): number {
    const out = this.mutate("revise", () => {
      const row = this.requireRow(id);
      if (patch.unless?.(row) === true) return null;
      const prior = this.docOf(row);
      const seq = row.revision + 1;
      // THE PRIOR VERSION, WORDS AND ALL, IN THE SAME TRANSACTION. It used to be
      // a file copied into `versions/<id>/` before the new text was staged, with
      // a `wx` collision loop and a crash window between the two; it is now a
      // row written beside the update, so "an overwrite keeps the prior version"
      // is a property of the transaction rather than of the ordering (§5 G5).
      const at = authoredOr(patch.authoredAt, this.nowFn());
      const eventDate =
        patch.eventDate === undefined || patch.eventDate === null ? patch.eventDate : assertEventDate(patch.eventDate, id);
      this.ops.run(
        `INSERT INTO versions
           (memory_id, seq, reason, version_day, archived_at, content_hash, successor_id,
            title, body, meta, learned_on, happened_on, created_at, model, event_date,
            occurred_on, said_by, status)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        seq,
        patch.reason ?? "revise",
        this.livedDay(),
        at,
        row.content_hash,
        row.title,
        row.body,
        row.meta,
        row.learned_on,
        row.happened_on,
        // The archived words' own moment: when they were last written.
        row.updated_at ?? row.created_at,
        row.model,
        row.event_date,
        row.occurred_on ?? null,
        row.said_by ?? null,
        row.status ?? null,
      );
      const next: ProseDoc = {
        ...prior,
        body: patch.body ?? prior.body,
        meta: patch.meta ? { ...prior.meta, ...patch.meta } : prior.meta,
      };
      if (patch.title === null) delete next.title;
      else if (patch.title !== undefined) next.title = patch.title;
      if (patch.learnedOn !== undefined) next.learnedOn = patch.learnedOn;
      if (patch.happenedOn !== undefined) next.happenedOn = patch.happenedOn;
      if (eventDate === null) delete next.eventDate;
      else if (eventDate !== undefined) next.eventDate = eventDate;
      const model =
        patch.model !== undefined
          ? modelOrNull(patch.model)
          : patch.body !== undefined
            ? null
            : row.model;
      // THE SAME RULE AS `put`, through the same function. `patch.body ?? ...`
      // accepts `""` happily, and on this floor that would write the one state
      // no write path may produce — a row whose hash names words its body no
      // longer holds, which every read answers as `MEMORY_BODY_MISSING` and
      // which takes the next session's `Schemas.open` down on a schema row.
      // Whitespace-only and a lone surrogate go through it too.
      next.body = bodyForStorage(next.body, id);
      const nextHash = hashText(next.body);
      // v12: the writer's three fields — a patch's, else the row's as they were.
      const occurredOn =
        patch.occurredOn === undefined ? (row.occurred_on ?? null) : patch.occurredOn === null ? null : occurredOnOf(patch.occurredOn);
      const saidBy = patch.saidBy === undefined ? (row.said_by ?? null) : saidByOf(patch.saidBy);
      const status = patch.status === undefined ? (row.status ?? null) : statusOf(patch.status);
      this.ops.run(
        `UPDATE memories
            SET content_hash = ?, revision = ?, title = ?, body = ?, meta = ?,
                learned_on = ?, happened_on = ?,
                event_date = ?, model = ?, updated_at = ?,
                occurred_on = ?, said_by = ?, status = ?
          WHERE id = ?`,
        nextHash,
        seq,
        next.title ?? null,
        next.body,
        serializeMeta(next.meta, id),
        next.learnedOn,
        next.happenedOn ?? null,
        next.eventDate ?? null,
        model,
        patch.touch === false ? row.updated_at : at,
        occurredOn,
        saidBy,
        status,
        id,
      );
      // v12: NEW WORDS, NEW SUBJECTS — a revise that changes the title or the
      // body links what the words name now (a chapter copy regrows here); a
      // meta-only revise (a reminder moved, a thread closed) rescans nothing.
      if (row.type === "memory" && (patch.body !== undefined || patch.title !== undefined)) {
        this.relinkSubjects(id, next.title ?? null, next.body);
      }
      return { doc: next, seq, hash: nextHash, saw: row.content_hash, from: row.event_date, at };
    });
    if (out === null) return 0;
    const { doc, seq, hash } = out;
    const { model: _model, reason, authoredAt: _at, unless: _unless, touch: _touch, ...changed } = patch;
    this.note({ did: "revised", id, saw: out.saw, from: out.from, patch: changed, reason: reason ?? "revise", at: out.at });
    this.indexOne(doc, patch.body === undefined && patch.title === undefined);
    this.emit("store.revise", id, { seq, hash });
    return seq;
  }

  /**
   * AN APPEND, WHICH IS NOT A REVISION (2026-10-15, chapter summaries; §5 G5's
   * one named deviation). The new body must START WITH the stored one, whole
   * — refused `APPEND_NOT_PREFIX` otherwise — so the prior state is the
   * current body's own prefix and a version row would hold nothing the row
   * does not. Written for the journal: a chapter is only ever added after the
   * last (`self/episodes.ts#appendChapter`), and on the owner's store every
   * one of 326 version rows and 421 chapter copies was such a prefix — the
   * same words kept three times. No version row, so `revision` is not
   * advanced; `meta` merges shallowly as on `revise`; `model` is the last
   * writer's, NULL when none is named (the words are no longer only the last
   * model's). Title and dates stay as they are: an append adds words.
   */
  appendBody(
    id: string,
    patch: { body: string; meta?: Record<string, unknown>; model?: string; /** The author's instant (`PutInput.authoredAt`). Absent: now. */ authoredAt?: number },
  ): void {
    const { doc, hash, before, added, at } = this.mutate("appendBody", () => {
      const row = this.requireRow(id);
      if (!patch.body.startsWith(row.body) || patch.body.length === row.body.length) {
        throw new StoreError("APPEND_NOT_PREFIX", { id, stored: row.body.length, offered: patch.body.length });
      }
      const prior = this.docOf(row);
      const at = authoredOr(patch.authoredAt, this.nowFn());
      const next: ProseDoc = {
        ...prior,
        body: bodyForStorage(patch.body, id),
        meta: patch.meta ? { ...prior.meta, ...patch.meta } : prior.meta,
      };
      const nextHash = hashText(next.body);
      this.ops.run(
        `UPDATE memories
            SET content_hash = ?, body = ?, meta = ?, model = ?, updated_at = ?
          WHERE id = ?`,
        nextHash,
        next.body,
        serializeMeta(next.meta, id),
        patch.model !== undefined ? modelOrNull(patch.model) : null,
        at,
        id,
      );
      if (row.type === "memory") this.relinkSubjects(id, next.title ?? null, next.body);
      return { doc: next, hash: nextHash, before: row.content_hash, added: next.body.slice(row.body.length), at };
    });
    this.note({ did: "appended", id, before, added, meta: patch.meta ?? {}, at });
    this.indexOne(doc);
    this.emit("store.append", id, { hash, bytes: doc.body.length });
  }

  /**
   * Supersession: the new memory is born, the old one keeps its id, its prose, and
   * a forwarding address. `resolve(oldId)` follows it forever — the VERSION ROW is
   * what expires at H, not the ability to resolve (§5 G4, §16 G3).
   */
  supersede(oldId: string, input: PutInput, reason = "supersede"): string {
    const { doc, newId, saw, at } = this.mutate("supersede", () => {
      const row = this.requireRow(oldId);
      const created = this.insertOne(input);
      // The version row carries a COPY of the head's words rather than a pointer
      // to the file both used to share. The head keeps its own row and its own
      // body too, so the text is held twice for as long as the version row
      // lives — the honest cost of rows over files, bounded by the 90-day
      // version prune (owner ruling 1). See `store/NOTES.md`.
      const at = this.nowFn();
      this.ops.run(
        `INSERT INTO versions
           (memory_id, seq, reason, version_day, archived_at, content_hash, successor_id,
            title, body, meta, learned_on, happened_on, created_at, model, event_date,
            occurred_on, said_by, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        oldId,
        row.revision + 1,
        reason,
        this.livedDay(),
        at,
        row.content_hash,
        created.id,
        row.title,
        row.body,
        row.meta,
        row.learned_on,
        row.happened_on,
        row.updated_at ?? row.created_at,
        row.model,
        row.event_date,
        row.occurred_on ?? null,
        row.said_by ?? null,
        row.status ?? null,
      );
      this.ops.run(
        `UPDATE memories SET superseded_by = ?, archived = 1, archived_reason = ?, revision = ?,
                updated_at = ?
          WHERE id = ?`,
        created.id,
        reason,
        row.revision + 1,
        at,
        oldId,
      );
      // v9: THE ABOUT-ME MARK TRAVELS with the memory to its successor, unless
      // the successor was given its own — a revision is still the same memory.
      carryAboutMark(this.ops, oldId, created.id);
      carryWriteFacts(this.ops, oldId, created.id);
      const born = this.craftBornInto(oldId, created.id);
      return { doc: born === null ? created : { ...created, meta: born }, newId: created.id, saw: row.content_hash, at };
    });
    this.note({ did: "born", id: newId });
    this.note({ did: "superseded", old: oldId, by: newId, saw, reason, at });
    this.indexOne(doc);
    // The head leaves box 3 as the successor enters it. Box 2 keeps the row,
    // the prose and the forwarding address — this is the INDEX, and the index
    // is the index of the live store (`cache.ts#deindexDoc`).
    this.deindexOne(oldId);
    this.emit("store.supersede", oldId, { successor: newId, reason });
    return newId;
  }

  /**
   * A REVISE THAT KEEPS WHAT IT REPLACES AS ITS OWN ENTRY (2026-12-26): the
   * earlier words go in as a row that is archived from birth, and the revise
   * lands with them or not at all, so the two are never live side by side. The
   * entry is not indexed, as no archived row is. `earlier` is asked inside the
   * transaction, so what it reads is what the revise replaces, whatever another
   * process wrote before it; null keeps nothing, and the revise lands alone.
   */
  reviseKeeping(id: string, patch: Parameters<Store["revise"]>[1], earlier: () => PutInput | null, reason: string): { version: number; earlier: string | null } {
    let entry: PutInput | null = null;
    const out = this.mutate("reviseKeeping", () => {
      entry = earlier();
      const kept = entry === null ? null : this.insertOne(entry).id;
      if (kept !== null) this.ops.run("UPDATE memories SET archived = 1, archived_reason = ? WHERE id = ?", reason, kept);
      if (kept !== null) this.note({ did: "born", id: kept });
      return { version: this.revise(id, patch), earlier: kept };
    });
    const put = entry as PutInput | null;
    if (put !== null && out.earlier !== null) this.emit("store.put", out.earlier, { type: put.type, kind: put.kind, archived: reason });
    return out;
  }

  /** Archive is a state, not a deletion: the id stays resolvable (§4.2 G3). */
  archive(id: string, reason: string, opts: { authoredAt?: number } = {}): void {
    this.mutate("archive", () => {
      this.requireRow(id);
      this.ops.run(
        "UPDATE memories SET archived = 1, archived_reason = ?, updated_at = ? WHERE id = ?",
        reason,
        authoredOr(opts.authoredAt, this.nowFn()),
        id,
      );
    });
    this.note({ did: "archived", id, reason, at: this.row(id)?.updated_at ?? this.nowFn() });
    // Out of the index, not out of the store: `read`, `resolve` and the version
    // chain are untouched. An archived row was never deliverable — `activate`
    // discards the hit — and while it stayed indexed it went on voting on
    // rarity against a live denominator (`cache.ts#deindexDoc`, I13).
    this.deindexOne(id);
    this.emit("store.archive", id, { reason });
  }

  /**
   * Physics-only bookkeeping. It never rewrites prose, which is why v1's
   * "strength-only exemption to archive-on-overwrite" is not ported: with physics in
   * box 2 the exemption is structural rather than a line-level diff (see NOTES.md).
   */
  updatePhysics(id: string, patch: Partial<MemoryPhysics>): void {
    this.mutate("updatePhysics", () => {
      this.requireRow(id);
      const sets: string[] = [];
      const args: (string | number | null)[] = [];
      const put = (col: string, val: string | number | null) => {
        sets.push(`${col} = ?`);
        args.push(val);
      };
      if (patch.kind !== undefined) put("kind", patch.kind);
      if (patch.salience !== undefined) {
        put("novelty", patch.salience.novelty);
        put("relevance", patch.salience.relevance);
        put("emotional", patch.salience.emotional);
        put("predictive", patch.salience.predictive);
        put("claimed", patch.salience.claimed ?? null);
      }
      if (patch.birthDay !== undefined) put("birth_day", patch.birthDay);
      if (patch.uses !== undefined) put("uses", patch.uses);
      if (patch.lastUsedDay !== undefined) put("last_used_day", patch.lastUsedDay);
      if (patch.reinforcedDays !== undefined) put("reinforced_days", patch.reinforcedDays);
      if (patch.consolidated !== undefined) put("consolidated", patch.consolidated ? 1 : 0);
      if (patch.promotedIdentity !== undefined)
        put("promoted_identity", patch.promotedIdentity ? 1 : 0);
      if (patch.protected !== undefined) put("protected", patch.protected ? 1 : 0);
      if (patch.pressure !== undefined) put("pressure", patch.pressure);
      if (patch.lastChallengedDay !== undefined)
        put("last_challenged_day", patch.lastChallengedDay);
      // v10: the settle's multiplier (physics §5.12). Written only by a settle and its undo.
      if (patch.fade !== undefined) put("fade", patch.fade);
      if (sets.length === 0) return;
      this.ops.run(`UPDATE memories SET ${sets.join(", ")} WHERE id = ?`, ...args, id);
    });
    this.emit("store.physics", id, { fields: Object.keys(patch).join(",") });
  }

  /**
   * Persist one credited use. The crediting RULE is owned entirely by
   * physics.creditUse (§5.5 tier weights, own-write / birth-day / stale-day / same-day
   * refusals, distinct-day counting for §5.3 promotion) — the store applies the
   * verdict absolutely and adds no opinion of its own. One rule, one owner:
   * a second implementation of this arithmetic is exactly the divergence that
   * produced v1's "two clocks" fiction.
   *
   * v8 (2026-09-26): a credited use is ALSO asked whether it is a RETURN
   * (`physics.creditReturn`, §5.11) — in the same transaction, with the one fact
   * only the store holds: whether the memory was SHOWING in the wake's hints
   * lane on this day (`wake_display`). A return is recorded as a `returns` row
   * and the aggregate columns are recomputed from the table. The use itself is
   * credited exactly as before either way.
   */
  reinforce(
    id: string,
    day: number,
    tier: UseTier = "referenced",
    opts: {
      /**
       * The use came from recall SURFACING the memory on this turn's own cue
       * (a quoted loud candidate), not from an id the model could have read
       * off the wake: organic whatever the hints lane was showing, so the
       * display check is skipped. Absent — every other caller — the display
       * decides.
       */
      cued?: boolean;
      /**
       * The session the use came in (2026-10-11, Group 3 part A): written on
       * the return it earns (`returns.session`), so the core's recurrence
       * lane can count sessions. Absent: NULL, as every return before.
       */
      session?: string | null;
      /**
       * A lower tier this memory was credited at earlier THIS lived day, which
       * this use lifts (`physics.creditUse`, 2026-10-11). The caller that
       * recorded the earlier credit knows it (recall's gate state, for its own
       * session). Absent, an `engaged` credit today is still found by its
       * return row, so another session's open lifts it too.
       */
      upgradeFrom?: UseTier;
      /**
       * A RATING OF THE BELIEFS SLOT (wave 2 lane E, 2026-10-22): the one door
       * by which a belief is credited a USE — once a lived day, as any memory
       * — and never support (the support arm reads `support`, not `uses`).
       * Never a belief about me or us: one marked so is refused here; the
       * self subject is the caller's check (`Schemas#aboutMeBelief`). Absent:
       * a belief is credited nothing, as before.
       */
      beliefSlot?: boolean;
    } = {},
  ): CreditOutcome & { ret: ReturnOutcome | null } {
    // A use is an act of its own, whoever asked: recorded with or without a door round it.
    if (this.bare()) return this.door(() => this.reinforce(id, day, tier, opts));
    const outcome = this.mutate("reinforce", () => {
      const row = this.requireRow(id);
      let physics = rowToPhysics(row);
      // A BELIEF IS EARNED BY SUPPORT ALONE (lane C, physics §5.13): shown,
      // opened, quoted or drawn on, it is credited nothing — the shown → used →
      // stronger loop. Since lane E a RATING of the beliefs slot is a plain use
      // (`beliefSlot`), never for a belief about me or us; it still never
      // reaches the support arm, which reads `support`, not `uses`.
      if (physics.belief === true && (opts.beliefSlot !== true || row.about === "me" || row.about === "us")) {
        const unchanged = { uses: physics.uses, lastUsedDay: physics.lastUsedDay, reinforcedDays: physics.reinforcedDays ?? 0 };
        return { credited: false, reason: "a-belief" as const, w: 0, next: unchanged, ret: null };
      }
      const upgradeFrom = opts.upgradeFrom ?? this.partialToday(id, day, row.last_used_day, tier) ?? this.usedElsewhere(id, day, row.last_used_day, tier);
      // THE WRITING SESSION (2026-10-24, R2; physics `OWN_WRITE_GATE`): a fact
      // only the row holds, handed to physics as the display is. The session
      // that wrote it is its origin, or the writer of a write-up
      // (`writtenUpBy`), whose reply carried the words. Unknown — the memory
      // has no origin session, or the use came with no session (a schemas
      // mention, a reminder's occurrence) — physics keeps the birth-day rule.
      const ownWrite = this.ownWrite(row, opts.session ?? null);
      const verdict = creditUse(physics, day, tier, {
        ...(upgradeFrom === undefined ? {} : { upgradeFrom }),
        ...(ownWrite === undefined ? {} : { ownWrite }),
      });
      let ret: ReturnOutcome | null = null;
      if (verdict.credited) {
        this.ops.run(
          `UPDATE memories
              SET uses = ?, last_used_day = ?, reinforced_days = ?
            WHERE id = ?`,
          verdict.next.uses,
          verdict.next.lastUsedDay,
          verdict.next.reinforcedDays,
          id,
        );
        // AN OPEN THREAD'S LAST REAL USE (2026-10-22, the review of #592, G1):
        // every credited use but the glimpse writes its lived day into an
        // open memory's meta (`reads-memories.ts#OPEN_USED_DAY_META`), which
        // the carry reads — the returns table cannot, when a reflection's
        // return earlier that day refused this use one of its own. Meta is
        // JSON: no schema bump, no version row (a use is not a revision).
        if (tier !== "shown") {
          this.ops.run(
            `UPDATE memories SET meta = json_set(meta, '$.${memoryReads.OPEN_USED_DAY_META}', ?)
              WHERE id = ? AND meta LIKE '%"unresolved":true%' AND json_valid(meta)`,
            day,
            id,
          );
        }
        // A PARTIAL USE (2026-10-11 engaged; 2026-10-19 a glimpse, a rating
        // of 1) is a return of its own source, outside the core lanes. A use
        // that LIFTS today's partial credit takes that return back first, so
        // the day's one return is the higher one.
        const fromSource = upgradeFrom === undefined ? null : partialSourceOf(upgradeFrom);
        if (fromSource !== null && upgradeFrom !== tier) {
          this.ops.run("DELETE FROM returns WHERE memory_id = ? AND day = ? AND source = ?", id, day, fromSource);
          this.recomputeReturns(id);
          physics = rowToPhysics(this.requireRow(id));
        }
        const partial = partialSourceOf(tier);
        ret =
          partial !== null
            ? creditReturn(physics, day, { source: partial, since: this.spacingSince(id), ...(ownWrite === undefined ? {} : { ownWrite }) })
            : creditReturn(physics, day, {
                source: "awake",
                tierWeight: verdict.w,
                onDisplay: opts.cued !== true && this.shownInHints(id, day),
                since: this.spacingSince(id),
                ...(ownWrite === undefined ? {} : { ownWrite }),
              });
        if (ret.counted) this.writeReturn(id, day, ret, null, opts.session ?? null);
        // A PARTIAL CREDIT ON A DAY THAT ALREADY COUNTED A RETURN (a dream's
        // or a reflection's at the start of the lived day — review of #525):
        // its row is still written, at weight 0, so `partialToday` can read the
        // day's tier and another session's fuller use lifts it. Without it, a
        // glimpse after the night's dream refused every later use that day.
        // Weight 0 adds nothing to `returns`; the lane columns read only
        // `awake` / `reflection`.
        // Since R2 (2026-10-24) the same holds for a partial credit another
        // session earned on the memory's birth day (refused `birth-day` as a
        // return: no gap from birth).
        else if (partial !== null && (ret.reason === "already-returned-today" || ret.reason === "birth-day")) {
          this.writeReturn(id, day, { ...ret, weight: 0 }, null, opts.session ?? null);
        }
        this.markUse(id, day, tier, opts, ret);
      }
      return { ...verdict, ret };
    });
    this.emit("store.reinforce", id, {
      credited: outcome.credited,
      reason: outcome.reason,
      day,
      tier,
      returned: outcome.ret?.counted ?? false,
      returnReason: outcome.ret?.reason ?? null,
    });
    return outcome;
  }

  /** A use credited here, as the day's shared mark (sync). It goes out only when it is the day's strongest. */
  private markUse(id: string, day: number, tier: UseTier, opts: { cued?: boolean; session?: string | null }, ret: ReturnOutcome | null): void {
    const tables = new SyncTables(this.ops);
    if (this.applying || !tables.on()) return;
    const on = this.dateOfLivedDay(day) ?? this.today();
    const at = this.nowFn();
    const session = opts.session ?? null;
    const cued = opts.cued === true;
    if (!tables.addUse({ memoryId: id, date: on, tier, at, computer: tables.computer(), session, cued })) return;
    this.ops.run("UPDATE sync_uses SET credited_tier = ?, credited_day = ? WHERE memory_id = ? AND date = ?", tier, day, id, on);
    const onDisplay = ret?.reason === "on-display" ? { onDisplay: true } : {};
    this.note({ did: "used", draft: { kind: "use", at, payload: { id, on, tier, session, cued, ...onDisplay } } });
  }

  /** The tier another computer's mark was credited at on `day`, when this use is above it: the day's one credit is lifted, not refused. */
  private usedElsewhere(id: string, day: number, lastUsedDay: number, tier: UseTier): UseTier | undefined {
    if (lastUsedDay !== day) return undefined;
    const tables = new SyncTables(this.ops);
    if (!tables.on()) return undefined;
    const from = this.ops.get<{ credited_tier: string }>(
      "SELECT credited_tier FROM sync_uses WHERE memory_id = ? AND credited_day = ? AND credited_tier IS NOT NULL AND computer IS NOT ? ORDER BY date DESC LIMIT 1",
      id, day, tables.computer(),
    )?.credited_tier as UseTier | undefined;
    return from !== undefined && USE_TIER_WEIGHT[tier] > USE_TIER_WEIGHT[from] ? from : undefined;
  }

  /**
   * A USE ON A DATE, from whichever computer it happened on (2027-01-01, Mike:
   * uses travel, one mark per memory per day, joined across computers). The
   * marks are shared and the arithmetic is each store's own. Any order, any
   * number of times.
   *
   * WHAT THIS STORE MAKES OF ONE: the computer it happened on has already asked
   * whether it counts (its own writing session, a belief, its birth day), so it
   * isn't asked again here. A date new to this store adds its weight and a
   * reinforced day; a stronger mark for a date already credited adds the
   * difference. It lands on the lived day that date was here, and one that
   * comes late never moves `last_used_day` back. Two dates can be one lived day
   * here (this computer was off), and both count, as they do where they were
   * lived.
   *
   * REFUSED, the mark still kept: a date whose lived day holds a credit no mark
   * explains, which is one from before sync was on. `credited` is null with
   * sync off, and when nothing changed.
   */
  creditMark(mark: UseMark & { readonly onDisplay?: boolean }): { readonly changed: boolean; readonly credited: CreditOutcome | null } {
    return this.mutate("creditMark", () => {
      const row = this.requireRow(mark.memoryId);
      const tables = new SyncTables(this.ops);
      const changed = tables.addUse(mark);
      const use = tables.use(mark.memoryId, mark.date);
      if (!changed || use === undefined || !tables.on()) return { changed, credited: null };
      const from = use.credited_tier as UseTier | null;
      const w = USE_TIER_WEIGHT[mark.tier];
      const gain = w - (from === null ? 0 : USE_TIER_WEIGHT[from]);
      const day = use.credited_day ?? Math.max(row.birth_day, this.livedDayOn(mark.date));
      const unchanged = { uses: row.uses, lastUsedDay: row.last_used_day, reinforcedDays: row.reinforced_days };
      // The same tier, told by an earlier use: the mark is joined, the credit stands.
      if (gain <= 0) return { changed, credited: { credited: false, reason: w <= 0 ? "ignorable-tier" as const : "already-credited-today" as const, w, next: unchanged } };
      if (from === null && day === row.last_used_day && row.reinforced_days > 0 && this.ops.get("SELECT 1 FROM sync_uses WHERE memory_id = ? AND credited_day = ?", mark.memoryId, day) === undefined) {
        return { changed, credited: { credited: false, reason: "already-credited-today" as const, w, next: unchanged } };
      }
      const next = { uses: row.uses + gain, lastUsedDay: Math.max(row.last_used_day, day), reinforcedDays: row.reinforced_days + (from === null ? 1 : 0) };
      this.ops.run("UPDATE memories SET uses = ?, last_used_day = ?, reinforced_days = ? WHERE id = ?", next.uses, next.lastUsedDay, next.reinforcedDays, mark.memoryId);
      this.ops.run("UPDATE sync_uses SET credited_tier = ?, credited_day = ? WHERE memory_id = ? AND date = ?", mark.tier, day, mark.memoryId, mark.date);
      this.returnFromMark(mark, day, from);
      return { changed, credited: { credited: true, reason: "credited" as const, w, next } };
    });
  }

  /** The return an arriving use earns here, spaced from what stood before its day; none on a day that has one. */
  private returnFromMark(mark: UseMark & { readonly onDisplay?: boolean }, day: number, from: UseTier | null): void {
    const id = mark.memoryId;
    const lifted = from === null ? null : partialSourceOf(from);
    if (lifted !== null) {
      this.ops.run("DELETE FROM returns WHERE memory_id = ? AND day = ? AND source = ?", id, day, lifted);
      this.recomputeReturns(id);
    }
    const all = this.returnsOf(id);
    if (all.some((r) => r.day === day && r.source !== "dream")) return;
    const last = (of: (source: string) => boolean): number | null => all.filter((r) => r.day < day && of(r.source)).reduce<number | null>((m, r) => Math.max(m ?? r.day, r.day), null);
    const lane = (s: string): boolean => s === "awake" || s === "reflection";
    const partial = partialSourceOf(mark.tier);
    const ret = creditReturn(
      { ...rowToPhysics(this.requireRow(id)), lastReturnDay: last(lane), lastDreamDay: last((s) => s === "dream") },
      day,
      {
        source: partial ?? "awake",
        since: last((s) => !lane(s) && s !== "dream"),
        ...(partial === null ? { tierWeight: USE_TIER_WEIGHT[mark.tier], onDisplay: mark.onDisplay === true } : {}),
      },
    );
    if (ret.counted) this.writeReturn(id, day, ret, null, mark.session ?? null);
  }

  /**
   * WHAT A MEMORY HAD GATHERED ON ANOTHER COMPUTER before the two stores met
   * (2027-01-01, sync; the first merge alone sends it). Joined to what is here
   * so that taking it twice, or both ways round, changes nothing the second
   * time: an earlier version already here is not written again, counts take the
   * larger, flags the one that is set, a settle's fade the lower, and the two
   * instants only ever move earlier.
   *
   * Dates come, lived days are this store's own (`livedDayOn`): the birth day
   * is left as it is, and `bornAt` doesn't move it. True for what changed.
   */
  adoptHistory(
    id: string,
    history: {
      readonly earlier?: readonly VersionAsWritten[];
      readonly strength?: StrengthCarried;
      /** When the earlier of two copies was written: moves `created_at` back, never forward. */
      readonly bornAt?: number;
      /** The same for `learned_on`. */
      readonly learnedOn?: string;
    },
  ): { versions: number; strength: boolean; born: boolean } {
    const out = this.mutate("adoptHistory", () => {
      const row = this.requireRow(id);
      const versions = (history.earlier ?? []).filter((v) => this.insertVersion(id, v)).length;
      let strength = false;
      const c = history.strength;
      if (c !== undefined) {
        const day = c.lastUsedOn === null ? null : this.livedDayOn(c.lastUsedOn);
        const next = [
          Math.max(row.uses, c.uses),
          Math.max(row.reinforced_days, c.reinforcedDays),
          Math.max(row.last_used_day, day ?? row.last_used_day),
          Math.max(row.consolidated, c.consolidated ? 1 : 0),
          Math.max(row.promoted_identity, c.promotedIdentity ? 1 : 0),
          Math.max(row.protected, c.protected ? 1 : 0),
          Math.max(row.legacy, c.legacy ? 1 : 0),
          Math.min(row.fade, c.fade),
        ];
        const had = [row.uses, row.reinforced_days, row.last_used_day, row.consolidated, row.promoted_identity, row.protected, row.legacy, row.fade];
        strength = next.some((v, i) => v !== had[i]);
        if (strength) {
          this.ops.run(
            `UPDATE memories SET uses = ?, reinforced_days = ?, last_used_day = ?, consolidated = ?, promoted_identity = ?, protected = ?, legacy = ?, fade = ?
              WHERE id = ?`,
            ...next,
            id,
          );
        }
        for (const r of c.returned ?? []) {
          const on = this.livedDayOn(r.on);
          if (this.ops.get("SELECT 1 FROM returns WHERE memory_id = ? AND day = ? AND source = ?", id, on, r.source) !== undefined) continue;
          this.ops.run(
            "INSERT INTO returns (memory_id, day, source, weight, gap, dream_id, at, session) VALUES (?, ?, ?, ?, 0, NULL, ?, ?)",
            id, on, r.source, r.weight, startOfLocalDay(r.on, this.zone()), r.session,
          );
          strength = true;
        }
        if ((c.returned ?? []).length > 0) this.recomputeReturns(id);
      }
      const bornAt = history.bornAt !== undefined && Number.isFinite(history.bornAt) && row.created_at !== null && history.bornAt < row.created_at ? history.bornAt : row.created_at;
      const learnedOn = history.learnedOn !== undefined && isDay(history.learnedOn) && history.learnedOn < row.learned_on ? history.learnedOn : row.learned_on;
      const born = bornAt !== row.created_at || learnedOn !== row.learned_on;
      if (born) this.ops.run("UPDATE memories SET created_at = ?, learned_on = ? WHERE id = ?", bornAt, learnedOn, id);
      return { versions, strength, born };
    });
    if (out.versions > 0 || out.strength || out.born) this.emit("store.history.adopted", id, out);
    return out;
  }

  /**
   * ONE MORE VERSION OF A MEMORY'S WORDS, its live ones untouched: a correction
   * made on another computer that a later one had already passed. False when
   * that version is here already.
   */
  keepVersion(id: string, version: VersionAsWritten): boolean {
    const added = this.mutate("keepVersion", () => {
      this.requireRow(id);
      return this.insertVersion(id, version);
    });
    if (added) this.emit("store.version.kept", id, { reason: version.reason });
    return added;
  }

  /** Inside a write. The same words that stopped standing at the same instant are one version. */
  private insertVersion(id: string, v: VersionAsWritten): boolean {
    const body = bodyForStorage(v.body, id);
    const hash = hashText(body);
    const had = this.ops.get(
      "SELECT 1 FROM versions WHERE memory_id = ? AND content_hash = ? AND archived_at = ? AND reason = ? AND title IS ?",
      id, hash, v.archivedAt, v.reason, v.title,
    );
    if (had !== undefined) return false;
    const last = this.ops.get<{ n: number | null }>("SELECT MAX(seq) AS n FROM versions WHERE memory_id = ?", id)?.n ?? 0;
    const seq = Math.max(last, this.requireRow(id).revision) + 1;
    this.ops.run(
      `INSERT INTO versions
         (memory_id, seq, reason, version_day, archived_at, content_hash, successor_id,
          title, body, meta, learned_on, happened_on, created_at, model, event_date,
          occurred_on, said_by, status)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, seq, v.reason, this.livedDayOn(localDate(v.archivedAt, this.zone())), v.archivedAt, hash,
      v.title, body, serializeMeta({ ...v.meta }, id), v.learnedOn, v.happenedOn, v.writtenAt, v.model, v.eventDate,
      v.occurredOn, v.saidBy, v.status,
    );
    // The next correction here takes the number after it.
    this.ops.run("UPDATE memories SET revision = ? WHERE id = ?", seq, id);
    // In the order the words stopped standing, whatever order they came in.
    const rows = this.ops.all<{ seq: number; archived_at: number }>("SELECT seq, archived_at FROM versions WHERE memory_id = ? ORDER BY seq", id);
    const seqs = rows.map((r) => r.seq);
    const sorted = [...rows].sort((x, y) => x.archived_at - y.archived_at || x.seq - y.seq);
    if (sorted.some((r, i) => r.seq !== seqs[i])) {
      this.ops.run("UPDATE versions SET seq = -seq WHERE memory_id = ?", id);
      sorted.forEach((r, i) => this.ops.run("UPDATE versions SET seq = ? WHERE memory_id = ? AND seq = ?", seqs[i] as number, id, -r.seq));
    }
    return true;
  }

  /**
   * WHICH OF THIS STORE'S LIVED DAYS A DATE WAS (2027-01-01, sync): the last
   * one it had lived by the end of that date, so a date this computer was off
   * is the day before it. Read off what is dated here already: the event log,
   * then, for dates older than it keeps, returns and births. A date from before
   * any of them is the first lived day there is; none is past today's.
   */
  livedDayOn(date: string): number {
    const today = this.livedDay();
    if (!isDay(date) || date >= (this.getMeta("lastActiveDate") || this.today())) return today;
    const end = startOfLocalDay(addDays(date, 1), this.zone());
    const logged = this.ops.get<{ day: number }>("SELECT day FROM events WHERE at < ? ORDER BY seq DESC LIMIT 1", end)?.day;
    if (logged !== undefined) return Math.min(logged, today);
    const older = this.ops.get<{ upTo: number | null; least: number | null }>(
      `SELECT MAX(CASE WHEN at < ? THEN day END) AS upTo, MIN(day) AS least FROM (
         SELECT at, day FROM returns UNION ALL
         SELECT created_at AS at, birth_day AS day FROM memories WHERE created_at IS NOT NULL)`,
      end,
    );
    return Math.min(older?.upTo ?? older?.least ?? today, today);
  }

  /** The date a lived day began here, for what has to travel as one. Null when nothing dated says. */
  dateOfLivedDay(day: number): string | null {
    if (day === this.livedDay()) {
      const last = this.getMeta("lastActiveDate");
      if (last !== undefined && isDay(last)) return last;
    }
    const at =
      this.ops.get<{ at: number | null }>("SELECT MIN(at) AS at FROM events WHERE day = ?", day)?.at ??
      this.ops.get<{ at: number | null }>("SELECT MAX(at) AS at FROM returns WHERE day = ?", day)?.at ??
      this.ops.get<{ at: number | null }>("SELECT MAX(created_at) AS at FROM memories WHERE birth_day = ?", day)?.at;
    return at === undefined || at === null ? null : localDate(at, this.zone());
  }

  /**
   * A DREAM REPLAY (physics §5.11): a return worth `DREAM_RETURN_WEIGHT` of an
   * awake one, spacing-scaled, at most once per dream per memory — and never a
   * USE: `uses`, `lastUsedDay` and the rep arm are untouched, and the core
   * lanes do not count it. Tagged with the dream's id so undoing the dream
   * removes it (`retractDreamReturns`).
   */
  replayReturn(id: string, day: number, dreamId: string): ReturnOutcome {
    const outcome = this.mutate("replayReturn", () => {
      const row = this.requireRow(id);
      if (rowToPhysics(row).belief === true) return beliefReturnRefused("dream");
      const ret = creditReturn(rowToPhysics(row), day, { source: "dream", since: this.spacingSince(id) });
      if (ret.counted) this.writeReturn(id, day, ret, dreamId);
      return ret;
    });
    this.emit("store.replay", id, { counted: outcome.counted, reason: outcome.reason, day, dream: dreamId });
    return outcome;
  }

  /**
   * A REFLECTION RETURN (physics §5.11, v9, 2026-09-27): the waking self after
   * a dream deliberately revisited this memory and cited it. An awake return —
   * it counts toward the core lanes — though the reflection was HANDED the
   * memory: on display by construction, counted on purpose (physics CONTRACT
   * §5.11). At most once per lived day per memory, and at most once every
   * `REFLECTION_SPACING_DAYS` per memory, so a reflection cannot carry a
   * memory through the slow lane by citing it every night. Not a use: `uses`
   * and `lastUsedDay` are untouched. No dream id: undoing the dream does not
   * take back what was lived awake after it.
   */
  reflectReturn(id: string, day: number, opts: { session?: string | null } = {}): ReturnOutcome {
    const outcome = this.mutate("reflectReturn", () => {
      const row = this.requireRow(id);
      if (rowToPhysics(row).belief === true) return beliefReturnRefused("reflection");
      const last =
        this.ops.get<{ d: number | null }>("SELECT MAX(day) AS d FROM returns WHERE memory_id = ? AND source = 'reflection'", id)?.d ??
        null;
      const ret = creditReturn(rowToPhysics(row), day, {
        source: "reflection",
        since: this.spacingSince(id),
        lastReflectionDay: last,
      });
      // The reflection's id is its session (2026-10-11, the recurrence lane).
      if (ret.counted) this.writeReturn(id, day, ret, null, opts.session ?? null);
      return ret;
    });
    this.emit("store.reflect", id, { counted: outcome.counted, reason: outcome.reason, day });
    return outcome;
  }

  /**
   * Whether `session` wrote this memory (physics `OWN_WRITE_GATE`, R2,
   * 2026-10-24): its origin session, or the writer of a write-up. Undefined
   * when it cannot be told — no crediting session, or no origin session on
   * the row — and physics then keeps the old birth-day refusal. The unbound
   * server's shared id (`UNBOUND_SESSION`, "mcp") names no session, on either
   * side: a memory an unbound server wrote may be the crediting session's own
   * (its hooks know the real id), so it is unknown too (review of #610).
   */
  private ownWrite(row: { origin_session: string | null; meta: string | null }, session: string | null): boolean | undefined {
    if (!isKnownSession(session) || !isKnownSession(row.origin_session)) return undefined;
    if (row.origin_session === session) return true;
    if (row.meta !== null && row.meta.includes(WRITTEN_UP_BY_META_KEY)) {
      try {
        const meta = JSON.parse(row.meta) as Record<string, unknown>;
        if (meta[WRITTEN_UP_BY_META_KEY] === session) return true;
      } catch {
        // Unreadable meta says nothing about a write-up.
      }
    }
    return false;
  }

  /**
   * The last day of a return the physics fields do not carry, which spacing
   * still measures from (the lanes never read it): a LEGACY return the v8
   * upgrade credited, or an ENGAGED one (2026-10-11, `drewOn` — no column, so
   * "spaced like the others" reads it off the table).
   */
  private spacingSince(id: string): number | null {
    return (
      this.ops.get<{ d: number | null }>(
        `SELECT MAX(day) AS d FROM returns WHERE memory_id = ? AND source IN ('legacy', ${PARTIAL_SOURCES_SQL})`,
        id,
      )?.d ?? null
    );
  }

  /**
   * The PARTIAL tier today's credit for this memory stood at — `engaged`
   * (2026-10-11), or since 2026-10-19 `shown` / `ontopic` — when its return
   * row says so and a use above that tier would lift it; otherwise undefined.
   * Only a partial credit writes that row, and a lift deletes it, so its
   * presence on a day the memory was used means the day stands at that tier.
   * Not seen: a partial credit whose return was refused (another return
   * already counted that day) — that lift is left to the gate state of the
   * session that gave it.
   */
  private partialToday(id: string, day: number, lastUsedDay: number, tier: UseTier): UseTier | undefined {
    if (lastUsedDay !== day) return undefined;
    const rows = this.ops.all<{ source: string }>(
      `SELECT source FROM returns WHERE memory_id = ? AND day = ? AND source IN (${PARTIAL_SOURCES_SQL})`,
      id,
      day,
    );
    // The day's partial credit, read back exactly from its source (2026-10-19:
    // a glimpse lifts by 0.9, not by an engaged credit's 0.5).
    let from: UseTier | undefined;
    for (const r of rows) {
      const t = PARTIAL_RETURN_SOURCES[r.source as keyof typeof PARTIAL_RETURN_SOURCES];
      if (t !== undefined && (from === undefined || USE_TIER_WEIGHT[t] > USE_TIER_WEIGHT[from])) from = t;
    }
    return from !== undefined && USE_TIER_WEIGHT[tier] > USE_TIER_WEIGHT[from] ? from : undefined;
  }

  /** Insert one `returns` row and bring the aggregate columns in line with the table. */
  private writeReturn(id: string, day: number, ret: ReturnOutcome, dreamId: string | null, session: string | null = null): void {
    this.ops.run(
      `INSERT OR IGNORE INTO returns (memory_id, day, source, weight, gap, dream_id, at, session)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      day,
      ret.source,
      ret.weight,
      Number.isFinite(ret.gap) ? ret.gap : 0,
      dreamId,
      this.nowFn(),
      session,
    );
    this.recomputeReturns(id);
  }

  /**
   * The aggregate columns FROM the `returns` table — the one place they are
   * written, so a removed dream's replays or a carried history can never leave
   * the physics disagreeing with its own evidence.
   *
   * v9 (2026-09-27): the LANE columns (`return_days`, `first_return_day`,
   * `last_return_day`) read `awake` AND `reflection` rows — a reflection that
   * deliberately revisits and cites a memory is an awake return (physics
   * §5.11). Dream replays and legacy credits still count toward durability
   * only.
   */
  private recomputeReturns(id: string): void {
    const agg = this.ops.get<{
      total: number | null;
      days: number | null;
      first: number | null;
      last: number | null;
      dream: number | null;
    }>(
      `SELECT SUM(weight) AS total,
              COUNT(DISTINCT CASE WHEN source IN ('awake', 'reflection') THEN day END) AS days,
              MIN(CASE WHEN source IN ('awake', 'reflection') THEN day END) AS first,
              MAX(CASE WHEN source IN ('awake', 'reflection') THEN day END) AS last,
              MAX(CASE WHEN source = 'dream' THEN day END) AS dream
         FROM returns WHERE memory_id = ?`,
      id,
    );
    this.ops.run(
      `UPDATE memories
          SET returns = ?, return_days = ?, first_return_day = ?, last_return_day = ?, last_dream_day = ?
        WHERE id = ?`,
      agg?.total ?? 0,
      agg?.days ?? 0,
      agg?.first ?? null,
      agg?.last ?? null,
      agg?.dream ?? null,
      id,
    );
  }

  /** One memory's counted returns, oldest first. A read. */
  returnsOf(id: string): ReturnRow[] {
    return this.ops.all<ReturnRow>("SELECT * FROM returns WHERE memory_id = ? ORDER BY day, source", id);
  }

  /**
   * Returns counted since a moment (UTC ms) or a lived day, by source — for
   * `fired`, the mechanism lights and the dashboard. With neither, all of them.
   */
  returnCounts(
    filter?: { sinceAt?: number; sinceDay?: number },
  ): {
    awake: number;
    dream: number;
    /** v9: returns a reflection counted (also lane returns, beside `awake`). */
    reflection: number;
    memories: number;
  } {
    return memoryReads.returnCounts(this, filter);
  }

  // ── what the wake's hints lane showed (v8) ─────────────────────────────────

  /**
   * Was this memory SHOWING in the wake's hints lane on lived day `day`? True
   * from the first day of its current showing through the day a publish
   * dropped it: the day it is dropped is ambiguous (a session opened earlier
   * that day still read the old bundle), and #238's reading of that ambiguity —
   * count it as shown — is kept.
   */
  shownInHints(id: string, day: number): boolean {
    const r = this.ops.get<WakeDisplayRow>("SELECT * FROM wake_display WHERE memory_id = ?", id);
    if (r === undefined || r.lane !== "hints") return false;
    if (day < r.first_day) return false;
    return r.closed_day === null || day <= r.closed_day;
  }

  /** Every display row, by memory id. A read (`self/`'s habituation reads it). */
  wakeDisplays(): Map<string, WakeDisplayRow> {
    const out = new Map<string, WakeDisplayRow>();
    for (const r of this.ops.all<WakeDisplayRow>("SELECT * FROM wake_display")) out.set(r.memory_id, r);
    return out;
  }

  /**
   * Record what a PUBLISHED bundle kept in its hints lane on lived day `day`:
   * each kept id with the habituation load `self/` computed for it. A kept id
   * already showing extends its showing; a new one opens one; every OTHER
   * showing row still open is closed on `day`. Ids that no longer resolve to a
   * row are skipped. One transaction.
   */
  recordHintDisplay(day: number, kept: readonly { id: string; load: number }[]): void {
    this.mutate("recordHintDisplay", () => {
      const at = this.nowFn();
      const keptIds = new Set<string>();
      for (const k of kept) {
        const row = this.row(k.id);
        if (row === undefined) continue;
        keptIds.add(k.id);
        const prior = this.ops.get<WakeDisplayRow>("SELECT * FROM wake_display WHERE memory_id = ?", k.id);
        const open = prior !== undefined && prior.closed_day === null;
        this.ops.run(
          `INSERT INTO wake_display
             (memory_id, lane, first_day, shown_day, closed_day, load, ever_day, ever_uses, ever_last_used, updated_at)
           VALUES (?, 'hints', ?, ?, NULL, ?, ?, ?, ?, ?)
           ON CONFLICT (memory_id) DO UPDATE SET
             lane = 'hints', first_day = excluded.first_day, shown_day = excluded.shown_day,
             closed_day = NULL, load = excluded.load, updated_at = excluded.updated_at`,
          k.id,
          open ? prior.first_day : day,
          day,
          k.load,
          day,
          row.uses,
          row.last_used_day,
          at,
        );
      }
      for (const r of this.ops.all<WakeDisplayRow>("SELECT * FROM wake_display WHERE closed_day IS NULL")) {
        if (keptIds.has(r.memory_id)) continue;
        this.ops.run("UPDATE wake_display SET closed_day = ?, updated_at = ? WHERE memory_id = ?", day, at, r.memory_id);
      }
    });
    this.emit("store.display", undefined, { day, kept: kept.length });
  }

  // ── merges, and undoing them (v8, `core/dream/`) ───────────────────────────

  /**
   * One original FOLDED INTO an already-written successor — a dream's merge of
   * two or more near-copies. The original keeps its id, its words (a version
   * row carries them, with the successor named) and a forwarding address, and
   * is archived `reason`; nothing is deleted. With `carryReturns`, its return
   * history is copied onto the successor (a return day both had is kept once),
   * so the merged memory is at least as durable as what it was made from.
   */
  supersedeInto(oldId: string, successorId: string, reason: string, opts: { carryReturns?: boolean; authoredAt?: number } = {}): void {
    const told = this.mutate("supersedeInto", () => {
      const row = this.requireRow(oldId);
      this.requireRow(successorId);
      const at = authoredOr(opts.authoredAt, this.nowFn());
      this.ops.run(
        `INSERT INTO versions
           (memory_id, seq, reason, version_day, archived_at, content_hash, successor_id,
            title, body, meta, learned_on, happened_on, created_at, model, event_date,
            occurred_on, said_by, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        oldId,
        row.revision + 1,
        reason,
        this.livedDay(),
        at,
        row.content_hash,
        successorId,
        row.title,
        row.body,
        row.meta,
        row.learned_on,
        row.happened_on,
        row.updated_at ?? row.created_at,
        row.model,
        row.event_date,
        row.occurred_on ?? null,
        row.said_by ?? null,
        row.status ?? null,
      );
      this.ops.run(
        `UPDATE memories SET superseded_by = ?, archived = 1, archived_reason = ?, revision = ?, updated_at = ?
          WHERE id = ?`,
        successorId,
        reason,
        row.revision + 1,
        at,
        oldId,
      );
      // v9: the about-me mark travels too (the first original that has one).
      this.carryMark(oldId, successorId);
      carryWriteFacts(this.ops, oldId, successorId);
      if (opts.carryReturns === true) this.copyReturnsRaw(oldId, successorId);
      return { saw: row.content_hash, at };
    });
    this.note({ did: "superseded", old: oldId, by: successorId, reason, ...told });
    this.deindexOne(oldId);
    this.emit("store.supersede", oldId, { successor: successorId, reason });
  }

  /**
   * The old memory's mark for one that was there already: a marking like any
   * other, by whoever made the old one and of the moment they did, so that it
   * is told and is no later word than that one (`core/sync/`). Made
   * only where the replacement is: on another computer the old memory's mark
   * may be another by then, and each would keep its own. A store that never
   * synced copies it, as it always did.
   */
  private carryMark(fromId: string, toId: string): void {
    if (this.applying) return;
    const from = this.requireRow(fromId);
    const to = this.requireRow(toId);
    const mark = aboutMarkOf(from.about);
    const by = from.about_by as AboutSetter | null;
    if (mark === null || to.about !== null) return;
    const synced = (this.syncRead((t) => t.computer()) ?? null) !== null;
    if (!synced || to.type !== "memory" || rowTombstoned(to) || by === null || !(ABOUT_SETTERS as readonly string[]).includes(by) || (by !== "owner" && isReaderHostRow(to))) carryAboutMark(this.ops, fromId, toId);
    else this.setAbout(toId, mark, { by, at: this.syncRead((t) => aboutHere(t, from).heads.at(-1)?.at) ?? undefined });
  }

  /**
   * What `supersedeInto` carries, WITHOUT the archive (2026-10-11, review of
   * #427): the return history copied (a return day both had is kept once),
   * the about-me mark and the writer's three fields where `toId` has none —
   * the original keeping all of its own. A dream merge's originals stay live,
   * settled `changed` under the merged memory, which is still at least as
   * durable as what it was made from. `returns: false` for a pressure
   * crossing's successor, which `supersede` never gave the old one's returns.
   */
  carryInto(fromId: string, toId: string, opts: { returns?: boolean } = {}): void {
    this.mutate("carryInto", () => {
      this.requireRow(fromId);
      this.requireRow(toId);
      this.carryMark(fromId, toId);
      carryWriteFacts(this.ops, fromId, toId);
      this.craftBornInto(fromId, toId);
      if (opts.returns !== false) this.copyReturnsRaw(fromId, toId);
    });
  }

  private copyReturnsRaw(fromId: string, toId: string): void {
    this.ops.run(
      `INSERT OR IGNORE INTO returns (memory_id, day, source, weight, gap, dream_id, at)
       SELECT ?, day, source, weight, gap, dream_id, at FROM returns WHERE memory_id = ?`,
      toId,
      fromId,
    );
    this.recomputeReturns(toId);
  }

  /**
   * The undo of `supersedeInto`: the original is live again — no forwarding
   * address, not archived — and back in the index. Its version row stays, as
   * history. Refused (a no-op) for a row that is not archived with `reason`.
   */
  restoreSuperseded(oldId: string, reason: string, opts: { authoredAt?: number } = {}): boolean {
    let by: string | null = null;
    const restored = this.mutate("restoreSuperseded", () => {
      const row = this.requireRow(oldId);
      if (row.archived !== 1 || row.archived_reason !== reason) return false;
      this.ops.run(
        `UPDATE memories SET superseded_by = NULL, archived = 0, archived_reason = NULL, updated_at = ?
          WHERE id = ?`,
        authoredOr(opts.authoredAt, this.nowFn()),
        oldId,
      );
      by = row.superseded_by;
      return true;
    });
    if (restored) {
      this.note({ did: "restored", old: oldId, by, reason, at: this.row(oldId)?.updated_at ?? this.nowFn() });
      try {
        this.indexOne(this.readProse(oldId));
      } catch {
        /* a row that will not read stays out of the index; the restore stands */
      }
      this.emit("store.restore", oldId, { reason });
    }
    return restored;
  }

  /** Remove one edge, or put back the weight it had before (a dream's link, undone). */
  restoreEdge(src: string, dst: string, restore: { weight: number; day: number } | null = null): void {
    this.mutate("restoreEdge", () => {
      if (restore === null) {
        this.ops.run("DELETE FROM edges WHERE src = ? AND dst = ?", src, dst);
      } else {
        this.ops.run(
          "UPDATE edges SET weight = ?, last_day = ?, updated_at = ? WHERE src = ? AND dst = ?",
          restore.weight,
          restore.day,
          this.nowFn(),
          src,
          dst,
        );
      }
    });
    this.emit("store.edge.restored", src, { dst, restored: restore !== null });
  }

  /** Delete feelings by id (a dream's feeling-now, undone). */
  retractFeelings(ids: readonly string[]): number {
    const n = this.mutate("retractFeelings", () => {
      let count = 0;
      for (const id of ids) {
        this.ops.run("UPDATE feelings SET beneath_id = NULL WHERE beneath_id = ?", id);
        this.ops.run("DELETE FROM feelings WHERE id = ?", id);
        count += this.ops.get<{ n: number }>("SELECT changes() AS n")?.n ?? 0;
      }
      return count;
    });
    this.emit("store.feelings.retracted", undefined, { count: n });
    return n;
  }

  /** Delete a dream's replays and recompute each memory's returns from what is left. */
  retractDreamReturns(dreamId: string): number {
    const n = this.mutate("retractDreamReturns", () => {
      const ids = this.ops
        .all<{ memory_id: string }>("SELECT DISTINCT memory_id FROM returns WHERE dream_id = ?", dreamId)
        .map((r) => r.memory_id);
      this.ops.run("DELETE FROM returns WHERE dream_id = ?", dreamId);
      for (const id of ids) if (this.row(id) !== undefined) this.recomputeReturns(id);
      return ids.length;
    });
    this.emit("store.replay.retracted", undefined, { dream: dreamId, memories: n });
    return n;
  }

  // ── the core's history (v8) ────────────────────────────────────────────────

  /** Append one core event: a promotion (with its lane), a demotion, a nomination. */
  appendCoreEvent(input: {
    memoryId: string;
    /** v9 adds `about` (a mark set; `reason` is the mark and why) and `told`
     *  (a morning share that cited it was told to the owner). 2026-10-11
     *  (Group 3 part A) adds `reconsidering` (a core memory flagged for a
     *  decision; `reason` is the category) and `reaffirmed` (kept: by a
     *  decision, or because the cause went away). */
    action: "promoted" | "demoted" | "nominated" | "about" | "told" | "reconsidering" | "reaffirmed";
    day: number;
    lane?: string | null;
    reason?: string | null;
    dreamId?: string | null;
    actor?: string | null;
  }): number {
    const seq = this.mutate("appendCoreEvent", () => {
      this.ops.run(
        `INSERT INTO core_events (memory_id, action, day, at, lane, reason, dream_id, actor)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        input.memoryId,
        input.action,
        input.day,
        this.nowFn(),
        input.lane ?? null,
        input.reason ?? null,
        input.dreamId ?? null,
        input.actor ?? null,
      );
      return this.ops.get<{ seq: number }>("SELECT last_insert_rowid() AS seq")?.seq ?? 0;
    });
    if ((input.action === "promoted" || input.action === "demoted" || input.action === "reaffirmed") && input.actor === "owner") {
      this.note({ did: "core", id: input.memoryId, action: input.action, reason: input.reason ?? null, actor: input.actor });
    }
    this.emit("store.core", input.memoryId, { action: input.action });
    return seq;
  }

  /** Core events, newest first, optionally for one memory / one action / since a moment. */
  coreEvents(filter?: { memoryId?: string; action?: string; sinceAt?: number; limit?: number }): CoreEventRow[] {
    return historyReads.coreEvents(this, filter);
  }

  /** Delete a dream's nominations (the undo of its `nominate-core` changes). */
  retractDreamNominations(dreamId: string): number {
    const n = this.mutate("retractDreamNominations", () => {
      this.ops.run("DELETE FROM core_events WHERE dream_id = ? AND action = 'nominated'", dreamId);
      return this.ops.get<{ n: number }>("SELECT changes() AS n")?.n ?? 0;
    });
    this.emit("store.core.retracted", undefined, { dream: dreamId, count: n });
    return n;
  }

  // ── what a memory is about (v9) ──────────────────────────────────────────

  /**
   * SET WHAT A MEMORY IS ABOUT (v9, 2026-09-27) — `me`, `us`, `owner`, `work`
   * or `world` — and record who said so and why in `core_events` (action
   * `about`, `reason` = `<mark> (was <before|unmarked>): <why>`). The mark is descriptive; only `me`,
   * `us` and `owner` make a core candidate. Refuses an unknown mark and a
   * removed or non-memory row by throwing, like every other seam write.
   */
  setAbout(
    id: string,
    mark: AboutMark,
    opts: { by: AboutSetter; day?: number; why?: string | null; dreamId?: string | null; /** Said earlier, of another memory (`carryMark`). */ at?: number | undefined },
  ): { changed: boolean; before: AboutMark | null } {
    if (!(ABOUT_MARKS as readonly string[]).includes(mark)) throw new StoreError("ABOUT_UNKNOWN", { id, mark });
    const out = this.mutate("setAbout", () => {
      const row = this.requireRow(id);
      if (row.type !== "memory" || rowTombstoned(row)) throw new StoreError("ABOUT_NOT_A_MEMORY", { id });
      // A READER'S NOTE ABOUT ITSELF IS NEVER THE COUNTERPART'S IDENTITY (CX2,
      // `core/reader-note.ts`): no `me` or `us` from the writer, a re-mark, the
      // reflection or the dream. The owner's door may still mark it anything.
      if ((mark === "me" || mark === "us") && opts.by !== "owner" && isReaderHostRow(row)) {
        throw new StoreError("ABOUT_READER_SELF", { id, mark });
      }
      const before = aboutMarkOf(row.about);
      this.ops.run("UPDATE memories SET about = ?, about_by = ? WHERE id = ?", mark, opts.by, id);
      const why = (opts.why ?? "").trim();
      this.ops.run(
        `INSERT INTO core_events (memory_id, action, day, at, lane, reason, dream_id, actor)
         VALUES (?, 'about', ?, ?, NULL, ?, ?, ?)`,
        id,
        opts.day ?? this.livedDay(),
        opts.at ?? this.nowFn(),
        // What it was before rides in the reason (owner ruling D2 on #256):
        // doctor counts re-labels, and moves into me/us/owner, off this row.
        `${mark} (was ${before ?? "unmarked"})${why.length > 0 ? `: ${why.slice(0, 300)}` : ""}`,
        opts.dreamId ?? null,
        opts.by,
      );
      return { changed: before !== mark, before };
    });
    this.note({ did: "about", id, why: opts.why ?? null });
    this.emit("store.about", id, { mark, by: opts.by, changed: out.changed });
    return out;
  }

  // ── reflections (v9, `core/dream/reflect.ts`) ─────────────────────────────

  /** Open a reflection: its row, state `begun`. */
  openReflection(input: {
    id: string;
    dreamId?: string | null;
    session?: string | null;
    scope?: string | null;
    day: number;
    date?: string | null;
    model?: string | null;
    questions: readonly string[];
    shown: readonly string[];
    /** One that came from another computer keeps its own moment (`core/sync/`). */
    startedAt?: number;
  }): void {
    this.mutate("openReflection", () => {
      this.ops.run(
        `INSERT INTO reflections (id, dream_id, session, scope, day, date, state, started_at, model, questions, shown, detail)
         VALUES (?, ?, ?, ?, ?, ?, 'begun', ?, ?, ?, ?, ?)`,
        input.id,
        input.dreamId ?? null,
        input.session ?? null,
        input.scope ?? null,
        input.day,
        input.date ?? null,
        input.startedAt ?? this.nowFn(),
        modelOrNull(input.model ?? undefined),
        JSON.stringify(input.questions),
        JSON.stringify(input.shown),
        // The build that opened it (2026-10-22); every later `detail` keeps one.
        JSON.stringify(withBuild({})),
      );
    });
    this.emit("store.reflection", input.id, { state: "begun", day: input.day });
  }

  /**
   * Change a reflection: close it with its entry, share and citations
   * (`reflected`, stamps `finished_at`), or move its share along
   * (`offered` → `carried` → `told`, stamping `share_at` / `share_session`).
   *
   * `ifShareState` makes it a CLAIM (review of #256, S5): the row changes only
   * if its share is still in that state when the write lands, and the return
   * says whether it did — so two sessions racing to carry one share cannot
   * both carry it. Without it the write always lands (true).
   */
  updateReflection(
    id: string,
    patch: {
      state?: "begun" | "reflected";
      entry?: string | null;
      entryId?: string | null;
      cites?: readonly string[];
      share?: string | null;
      shareCites?: readonly string[];
      shareState?: "none" | "offered" | "carried" | "told";
      shareSession?: string | null;
      pageVersion?: number | null;
      detail?: Record<string, unknown>;
      /** With `state: "reflected"`: when it was finished on the computer it came from. */
      finishedAt?: number;
      ifShareState?: "none" | "offered" | "carried" | "told";
    },
  ): boolean {
    const landed = this.mutate("updateReflection", () => {
      const row = this.ops.get<ReflectionRow>("SELECT * FROM reflections WHERE id = ?", id);
      if (row === undefined) throw new StoreError("ID_UNKNOWN", { id });
      if (patch.ifShareState !== undefined && row.share_state !== patch.ifShareState) return false;
      const at = this.nowFn();
      this.ops.run(
        `UPDATE reflections
            SET state = ?, finished_at = ?, entry = ?, entry_id = ?, cites = ?, share = ?, share_cites = ?,
                share_state = ?, share_at = ?, share_session = ?, page_version = ?, detail = ?
          WHERE id = ?${patch.ifShareState === undefined ? "" : " AND share_state = ?"}`,
        patch.state ?? row.state,
        patch.state === "reflected" ? (patch.finishedAt ?? at) : row.finished_at,
        patch.entry === undefined ? row.entry : patch.entry,
        patch.entryId === undefined ? row.entry_id : patch.entryId,
        patch.cites === undefined ? row.cites : JSON.stringify(patch.cites),
        patch.share === undefined ? row.share : patch.share,
        patch.shareCites === undefined ? row.share_cites : JSON.stringify(patch.shareCites),
        patch.shareState ?? row.share_state,
        patch.shareState === undefined || patch.shareState === row.share_state ? row.share_at : at,
        patch.shareSession === undefined ? row.share_session : patch.shareSession,
        patch.pageVersion === undefined ? row.page_version : patch.pageVersion,
        // A new `detail` replaces the old whole, so it carries the build that wrote it (2026-10-22).
        patch.detail === undefined ? row.detail : JSON.stringify(withBuild(patch.detail)),
        id,
        ...(patch.ifShareState === undefined ? [] : [patch.ifShareState]),
      );
      return patch.ifShareState === undefined ? true : (this.ops.get<{ n: number }>("SELECT changes() AS n")?.n ?? 0) > 0;
    });
    if (landed) this.emit("store.reflection", id, { state: patch.state ?? null, share: patch.shareState ?? null });
    return landed;
  }

  /** One reflection's row. */
  reflection(id: string): ReflectionRow | undefined {
    return this.ops.get<ReflectionRow>("SELECT * FROM reflections WHERE id = ?", id);
  }

  /** Reflections, newest first; optionally only one dream's. */
  reflections(filter?: { limit?: number; dreamId?: string }): ReflectionRow[] {
    return historyReads.reflections(this, filter);
  }

  /** How many reflections the store holds, counted in SQL — so a caller that wants every one (`export --markdown`) can ask for exactly that many. */
  reflectionCount(): number {
    return this.ops.get<{ n: number }>("SELECT COUNT(*) AS n FROM reflections")?.n ?? 0;
  }

  /**
   * A core memory's STANDING (2026-10-11, Group 3 part A): its latest
   * promotion, demotion, flag or reaffirmation — `reconsidering` while it is
   * being reconsidered — or undefined when none was ever written. A read.
   */
  coreStanding(id: string): CoreEventRow | undefined {
    return this.ops.get<CoreEventRow>(
      "SELECT * FROM core_events WHERE memory_id = ? AND action IN ('promoted', 'demoted', 'reconsidering', 'reaffirmed') ORDER BY seq DESC LIMIT 1",
      id,
    );
  }

  /**
   * THE CORE MEMORIES BEING RECONSIDERED (2026-10-11): every live
   * identity-band memory whose standing is a `reconsidering` flag, oldest
   * flag first, with the flag's day and reason. One read; the wake, the
   * dashboard and the reflection list it.
   */
  coreReconsidering(): { id: string; day: number; reason: string | null; at: number }[] {
    return historyReads.coreReconsidering(this);
  }

  /** True when the owner's latest word on this memory's core membership is a demotion. */
  coreDemoted(id: string): boolean {
    const last = this.ops.get<{ action: string }>(
      "SELECT action FROM core_events WHERE memory_id = ? AND action IN ('promoted', 'demoted') ORDER BY seq DESC LIMIT 1",
      id,
    );
    return last?.action === "demoted";
  }

  // ── contradictions (v10, `core/reconsolidation.ts`) ─────────────────────────

  /** One pair. */
  contradiction(id: string): ContradictionRow | undefined {
    if (!this.hasTable("contradictions")) return undefined;
    return this.ops.get<ContradictionRow>("SELECT * FROM contradictions WHERE id = ?", id);
  }

  /** The standing pair between two memories, either order (not withdrawn), newest first. */
  contradictionBetween(x: string, y: string): ContradictionRow | undefined {
    return historyReads.contradictionBetween(this, x, y);
  }

  /**
   * Every standing pair (not withdrawn) that names any of these memories,
   * keyed by memory — one indexed read per id. What recall's labels read.
   */
  contradictionsOf(ids: readonly string[]): Map<string, ContradictionRow[]> {
    return historyReads.contradictionsOf(this, ids);
  }

  /** Pairs, newest first — by state, since a moment (created or changed). */
  contradictions(filter?: { state?: string; sinceAt?: number; limit?: number }): ContradictionRow[] {
    return historyReads.contradictions(this, filter);
  }

  /** The trail, in order: one pair's, or everything since a moment. */
  contradictionSettles(filter?: { pairId?: string; sinceAt?: number; limit?: number }): SettleRow[] {
    return historyReads.contradictionSettles(this, filter);
  }

  /**
   * RECORD A PAIR THAT DISAGREES, unsettled. Idempotent on its two memories:
   * a standing pair between them (unsettled or settled) is returned as it is,
   * never re-opened. Both must be rows in the store; the older is `a`.
   */
  flagContradiction(input: {
    id: string;
    x: string;
    y: string;
    source: string;
    day: number;
    dreamId?: string | null;
    dreamSeq?: number | null;
  }): { id: string; created: boolean; state: string } {
    const out = this.mutate("flagContradiction", () => {
      if (input.x === input.y) throw new StoreError("CONTRADICTION_SAME_MEMORY", { id: input.x });
      const standing = this.contradictionBetween(input.x, input.y);
      if (standing !== undefined) return { id: standing.id, created: false, state: standing.state };
      const [a, b] = olderFirst(this.ageOf(input.x), this.ageOf(input.y));
      const at = this.nowFn();
      this.ops.run(
        `INSERT INTO contradictions
           (id, a, b, state, how, holds, over, via, source, dream_id, dream_seq, flagged_day, raised_day, settled_day, created_at, updated_at)
         VALUES (?, ?, ?, 'unsettled', NULL, NULL, NULL, NULL, ?, ?, ?, ?, NULL, NULL, ?, ?)`,
        input.id,
        a,
        b,
        input.source,
        input.dreamId ?? null,
        input.dreamSeq ?? null,
        input.day,
        at,
        at,
      );
      return { id: input.id, created: true, state: "unsettled" };
    });
    if (out.created) this.note({ did: "flagged", pair: out.id, source: input.source });
    this.emit("store.contradiction", out.id, { action: "flag", created: out.created, source: input.source });
    return out;
  }

  /** What `olderFirst` reads of a memory, insertion order included; throws for an unknown id. */
  private ageOf(id: string): { id: string; birth_day: number; created_at: number | null; rid: number } {
    this.requireRow(id);
    const r = this.ops.get<{ birth_day: number; created_at: number | null; rid: number }>(
      "SELECT birth_day, created_at, rowid AS rid FROM memories WHERE id = ?",
      id,
    );
    return { id, birth_day: r?.birth_day ?? 0, created_at: r?.created_at ?? null, rid: r?.rid ?? 0 };
  }

  /**
   * Live memory ids whose meta bag names `key` (2026-10-11, Group 2b): a text
   * prefilter on the stored JSON, so the caller reads the value itself. One
   * scan; for once-only passes, not for a hot path.
   */
  idsWithMetaKey(key: string): string[] {
    return this.ops
      .all<{ id: string }>("SELECT id FROM memories WHERE archived = 0 AND superseded_by IS NULL AND meta LIKE ?", `%"${key}"%`)
      .map((r) => r.id);
  }

  /**
   * THE LIVE FOLDS MADE FROM `id` (2026-10-11, Group 3 part B; item 15): the
   * reverse of a fold's `meta.sources` — "which folds came from X" — as a
   * query over the dream's own rows, no derivations table. A text prefilter
   * on the stored JSON, confirmed by reading the bag. Oldest first.
   */
  foldsCiting(id: string): string[] {
    return historyReads.foldsCiting(this, id);
  }

  /** The facts on person cards written from `id`: the live ones, or `all`. */
  cardFactsCiting(id: string, all = false): string[] {
    return historyReads.cardFactsCiting(this, id, all);
  }

  /**
   * Link two memories as "same as" (S2): both stay, each points at the other.
   * `later` is the relay or the later-written side. Idempotent: a pair already
   * linked either way, by either route, is left as it is (false). Never links
   * a memory to itself.
   */
  linkSame(later: string, earlier: string, via: SameLinkVia): boolean {
    const linked = this.mutate("linkSame", () => {
      if (later === earlier || !this.hasTable("derivations")) return false;
      const had = this.ops.get<{ n: number }>(
        "SELECT COUNT(*) AS n FROM derivations WHERE how LIKE 'same:%' AND ((child = ? AND parent = ?) OR (child = ? AND parent = ?))",
        later,
        earlier,
        earlier,
        later,
      );
      if ((had?.n ?? 0) > 0) return false;
      this.ops.run("INSERT INTO derivations (child, parent, how, day) VALUES (?, ?, ?, ?)", later, earlier, SAME_LINK_HOW[via], this.livedDay());
      return true;
    });
    if (linked) this.note({ did: "same", later, earlier, via });
    return linked;
  }

  /** Each memory's "same as" links (S2), read both ways; an id with none is absent. */
  sameLinksOf(ids: readonly string[]): Map<string, SameLink[]> {
    const out = new Map<string, SameLink[]>();
    if (ids.length === 0 || !this.hasTable("derivations")) return out;
    const viaOf = (how: string): SameLinkVia => (how === SAME_LINK_HOW.relay ? "relay" : "night");
    const push = (id: string, l: SameLink): void => {
      const list = out.get(id) ?? [];
      if (!list.some((x) => x.other === l.other)) list.push(l);
      out.set(id, list);
    };
    for (let i = 0; i < ids.length; i += 400) {
      const chunk = ids.slice(i, i + 400);
      const marks = chunk.map(() => "?").join(",");
      const rows = this.ops.all<{ child: string; parent: string; how: string }>(
        `SELECT child, parent, how FROM derivations WHERE how LIKE 'same:%' AND (child IN (${marks}) OR parent IN (${marks})) ORDER BY rowid`,
        ...chunk,
        ...chunk,
      );
      const want = new Set(chunk);
      for (const r of rows) {
        if (want.has(r.child)) push(r.child, { other: r.parent, via: viaOf(r.how) });
        if (want.has(r.parent)) push(r.parent, { other: r.child, via: viaOf(r.how) });
      }
    }
    return out;
  }

  /** The OLDER memory of every pair of one `source`, withdrawn ones included (the interference sweep's one-cut rule, FD1 step 3). */
  contradictionOlders(source: string): string[] {
    if (!this.hasTable("contradictions")) return [];
    return this.ops.all<{ a: string }>("SELECT a FROM contradictions WHERE source = ?", source).map((r) => r.a);
  }

  /** Has any pair EVER named these two memories, withdrawn ones included (a slot the dream said was two things)? */
  contradictionEverBetween(x: string, y: string): boolean {
    if (!this.hasTable("contradictions")) return false;
    return (
      this.ops.get<{ n: number }>(
        "SELECT COUNT(*) AS n FROM contradictions WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)",
        x,
        y,
        y,
        x,
      )?.n ?? 0
    ) > 0;
  }

  /**
   * PROPOSE A PAIR AS ONE THING'S EARLIER AND LATER STATE (2026-10-11, Group 2:
   * the slot detector), in one transaction: the pair UNSETTLED, the trail's
   * `propose` row naming which holds and which it is over, and the provisional
   * cut on the one it is over (`fade`, computed by the caller through
   * `physics/`). Idempotent on the two memories: a standing pair between them
   * is returned as it is, and nothing is cut.
   */
  proposeContradiction(input: {
    id: string;
    holds: string;
    over: string;
    source: string;
    day: number;
    actor: string;
    actorId: string | null;
    fade: { id: string; fade: number } | null;
    detail?: Record<string, unknown>;
  }): { id: string; created: boolean; seq: number | null } {
    const out = this.mutate("proposeContradiction", () => {
      if (input.holds === input.over) throw new StoreError("CONTRADICTION_SAME_MEMORY", { id: input.holds });
      const standing = this.contradictionBetween(input.holds, input.over);
      if (standing !== undefined) return { id: standing.id, created: false, seq: null };
      const [a, b] = olderFirst(this.ageOf(input.holds), this.ageOf(input.over));
      const at = this.nowFn();
      this.ops.run(
        `INSERT INTO contradictions
           (id, a, b, state, how, holds, over, via, source, dream_id, dream_seq, flagged_day, raised_day, settled_day, created_at, updated_at)
         VALUES (?, ?, ?, 'unsettled', NULL, NULL, NULL, NULL, ?, NULL, NULL, ?, NULL, NULL, ?, ?)`,
        input.id,
        a,
        b,
        input.source,
        input.day,
        at,
        at,
      );
      this.ops.run(
        `INSERT INTO contradiction_settles (pair_id, action, how, holds, over, actor, actor_id, why, day, at, undone, detail)
         VALUES (?, 'propose', 'changed', ?, ?, ?, ?, NULL, ?, ?, 0, ?)`,
        input.id,
        input.holds,
        input.over,
        input.actor,
        input.actorId,
        input.day,
        at,
        JSON.stringify(input.detail ?? {}),
      );
      const seq = this.ops.get<{ seq: number }>("SELECT last_insert_rowid() AS seq")?.seq ?? 0;
      if (input.fade !== null) this.updatePhysics(input.fade.id, { fade: input.fade.fade });
      return { id: input.id, created: true, seq };
    });
    if (out.created) this.note({ did: "flagged", pair: out.id, source: input.source });
    if (out.created) this.emit("store.contradiction", out.id, { action: "propose", source: input.source });
    return out;
  }

  /**
   * A PROPOSAL WITHDRAWN (2026-10-11): the two were not one thing's earlier and
   * later state. The pair is withdrawn, its `propose` row marked undone, a
   * `withdraw` row follows, and the provisional cut is put back (`restore`,
   * computed by the caller). `reinstate` is its undo — a dream's withdrawal
   * undone with the dream: the pair unsettled again, the cut re-applied.
   */
  withdrawProposal(input: {
    pairId: string;
    proposeSeq: number;
    actor: string;
    actorId: string | null;
    why: string | null;
    day: number;
    restore: { id: string; fade: number } | null;
    detail?: Record<string, unknown>;
  }): { seq: number } {
    const out = this.mutate("withdrawProposal", () => {
      const at = this.nowFn();
      const pair = this.contradiction(input.pairId);
      if (pair === undefined) throw new StoreError("CONTRADICTION_UNKNOWN", { id: input.pairId });
      this.ops.run("UPDATE contradiction_settles SET undone = 1 WHERE seq = ? AND pair_id = ?", input.proposeSeq, input.pairId);
      this.ops.run(
        `INSERT INTO contradiction_settles (pair_id, action, how, holds, over, actor, actor_id, why, day, at, undone, detail)
         VALUES (?, 'withdraw', NULL, NULL, NULL, ?, ?, ?, ?, ?, 0, ?)`,
        input.pairId,
        input.actor,
        input.actorId,
        input.why,
        input.day,
        at,
        JSON.stringify({ ...(input.detail ?? {}), withdraws: input.proposeSeq }),
      );
      const seq = this.ops.get<{ seq: number }>("SELECT last_insert_rowid() AS seq")?.seq ?? 0;
      this.ops.run(
        "UPDATE contradictions SET state = 'withdrawn', raised_day = NULL, updated_at = ? WHERE id = ?",
        at,
        input.pairId,
      );
      if (input.restore !== null) this.updatePhysics(input.restore.id, { fade: input.restore.fade });
      return { seq };
    });
    this.note({ did: "unsettled", pair: input.pairId, actor: input.actor, why: input.why, withdrawn: true });
    this.emit("store.contradiction", input.pairId, { action: "withdraw", actor: input.actor });
    return out;
  }

  /** The undo of `withdrawProposal`: the pair unsettled, the proposal standing, its cut back on. */
  reinstateProposal(input: { pairId: string; proposeSeq: number; withdrawSeq: number; fade: { id: string; fade: number } | null }): void {
    this.mutate("reinstateProposal", () => {
      this.ops.run("UPDATE contradiction_settles SET undone = 0 WHERE seq = ? AND pair_id = ?", input.proposeSeq, input.pairId);
      this.ops.run("UPDATE contradiction_settles SET undone = 1 WHERE seq = ? AND pair_id = ?", input.withdrawSeq, input.pairId);
      this.ops.run("UPDATE contradictions SET state = 'unsettled', updated_at = ? WHERE id = ? AND state = 'withdrawn'", this.nowFn(), input.pairId);
      if (input.fade !== null) this.updatePhysics(input.fade.id, { fade: input.fade.fade });
    });
    this.emit("store.contradiction", input.pairId, { action: "reinstate" });
  }

  /** The once-only awake line was handed out for this pair, on this lived day. */
  markContradictionRaised(id: string, day: number): void {
    this.mutate("markContradictionRaised", () => {
      this.ops.run("UPDATE contradictions SET raised_day = ? WHERE id = ? AND raised_day IS NULL", day, id);
    });
  }

  /** The dream that flagged an UNSETTLED pair was undone: the pair is withdrawn. Settled pairs stand. */
  withdrawContradiction(id: string): boolean {
    const n = this.mutate("withdrawContradiction", () => {
      this.ops.run(
        "UPDATE contradictions SET state = 'withdrawn', updated_at = ? WHERE id = ? AND state = 'unsettled'",
        this.nowFn(),
        id,
      );
      return this.ops.get<{ n: number }>("SELECT changes() AS n")?.n ?? 0;
    });
    if (n > 0) this.note({ did: "unsettled", pair: id, actor: "session", why: null, withdrawn: true });
    if (n > 0) this.emit("store.contradiction", id, { action: "withdraw" });
    return n > 0;
  }

  /**
   * SETTLE A PAIR, in one transaction: the pair's standing, the trail row, and
   * what the settle does to the memory it is over — a physics patch the caller
   * computed through `physics/` (`fade`, a `changed` memory's one cut), or an
   * archive (`corrected`: out of recall, readable by its own id, never
   * deleted). `pairId` names an existing pair; absent, a new settled pair of
   * `x` and `y` is written (the older is `a`). `closes` are unsettled pairs
   * this settle closes through itself (`via`). Returns the pair id and the
   * trail row's sequence number.
   */
  settleContradiction(input: {
    pairId?: string;
    newId?: string;
    x?: string;
    y?: string;
    source?: string;
    how: string;
    holds: string | null;
    over: string | null;
    actor: string;
    actorId: string | null;
    why: string | null;
    day: number;
    fade?: { id: string; fade: number } | null;
    archive?: { id: string; reason: string } | null;
    closes?: readonly string[];
    /** 2026-10-11: provisional cuts this settle LIFTS (a slot proposal's, on the pair or one it closes) — final fades, applied before `fade`. */
    lifts?: readonly { id: string; fade: number }[];
    /**
     * 2026-10-11 (Group 2b, the core path): the memory it is over LEAVES THE
     * CORE in this transaction — the promotion flag off, its fading restarted
     * on `lastUsedDay`, the band column set to `band` — before `fade` (a core
     * memory has nothing to cut). Not the owner's demotion: no core event, so
     * nothing is made sticky.
     */
    leaveCore?: { id: string; band: Band; lastUsedDay: number } | null;
    /**
     * 2026-10-11 (Group 2b): a pending reminder carried from the memory the
     * settle is over to the one that holds — two in-place revisions, the meta
     * patches computed by the caller (`prospective/`'s keys), in this transaction.
     */
    reminder?: { from: string; fromMeta: Record<string, unknown>; to: string | null; eventDate: string; toMeta: Record<string, unknown>; holderMeta?: { id: string; meta: Record<string, unknown> } } | null;
    detail?: Record<string, unknown>;
  }): { pairId: string; seq: number } {
    const out = this.quietly(() => this.mutate("settleContradiction", () => {
      const at = this.nowFn();
      let pairId = input.pairId;
      if (pairId === undefined) {
        if (input.x === undefined || input.y === undefined || input.newId === undefined) {
          throw new StoreError("CONTRADICTION_PAIR_REQUIRED", {});
        }
        const [a, b] = olderFirst(this.ageOf(input.x), this.ageOf(input.y));
        pairId = input.newId;
        this.ops.run(
          `INSERT INTO contradictions
             (id, a, b, state, how, holds, over, via, source, dream_id, dream_seq, flagged_day, raised_day, settled_day, created_at, updated_at)
           VALUES (?, ?, ?, 'settled', ?, ?, ?, NULL, ?, NULL, NULL, ?, NULL, ?, ?, ?)`,
          pairId,
          a,
          b,
          input.how,
          input.holds,
          input.over,
          input.source ?? input.actor,
          input.day,
          input.day,
          at,
          at,
        );
      } else {
        if (this.contradiction(pairId) === undefined) throw new StoreError("CONTRADICTION_UNKNOWN", { id: pairId });
        this.ops.run(
          `UPDATE contradictions SET state = 'settled', how = ?, holds = ?, over = ?, via = NULL,
                  settled_day = ?, updated_at = ? WHERE id = ?`,
          input.how,
          input.holds,
          input.over,
          input.day,
          at,
          pairId,
        );
      }
      const closes = (input.closes ?? []).filter((c) => c !== pairId);
      for (const c of closes) {
        this.ops.run(
          `UPDATE contradictions SET state = 'settled', how = ?, via = ?, settled_day = ?, updated_at = ?
            WHERE id = ? AND state = 'unsettled'`,
          input.how,
          pairId,
          input.day,
          at,
          c,
        );
      }
      this.ops.run(
        `INSERT INTO contradiction_settles (pair_id, action, how, holds, over, actor, actor_id, why, day, at, undone, detail)
         VALUES (?, 'settle', ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
        pairId,
        input.how,
        input.holds,
        input.over,
        input.actor,
        input.actorId,
        input.why,
        input.day,
        at,
        JSON.stringify({ ...(input.detail ?? {}), closes }),
      );
      const seq = this.ops.get<{ seq: number }>("SELECT last_insert_rowid() AS seq")?.seq ?? 0;
      // What it does to the memory it is over, LAST, so a refusal above has
      // staged nothing on the memory itself.
      for (const l of input.lifts ?? []) this.updatePhysics(l.id, { fade: l.fade });
      if (input.leaveCore !== undefined && input.leaveCore !== null) {
        const c = input.leaveCore;
        this.updatePhysics(c.id, { promotedIdentity: false, lastUsedDay: c.lastUsedDay });
        this.ops.run("UPDATE memories SET band = ?, band_day = ? WHERE id = ?", c.band, input.day, c.id);
      }
      if (input.fade !== undefined && input.fade !== null) {
        this.updatePhysics(input.fade.id, { fade: input.fade.fade });
      }
      // The reminder first, while the memory it leaves is still live.
      if (input.reminder !== undefined && input.reminder !== null) {
        const m = input.reminder;
        if (m.to !== null) this.revise(m.to, { eventDate: m.eventDate, meta: m.toMeta, reason: "reminder-carried" });
        this.revise(m.from, { eventDate: null, meta: m.fromMeta, reason: m.to === null ? "reminder-spent" : "reminder-moved" });
        // Not carried for another day named (DB4): the holder keeps the mode, undated.
        if (m.holderMeta !== undefined) this.revise(m.holderMeta.id, { meta: m.holderMeta.meta, reason: "reminder-not-carried" });
      }
      if (input.archive !== undefined && input.archive !== null) {
        this.archive(input.archive.id, input.archive.reason);
      }
      return { pairId, seq };
    }));
    this.note({ did: "settled", pair: out.pairId, how: input.how, holds: input.holds, over: input.over, actor: input.actor, why: input.why, archived: input.archive !== undefined && input.archive !== null });
    this.emit("store.contradiction", out.pairId, { action: "settle", how: input.how, actor: input.actor });
    return out;
  }

  /**
   * UNDO A SETTLE, in one transaction: the settle's trail row is marked undone
   * and an `undo` row follows it; the pair — and every pair the settle closed
   * through itself — is unsettled again; a `changed` memory's cut is put back
   * (`restore`, only when the caller found the cut still standing) and a
   * `corrected` one comes back into recall (`unarchive`).
   */
  undoContradictionSettle(input: {
    pairId: string;
    settleSeq: number;
    actor: string;
    actorId: string | null;
    why: string | null;
    day: number;
    /** Where the pair goes: `unsettled` (it was a flag) or `withdrawn` (it never was). */
    state?: "unsettled" | "withdrawn";
    restore?: { id: string; fade: number } | null;
    unarchive?: { id: string; reason: string } | null;
    reopen?: readonly string[];
    /** 2026-10-11: provisional cuts the settle had lifted, put back on (final fades), before `restore`. */
    reapply?: readonly { id: string; fade: number }[];
    /** 2026-10-11 (Group 2b): a memory the settle took out of the core, put back as it was (`settleContradiction`'s `leaveCore`, reversed). */
    rejoinCore?: { id: string; band: Band; bandDay: number | null; lastUsedDay: number; promoted: boolean } | null;
    /** 2026-10-11 (Group 2b): a reminder the settle carried, carried back (`settleContradiction`'s `reminder`, reversed). */
    reminderBack?: { to: string | null; toMeta: Record<string, unknown>; from: string; eventDate: string; fromMeta: Record<string, unknown> } | null;
    detail?: Record<string, unknown>;
  }): { seq: number; unarchived: boolean } {
    const out = this.quietly(() => this.mutate("undoContradictionSettle", () => {
      const at = this.nowFn();
      const pair = this.contradiction(input.pairId);
      if (pair === undefined) throw new StoreError("CONTRADICTION_UNKNOWN", { id: input.pairId });
      this.ops.run("UPDATE contradiction_settles SET undone = 1 WHERE seq = ? AND pair_id = ?", input.settleSeq, input.pairId);
      this.ops.run(
        `INSERT INTO contradiction_settles (pair_id, action, how, holds, over, actor, actor_id, why, day, at, undone, detail)
         VALUES (?, 'undo', ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
        input.pairId,
        pair.how,
        pair.holds,
        pair.over,
        input.actor,
        input.actorId,
        input.why,
        input.day,
        at,
        JSON.stringify({ ...(input.detail ?? {}), undoes: input.settleSeq }),
      );
      const seq = this.ops.get<{ seq: number }>("SELECT last_insert_rowid() AS seq")?.seq ?? 0;
      const states: [string, string][] = [[input.pairId, input.state ?? "unsettled"], ...(input.reopen ?? []).map((id): [string, string] => [id, "unsettled"])];
      for (const [id, state] of states) {
        this.ops.run(
          `UPDATE contradictions SET state = ?, how = NULL, holds = NULL, over = NULL, via = NULL,
                  settled_day = NULL, raised_day = NULL, updated_at = ? WHERE id = ?`,
          state,
          at,
          id,
        );
      }
      for (const r of input.reapply ?? []) this.updatePhysics(r.id, { fade: r.fade });
      if (input.restore !== undefined && input.restore !== null) {
        this.updatePhysics(input.restore.id, { fade: input.restore.fade });
      }
      if (input.rejoinCore !== undefined && input.rejoinCore !== null) {
        const c = input.rejoinCore;
        this.updatePhysics(c.id, { promotedIdentity: c.promoted, lastUsedDay: c.lastUsedDay });
        this.ops.run("UPDATE memories SET band = ?, band_day = ? WHERE id = ?", c.band, c.bandDay, c.id);
      }
      let unarchived = false;
      if (input.unarchive !== undefined && input.unarchive !== null) {
        unarchived = this.restoreSuperseded(input.unarchive.id, input.unarchive.reason);
      }
      if (input.reminderBack !== undefined && input.reminderBack !== null) {
        const m = input.reminderBack;
        if (m.to !== null) this.revise(m.to, { eventDate: null, meta: m.toMeta, reason: "reminder-carried-back" });
        this.revise(m.from, { eventDate: m.eventDate, meta: m.fromMeta, reason: "reminder-carried-back" });
      }
      return { seq, unarchived };
    }));
    this.note({ did: "unsettled", pair: input.pairId, actor: input.actor, why: input.why });
    this.emit("store.contradiction", input.pairId, { action: "undo", actor: input.actor });
    return out;
  }

  // ── dreams (v8, `core/dream/`) ─────────────────────────────────────────────

  /** Open a dream: its row, state `begun`. */
  openDream(input: {
    id: string;
    session?: string | null;
    scope?: string | null;
    day: number;
    date?: string | null;
    model?: string | null;
    shown?: readonly string[];
  }): void {
    this.mutate("openDream", () => {
      this.ops.run(
        `INSERT INTO dreams (id, session, scope, day, date, state, started_at, model, shown)
         VALUES (?, ?, ?, ?, ?, 'begun', ?, ?, ?)`,
        input.id,
        input.session ?? null,
        input.scope ?? null,
        input.day,
        input.date ?? null,
        this.nowFn(),
        modelOrNull(input.model ?? undefined),
        JSON.stringify(input.shown ?? []),
      );
    });
    this.emit("store.dream", input.id, { state: "begun", day: input.day });
  }

  /**
   * Change a dream's state, journal or title. `journaled` / `undone` stamp their
   * moment. A RESUMED dream (2026-09-28: a dream left behind by a session that
   * closed is picked up by the next one) also moves to the session, lived day
   * and calendar date that resumed it, its start moves to the moment it was
   * resumed (`startedAt`), and its shown set grows.
   */
  updateDream(
    id: string,
    patch: {
      state?: "begun" | "journaled" | "undone";
      title?: string | null;
      journal?: string | null;
      session?: string | null;
      day?: number;
      date?: string | null;
      shown?: readonly string[];
      startedAt?: number;
      /** With `state: "journaled"`: when it was finished on the computer it came from. */
      finishedAt?: number;
    },
  ): void {
    this.mutate("updateDream", () => {
      const row = this.ops.get<DreamRow>("SELECT * FROM dreams WHERE id = ?", id);
      if (row === undefined) throw new StoreError("ID_UNKNOWN", { id });
      const at = this.nowFn();
      const state = patch.state ?? row.state;
      this.ops.run(
        `UPDATE dreams SET state = ?, title = ?, journal = ?, finished_at = ?, undone_at = ?,
                session = ?, day = ?, date = ?, shown = ?, started_at = ? WHERE id = ?`,
        state,
        patch.title === undefined ? row.title : patch.title,
        patch.journal === undefined ? row.journal : patch.journal,
        patch.state === "journaled" ? (patch.finishedAt ?? at) : row.finished_at,
        patch.state === "undone" ? at : row.undone_at,
        patch.session === undefined ? row.session : patch.session,
        patch.day ?? row.day,
        patch.date === undefined ? row.date : patch.date,
        patch.shown === undefined ? row.shown : JSON.stringify(patch.shown),
        patch.startedAt ?? row.started_at,
        id,
      );
    });
    this.emit("store.dream", id, { state: patch.state ?? null });
  }

  /** Record one change a dream made; returns its sequence number within the dream. */
  recordDreamChange(dreamId: string, change: { action: string; ref?: string | null; ref2?: string | null; detail?: Record<string, unknown> }): number {
    const seq = this.mutate("recordDreamChange", () => {
      const next =
        (this.ops.get<{ n: number | null }>("SELECT MAX(seq) AS n FROM dream_changes WHERE dream_id = ?", dreamId)?.n ?? 0) + 1;
      this.ops.run(
        `INSERT INTO dream_changes (dream_id, seq, action, ref, ref2, detail, at, undone)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
        dreamId,
        next,
        change.action,
        change.ref ?? null,
        change.ref2 ?? null,
        // The build that made the change (2026-10-22, `operational.ts#withBuild`).
        JSON.stringify(withBuild(change.detail ?? {})),
        this.nowFn(),
      );
      return next;
    });
    return seq;
  }

  /** Mark one recorded change as reversed. */
  markDreamChangeUndone(dreamId: string, seq: number): void {
    this.mutate("markDreamChangeUndone", () => {
      this.ops.run("UPDATE dream_changes SET undone = 1 WHERE dream_id = ? AND seq = ?", dreamId, seq);
    });
  }

  /**
   * Raise or snooze the day's dream line: one row per calendar date. `offered`
   * (the ask, setting `ask`) and `launched` (the run was started, setting
   * `auto`, 2026-09-28) are CLAIMS — of two sessions racing, one writes the row.
   */
  setDreamAsk(input: { date: string; state: "offered" | "launched" | "declined"; session?: string | null; day: number }): boolean {
    const wrote = this.mutate("setDreamAsk", () => {
      if (input.state === "offered" || input.state === "launched") {
        this.ops.run(
          "INSERT OR IGNORE INTO dream_asks (date, state, session, day, at) VALUES (?, ?, ?, ?, ?)",
          input.date,
          input.state,
          input.session ?? null,
          input.day,
          this.nowFn(),
        );
        return (this.ops.get<{ n: number }>("SELECT changes() AS n")?.n ?? 0) > 0;
      }
      this.ops.run(
        `INSERT INTO dream_asks (date, state, session, day, at) VALUES (?, 'declined', ?, ?, ?)
         ON CONFLICT (date) DO UPDATE SET state = 'declined', at = excluded.at`,
        input.date,
        input.session ?? null,
        input.day,
        this.nowFn(),
      );
      return true;
    });
    this.emit("store.dream.ask", undefined, { date: input.date, state: input.state, wrote });
    return wrote;
  }

  /**
   * CLAIM THE DAY'S LINE AGAIN (2026-09-28): a run that was started and left
   * behind may be started once more. A compare-and-set on the row's moment —
   * only the write that still finds `prevAt` there lands, so of two sessions
   * racing to restart one run, one does. A declined day is never reclaimed.
   */
  reclaimDreamAsk(input: { date: string; prevAt: number; state: "offered" | "launched"; session?: string | null; day: number }): boolean {
    const wrote = this.mutate("reclaimDreamAsk", () => {
      this.ops.run(
        "UPDATE dream_asks SET state = ?, session = ?, day = ?, at = ? WHERE date = ? AND at = ? AND state != 'declined'",
        input.state,
        input.session ?? null,
        input.day,
        this.nowFn(),
        input.date,
        input.prevAt,
      );
      return (this.ops.get<{ n: number }>("SELECT changes() AS n")?.n ?? 0) > 0;
    });
    this.emit("store.dream.ask", undefined, { date: input.date, state: input.state, wrote, again: true });
    return wrote;
  }

  /**
   * Live memories made since a dream — one bounded read, for the ask (which
   * runs on every prompt) and a dream's bundle. Since a MOMENT when there was a
   * dream (`created_at`; a pre-v7 row with no moment falls back to its lived
   * birth day), else since a lived day. Newest first. Only the columns decide:
   * `type` memory, not archived, not superseded, not protected, not a dream's
   * own words. The caller applies the rest of recall's gates (the deny-list)
   * to what comes back. Without a `limit`, every row: the
   * dream's queue reads the whole store (2026-10-11, Group 3 part C).
   */
  newMemoryIds(filter: { sinceAt: number | null; sinceDay: number; limit?: number; beforeDay?: number }): string[] {
    return memoryReads.newMemoryIds(this, filter);
  }

  /** One dream's row. */
  dream(id: string): DreamRow | undefined {
    return this.ops.get<DreamRow>("SELECT * FROM dreams WHERE id = ?", id);
  }

  /** Dreams, newest first. */
  dreams(filter?: { limit?: number; sinceAt?: number }): DreamRow[] {
    return historyReads.dreams(this, filter);
  }

  /**
   * WHAT THE DREAMS WERE SHOWN, oldest first (2026-10-11, review of #436): the
   * dream queue's read — only the columns it needs (no journal), every dream,
   * or those begun on `sinceDay` or later (the per-prompt gate reads a week).
   */
  dreamsShown(filter?: { sinceDay?: number }): DreamShownRow[] {
    return historyReads.dreamsShown(this, filter);
  }

  /** The lived day of the first dream that stands (not undone), or null before any. */
  firstDreamDay(): number | null {
    return this.ops.get<{ d: number | null }>("SELECT MIN(day) AS d FROM dreams WHERE state != 'undone'")?.d ?? null;
  }

  /** How many dreams the store holds, counted in SQL — the "of N" beside a list of the newest. */
  dreamCount(): number {
    return this.ops.get<{ n: number }>("SELECT COUNT(*) AS n FROM dreams")?.n ?? 0;
  }

  /** One dream's changes, in the order they were made. */
  dreamChanges(dreamId: string): DreamChangeRow[] {
    return this.ops.all<DreamChangeRow>("SELECT * FROM dream_changes WHERE dream_id = ? ORDER BY seq", dreamId);
  }

  /**
   * OPEN CHANGES OF ONE KIND, across every dream that stands (2026-09-28,
   * build B; the audit's #6): not undone, of a dream not undone, newest dream
   * first — with the dream's date. Read by open state, not through a window of
   * the newest N dreams, so a pair flagged eleven dreams ago is still open.
   */
  openDreamChanges(action: string, limit = 1_000): (DreamChangeRow & { dream_date: string | null })[] {
    return this.ops.all<DreamChangeRow & { dream_date: string | null }>(
      `SELECT c.*, d.date AS dream_date FROM dream_changes c JOIN dreams d ON d.id = c.dream_id
        WHERE c.action = ? AND c.undone = 0 AND d.state != 'undone'
        ORDER BY d.started_at DESC, d.rowid DESC, c.seq ASC LIMIT ?`,
      action,
      limit,
    );
  }

  /**
   * Reflections whose morning share is in this state, newest first (2026-09-28,
   * build B): an offered share older than the newest few reflections is still
   * found — read by state, not through a window.
   */
  reflectionsWithShare(shareState: string, limit = 50): ReflectionRow[] {
    return this.ops.all<ReflectionRow>(
      "SELECT * FROM reflections WHERE state = 'reflected' AND share_state = ? ORDER BY started_at DESC, rowid DESC LIMIT ?",
      shareState,
      limit,
    );
  }

  /** The day's ask row, when one was raised. */
  dreamAsk(date: string): DreamAskRow | undefined {
    return this.ops.get<DreamAskRow>("SELECT * FROM dream_asks WHERE date = ?", date);
  }

  /** The stored vector of one memory, or null (no embedder, or not embedded). A read of box 3. */
  vectorOf(id: string): number[] | null {
    try {
      const r = this.cache.get<{ vec: unknown }>("SELECT vec FROM embeddings WHERE memory_id = ?", id);
      if (r === undefined || r.vec === null || r.vec === undefined) return null;
      return Array.from(decodeVector(r.vec as never));
    } catch {
      return null;
    }
  }
  /**
   * A text's vector from this store's own embedder, computed and kept nowhere
   * (2026-10-11: the slot detector reads two titles against each other). Null
   * without an embedder, or when nothing ranks against this store's vectors
   * (`rankable`). Never throws.
   */
  textVector(text: string): number[] | null {
    try {
      if (this.embed === undefined || text.trim().length === 0) return null;
      const v = this.embed(text);
      return v === null || !this.rankable(v.length, "textVector") ? null : Array.from(v);
    } catch {
      return null;
    }
  }

  setBand(id: string, band: Band, day: number): void {
    this.mutate("setBand", () => {
      this.requireRow(id);
      this.ops.run("UPDATE memories SET band = ?, band_day = ? WHERE id = ?", band, day, id);
    });
    this.emit("store.band", id, { band, day });
  }

  link(edge: EdgeInput): void {
    this.mutate("link", () => {
      const at = this.nowFn();
      this.ops.run(EDGE_UPSERT, edge.src, edge.dst, edge.weight, edge.day, at, at);
    });
    this.emit("store.link", edge.src, { dst: edge.dst, weight: edge.weight });
  }

  /** Multi-row and foreign-keyed: one bad endpoint rolls the whole batch back. */
  linkMany(edges: readonly EdgeInput[]): void {
    this.mutate("linkMany", () => {
      const st = this.ops.prepare(EDGE_UPSERT);
      const at = this.nowFn();
      for (const e of edges) st.run(e.src, e.dst, e.weight, e.day, at, at);
    });
    this.emit("store.link", undefined, { count: edges.length });
  }

  /**
   * Remove the edge rows `dead` names — `associate/`'s sweep of rows that
   * already carry nothing (an eviction's zero, a weight decayed to the floor;
   * 2026-09-28). The predicate is the caller's, because the decay arithmetic is
   * `associate/`'s, not the store's. One transaction; returns the count.
   *
   * PREFILTERED IN SQL, so the write transaction reads only candidates: rows
   * at or below `floor`, or last written on or before `staleOnOrBefore` (the
   * caller's day by which even a full-weight edge has decayed under the
   * floor). `dead` decides on that subset. A row that has faded more recently
   * is swept on a later flush, once it is old enough to be a candidate. Rows
   * touching a PINNED memory are never candidates: a pinned memory's edges are
   * frozen both ways (associate G9), and that includes their removal.
   */
  sweepEdges(
    filter: { floor: number; staleOnOrBefore: number },
    dead: (e: EdgeRow) => boolean,
  ): number {
    const n = this.mutate("sweepEdges", () => {
      const doomed = this.ops
        .all<EdgeRow>(
          `SELECT e.* FROM edges e
            WHERE (e.weight <= ? OR e.last_day <= ?)
              AND NOT EXISTS (SELECT 1 FROM memories m
                               WHERE m.id IN (e.src, e.dst) AND m.protected = 1)`,
          filter.floor,
          filter.staleOnOrBefore,
        )
        .filter(dead);
      if (doomed.length === 0) return 0;
      const st = this.ops.prepare("DELETE FROM edges WHERE src = ? AND dst = ?");
      for (const e of doomed) st.run(e.src, e.dst);
      return doomed.length;
    });
    if (n > 0) this.emit("store.edge.swept", undefined, { count: n });
    return n;
  }

  /**
   * Remove the edge rows with an endpoint ARCHIVED FOR GOOD (2026-10-11, Group
   * 4 item 5; review 06 C3): archived for one of `reasons`, whose links were
   * carried to what replaced it when it was archived. Such a row can never
   * conduct again (the conducting predicate refuses an archived end), so it is
   * only rows. A pinned memory's rows stay, as in `sweepEdges`. The caller
   * names the reasons; a decay archive is never one of them, so a memory that
   * comes back keeps its trails. Returns how many rows went.
   *
   * GRACE (reviewer of #423): only an end archived at least `graceMs` ago
   * (`updated_at`, which the archive sets) is swept. The paths that archive
   * for good carry the links in a second step (a regrown copy is archived,
   * then retargeted; a merge's original likewise), and another process's
   * flush landing between the two would otherwise delete rows not yet carried.
   */
  sweepArchivedEdges(reasons: readonly string[], graceMs = 0): number {
    if (reasons.length === 0) return 0;
    const marks = reasons.map(() => "?").join(", ");
    const cutoff = this.nowFn() - Math.max(0, graceMs);
    const n = this.mutate("sweepArchivedEdges", () => {
      const doomed = this.ops.all<{ src: string; dst: string }>(
        `SELECT e.src, e.dst FROM edges e
          WHERE EXISTS (SELECT 1 FROM memories m
                         WHERE m.id IN (e.src, e.dst) AND m.archived = 1 AND m.archived_reason IN (${marks})
                           AND COALESCE(m.updated_at, 0) <= ?)
            AND NOT EXISTS (SELECT 1 FROM memories m
                             WHERE m.id IN (e.src, e.dst) AND m.protected = 1)`,
        ...reasons,
        cutoff,
      );
      if (doomed.length === 0) return 0;
      const st = this.ops.prepare("DELETE FROM edges WHERE src = ? AND dst = ?");
      for (const e of doomed) st.run(e.src, e.dst);
      return doomed.length;
    });
    if (n > 0) this.emit("store.edge.swept", undefined, { count: n, archived: true });
    return n;
  }

  setProspective(entry: ProspectiveInput): void {
    this.mutate("setProspective", () => {
      this.requireRow(entry.memoryId);
      // An UPSERT, not `INSERT OR REPLACE`: a replace deletes the row first and
      // would reset `created_at` on every state change (v7).
      const at = this.nowFn();
      this.ops.run(
        `INSERT INTO prospective
           (memory_id, window_key, event_date, precision, state, fires, last_fired_day,
            created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (memory_id, window_key) DO UPDATE SET
           event_date = excluded.event_date, precision = excluded.precision,
           state = excluded.state, fires = excluded.fires,
           last_fired_day = excluded.last_fired_day, updated_at = excluded.updated_at`,
        entry.memoryId,
        entry.windowKey,
        entry.eventDate,
        entry.precision,
        entry.state,
        entry.fires ?? 0,
        entry.lastFiredDay ?? null,
        at,
        at,
      );
    });
    if (entry.state !== "armed") this.note({ did: "told", id: entry.memoryId, window: entry.windowKey, state: entry.state });
    this.emit("store.prospective", entry.memoryId, {
      window: entry.windowKey,
      state: entry.state,
    });
  }

  /**
   * Record feelings on a memory (schema v7; `store/feelings.ts`). All or none:
   * one bad input refuses the call `FEELING_INVALID` and writes nothing. An
   * emotion not on the wheel is stored as `other` with the word kept, and the
   * result's `notices` name a wheel key only when one is a near misspelling (and
   * an alias read as a wheel word carries `readAs`).
   * `beneath` is an existing feeling's id ON THIS MEMORY or another input's
   * index. `model` is the writer's model id, screened like `PutInput.model`.
   */
  addFeelings(
    memoryId: string,
    inputs: readonly FeelingInput[],
    opts: {
      model?: string;
      /** v9: who recorded them — `session` (the default: a writer in a
       *  session), `dream`, `reflection`. The fast lane's feeling reads only
       *  the ones not recorded later by a reflection (physics §5.3). */
      source?: FeelingSource;
      /** v9: the calendar date a feeling was recorded AFTER the moment (the
       *  reflection's feeling-now). Absent: felt at the time. */
      recordedLater?: string;
      /** Per input, overriding the two above — a merge carries each
       *  original's own (`dream/`). Indexed like `inputs`. `createdAt`
       *  (2026-10-02): the moment it was first recorded — a feeling is a
       *  moment's, so a merge does not make it new (as a trait nudge's,
       *  below); before, every feeling a merge carried was dated the merge
       *  night, and the reflection's weeks of feelings read it as felt then. */
      provenance?: readonly ({ id?: string; source?: string | null; recordedLater?: string | null; createdAt?: number | null; recordedDay?: number | null } | undefined)[];
    } = {},
  ): AddFeelingsResult {
    const { rows, notices, repairs } = checkFeelings(inputs);
    // Its own id when another computer already gave it one (sync): the same feeling arriving twice is refused, not doubled.
    const ids = rows.map((_, i) => opts.provenance?.[i]?.id ?? `fel_${randomBytes(6).toString("hex")}`);
    this.mutate("addFeelings", () => {
      this.requireRow(memoryId);
      const at = this.nowFn();
      const model = modelOrNull(opts.model);
      const insert = this.ops.prepare(
        `INSERT INTO feelings
           (id, memory_id, whose, core, emotion, other_word, strength, beneath_id, carried_by, model,
            created_at, updated_at, source, recorded_later, valence, recorded_day)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      // v13: the lived day it is recorded on — what its softening counts from
      // (physics §5.10, review 02 C5). A merge carries each original's own.
      const today = this.livedDay();
      const later = opts.recordedLater !== undefined && opts.recordedLater.trim().length > 0 ? opts.recordedLater.trim() : null;
      const source = opts.source ?? "session";
      rows.forEach((r, i) => {
        const own = opts.provenance?.[i];
        const first = typeof own?.createdAt === "number" && Number.isFinite(own.createdAt) ? own.createdAt : at;
        insert.run(
          ids[i] as string,
          memoryId,
          r.whose,
          r.core,
          r.emotion,
          r.otherWord,
          r.strength,
          r.carriedBy,
          model,
          first,
          at,
          own?.source ?? source,
          own === undefined ? later : (own.recordedLater ?? null),
          r.valence,
          typeof own?.recordedDay === "number" && Number.isFinite(own.recordedDay) ? own.recordedDay : today,
        );
      });
      // THEN the links, so an input may sit on one listed after it.
      rows.forEach((r, i) => {
        if (r.beneath === null) return;
        let under: string;
        if (typeof r.beneath === "number") {
          under = ids[r.beneath] as string;
        } else {
          const found = this.ops.get<{ memory_id: string }>("SELECT memory_id FROM feelings WHERE id = ?", r.beneath);
          if (found === undefined || found.memory_id !== memoryId) {
            throw new StoreError("FEELING_INVALID", { index: i, reason: "beneath-not-on-this-memory" });
          }
          under = r.beneath;
        }
        this.ops.run("UPDATE feelings SET beneath_id = ? WHERE id = ?", under, ids[i] as string);
      });
    });
    if (ids.length > 0) this.note({ did: "felt", id: memoryId, feelings: ids });
    this.emit("store.feelings", memoryId, { count: rows.length, other: notices.filter((n) => n.readAs === undefined).length });
    return { ids, notices, repairs };
  }

  /**
   * Record TRAIT NUDGES on a memory (folded into v9; `store/traits.ts`): how
   * the moment showed I acted, on one of the seven axes. All or none: one bad
   * input refuses the call `TRAIT_INVALID` and writes nothing. Display only —
   * nothing in the core reads them. `model` is screened like `PutInput.model`.
   */
  addTraits(
    memoryId: string,
    inputs: readonly TraitInput[],
    opts: {
      model?: string;
      /** `session` (the default: the awake writer) or `reflection`. */
      source?: TraitSource;
      /** Per input, overriding the above — a dream's merge carries each
       *  original's own source, model and moment (`dream/`). Indexed like
       *  `inputs`. */
      provenance?: readonly ({ id?: string; source?: string | null; model?: string | null; createdAt?: number | null } | undefined)[];
    } = {},
  ): { ids: readonly string[]; repairs: readonly TraitRepair[] } {
    const { rows, repairs } = checkTraitsRepaired(inputs);
    const ids = rows.map((_, i) => opts.provenance?.[i]?.id ?? `trt_${randomBytes(6).toString("hex")}`);
    this.mutate("addTraits", () => {
      this.requireRow(memoryId);
      const at = this.nowFn();
      const model = modelOrNull(opts.model);
      const source = opts.source ?? "session";
      const insert = this.ops.prepare(
        `INSERT INTO traits (id, memory_id, axis, toward, strength, carried_by, source, model, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      rows.forEach((r, i) => {
        const own = opts.provenance?.[i];
        insert.run(
          ids[i] as string,
          memoryId,
          r.axis,
          r.toward,
          r.strength,
          r.carriedBy,
          own === undefined ? source : (own.source ?? null),
          own === undefined ? model : modelOrNull(own.model ?? undefined),
          own?.createdAt ?? at,
          at,
        );
      });
    });
    if (ids.length > 0) this.note({ did: "nudged", id: memoryId, traits: ids });
    this.emit("store.traits", memoryId, { count: rows.length });
    return { ids, repairs };
  }

  /** The active-day clock (scar E8): days actually lived, not calendar days. */
  advanceClock(date: string): number {
    const day = this.mutate("advanceClock", () => {
      const last = this.getMeta("lastActiveDate") ?? "";
      if (last !== "" && date < last) {
        // ONE CALENDAR DAY BACK IS THE SAME LIVED DAY (review S1, 2026-09-25).
        // Since the person's day became local, a date one day behind the last
        // one is ordinary: the upgrade evening west of UTC (the last 0.3.1
        // boundary stamped UTC's tomorrow), or a flight west across midnight.
        // It is lived time that already counted, so it holds the day — no
        // advance, no rewrite of `lastActiveDate`, no failure. A real jump back
        // of more than a day is still refused, as it always was.
        if (isDay(date) && isDay(last) && daysBetween(date, last) <= 1) {
          this.emit("store.clock.held", undefined, { date, last });
          return this.livedDay();
        }
        throw new StoreError("CLOCK_BACKWARDS", { date, last });
      }
      if (date === last) return this.livedDay();
      const next = this.livedDay() + 1;
      this.ops.run("UPDATE meta SET value = ? WHERE key = 'livedDay'", String(next));
      this.ops.run("UPDATE meta SET value = ? WHERE key = 'lastActiveDate'", date);
      return next;
    });
    this.emit("store.clock", undefined, { livedDay: day, date });
    return day;
  }

  setMeta(key: string, value: string): void {
    // One of the few a person answered for the whole memory (`SETTINGS_THAT_TRAVEL`) is a door of its own.
    if (settingTravels(key) && this.bare()) return this.door(() => this.setMeta(key, value));
    this.mutate("setMeta", () => {
      this.ops.run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", key, value);
    });
    if (settingTravels(key)) this.note({ did: "setting", key, value });
    this.emit("store.meta", undefined, { key });
  }

  /**
   * Many meta rows, ONE transaction and one ring line.
   *
   * `setMeta` in a loop is one write transaction — one lock acquisition — per
   * key, and the caller this exists for moves a whole window's worth of the
   * backfill's give-up counters at a boundary where the adapter has measured six
   * overlapping workers against a 5 s busy timeout (adapter `NOTES.md`, I33).
   * One `mutate` is one acquisition and rolls back as a unit: the same bargain
   * `linkMany` and `setRanking` already make, and the reason the ring gets a
   * count here rather than N identical `key` lines.
   *
   * Keys repeated within one call resolve last-wins, as `INSERT OR REPLACE` does
   * anywhere else. An empty list still crosses the stance check, because a
   * stand-down that depends on how much work there was is not a stand-down.
   */
  setMetaMany(entries: readonly (readonly [string, string])[]): void {
    this.mutate("setMetaMany", () => {
      for (const [key, value] of entries) {
        this.ops.run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", key, value);
      }
    });
    this.emit("store.meta", undefined, { count: entries.length });
  }

  /**
   * READ, CHANGE AND WRITE ONE META ROW IN ONE TRANSACTION (2026-10-01, review
   * of #308). `fn` gets the row as it stands INSIDE the write transaction —
   * `BEGIN IMMEDIATE`, so a second process doing the same waits on the busy
   * timeout and then reads what the first wrote — and returns the new value,
   * `null` to delete the row, or `undefined` to leave it. What `fn` returned is
   * returned. For a row two processes change at once (the write-up progress
   * map), where `getMeta` then `setMeta` would lose one of them.
   */
  updateMeta(key: string, fn: (current: string | undefined) => string | null | undefined): string | null | undefined {
    if (settingTravels(key) && this.bare()) return this.door(() => this.updateMeta(key, fn));
    const out = this.mutate("updateMeta", () => {
      const row = this.ops.get<{ value: string }>("SELECT value FROM meta WHERE key = ?", key);
      const next = fn(row?.value);
      if (next === null) this.ops.run("DELETE FROM meta WHERE key = ?", key);
      else if (next !== undefined) this.ops.run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", key, next);
      return next;
    });
    if (out !== undefined && settingTravels(key)) this.note({ did: "setting", key, value: out });
    this.emit("store.meta", undefined, { key });
    return out;
  }

  // ── box 2: per-session gate state (SEAMS item B) ───────────────────────────

  /**
   * Upsert gate records. One transaction, one row per record — a writer replaces
   * only the records it names, so two processes in one session cannot drop each
   * other's (recall/INTERFACE-GAPS.md §1, scar §2.1).
   */
  setGateRecords(rows: readonly GateRecordInput[]): void {
    // Stance FIRST, then the empty check: an observer must refuse even a no-op
    // write, or the stand-down becomes conditional on the payload (G6).
    this.assertWritable("setGateRecords");
    if (rows.length === 0) return;
    this.ops.transaction(() => {
      const st = this.ops.prepare(
        `INSERT OR REPLACE INTO gate_session
           (session_id, kind, ref, turn, tier, trains, value, last_day)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const r of rows) {
        st.run(
          r.sessionId,
          r.kind,
          r.ref,
          r.turn,
          r.tier ?? null,
          r.trains === undefined || r.trains === null ? null : r.trains ? 1 : 0,
          r.value ?? null,
          r.lastDay,
        );
      }
    });
    this.emit("store.gate.records", undefined, { count: rows.length });
  }

  gateRecords(sessionId: string, kind?: string): GateSessionRow[] {
    return historyReads.gateRecords(this, sessionId, kind);
  }

  /**
   * The retention sweep the meta keyspace could never have (recall's gap §1: "a
   * long-lived store accumulates one dead row per session forever"). Operational
   * state with a lifetime, swept on the active-day clock beside the version prune.
   */
  pruneGateSessions(): PruneReport {
    const report = this.mutate("pruneGateSessions", () => {
      const cutoffDay = this.livedDay() - this.retentionDays;
      const doomed = this.ops.get<{ n: number }>(
        "SELECT COUNT(*) AS n FROM gate_session WHERE last_day < ?",
        cutoffDay,
      );
      this.ops.run("DELETE FROM gate_session WHERE last_day < ?", cutoffDay);
      return { pruned: doomed?.n ?? 0, cutoffDay, retentionDays: this.retentionDays };
    });
    this.emit("store.gate.pruned", undefined, {
      count: report.pruned,
      cutoffDay: report.cutoffDay,
    });
    return report;
  }

  /**
   * Rewrite one record's `value` across EVERY session, in one transaction:
   * the rows of `(kind, ref)` whose value contains `contains` are handed to
   * `rewrite`, and a returned string that differs replaces the value — only
   * the value; the row, its turn and its day stay. `null` leaves a row alone.
   * Each update is conditioned on the value it read, so it never writes over
   * a newer save. Returns how many rows changed. The store knows nothing of
   * what the value means: `recall/session.ts#clearIdleCarries` does, and uses
   * this to take typed cue tokens out of sessions that have gone quiet.
   */
  rewriteGateValues(kind: string, ref: string, contains: string, rewrite: (value: string) => string | null): number {
    const changed = this.mutate("rewriteGateValues", () => {
      const rows = this.ops.all<{ session_id: string; value: string }>(
        "SELECT session_id, value FROM gate_session WHERE kind = ? AND ref = ? AND value IS NOT NULL AND instr(value, ?) > 0",
        kind,
        ref,
        contains,
      );
      let n = 0;
      for (const row of rows) {
        const next = rewrite(row.value);
        if (next === null || next === row.value) continue;
        this.ops.run(
          "UPDATE gate_session SET value = ? WHERE session_id = ? AND kind = ? AND ref = ? AND value = ?",
          next,
          row.session_id,
          kind,
          ref,
          row.value,
        );
        n++;
      }
      return n;
    });
    this.emit("store.gate.rewritten", undefined, { kind, count: changed });
    return changed;
  }

  // ── box 2: the durable event log (SEAMS item K) ────────────────────────────

  /**
   * Append one event. Returns its seq, or 0 when a `dedupKey` latch refused a
   * repeat — the caller can tell "recorded" from "already recorded", which is
   * what replay idempotence needs to stay a fact rather than a hope.
   */
  appendEvent(input: EventInput): number {
    const seq = this.mutate("appendEvent", () => {
      this.ops.run(
        `INSERT OR IGNORE INTO events (at, day, name, ref, dedup_key, payload)
         VALUES (?, ?, ?, ?, ?, ?)`,
        this.nowFn(),
        input.day,
        input.name,
        input.ref ?? null,
        input.dedupKey ?? null,
        // A payload that is a JSON object carries the build that wrote it
        // (2026-10-22, `operational.ts#withBuild`); none stays none.
        input.payload === undefined || input.payload === null
          ? null
          : JSON.stringify(withBuild(input.payload)),
      );
      const row = this.ops.get<{ n: number }>("SELECT changes() AS n");
      if ((row?.n ?? 0) === 0) return 0;
      return this.ops.get<{ seq: number }>("SELECT last_insert_rowid() AS seq")?.seq ?? 0;
    });
    this.emit("store.event.appended", input.ref ?? undefined, {
      name: input.name,
      seq,
      deduped: seq === 0,
    });
    return seq;
  }

  /**
   * Oldest first by default, so a story reads in the order it happened.
   *
   * `order: "desc"` is NEWEST first (cli INTERFACE-GAPS §10): with a `limit`, an
   * ascending read is the OLDEST N rows, so "the newest row of this name" was not
   * a query — a caller that took `rows.at(-1)` off a full window was reading last
   * week. `eventLog({ name, order: "desc", limit: 1 })` is that row, exactly.
   * Rows come back in the order asked for; nothing is re-sorted after the LIMIT.
   */
  eventLog(filter?: EventLogFilter): EventRow[] {
    return historyReads.eventLog(this, filter);
  }

  /**
   * THE LOG COUNTED BY NAME, in SQL — one `GROUP BY`, no row leaves the
   * database (cli INTERFACE-GAPS §11, dashboard INTERFACE-GAPS §5).
   *
   * Sorted by name. Every name present in the window appears exactly once, so
   * this is also the distinct-name read: a writer that appended a name no
   * registry knows shows up here rather than going unlisted. A name with no
   * rows in the window is ABSENT, not zero — a caller rendering a vocabulary
   * looks its names up and reads a miss as never.
   *
   * `sinceDay` bounds on the LIVED-day column (`day >= ?`, as `eventLog` does);
   * `sinceAt` on the wall clock the row was written at (`at >= ?`, epoch ms).
   * Both may be given. Neither reads a payload: a count by a calendar date some
   * payloads carry (`adapters/fired.ts` dates rows by `payload.date`) is not a
   * column and is not answered here.
   *
   * READ-ONLY: never enters `mutate`, so an observer may ask it.
   */
  eventCounts(filter?: { sinceDay?: number; sinceAt?: number }): EventCount[] {
    return historyReads.eventCounts(this, filter);
  }

  /**
   * EVERY NAME'S ALL-TIME COUNT (FD1 step 2): the rows held plus the daily
   * summaries of the per-turn rows the sweep let go (`reads-history.ts`). What
   * a count shown as all-time reads; `eventCounts` stays the rows held.
   * READ-ONLY.
   */
  eventCountsAllTime(): EventCount[] {
    return historyReads.eventCountsAllTime(this);
  }

  /** The daily summaries, parsed, oldest first, and the lived days they cover (FD1 step 2). READ-ONLY. */
  rolledDays(): ReturnType<typeof historyReads.rolledDays> {
    return historyReads.rolledDays(this);
  }

  /** Every event name the log holds, sorted. `eventCounts()` without the counts. */
  eventNames(): string[] {
    return this.ops.all<{ name: string }>("SELECT DISTINCT name FROM events ORDER BY name").map((r) => r.name);
  }

  /**
   * Bounded retention — logs are telemetry, not canonical memory: "the one
   * system-path exception to no-deletion — bounded-retention logs"
   * (`docs/harvest/behavioral-spec.md` #17, v1's `pruneLogs` in `log-audit.md`
   * §3). Events carrying a `dedupKey` are KEPT regardless of age: they are the
   * replay latch, and sweeping one would let a replayed day re-append a record
   * the store already accounted for.
   *
   * `limit` caps the rows one call deletes, OLDEST FIRST by `seq`, so a pass on a
   * store that has never been swept cannot run long or hold the write lock across
   * a backlog: it takes the cap's worth and reports how much is left. Its caller
   * is `sleep/log.ts`, on the cycle's own budget; before 2026-09-05 nothing
   * called this at all (`sleep/NOTES.md` §13), and the window it documents was
   * a number the log was eligible for and never subject to.
   */
  pruneEvents(opts: { limit?: number } = {}): EventPruneReport {
    const limit = opts.limit === undefined ? null : Math.max(0, Math.floor(opts.limit));
    const report = this.mutate("pruneEvents", () => {
      const cutoffDay = this.livedDay() - this.retentionDays;
      // FD1 step 2: the per-turn names go at the shorter window, rolled up first.
      const window = historyReads.eventWindow(this);
      const rolled = this.rollUpShortEvents(window.shortCutoffDay);
      const eligible = this.ops.get<{ n: number }>(`SELECT COUNT(*) AS n FROM events WHERE ${window.sql}`, ...window.args)?.n ?? 0;
      if (limit === null) {
        this.ops.run(`DELETE FROM events WHERE ${window.sql}`, ...window.args);
      } else {
        this.ops.run(
          `DELETE FROM events WHERE seq IN (
             SELECT seq FROM events WHERE ${window.sql}
             ORDER BY seq ASC LIMIT ?)`,
          ...window.args,
          limit,
        );
      }
      const pruned = this.ops.get<{ n: number }>("SELECT changes() AS n")?.n ?? 0;
      return {
        pruned,
        eligible,
        remaining: eligible - pruned,
        limit,
        cutoffDay,
        retentionDays: this.retentionDays,
        shortCutoffDay: window.shortCutoffDay,
        shortRetentionDays: window.shortRetentionDays,
        rolled,
      };
    });
    this.emit("store.events.pruned", undefined, {
      count: report.pruned,
      eligible: report.eligible,
      remaining: report.remaining,
      limit: report.limit,
      cutoffDay: report.cutoffDay,
      retentionDays: report.retentionDays,
      shortCutoffDay: report.shortCutoffDay,
      rolled: report.rolled,
    });
    return report;
  }

  /**
   * THE DAILY ROLL-UP (FD1 step 2), inside `pruneEvents`' transaction and
   * BEFORE its delete: for every lived day before `shortCutoffDay` that still
   * holds unlatched rows of `SHORT_RETENTION_NAMES` and has no roll-up yet, one
   * `events.rolled` row latched `events.rolled.<day>`, its payload the day's
   * summary (`core/event-rollup.ts#summarizeDay`: counts, spans, the filtered
   * counts, the ids credited for use, probe-oq4's two reports). Written before
   * the first row of that day is deleted, so a day the capped delete leaves
   * half-swept already has its whole summary; the latch keeps a later pass
   * from writing a smaller one, and the all-time readers skip a rolled day's
   * remaining rows (`reads-history.ts#rolledDays`). Latched rows are never
   * swept: ~1 row per lived day, kept by design. One day read at a time.
   * Returns the rows written.
   */
  private rollUpShortEvents(shortCutoffDay: number): number {
    if (SHORT_RETENTION_NAMES.length === 0) return 0;
    const marks = SHORT_RETENTION_NAMES.map(() => "?").join(", ");
    const days = this.ops.all<{ day: number }>(
      `SELECT DISTINCT day FROM events
        WHERE name IN (${marks}) AND dedup_key IS NULL AND day < ?
          AND NOT EXISTS (SELECT 1 FROM events r WHERE r.dedup_key = '${EVENTS_ROLLED_EVENT}.' || events.day)
        ORDER BY day`,
      ...SHORT_RETENTION_NAMES,
      shortCutoffDay,
    );
    let written = 0;
    // A REMOVED OR HELD ID NEVER ENTERS A SUMMARY (review of #776): summaries are
    // kept at any age, the rows they replace were not, so the deny-list is
    // read once here and every id on it is left out of `used`.
    const denied = days.length === 0 ? new Set<string>() : new Set(this.deniedIds());
    for (const { day } of days) {
      const rows = this.ops.all<RollupRow>(
        `SELECT name, day, at, ref, payload FROM events WHERE day = ? AND dedup_key IS NULL AND name IN (${marks}) ORDER BY seq`,
        day,
        ...SHORT_RETENTION_NAMES,
      );
      const lookups = this.ops.all<RollupRow>(
        "SELECT name, day, at, payload FROM events WHERE day = ? AND name = 'mcp.recall' ORDER BY seq",
        day,
      );
      this.ops.run(
        `INSERT OR IGNORE INTO events (at, day, name, ref, dedup_key, payload) VALUES (?, ?, ?, NULL, ?, ?)`,
        this.nowFn(),
        day,
        EVENTS_ROLLED_EVENT,
        `${EVENTS_ROLLED_EVENT}.${String(day)}`,
        JSON.stringify(withBuild({ ...summarizeDay(day, rows, lookups, denied) })),
      );
      written += this.ops.get<{ n: number }>("SELECT changes() AS n")?.n ?? 0;
    }
    return written;
  }

  /**
   * The log counted, not touched. READ-ONLY by construction — it never calls
   * `mutate`, so an observer may ask it (the cycle's read-only report does) and
   * `counterparts verify` prints it without opening a writable store.
   */
  eventLogCensus(): EventLogCensus {
    return historyReads.eventLogCensus(this);
  }

  /** The moment lived day `day` began, as the log saw it (FD1 step 2; `reads-history.ts`). READ-ONLY. */
  livedDayStartAt(day: number): number | null {
    return historyReads.livedDayStartAt(this, day);
  }

  /** The growing association tables counted: edges, cue pairs (FD1 step 2; `reads-history.ts`). READ-ONLY. */
  growthCounts(sinceAt: number): ReturnType<typeof historyReads.growthCounts> {
    return historyReads.growthCounts(this, sinceAt);
  }

  /** The edges' half of `growthCounts` alone (FD1 step 2; the Association line). READ-ONLY. */
  edgeGrowth(sinceAt: number): { rows: number; recent: number } {
    return historyReads.edgeGrowth(this, sinceAt);
  }

  /** The event log's bytes on disk, exact where SQLite has `dbstat` (FD1 step 2; `reads-history.ts`). READ-ONLY. */
  eventLogBytes(): { bytes: number; exact: boolean } {
    return historyReads.eventLogBytes(this);
  }

  /** The live memories against the curve: in reach, below, under the floor (FD1 step 2; `reads-memories.ts`). READ-ONLY. */
  reachCensus(): ReturnType<typeof memoryReads.reachCensus> {
    return memoryReads.reachCensus(this);
  }

  /** Memories born and archived over a window (FD1 step 2; `reads-memories.ts`). READ-ONLY. */
  memoryFlow(sinceDay: number, sinceAt: number): ReturnType<typeof memoryReads.memoryFlow> {
    return memoryReads.memoryFlow(this, sinceDay, sinceAt);
  }

  // ── box 3: the ranking cache (SEAMS item J) ────────────────────────────────

  /**
   * Materialize `strength(m, d)` / `band(m, d)` into box 3. Box 3 only: nothing
   * here is truth, and `rebuildCache()` drops it with the rest of the cache. A
   * replayed day is a no-op by construction — same state, same day, same number.
   */
  setRanking(rows: readonly RankingRow[]): void {
    this.assertWritable("setRanking");
    if (rows.length === 0) return;
    this.cache.transaction(() => {
      const st = this.cache.prepare(
        "INSERT OR REPLACE INTO ranking (memory_id, strength, band, day) VALUES (?, ?, ?, ?)",
      );
      for (const r of rows) st.run(r.id, r.strength, r.band, r.day);
    });
    this.emit("store.ranking", undefined, { count: rows.length });
  }

  /**
   * A DERIVED NOTE IN BOX 3 (2026-10-19, recall's habituation): one
   * `cache_meta` row, keyed by `key`, whose value its writer can rebuild from
   * the store's own rows. Never truth: `rebuildCache()` drops it with the rest
   * of `cache_meta`, and no table or schema version changes. Null when absent
   * or unreadable.
   */
  cacheNote(key: string): string | null {
    try {
      return this.cache.get<{ value: string }>("SELECT value FROM cache_meta WHERE key = ?", `note:${key}`)?.value ?? null;
    } catch {
      return null;
    }
  }

  /** Write a derived note (`cacheNote`). Refused under observer, like every box-3 write. */
  setCacheNote(key: string, value: string): void {
    this.assertWritable("setCacheNote");
    this.cache.run("INSERT OR REPLACE INTO cache_meta (key, value) VALUES (?, ?)", `note:${key}`, value);
  }

  /**
   * Drop rows from box 3's ranking (2026-10-10): a row the turn-down no longer
   * ranks — a chapter's copy, a handoff — must not sit there at the strength
   * it was last read at, or the ambient prefilter (`search`'s `minStrength`)
   * would keep reading it as below reach.
   */
  dropRanking(ids: readonly string[]): void {
    this.assertWritable("dropRanking");
    if (ids.length === 0) return;
    this.cache.transaction(() => {
      const st = this.cache.prepare("DELETE FROM ranking WHERE memory_id = ?");
      for (const id of ids) st.run(id);
    });
  }

  /**
   * THE TURN-DOWN'S WORK LIST (2026-10-10, review 13 C2): live rows whose
   * next-change day has come (`physics#nextChangeDay`), or that have none yet
   * (NULL — never looked at, or an input of the curve was written since and a
   * trigger cleared it). Ordered by id, for the phase's cursor. Indexed
   * (`memories(archived, next_change_day)`).
   */
  turnDownDue(day: number): string[] {
    return this.ops
      .all<{ id: string }>(
        "SELECT id FROM memories WHERE archived = 0 AND (next_change_day IS NULL OR next_change_day <= ?) ORDER BY id",
        day,
      )
      .map((r) => r.id);
  }

  /**
   * Write the turn-down's next-change days back (v13). Derived bookkeeping, not
   * an input of anything: no event, no `updated_at`, and the column is outside
   * the trigger's list, so writing it clears nothing.
   */
  setNextChangeDays(rows: readonly { id: string; day: number }[]): void {
    this.assertWritable("setNextChangeDays");
    if (rows.length === 0) return;
    this.ops.transaction(() => {
      const st = this.ops.prepare("UPDATE memories SET next_change_day = ? WHERE id = ?");
      for (const r of rows) st.run(r.day, r.id);
    });
  }

  /**
   * Rows born on lived day `day`, counted by kind — every row but a chapter
   * (`type = 'episode'`), archived ones included: the sleep census's
   * "created" (`sleep/cycle.ts#census`), as one grouped read.
   */
  bornOn(day: number): { kind: Kind; n: number }[] {
    return this.ops.all<{ kind: Kind; n: number }>(
      "SELECT kind, COUNT(*) AS n FROM memories WHERE birth_day = ? AND type != 'episode' GROUP BY kind",
      day,
    );
  }

  /**
   * HOW MANY LIVE MEMORIES ARE BELOW REACH NOW (2026-10-10, review 03 C3: the
   * dashboard counts below reach and exited apart) — as the last decay pass
   * read them (box 3's `ranking`, a pass stale at most): live rows that are not
   * chapters, ranked under physics' `REACH` and not in the identity band. A
   * chapter's copy and a handoff have no ranking row, so they are never
   * counted. Exited (archived) rows are counted by the prune's own records.
   */
  belowReachCount(): number {
    return memoryReads.belowReachCount(this);
  }

  /**
   * THE OLD-CLAIMS ERA, as it stands (2026-10-10, `operational.ts#eraClaimOf`):
   * the cutoff the curve reads (null: off), the moment first recorded (what
   * `--on` restores), and how many live memories the curve now reads at
   * today's default rather than their stored claim — `down` below it (an old
   * explicit claim, or an old default above today's), `up` above it (an old
   * default below today's, 2026-10-11); `affected` is both. A read; one pass
   * over the live memory rows, each through `row()` so the hold and the cutoff
   * are the ones the curve sees. A dream's merged memory carrying its best
   * source's moment (`ERA_WRITTEN_AT_META`, 2026-10-11) is a candidate too,
   * whatever its own `created_at`; `eraClaimOf` decides.
   */
  claimsEra(): { cutoff: number | null; recorded: number | null; affected: number; down: number; up: number } {
    return memoryReads.claimsEra(this);
  }

  /** Every row's next-change day forgotten (a new curve: the turn-down looks at all of them once). */
  clearNextChangeDays(): void {
    this.assertWritable("clearNextChangeDays");
    this.ops.run("UPDATE memories SET next_change_day = NULL WHERE next_change_day IS NOT NULL");
  }

  ranking(id: string): RankingRow | undefined {
    const row = this.cache.get<{ memory_id: string; strength: number; band: string; day: number }>(
      "SELECT * FROM ranking WHERE memory_id = ?",
      id,
    );
    return row === undefined
      ? undefined
      : { id: row.memory_id, strength: row.strength, band: row.band as Band, day: row.day };
  }

  rankingAll(): Map<string, RankingRow> {
    return historyReads.rankingAll(this);
  }

  /**
   * Bounded versioning (contract §4): superseded-version rows older than H lived
   * days go. Every discard reports what and how much (scar §2.4).
   *
   * **THIS DELETES THE OWNER'S EARLIER WORDS, and since the floor that is the
   * plain truth of it.** The line that used to stand here said "the archived
   * prose file is left where it is — this module destroys nothing", and it was
   * true: a version row was a NOTE about a file nothing ever unlinked, so the
   * prune cost the history its index and not one word. The words are IN the row
   * now, so at H the wording itself is gone.
   *
   * Kept anyway, at 90 lived days (owner ruling 1, 2026-09-18), and his reason
   * is the general steer: simple, elegant working-memory mechanics over keeping
   * everything, and losing some history after a month or two is an acceptable
   * price. Our own store sets `retentionDays` high for debugging.
   *
   * **Except the self page** (owner, 2026-12-15: "yes keep all of those",
   * reversing ruling 1 for the page): every old version of the page's row is
   * kept, whatever its age, on every store, local and hosted. `pruned` counts
   * only what went; `kept` counts the page versions the cutoff would have taken.
   * `test/self-page.test.ts` proves it through the night's versions phase.
   */
  pruneSupersededVersions(): PruneReport {
    const report = this.mutate("pruneSupersededVersions", () => {
      const cutoffDay = this.livedDay() - this.retentionDays;
      // The self page's row keeps every version (owner, 2026-12-15): the row
      // with `type = 'schema'`, `kind = 'self'`, `meta.role = 'page'`
      // (`page-words.ts#PAGE_ROWS`). One indexed lookup of at most a handful of rows.
      const pageRows = PAGE_ROWS;
      const doomed = this.ops.get<{ n: number }>(
        `SELECT COUNT(*) AS n FROM versions WHERE version_day < ? AND memory_id NOT IN (${pageRows})`,
        cutoffDay,
      )?.n ?? 0;
      const kept = this.ops.get<{ n: number }>(
        `SELECT COUNT(*) AS n FROM versions WHERE version_day < ? AND memory_id IN (${pageRows})`,
        cutoffDay,
      )?.n ?? 0;
      this.ops.run(
        `DELETE FROM versions WHERE version_day < ? AND memory_id NOT IN (${pageRows})`,
        cutoffDay,
      );
      return { pruned: doomed, kept, cutoffDay, retentionDays: this.retentionDays };
    });
    this.emit("store.versions.pruned", undefined, {
      count: report.pruned,
      kept: report.kept ?? 0,
      cutoffDay: report.cutoffDay,
      retentionDays: report.retentionDays,
    });
    return report;
  }

  /** Several removal records as one write (2026-12-23): a memory and the copies held with it change together, or not at all. */
  removalStep<T>(fn: () => T): T {
    if (this.released !== null) return this.mutate("appendRemovalRecord", fn);
    const undone: string[] = (this.released = []);
    let out: T;
    try {
      out = this.mutate("appendRemovalRecord", fn);
    } finally {
      this.released = null;
    }
    for (const id of undone) this.reindexUndone(id);
    return out;
  }

  /** What an undo inside a `removalStep` brought back, to be indexed once that is committed. */
  private released: string[] | null = null;

  /**
   * The store's half of the owner-removal seam: the canonical, append-only record.
   * A later stage appends; it never rewrites the earlier line (§16 G8). If this
   * cannot be written, the caller must move nothing (§16 G10).
   */
  appendRemovalRecord(note: RemovalNote, opts: { unless?: () => boolean; at?: number } = {}): number {
    // `unless` (HD1's claim, 2026-11-04): asked INSIDE the write transaction —
    // `BEGIN IMMEDIATE`, so a second process asking the same waits on the busy
    // timeout and then reads what the first wrote (`putUnless`'s pattern). True
    // writes nothing and returns 0. `at`: the caller's clock for this row, when
    // the caller's decision was made on it (the hold sweep's `now`).
    const seq = this.mutate("appendRemovalRecord", () => {
      if (opts.unless?.() === true) return 0;
      this.ops.run(
        "INSERT INTO removal_record (memory_id, stage, at, actor, reason) VALUES (?, ?, ?, ?, ?)",
        note.memoryId,
        note.stage,
        opts.at ?? this.nowFn(),
        note.actor,
        note.reason ?? null,
      );
      const row = this.ops.get<{ seq: number }>("SELECT last_insert_rowid() AS seq");
      // ON THE INDEX'S LIST WITH THE UNDO ITSELF: killed before the indexing below, the worker does it.
      if (note.stage === "released") this.pendIndex(note.memoryId);
      return row?.seq ?? 0;
    });
    if (seq === 0) return 0;
    this.emit("store.removal.recorded", note.memoryId, { stage: note.stage, seq });
    // AN UNDO PUTS IT BACK IN THE WORD INDEX (HD1). A cache rebuild inside the
    // window (`verify --rebuild`, a repair, a migration) skips every denied id,
    // the held one too, so a `released` re-indexes that one row from its own
    // prose — the lexical half; a vector the rebuild dropped comes back with
    // the worker's backfill. Only a row that is live and no longer denied.
    if (note.stage === "released") {
      if (this.released === null) this.reindexUndone(note.memoryId);
      else this.released.push(note.memoryId);
    }
    return seq;
  }

  /**
   * LIFT ONE ERASE, AND THE ID IS FREE AGAIN (sync; the coordinator's ruling, 2027-01-01): a computer that was offline
   * erased a memory whose undo the person's account had already taken. Nothing else may lift an erase, so the caller
   * (`core/sync/deletes.ts`) holds that undo in its hands, and this refuses an id that isn't erased from a delete made at
   * exactly `heldAt`. A handoff's earlier versions, which went with it and have no delete of their own, are lifted with it.
   *
   * INSIDE THE WRITE THAT PUTS THE MEMORY BACK, and only there: the stripped row goes, and whatever points at the id
   * (an older memory it took the place of) is checked when that write ends. Nothing put back: nothing lifted.
   */
  liftDenial(id: string, heldAt: number): boolean {
    return this.mutate("liftDenial", () => {
      const row = this.row(id);
      if (!this.isErased(id) || !this.removalRecord(id).some((r) => r.stage === "held" && r.at === heldAt)) return false;
      if (row !== undefined && !rowTombstoned(row)) return false;
      this.ops.exec("PRAGMA defer_foreign_keys = ON");
      const earlier = this.ops.all<MemoryRow>("SELECT * FROM memories WHERE instr(meta, ?) > 0", id).filter((r) => earlierHandoffOf(r) === id && rowTombstoned(r) && this.isErased(r.id));
      for (const x of [id, ...earlier.map((r) => r.id)]) {
        this.ops.run("DELETE FROM versions WHERE memory_id = ?", x);
        this.ops.run("DELETE FROM memories WHERE id = ?", x);
        this.ops.run("DELETE FROM removal_tombstone WHERE memory_id = ?", x);
        this.ops.run("DELETE FROM meta WHERE key = ?", `${CARD_TOMBSTONE_PREFIX}${x}`);
        this.appendRemovalRecord({ memoryId: x, stage: "restored", actor: "self", reason: "undone in time on another computer" });
      }
      return true;
    });
  }

  /**
   * AFTER THE UNDO IS COMMITTED, never inside its write (2027-01-01). Inside it, an erase beside this one still saw the
   * memory as deleted and took its words out again; and while this waited for the index, nobody else could save.
   */
  private reindexUndone(id: string): void {
    // In a door that isn't committed yet: once it is.
    if (this.indexing !== null) return void this.indexing.undone.add(id);
    try {
      let says = "";
      this.hardlyWaiting(() => this.cache.transaction(() => {
        // Read once the index is ours: it may have been waited for.
        says = this.saysNow(id);
        const row = this.row(id);
        if (row === undefined || row.archived === 1 || row.superseded_by !== null || this.isDenied(id)) return;
        indexDoc(this.cache, id, indexTextOf(row.title, row.body));
      }));
      for (const w of this.writtenMeanwhile) w.add(id);
      this.unpendIndex(new Map([[id, says]]));
    } catch (err) {
      // The undo stands. An erase making the whole index again outlasts the wait, and has left this one out: the worker's.
      this.deferIndex(id, errorCode(err));
      this.indexAgainSoon(id);
      this.emit("store.removal.reindex.failed", id, {});
    }
  }

  /**
   * AN ERASE BEGINS: what every row said, by its hash, before any of it is
   * rewritten, for `reindexSince` to compare. An erase changes more rows than
   * the erased one (a reflection that quoted it is blanked by plain SQL, an old
   * memory it replaced comes back), so it is the rows that are asked, not a list
   * somebody keeps. One cut short leaves its note, and the next rebuilds the lot.
   *
   * THE NOTE FIRST, THEN THE READING, which takes a while and goes in pieces. Another erase that blanks a row before its
   * hash is read here has changed the note by then, and the whole index is made again, as after one cut short.
   */
  noteRows(): Steps<EraseMark> {
    this.assertWritable("noteRows");
    return this.noteRowsSteps();
  }

  private *noteRowsSteps(): Steps<EraseMark> {
    const owed = this.owedNow();
    const whole = this.mutate("noteRows", () => {
      const had = this.getMeta(ERASING_META_KEY) !== undefined;
      this.setMeta(ERASING_META_KEY, owed);
      return had;
    });
    const rows = whole ? new Map<string, string>() : yield* this.rowsAsIndexed();
    return { whole: whole || this.getMeta(ERASING_META_KEY) !== owed, rows, owed };
  }

  private owedNow(): string {
    return `${String(this.nowFn())}.${randomBytes(8).toString("hex")}`;
  }

  /** The index has every erase up to when `was` was read; one since then has changed the note, and it stands. Never throws: left behind, the work is only done again. */
  private indexPaid(was: string | undefined): void {
    try {
      this.updateMeta(ERASING_META_KEY, (now) => (now === was ? null : undefined));
    } catch {
      this.emit("cache.erased.note", undefined, {});
    }
  }

  /**
   * THE ERASED WORDS OUT OF BOX 3 (2027-01-01). Until then each erase rebuilt
   * the whole index: seconds in a large memory, with everyone on the server
   * waiting. Now what is denied goes from every table, and each row the erase
   * changed is indexed again as it stands, or goes if it isn't live. Its old
   * vector goes too: it was made of the old words.
   *
   * THE BYTES ARE NOT THIS METHOD'S, and never were the rebuild's: a deleted row
   * stays legible in its page until the `VACUUM` and the checkpoint that follow
   * (the console's `reclaim`), which write the file anew from live
   * rows alone. This sees to it that no live row holds the words.
   *
   * EVERY LIVE ROW IS COMPARED WITH ITS ENTRY, word for word, so whatever the index is behind on is put right, an
   * interrupted save too. Only a vector doesn't show what it was made of: all of them are made again when an earlier erase
   * never got here, or the index may have some that don't follow their memory's words.
   *
   * IN PIECES, and others save in between. Nothing found in an earlier piece is trusted for a write: each batch is a
   * transaction that asks again who is deleted and reads its rows then. An entry somebody wrote since this began is
   * theirs, and right. One cut short leaves its note, and the next does all of it again.
   */
  reindexSince(mark: EraseMark): Steps<Reindexed> {
    this.assertWritable("reindexSince");
    return this.reindexSteps(mark);
  }

  private *reindexSteps(mark: EraseMark): Steps<Reindexed> {
    // Before any row is read: what it says now is what this pays (`ERASING_META_KEY`).
    const owed = this.getMeta(ERASING_META_KEY);
    if (cacheAhead(this.cache) !== null) return this.reindexAll(owed);
    const written = new Set<string>();
    this.writtenMeanwhile.add(written);
    try {
      const terms = this.cache.get<{ value: string }>("SELECT value FROM cache_meta WHERE key = ?", TERMS_META_KEY)?.value;
      const all = mark.whole || terms !== STEMMER_VERSION || !vectorsFollowWords(this.cache);
      const vectors = all ? embeddingCount(this.cache) : 0;
      const hold = all ? heldEmbedder(this.cache) : null;
      const { behind, live } = yield* this.behind(mark);
      const rest = all && (vectors > 0 || this.embed !== undefined) ? live : [];
      const { removed, reindexed } = yield* this.reindexEach(behind, rest, written, all);
      this.indexPaid(owed);
      this.vectorsDropped(vectors, hold);
      this.emit("cache.erased", undefined, { removed, reindexed });
      return { rebuilt: all, removed, reindexed };
    } catch (err) {
      // Busy is for a later try (the note stands). Anything else is an index that can't be read: made again.
      if (isLocked(err)) throw err;
      return this.reindexAll(owed);
    } finally {
      this.writtenMeanwhile.delete(written);
    }
  }

  /** A test's is 0: as many pieces as there can be. */
  private pieceMs = PIECE_MS;

  /** For each `reindexSteps` under way, the ids this store has indexed since it began. */
  private readonly writtenMeanwhile = new Set<Set<string>>();

  /** In one transaction: one cut short leaves the index as it was, and its note. */
  private reindexAll(owed: string | undefined): Reindexed {
    const report = this.cache.transaction(() => this.rebuildCache());
    this.indexPaid(owed);
    return { rebuilt: true, removed: report.skippedDenied, reindexed: report.indexed };
  }

  /** Each of these as its row is by then: out of the index, and in again if it is live. Of `rest` only the vector. */
  private *reindexEach(behind: ReadonlySet<string>, rest: readonly string[], written: ReadonlySet<string>, all: boolean): Steps<{ removed: number; reindexed: number }> {
    const ids = [...behind, ...rest.filter((id) => !behind.has(id))];
    let removed = 0;
    let reindexed = 0;
    /** As its row is now. Inside the piece's write. */
    const again = (id: string, denied: ReadonlySet<string>): void => {
      if (denied.has(id)) {
        forgetDoc(this.cache, id);
        removed += 1;
        return;
      }
      if (written.has(id)) return;
      const words = behind.has(id);
      if (words) forgetDoc(this.cache, id);
      else {
        this.cache.run("DELETE FROM embeddings WHERE memory_id = ?", id);
        forgetNeighbours(this.cache, id);
        if (this.embed === undefined) return;
      }
      const row = this.row(id);
      if (row === undefined || row.archived === 1 || row.superseded_by !== null) return;
      const text = indexTextOf(row.title, row.body);
      const vec = this.embed && !noVector(row.type, parseMeta(row.meta, id)["role"]) ? this.embed(text) : null;
      if (words) {
        indexDoc(this.cache, id, text, vec ?? undefined);
        reindexed += 1;
      } else if (vec !== null) setEmbedding(this.cache, id, vec);
    };
    for (let at = 0; ; ) {
      let next = at;
      this.cache.transaction(() => {
        // ASKED AGAIN, HERE: a memory undone meanwhile has its words back in the index. Whoever writes to it next waits
        // until this is done, so nothing read from here on is old.
        const denied = new Set(this.deniedIds());
        // From when the index is ours: it may have been waited for.
        const over = pieces(this.pieceMs);
        while (next < ids.length) {
          again(ids[next++]!, denied);
          if (over()) break;
        }
        if (next < ids.length) return;
        // Derived notes name memories by id; their writers make them again (`cacheNote`).
        this.cache.run("DELETE FROM cache_meta WHERE key LIKE 'note:%'");
        if (!all) return;
        markVectorsFollowWords(this.cache);
        // No vectors, no tag and no hold on them, as after a rebuild that drops them: the next one written tags anew.
        if (embeddingCount(this.cache) === 0) for (const key of [EMBEDDER_META_KEY, EMBEDDER_REBUILD_META_KEY, EMBEDDER_HELD_META_KEY]) this.cache.run("DELETE FROM cache_meta WHERE key = ?", key);
        this.cache.run("INSERT OR REPLACE INTO cache_meta (key, value) VALUES (?, ?)", TERMS_META_KEY, STEMMER_VERSION);
        this.cache.run("DELETE FROM cache_meta WHERE key = ?", TERMS_CURSOR_META_KEY);
      });
      at = next;
      if (at >= ids.length) return { removed, reindexed };
      yield;
    }
  }

  private *idsInIndex(): Steps<Set<string>> {
    const ids = new Set<string>();
    for (const table of ["doc_lens", "embeddings", "ranking"]) {
      for (const r of this.cache.all<{ id: string }>(`SELECT memory_id AS id FROM ${table}`)) ids.add(r.id);
      yield;
    }
    // From one memory's words to the next one's: there are sixty rows and more to each.
    const over = pieces(this.pieceMs);
    for (let after = ""; ; ) {
      const next = this.cache.get<{ id: string }>("SELECT memory_id AS id FROM doc_tokens WHERE memory_id > ? ORDER BY memory_id LIMIT 1", after);
      if (next === undefined) return ids;
      ids.add((after = next.id));
      if (over()) yield;
    }
  }

  /**
   * What the index is behind on: every id that is deleted, every row that isn't what it was when the erase began (its
   * vector too: a language the word index doesn't read shows in nothing else), every entry with no live row, and every
   * live row whose entry doesn't have its words, and only them.
   */
  private *behind(mark: EraseMark): Steps<{ readonly behind: ReadonlySet<string>; readonly live: readonly string[] }> {
    const behind = new Set<string>([...this.deniedIds(), ...this.pendingIndexIds()]);
    if (!mark.whole) for (const [id, is] of yield* this.rowsAsIndexed()) if (mark.rows.get(id) !== is) behind.add(id);
    const live = new Set<string>();
    const over = pieces(this.pieceMs);
    for (let after = ""; ; ) {
      // `+`: by id, and not by an index on `archived` that sorts them all for each page.
      const rows = this.ops.all<{ id: string; title: string | null; body: string }>(
        "SELECT id, title, body FROM memories WHERE id > ? AND +archived = 0 AND +superseded_by IS NULL ORDER BY id LIMIT 40",
        after,
      );
      const last = rows.at(-1)?.id;
      if (last === undefined) break;
      // Each one's words as SQLite reads them off the table's key, in their order; in any other they would count as behind.
      const has = new Map(
        this.cache
          .all<{ id: string; words: string }>("SELECT memory_id AS id, group_concat(token || ' ' || tf) AS words FROM doc_tokens WHERE memory_id > ? AND memory_id <= ? GROUP BY memory_id", after, last)
          .map((r) => [r.id, r.words]),
      );
      const lens = new Map(this.cache.all<{ id: string; len: number }>("SELECT memory_id AS id, len FROM doc_lens WHERE memory_id > ? AND memory_id <= ?", after, last).map((l) => [l.id, l.len]));
      for (const row of rows) {
        live.add(row.id);
        const terms = indexTerms(indexTextOf(row.title, row.body));
        const counts = new Map<string, number>();
        for (const term of terms) counts.set(term, (counts.get(term) ?? 0) + 1);
        const says = [...counts.keys()].sort().map((term) => `${term} ${String(counts.get(term))}`);
        if ((lens.get(row.id) ?? 0) !== terms.length || (has.get(row.id) ?? "") !== says.join()) behind.add(row.id);
      }
      after = last;
      if (over()) yield;
    }
    for (const id of yield* this.idsInIndex()) if (!live.has(id)) behind.add(id);
    return { behind, live: [...live] };
  }

  /** The words of the memories the index leaves out and nobody erased: put away, replaced, or on a hold. */
  private *saidOutOfIndex(): Steps<Set<string>> {
    const erased = new Set(this.deniedIds().filter((id) => this.holdState(id) === null));
    const said = new Set<string>();
    const add = (row: { id: string; title: string | null; body: string } | undefined): void => {
      if (row !== undefined && !erased.has(row.id)) for (const term of indexTerms(indexTextOf(row.title, row.body))) said.add(term);
    };
    for (const h of this.holds()) add(this.row(h.id));
    const over = pieces(this.pieceMs);
    for (let after = ""; ; ) {
      const rows = this.ops.all<{ id: string; title: string | null; body: string }>(
        "SELECT id, title, body FROM memories WHERE id > ? AND (+archived = 1 OR +superseded_by IS NOT NULL) AND body <> '' ORDER BY id LIMIT 40",
        after,
      );
      if (rows.length === 0) return said;
      rows.forEach(add);
      after = rows.at(-1)!.id;
      if (over()) yield;
    }
  }

  /** What each row says, by its hash and what decides whether it is in the index. */
  private *rowsAsIndexed(): Steps<Map<string, string>> {
    const was = new Map<string, string>();
    const over = pieces(this.pieceMs);
    for (let after = ""; ; ) {
      const rows = this.ops.all<{ id: string; was: string }>(
        "SELECT id, content_hash || '|' || archived || '|' || COALESCE(superseded_by, '') || '|' || length(body) || '|' || COALESCE(title, '') AS was FROM memories WHERE id > ? ORDER BY id LIMIT 500",
        after,
      );
      if (rows.length === 0) return was;
      for (const r of rows) was.set(r.id, r.was);
      after = rows.at(-1)!.id;
      if (over()) yield;
    }
  }

  /**
   * Box 3 only. Deleting the cache file and calling this must lose nothing
   * canonical; what cannot be recomputed is declared and counted (§5 G8).
   */
  rebuildCache(opts: RebuildOptions = {}): RebuildReport {
    this.assertWritable("rebuildCache");
    const keepVectors = opts.keepVectors === true;
    // Read the surviving vector ids BEFORE the reset, so "kept" is a count and
    // not an assumption, and so the sweep below knows what it is sweeping.
    const heldVectors = keepVectors
      ? new Set(
          this.cache
            .all<{ memory_id: string }>("SELECT memory_id FROM embeddings")
            .map((r) => r.memory_id),
        )
      : new Set<string>();
    // THE DROP-VECTORS EXIT LEAVES A DURABLE ROW (re-review NIT 2): what a
    // plain rebuild drops, and the hold it ends, read before the reset.
    const droppingVectors = keepVectors ? 0 : embeddingCount(this.cache);
    const endingHold = keepVectors ? null : heldEmbedder(this.cache);
    resetCache(this.cache, { keepEmbeddings: keepVectors });
    const denied = new Set(this.deniedIds());
    const rows = this.ops.all<MemoryRow>("SELECT * FROM memories ORDER BY id");
    let indexed = 0;
    let skippedDenied = 0;
    let skippedArchived = 0;
    let unrecomputed = 0;
    for (const row of rows) {
      if (denied.has(row.id)) {
        // A stray copy of a removed memory is skipped and LOGGED, never deleted (§16 G12).
        skippedDenied += 1;
        this.emit("cache.rebuild.denied", row.id, {});
        continue;
      }
      // Not live, not indexed. `archive` and `supersede` take a row out of box 3
      // as it goes dark; a rebuild that put it back would restore the I13 bug on
      // the owner's next `verify --rebuild` — the index's denominator would
      // count rows `recall`'s `storeSize` does not.
      if (row.archived === 1 || row.superseded_by !== null) {
        skippedArchived += 1;
        continue;
      }
      const text = indexTextOf(row.title, row.body);
      // KEEP MEANS KEEP. A row that already has a vector is not offered to the
      // embedder at all under `keepVectors` — the first version called it and
      // let `indexDoc` overwrite what it had just promised to preserve, so a
      // process with an embedder wired paid a network call per row and reported
      // the result as `keptVectors`. Two words for one behaviour is how an API
      // starts lying; the name picks the behaviour, and the caller that wants
      // fresh vectors wants a plain `rebuildCache()`.
      const held = keepVectors && heldVectors.has(row.id);
      const vec = held ? null : this.embed ? this.embed(text) : null;
      if (vec !== null) {
        if (indexDoc(this.cache, row.id, text, vec) !== null) unrecomputed += 1;
      } else {
        indexDoc(this.cache, row.id, text);
        // A miss is only a LOSS when there was nothing there to keep. Under
        // `keepVectors` the row's existing vector is still in the table, so
        // counting it un-recomputed would report a gap box 3 does not have.
        if (!held) unrecomputed += 1;
      }
      indexed += 1;
    }
    if (!keepVectors) markVectorsFollowWords(this.cache);
    // Vectors whose memory is no longer canonical do NOT survive a rebuild —
    // `keepVectors` preserves the cache, it does not resurrect a removed
    // memory's trace (§16 G12) or keep an orphan the set diff would then report
    // forever. Deleted here rather than skipped, because the plain rebuild
    // drops them by dropping the table and the two paths must agree.
    let droppedVectors = 0;
    let keptVectors = 0;
    if (keepVectors && heldVectors.size > 0) {
      const canonical = new Set(rows.map((r) => r.id));
      const del = this.cache.prepare("DELETE FROM embeddings WHERE memory_id = ?");
      this.cache.transaction(() => {
        for (const id of heldVectors) {
          if (!canonical.has(id) || denied.has(id)) {
            del.run(id);
            droppedVectors += 1;
          } else keptVectors += 1;
        }
      });
    }
    // Declared when there is no embedder at all, AND when a configured one
    // could not answer for some rows — both are "box 3 does not hold what a
    // vector channel would need", and a silent partial is the worse of the two.
    //
    // `keepVectors` is the third way to have nothing to declare, and it is the
    // reason this is not simply "is there an embedder": a rebuild that kept
    // every vector it started with is not missing them, whatever this process
    // could or could not have recomputed. Without the extra arm a
    // `verify --rebuild --keep-vectors` that lost nothing would still print a
    // repair instruction for a gap box 3 does not have.
    const declared =
      unrecomputed === 0 && (this.embed !== undefined || keepVectors)
        ? []
        : [
            {
              what: "embeddings",
              owner: "encode/ (the embedder)",
              repair: "Store.open({ embed }) then rebuildCache()",
            },
          ];
    const report: RebuildReport = {
      indexed,
      skippedDenied,
      skippedArchived,
      unrecomputed,
      declared,
      keptVectors,
      droppedVectors,
    };
    this.emit("cache.rebuild", undefined, {
      indexed,
      skippedDenied,
      skippedArchived,
      unrecomputed,
      keptVectors,
      droppedVectors,
      declaredKinds: declared.map((d) => d.what).join(",") || "none",
    });
    this.vectorsDropped(droppingVectors, endingHold);
    return report;
  }

  /** The durable row of a rebuild that dropped vectors, or ended the hold on them. */
  private vectorsDropped(dropped: number, releasedHold: string | null): void {
    if (dropped === 0 && releasedHold === null) return;
    try {
      this.appendEvent({ name: EMBEDDER_RECONCILED_EVENT, day: this.livedDay(), payload: { kind: "dropped", by: "rebuildCache", dropped, releasedHold } });
    } catch {
      // A lost lock costs the row, never the rebuild.
    }
  }

  /**
   * Take every NOT-LIVE document out of the text index, and touch nothing else.
   *
   * This is I13's migration, and it exists for the same reason `backfillLengths`
   * does: the repair is a pure function of state box 3 and box 2 already hold,
   * so it must not be paid for with `rebuildCache`, which begins with
   * `resetCache` and drops every embedding — roughly 13.9K of them on the store
   * this was written against, one paid network call each. `counterparts verify
   * --rebuild` refuses outright for that reason unless the owner passes
   * `--drop-vectors`, so a rebuild is not a repair anyone can actually run here.
   *
   * `archive` and `supersede` keep the invariant going forward
   * (`cache.ts#deindexDoc`); this is how a store that predates them catches up.
   * It is NOT run at open: an instrument writes nothing at open, and a write at
   * open takes the write lock (see the constructor). The owner runs it by name.
   *
   * Returns the number of documents removed from the index.
   */
  pruneDeadIndex(): number {
    this.assertWritable("pruneDeadIndex");
    const live = new Set(this.list({ archived: false }));
    const indexed = this.cache
      .all<{ memory_id: string }>("SELECT DISTINCT memory_id FROM doc_tokens")
      .map((r) => r.memory_id);
    let removed = 0;
    for (const id of indexed) {
      if (live.has(id)) continue;
      deindexDoc(this.cache, id);
      removed += 1;
    }
    if (removed > 0) this.emit("cache.prune.dead", undefined, { removed });
    return removed;
  }

  /**
   * Give ONE existing memory its vector — **the vector row only**, never the
   * token rows.
   *
   * `rebuildCache()` was the only public way to put a vector in box 3, and it
   * resets the whole cache: a store whose embedder arrived after its memories
   * did (this one — 40 authored notes, 224 episodes and 288 migrated memories
   * with no vector, measured 2026-09-04) had no way to fill the gap
   * incrementally, so the semantic channel stayed blind to exactly the
   * first-person material it most wanted.
   *
   * **Why not `indexDoc`, which would have been the obvious reuse:** it deletes
   * and re-inserts every `doc_tokens` row for the document. The text has not
   * changed — only the vector is missing — so that is pure churn on the 263 MB
   * token index whose page-cache warming is what pushed `recall/`'s BUDGET_MS
   * from 250 to 1200. A backfill of 64 memories per Stop would have made the
   * cold recall it exists to serve slower.
   *
   * It reads the SYNC embedder, like every other indexing site, so the caller's
   * job is to have warmed the live half first with `indexTextOf(title, body)` —
   * the same string `indexOne` looks a vector up by. A miss is not an error and
   * not a lie: nothing is written and `vector` comes back false, so a backfill
   * that warmed the wrong text reports zero rather than success.
   */
  embedOne(id: string): { found: boolean; vector: boolean; refused?: VectorRefusal } {
    this.assertWritable("embedOne");
    if (this.isDenied(id)) return { found: false, vector: false };
    const row = this.row(id);
    if (row === undefined) return { found: false, vector: false };
    let doc: ProseDoc;
    try {
      doc = this.readProse(id);
    } catch {
      return { found: false, vector: false };
    }
    // THE THIRD DOOR, guarded like the other two. `unembeddedIds` will never
    // offer one of these, but this method takes an id from a caller and a
    // backfill that named one directly would embed it — the whole point of
    // `noVector` is that a caller cannot reach the wire for these rows by any
    // route. `found: true, vector: false` is the honest answer: the row is
    // there, and it has no vector on purpose.
    const vec = this.embed && !noVector(doc.type, doc.meta["role"]) ? this.embed(indexText(doc)) : null;
    if (vec === null) return { found: true, vector: false };
    // `refused`: the FILE said no (held, ahead, or now another identity's) —
    // not the item's fault, so a backfill must not count it against the id.
    const refused = setEmbedding(this.cache, id, vec);
    if (refused !== null) {
      this.emit("cache.vector.refused", id, { site: "embedOne", reason: refused });
      return { found: true, vector: false, refused };
    }
    return { found: true, vector: true };
  }

  /**
   * Live memories box 3 holds no vector for, in the order a backfill should take
   * them: **the first-person material first** — what the experiencer authored
   * (`source = 'authored'`) and its own episodes — then everything else, oldest
   * first inside each group.
   *
   * The order is the whole point and it is a memory claim, not a convenience:
   * an authored note and an episode are the memories this brain wrote about
   * itself, so if a bounded backfill only ever reaches N per run, those are the
   * N that should arrive first.
   *
   * Two boxes, two queries, diffed here: box 2 knows what is live, box 3 knows
   * what is embedded, and they are separate files by design.
   */
  missingVectors(limit = 64): string[] {
    return this.unembeddedIds(limit, false);
  }

  /**
   * The ids a backfill has given up on — `EMBED_SKIP_AFTER` failed runs each.
   *
   * THE HEAD-OF-LINE SCAR (I33, 2026-09-11). Two migrated memories carried a
   * lone UTF-16 surrogate in their title; the provider answered 400 for the
   * whole 64-text chunk; `missingVectors` returns a STABLE order, so the same
   * head-64 was retried at every boundary for a week and 165 blind memories
   * behind them never got a turn. A skip list is the general fix: whatever the
   * poison is, an id that has failed three runs stops holding the queue.
   *
   * Distinct from `deniedIds()` by design. A denial is a REMOVAL — the row is
   * dark and must never come back. A skip is an operational give-up on ONE
   * channel: the memory is live, recallable, and lexically indexed; only its
   * vector is missing, and a repair (or a rebuild) clears the counter.
   *
   * Kept in box 2's meta rather than a column, because it is a fact about a
   * retry loop and not about the memory — same shape as `sleep.pruned.<id>`,
   * and no schema bump.
   */
  skippedVectorIds(): string[] {
    return this.unembeddedIds(Number.MAX_SAFE_INTEGER, true);
  }

  /**
   * Live memories with no vector, in backfill order. `skipped` selects WHICH
   * half: the ones a backfill should try (false) or the ones it has given up on
   * (true). One query, one order, two readings — a second copy of this walk is
   * how the two lists would drift.
   */
  private unembeddedIds(limit: number, skipped: boolean): string[] {
    const embedded = new Set(
      this.cache.all<{ memory_id: string }>("SELECT memory_id FROM embeddings").map(
        (r) => r.memory_id,
      ),
    );
    const denied = new Set(this.deniedIds());
    // ONE read of the failure counters per call, not one per candidate row.
    const failures = this.metaWithPrefix(EMBED_FAILED_PREFIX);
    const givenUp = (id: string): boolean =>
      Number(failures.get(`${EMBED_FAILED_PREFIX}${id}`) ?? "0") >= EMBED_SKIP_AFTER;
    const rows = this.ops.all<{ id: string; type: string; meta: string }>(
      `SELECT id, type, meta FROM memories
        WHERE archived = 0 AND superseded_by IS NULL
        ORDER BY CASE WHEN source IN ('authored', 'episode') OR type = 'episode' THEN 0 ELSE 1 END,
                 birth_day ASC, id ASC`,
    );
    const out: string[] = [];
    for (const r of rows) {
      if (embedded.has(r.id) || denied.has(r.id)) continue;
      if (notForEmbedding(r)) continue;
      if (givenUp(r.id) !== skipped) continue;
      out.push(r.id);
      if (out.length >= limit) break;
    }
    return out;
  }

  /**
   * How many live memories a backfill could still act on — the denominator a
   * coverage watch needs, and the number that must fall run over run.
   *
   * Since I33 it EXCLUDES the give-up list, because the number's job is to say
   * what is actionable: a count that never falls because three ids in it can
   * never be embedded is a watch that has stopped meaning anything. The excluded
   * ids are not hidden — `skippedVectorIds()` names them, the backfill row
   * carries `skipped`, and `verify` prints both, so the two numbers add up on
   * the page where an owner reads them.
   */
  unembeddedCount(): number {
    return this.missingVectors(Number.MAX_SAFE_INTEGER).length;
  }

  /**
   * THE BUILD LOG (2026-10-22), oldest first: each build that opened this
   * store for writing, the lived day it arrived, the settings it ran with.
   * A read; nothing is created. In the order the rows went in where two
   * builds arrived on one lived day.
   */
  buildLog(): BuildLogLine[] {
    const pattern = `${BUILD_LOG_PREFIX.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    return parseBuildLog(
      this.ops.all<{ key: string; value: string }>(`SELECT key, value FROM meta WHERE key LIKE ? ESCAPE '\\' ORDER BY rowid`, pattern),
    );
  }

  /**
   * Every meta row under one key prefix. A read; nothing is created.
   *
   * The meta table is this store's general-purpose key space, and two of its
   * inhabitants are per-id counters (`sleep.pruned.<id>`, `embed.failed.<id>`)
   * whose readers want the whole family at once. One `LIKE` beats N `getMeta`
   * calls in a loop over every live memory, which is what the alternative was.
   * `_` and `%` in the prefix are escaped: the caller passes a key prefix, not
   * a pattern.
   */
  metaWithPrefix(prefix: string): Map<string, string> {
    const pattern = `${prefix.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const rows = this.ops.all<{ key: string; value: string }>(
      `SELECT key, value FROM meta WHERE key LIKE ? ESCAPE '\\'`,
      pattern,
    );
    return new Map(rows.map((r) => [r.key, r.value]));
  }

  /**
   * How many vectors box 3 HOLDS — the numerator, and a different number from
   * `unembeddedCount()`.
   *
   * Filed as a core follow-up by PR #43's review (`adapters/cli/NOTES.md`,
   * 2026-09-04): the console needed "how many embeddings would `--rebuild`
   * destroy" before it could refuse, `unembeddedCount()` is the coverage
   * denominator instead, and with no read API for the count the CLI reached
   * past the Store into `cache.sqlite` with its own `openDb`. It still does for
   * the census — that read is deliberately gated on the FILE existing, so it
   * cannot mint the box it inspects, which a Store constructor cannot promise —
   * but a caller that already holds an open Store now has the number here.
   *
   * Counts every vector, including one held for an archived or superseded row:
   * this is what box 3 contains, not what a live coverage ratio would want.
   */
  embeddingCount(): number {
    return embeddingCount(this.cache);
  }

  // ── reads ──────────────────────────────────────────────────────────────────

  has(id: string): boolean {
    return this.row(id) !== undefined;
  }

  /**
   * One memory's row — plus `feeling_peak`, the strongest feeling of the latest recording on
   * it (physics §5.10, emotion part A). Every physics read goes through here
   * (`read`, `physicsOf`, sleep, recall, the dashboard), so this one subquery
   * is what makes a feeling weigh the same everywhere. `feelings_memory` is
   * indexed, so it is one index probe per row.
   */
  row(id: string): (MemoryRow & FeelingPeak) | undefined {
    return memoryReads.row(this, id);
  }

  /**
   * THE SAME READS FOR WHAT SHOWS TEXT TO A PERSON OR A MODEL (2027-01-02): a night as it reads without a memory that is
   * deleted and can still be undone (`shown.ts`). Every other read here gives what is stored, always: what writes, copies
   * or sends takes that.
   */
  asShown(): ReadOnlyStore {
    return (this.shownAs ??= shownStore(this, this.ops, (id) => this.isDenied(id), new Set(WRITE_METHODS)));
  }
  private shownAs: ReadOnlyStore | null = null;

  /**
   * My page's texts without what says this one memory, each null when nothing does (`page-words.ts`). Asked afresh, and
   * only while its words are here: held, or not deleted at all. READ-ONLY.
   */
  pageTextsWithout(id: string, texts: readonly string[]): (string | null)[] {
    const its = this.ops.get<{ title: string | null; body: string }>("SELECT title, body FROM memories WHERE id = ? AND body != ''", id);
    if (its === undefined) return texts.map(() => null);
    const quotes = quotedOnPage(this, this.ops, its, [...new Set([id, ...this.deniedIds()])]);
    return texts.map((text) => pageTextWithout(text, quotes));
  }

  /** Of each text: does it say this one memory, deleted or not? For texts too long to cut only to know. READ-ONLY. */
  textsSaying(id: string, texts: readonly string[]): boolean[] {
    const its = this.ops.get<{ title: string | null; body: string }>("SELECT title, body FROM memories WHERE id = ? AND body != ''", id);
    if (its === undefined) return texts.map(() => false);
    return texts.map(quotedOnPage(this, this.ops, its, [...new Set([id, ...this.deniedIds()])]));
  }

  /** Of each text: does it say a deleted memory whose words are still here? Asked afresh, for what decides a write. READ-ONLY. */
  saysHidden(texts: readonly string[]): boolean[] {
    const is = texts.map(() => false);
    if (texts.length === 0) return is;
    for (const id of this.deniedIds()) for (const [i, left] of this.pageTextsWithout(id, texts).entries()) if (left !== null) is[i] = true;
    return is;
  }

  read(id: string): StoredMemory {
    return memoryReads.read(this, id);
  }

  readProse(id: string): ProseDoc {
    return this.read(id).doc;
  }

  physicsOf(id: string): MemoryPhysics {
    return rowToPhysics(this.requireRow(id));
  }

  /**
   * Follows the forwarding addresses to the live head. Cycles are a hard error.
   *
   * A REMOVED id is terminal: the walk stops there and returns it, rather than
   * walking past it or reporting the address as dangling. That is what makes a
   * survivor's lineage pointer resolve to a named removal — `read` refuses the
   * returned id by name, so a renderer prints "[removed by the owner]" instead
   * of "[a forwarding address with nothing at the end]". The deny-list is
   * checked BEFORE the row, so the answer is the same before and after the
   * chase has stripped the row to a skeleton.
   */
  resolve(id: string): string {
    return memoryReads.resolve(this, id);
  }

  /**
   * A MARK THAT MOVES WHEN THE DATABASE MAY HAVE (L1 step 1, 2026-12-01): SQLite's
   * `data_version`, which changes when ANOTHER connection commits to box 2,
   * beside `total_changes()`, the rows THIS connection has changed. Two equal
   * marks mean no row of box 2 changed between them, by anyone; two different
   * ones mean only that something may have. Null when it cannot be asked (a
   * closed handle) — which a caller reads as "changed". Costs one statement and
   * no page of `memories`.
   */
  changeMark(): string | null {
    try {
      const r = this.ops.get<{ v: number; n: number }>("SELECT (SELECT data_version FROM pragma_data_version) AS v, total_changes() AS n");
      return r === undefined ? null : `${String(r.v)}:${String(r.n)}`;
    } catch {
      return null;
    }
  }

  /** The schema rows with a `birth_route` (beliefs), by id, through `memories_birth_route` (`reads-memories.ts#bornSchemaIds`). */
  bornSchemaIds(): string[] {
    return memoryReads.bornSchemaIds(this);
  }

  /** Every schema row's id, in id order, through the partial `memories_schema` when the store has it (`reads-memories.ts#schemaIds`). */
  schemaIds(): string[] {
    return memoryReads.schemaIds(this);
  }

  /** The ids a filter names, in id order; a list of schema rows goes through `memories_schema` when the store has it (`reads-memories.ts#listSql`). */
  list(filter: MemoryFilter = {}): string[] {
    return memoryReads.list(this, filter);
  }

  /**
   * THE LIVE MEMORIES MINTED FROM THESE ROWS (`origin_ref`), grouped by the
   * row they came from, each with what a wake's line needs to decide on it:
   * the `about` mark (2026-10-01, review of #311).
   * `origin_ref` has no index, so a per-row `list({ originRef })` was a scan
   * per episode — 300 episodes on a 15k-row store cost the wake seconds. This
   * is ONE scan for the whole set, in chunks the SQL parameter limit allows.
   * No schema change. Never returns a removed row's words; ids and flags only.
   */
  copiesOf(refs: readonly string[]): Map<string, { id: string; about: string | null }[]> {
    return memoryReads.copiesOf(this, refs);
  }

  /**
   * THE WAKE'S WORK CANDIDATES IN ONE DIRECTORY (2026-10-01, lane 8; review of
   * #313): live memories written in `scope` that the row's own columns allow
   * to be work — marked `work`, or unmarked and a skill, fact, entity or place
   * — and not identity, dated or emptied; newest touched first
   * (born or used, the later), then id, at most `limit`. The columns only:
   * the caller reads the prose of what comes back, never of the whole store
   * (a session start read every row's text, 370 ms at 3,000 rows).
   */
  workCandidates(scope: string, limit: number): string[] {
    return memoryReads.workCandidates(this, scope, limit);
  }

  /** Id, folder, lived day and named subject of each memory written in a directory since `sinceDay` (`reads-memories.ts#folderCoUse`). */
  folderCoUse(sinceDay: number): { id: string; scope: string; day: number; subject: string | null }[] {
    return memoryReads.folderCoUse(this, sinceDay);
  }

  /**
   * CRAFT THAT MAY TRAVEL (2026-10-21, `self/work.ts#isCraft`): live skill
   * memories with no mark or marked `world`, born on or after lived day
   * `sinceDay`, from any folder or none, and not identity, dated or emptied;
   * newest touched first, then id, at most `limit`. The columns only, as
   * `workCandidates`; the caller confirms each on the prose and gates its
   * folder. A `sinceDay` that is not finite: none.
   */
  craftCandidates(limit: number, sinceDay = 0): string[] {
    return memoryReads.craftCandidates(this, limit, sinceDay);
  }

  /** Every standing skill memory's id and words, earliest born first (`reads-memories.ts#standingSkills`). READ-ONLY. */
  standingSkills(): { id: string; body: string }[] {
    return memoryReads.standingSkills(this);
  }

  /**
   * WHAT A SESSION WROTE IN ONE DIRECTORY AFTER A MOMENT THAT MAY BE A PLAN
   * (2026-10-09, the handoff's "since" line): live memories a session wrote
   * itself (`source = 'authored'`: a note, a `session_end` entry) under one of
   * `scopes`, born after `after` (epoch ms), whose v12 `status` is one of
   * `statuses` or whose meta may say `unresolved` — a loose text match the
   * caller confirms on the prose. Not archived, superseded or emptied.
   * Newest first, then id, at most
   * `limit`. The columns only, as `workCandidates`. A store without the v12
   * column throws; the caller wraps it.
   */
  planCandidates(
    input: {
    readonly scopes: readonly string[];
    readonly after: number;
    readonly statuses: readonly MemoryStatus[];
    readonly limit: number;
  },
  ): string[] {
    return memoryReads.planCandidates(this, input);
  }

  /**
   * How many rows `list()` would return, counted in SQL rather than materialized.
   * The same filter, the same WHERE, one number — for the callers that want the
   * SIZE of the store (the wake's delivery preface states it) and would otherwise
   * build an array of every id to take its length.
   */
  countMemories(filter: MemoryFilter = {}): number {
    if (filter.notSource !== undefined) return this.ops.get<{ n: number }>(...notSourceCountSql(filter))?.n ?? 0;
    const { clause, args } = memoryWhere(filter);
    const sql = `SELECT COUNT(*) AS n FROM memories ${clause}`;
    return this.ops.get<{ n: number }>(sql, ...args)?.n ?? 0;
  }

  /**
   * LIVE memories whose reminder date (`event_date`) covers any day from `from`
   * to `to`, inclusive — `YYYY-MM-DD` both (prospective/INTERFACE-GAPS §2).
   * Ordered by the date, earliest first, then id.
   *
   * The SQL bound is loose on purpose and the exact test is `time.ts`'s: a
   * month `2026-10` sorts BEFORE `2026-10-01` as text and a range's text runs
   * past its first day, so a plain `BETWEEN` would miss both. The index answers
   * "starts no later than `to`" (`'~'` sorts after every digit and `..`), and
   * `calendarOverlaps` decides the rest. The older meta convention
   * (`meta.eventDate`) is read by nothing since 2026-09-26: this column is the
   * one place a reminder date lives.
   *
   * `archived: true` includes archived memories too — for `prospective/`'s exit
   * accounting, where a dated memory archived before its window is the `faded`
   * exit and has to be found to be counted.
   */
  datedMemories(from: string, to: string, opts?: { archived?: boolean; since?: string }): DatedMemory[] {
    return memoryReads.datedMemories(this, from, to, opts);
  }

  /** The nearest live one-offs dated after `at`, soonest first, at most `limit` (`reads-memories.ts#datedAhead`, 2026-12-22). */
  datedAhead(at: string, limit: number, skip?: Iterable<string>): DatedMemory[] {
    return memoryReads.datedAhead(this, at, limit, skip);
  }

  /**
   * LIVE memories whose reminder date REPEATS (`RECURRING_META`, 2026-10-09):
   * a day `event_date` and a recurrence word in meta. `datedMemories` asks
   * whether the date AS STATED reaches a span, and a birthday stated as
   * `1990-05-14` never reaches this year's; this is the other half, and
   * `prospective/` asks it for the occurrence that does. The SQL match is
   * loose (a text match on the meta, as `planCandidates` does for
   * `unresolved`) and the parsed meta decides. Ordered by id.
   */
  /** The live one-offs a one-time move wrote for `reminder`'s occurrences (`OCCURRENCE_OF_META`, 2026-12-04). */
  occurrenceMoves(reminder: string): { id: string; eventDate: string; occurrence: string }[] {
    return memoryReads.occurrenceMoves(this, reminder);
  }

  /** The earlier versions handoffs left (`EARLIER_OF_META`), newest first: one handoff's, or every one. */
  earlierHandoffs(of?: string): { id: string; of: string }[] {
    return memoryReads.earlierHandoffs(this, of);
  }

  recurringMemories(opts?: { archived?: boolean }): RecurringMemory[] {
    return memoryReads.recurringMemories(this, opts);
  }

  /** A memory's feelings, oldest first (then in the order written). A removed memory has none. */
  feelingsFor(memoryId: string): FeelingRow[] {
    return this.ops.all<FeelingRow>(
      "SELECT * FROM feelings WHERE memory_id = ? ORDER BY created_at, rowid",
      memoryId,
    );
  }

  /**
   * Feelings recorded at or after `sinceMs` (the store's clock, UTC ms) — the
   * raw material of "how each person feels right now" (recall G18). Newest
   * first. Only feelings on a memory that is still live: an archived or
   * superseded memory's feelings no longer speak for the moment.
   */
  feelingsSince(sinceMs: number): FeelingRow[] {
    return this.ops.all<FeelingRow>(
      `SELECT f.* FROM feelings f JOIN memories m ON m.id = f.memory_id
        WHERE f.created_at >= ? AND m.archived = 0 AND m.superseded_by IS NULL${this.notMergedAway("m")}${this.notCarriedOn("f", "m")}
        ORDER BY f.created_at DESC, f.rowid DESC`,
      sinceMs,
    );
  }

  /**
   * Every feeling on a LIVE memory, with its memory's birth day beside it — the
   * pool a deliberate question about feeling ranks from (recall, 2026-09-30,
   * U13). One scan of the `feelings` table, which is small (a few per memory at
   * most), the same scan `feelingsSince` makes. An archived or superseded
   * memory's feelings are not in it.
   */
  feelingsLive(): (FeelingRow & { birth_day: number })[] {
    return this.ops.all<FeelingRow & { birth_day: number }>(
      `SELECT f.*, m.birth_day AS birth_day FROM feelings f JOIN memories m ON m.id = f.memory_id
        WHERE m.archived = 0 AND m.superseded_by IS NULL${this.notMergedAway("m")}${this.notCarriedOn("f", "m")}
        ORDER BY f.created_at, f.rowid`,
    );
  }

  /**
   * A dream merge's ORIGINALS stay live since 2026-10-11 (Group 2b; random-06's
   * ruling: a merge is a plain `changed`), and their feelings and nudges were
   * copied onto the merged memory, so the store-wide reads that used to see
   * only the merged copy leave the originals out — a moment counted once, as
   * when the originals were archived. A SQL fragment on alias `m`; empty for
   * a file without the contradictions table.
   */
  private notMergedAway(m: string): string {
    if (!this.hasTable("contradictions")) return "";
    return ` AND ${m}.id NOT IN (SELECT over FROM contradictions WHERE state = 'settled' AND source = 'dream-merge' AND over IS NOT NULL)`;
  }

  /**
   * A FEELING CARRIED ON BY AN UPDATE (2026-12-21): a `changed` settle leaves the earlier memory live, and a revision
   * that sent no feelings copied its feelings onto the new one at their own moment (`server.ts#carryFeelings`). As a
   * merge's originals (`notMergedAway`), the store-wide reads count that moment once: a feeling on the `over` side of
   * a standing `changed` pair is left out when the holder carries the same one (whose, emotion, created_at), so it
   * counts on the newest. A SQL fragment on aliases `f` (the feeling) and `m` (its memory); empty for a file without
   * the contradictions table.
   */
  private notCarriedOn(f: string, m: string): string {
    if (!this.hasTable("contradictions")) return "";
    // The holder must still count: one archived (corrected since) or superseded since hides nothing, or the moment
    // would vanish from every read (A to B changed and carried, then B corrected: A's own row counts again).
    //
    // THE PLAN IS PINNED (2026-12-23), as `wave2.ts#tagNeighboursSql`'s is. This runs once per feeling read, and with
    // `c.over` in no index SQLite found the pairs by `state`: every settled pair, for every feeling. A pair's `over` is
    // always one of its own two memories (`settleContradiction`'s callers settle a pair over one of its members), and
    // `a` and `b` each have an index, so `(c.a = m OR c.b = m)` drops no pair and reads only this memory's. The `+`s
    // keep the other terms from choosing an index, and CROSS JOIN keeps the order: the pair, its holder, the holder's
    // feelings. Pinned in `test/feelings-carry-plan.test.ts`.
    return ` AND NOT EXISTS (SELECT 1 FROM contradictions c CROSS JOIN memories h CROSS JOIN feelings g
        WHERE (c.a = ${m}.id OR c.b = ${m}.id) AND c.over = ${m}.id AND +c.state = 'settled' AND c.how = 'changed'
          AND h.id = c.holds AND h.archived = 0 AND h.superseded_by IS NULL
          AND g.memory_id = h.id AND +g.whose = ${f}.whose AND +g.emotion = ${f}.emotion AND +g.created_at = ${f}.created_at)`;
  }

  /**
   * The feelings on several memories in ONE query, with each memory's birth
   * day beside them (a feeling softens from the day its memory was born —
   * physics §5.10). Recall's mood-matching reads this for its candidates only,
   * inside its latency budget. Ids with no feelings are simply absent.
   */
  feelingsOn(ids: readonly string[]): Map<string, (FeelingRow & { birth_day: number })[]> {
    return markReads.feelingsOn(this, ids);
  }

  /**
   * THE EMOTION CENSUS — how many live memories carry feeling, and how many of
   * those the feeling actually weighs on (intensity > 0: held higher at birth
   * and fading slower, physics §5.10). `sinceDay` narrows both to memories born
   * on or after that lived day. Counts only; no word of any feeling leaves.
   */
  emotionCensus(opts?: { sinceDay?: number }): { withFeelings: number; weighted: number } {
    return markReads.emotionCensus(this, opts);
  }

  /**
   * How many feelings, by `whose` and by `core` or `emotion` (an `other` counts
   * under `other`), recorded from `from` to `to` — the person's calendar days,
   * inclusive, read in `zone()`; either end may be left open. Counts only: no
   * word of any feeling leaves here.
   */
  feelingCounts(
    opts: { by: "core" | "emotion"; whose?: string; from?: string; to?: string },
  ): { whose: string; key: string; count: number }[] {
    return markReads.feelingCounts(this, opts);
  }

  // ── traits (folded into v9): READ-ONLY, for the dashboard ────────────────
  //
  // Every nudge comes back whole, `carried_by` included. The store computes no
  // balance: that arithmetic is the dashboard's.

  /**
   * Is `name` a table in box 2? A development store stamped v9 before a table
   * was folded into v9 lacks it until its next writer open
   * (`operational.ts#ensureCurrentTables`); an observer read of such a table
   * answers empty rather than throwing. A positive answer is kept; a negative
   * one is asked again next time, since a writer may have created it since.
   */
  private hasTable(name: string): boolean {
    if (this.tablesSeen.has(name)) return true;
    const found = this.ops.get<{ n: number }>(
      "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ?",
      name,
    );
    if ((found?.n ?? 0) > 0) {
      this.tablesSeen.add(name);
      return true;
    }
    return false;
  }

  /** Whether `table` has `column` — for a reader that may meet a file from
   *  before the column (v12's fields are read below `OBSERVER_READ_FLOOR`). */
  hasColumn(table: string, column: string): boolean {
    try {
      return this.ops.all<{ name: string }>(`PRAGMA table_info(${table.replace(/[^A-Za-z0-9_]/g, "")})`).some((c) => c.name === column);
    } catch {
      return false;
    }
  }

  // ── what a memory names (v12, `memory_subjects`) ──────────────────────────

  /** The one slot `findSubjectsWith` fills. */
  private subjectFinder: ((text: string) => readonly string[]) | null = null;

  /**
   * THE FUNCTION THAT SAYS WHICH ENTITY CARDS A TEXT NAMES (v12, 2026-10-03)
   * — installed by the composition root (`Counterpart`, from `schemas/`'s
   * alias index: the store cannot import it). With one installed, every
   * memory written through `put` / `putMany` / `supersede`, and every revise
   * that changes a memory's words, links the cards its title and body name,
   * in the same transaction. None installed (a bare store, a tool): nothing
   * is linked, and nothing else changes. One slot; null removes it.
   */
  findSubjectsWith(finder: ((text: string) => readonly string[]) | null): void {
    this.subjectFinder = finder;
  }

  /**
   * Inside a write's transaction: the memory's links become what its words
   * name now — added (`via`), and dropped where the words no longer name a
   * card. Fail-open: a finder that throws, or a store without the table,
   * costs the links and never the write (an event says so).
   */
  private relinkSubjects(id: string, title: string | null, body: string, via: SubjectLinkVia = "write"): void {
    const finder = this.subjectFinder;
    if (finder === null) return;
    try {
      if (!this.hasTable("memory_subjects")) return;
      const want = new Set(finder(title === null || title.length === 0 ? body : `${title}\n${body}`).filter((s) => s !== id));
      const have = this.ops
        // A link the writer made by name (`via: named`) is not the words' to drop.
        .all<{ subject_id: string }>("SELECT subject_id FROM memory_subjects WHERE memory_id = ? AND via != 'named'", id)
        .map((r) => r.subject_id);
      for (const s of have) {
        if (!want.has(s)) this.ops.run("DELETE FROM memory_subjects WHERE memory_id = ? AND subject_id = ?", id, s);
      }
      const at = this.nowFn();
      for (const s of [...want].sort()) {
        this.ops.run(
          "INSERT OR IGNORE INTO memory_subjects (memory_id, subject_id, via, created_at) VALUES (?, ?, ?, ?)",
          id,
          s,
          via,
          at,
        );
      }
    } catch (err) {
      this.emit("store.subjects.failed", id, { code: err instanceof StoreError ? err.code : "UNKNOWN" });
    }
  }

  /**
   * Links found outside a memory's own write — a card born after the memories
   * that name it (`via: birth`), and the one pass after the v12 upgrade
   * (`backfill`). One transaction; idempotent (an existing link stays as it
   * was found). Returns how many were new. A link to itself is skipped.
   */
  linkSubjects(links: readonly { readonly memoryId: string; readonly subjectId: string }[], via: SubjectLinkVia): number {
    return this.mutate("linkSubjects", () => {
      if (!this.hasTable("memory_subjects")) return 0;
      // The writer's own naming (`named`) stands over a link the words made.
      const insert = this.ops.prepare(
        via === "named"
          ? "INSERT INTO memory_subjects (memory_id, subject_id, via, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(memory_id, subject_id) DO UPDATE SET via = 'named' WHERE via != 'named'"
          : "INSERT OR IGNORE INTO memory_subjects (memory_id, subject_id, via, created_at) VALUES (?, ?, ?, ?)",
      );
      const at = this.nowFn();
      let added = 0;
      for (const l of links) {
        if (l.memoryId === l.subjectId) continue;
        insert.run(l.memoryId, l.subjectId, via, at);
        added += (this.ops.get<{ n: number }>("SELECT changes() AS n")?.n ?? 0) > 0 ? 1 : 0;
      }
      return added;
    });
  }

  /** The cards a memory names (v12), sorted. Empty on a store without the table. */
  subjectsOf(memoryId: string): string[] {
    if (!this.hasTable("memory_subjects")) return [];
    return this.ops
      .all<{ subject_id: string }>("SELECT subject_id FROM memory_subjects WHERE memory_id = ? ORDER BY subject_id", memoryId)
      .map((r) => r.subject_id);
  }

  /** Every link a memory has, with how it was found (v12). */
  subjectLinksOf(memoryId: string): { subjectId: string; via: string; createdAt: number }[] {
    return markReads.subjectLinksOf(this, memoryId);
  }

  /**
   * The memories that name a card (v12), by id. Live ones only unless
   * `archived` is true; a removed memory has no links (the owner-op seam
   * deletes them).
   */
  memoriesNaming(subjectId: string, opts?: { archived?: boolean }): string[] {
    return markReads.memoriesNaming(this, subjectId, opts);
  }

  /** The same with a hash of each one's words, archived ones too. */
  memoriesNamingAs(subjectId: string): { id: string; hash: string; archived: number; superseded_by: string | null; at: number }[] {
    return markReads.memoriesNamingAs(this, subjectId);
  }

  /** How many memories each live person card has, in all and written or used since `sinceDay` (who is closest, `person-cards-show.ts`). */
  peopleUse(sinceDay: number): { id: string; all: number; recent: number }[] {
    return markReads.peopleUse(this, sinceDay);
  }

  // ── wave 2 (v14, 2026-10-21): tags, subjects, beliefs, projects ──────────
  //
  // Pre-provisioned with the one bump: nothing calls these yet. Lanes B–G
  // build on them, and may reshape them; the tables are what is fixed.

  /** Tags on a memory (`memory_tags`), normalized (`normalizeTag`); an existing tag stays as it was found. Returns how many were new. */
  tagMemory(memoryId: string, tags: readonly string[], via: string): number {
    const added = this.mutate("tagMemory", () => wave2.tagMemory(this, memoryId, tags, via, this.nowFn()));
    if (added > 0) this.note({ did: "tagged", id: memoryId, tags: tags.map(wave2.normalizeTag), off: false });
    return added;
  }

  /** Takes tags off a memory — the ones named, or every one. Returns how many went. */
  untagMemory(memoryId: string, tags?: readonly string[]): number {
    const had = this.doing === null ? [] : this.tagsOf(memoryId).map((t) => t.tag);
    const removed = this.mutate("untagMemory", () => wave2.untagMemory(this, memoryId, tags));
    const off = tags === undefined ? had : tags.map(wave2.normalizeTag).filter((t) => had.includes(t));
    if (removed > 0 && off.length > 0) this.note({ did: "tagged", id: memoryId, tags: off, off: true });
    return removed;
  }

  /**
   * Off a newer wording, what it took over from a memory that the person's other computers have erased, and nobody said
   * of it: its title, tags and trigger (`sync/deletes.ts#dropTakenOver`). No earlier version is kept, and its own lose
   * that title too: they would say it still. Only before it has left this computer.
   */
  dropTakenOver(memoryId: string, what: { readonly title: string | null; readonly tags: readonly string[]; readonly trigger: boolean }): void {
    this.mutate("dropTakenOver", () => {
      if (what.title !== null) for (const [table, key] of [["memories", "id"], ["versions", "memory_id"]] as const) this.ops.run(`UPDATE ${table} SET title = NULL WHERE ${key} = ? AND title = ?`, memoryId, what.title);
      if (what.trigger) this.ops.run("UPDATE memories SET meta = json_remove(meta, ?) WHERE id = ?", `$.${SETTLES_WHEN_META_KEY}`, memoryId);
      if (what.tags.length > 0) wave2.untagMemory(this, memoryId, what.tags);
    });
    // On a delete itself it is in no index, and an undo indexes the row as it then is.
    if (!this.isDenied(memoryId)) this.indexOne(this.readProse(memoryId));
  }

  /** A memory's tags, sorted, with how each was found. */
  tagsOf(memoryId: string): { tag: string; via: string; createdAt: number }[] {
    return wave2.tagsOf(this, memoryId);
  }

  /** The memories carrying a tag, live ones unless `archived`; the first `limit` in id order when given. */
  memoriesTagged(tag: string, opts?: { archived?: boolean; limit?: number }): string[] {
    return wave2.memoriesTagged(this, tag, opts);
  }

  /** Every tag with how many live memories carry it, most first (the tag cloud). */
  tagCounts(opts?: { limit?: number }): { tag: string; memories: number }[] {
    return wave2.tagCounts(this, opts);
  }

  /** Concept edges: the tags sharing live memories with any of `tags`, derived by a self-join (`wave2.ts#tagNeighbours`). */
  tagNeighbours(tags: readonly string[], opts?: { limit?: number }): { tag: string; together: number }[] {
    return wave2.tagNeighbours(this, tags, opts);
  }

  /** Records that `alias` reads as `tag` (`tag_merges`), replacing an earlier merge of the same alias. False for an empty or self merge. */
  recordTagMerge(alias: string, tag: string, via: string): boolean {
    const merged = this.mutate("recordTagMerge", () => wave2.recordTagMerge(this, alias, tag, via, this.nowFn()));
    if (merged) this.note({ did: "tag-merged", alias, tag, via, undone: false });
    return merged;
  }

  /** Undoes a merge: `alias` is its own tag again. False when there was none. */
  undoTagMerge(alias: string): boolean {
    const was = this.doing === null ? undefined : this.tagMerges().find((m) => m.alias === wave2.normalizeTag(alias));
    const undone = this.mutate("undoTagMerge", () => wave2.undoTagMerge(this, alias));
    if (undone && was !== undefined) this.note({ did: "tag-merged", alias: was.alias, tag: was.tag, via: was.via, undone: true });
    return undone;
  }

  /** Every recorded merge, by alias. */
  tagMerges(): TagMergeRow[] {
    return wave2.tagMerges(this);
  }

  // ── the night's tag reads (lane B, 2026-10-21; `tag-reads.ts`) ──────────

  /** Live memories' links to live named cards (not the core), with the card's name, newest memory first. */
  cardLinks(): CardLink[] {
    return tagReads.cardLinks(this);
  }

  /** Every tag on every live memory, with the memory's day, session, use and feeling (the topic bar's read). */
  tagUses(): TagUse[] {
    return tagReads.tagUses(this);
  }

  /** Whether any memory — live or not — carries the tag. */
  tagInUse(tag: string): boolean {
    return tagReads.tagInUse(this, tag);
  }

  /** Live memories with no tag of their own (a card name alone does not count), recent and strong first, and how many there are. */
  untaggedMemories(limit: number): { memories: UntaggedMemory[]; total: number } {
    return tagReads.untaggedMemories(this, limit);
  }

  /** Live named cards with no subject kind, most-linked first, with a few titles each, and how many there are. */
  unkindedCards(limit: number, titles?: number, closed?: ReadonlySet<string>): { cards: UnkindedCard[]; total: number } {
    return tagReads.unkindedCards(this, limit, titles, closed);
  }

  /** The topic cards, by the tag each was promoted from (archived ones too). */
  topicCards(): Map<string, string> {
    return tagReads.topicCards(this);
  }

  /** The memories that declared themselves a revision of `id` (`meta.updates`), whether or not they superseded it. */
  revisionsOf(id: string): string[] {
    return tagReads.revisionsOf(this, id);
  }

  /** The tags one hand (`via`) wrote at or after `sinceAt`, epoch ms. */
  tagsWrittenVia(via: string, sinceAt: number): { memoryId: string; tag: string }[] {
    return tagReads.tagsWrittenVia(this, via, sinceAt);
  }

  /** Sets (or, with null, clears) a card's kind of subject (`SUBJECT_KINDS`); an unknown word is refused. */
  setSubjectKind(id: string, kind: SubjectKind | null): void {
    if (kind !== null && !(SUBJECT_KINDS as readonly string[]).includes(kind)) {
      throw new StoreError("SUBJECT_KIND_INVALID", { id });
    }
    this.mutate("setSubjectKind", () => {
      this.requireRow(id);
      this.ops.run("UPDATE memories SET subject_kind = ?, updated_at = ? WHERE id = ?", kind, this.nowFn(), id);
    });
    this.note({ did: "kind-set", id, kind });
  }

  /** The cards of one kind of subject, live ones unless `archived`. */
  subjectsOfKind(kind: SubjectKind, opts?: { archived?: boolean }): string[] {
    return wave2.subjectsOfKind(this, kind, opts);
  }

  /** The one subject that is me (`subject_kind` `self`), or null before `ensureSelfSubject` made it. */
  selfSubject(): string | null {
    return wave2.subjectsOfKind(this, "self")[0] ?? null;
  }

  /**
   * THE SUBJECT MY BELIEFS ABOUT MYSELF AND ABOUT US ATTACH TO (v14, for lane
   * C), made once: an entity card (`meta.role` `entity`, no name, so the alias
   * index links nothing to it) with `subject_kind = 'self'`, born PROTECTED.
   * Idempotent under the write lock: a second call returns the first card,
   * and one that was archived (a fade, a prune) is revived — protected again,
   * back in the index — rather than a second minted. A card the owner removed
   * is gone (its `subject_kind` blanked with it), and the next call mints
   * anew. "Us" is the same subject; a belief about us says so with `about = 'us'`.
   *
   * The door lane C calls is `Schemas#ensureSelfSubject`, which calls this and
   * registers the card in what `schemas/` has loaded, so `addBelief` finds it.
   *
   * Not `kind: "self"`: that is the identity core, the one card install names
   * after the OWNER (`self/identity.ts#findIdentityCore`, `ownerNames`), and
   * a second would be read as him. Its `kind` is `fact` for now, and a belief
   * minted on it inherits it (`schemas#addBelief`): outside the core's kinds,
   * so the core lanes refuse such a belief whatever its `about` says
   * (`sleep/consolidate.ts#identityBlock`, "not-a-core-kind"); with the lowest
   * revision inertia (ι 0.2), so its resistance is its support's; and with
   * κ 1.0 and a fact's short floors, which is why the card is protected (a
   * belief's support does not count as attached for the fade, `schemas#fadeVerdict`).
   * Recall does NOT leave belief rows out by kind or role today (it leaves out
   * the card itself, `role: entity`); that gate is lane C's. Lightly held:
   * lane F (2026-10-22), which lets beliefs about me reach the core, keeps
   * `fact` — it reads the core as a view (`self/measures.ts#coreFromBeliefs`)
   * and never promotes a belief, so the core lanes' kinds never apply.
   */
  ensureSelfSubject(): string {
    const out = this.mutate("ensureSelfSubject", (): { id: string; doc: ProseDoc | null; minted: boolean } => {
      const found = this.ops.get<{ id: string; archived: number }>(
        `SELECT id, archived FROM memories
          WHERE subject_kind = 'self' AND body != '' AND superseded_by IS NULL
          ORDER BY archived, id LIMIT 1`,
      );
      if (found !== undefined && found.archived === 0) return { id: found.id, doc: null, minted: false };
      if (found !== undefined) {
        this.ops.run(
          "UPDATE memories SET archived = 0, archived_reason = NULL, protected = 1, updated_at = ? WHERE id = ?",
          this.nowFn(),
          found.id,
        );
        return { id: found.id, doc: this.docOf(this.requireRow(found.id)), minted: false };
      }
      const doc = this.insertOne({
        type: "schema",
        kind: "fact",
        title: "Me",
        body: "Me: the subject my beliefs about myself, and about us, belong to.",
        meta: { role: "entity", name: "", aliases: [] },
        subjectKind: "self",
        physics: { protected: true },
      });
      return { id: doc.id, doc, minted: true };
    });
    if (out.doc !== null) {
      this.indexOne(out.doc);
      if (out.minted) this.note({ did: "born", id: out.id });
      if (out.minted) this.emit("store.put", out.id, { type: "schema", kind: "fact", hash: hashText(out.doc.body) });
      else this.emit("store.self-subject.revived", out.id);
    }
    return out.id;
  }

  /** Sets a belief's fields after birth (`birth_route`, `confidence`); a route not in `BIRTH_ROUTES` is refused. */
  setBeliefFields(id: string, fields: { birthRoute?: BirthRoute | null; confidence?: number | null }): void {
    if (fields.birthRoute !== undefined && fields.birthRoute !== null && !(BIRTH_ROUTES as readonly string[]).includes(fields.birthRoute)) {
      throw new StoreError("BIRTH_ROUTE_INVALID", { id });
    }
    this.mutate("setBeliefFields", () => {
      const row = this.requireRow(id);
      // HOW A BELIEF WAS BORN IS SET ONCE (lane C, review of #575): it is what
      // makes a row a belief to physics, and `migrated` keeps another
      // physics, so a route set at birth is never changed after.
      if (fields.birthRoute !== undefined && row.birth_route !== null && row.birth_route !== undefined && fields.birthRoute !== row.birth_route) {
        throw new StoreError("BIRTH_ROUTE_FIXED", { id });
      }
      const at = this.nowFn();
      if (fields.birthRoute !== undefined) this.ops.run("UPDATE memories SET birth_route = ?, updated_at = ? WHERE id = ?", fields.birthRoute, at, id);
      if (fields.confidence !== undefined) this.ops.run("UPDATE memories SET confidence = ?, updated_at = ? WHERE id = ?", fields.confidence, at, id);
    });
  }

  /**
   * Counts a memory for (`support`) or against (`contrary`) a belief, ONCE:
   * a second filing of the same pair changes nothing and returns false, so
   * re-citing what was counted adds nothing (design §4). A belief cannot
   * support itself.
   *
   * Lane C (2026-10-21): a new row is COUNTED in the same transaction — every
   * weight on the belief recounted from the table (`wave2.ts#recountSupport`,
   * physics §5.13) and the belief's own support written from the count. The
   * row is written at 0 and the count gives it its weight, so the `weight`
   * passed in is not what it keeps; `supportOf` reads what it counts for. A
   * stance other than `support` or `contrary` is refused (false). Whether a memory MAY be filed (a lived memory, a known
   * route) is `schemas#fileSupport`'s to decide; this keeps the count.
   */
  fileSupport(input: wave2.SupportInput): boolean {
    const filed = this.mutate("fileSupport", () => {
      const filed = wave2.fileSupport(this, { ...input, weight: 0 }, this.nowFn());
      if (filed) wave2.recountSupport(this, input.beliefId);
      return filed;
    });
    if (filed) this.note({ did: "supported", belief: input.beliefId, memory: input.memoryId, stance: input.stance === "contrary" ? "contrary" : "support", route: input.route, filed: true });
    return filed;
  }

  /** Takes a memory's count off a belief (an undo), and counts what is left. False when it was not counted. */
  unfileSupport(beliefId: string, memoryId: string): boolean {
    const had = this.supportOf(beliefId).find((x) => x.memoryId === memoryId);
    const gone = this.mutate("unfileSupport", () => {
      const gone = wave2.unfileSupport(this, beliefId, memoryId);
      if (gone) wave2.recountSupport(this, beliefId);
      return gone;
    });
    if (gone && had !== undefined) this.note({ did: "supported", belief: beliefId, memory: memoryId, stance: had.stance === "contrary" ? "contrary" : "support", route: had.route, filed: false });
    return gone;
  }

  /** What a belief is counted on, each row with its memory's own day, session and folder — the spread, by a join. */
  supportOf(beliefId: string): wave2.SupportRead[] {
    return wave2.supportOf(this, beliefId);
  }

  /** The beliefs a memory is counted for or against. */
  supportGivenBy(memoryId: string): wave2.SupportRead[] {
    return wave2.supportGivenBy(this, memoryId);
  }

  /** The project a folder belongs to (one per folder for now), replacing an earlier one. */
  setFolderProject(folder: string, projectId: string, via: string): void {
    this.mutate("setFolderProject", () => {
      this.requireRow(projectId);
      wave2.setFolderProject(this, folder, projectId, via, this.nowFn());
    });
    this.note({ did: "folder", folder, project: projectId, via, joined: true });
  }

  /** The folder belongs to no project again. False when it belonged to none. */
  clearFolderProject(folder: string): boolean {
    const had = this.projectOfFolder(folder);
    const gone = this.mutate("clearFolderProject", () => wave2.clearFolderProject(this, folder));
    if (gone && had !== null) this.note({ did: "folder", folder, project: had.project_id, via: had.via, joined: false });
    return gone;
  }

  /** The project a folder belongs to, or null. */
  projectOfFolder(folder: string): FolderProjectRow | null {
    return wave2.projectOfFolder(this, folder);
  }

  /** Every folder row, by project then folder (lane G's list). */
  folderProjects(): FolderProjectRow[] {
    return wave2.folderProjects(this);
  }

  /** The folders that belong to a project, sorted. */
  foldersOfProject(projectId: string): string[] {
    return wave2.foldersOfProject(this, projectId);
  }

  /** What one recall turn showed against how many candidates it weighed (lane 1's pool test); a turn recorded again replaces itself. */
  recordRecallTurn(input: wave2.RecallTurnInput): void {
    this.mutate("recordRecallTurn", () => wave2.recordRecallTurn(this, input, this.nowFn()));
  }

  /** Recorded recall turns, oldest first — one session's, or every one since a lived day. */
  recallTurns(opts?: { sessionId?: string; sinceDay?: number }): RecallTurnRow[] {
    return wave2.recallTurns(this, opts);
  }

  /**
   * THE PER-TURN TABLE'S EXIT (FD1 step 2, roadmap ruling R1): recall turns
   * older than the per-turn rows' short window (`SHORT_RETENTION_DAYS`, never
   * longer than `retentionDays`) go, with the same cutoff as the log's
   * per-turn rows. Its readers (`recallTurns`: lane 1's shown-against-
   * candidates check; the owner's removal, which edits `shown`) read recent
   * turns only. Returns the rows deleted; 0 on a store without the table.
   */
  pruneRecallTurns(): number {
    return this.mutate("pruneRecallTurns", () => {
      if (this.ops.get<{ n: number }>("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'recall_turns'")?.n !== 1) return 0;
      this.ops.run("DELETE FROM recall_turns WHERE day < ?", historyReads.eventWindow(this).shortCutoffDay);
      return this.ops.get<{ n: number }>("SELECT changes() AS n")?.n ?? 0;
    });
  }

  // ── v15: cue edges (2026-10-24, R3 cue learning — an experiment) ─────────

  /** The learned pairs out of these index terms, as stored (weights not faded: `associate/` reads them at a day). */
  cueEdgesFor(tokens: readonly string[]): wave2.CueEdgeRow[] {
    return wave2.cueEdgesFor(this, tokens);
  }

  /** The learned pairs into one memory, strongest first. */
  cueEdgesOf(memoryId: string): wave2.CueEdgeRow[] {
    return wave2.cueEdgesOf(this, memoryId);
  }

  /** Write absolute pairs in ONE transaction (`associate`'s cue flush plans them); a weight at or below 0 deletes the row. */
  writeCueEdges(rows: readonly wave2.CueEdgeWrite[]): number {
    return this.mutate("writeCueEdges", () => wave2.writeCueEdges(this, rows, this.nowFn()));
  }

  /**
   * Remove pairs into a memory that is not live any more, and pairs `dead`
   * says faded below the floor (`wave2.ts#sweepCueEdges`). With `terms`
   * (review of #613, the owner's removal): every pair out of any of those
   * index terms the word index no longer holds — the privacy guard (df > 0)
   * kept true after the fact, so a word whose only memory was removed does
   * not live on as a cue to another memory. Ask it after the cache rebuild.
   * `terms` "all": every word there is a pair out of, for an erase whose own
   * words nobody has any more.
   */
  sweepCueEdges(opts: { staleOnOrBefore: number; terms?: readonly string[] | "all" }, dead: (row: wave2.CueEdgeRow) => boolean): number {
    return drain(this.sweepCueEdgesSteps(opts, dead));
  }

  *sweepCueEdgesSteps(opts: { staleOnOrBefore: number; terms?: readonly string[] | "all" }, dead: (row: wave2.CueEdgeRow) => boolean): Steps<number> {
    const asked = [...new Set(opts.terms === "all" ? wave2.cueTokens(this) : (opts.terms ?? []))].filter((t) => t.length > 0);
    let unheld: string[] = [];
    for (let at = 0; at < asked.length; at += 200) {
      const some = asked.slice(at, at + 200);
      const held = docFrequency(this.cache, some);
      unheld.push(...some.filter((t) => !((held.get(t) ?? 0) > 0)));
      yield;
    }
    // "all" asks about words that were never the erased one's: a put-away or held memory isn't in the index, and says its own.
    if (opts.terms === "all" && unheld.length > 0) {
      const said = yield* this.saidOutOfIndex();
      unheld = unheld.filter((t) => !said.has(t));
    }
    return this.mutate("sweepCueEdges", () =>
      wave2.sweepCueEdges(this, { staleOnOrBefore: opts.staleOnOrBefore, denied: this.deniedIds(), unheld }, dead),
    );
  }

  /**
   * Delete gate records of one `kind` that `drop` picks, across every session
   * (or one), in one transaction — for records with their own lifetime inside
   * the session's (recall's per-turn cue words, R3: bounded per session and
   * emptied on the 14-day clock). Returns how many went.
   */
  dropGateRecords(kind: string, drop: (row: { session_id: string; ref: string; turn: number; value: string | null }) => boolean, sessionId?: string): number {
    const n = this.mutate("dropGateRecords", () => {
      const rows = this.ops.all<{ session_id: string; ref: string; turn: number; value: string | null }>(
        `SELECT session_id, ref, turn, value FROM gate_session WHERE kind = ?${sessionId === undefined ? "" : " AND session_id = ?"}`,
        kind,
        ...(sessionId === undefined ? [] : [sessionId]),
      );
      const st = this.ops.prepare("DELETE FROM gate_session WHERE session_id = ? AND kind = ? AND ref = ?");
      let gone = 0;
      for (const r of rows) {
        if (!drop(r)) continue;
        st.run(r.session_id, kind, r.ref);
        gone += 1;
      }
      return gone;
    });
    if (n > 0) this.emit("store.gate.dropped", undefined, { kind, count: n });
    return n;
  }

  /**
   * The cards that hold at least one link found `via` this route (`birth`,
   * `write`, `backfill`), in one read (2026-10-21: a card whose birth committed
   * and whose look-back never ran is one with no `birth` link).
   */
  subjectsLinkedVia(via: string): string[] {
    return markReads.subjectsLinkedVia(this, via);
  }

  /**
   * EVERY LIVE ROW deliberate recall's facts mode can answer with (Release B,
   * 2026-10-03), in one read: memories, episodes and schemas that are not
   * archived, not superseded and not a tombstone, with the columns facts mode
   * ranks and labels by — never a body. One query for the whole store, so a
   * question's pool is matched in memory rather than with a row read per
   * candidate. A read; nothing here crosses the write seam.
   */
  recallRows(): RecallRow[] {
    return memoryReads.recallRows(this);
  }

  /**
   * The words of every memory with words — live and archived, never a
   * tombstone — for a scan that must look at all of them once (a card's
   * birth, the v12 backfill). Ids, titles and bodies only. Never a starter
   * memory (`source = 'told'`, S1): its names are told, not lived, so a card
   * is never born of one nor linked to one.
   */
  memoryTexts(): { id: string; title: string | null; body: string }[] {
    return this.ops.all<{ id: string; title: string | null; body: string }>(
      "SELECT id, title, body FROM memories WHERE type = 'memory' AND body != '' AND (source IS NULL OR source != 'told') ORDER BY id",
    );
  }

  /**
   * `memoryTexts` with what the person cards' night asks of every memory
   * (`dream/cards.ts`), in one read: where it came from, when its words last
   * changed, whose it is, and whether an earlier memory may stand behind it.
   */
  memoryTextsForCards(): { id: string; title: string | null; body: string; source: string | null; origin_ref: string | null; at: number; about: string | null; archived: number; created_at: number | null; birth_day: number; later: number; origin_session: string | null; origin_scope: string | null; learned_on: string | null }[] {
    const pairs = this.hasTable("contradictions") ? " OR EXISTS (SELECT 1 FROM contradictions c WHERE c.holds = m.id)" : "";
    return this.ops.all(
      `SELECT id, title, body, source, origin_ref, about, archived, created_at, birth_day, origin_session, origin_scope, learned_on, MAX(COALESCE(created_at, 0), COALESCE(updated_at, 0)) AS at,
              (meta LIKE '%"updates"%'${pairs}) AS later
         FROM memories m WHERE type = 'memory' AND body != '' AND (source IS NULL OR source != 'told') ORDER BY id`,
    );
  }

  /** The last other session that wrote a memory before `at` (epoch ms), and when, in `scope` when given: the night's own aside. */
  sessionBefore(at: number, session: string | null, scope?: string): { session: string; at: number } | null {
    return memoryReads.sessionBefore(this, at, session, scope);
  }

  /** `memoryTexts`, only the ones written or reworded after `at` (epoch ms): what a person's card has not been checked against (`person-card.ts`). */
  memoryTextsSince(at: number): { id: string; title: string | null; body: string; source: string | null; origin_ref: string | null; created_at: number | null; origin_session: string | null; origin_scope: string | null; learned_on: string | null }[] {
    return this.ops.all<{ id: string; title: string | null; body: string; source: string | null; origin_ref: string | null; created_at: number | null; origin_session: string | null; origin_scope: string | null; learned_on: string | null }>(
      "SELECT id, title, body, source, origin_ref, created_at, origin_session, origin_scope, learned_on FROM memories WHERE type = 'memory' AND body != '' AND (source IS NULL OR source != 'told') AND (created_at > ? OR updated_at > ?) ORDER BY id",
      at,
      at,
    );
  }

  /**
   * The LIVE memories with words, with the lived day each was written on and
   * its kind — the night's name tally reads these (`schemas/names.ts`,
   * 2026-10-11). A chased removal is archived and blank, so it is not here; one
   * still dark is, and the caller drops it by `deniedIds()`. Never a starter
   * memory (S1), as `memoryTexts`, nor a person card's fact, which only says a memory again.
   */
  liveMemoryTexts(): { id: string; title: string | null; body: string; day: number; kind: string }[] {
    return this.ops.all<{ id: string; title: string | null; body: string; day: number; kind: string }>(
      `SELECT id, title, body, birth_day AS day, kind FROM memories WHERE type = 'memory' AND archived = 0 AND body != '' AND (source IS NULL OR source != 'told') AND ${NOT_CARD_FACT} ORDER BY id`,
    );
  }

  /**
   * The memory ids each card the owner removed had linked, one list per card
   * (2026-10-11, review of #429). Written by the chase before it drops the
   * card's subject links; ids only, never the name (§16 G9). The name tally
   * reads it so a removed card is not born again from the same memories.
   */
  cardTombstoneLinks(): string[][] {
    return markReads.cardTombstoneLinks(this);
  }

  /** How many subject links there are, and on how many memories (v12). Null without the table. */
  subjectLinkCount(): { links: number; memories: number; subjects: number } | null {
    return markReads.subjectLinkCount(this);
  }

  /**
   * DOCTOR'S `Write fields` READING (v12): of the memories written since
   * `since` (UTC ms; null = all) by a door that takes the writer's three
   * fields — `note`, `session_end` (its write-ups too), a dream's gist — how
   * many carry each. A dream's MERGE is left out (its words are a dream's,
   * its `source` the strongest original's, and it takes no fields), as are
   * chapter copies, the sweep and reflection entries. Null when this file has
   * no v12 columns yet.
   */
  writeFieldShare(
    since: number | null,
  ): { written: number; occurredOn: number; saidBy: number; status: number; all: number } | null {
    return memoryReads.writeFieldShare(this, since);
  }

  private readonly tablesSeen = new Set<string>();

  private traitReads(rows: TraitRow[]): TraitRead[] {
    return rows.map((r) => {
      return {
        id: r.id,
        memory_id: r.memory_id,
        axis: r.axis,
        toward: r.toward,
        strength: r.strength,
        carried_by: r.carried_by,
        source: r.source,
        model: r.model,
        created_at: r.created_at,
        updated_at: r.updated_at,
      };
    });
  }

  /**
   * A memory's trait nudges, oldest first (then in the order written). A
   * removed memory has none. Works under observer.
   */
  traitsFor(memoryId: string): TraitRead[] {
    return markReads.traitsFor(this, memoryId);
  }

  /**
   * The nudges on several memories in ONE query, keyed by memory id; ids with
   * none are simply absent. Works under observer.
   */
  traitsOn(ids: readonly string[]): Map<string, TraitRead[]> {
    return markReads.traitsOn(this, ids);
  }

  /**
   * EVERY NUDGE, each with its memory id — what the dashboard draws each
   * axis's balance from (it weighs them by the memory's firmness itself).
   * By default only nudges on LIVE memories (not archived, not superseded):
   * a merged original's nudges were carried onto the merged memory, and
   * counting both would count the moment twice. `live: false` reads them all.
   * `sinceMs` (the store's clock, UTC ms) narrows to nudges recorded since.
   * Oldest first. Works under observer.
   */
  traitsAll(opts?: { live?: boolean; sinceMs?: number }): TraitRead[] {
    return markReads.traitsAll(this, opts);
  }

  /**
   * THE TRAIT CENSUS, counts only: live memories carrying at least one
   * nudge, and the nudges on them — both narrowed to nudges recorded at or
   * after `sinceMs` when it is given. No word and no axis leaves here.
   */
  traitCensus(opts?: { sinceMs?: number }): { memories: number; nudges: number } {
    return markReads.traitCensus(this, opts);
  }

  versions(id: string): VersionRow[] {
    return this.ops.all<VersionRow>(
      "SELECT * FROM versions WHERE memory_id = ? ORDER BY seq",
      id,
    );
  }

  /** Reading a superseded/archived version is an event (§5 G13). */
  readVersion(id: string, seq: number): ProseDoc {
    return memoryReads.readVersion(this, id, seq);
  }

  /**
   * Rows whose WORDS WENT MISSING — `body = ''` with a content hash that still
   * names them. Ids only; never a body (§5 G10).
   *
   * The fault `MEMORY_BODY_MISSING` is raised for, counted. It is not a
   * tombstone (both halves blank, the owner's removal) and no write path in
   * this build produces it: `put` and `revise` both refuse an empty body, and
   * the chase blanks the pair together. So a non-empty answer means something
   * happened to the store underneath itself.
   *
   * It exists because the fault stands EVERY session down while `status` and
   * `verify` both read green, and doctor's red line named the class and not the
   * row — so the owner could not find which of thousands of rows to act on
   * (review B, MAJOR-3). A read; nothing here crosses the write seam.
   */
  faultedIds(): string[] {
    return this.ops
      .all<{ id: string }>(
        "SELECT id FROM memories WHERE body = '' AND content_hash <> '' ORDER BY id",
      )
      .map((r) => r.id);
  }

  edgesFrom(src: string): EdgeRow[] {
    return this.ops.all<EdgeRow>("SELECT * FROM edges WHERE src = ? ORDER BY dst", src);
  }

  /** Every edge row, for a census (doctor's Association line, 2026-09-28). A read. */
  allEdges(): EdgeRow[] {
    return this.ops.all<EdgeRow>("SELECT * FROM edges ORDER BY src, dst");
  }

  /**
   * Live MEMORY rows written at or after a moment (`created_at`, UTC ms), with
   * their session and their place in write order — temporal contiguity's read
   * (association build 2, 2026-09-28). Ids, sessions, moments and days only.
   * Rows with no session, no moment (pre-v7), archived or superseded are left
   * out: contiguity links what one session made, in the order it made it.
   *
   * `nightly` marks a row the NIGHTLY RUN wrote (review of #281, finding 1): a
   * dream's gist or merge, a reflection's entry. They carry the launching
   * session's id, but the session did not make them, so contiguity counts them
   * and links nothing to them. Marked by origin (`dream:` / `reflection:`,
   * which catches merges too, whose `source` is their best source's) and by
   * source (`dreamed` / `reflection`), in case a later writer keeps one and
   * not the other.
   */
  memoriesWrittenSince(at: number): { id: string; session: string; at: number; bornDay: number; nightly: boolean }[] {
    return memoryReads.memoriesWrittenSince(this, at);
  }

  /**
   * WHAT EACH DIRECTORY WROTE SINCE A MOMENT, as COUNTS (2026-10-10, the
   * wake's "Today, elsewhere" line): live memories by `origin_scope`, born at
   * or after `at` (epoch ms), not the nightly run's (`NIGHTLY_SQL`).
   * Numbers only — no id, no title, no
   * word of any memory leaves this read. Largest first, then the scope.
   */
  memoryCountsByScopeSince(at: number): { scope: string; count: number }[] {
    return memoryReads.memoryCountsByScopeSince(this, at);
  }

  /**
   * WHAT EACH DIRECTORY WROTE SINCE A MOMENT, by TITLE (2026-10-20, Mike's go,
   * an experiment: the elsewhere lines name what was written, not only how
   * much): per `origin_scope`, live memories born in `[at, until)`, at most
   * `perScope × 4` per directory (the caller drops this session's own and
   * what the wake already lists, then keeps `perScope`), work in progress
   * first — a `status` mark (`STATUSES`: planned, proposed, asked, done) is
   * tier 0, a work memory (`about = 'work'`, or unmarked and a skill, fact,
   * entity or place, as `workCandidates`) tier 1 — then newest; nothing
   * else (no chit-chat: the caller confirms tier 1 on `self/work.ts#isWorkMemory`,
   * hence `about` and `kind` beside it). Never a dated row (a reminder:
   * "Coming up" names it, as `workCandidates` leaves it out), an identity-band row,
   * one marked about me, us or the owner (`CORE_ABOUT_MARKS`: those are not
   * work, and cross only as the about-me chapter line's), a chapter's copy,
   * the nightly run's, an open thread (`unresolved`: "Still open"'s, never a
   * work line), or a write-up of an ended session (`secondHand`: the night's
   * catch-up files them under the subject's folder; review of #543). The
   * caller confirms EVERY row on `isWorkMemory`, the status-marked too. The
   * title, or the body's first 240 characters when
   * there is none; the columns only, no prose read. Which DIRECTORY may be
   * named is the caller's gate (`Counterpart#elsewhereGate`). With `sessions`
   * (2026-10-20, the other sessions open in this folder), only those sessions'
   * rows, and the limit is per session instead of per directory.
   */
  memoriesWrittenHereSince(scope: string, since: number, until: number, limit: number): MemoryRow[] {
    return memoryReads.memoriesWrittenHereSince(this, scope, since, until, limit);
  }

  /** Live owner/us memories, and person ones not marked work (B3), written in `(since, until]`, any folder, newest first (`reads-memories.ts#aboutUsWrittenSince`; WF1). */
  aboutUsWrittenSince(since: number, until: number, limit: number): MemoryRow[] {
    return memoryReads.aboutUsWrittenSince(this, since, until, limit);
  }

  /** Live memories marked done written after `since`, any folder, oldest first (`reads-memories.ts#doneWrittenSince`; WF1). */
  doneWrittenSince(since: number, limit: number): MemoryRow[] {
    return memoryReads.doneWrittenSince(this, since, limit);
  }

  countWrittenHereSince(scope: string, since: number, until: number): number {
    return memoryReads.countWrittenHereSince(this, scope, since, until);
  }

  /** Every memory a later one replaced, with what replaced it (`reads-memories.ts#supersededPairs`). */
  supersededPairs(): { id: string; by: string }[] {
    return memoryReads.supersededPairs(this);
  }

  /** The live work memories sessions wrote in a folder, oldest first: what the night's interference sweep reads (`reads-memories.ts#workEventRows`, FD1 step 3). */
  workEventRows(): memoryReads.WorkEventRow[] {
    return memoryReads.workEventRows(this);
  }

  memoryTitlesByScopeSince(
    at: number,
    opts?: { readonly until?: number; readonly perScope?: number; readonly sessions?: readonly string[] },
  ): { id: string; scope: string; session: string | null; title: string; at: number; tier: number; about: string | null; kind: string }[] {
    return memoryReads.memoryTitlesByScopeSince(this, at, opts);
  }

  /**
   * THE OPEN QUESTIONS, by id (2026-10-10): live memories whose meta says
   * `unresolved` — what the wake's "Still open:" lane is drawn from, read at
   * session start without the full scan (`self/#assemble`). The SQL match is
   * the loose text match `planCandidates` uses, and the caller confirms on the
   * prose. Answered by the partial index `memories_open` where the store has
   * it (a fresh store, or one upgraded to v13, which it rides); a plain scan
   * of one column where it does not. Oldest-born first, then id.
   */
  openThreadIds(): string[] {
    return this.ops
      .all<{ id: string }>(
        `SELECT id FROM memories
          WHERE type = 'memory' AND archived = 0 AND meta LIKE '%"unresolved":true%'
          ORDER BY birth_day, id`,
      )
      .map((r) => r.id);
  }

  /** The open memories with the lived day each was last TOUCHED (born, used beyond a glimpse,
   *  revised — never a dream's or a reflection's return) and whether it is
   *  dated, `asked`, or names what would settle it (2026-10-22; `settles`
   *  P2 2026-10-28; `reads-memories.ts#openThreadTouches`): what the parking
   *  rule reads (`self/identity.ts#openCarry`). */
  /** The open items marked `asked`, ids and revisions only (SO1 step 4's cache key; `reads-memories.ts#askedOpenStamps`). */
  askedOpenStamps(): { id: string; revision: number }[] {
    return memoryReads.askedOpenStamps(this);
  }

  openThreadTouches(opts: { glimpses?: boolean; at?: string; ids?: readonly string[] } = {}): { id: string; touchedDay: number; dated: boolean; asked: boolean; settles: boolean }[] {
    return memoryReads.openThreadTouches(this, opts);
  }

  /** The open memories ONE session wrote or used (awake, engaged — not a glimpse), most recently touched first, at most
   *  `limit` (2026-10-22, `reads-memories.ts#openThreadsOfSession`): what
   *  the end-of-session ask names. */
  openThreadsOfSession(session: string, limit: number): { id: string; title: string }[] {
    return memoryReads.openThreadsOfSession(this, session, limit);
  }

  /** Every open item's title, headline words, meta, folder and status, in one read
   *  (2026-11-07, SO1 step 1b; `reads-memories.ts#openItemHeads`): what a write's
   *  close hint matches against. READ-ONLY. */
  openItemHeads(bodyChars: number): ReturnType<typeof memoryReads.openItemHeads> {
    return memoryReads.openItemHeads(this, bodyChars);
  }

  /** Every live rule or fact naming a `holdsUntil`, in `openItemHeads`'s shape
   *  (FL3, 2026-12-16; `reads-memories.ts#holdsUntilHeads`): what a write's
   *  holds hint matches against. READ-ONLY. */
  holdsUntilHeads(bodyChars: number): ReturnType<typeof memoryReads.holdsUntilHeads> {
    return memoryReads.holdsUntilHeads(this, bodyChars);
  }

  /** The same rows for ONE session, in write order — the neighbours a newly
   *  written memory sits beside (2026-09-28). The nightly run's rows are left
   *  out, so a note made after the dream sits next to the note made before
   *  it (finding 1 of the review of #281). */
  memoriesOfSession(session: string): { id: string; session: string; at: number; bornDay: number }[] {
    return memoryReads.memoriesOfSession(this, session);
  }

  /** The day's lived returns — every source but the night's and `legacy` —
   *  for the dream's day replay (2026-10-19, `reads-memories.ts#livedReturnsSince`). */
  livedReturnsSince(filter?: { sinceAt?: number; sinceDay?: number }): { memoryId: string; source: string; session: string | null }[] {
    return memoryReads.livedReturnsSince(this, filter);
  }

  /** The ids ONE session wrote, born at or after `sinceAt` — ambient recall's
   *  echo set (2026-10-19, `reads-memories.ts#sessionMemoryIds`). `fromDay`
   *  bounds the read on the birth index. */
  sessionMemoryIds(session: string, opts?: { sinceAt?: number; fromDay?: number }): string[] {
    return memoryReads.sessionMemoryIds(this, session, opts);
  }

  prospectiveFor(id: string): ProspectiveRow[] {
    return this.ops.all<ProspectiveRow>(
      "SELECT * FROM prospective WHERE memory_id = ? ORDER BY window_key",
      id,
    );
  }

  /**
   * Every memory id that has at least one firing-state row, sorted. The exit
   * accounting's other half (prospective §5 G12): a row can outlive its
   * memory's date — a date cleared by `revise`, a reschedule's retired window —
   * and `datedMemories` alone would never find it.
   */
  prospectiveMemoryIds(): string[] {
    return this.ops
      .all<{ memory_id: string }>("SELECT DISTINCT memory_id FROM prospective ORDER BY memory_id")
      .map((r) => r.memory_id);
  }

  removalRecord(id?: string): RemovalRow[] {
    return memoryReads.removalRecord(this, id);
  }

  /**
   * What removal left behind, joined into one row per removed memory: the
   * tombstone's flags and counts, the latest stage of its record, and whether a
   * skeleton row survives in `memories`.
   *
   * This is the read that keeps scar §2.19 true from the other side — "everything
   * permanent is enumerable and inspectable" has to survive the one operation
   * that ends permanence, or a removed protected element simply vanishes from
   * the list and nobody can tell it apart from one that was never there.
   *
   * PURE and emit-free, unlike `removalRecord()`: `self.enumerate` calls it on
   * every enumeration, and an enumeration that logged would stop being a read
   * (§14.1 G8).
   */
  tombstones(): Tombstone[] {
    return memoryReads.tombstones(this);
  }

  /** The starter memories (`source = 'told'`, S1, `core/told.ts`), live or not: ids only. */
  toldIds(): string[] {
    return this.ops.all<{ id: string }>("SELECT id FROM memories WHERE source = 'told' ORDER BY id").map((r) => r.id);
  }

  /** How many starter memories are live (not archived, not superseded): the count shown apart from the lived ones. */
  liveToldCount(): number {
    return this.ops.get<{ n: number }>("SELECT COUNT(*) AS n FROM memories WHERE source = 'told' AND archived = 0 AND superseded_by IS NULL")?.n ?? 0;
  }

  /**
   * Ids a removal has taken dark: consulted at load and at rebuild (§16 G12).
   *
   * And, since HD1 (2026-11-04), ids on a HOLD: a `held` with no later
   * `released`. A chat's delete hides the memory everywhere the deny-list is
   * read, at once — recall, the wake, the night, sleep, reminders — and the
   * owner-side sweep erases it after the window. Two clauses, never "the
   * latest stage": the sweep's own `requested`, appended between the hold and
   * `dark`, must not bring a held memory back for that moment.
   *
   * And a denied handoff's EARLIER VERSIONS (`EARLIER_OF_META`, 2026-12-26):
   * hidden with it wherever the list is read, and back with it on an undo.
   */
  /**
   * EVERY ID A PERSON'S CARD LISTS AS A FACT (`card-fact.ts#idsOnCards`), the night's and the ones written in a
   * session: what the night's duplicate check, a dream and a reflection leave be. Only of records that can show
   * a card: the switch on, a person or an AI, not removed or retired. Read again only when the database may have
   * changed (`changeMark`).
   */
  onCardIds(): ReadonlySet<string> {
    const mark = this.changeMark();
    if (mark === null || this.onCards?.mark !== mark) {
      // With the cards switched off nothing reads a card, so nothing is kept from the night for one.
      const on = this.getMeta("dream.cards") === "on";
      const denied = on ? new Set(this.deniedIds()) : new Set<string>();
      const shows = (key: string): boolean => {
        const id = key.slice("person.card.".length);
        if (id === "owner") return true;
        const row = this.row(id);
        return row !== undefined && row.archived === 0 && row.body !== "" && !denied.has(id);
      };
      this.onCards = { mark, ids: on ? idsOnCards(this.metaWithPrefix("person.card."), shows) : new Set<string>() };
    }
    return this.onCards.ids;
  }
  private onCards: { readonly mark: string | null; readonly ids: ReadonlySet<string> } | null = null;

  /**
   * EVERY PERSON CARD FACT (`card-fact.ts`), live or not: what ordinary recall
   * leaves out in every mode and switch position (PEOPLE-2, decision 8). Their
   * own person's card shows them, and `recall` opens one by its id.
   */
  cardFactIds(): Set<string> {
    const rows = this.ops.all<{ id: string; meta: string }>(`SELECT id, meta FROM memories WHERE type = 'memory' AND instr(meta, '"card"') > 0`);
    return new Set(rows.filter((r) => isCardFact(r)).map((r) => r.id));
  }

  deniedIds(): string[] {
    const ids = this.ops
      .all<{ memory_id: string }>(
        `SELECT memory_id FROM removal_record GROUP BY memory_id HAVING ${ERASED_HAVING} OR ${HELD_HAVING}`,
      )
      .map((r) => r.memory_id);
    return this.withEarlierHandoffs(ids);
  }

  /** `ids`, and the earlier versions of any handoff among them. */
  private withEarlierHandoffs(ids: string[]): string[] {
    if (!ids.some((id) => id.startsWith("sch_"))) return ids;
    const all = new Set(ids);
    for (const e of this.earlierHandoffs()) if (all.has(e.of)) all.add(e.id);
    return all.size === ids.length ? ids : [...all];
  }

  /**
   * THE REMOVAL RECORD'S NEWEST ROW (WS1, 2026-12-09): its `seq`, 0 when the
   * record is empty. The published wake is stamped with it, read before the
   * compose (`self/index.ts#BRIEFING_REMOVALS_KEY`), so a reader can ask
   * whether anything was denied since. A read: pure and emit-free.
   */
  removalSeq(): number {
    return this.ops.get<{ n: number | null }>("SELECT MAX(seq) AS n FROM removal_record")?.n ?? 0;
  }

  /**
   * `deniedIds()` AS THE RECORD STOOD AT `seq` (WS1): the same two clauses over
   * the rows up to and including it. With `removalSeq()` read at a publish, the
   * ids denied since that publish are `deniedIds()` less these. A read.
   */
  deniedIdsAsOf(seq: number): string[] {
    const ids = this.ops
      .all<{ memory_id: string }>(
        `SELECT memory_id FROM removal_record WHERE seq <= ? GROUP BY memory_id HAVING ${ERASED_HAVING} OR ${HELD_HAVING}`,
        seq,
      )
      .map((r) => r.memory_id);
    return this.withEarlierHandoffs(ids);
  }

  /**
   * EVERY HOLD STILL ACTIVE (HD1): ids held and not released, that no removal
   * has taken dark yet, each with when its newest hold was written (epoch ms)
   * and the sweep's CLAIMS on it since (`erasing` rows after that hold: how
   * many, and the newest one's moment). A claim is the sweep's "I am erasing
   * this now", taken in one transaction (`core/removal-hold.ts#claimHold`); an
   * undo is refused once one exists. More than one claim means an erase that
   * failed and was tried again. Oldest first. A read: pure and emit-free.
   */
  holds(id?: string): { id: string; at: number; claims: number; claimedAt: number | null }[] {
    return this.ops
      .all<{ id: string; at: number; claims: number; claimed_at: number | null }>(
        `WITH g AS (
           SELECT memory_id,
                  MAX(CASE WHEN stage = 'held' THEN seq END) AS hs,
                  COALESCE(MAX(CASE WHEN stage IN ('released', 'restored') THEN seq END), 0) AS rs,
                  (${ERASED_HAVING}) AS fin
             FROM removal_record ${id === undefined ? "" : "WHERE memory_id = ?"} GROUP BY memory_id)
         SELECT g.memory_id AS id, h.at AS at,
                (SELECT COUNT(*) FROM removal_record e WHERE e.memory_id = g.memory_id AND e.stage = 'erasing' AND e.seq > g.hs) AS claims,
                (SELECT MAX(e.at) FROM removal_record e WHERE e.memory_id = g.memory_id AND e.stage = 'erasing' AND e.seq > g.hs) AS claimed_at
           FROM g JOIN removal_record h ON h.seq = g.hs
          WHERE g.hs IS NOT NULL AND g.hs > g.rs AND g.fin = 0
          ORDER BY h.at, g.memory_id`,
        ...(id === undefined ? [] : [id]),
      )
      .map((r) => ({ id: r.id, at: r.at, claims: r.claims, claimedAt: r.claimed_at }));
  }

  /** Was it erased, and not brought back since? An erase for a memory that never got here counts: it bars the id. */
  isErased(id: string): boolean {
    return this.ops.get<{ dark: number | null }>(`SELECT (${ERASED_HAVING}) AS dark FROM removal_record WHERE memory_id = ?`, id)?.dark === 1;
  }

  /** One id's active hold (`holds()`'s row), or null when it is not on one. */
  holdState(id: string): { id: string; at: number; claims: number; claimedAt: number | null } | null {
    return this.holds(id)[0] ?? null;
  }

  /**
   * THE HOLDS STILL WAITING (HD1): active holds no sweep has claimed — the
   * ones an undo can still bring back. The `deleted` handle lists them and the
   * wake counts them. Oldest first. A read: pure and emit-free.
   */
  pendingHolds(): { id: string; at: number }[] {
    return this.holds()
      .filter((h) => h.claims === 0)
      .map((h) => ({ id: h.id, at: h.at }));
  }

  /** Is this id on a hold an undo can still release: held, not released, not claimed by the sweep, not taken dark (HD1)? */
  isHeld(id: string): boolean {
    const h = this.holdState(id);
    return h !== null && h.claims === 0;
  }

  /**
   * READ THROUGH THE HOLD (HD1): a held memory's prose, for the three callers
   * that must see it while everything else is refused — the erase (its body
   * is the span chase's fallback, the contamination scan's needle and the cue
   * sweep's words, read before anything moves: §16 G13), the `deleted` handle
   * and an undo's answer, which name it by title. Null for anything that is
   * not held (live, released, or taken dark), so this is never a way around a
   * removal. `readProse` itself still refuses a held id by name (REMOVED).
   */
  heldProse(id: string): ProseDoc | null {
    // Claimed too: the sweep's own erase reads through its claim.
    if (this.holdState(id) === null) return null;
    const row = this.row(id);
    return row === undefined ? null : this.docOf(row);
  }

  /**
   * The words of a memory whose erase was cut short: dark, and not yet blanked.
   * For the console's erase that finishes it, as `heldProse`
   * is for a held one's: what it says is how its other copies are found.
   */
  unfinishedProse(id: string): ProseDoc | null {
    const row = this.row(id);
    if (row === undefined || rowTombstoned(row) || !this.isErased(id)) return null;
    return this.docOf(row);
  }

  /**
   * The token channel's read. `norm` is the document-length normalization
   * (`cache.ts#LengthNorm`); recall passes its own CAL values, and the two
   * callers that are not recall take the default.
   */
  search(cue: string, limit = 10, norm: LengthNorm = DEFAULT_LENGTH_NORM, opts: { minStrength?: number; without?: ReadonlySet<string> } = {}): Hit[] {
    // `minStrength` (2026-10-10): the ambient prefilter — below-reach rows, as
    // the last decay pass read them, take no slot (`cache.ts#reachJoin`).
    // `without`: ids that take no slot either (a person card's facts, in recall).
    // Not by every search while the index is busy.
    if (this.unindexed.size > 0 && performance.now() - this.triedAt > INDEX_AGAIN_MS / 2) this.indexAgain();
    const out = opts.without;
    if (out === undefined || out.size === 0) return searchIndex(this.cache, cue, limit, norm, opts.minStrength ?? null);
    return searchIndex(this.cache, cue, limit + out.size, norm, opts.minStrength ?? null).filter((h) => !out.has(h.id)).slice(0, limit);
  }

  /**
   * How many indexed documents hold each token — the rarity denominator.
   *
   * Separate from `search` on purpose: `search` returns a bounded TOP-K, and a
   * top-K's length is `min(trueDf, k)`, not a document frequency. Reading it as
   * one is the measurement error `cache.ts#docFrequency` documents.
   */
  docFrequency(tokens: readonly string[]): Map<string, number> {
    return docFrequency(this.cache, tokens);
  }

  /**
   * How much the embedder's table weighs a word in English generally — the row
   * norm of its whole-word row — or null: no embedder, an embedder that does
   * not offer it, or a word the table does not hold whole. Recall's
   * everyday-word discount reads it (`recall/cues.ts#everydayFactor`).
   * 2026-10-19, an experiment.
   */
  wordNorm(word: string): number | null {
    if (this.wordNormFn === undefined) return null;
    try {
      const n = this.wordNormFn(word);
      return typeof n === "number" && Number.isFinite(n) ? n : null;
    } catch {
      return null;
    }
  }

  /** Is the word index fully stemmed (v7), or still mixed from a v6 cache? */
  termIndex(): { ready: boolean; stemmer: string } {
    return { ready: termIndexReady(this.cache), stemmer: STEMMER_VERSION };
  }

  /**
   * THE WORKER'S RE-STEM (v7 cache, 2026-10-19, an experiment): walk the word
   * index in bounded batches, re-stemming each document's rows from the rows
   * themselves (`cache.ts#restemBatch` — no prose, no vectors), until
   * `budgetMs` is spent or the walk reaches the end, which sets the `terms`
   * marker. Resumable: the cursor lives in `cache_meta` between runs. Never
   * run at open — a hook cannot pay for it — and a no-op on a ready index.
   */
  restemIndex(opts: { budgetMs?: number; batch?: number } = {}): {
    ready: boolean;
    examined: number;
    changed: number;
    ms: number;
  } {
    this.assertWritable("restemIndex");
    const started = performance.now();
    if (termIndexReady(this.cache)) return { ready: true, examined: 0, changed: 0, ms: 0 };
    // A cache from a NEWER build is only read here, never rewritten: a later
    // build may stem by other rules, and these would re-stem its rows wrongly.
    if (cacheAhead(this.cache) !== null) return { ready: false, examined: 0, changed: 0, ms: 0 };
    const budget = opts.budgetMs ?? 2000;
    const batch = opts.batch ?? 200;
    let after =
      this.cache.get<{ value: string }>("SELECT value FROM cache_meta WHERE key = ?", TERMS_CURSOR_META_KEY)?.value ??
      undefined;
    let examined = 0;
    let changed = 0;
    let ready = false;
    for (;;) {
      const r = restemBatch(this.cache, batch, after);
      examined += r.examined;
      changed += r.changed;
      if (r.done) {
        this.cache.transaction(() => {
          this.cache.run("INSERT OR REPLACE INTO cache_meta (key, value) VALUES (?, ?)", TERMS_META_KEY, STEMMER_VERSION);
          this.cache.run("DELETE FROM cache_meta WHERE key = ?", TERMS_CURSOR_META_KEY);
        });
        ready = true;
        break;
      }
      after = r.lastId ?? after;
      if (after !== undefined) {
        this.cache.run("INSERT OR REPLACE INTO cache_meta (key, value) VALUES (?, ?)", TERMS_CURSOR_META_KEY, after);
      }
      if (performance.now() - started >= budget) break;
    }
    const ms = Math.round(performance.now() - started);
    this.emit("cache.terms.restem", undefined, { ready, examined, changed, ms });
    return { ready, examined, changed, ms };
  }

  /**
   * THE WORKER'S COVERING INDEX (LT1, 2026-10-30; `cache.ts#POSTINGS_COVER`):
   * once, on a cache that has words and an index on the token alone. Never at
   * open: a hook cannot pay for it. A no-op on a covered cache and on one from a
   * newer build, which is only read here.
   */
  coverPostingsIndex(): { built: boolean; ms: number } {
    this.assertWritable("coverPostingsIndex");
    if (postingsCovered(this.cache) || cacheAhead(this.cache) !== null) return { built: false, ms: 0 };
    const started = performance.now();
    if (!coverPostings(this.cache)) return { built: false, ms: 0 };
    return { built: true, ms: Math.round(performance.now() - started) };
  }

  /**
   * THE WORKER'S READ INDEXES (L1 step 2, 2026-12-01; `operational.ts#READ_INDEX_DDL`):
   * once, on a store at this version that lacks them — each is a full read of
   * `memories`, which a hook must not pay. A no-op when they are there.
   */
  buildReadIndexes(): { built: string[]; ms: number } {
    this.assertWritable("buildReadIndexes");
    // Ask the file again after this, built here or not: another process may have built them since this handle looked.
    memoryReads.forgetSchemaIndex(this);
    if (readIndexesMissing(this.ops).length === 0) return { built: [], ms: 0 };
    const started = performance.now();
    const built = buildReadIndexesIn(this.ops);
    memoryReads.forgetSchemaIndex(this);
    return { built, ms: built.length === 0 ? 0 : Math.round(performance.now() - started) };
  }

  /**
   * ONCE PER STORE (2027-01-01, `reflection-words.ts`): the words that erases
   * before then left in a redacted reflection's `detail`, and in the beliefs a
   * dream proposed from an erased memory. Out of the rows, with
   * `secure_delete` ON so that SQLite writes zeros where they were, in one
   * transaction with the mark that says the log is next; then out of the log.
   * WHERE IT FOUND SOMETHING the files are to be written anew, once, since a row
   * written more than once has left older copies in pages no row points at
   * (`NOTES.md`): noted in the same transaction and not done here. The sweep
   * does it right after, in the background; a server at a quiet moment, in a
   * process of its own (`hosted/src/rewrite.ts`). The mark says `done` only once the log is clear; killed, refused or
   * busy before that, the next session's end tries the log alone again. Past the
   * stance check it never throws. ONCE MORE when an older build has erased something since (`ERASED_TO_KEY`). Returns how many rows it emptied, null
   * when there was nothing left to do or it could not.
   */
  clearOldReflectionWords(): number | null {
    this.assertWritable("clearOldReflectionWords");
    try {
      const at = this.getMeta(OLD_REFLECTION_WORDS_KEY);
      const asked = this.getMeta(FILES_ASKED_KEY) !== undefined;
      if (at !== undefined && !asked) {
        this.mutate("clearOldReflectionWords", () => {
          if (emptiedBefore(this.ops)) this.setMeta(FILES_OWED_KEY, this.owedNow());
          this.setMeta(FILES_ASKED_KEY, "1");
        });
      }
      // `done`, and then the store went back to an older version for a while, and something was erased there.
      const since = this.getMeta(ERASED_TO_KEY) !== erasedSoFar(this.ops);
      if (at === "done" && !since) return null;
      let n = 0;
      if (at !== "log" || since) {
        this.ops.exec("PRAGMA secure_delete = ON");
        try {
          this.mutate("clearOldReflectionWords", () => {
            n = clearRedactedDetails(this.ops) + clearErasedCandidates(this.ops);
            this.ops.run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", OLD_REFLECTION_WORDS_KEY, n === 0 && at !== "log" ? "done" : "log");
            this.setMeta(ERASED_TO_KEY, erasedSoFar(this.ops));
            if (n > 0 || (this.getMeta(FIRST_MARK_KEY) !== undefined && emptiedBefore(this.ops))) this.setMeta(FILES_OWED_KEY, this.owedNow());
            this.setMeta(FILES_ASKED_KEY, "1");
          });
        } finally {
          this.ops.exec("PRAGMA secure_delete = FAST");
        }
        if (n === 0 && at !== "log") return 0;
      }
      if (this.logCleared()) this.setMeta(OLD_REFLECTION_WORDS_KEY, "done");
      return n;
    } catch (err) {
      // A file another process is using, most often. Codes only.
      this.emit("store.reflection-words.failed", undefined, { code: errorCode(err) });
      return null;
    }
  }

  /** Box 2's log folded into the file and emptied, now and without waiting; false when a reader (a backup is one) holds it. */
  private logCleared(): boolean {
    const fold = foldWal(this.ops);
    return !fold.busy && fold.error === undefined;
  }

  /**
   * THE WORKER'S CACHE VACUUM (L1 step 2, 2026-12-01; `cache.ts#vacuumCacheNow`):
   * box 3 only, at most once a local day and only once it has drifted
   * (`cacheVacuumDue`). Never throws. A lock it cannot get is `busy` and the next
   * run tries again (it costs nothing: no wait). Anything else that stops it — a
   * full disk, a file over `CACHE_VACUUM_MAX_BYTES`, too little room — is counted
   * as a failed day (`vacuumFailures`, for `doctor`) and waits for tomorrow,
   * because the attempt day is recorded first. A cache from a newer build is
   * never touched. The log is folded after, on the failure path too (`foldWal`,
   * PASSIVE when a reader holds it).
   *
   * `free` and `tempFree` are the bytes free beside the cache and in SQLite's
   * temporary directory, when the caller knows: a VACUUM builds a whole copy in
   * the temporary directory and then writes it through the log beside the cache,
   * so under twice the file's size on either it does not start.
   */
  vacuumCache(today: string, opts: { free?: number; tempFree?: number; force?: boolean } = {}): CacheVacuumReport {
    this.assertWritable("vacuumCache");
    if (cacheAhead(this.cache) !== null) return { reason: "cache-ahead", ms: 0 };
    let state: CacheVacuumState;
    try {
      state = cacheVacuumState(this.cache);
    } catch (err) {
      return { reason: "failed", ms: 0, code: errorCode(err) };
    }
    if (opts.force !== true && !cacheVacuumDue(state, today)) return { reason: "not-due", ms: 0, drift: state.drift };
    const failures = (state.failures ?? 0) + 1;
    // A skip that will still be true tomorrow is asked once a day. `low-disk` is
    // a failed day (`doctor` says so after three: the owner can free space);
    // `too-large` is NOT counted — nothing the owner does fixes it, so an amber
    // line would only nag. It is recorded as the reason, and `doctor` is silent.
    const skipFor = (reason: "low-disk" | "too-large", code: string, bytes: number): CacheVacuumReport => {
      try {
        recordCacheVacuumTried(this.cache, today);
        recordCacheVacuumFailed(this.cache, reason === "too-large" ? (state.failures ?? 0) : failures, code);
      } catch {
        /* unrecorded: asked again at the next run, which is all it costs */
      }
      return { reason, ms: 0, drift: state.drift, bytesBefore: bytes, code };
    };
    const before = fileSize(this.cache.path);
    if (before !== null && before > CACHE_VACUUM_MAX_BYTES) return skipFor("too-large", "TOO_LARGE", before);
    if (before !== null && ((opts.free !== undefined && opts.free < 2 * before) || (opts.tempFree !== undefined && opts.tempFree < 2 * before))) {
      return skipFor("low-disk", "LOW_DISK", before);
    }
    const started = performance.now();
    let failure: CacheVacuumReport | null = null;
    try {
      // NO WAIT FOR THE LOCK: a hook mid-write is busy for milliseconds, and a
      // worker that queued behind it would then hold the lock for the whole
      // rewrite while the next write waited on it. A busy cache is the next run's.
      this.cache.exec("PRAGMA busy_timeout = 0");
      recordCacheVacuumTried(this.cache, today);
      vacuumCacheNow(this.cache);
    } catch (err) {
      const ms = Math.round(performance.now() - started);
      failure = { reason: isLocked(err) ? "busy" : "failed", ms, code: errorCode(err), drift: state.drift };
      if (failure.reason === "busy") {
        // BUSY is the next run's, not tomorrow's: take back the attempt day this
        // run may have written before the VACUUM found the lock taken. Still
        // with no wait; if that is locked too, the attempt day stands.
        try {
          if (state.triedDay === null || state.triedDay === undefined) this.cache.run("DELETE FROM cache_meta WHERE key = ?", CACHE_VACUUM_TRIED_META_KEY);
          else this.cache.run("INSERT OR REPLACE INTO cache_meta (key, value) VALUES (?, ?)", CACHE_VACUUM_TRIED_META_KEY, state.triedDay);
        } catch {
          /* locked: tomorrow tries */
        }
      }
    } finally {
      try {
        this.cache.exec(`PRAGMA busy_timeout = ${String(BUSY_TIMEOUT_MS)}`);
      } catch {
        /* a closed handle has no timeout to restore */
      }
    }
    if (failure !== null) {
      if (failure.reason === "failed") {
        try {
          recordCacheVacuumFailed(this.cache, failures, failure.code ?? "UNKNOWN");
        } catch {
          /* the attempt day stands; the count waits for the next failure */
        }
      }
      // A failed VACUUM rolls back, but what it wrote to the log stays until a fold.
      const fold = foldWal(this.cache);
      this.emit("cache.vacuum.failed", undefined, { reason: failure.reason, code: failure.code ?? null, foldBusy: fold.busy });
      return { ...failure, foldBusy: fold.busy };
    }
    // The marks with the ordinary wait: a VACUUM that landed is not undone by a
    // mark that could not be written, only done again by tomorrow's run.
    let marked = true;
    try {
      recordCacheVacuum(this.cache, today);
    } catch {
      marked = false;
    }
    const fold = foldWal(this.cache);
    const ms = Math.round(performance.now() - started);
    const after = fileSize(this.cache.path);
    this.emit("cache.vacuum", undefined, { ms, drift: state.drift, before, after, foldBusy: fold.busy, marked });
    return {
      reason: "vacuumed",
      ms,
      drift: state.drift,
      ...(before === null ? {} : { bytesBefore: before }),
      ...(after === null ? {} : { bytesAfter: after }),
      foldBusy: fold.busy,
      ...(marked ? {} : { marked: false }),
    };
  }

  /** When box 3 was last vacuumed (a local day, or null) and the vector rows written since (`cacheVacuumState`), for `doctor`. */
  cacheVacuumState(): CacheVacuumState | null {
    try {
      return cacheVacuumState(this.cache);
    } catch {
      return null;
    }
  }

  nearestTo(vec: readonly number[], limit = 10, opts: { minStrength?: number; without?: ReadonlySet<string> } = {}): Hit[] {
    // A held mismatch ranks nothing: the rows are another model's, and a
    // cosine across two models is a number that means nothing (§2.15). A cache
    // from a newer build ranks nothing either: its vectors are not this
    // build's to interpret.
    if (!this.rankable(vec.length, "nearestTo")) return [];
    const out = opts.without;
    if (out === undefined || out.size === 0) return nearest(this.cache, vec, limit, opts.minStrength ?? null);
    return nearest(this.cache, vec, limit + out.size, opts.minStrength ?? null).filter((h) => !out.has(h.id)).slice(0, limit);
  }

  /**
   * NEIGHBOURS BY ID, FOR MANY QUERIES (2026-10-10, Lane 0 / scale review C1).
   * Returns a reader: `read(id, limit)` is `id`'s nearest memories by vector,
   * nearest first, never `id` itself — read from box 3's `neighbours` table,
   * which the write path fills (`indexOne`). A memory with no stored list (one
   * written before v6, or whose vector came by backfill) is ranked here, against
   * the embedding table read ONCE per reader however many ids miss, and the
   * list is written back so the next night reads it. Null when `id` has no
   * vector or this handle may not rank (the caller falls back to words).
   *
   * Before this, the dream's `begin` re-read and re-ranked the whole table once
   * per queued memory: 299 ms at today's size, 22 s at 10x (13-scale.md).
   */
  neighbourReader(): (id: string, limit: number) => string[] | null {
    return memoryReads.neighbourReader(this);
  }

  /**
   * The vectors of the `limit` memories nearest `vec` — E(m), the context a
   * novelty measurement is prediction error AGAINST (physics §5.1). Read-only,
   * box 3 only, and it strengthens nothing: this is an instrument's read.
   *
   * Returns fewer than `limit` (or none) whenever box 3 holds fewer vectors,
   * which is the ordinary state of a store whose embedder is switched off — and
   * `computeNovelty` turns that emptiness into `blind-no-context` rather than a
   * number, which is the whole point of asking it this way.
   */
  neighbourVectors(vec: readonly number[], limit = 10): number[][] {
    if (!this.rankable(vec.length, "neighbourVectors")) return [];
    return nearestVectors(this.cache, vec, limit);
  }

  /**
   * The identity box 3 records for its vectors RIGHT NOW — read fresh, one
   * primary-key read — when THIS handle may rank against them; null otherwise
   * (a hold, a newer build's cache, a file now another identity's than this
   * handle's, or no tag at all).
   *
   * It is what recall calibrates the semantic channel by (`recall/tunables.ts`
   * `SEMANTIC_BY_IDENTITY`, keyless/recall-tune): the file's tag rather than the
   * handle's open-time verdict, so a handle whose open was `deferred` (lost the
   * lock) or that has no identity of its own still gets the calibration of the
   * vectors it actually ranks — and a handle whose file moved to another model
   * gets null, the defaults, while its ranking is refused anyway.
   */
  rankingIdentity(): string | null {
    const v = this.embedderVerdict.kind;
    if (v === "held" || v === "cache-ahead") return null;
    try {
      if (searchRefusal(this.cache, this.identity, this.identity?.dim ?? 0) !== null) return null;
      return recordedEmbedder(this.cache)?.tag ?? null;
    } catch {
      return null;
    }
  }

  /**
   * May this handle take a cosine against box 3 RIGHT NOW? The at-open
   * verdict first (held, ahead), then the FILE's claim read fresh against this
   * handle's identity (`cache.ts#searchRefusal`) — one primary-key read, the
   * per-call pattern #187 uses for the schema stamp. A refusal is an event with
   * its reason, and an empty answer, never a cosine across two models.
   */
  private rankable(dim: number, site: string): boolean {
    const v = this.embedderVerdict.kind;
    if (v === "held" || v === "cache-ahead") return false;
    const refused = searchRefusal(this.cache, this.identity, dim);
    if (refused === null) return true;
    this.emit("cache.vector.refused", undefined, { site, reason: refused });
    return false;
  }

  livedDay(): number {
    return Number(this.getMeta("livedDay") ?? "0");
  }

  getMeta(key: string): string | undefined {
    // A setting this opener reads as unset, whatever the store holds (`StoreOptions.personCards`).
    if (this.unread.has(key)) return undefined;
    return this.ops.get<{ value: string }>("SELECT value FROM meta WHERE key = ?", key)?.value;
  }

  // ── internals ──────────────────────────────────────────────────────────────

  private requireRow(id: string): MemoryRow {
    // The deny-list answers FIRST, and answers even after the chase has taken
    // the row away: a removed id must never come back as "no such memory", and
    // never as an ENOENT on the prose file that used to hold it.
    this.refuseIfDenied(id);
    const row = this.row(id);
    if (row === undefined) throw new StoreError("ID_UNKNOWN", { id });
    return row;
  }

  /** Emit-free (§14.1 G8: reads are pure) — this is called on every read path. */
  private isDenied(id: string): boolean {
    if (this.isRecordedDenied(id)) return true;
    // An earlier version of a denied handoff, as `deniedIds()` has it.
    const row = id.startsWith("sch_") ? this.row(id) : undefined;
    const of = row === undefined ? null : earlierHandoffOf(row);
    return of !== null && this.isRecordedDenied(of);
  }

  private isRecordedDenied(id: string): boolean {
    // `deniedIds()`'s two clauses, for one id: taken dark, or on a hold (HD1).
    const denied = this.ops.get<{ dark: number | null; held: number | null }>(
      `SELECT (${ERASED_HAVING}) AS dark,
              (${HELD_HAVING}) AS held
         FROM removal_record WHERE memory_id = ?`,
      id,
    );
    return denied?.dark === 1 || denied?.held === 1;
  }

  private refuseIfDenied(id: string): void {
    if (this.isDenied(id)) throw new StoreError("REMOVED", { id, by: "owner" });
  }

  /** Runs INSIDE the caller's transaction. One INSERT; there is nothing to publish. */
  private insertOne(input: PutInput): ProseDoc {
    const id = input.id ?? newId(input.type);
    // Both id checks BEFORE the row: the shape rule used to live in
    // `serializeProse`, which ran while the file was staged and so refused
    // before anything had been written. It has to keep refusing first.
    assertIdWellFormed(id);
    if (!id.startsWith(`${ID_PREFIX[input.type]}_`)) {
      throw new StoreError("ID_MALFORMED", { id, type: input.type });
    }
    // A removed id is taken FOREVER. Ids are never reused (§4.2 G2), and the one
    // reuse that would matter is the one that quietly resurrects what the owner
    // removed — so the deny-list is consulted at birth as well as at read.
    if (this.has(id) || this.isDenied(id)) throw new StoreError("ID_TAKEN", { id });
    // NORMALISED AND CHECKED BEFORE THE ROW. `bodyForStorage` is the one rule
    // both write doors share: whitespace-only is empty, and a lone surrogate is
    // folded to what SQLite will actually store so the hash below addresses the
    // bytes that land (review B, MINOR-4/-5).
    const body = bodyForStorage(input.body, id);
    const day = this.livedDay();
    // Source and origin mirror into the prose meta: the document is canonical
    // and self-describing; the columns are the query surface for the same fact.
    const meta: Record<string, unknown> = { ...(input.meta ?? {}) };
    if (input.source !== undefined) meta["source"] = input.source;
    if (input.origin !== undefined) {
      const origin: Record<string, string> = {};
      if (input.origin.session !== undefined) origin["session"] = input.origin.session;
      if (input.origin.scope !== undefined) origin["scope"] = input.origin.scope;
      if (input.origin.ref !== undefined) origin["ref"] = input.origin.ref;
      if (input.origin.spanHash !== undefined) origin["spanHash"] = input.origin.spanHash;
      if (Object.keys(origin).length > 0) meta["origin"] = origin;
    }
    // THE BUILD THAT WROTE IT (2026-10-22, `operational.ts#BUILD_LOG_PREFIX`),
    // at birth only: a revise merges meta and keeps it, and the version row
    // keeps the meta it replaced. A writer's own `build` (a handoff's) stands.
    if (meta["build"] === undefined) meta["build"] = runningBuild();
    const eventDate = input.eventDate === undefined ? undefined : assertEventDate(input.eventDate, id);
    // ONE MOMENT for the row, and `learned_on` is its local date unless the
    // caller dated the memory itself (mint dates a deposit by its own instant).
    const at = authoredOr(input.authoredAt, this.nowFn());
    // One written on another computer some days ago was born on the day it was by then here, not on the day it came.
    const born = input.authoredAt === undefined ? day : this.livedDayOn(localDate(at, this.zone()));
    const doc: ProseDoc = {
      id,
      type: input.type,
      learnedOn: input.learnedOn ?? localDate(at, this.zone()),
      bornDay: input.physics?.birthDay ?? born,
      meta,
      body,
    };
    if (input.title !== undefined) doc.title = input.title;
    if (input.happenedOn !== undefined) doc.happenedOn = input.happenedOn;
    if (eventDate !== undefined) doc.eventDate = eventDate;
    // Serialized (and so G6-checked) BEFORE the INSERT, for the same reason:
    // a function or a NaN in `meta` is silent data loss, and the refusal must
    // land while nothing has been written.
    const metaJson = serializeMeta(meta, id);
    // v14: a card's kind of subject and a belief's birth route are refused by
    // name when not in their lists, as `setSubjectKind` / `setBeliefFields`
    // refuse them, before anything is written. A card given none gets the
    // deterministic one (`deterministicSubjectKind`: people, places, the
    // identity core), as the v14 upgrade gave the cards it found.
    if (input.subjectKind !== undefined && !(SUBJECT_KINDS as readonly string[]).includes(input.subjectKind)) {
      throw new StoreError("SUBJECT_KIND_INVALID", { id });
    }
    if (input.birthRoute !== undefined && !(BIRTH_ROUTES as readonly string[]).includes(input.birthRoute)) {
      throw new StoreError("BIRTH_ROUTE_INVALID", { id });
    }
    const subjectKind = input.subjectKind ?? deterministicSubjectKind(input.type, input.kind, meta);
    const contentHash = hashText(doc.body);
    const s: Salience = {
      novelty: input.salience?.novelty ?? null,
      relevance: input.salience?.relevance ?? 0,
      emotional: input.salience?.emotional ?? 0,
      predictive: input.salience?.predictive ?? 0,
      claimed: input.salience?.claimed ?? null,
    };
    this.ops.run(
      `INSERT INTO memories (
         id, type, kind, band, band_day, novelty, relevance, emotional, predictive,
         claimed, birth_day, uses, last_used_day, reinforced_days, consolidated,
         promoted_identity, protected, pressure, last_challenged_day, archived,
         archived_reason, superseded_by, revision, content_hash,
         learned_on, happened_on, source, origin_session, origin_scope, origin_ref,
         title, body, meta, created_at, updated_at, model, event_date, legacy,
         about, about_by, occurred_on, said_by, status, subject_kind, birth_route, birth_salience)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      input.type,
      input.kind,
      input.band ?? "episodic",
      day,
      s.novelty,
      s.relevance,
      s.emotional,
      s.predictive,
      s.claimed ?? null,
      doc.bornDay,
      input.physics?.uses ?? 0,
      input.physics?.lastUsedDay ?? born,
      input.physics?.reinforcedDays ?? 0,
      input.physics?.consolidated ? 1 : 0,
      input.physics?.promotedIdentity ? 1 : 0,
      input.physics?.protected ? 1 : 0,
      input.physics?.pressure ?? 0,
      input.physics?.lastChallengedDay ?? null,
      contentHash,
      doc.learnedOn,
      doc.happenedOn ?? null,
      input.source ?? null,
      input.origin?.session ?? null,
      input.origin?.scope ?? null,
      input.origin?.ref ?? null,
      doc.title ?? null,
      doc.body,
      metaJson,
      at,
      at,
      modelOrNull(input.model),
      doc.eventDate ?? null,
      // v8: only a caller carrying a pre-upgrade memory's physics forward (a
      // dream merge of legacy rows) sets it; every new memory is post-upgrade.
      input.physics?.legacy === true ? 1 : 0,
      input.about !== undefined && aboutMarkOf(input.about) !== null ? input.about : null,
      input.about !== undefined && aboutMarkOf(input.about) !== null ? (input.aboutBy ?? "writer") : null,
      // v12: the writer's three fields. Unreadable or unknown writes NULL —
      // the belt; the doors drop them with a note before they get here.
      input.occurredOn === undefined ? null : occurredOnOf(input.occurredOn),
      input.saidBy === undefined ? null : saidByOf(input.saidBy),
      input.status === undefined ? null : statusOf(input.status),
      subjectKind,
      input.birthRoute ?? null,
      // v14: the salience it was written with, before anything rewrites the
      // dimensions (`updatePhysics`) — `sal()`, the author's mean and claim.
      // An import or a copy (a dream's merge, a chapter copy) carries the
      // salience it was inserted with, not its source's birth.
      sal(s),
    );
    // v12: WHAT IT NAMES, linked in the same transaction as the row — every
    // door that writes a memory passes here (a note, a session's dump, a
    // write-up, the sweep, a chapter copy, a dream's merge or gist, a
    // reflection's entry), so no door can forget. Memories only.
    if (input.type === "memory") this.relinkSubjects(id, doc.title ?? null, doc.body, "write");
    // v14, lane B: ITS TAGS, in the same transaction for the same reason —
    // a row that lands has its tags, and one refused leaves none behind.
    if (input.type === "memory" && input.tags !== undefined && input.tags.length > 0) {
      wave2.tagMemory(this, id, input.tags, input.tagsVia ?? "write", at);
    }
    return doc;
  }

  /**
   * A REVISED SKILL KEEPS THE DAY IT WAS FIRST LEARNED, for craft's rule
   * (2026-10-21, re-review of #572): `self/work.ts#craftSince` grandfathers the
   * unmarked skills born before craft started travelling, and a successor is
   * born today — so a reworded old skill would start travelling without anyone
   * choosing that. `toId`'s meta takes `CRAFT_BORN_META`: the earliest of its
   * own carried day and `fromId`'s (its carried day, else its birth day), when
   * that is earlier than its own birth. Only between skills. Called by every
   * door where one memory becomes another: a write's declared `updates`
   * (`revision.ts#applyRevision`), `supersede`, and `carryInto` (a dream's
   * merge, a pressure crossing) — so a merge keeps the earliest of its parts.
   * Inside the caller's transaction; returns the new meta, or null when nothing changed.
   */
  private craftBornInto(fromId: string, toId: string): Record<string, unknown> | null {
    const from = this.ops.get<MemoryRow>("SELECT * FROM memories WHERE id = ?", fromId);
    const to = this.ops.get<MemoryRow>("SELECT * FROM memories WHERE id = ?", toId);
    if (from === undefined || to === undefined || from.kind !== "skill" || to.kind !== "skill") return null;
    if (from.body.length === 0 || to.body.length === 0) return null;
    const carried = (row: MemoryRow): number => {
      const v = this.docOf(row).meta[CRAFT_BORN_META];
      return typeof v === "number" && Number.isFinite(v) ? Math.min(v, row.birth_day) : row.birth_day;
    };
    const born = Math.min(carried(from), carried(to));
    if (!(born < to.birth_day)) return null;
    const prior = this.docOf(to).meta;
    if (prior[CRAFT_BORN_META] === born) return null;
    const meta = { ...prior, [CRAFT_BORN_META]: born };
    this.ops.run("UPDATE memories SET meta = ? WHERE id = ?", serializeMeta(meta, toId), toId);
    return meta;
  }

  /** `craftBornInto` as its own write: a declared `updates` successor (`revision.ts`). */
  carryCraftBorn(fromId: string, toId: string): boolean {
    return this.mutate("carryCraftBorn", () => this.craftBornInto(fromId, toId) !== null);
  }

  /**
   * A row read as the document it is.
   *
   * THE READ SEAM, and the reason nothing above `store/` noticed the floor
   * move: `ProseDoc` is the shape it always was, assembled from columns now
   * instead of parsed out of a file's frontmatter.
   *
   * The body check is the fault `PROSE_FILE_MISSING` used to be. A blank body
   * beside a blank hash is a TOMBSTONE — the owner removed this — and never
   * reaches here through a read, because the deny-list refuses the id by name
   * first (`requireRow`); a blank body beside a real hash is a row whose words
   * went missing underneath the store, which no write path in this module
   * produces and which is worth a loud, named refusal rather than an empty
   * memory that reads as if it said nothing.
   */
  private docOf(row: MemoryRow): ProseDoc {
    if (row.body.length === 0) {
      throw new StoreError("MEMORY_BODY_MISSING", {
        id: row.id,
        tombstoned: rowTombstoned(row),
      });
    }
    const doc: ProseDoc = {
      id: row.id,
      type: row.type,
      learnedOn: row.learned_on,
      bornDay: row.birth_day,
      meta: parseMeta(row.meta, row.id),
      body: row.body,
    };
    if (row.title !== null) doc.title = row.title;
    if (row.happened_on !== null) doc.happenedOn = row.happened_on;
    if (row.event_date !== null) doc.eventDate = row.event_date;
    return doc;
  }

  /**
   * An archived version read as the document it was.
   *
   * `title`, `body`, `meta` and the two PROVENANCE dates come from the version
   * row, because all five can be revised and the version is what they were;
   * `type` and `bornDay` come from the live row, because neither can (an id's
   * prefix pins its family, and a birth day is physics, not content).
   */
  private versionDoc(id: string, version: VersionRow): ProseDoc {
    if (version.body.length === 0) {
      throw new StoreError("MEMORY_BODY_MISSING", { id, seq: version.seq });
    }
    const head = this.row(id);
    const doc: ProseDoc = {
      id,
      type: head?.type ?? "memory",
      learnedOn: version.learned_on,
      bornDay: head?.birth_day ?? 0,
      meta: parseMeta(version.meta, id),
      body: version.body,
    };
    if (version.title !== null) doc.title = version.title;
    if (version.happened_on !== null) doc.happenedOn = version.happened_on;
    if (version.event_date !== null) doc.eventDate = version.event_date;
    return doc;
  }

  /**
   * Give every live memory its vector, in-process, right now — the INLINE half
   * of the identity check, for an embedder whose sync face computes (a static
   * table). Not a public door: it runs from the constructor, after a reset or
   * a first tag, and only there.
   *
   * Batched: one box-3 transaction per `REFILL_BATCH` rows, because box 3 runs
   * `synchronous = FULL` and a commit per row is an fsync per row. Bounded by
   * `REFILL_BUDGET_MS` between batches: the first open after a switch is often
   * a hook, and a store too large to refill inside the budget is finished by
   * the worker's backfill rather than holding the hook. Reports what it did.
   */
  private refillVectorsInline(): void {
    const embed = this.embed;
    if (embed === undefined) return;
    // A BUDGET timer, not a clock: `performance.now()` is monotonic and dates
    // nothing, so the provenance rule (one ambient `Date.now` in this file,
    // `two-clocks.test.ts`) is untouched.
    const t0 = performance.now();
    const ids = this.missingVectors(Number.MAX_SAFE_INTEGER);
    let embedded = 0;
    let skipped = 0;
    let at = 0;
    while (at < ids.length && performance.now() - t0 < REFILL_BUDGET_MS) {
      const batch = ids.slice(at, at + REFILL_BATCH);
      at += batch.length;
      this.cache.transaction(() => {
        for (const id of batch) {
          let doc: ProseDoc;
          try {
            doc = this.readProse(id);
          } catch {
            skipped += 1;
            continue;
          }
          // `missingVectors` already leaves out every `noVector` row; asked again
          // here because this is a write path, and every write path asks.
          const vec = noVector(doc.type, doc.meta["role"]) ? null : embed(indexText(doc));
          if (vec === null) {
            skipped += 1;
            continue;
          }
          if (setEmbedding(this.cache, id, vec) !== null) {
            skipped += 1;
            continue;
          }
          embedded += 1;
        }
      });
    }
    this.emit("cache.embedder.refilled", undefined, {
      embedded,
      skipped,
      remaining: ids.length - at,
      ms: Math.round(performance.now() - t0),
    });
  }

  /**
   * Box 3 is best-effort by design: it is rebuildable, so it never fails a
   * write.
   *
   * **This is where `noVector` has to be asked, and the backfill is the second
   * place and not the first.** The live adapter wires a SYNC embedder
   * (`claude-code/index.ts`), so every `put` and `revise` embeds here, at write
   * time, long before `unembeddedIds` is consulted — a filter only on the
   * backfill leaves the write path handing the whole body to an embedder. That
   * was measured, with a stub, before it was fixed.
   *
   * The TOKENS are still written either way. A row nobody should embed is still
   * a row the OWNER should be able to find: the dashboard's search, the console
   * `remove` flow and `expandHandle`'s exact-title match all read the lexical
   * index, and none of them is a recall candidate path.
   */
  /**
   * BOX 3 IS LAG, NEVER A LOST WRITE (L1 step 2 review, 2026-12-01). Every
   * caller of this has already committed the row in box 2, so a throw here
   * reached the caller as a failed write of a memory that WAS saved — and a
   * model retrying a `remember` made a duplicate. The cache's writer lock can be
   * held past the 5 s busy timeout (the worker's VACUUM holds it for the whole
   * rewrite; a slow disk makes that longer), so a locked cache is now treated as
   * the cache being behind: the id goes on the pending list in box 2's `meta`
   * (`INDEX_PENDING_META_KEY`), and the worker indexes it (`reindexPending`,
   * runner step 0b) — words, vector and neighbours, as this would have. Any
   * other failure still throws, as before.
   */
  private indexOne(doc: ProseDoc, sameWords = false): void {
    if (this.indexLater) return;
    if (this.toIndex !== null) {
      // One whose words stayed is in the index as it is.
      if (!sameWords) this.toIndex.add(doc.id);
      return;
    }
    if (!this.indexHeld(doc.id)) return;
    try {
      this.hardlyWaiting(() => this.indexOneNow(doc, sameWords));
      // One whose words stayed kept its vector, whatever that was made of.
      if (!sameWords) for (const w of this.writtenMeanwhile) w.add(doc.id);
    } catch (err) {
      if (!isLocked(err)) {
        if (this.indexing === null || !this.recording) throw err;
        this.indexing.late.add(doc.id);
        return;
      }
      this.deferIndex(doc.id, errorCode(err));
      this.indexAgainSoon(doc.id);
    }
  }

  /**
   * A SAVE DOESN'T WAIT LONG FOR THE INDEX (2027-01-02). An erase writes the index's file anew, which takes seconds in a large
   * memory; the save has its row already, and the index can follow.
   */
  private hardlyWaiting<T>(write: () => T, ms = INDEX_WAIT_MS): T {
    this.cache.exec(`PRAGMA busy_timeout = ${String(ms)}`);
    try {
      return write();
    } finally {
      this.cache.exec(`PRAGMA busy_timeout = ${String(BUSY_TIMEOUT_MS)}`);
    }
  }

  /** What this process saved and could not index, and its next try. The list in `meta` has them too: the worker's, should this process end. */
  private readonly unindexed = new Set<string>();
  private againAt: ReturnType<typeof setTimeout> | null = null;
  private againMs = INDEX_AGAIN_MS;
  private triedAt = 0;

  /** WHO SAVED IT FINDS IT SOON: this process tries again by itself, and before it searches. */
  private indexAgainSoon(id?: string): void {
    if (id !== undefined) {
      this.unindexed.add(id);
      this.triedAt = performance.now();
    }
    if (this.againAt !== null || this.closed) return;
    this.againAt = setTimeout(() => {
      this.againAt = null;
      this.indexAgain();
    }, this.againMs);
    // Nothing is kept running for it.
    this.againAt.unref?.();
  }

  /** Waits for nobody, and never throws. */
  private indexAgain(): void {
    if (this.unindexed.size === 0 || this.closed) return;
    this.triedAt = performance.now();
    try {
      const some = [...this.unindexed].slice(0, INDEX_AGAIN_IDS);
      // Of these, the ones still on the list: the worker may have been faster.
      const waiting = new Set(this.pendingIndexIds());
      const r = this.hardlyWaiting(() => this.reindexThese(some.filter((id) => waiting.has(id))), 0);
      const left = new Set(this.pendingIndexIds());
      for (const id of some) if (!left.has(id)) this.unindexed.delete(id);
      this.againMs = r.failed === 0 ? INDEX_AGAIN_MS : Math.min(this.againMs * 2, INDEX_AGAIN_MOST_MS);
    } catch {
      this.againMs = Math.min(this.againMs * 2, INDEX_AGAIN_MOST_MS);
    }
    if (this.unindexed.size > 0) this.indexAgainSoon();
  }

  /** Put an id on the pending list (bounded; the oldest fall off to the vector backfill and the next rebuild). */
  private pendIndex(id: string): void {
    this.updateMeta(INDEX_PENDING_META_KEY, (current) => JSON.stringify(withPending(parsePending(current), id)));
  }

  /** What of this row decides its entry in the index. */
  private saysNow(id: string): string {
    const row = this.row(id);
    return row === undefined ? "" : JSON.stringify([row.content_hash, row.title, row.archived, row.superseded_by, this.isDenied(id)]);
  }

  /** Indexed: off the list, unless the row says something else by now. Then somebody may have put it there again. How many still wait. */
  private unpendIndex(done: ReadonlyMap<string, string>): number {
    let left = 0;
    this.updateMeta(INDEX_PENDING_META_KEY, (current) => {
      const rest = parsePending(current).filter((id) => done.get(id) !== this.saysNow(id));
      left = rest.length;
      return left === 0 ? null : JSON.stringify(rest);
    });
    return left;
  }

  /** The same, and never throws. */
  private deferIndex(id: string, code: string): void {
    try {
      this.pendIndex(id);
    } catch {
      /* box 2 refused too: the vector backfill still reaches the row's vector */
    }
    this.emit("cache.index.deferred", id, { code });
  }

  /** The ids whose index write found the cache locked and waits for the worker (`indexOne`). */
  pendingIndexIds(): string[] {
    return parsePending(this.getMeta(INDEX_PENDING_META_KEY));
  }

  /**
   * THE SAME FOR A REMOVAL FROM THE INDEX (archive, supersede): box 2 has
   * committed, so a locked cache puts the id on the same pending list, and the
   * worker brings box 3 in line with what the row IS by then (`reindexPending`).
   */
  private deindexOne(id: string): void {
    if (this.toIndex !== null) return void this.toIndex.add(id);
    if (!this.indexHeld(id)) return;
    try {
      this.hardlyWaiting(() => deindexDoc(this.cache, id));
    } catch (err) {
      if (!isLocked(err)) throw err;
      this.deferIndex(id, errorCode(err));
      this.indexAgainSoon(id);
    }
  }

  /**
   * THE WORKER'S CATCH-UP OF DEFERRED INDEX WRITES (`indexOne`, `deindexOne`).
   * The list holds ids whose box 3 entry may be stale, not what to do with
   * them: each is brought in line with its row AS IT STANDS NOW. A live,
   * readable row is indexed (words, vector, neighbours); an archived or
   * superseded one is taken out of the word index (as `archive` would have); a
   * removed or vanished one just leaves. An id whose cache is still locked, or
   * whose index write fails, stays on the list for the next run and the rest go
   * on (`failed` counts them).
   */
  reindexPending(): { indexed: number; deindexed: number; failed: number; left: number } {
    this.assertWritable("reindexPending");
    return this.reindexThese(this.pendingIndexIds());
  }

  private reindexThese(pending: readonly string[]): { indexed: number; deindexed: number; failed: number; left: number } {
    if (pending.length === 0) return { indexed: 0, deindexed: 0, failed: 0, left: 0 };
    const done = new Map<string, string>();
    let indexed = 0;
    let deindexed = 0;
    let failed = 0;
    for (const id of pending) {
      try {
        const says = this.saysNow(id);
        const row = this.isDenied(id) ? undefined : this.row(id);
        if (row === undefined) {
          done.set(id, says);
          continue;
        }
        if (row.archived === 1 || row.superseded_by !== null) {
          deindexDoc(this.cache, id);
          done.set(id, says);
          deindexed += 1;
          continue;
        }
        let doc: ProseDoc;
        try {
          doc = this.readProse(id);
        } catch {
          done.set(id, says);
          continue;
        }
        this.indexOneNow(doc);
        done.set(id, says);
        indexed += 1;
      } catch {
        failed += 1;
      }
    }
    const left = this.unpendIndex(done);
    return { indexed, deindexed, failed, left };
  }

  private indexOneNow(doc: ProseDoc, sameWords = false): void {
    const text = indexText(doc);
    const vec = this.embed && !noVector(doc.type, doc.meta["role"]) ? this.embed(text) : null;
    if (vec === null) {
      // Its old vector was made of words it may no longer say (a sentence cut from it at night, by a process with no
      // embedder): gone, so that the backfill makes one of what it says now.
      this.cache.transaction(() => {
        indexDoc(this.cache, doc.id, text);
        if (sameWords) return;
        this.cache.run("DELETE FROM embeddings WHERE memory_id = ?", doc.id);
        forgetNeighbours(this.cache, doc.id);
      });
      return;
    }
    // The per-write check (re-review MAJOR A): a long-lived handle whose file
    // now names another identity writes the words and NOT the vector, leaving
    // the memory for the owning identity's backfill.
    const refused = indexDoc(this.cache, doc.id, text, vec);
    if (refused !== null) {
      this.emit("cache.vector.refused", doc.id, { site: "put", reason: refused });
      return;
    }
    // ITS NEIGHBOURS, NOW (v6, Lane 0 / scale review C1): the memories nearest
    // it as the store stands — all of them older than it — kept so the dream
    // reads them instead of scanning the table once per queued memory.
    // Decided by lane0-builder, 2026-10-10, lightly held; revisit after ~5 lived days. Why: one more scan per write (~1 ms now, ~12 ms at 10x) rather than threading ids through the gate's novelty read (`bridge.ts`), which runs before the memory has an id; the reuse can come with interference's slot check.
    try {
      if (this.rankable(vec.length, "neighbours")) {
        writeNeighbours(this.cache, doc.id, nearest(this.cache, vec, NEIGHBOURS_KEPT + 1));
      }
    } catch {
      /* box 3 is best-effort: the dream ranks it when it asks */
    }
  }
}

/**
 * What to TELL somebody whose directory holds pre-rows names — and, when it is
 * ambiguous, what not to tell them.
 *
 * Three cases, and the middle one is the finding this exists for (review A,
 * MAJOR-1). The PRE-FLOOR build's `Store` constructor — the one tagged
 * `floor/v5-last`, and what a stale worktree or an un-deployed checkout still
 * runs — mkdirs `prose/`, `versions/`, `tmp/`
 * and mints `operational.sqlite` BEFORE it reaches `assertLayout()`, so **one**
 * old-build SessionStart hook on a v6 store leaves every marker behind. That is
 * the rollback the cut-over plan actually calls for, and after it the new build
 * refuses its own store for ever while telling the owner it is "readable by
 * floor/v5-last" — the build that just stood down on the same directory. Both
 * builds dead, and nothing saying which four names to remove.
 *
 * **The discrimination is by LISTING, never by opening** — see
 * `preRowsLeftoversAreEmpty`. An old build's leftovers are EMPTY `prose/` and
 * `versions/`; a real v5 store's are not, and a directory that has both names
 * because somebody hand-copied a `counterparts.sqlite` into a v5 store is
 * holding every memory he has under `prose/`. "Remove those four" is the right
 * instruction for the first and a catastrophe for the second, so the sentence
 * asks before it says it. **Nothing here deletes anything**; the owner does.
 */
function preRowsRemedy(
  dir: string,
  found: readonly string[],
): { readableBy: string } | { alsoFound: string; remedy: string } {
  if (!existsSync(paths.operational(dir))) return { readableBy: PRE_ROWS_READABLE_BY };
  const leftovers = found.filter((n) => n !== DATABASE_FILE).join(", ");
  // MOVE ASIDE, NEVER REMOVE — and that is what makes the guess below safe to
  // get wrong (third review, NEW-MINOR-2). By LISTING alone an old build's
  // empty leftovers and a REAL v5 store whose `prose/` somebody moved out look
  // identical: both have an empty `prose/` and an `operational.sqlite`, and the
  // second one's database holds every memory's physics, bands, dates and the
  // permanent removal record. Telling him to delete it would destroy the store.
  // Telling him to move it into a folder of its own costs one `mv` and is
  // reversible whichever of the two it turns out to be.
  if (preRowsLeftoversAreEmpty(dir)) {
    return {
      alsoFound: DATABASE_FILE,
      remedy:
        `${DATABASE_FILE} is THIS build's store. Beside it are ${leftovers} (and possibly tmp/), ` +
        `which an older build leaves behind when it is pointed at a store like this one — its ` +
        `prose/ and versions/ are empty here. MOVE THOSE OUT of this directory into a folder of ` +
        `their own; do not delete them, and do not delete ${DATABASE_FILE}. This store then opens ` +
        `again with every memory in it. If you moved prose/ aside yourself, that operational.sqlite ` +
        `is your PRE-ROWS store and the words that go with it are wherever you put them — keep both, ` +
        `and open it with the build tagged ${PRE_ROWS_READABLE_BY}.`,
    };
  }
  return {
    alsoFound: DATABASE_FILE,
    remedy:
      `this directory holds TWO stores' names — a pre-rows store (${leftovers}, WITH FILES IN IT) ` +
      `and a ${DATABASE_FILE}. DELETE NEITHER. Move one of them out into a directory of its own and ` +
      `point at the one you mean; the pre-rows half is read by the build tagged ${PRE_ROWS_READABLE_BY}.`,
  };
}

export function newId(type: ProseType): string {
  return `${ID_PREFIX[type]}_${randomBytes(6).toString("hex")}`;
}

/**
 * The UTC calendar date an INSTANT falls on.
 *
 * This WAS the provenance clock's arithmetic, UTC by deliberate choice while
 * every other date in the codebase was UTC too (NOTES 2026-09-05). Since
 * docs/time.md (2026-09-25) a person's day is LOCAL and is `time.ts#localDate`
 * (a store: `store.today()`, `localDate(at, store.zone())`). What is left here
 * is the UTC reading, kept under its old name for the callers that mean UTC on
 * purpose — reading a pre-v7 row's `learned_on`, the tools under `tools/`, and
 * the dashboard's `todayUtc` — so none of them changes meaning silently.
 *
 * NOT `physics/clock.ts#dayKey`: that shifts by the BOUNDARY HOUR, a physics idea.
 */
export function dateOf(at: number): string {
  return utcDate(at);
}

/** The ambient UTC date (see `dateOf`). A store's person's day is `store.today()`. */
export function today(): string {
  return utcDate(Date.now());
}

function modelOrNull(model: string | undefined): string | null {
  return model !== undefined && isModelId(model) ? model : null;
}

/** An event date that cannot be read is a reminder that never comes up: refused
 *  by name. Returns the date as it will be STORED — trimmed (review N5). */
function assertEventDate(date: string, id: string): string {
  if (!isCalendarDate(date)) throw new StoreError("EVENT_DATE_INVALID", { id, date: String(date).slice(0, 64) });
  return date.trim();
}

/**
 * `link` / `linkMany`: an UPSERT, not `INSERT OR REPLACE` — a replace deletes
 * the row first and would reset `created_at` on every re-weighting (v7).
 */
const EDGE_UPSERT = `INSERT INTO edges (src, dst, weight, last_day, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?, ?)
  ON CONFLICT (src, dst) DO UPDATE SET
    weight = excluded.weight, last_day = excluded.last_day, updated_at = excluded.updated_at`;

/**
 * True when a data dir has already been initialized (used by adapters, not writes).
 *
 * A PRE-ROWS store counts, and has to: ~20 console commands gate on this before
 * they open anything, and a v5 store answering "false" would send every one of
 * them down the "there is no store here, run init" path — which is both wrong
 * and the one sentence that invites somebody to create a store on top of his
 * old one. Answering true sends them all to the named `STORE_PRE_ROWS` refusal
 * instead, which says what happened and which build still reads it.
 */
export function storeExists(dir: string = dataDir()): boolean {
  return existsSync(paths.operational(dir)) || preRowsMarkersIn(dir).length > 0;
}

/** The word index while a door is open (`Store#together`). `late`: what it would not take, and not for a lock; tried once more when the memory is saved, and a throw then is the caller's, as it is without a door. */
interface Indexing {
  hold: Hold | null;
  /** Another process had it, by that code: this door asks no second time. */
  busy: string | null;
  readonly touched: Set<string>;
  readonly late: Set<string>;
  /** Brought back by an undo inside it: indexed once it is committed, and never an error of the door (`reindexUndone`). */
  readonly undone: Set<string>;
}

