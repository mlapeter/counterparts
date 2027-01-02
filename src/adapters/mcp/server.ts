/**
 * The MCP server: messages in, tool results out, one brain underneath.
 *
 * **It composes, it does not re-wire** (CLAUDE.md, `counterpart.ts`'s header).
 * Every durable thing this file does goes through a `Counterpart` method —
 * `captureJot`, `submitJot`, `submitSessionEnd` — so the gate battery, the
 * engine-set authorship channel, the `updates:` resolution and the observer
 * stand-down all ride along without this adapter knowing they exist. The MCP
 * tools are therefore two more entrances on `claude-code/INTERFACE-GAPS.md`
 * §4's table, and they inherit its coverage rather than needing their own.
 *
 * **The three refusals that live HERE**, because no core module can know them:
 *
 *   1. **The bound session.** `session_end` is the return channel for ONE
 *      session's Stop ask (`claude-code/INTERFACE-GAPS.md` §7). `chapter` binds
 *      by the same rules, through the same one code path. A server
 *      launched for session A may not accept session B's dump, and a server
 *      bound to nothing may not accept a bare claim — "unbound" is a refusal,
 *      not a wildcard. A host that lets a model pick the session id it writes
 *      under has handed the model the ability to write into another session's
 *      day.
 *
 *      **The lazy bind, added 2026-09-04.** Measured on the live host: Claude
 *      Code registers an MCP server from a STATIC config (command, args, env),
 *      so `--session` never arrives and every dump for the whole run was
 *      refused `no-bound-session`. So a server launched without one may bind
 *      ONCE, from the model's claim, and only when the claim is CORROBORATED by
 *      host state the model cannot write: `adapters/sessions.ts`'s registry,
 *      written by the hooks, must hold that id, it must be live, and its scope
 *      must be this server's scope. The first valid claim binds for the
 *      process's lifetime; a second, different id is refused exactly as it
 *      always was. The explicit `--session` path is unchanged and still wins:
 *      a server told which session it is never consults the registry.
 *
 *      **Claude Desktop binds per call** (2026-09-30). One server there serves
 *      every chat, so a bind frozen for the process would file every chat under
 *      the first. A Desktop call binds the live Desktop session it names, or —
 *      naming none — the most recent one, and says so; its `wake` tool writes
 *      the registry record the hooks would have (`bindDesktopCall`, `wakeTool`).
 *      **And it serves Desktop's Code tab when named** (2026-10-01): a call
 *      naming a live session the HOOKS recorded (host `claude-code`) is served
 *      as that Claude Code session for that call only — its directory, its
 *      doors — because, measured, the Code tab's counterparts tools ARE this
 *      server's (`claudeCodeSessionNamed`).
 *   2. **Stand-down over the wire** (§5 G5, scar E7/§2.4). Under observer every
 *      tool that writes returns a result that SAYS it stood down, plus
 *      telemetry. A silent no-op would be indistinguishable from a broken
 *      server, which is the exact failure §2.4 records. `recall` reads there
 *      and leaves no trace (2026-12-31), and says that too (`observerRead`).
 *   3. **No yours/guest split** (removed 2026-10-21, Mike: "for 1, i agree,
 *      lets remove it"). Every session the server serves — a Claude Code
 *      session, a Desktop chat, the night run — is answered the same way;
 *      only the observer stance is different, and it is read-only.
 *
 * Telemetry is content-by-reference throughout: ids, counts, tiers, reasons.
 * No body text, no question text, no note text ever reaches an event.
 */
import { noteHanded } from "../../core/sync/note-handed.js";
import type { Who } from "../../core/sync/note-handed.js";
import { MCP_OVERSIZE_EVENT, MCP_PART_EVENT, MCP_RECALL_EVENT, MCP_WRITE_EVENT, boundedIds } from "../../core/counterpart.js";
import { closeHints, holdsHints, HOLDS_HINT_SHOWN_EVENT, mayCloseSubject, mayEndHolds, noteCloseHintsShown } from "../../core/close-hint.js";
import { SAME_DATED_HINT, SAME_DATED_SHOWN_EVENT, SAME_DATED_TUNABLES, dateHintNote, dateHints, noteDateHintShown } from "../../core/date-hint.js";
import type { OpenItemHead } from "../../core/close-hint.js";
import { CONTRADICTION_TUNABLES, HELD_HINT, NEIGHBOURS_HINT, SLOT_HINT, RETELL_SOURCE, THEY_SAID, contentWords, retellSettleStands, retoldNote, theirsBehindNote, slotExempt, theySaid } from "../../core/reconsolidation.js";
import type { AskFolders, Neighbour } from "../../core/reconsolidation.js";
import { addDays, daySpan, localClock, localDate, todayIn } from "../../core/time.js";
import { updatedDay } from "../../core/updated.js";
import type { Recurrence } from "../../core/time.js";
import { redactSecrets } from "../../core/encode/index.js";
import type { Counterpart, DepositResult, SentFacts } from "../../core/counterpart.js";
import { LAST_EXCHANGE_HANDLE, lastExchangeAnswer } from "../../core/handoff/last-exchange.js";
import { HANDOFFS_HERE_HANDLE } from "../../core/handoff/index.js";
import { COMING_UP_HANDLE, ELSEWHERE_HANDLE, HANDOFFS_HANDLE, forgetOwedItems } from "../../core/counterpart-wake-shape.js";
import { aheadSaid } from "../../core/counterpart-coming-up.js";
import type { Cue } from "../../core/counterpart-wake-shape.js";
import { placeWords } from "../../core/handoff/last-here.js";
import { loadGateState } from "../../core/recall/index.js";
import type { SemanticSource } from "../../core/recall/index.js";
import { notCurrent, requestsOf } from "../../core/recall/standing.js";
import { AUTHOR_DIMENSIONS } from "../../core/remember/index.js";
import { earlierHandoffOf, CACHE_SCHEMA_VERSION, CORE_ABOUT_MARKS, PLAN_STATUSES, SCHEMA_VERSION, StoreError, paths, schemaAhead, statusOf } from "../../core/store/index.js";
import type { AboutMark, DreamRow, FeelingInput, MemoryRow, TraitInput } from "../../core/store/index.js";
import { isLocked } from "../../core/store/db.js";
import type { Band, Kind } from "../../core/types.js";
import { UNBOUND_SESSION, isKnownSession } from "../../core/types.js";
import { recordHandleResolution } from "../expansions.js";
import {
  NO_FOLDER_SETTINGS,
  foldersFenced,
  canonicalScopePath,
  foldersOn,
  lookupScope,
  nightHeldWords,
  readScopes,
  ownEntry,
  resumeTarget,
  scopeCommand,
  scopeCommandContext,
  setScope,
  shortPath,
  stanceOfMode,
  writeScopes,
} from "../scopes.js";
import type { ScopeCommandContext, ScopeMode, ScopeRegistry, ScopeVerdict } from "../scopes.js";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, sep } from "node:path";

import { NONESSENTIAL_TRAFFIC_ENV, UPDATE_CHECK_ENV, UPDATE_OFF_KEY, askedOff, updateSwitch } from "../update-check.js";
import type { UpdateSwitch } from "../update-check.js";
import { CHATGPT_HOST, CLAUDE_AI_HOST, CODEX_HOST, CODEX_HOST_NAME, CODE_TAB_ENTRYPOINT, DEFAULT_HOST, DESKTOP_HOST, LOCAL_APP_HOST, chatScopeOf, claudeCodeEnvMarker, hostOfClient, isChatHost, isPseudoScope, isReaderHost, neverClaudeCode, NO_NIGHT_CHAIN_SEEN_KEY, readsText, remoteAiOf, runsNoNightChain, wordingFor } from "../hosts.js";
import { READER_FEELINGS_META_KEY, READER_SAID_BY_META_KEY, READER_US_META_KEY, isCounterpartIdentityRow, readerLabel, writesReaderSelf, writesReaderUs } from "../../core/reader-note.js";
import type { ReaderSelf } from "../../core/reader-note.js";
import { PLUGIN_ROOT_ENV, recordedForThisCopy } from "../plugin.js";
import type { InstallRoute } from "../plugin.js";
import { sidebarBeside, versionCore } from "../host-wiring.js";
import { coreNewer, newerStoreRemedy } from "../update-words.js";
import type { NewerStoreInput } from "../update-words.js";
import {
  FROM_ONBOARDING,
  MEET_SAME_ANSWER_WINDOW_MS,
  MEET_STEPS,
  MEET_NO_ANSWER,
  STYLE_CHOICES,
  addressMemory,
  answerIds,
  answerText,
  beginServerMade,
  meetAlreadyKept,
  newMemoryLine,
  nameAnswerText,
  sameAnswerKept,
  finishText,
  isAnswerStep,
  meetState,
  meetStepOf,
  meetingHold,
  meetingInstructions,
  noteActive,
  noteOffered,
  repeatOffer,
  onboardingView,
  recordAnswer,
  recordState,
  recordStyle,
  recordWhere,
  styleMemories,
  lastOffer,
} from "../../core/onboarding.js";
import type { AnswerStep, MeetStep, RetiredAnswerStep, StyleChoice } from "../../core/onboarding.js";
import type { RefusalPlace } from "../hosts.js";
import { CLAUDE_CODE_BUDGET_BYTES, TUNABLES as ADAPTER_TUNABLES } from "../config.js";
import type { AdapterConfig, WriterTier } from "../config.js";
import { Lifecycle, plainContextLine } from "../lifecycle.js";
import type { SessionInput } from "../lifecycle.js";
import { ONE_TAG_LINE, tagLead } from "../store-id.js";
import { NOTHING_CLOSED, memoryClosedTo, memoryFolder } from "../../core/dream/slices.js";
import { projectFolder, projectFolders } from "../../core/self/work.js";
import { mayBeDoneOf } from "../../core/open-close.js";
import { NIGHT_CHILD_ENV, NIGHT_RUN_ENV, WORKER_RUNNER_PATH } from "../spawn.js";
import type { Spawner } from "../spawn.js";
import {
  NIGHT_RUNNER_PREFIX,
  SERVER_HEARTBEAT_MS,
  CHAT_BINDS_KEY,
  SESSION_PRUNE_MS,
  SESSION_TTL_MS,
  DESKTOP_WAKE_KEY,
  canonicalScope,
  forgetServerLaunch,
  hostOf,
  installedBuild,
  installedVersion,
  isLive,
  isSessionId,
  latestLiveSession,
  listSessions,
  NON_INTERACTIVE_ENTRYPOINTS,
  manifestVersionOnDisk,
  readSession,
  reflectorDone,
  sessionOfHost,
  recordServerLaunch,
  refreshServerLaunch,
  sameScope,
  serverIsNewer,
  touchDesktopSession,
  versionNewer,
} from "../sessions.js";
import type { ServerRecord, SessionRecord } from "../sessions.js";
import { appName, recordWrote, wroteOf } from "./wrote.js";
import type { CounterpartEvent } from "../../core/counterpart-types.js";
import {
  JOURNAL_GLOSS,
  RECALL_BODY_CHARS,
  RECALL_MAX_IDS,
  RECALL_ID_RESULT_CHARS,
  boundById,
  creditTargetOf,
  deliberateRecall,
  embedQuestion,
} from "./deliberate.js";
import type { DeliberateResult } from "./deliberate.js";
import {
  LAST_NIGHT_WIRE_CHARS,
  NIGHTS_GLOSS,
  asksAboutDreams,
  dreamPassages,
  dreamCandidates,
  dreamlessQuestion,
  isLastNightHandle,
  nightsForQuestion,
  readLastNight,
  TOUCHING_WHYS,
  withDreamLines,
} from "./nights.js";
import type { DreamReadable, QuestionNightWhy } from "./nights.js";
import { noteDreamRecalled } from "../../core/dream/recalled.js";
import { cosine } from "../../core/physics/index.js";
import type { DreamTouch } from "../../core/dream/recalled.js";
import { claudeAiWakeText, cutToFit, fitClaudeAiWake, hookBytes, leftOffWords, sameYouLine } from "./chat-wake.js";
import type { ClaudeAiWakeParts, HookWakeFit } from "./chat-wake.js";

/** Why a dream rode beside a question's answer, as the result says it. */
const QUESTION_NIGHT_WHY: Readonly<Record<QuestionNightWhy, string>> = {
  "reflection-shown": "the answer shows the reflection that followed this dream",
  words: "this dream's title or journal shares words with the question",
  meaning: "this dream was about what the question asks (by meaning)",
  "asked-when": "the question asks when it last dreamed; this is the newest",
  "names-dreams": "the question asks about dreams; this is the newest",
};
import type { NightSummary } from "./nights.js";
import { factsRecall, renderFactsShown } from "./facts.js";
import { meaningRecall, renderMeaning } from "./meaning.js";
import {
  ERROR_CODES,
  failure,
  negotiateVersion,
  success,
} from "./protocol.js";
import type { Id, Request, Response } from "./protocol.js";
import { AliasMap, TOOL_RESULT_CEILING, clipWire, lineOf, noteLookups, readIndex, wireChars } from "../../core/fit/index.js";
import type { FitIndex, FitMechanism } from "../../core/fit/index.js";

/** Recall's keys a night run's short ids may stand in (2026-10-23). */
/**
 * THE NIGHT'S PHASES A NAMELESS CALL ON THE REMOTE DOOR FILES UNDER TODAY'S CLAIM (`nightClaimSession`): the run's
 * own, and the answers to the night line (decline, setting). Not `undo` (the owner's, any day) or `tags` (Claude
 * Code's tagging child's).
 */
const NIGHT_CLAIM_DREAM_PHASES: ReadonlySet<string> = new Set(["launch", "begin", "part", "propose", "journal", "writer", "decline", "setting"]);
const NIGHT_CLAIM_REFLECT_PHASES: ReadonlySet<string> = new Set(["launch", "begin", "part", "finish", "settle", "told", "close", "reopen", "join"]);

/** Does a call name its session? */
const namesSession = (args: Record<string, unknown> | undefined): boolean => typeof args?.["session"] === "string" && args["session"].length > 0;

const RECALL_ID_KEYS: ReadonlySet<string> = new Set(["ids", "handle"]);

/** How many items the `still open` handle gives a page (2026-10-25). CAL. */
export const STILL_OPEN_PAGE = 20;

/** What `updated` on an open or state item means, said once in a handle's note (P8 §4). */
const UPDATED_NOTE = "updated: the day it was last written, not a check that it still holds.";

/** The refusal where the setting's file can't be read and its person can't open it (`hosts.ts#scopeShowsRegistry`): no path, no console command. */
const SETTING_UNREADABLE = "The memory setting could not be read, so nothing was changed. The person can't repair it from here: tell them to write to the people who run this server.";

/** What `unconfirmed` on a dated item means, said once in a handle's note (hosted, `comingUpAhead`). */
const UNCONFIRMED_NOTE = " unconfirmed: the owner hasn't confirmed it.";

/**
 * The facts questions that ask for the list itself (2026-10-25, the O1
 * builder): on the owner's 10-25 snapshot these matched none of 156 open
 * threads by content, so they are answered by the `still open` handle. Exact
 * after case, punctuation and spacing are folded: a question about a thing
 * ("is the seed order still open?") is a question, not this.
 */
const STILL_OPEN_QUESTIONS: ReadonlySet<string> = new Set([
  "still open",
  "whats still open",
  "what is still open",
  "what remains open",
  "whats open",
  "what is open",
  "open threads",
  "my open threads",
  "the open threads",
  "what are the open threads",
  "what are my open threads",
  "list open threads",
  "list the open threads",
  "which threads are open",
  "which threads are still open",
  "what threads are still open",
  "what is still unresolved",
  "whats still unresolved",
]);

/**
 * WHAT A CODEX CLIENT IS TOLD AT `initialize` (CX2, 2026-11-09): under 512
 * characters, self-contained — Codex keeps the first 512 of a server's
 * instructions (CX1 §1).
 */
export const CODEX_INSTRUCTIONS =
  "Counterparts: the shared memory of this person's counterpart, the AI they work with in Claude. You read it from Codex as yourself, not as the counterpart: in these tools \"me\" means the counterpart, so write memories in your own voice; about: me keeps a note about you, about: us one about you and the person. The self page, dream, reflect and meet are the counterpart's and refuse here. Codex's hooks bring the wake and recall; when asked at the end, call session_end and chapter with the session id given.";

/** True when a facts question asks for exactly the list of what is still open. */
export function asksStillOpen(question: string): boolean {
  const folded = question.toLowerCase().replace(/[’']/g, "").replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
  return STILL_OPEN_QUESTIONS.has(folded);
}
import { limitsSharing } from "../../core/excerpt.js";
import { AWAY_LINE, CONDITION_LINE, conditionOf, listedAs } from "../../core/said-line.js";
import { BOOTSTRAP, BRIEFING_KEY, markWakeBehind, openCarry, openSettlesCounts, STILL_OPEN_HANDLE, WAKE_BUILD_KEY, wakeShown } from "../../core/self/index.js";
import { chaseSidebarStatus } from "../sidebar-chase.js";
import type { PageWriterMode } from "../../core/self/index.js";
import { forChatGpt } from "./chatgpt-results.js";
import { canonicalToolName, toolDefinitions, toolSpec, withCards, withoutCardWords } from "./tools.js";
import type { ToolSpec } from "./tools.js";
import { CHECK_LOG_LINE, transcriptsAsk, transcriptsRecall, withTranscripts } from "./transcripts.js";
import type { TranscriptsOption } from "./transcripts.js";
import { smallHint, withWriterTier } from "./writer-tier.js";
import { MANUAL_HANDLE, MANUAL_PATH, findSection, installedManual, manualAsk, manualIndexText } from "./manual.js";
import type { StillSaid } from "../../core/other-words.js";
import { remindersGoing, SHARED_WORDS, stillSaid } from "../../core/other-words.js";
import { signInLost, syncStopped } from "../sync/state.js";
import { AGAIN_WORDS, ERASED_ONCE_ONLINE, backHereWords, deleteNews, undidWords, undoWaitsWords } from "../../core/sync/deletes.js";
import { noteFolder } from "../sync/folders.js";
import { DELETED_HANDLE, deletesThatWait, heldList, heldWakeLine, holdForRemoval, likeList, releaseHold, removalRefusal, withItsHandoffWords } from "../../core/removal-hold.js";
import { mentionCount, mentionPlaces, mentionWords, pendingKeys, shownBody, undoMentionWords } from "../../core/self/mentions.js";
import { titleCutWords } from "../../core/self/deleted-titles.js";
import { SET_DOWN_HANDLE, lineOnPage, noteAskedOffOpened, preparePage, readSetDowns } from "../../core/self/set-down.js";
import { nominateStory } from "../../core/self/stories.js";
import { COMING_UP_AHEAD, SET_DOWN_LIMITS } from "../../core/self/tunables.js";
import { REMOVAL_HOLD_MS } from "../../core/store/index.js";
import type { ManualAsk } from "./manual.js";
import { writeUpDoor } from "./write-up.js";
import type { ToolName } from "./tools.js";
import { scriptArgs } from "../runtime.js";
import {
  conditionNote,
  SERVER_NAME,
  SERVER_VERSION,
  START_PROMPT,
  startPromptFor,
  desktopWriteUpAsk,
  STORE_BUSY_REFUSAL,
  threwDetail,
  schemaUnreadableRefusal,
  newerStoreRefusal,
  cacheAheadRefusal,
  uninstallRouteWords,
  memoryHomeWords,
  OBSERVER_READ_NOTE,
  RECALL_MODE_DEFAULTED,
  RECALL_MODE_WORDS,
  STILL_DATED_HINT,
  MAY_CLOSE_HINT,
  MAY_NO_LONGER_HOLD_HINT,
  mayCloseAskedNote,
  ANSWERS_HINT,
  STILL_DATED_SHOWN,
  TITLE_ASKED_NOTE,
  WHICH_CONVERSATION,
  WHOSE_NIGHT,
  chatWordsFor,
  localAppDreamLine,
  LOCAL_APP_NO_BRIEFING,
  localAppUninstallWords,
  LOCAL_APP_NO_FOLDER,
  localAppTurnBackOn,
  claudeAiInstructions,
  PROVIDER_NOTE,
  SHOWN_BEFORE_NOTE,
  copiesNote, stillSaidAsk, deletedNote,
  claudeAiNightLine,
  withoutNightSession,
  NO_CHAIN_NIGHT_LINE,
  CHAT_FEELINGS_LINE,
} from "./server-words.js";
import { resolveScope, GIVEN_BY_DELETE_KEY, SEEN_SESSIONS, EVENT_RING } from "./server-options.js";
import type {
  ScopeSource,
  QuestionEmbedder,
  McpEvent,
  SchemaVerdict,
  McpServerOptions,
  ToolResult,
} from "./server-options.js";
import {
  readDimensions,
  readWriteFacts,
  doneDateAsOccurred,
  readRelayedFrom,
  readTags,
  relayDiffers,
  removedOf,
  reminderEcho,
  quietedEcho,
  saidByUnread,
  ownPlumbingEcho,
  titleEcho,
  undatedReminderWarning,
  factsEcho,
  tagsEcho,
  broughtBackEcho,
  readPeople,
  peopleEcho,
  cardEcho,
  threadOf,
  holdsEcho,
  addressBlocked,
  resolvedIdOf,
} from "./server-args.js";
import type { RecallRowFields, ReminderRead } from "./server-args.js";
import {
  WriteNotes,
  dropDimensions,
  factsDropped,
  isHow,
  isKind,
  meaningPlacer,
  normalizeMemoryFields,
  LEVEL_HINT,
  NOW_LEVEL_HINT,
  atOrdinary,
  noneEndedEcho,
  noneEndsOf,
  readNoneWords,
  readAboutLoose,
  readFeelingsLoose,
  readReminderLoose,
  readTraitsLoose,
} from "./server-args.js";
import type { NormalizeContext } from "./server-args.js";
import * as sessionEndPart from "./server-session-end.js";
import * as selfTools from "./server-self-tools.js";
import { isCardFact } from "../../core/store/card-fact.js";
import { placeTaken } from "../../core/dream/cards.js";

// What moved to the server-*.ts parts, re-exported so every import of this file still resolves.
export {
  SERVER_NAME,
  SERVER_VERSION,
  staleServerRefusal,
  STALE_SERVER_REFUSAL,
  newerStoreRefusal,
  cacheAheadRefusal,
  schemaUnreadableRefusal,
  SCHEMA_UNREADABLE_REFUSAL,
  STORE_BUSY_REFUSAL,
  DESKTOP_INSTRUCTIONS,
  START_PROMPT,
  DESKTOP_DREAM_NOTE,
  uninstallRouteWords,
  memoryHomeWords,
  desktopBindNote,
  NO_DESKTOP_SESSION,
  desktopWriteUpAsk,
  dreamHow,
  RECALL_MODE_DEFAULTED,
  RECALL_MODE_WORDS,
} from "./server-words.js";
export { hostScope, resolveScope, SEEN_SESSIONS } from "./server-options.js";
export type {
  McpEvent,
  McpServerOptions,
  QuestionEmbedder,
  ToolResult,
  ScopeSource,
} from "./server-options.js";

/**
 * Is a stamp read off the disk AHEAD of the code? Only a plain integer above it
 * is. Absent, behind, or not a number all read as "not ahead" — today's
 * behaviour, in which an older store is the hooks' to migrate. ONE definition,
 * the store's (`core/store/cache.ts#schemaAhead`, #190), re-exported here for
 * this module's readers.
 */
export { schemaAhead } from "../../core/store/index.js";

/** How lately a delete counts as "just now" to an undo with no id, in a conversation this server can't tell saw it (`deletedSince`). */
const JUST_DELETED_MS = 15 * 60_000;

export class McpServer {
  readonly counterpart: Counterpart;
  /** The session the HOST named at launch, if it could. Never changes. */
  readonly launchedSession: string | null;
  /** The place this server files under. Fixed at construction — except that a
   *  Claude Desktop client turns it into `claude-desktop:` at `initialize`.
   *  The SERVER's place: a Code-tab call served as a Claude Code session reads
   *  `scope` as that session's directory for the call (`callAs`), never this. */
  private placeScope: string;
  scopeSource: ScopeSource;
  /** The store's own observer bit (observer-mode G3, read-only at the store seam): set at open, never lifted. */
  private readonly storeObserver: boolean;
  /**
   * THE LAUNCH DIRECTORY'S `observer` ENTRY, when the launch could not tell
   * whether Claude Code started it (review of #294, finding 2; `bin/serve.ts`).
   * Applied here, per call, to every client but Claude Desktop's — whose place
   * is `claude-desktop:`, never the directory the app started it in.
   */
  private readonly launchObserver: boolean;
  /** This call's Desktop observer verdict, read once per call; null outside one. */
  private callObserver: boolean | null = null;
  /** The host this server serves, for its words about the host (`hosts.ts`).
   *  Set at construction, and by a Claude Desktop client at `initialize`. */
  host: string;
  /** The sessions this server's own `wake` started (`bindDesktopCall`, another local app). */
  private readonly woken = new Set<string>();
  /** The `clientInfo.name` the client sent at `initialize`, or null. */
  clientName: string | null = null;
  /** The `clientInfo.version` it sent beside it, or null (the claude.ai trial's call log reads both). */
  clientVersion: string | null = null;
  /**
   * THIS CALL'S CLIENT, as the door that carried it knows it (GW1, 2026-12-05): the hosted door's one
   * server per store serves every connection, so `clientName` is whichever initialized last. Undefined
   * when the door doesn't say (stdio, the local door, a connection it never saw initialize), and then
   * `clientName` stands in. Set for one `handle`; calls on one server run one at a time.
   */
  private callClient: string | null | undefined = undefined;
  private readonly wrote: NonNullable<ReturnType<typeof wroteOf>>[] = [];
  /** The field this call's result sends once (`resultOnce`), cut at the end of `call`; null: none. */
  private onceField: string | null = null;
  /** This call carried a connection id the door doesn't know (GW1 review: after a deploy): no night line, no claim. */
  private callUnknownConnection = false;
  /** This call's AI as the door knows it for sure (GAUNTLET-R1, `McpCallContext.host`); set for one `handle`. */
  private callHost: string | undefined = undefined;
  /** The claude.ai trial's canary, said in `instructions` only (`McpServerOptions.canary`). */
  private readonly canary: string | undefined;

  private readonly embedderGiven: QuestionEmbedder | null;
  private readonly registryDir: string;
  private readonly scopesFile: string | null;
  /** P8 lane S: the entry point's transcript wiring (Claude Code launches only); null: none. */
  private readonly transcripts: TranscriptsOption | null;
  /** The writer tier the install declared (P2, `writer-tier.ts`); `standard` when none. */
  private readonly writerTier: WriterTier;
  private readonly scopeCommandCtx: ScopeCommandContext | undefined;
  private readonly install: InstallRoute;
  private readonly sessionTtlMs: number;
  /** `McpServerOptions.keepsWakeFresh`. */
  private readonly keepsWakeFresh: boolean;
  private readonly resultCeilingChars: number;
  private readonly onEvent: ((e: McpEvent) => void) | undefined;
  private readonly afterCall: ((tool: string) => void) | undefined;
  private readonly nowFn: () => number;
  private readonly ring: McpEvent[] = [];
  /**
   * WHAT EACH SESSION WAS SHOWN through this server (2026-10-02, lane B): the
   * memories `recall` DELIVERED (not the ids left waiting) and the neighbours
   * a write showed. With the ambient recall's record for the session, it is
   * what `remember`'s `feelingsNow` may feel again. KEYED BY SESSION (review of
   * #316): Desktop's one server serves many sessions, and a Claude Code
   * process starts a new session on /clear. In memory only, the newest
   * `SEEN_SESSIONS` sessions.
   */
  private readonly seenBySession = new Map<string, Set<string>>();
  private initialized = false;
  /** The lazy bind's result: null until a claim is corroborated, then frozen. */
  private lazySession: string | null = null;
  /** This server's launch record as fixed at launch — written or not, by the
   *  scope setting — and the heartbeat that keeps it believed
   *  (`sessions.ts#SERVER_STALE_MS`). */
  private identity: ServerRecord | null = null;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  /** True while the scope setting says this directory is off: no record. */
  private launchOff = false;
  /** Set by the write guard when it refused a write in the current call. */
  private writeTripped: SchemaVerdict | null = null;
  /** The part this call handed, written after the net (`writePart`). */
  private partHanded: { mechanism: FitMechanism; ref: string; part: number; of: number } | null = null;
  /**
   * CLAUDE DESKTOP'S BINDING IS PER CALL (2026-09-30). One server serves every
   * Desktop chat, so the lazy bind — once, for the life of the process — would
   * file every chat under the first one's session. Instead each call binds
   * afresh (`bindDesktopCall`): the id it names, else the most recent live
   * Desktop session. Calls arrive one at a time over stdio, so one slot is
   * enough; it is cleared when the call ends.
   */
  private callSession: string | null = null;
  private callBoundBy: "named" | "most-recent" | "night-claim" | null = null;
  private callRefusal: { reason: string; detail: string } | null = null;
  /**
   * DESKTOP'S CODE TAB, SERVED AS ITSELF (2026-10-01). Measured: a Code-tab
   * session's `mcp__counterparts__*` tools are THIS server's (Desktop's, same
   * name, shadowing the session's own). A Desktop call that names a live
   * session the hooks recorded — host `claude-code` — is served as that
   * session: `session` and `scope` read from here for the call, and nothing
   * Desktop-only (bind note, pacer, ask) touches it. Set at the top of `call`,
   * cleared in its `finally`: never sticky, so the next chat's call cannot
   * inherit it.
   */
  private callAs: { session: string; scope: string } | null = null;
  private readonly lifecycleOpts: NonNullable<McpServerOptions["lifecycle"]>;
  private lifecycleInst: Lifecycle | null = null;
  private readonly wakeNotice: ((opts: { night: boolean }) => string | null) | undefined;
  private readonly removalOpts: NonNullable<McpServerOptions["removal"]>;
  private readonly nights: NonNullable<McpServerOptions["nights"]>;
  /** The account's log, when this host holds it (`McpServerOptions.syncLog`); `dream` claims its night there. */
  readonly syncLog: McpServerOptions["syncLog"] | null;
  private readonly manifestVersion: () => string | null;
  private readonly pluginVersion: () => string | null;
  private readonly env: Readonly<Record<string, string | undefined>>;

  constructor(opts: McpServerOptions) {
    this.counterpart = opts.counterpart;
    this.counterpart.self.nightRun = ((opts.env ?? process.env)[NIGHT_RUN_ENV] ?? "").trim() || null;
    this.launchedSession =
      opts.session !== undefined && opts.session.length > 0 ? opts.session : null;
    this.handedEarly = this.launchedSession === null ? new Set() : undefined;
    const scope = resolveScope(opts.scope, opts.counterpart.store.dir);
    this.placeScope = scope.scope;
    this.scopeSource = scope.source;
    this.registryDir = opts.registryDir ?? opts.counterpart.store.dir;
    this.scopesFile =
      opts.scopesFile !== undefined && opts.scopesFile.length > 0 ? opts.scopesFile : null;
    this.scopeCommandCtx = opts.scopeCommand;
    this.install = opts.install ?? "either";
    this.sessionTtlMs = opts.sessionTtlMs ?? SESSION_TTL_MS;
    this.keepsWakeFresh = opts.keepsWakeFresh === true;
    this.resultCeilingChars = opts.resultCeilingChars ?? TOOL_RESULT_CEILING.CHARS;
    this.host = opts.host ?? DEFAULT_HOST;
    this.transcripts = opts.transcripts ?? null;
    this.writerTier = opts.writerTier === "small" ? "small" : "standard";
    this.lifecycleOpts = opts.lifecycle ?? {};
    this.wakeNotice = opts.wakeNotice;
    this.removalOpts = opts.removal ?? {};
    this.nights = opts.nights ?? "first-chat";
    this.syncLog = opts.syncLog ?? null;
    this.manifestVersion = opts.manifestVersion ?? manifestVersionOnDisk;
    this.env = opts.env ?? process.env;
    this.pluginVersion =
      opts.pluginVersion ??
      (() => recordedForThisCopy({ home: homedir(), env: { ...this.env }, cwd: this.env["CLAUDE_PROJECT_DIR"] ?? null }));
    // A server TOLD it serves Desktop takes Desktop's place from the start; the
    // one a Desktop client reveals itself to takes it at `initialize`. A server
    // told it serves claude.ai (`adapters/remote/`) takes `claude-ai:` the same way.
    const chatPlace = chatScopeOf(this.host);
    if (chatPlace !== null && opts.scope === undefined) {
      this.scope = chatPlace;
      this.scopeSource = "host";
    }
    this.canary = opts.canary;
    this.storeObserver = opts.counterpart.observer;
    this.launchObserver = opts.launchObserver === true;
    this.embedderGiven = opts.embedder ?? null;
    this.onEvent = opts.onEvent;
    this.afterCall = opts.afterCall;
    this.nowFn = opts.now ?? ((): number => Date.now());
    // LAST in the constructor — `emit` needs `nowFn`. A scope nobody chose is
    // the bug this run measured, so which default won is on the record from the
    // first event rather than inferable only from the memories it stamped.
    this.emit("mcp.scope", undefined, {
      scope: this.scope,
      source: this.scopeSource,
      boundSession: this.launchedSession !== null,
    });
    // THE SAME CHECK AT EVERY WRITE (#187 re-review, N5): a tool checks the
    // stamps on entry, but a deposit can `await` — the embedder, at write time,
    // once per `session_end` entry — before it writes, and a migration can land
    // in that wait. The store asks this before each write it makes for this
    // server, and a stale stamp refuses the write (and so the call) there.
    this.counterpart.store.guardWrites((site) => this.writeGuard(site));
    // A host that names no settings file has no folder settings; one it can't read holds memories back.
    this.counterpart.store.fenceWith(this.scopesFile === null ? NO_FOLDER_SETTINGS : foldersFenced(this.scopesFile));
  }

  /** This call's folder by its git address (sync, `adapters/sync/folders.ts`), for a host with no session hook to look. Once a folder; nothing with sync off. */
  private noteProject(): void {
    try {
      if (this.observer || this.projectsNoted.has(this.scope) || this.counterpart.store.syncRead((t) => t.on()) !== true) return;
      noteFolder(this.counterpart.store, this.scope);
      this.projectsNoted.add(this.scope);
    } catch {
      /* the call goes on; what needed the address is read again at the next send */
    }
  }
  private readonly projectsNoted = new Set<string>();

  /** The place a call files under: the Claude Code session's directory for a
   *  Code-tab call this Desktop server serves as that session (`callAs`), else
   *  this server's own place. */
  get scope(): string {
    return this.callAs?.scope ?? this.placeScope;
  }

  set scope(value: string) {
    this.placeScope = value;
  }

  /** The session this server may deposit under: the host's, else the bound
   *  claim — which, for Claude Desktop, is this call's: the Claude Code session
   *  it names (`callAs`), or the Desktop session `bindDesktopCall` bound. */
  get session(): string | null {
    return this.launchedSession ?? (this.desktop ? (this.callAs?.session ?? this.callSession) : this.lazySession);
  }

  /**
   * WHOSE WORDS a result says about the PLACE (scope off / paused / on): a
   * Code-tab call served as a Claude Code session is in a directory, and
   * speaks Claude Code's. How to load a newer build stays this process's
   * host's (`this.host`): the process holding the old build is Desktop's.
   * The dreaming words read it too (review of #650): the `setting` result and
   * the dream and reflect launch `how` are the served session's host's.
   */
  private get placeHost(): string {
    return this.callAs !== null ? DEFAULT_HOST : this.host;
  }

  /**
   * IS THE BOUND SESSION A WRITE-UP RUNNER (2026-10-01)? Its id carries the
   * nightly runner's prefix, or its own record carries a grant
   * (`sessions.ts#SessionRecord.mayWriteUp`, written only by a launcher). A
   * claim in the call's `session` argument is read the same way, so an unbound
   * server is not a way round it. Never throws.
   */
  private isWriteUpRunner(claimed?: unknown): boolean {
    const ids = [this.session, typeof claimed === "string" ? claimed : null].filter((x): x is string => x !== null && x.length > 0);
    for (const id of ids) {
      if (id.startsWith(NIGHT_RUNNER_PREFIX)) return true;
      try {
        if ((readSession(this.registryDir, id)?.mayWriteUp?.length ?? 0) > 0) return true;
      } catch {
        /* an unreadable record grants nothing */
      }
    }
    return false;
  }

  /**
   * ONE PREDICATE (observer-mode G1): the store's bit, always. Beside it, for
   * Claude Desktop, what `scopes.json` says about `claude-desktop:` NOW — read
   * per call, as `off` and `paused` are, so the `scope` tool's `observer` takes
   * effect at once (review of #294, finding 2); for every other client, the
   * launch directory's `observer` when the launch deferred it here.
   */
  get observer(): boolean {
    if (this.storeObserver) return true;
    if (this.desktop) return this.callObserver ?? stanceOfMode(this.scopeVerdict().mode) === "observer";
    return this.launchObserver;
  }

  /** An instrument opens no sockets, whatever the host handed it (scar E7). */
  private get embedder(): QuestionEmbedder | null {
    return this.observer ? null : this.embedderGiven;
  }

  /**
   * Is this server talking to a HOOKLESS CHAT HOST — Claude Desktop's chat (or
   * Cowork), claude.ai over the web (2026-10-26), or another local app
   * (2026-12-26)? Everything this name gates (`wake`, per-call binding, the
   * write-up ask on a result) is the same for all; where they differ (the Code tab, the words) the code reads `host`.
   */
  get desktop(): boolean {
    return isChatHost(this.host);
  }

  /** The `instructions` a chat host's `initialize` carries. */
  private chatInstructions(): string {
    return this.host === CLAUDE_AI_HOST ? claudeAiInstructions(this.canary) : chatWordsFor(this.host).instructions;
  }

  /**
   * A CLAUDE DESKTOP CLIENT, OR ANOTHER LOCAL APP, HAS SAID WHO IT IS (at
   * `initialize`): this server now serves it. Desktop's place is
   * `claude-desktop:`, whatever directory the app started the process in, and its launch record says so (it was written
   * at launch under that directory, before anyone had spoken); another local app has none, and stays in its folder. A launch that
   * declared `--scope` keeps it: somebody named the place on purpose.
   */
  private becomeChatHost(host: string, client: string): void {
    const wasChat = this.desktop;
    this.host = host;
    const place = chatScopeOf(host);
    if (place !== null && this.scopeSource !== "flag" && this.placeScope !== place) {
      this.placeScope = place;
      this.scopeSource = "host";
      const identity = this.identity;
      if (identity !== null) {
        forgetServerLaunch(this.registryDir, identity.pid);
        this.identity = { ...identity, scope: place };
        this.beat(true);
      }
    }
    if (!wasChat) this.emit("mcp.host", undefined, { host: this.host, client, scope: this.scope });
  }

  events(name?: string): McpEvent[] {
    return this.ring.filter((e) => name === undefined || e.name === name).map((e) => ({ ...e }));
  }

  // ── the wire ───────────────────────────────────────────────────────────────

  /**
   * One request in, one response out — or `null` for a notification, which is
   * answered with nothing at all.
   */
  async handle(request: Request, context: { readonly client?: string | null; readonly unknownConnection?: boolean; readonly host?: string } = {}): Promise<Response | null> {
    this.callClient = context.client;
    this.callUnknownConnection = context.unknownConnection === true;
    this.callHost = typeof context.host === "string" && context.host.length > 0 ? context.host : undefined;
    try {
      return await this.handleRequest(request);
    } finally {
      this.callClient = undefined;
      this.callUnknownConnection = false;
      this.callHost = undefined;
    }
  }

  /**
   * THE HOST WAKE NAMES (GAUNTLET-R1, 2026-12-19): this server's host, except on the remote door, where one
   * `claude-ai` server serves every AI on the account: there, the AI this call came from (`hosts.ts#remoteAiOf`).
   * The door's word first (the sign-in's client), then this call's own connection's client name; never
   * `clientName`, which is whoever initialized last (`resultOnce` keeps the same rule).
   */
  private wokenHost(): string {
    if (this.host !== CLAUDE_AI_HOST) return this.host;
    return remoteAiOf(this.callHost, this.callUnknownConnection ? null : this.callClient) ?? this.host;
  }

  private async handleRequest(request: Request): Promise<Response | null> {
    const id = request.id;
    const params = request.params ?? {};

    switch (request.method) {
      case "initialize": {
        if (id === undefined) return null;
        this.initialized = true;
        const version = negotiateVersion(params["protocolVersion"]);
        // WHO IS ASKING (2026-09-30): the client's own name is the one signal
        // that tells Claude Desktop's chat from Claude Code — including Claude
        // Code running in Desktop's Code tab off the very same config entry.
        const clientInfo = params["clientInfo"];
        const clientName =
          clientInfo !== null && typeof clientInfo === "object" && !Array.isArray(clientInfo)
            ? (clientInfo as Record<string, unknown>)["name"]
            : undefined;
        this.clientName = typeof clientName === "string" ? clientName.slice(0, 128) : null;
        const clientVersion =
          clientInfo !== null && typeof clientInfo === "object" && !Array.isArray(clientInfo)
            ? (clientInfo as Record<string, unknown>)["version"]
            : undefined;
        this.clientVersion = typeof clientVersion === "string" ? clientVersion.slice(0, 64) : null;
        // GW1: this store has had a client that can't hold the night's chain; once, and it stays (a deploy
        // forgets the door's connections, not this). Only then is an unknown connection's wake kept quiet.
        if (runsNoNightChain(this.clientName) && !this.observer) {
          try {
            if (this.counterpart.store.getMeta(NO_NIGHT_CHAIN_SEEN_KEY) === undefined) this.counterpart.store.setMeta(NO_NIGHT_CHAIN_SEEN_KEY, String(this.nowFn()));
          } catch {
            /* a lost mark is the old fallback, never a failed initialize */
          }
        }
        // A server LAUNCHED as another chat host keeps it (2026-10-26): claude.ai's
        // remote client may say `claude-ai` too, which is Desktop's chat's name.
        // Codex's (`--host codex`) is told so too, and is never another local app's.
        const launchedChat = this.desktop && this.host !== DESKTOP_HOST;
        const says = hostOfClient(clientName);
        if (!launchedChat && (says === DESKTOP_HOST || (says === LOCAL_APP_HOST && this.host === DEFAULT_HOST))) {
          // THE BELT: a process Claude Code started stays Claude Code's, whatever
          // its client says (`hosts.ts#claudeCodeEnvMarker`) — and the log says
          // which signal won.
          // VS Code's own name is the one that wins over an inherited marker (`neverClaudeCode`).
          const marker = neverClaudeCode(clientName) ? null : claudeCodeEnvMarker(this.env);
          if (marker === null) this.becomeChatHost(says, this.clientName ?? "");
          else this.emit("mcp.host.kept", undefined, { client: this.clientName, host: this.host, marker });
        }
        this.emit("mcp.initialize", undefined, {
          protocolVersion: version,
          observer: this.observer,
          boundSession: this.session !== null,
          ...(this.desktop ? { host: this.host } : {}),
        });
        // Everything a Claude Code client is told is exactly what it was told
        // before; a Desktop client is also told to wake, and offered the prompt.
        return success(id, {
          protocolVersion: version,
          capabilities: this.desktop
            ? { tools: { listChanged: false }, prompts: { listChanged: false } }
            : { tools: { listChanged: false } },
          serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
          ...(this.desktop ? { instructions: this.chatInstructions() } : {}),
          // A READER HOST (CX2): who the tools' "me" is, said once, in the
          // first 512 characters Codex keeps of a server's instructions.
          ...(this.host === CODEX_HOST ? { instructions: CODEX_INSTRUCTIONS } : {}),
        });
      }
      case "notifications/initialized":
      case "initialized":
        this.initialized = true;
        return null;
      case "ping":
        return id === undefined ? null : success(id, {});
      case "tools/list": {
        if (id === undefined) return null;
        // THE WRITER TIER (P2): composed after transcripts; the identity unless this
        // server is `small` AND serves Claude Code or Codex (`writer-tier.ts`).
        const tier = withWriterTier(this.writerTier, this.host);
        // The person cards' child alone is served the `cards` phase: every other list is as it was.
        const served = ["cards", "card"].includes((this.env[NIGHT_CHILD_ENV] ?? "").trim()) ? (spec: ToolSpec): ToolSpec => tier(withCards(spec)) : tier;
        // A host with no person cards (`Store#noCardsHere`): `people` is described without the card.
        const listed = this.counterpart.store.noCardsHere ? (spec: ToolSpec): ToolSpec => withoutCardWords(served(spec)) : served;
        const tools = toolDefinitions(this.host, this.transcriptsOffered() ? (spec) => listed(withTranscripts(spec)) : listed);
        this.emit("mcp.tools.list", undefined, { tools: tools.length });
        return success(id, { tools });
      }
      // THE PROMPT (brief item 6), for a Desktop client only: a Claude Code
      // client is answered exactly as before, method-not-found.
      case "prompts/list": {
        if (id === undefined) return null;
        if (!this.desktop) return failure(id, ERROR_CODES.METHOD_NOT_FOUND, `unknown method: ${request.method}`);
        const prompt = startPromptFor(this.host);
        return success(id, {
          prompts: [{ name: prompt.name, title: prompt.title, description: prompt.description, arguments: [] }],
        });
      }
      case "prompts/get": {
        if (id === undefined) return null;
        if (!this.desktop) return failure(id, ERROR_CODES.METHOD_NOT_FOUND, `unknown method: ${request.method}`);
        const prompt = startPromptFor(this.host);
        if (params["name"] !== prompt.name) {
          return failure(id, ERROR_CODES.INVALID_PARAMS, `unknown prompt: ${String(params["name"])}`);
        }
        this.emit("mcp.prompt", undefined, { name: prompt.name });
        return success(id, {
          description: prompt.description,
          messages: [{ role: "user", content: { type: "text", text: prompt.text } }],
        });
      }
      case "tools/call": {
        if (id === undefined) return null;
        return this.callFromParams(id, params);
      }
      default:
        if (id === undefined) return null;
        return failure(id, ERROR_CODES.METHOD_NOT_FOUND, `unknown method: ${request.method}`);
    }
  }

  private async callFromParams(id: Id, params: Record<string, unknown>): Promise<Response> {
    const name = params["name"];
    if (typeof name !== "string") {
      return failure(id, ERROR_CODES.INVALID_PARAMS, "tools/call requires a string name");
    }
    if (toolSpec(name, this.host) === undefined) {
      // An unknown TOOL is a protocol fault (the client called something that
      // does not exist); an unusable ARGUMENT is the tool's own answer.
      return failure(id, ERROR_CODES.METHOD_NOT_FOUND, `unknown tool: ${name}. tools/list names the tools this server offers.`);
    }
    const args = params["arguments"];
    if (args !== undefined && (args === null || typeof args !== "object" || Array.isArray(args))) {
      return failure(id, ERROR_CODES.INVALID_PARAMS, "arguments must be an object");
    }
    const answered = await this.call(name, (args as Record<string, unknown>) ?? {});
    // CHATGPT READS NO MACHINERY (2026-12-26, `chatgpt-results.ts`): its connections only, and only on the wire.
    const result = this.wokenHost() === CHATGPT_HOST ? forChatGpt(canonicalToolName(name), answered, namesSession(args as Record<string, unknown> | undefined)) : answered;
    try {
      this.afterCall?.(canonicalToolName(name));
    } catch {
      // a listener's trouble is never the tool's answer
    }
    return success(id, result as unknown as Record<string, unknown>);
  }

  // ── the tools ──────────────────────────────────────────────────────────────

  /** Direct tool invocation, transport-free. The wire calls this; so do tests. */
  async call(asked: string, args: Record<string, unknown>): Promise<ToolResult> {
    // AN OLD NAME IS SERVED AS ITS NEW ONE, before anything reads the name
    // (2026-10-10: `note` is `remember`, `tools.ts#TOOL_ALIASES`). Every
    // refusal, row and result below names the tool by its new name.
    const name = canonicalToolName(asked);
    if (name !== asked) this.emit("mcp.tool.alias", undefined, { asked, served: name });
    // THE SCHEMA GATE, FIRST OF ALL — before the scope gate, before the
    // stand-down, before any argument is looked at. See `schemaGate`.
    const stale = this.schemaGate(name);
    if (stale !== null) return stale;
    // AND AT EVERY WRITE, for a tool that waits between its entry and its
    // writes (`writeGuard`). A write the guard refused makes the whole answer
    // the gate's refusal, whatever the tool made of the error on its way out.
    // Calls arrive one at a time over stdio, so one slot is enough.
    this.writeTripped = null;
    this.partHanded = null;
    this.onceField = null;
    // CLAUDE DESKTOP: WHICH SESSION IS THIS CALL (2026-09-30) — bound per call,
    // before anything reads `this.session`, and let go when the call ends.
    // `wake` binds nothing: it makes the session. Nothing here writes in a place
    // set `off` (every tool but `scope` refuses there anyway), or as an observer.
    // Desktop's place is read ONCE for the call: `off` here, `observer` for
    // every stand-down check the tool makes (`observer`).
    //
    // DESKTOP'S CODE TAB (2026-10-01): a call naming a live session the HOOKS
    // recorded is served as that Claude Code session — decided FIRST, so the
    // place read just below is that session's directory (its `off`, `paused`,
    // `observer`), and so it is never a Desktop call: no bind, no pacer, no ask.
    // Desktop's only: there is no Code tab on the other end of a claude.ai connector.
    this.callAs = this.host === DESKTOP_HOST && name !== "wake" ? this.claudeCodeSessionNamed(args) : null;
    const place = this.desktop ? stanceOfMode(this.scopeVerdict().mode) : null;
    this.callObserver = place === null ? null : place === "observer";
    if (this.callAs !== null) this.emit("mcp.session.served", this.callAs.session, { tool: name, host: DEFAULT_HOST });
    const desktopCall = this.desktop && this.callAs === null && name !== "wake" && !this.observer && place !== "off";
    if (desktopCall) this.bindDesktopCall(args, name);
    let result: ToolResult | null = null;
    const night = this.nightReading();
    try {
      this.noteProject();
      // What the night's session was told before this call (`sync/handed.ts`).
      if (night && !this.observer) noteHanded(this.counterpart.store, this.handedTo(), null, true);
      try {
        result = await this.dispatch(name, args);
      } catch (err) {
        if (this.writeTripped === null) throw err;
      }
      const tripped = this.writeTripped;
      this.writeTripped = null;
      if (tripped !== null) return this.refusalFor(name, tripped, "write");
      // THE NET LAST (2026-10-02): after the Desktop extras, which rebuild the
      // result, so nothing leaves past it; a part's row after the net. The
      // update notice before the net, so the net measures what leaves.
      const bound = desktopCall ? this.afterDesktopCall(name, result as ToolResult) : (result as ToolResult);
      const served = this.withoutNightSessionWords(name, bound);
      const out = this.withinCeiling(name, args, this.withUpdateNotice(name, served));
      this.writePart(out);
      const sent = this.sendOnce(out);
      if (!this.observer) noteHanded(this.counterpart.store, this.handedTo(), [sent.structuredContent, sent.content], night || this.nightReading());
      return sent;
    } finally {
      this.recordWrites();
      this.onceField = null;
      this.callSession = null;
      this.callBoundBy = null;
      this.callRefusal = null;
      this.callObserver = null;
      this.callAs = null;
    }
  }

  /** What was handed before this server knew its session; none for one that was told it at its start. */
  private readonly handedEarly: Set<string> | undefined;
  private handedTo(): Who {
    return { session: this.session, find: () => this.hostSession(), ...(this.handedEarly === undefined ? {} : { early: this.handedEarly }) };
  }

  /** A core event (`openServer`): one that says a dream, a reflection or the page was written is kept for the call's end. */
  sawEvent(e: CounterpartEvent): void {
    const w = wroteOf(e);
    if (w !== null) this.wrote.push(w);
  }

  /** WHICH APP WROTE IT (`wrote.ts`): a row for each write this call made, while the call's app and session still stand. */
  private recordWrites(): void {
    const wrote = this.wrote.splice(0);
    if (wrote.length === 0) return;
    try {
      const client = this.callClient === undefined ? this.clientName : this.callUnknownConnection ? null : this.callClient;
      const host = this.callAs !== null ? this.placeHost : this.wokenHost();
      for (const w of wrote) recordWrote(this.counterpart.store, { at: this.nowFn(), ...w, app: appName(client), host, session: this.session ?? this.hostSession() });
    } catch {
      /* evidence only: never costs the write or its answer */
    }
  }

  // ── Claude Desktop: the session a call belongs to ──────────────────────────

  /**
   * IS THIS CALL A CLAUDE CODE SESSION'S? (Desktop's Code tab, 2026-10-01.)
   * Measured live: a Code-tab session's own server stays Claude Code's, but the
   * `counterparts` tools its model sees are THIS one's — Desktop's, same name.
   * So a call naming a session is served as that Claude Code session when the
   * id names a record the HOOKS wrote (host `claude-code`; only the hooks write
   * one, so a model cannot invent it) that is live by the evidence
   * `requireBoundSession` asks — known, not ended, not silent past the TTL.
   * Its directory is the record's `scope`. Anything else — no id, a Desktop
   * id, an unknown or dead one — is not this, and `bindDesktopCall` answers it
   * as before. Reads only.
   */
  private claudeCodeSessionNamed(args: Record<string, unknown>): { session: string; scope: string } | null {
    const claimed = args["session"];
    if (typeof claimed !== "string" || !isSessionId(claimed)) return null;
    // NEVER A WRITE-UP RUNNER (review of #308): the nightly catch-up's runner
    // is served only by its own pinned server, so no id with its prefix, and no
    // record carrying a grant, is ever served through this path.
    if (claimed.startsWith(NIGHT_RUNNER_PREFIX)) return null;
    const record = readSession(this.registryDir, claimed);
    if (record === null || hostOf(record) !== DEFAULT_HOST) return null;
    if ((record.mayWriteUp?.length ?? 0) > 0) return null;
    // THE CODE TAB'S ONLY (coordinator's decision, review of #309): a terminal
    // session has its own server; Desktop's has no reason to act for it.
    if (record.entrypoint !== CODE_TAB_ENTRYPOINT) return null;
    if (!isLive(record, this.nowFn(), this.sessionTtlMs)) return null;
    if (record.scope.length === 0) return null;
    return { session: claimed, scope: record.scope };
  }

  /**
   * BIND THIS CALL (Claude Desktop, 2026-09-30). The id the call NAMES, when it
   * is a live Desktop session in this store's registry; else, when it names
   * none, the most recent live Desktop session — the wire carries no
   * conversation id, so that is the best a server shared by every chat can do,
   * and the result says it was chosen that way (`afterDesktopCall`).
   *
   * A named id that is not a live Desktop session binds nothing: the tools
   * that need a session refuse by name (`requireBoundSession`), and say to call
   * `wake`; the ones that do not (`remember`, `recall`, `status`, …) run unbound, as
   * they always could. Reads only.
   *
   * THE REMOTE DOOR (2026-12-23) differs twice: a named id is taken after the four hours too (`mayComeBack`), and a
   * nameless `chapter` is filed only when no other chat could have sent it (`couldBeAnother`), else refused
   * `session-ambiguous` and asked for its id. So is ChatGPT's nameless `dream` or `reflect` that would START one
   * (`launch`, `begin`; 2026-12-26): begun under another chat, it holds the day against the chat it belongs to. One
   * that goes with tonight's claim starts as before. A nameless `session_end` always keeps its memories, as `remember` does.
   */
  private bindDesktopCall(args: Record<string, unknown>, tool?: string): void {
    const now = this.nowFn();
    const claimed = args["session"];
    if (typeof claimed === "string" && namesSession(args)) {
      const record = isSessionId(claimed) ? readSession(this.registryDir, claimed) : null;
      // claude.ai's (2026-10-26): only its own sessions bind, and its words name no Code tab.
      if (this.host !== DESKTOP_HOST && (record === null || hostOf(record) !== this.host)) {
        this.callRefusal = {
          reason: "session-unknown",
          detail: `No ${chatWordsFor(this.host).sessionWords} by that id is recorded. (One quiet for more than a week is let go.) Use the id \`wake\` returned for this conversation, exactly, or call \`wake\` to start one.`,
        };
        return;
      }
      // A CLAUDE CODE SESSION that reached here is one `claudeCodeSessionNamed`
      // turned down: outside the Code tab, or no longer live.
      if (record !== null && hostOf(record) === DEFAULT_HOST && record.entrypoint !== CODE_TAB_ENTRYPOINT) {
        this.callRefusal = {
          reason: "session-not-code-tab",
          detail: "That is a Claude Code session outside Desktop's Code tab. It has its own counterparts server; this one is Claude Desktop's, and serves a Claude Code session only from the Code tab.",
        };
        return;
      }
      if (record !== null && hostOf(record) === DEFAULT_HOST) {
        this.callRefusal = {
          reason: "session-not-live",
          detail: "That Claude Code session has ended or has been silent too long to still be writing its own day. Its memories belong to the sweep now.",
        };
        return;
      }
      if (record === null || hostOf(record) !== this.host) {
        this.callRefusal = {
          reason: "session-unknown",
          detail: "No session by that id is recorded — not a Claude Desktop chat's, and not a Claude Code session's. In a Desktop chat, use the id `wake` returned for this chat, exactly, or call `wake` to start one; in a Claude Code session, use the id your wake or Stop ask names.",
        };
        return;
      }
      if (!(this.host === CLAUDE_AI_HOST ? this.mayComeBack(record, now) : isLive(record, now, this.sessionTtlMs))) {
        this.callRefusal = {
          reason: "session-not-live",
          detail:
            this.host !== CLAUDE_AI_HOST
              ? "That session has been quiet too long to still be this chat's. Call `wake` for a fresh session id, and use that one."
              : record.endedAt !== null
                ? "That session has ended. Call `wake` for a fresh session id, and use that one."
                : "That conversation has been quiet for more than a week, so its session has been let go. Call `wake` for a fresh session id, and use that one from here.",
        };
        return;
      }
      // ANOTHER APP'S CHAT FILES UNDER ITS FOLDER: an id woken in a different one is not this folder's.
      if (this.host === LOCAL_APP_HOST && !sameScope(record.scope, this.scope)) {
        this.callRefusal = {
          reason: "scope-mismatch",
          detail: "That session was started in a different folder. Call `wake` here for a session id of this folder's, and use that one.",
        };
        return;
      }
      this.callSession = claimed;
      this.callBoundBy = "named";
      return;
    }
    const night = tool === undefined ? null : this.nightClaimSession(tool, args, now);
    if (night !== null) {
      this.callSession = night;
      this.callBoundBy = "night-claim";
      return;
    }
    // OTHER LOCAL APPS SHARE A HOST BUT NOT A SERVER: each app starts its own, so only a session this
    // server woke is a guess worth making; the newest of all could be another app's.
    const latest = latestLiveSession(this.registryDir, this.host, now, this.sessionTtlMs, this.host === LOCAL_APP_HOST ? this.woken : undefined);
    if (this.host === CLAUDE_AI_HOST && tool === "chapter" && this.couldBeAnother(latest, now)) {
      this.callRefusal = { reason: "session-ambiguous", detail: WHICH_CONVERSATION };
      return;
    }
    if (latest === null) {
      this.callRefusal = {
        reason: "session-required",
        detail: chatWordsFor(this.host).noSession,
      };
      return;
    }
    if ((tool === "dream" || tool === "reflect") && (args["phase"] === "launch" || args["phase"] === "begin") && this.wokenHost() === CHATGPT_HOST) {
      this.callRefusal = { reason: "session-ambiguous", detail: WHOSE_NIGHT };
      return;
    }
    this.callSession = latest.sessionId;
    this.callBoundBy = "most-recent";
  }

  /**
   * MAY THIS CHAT STILL SPEAK UNDER ITS OWN ID, on the remote door (2026-12-23)? `SESSION_TTL_MS` is for a server that
   * outlives its session and could claim a dead one's day. Here the chat itself passes the id, so an old id is evidence
   * the old chat is back: it is taken for as long as its record is kept (`SESSION_PRUNE_MS` since its last named call,
   * or a host's longer `sessionTtlMs`), and `afterDesktopCall` wakes the record. An ENDED one never. By the record's
   * own clock, since the prune only runs at a wake. Only a NAMED call asks this: what a nameless one binds to
   * (`latestLiveSession`, `nightClaimSession`) keeps the four hours.
   */
  private mayComeBack(record: SessionRecord, now: number): boolean {
    return isLive(record, now, Math.max(this.sessionTtlMs, SESSION_PRUNE_MS));
  }

  /** Could a nameless chapter be from a chat other than `latest` (or, with none live, from a quiet one)? Any chat a
   *  named call would still bind to counts: the wire can't say which one is speaking. */
  private couldBeAnother(latest: SessionRecord | null, now: number): boolean {
    return listSessions(this.registryDir).some((r) => hostOf(r) === this.host && r.sessionId !== latest?.sessionId && this.mayComeBack(r, now));
  }

  /**
   * COUNTED, AS CONTRACT question 5 asks (2026-12-23): on the remote door, each call refused its session and each one
   * filed under the most recent chat, by tool and reason, in one meta row of the store (`CHAT_BINDS_KEY`). Numbers and
   * the day counting began; no id, no text. Not `status` or `recall`: claude.ai is told they change nothing (DIR1), and a
   * count is a write. Evidence only: a failure costs the count.
   */
  private countChatBind(tool: string): void {
    const reason = this.callRefusal?.reason ?? (this.callBoundBy === "most-recent" ? "most-recent" : null);
    if (this.host !== CLAUDE_AI_HOST || reason === null || tool === "status" || tool === "recall") return;
    this.telemetry(() => {
      const store = this.counterpart.store;
      const held = JSON.parse(store.getMeta(CHAT_BINDS_KEY) ?? "{}") as Record<string, unknown>;
      const key = `${tool} ${reason}`;
      const n = held[key];
      store.setMeta(CHAT_BINDS_KEY, JSON.stringify({ since: store.today(), ...held, [key]: (typeof n === "number" ? n : 0) + 1 }));
    });
  }

  /**
   * THE NIGHT'S TOOLS' WORDS ON THE REMOTE DOOR NAME NO SESSION ID (GAUNTLET-R4): dream, reflect and self_page
   * answer without it (`server-words.ts#withoutNightSession`), since a night call there needs none
   * (`nightClaimSession`). Every other host and tool, unchanged.
   */
  private withoutNightSessionWords(name: string, result: ToolResult): ToolResult {
    if (this.host !== CLAUDE_AI_HOST || (name !== "dream" && name !== "reflect" && name !== "self_page")) return result;
    const session = this.session;
    if (session === null) return result;
    // ONLY WHERE A NAMELESS CALL WOULD COME BACK HERE (review of #1062): bound by today's claim, or the session that
    // holds it (not declined). Any other session's words keep its id: its next nameless call would file elsewhere.
    if (this.callBoundBy !== "night-claim") {
      try {
        const row = this.counterpart.store.dreamAsk(this.counterpart.store.today());
        if (row === undefined || row.state === "declined" || row.session !== session) return result;
      } catch {
        return result;
      }
    }
    const payload = withoutNightSession(result.structuredContent, session);
    if (JSON.stringify(payload) === JSON.stringify(result.structuredContent)) return result;
    return this.result(payload, result.isError === true);
  }

  /**
   * THE NIGHT'S CALLS NEED NO SESSION ON THE REMOTE DOOR (GAUNTLET-R4, 2026-12-20). ChatGPT read the session id the
   * night's words spelled on every call as "access secrets", and showed a card for each. A night call that names no
   * session — the dream's and the reflection's phases, and day's end's page write (one with its `summary`) while this
   * day's night holds the page writer's claim — goes with the session that HOLDS TODAY'S NIGHT: the `dream_asks` row the first chat's wake
   * claimed (`claudeAiNight` → `Dreams#claimOffer`) and its launch wrote again (`Dreams#launched`). Of two chats open,
   * the claim names the one told to run the night, never merely the newer one, which is what the most-recent
   * fallback would pick (and did: HN1's review of #740). The claim must be this host's and live, as a named id must;
   * otherwise the call falls through to the most-recent fallback, unchanged. The remote door only (`CLAUDE_AI_HOST`):
   * Desktop's chats name their session as before. Null when it does not apply. Reads only; never throws.
   */
  private nightClaimSession(tool: string, args: Record<string, unknown>, now: number): string | null {
    if (this.host !== CLAUDE_AI_HOST) return null;
    const phase = args["phase"];
    const night =
      (tool === "dream" && typeof phase === "string" && NIGHT_CLAIM_DREAM_PHASES.has(phase)) ||
      (tool === "reflect" && typeof phase === "string" && NIGHT_CLAIM_REFLECT_PHASES.has(phase)) ||
      // A page write is the night's only with day's end's summary (review of #1062, #271's D(a)): an owner-directed
      // edit, with none, stays the session's own and never settles the night.
      (tool === "self_page" && typeof args["summary"] === "string");
    if (!night) return null;
    try {
      const store = this.counterpart.store;
      const row = store.dreamAsk(store.today());
      // A DECLINED DAY holds no night (review of #1062): `launched` leaves it as it is, so it names nobody's run.
      if (row === undefined || row.state === "declined") return null;
      const claimed = row.session ?? null;
      if (claimed === null || !isSessionId(claimed)) return null;
      const record = readSession(this.registryDir, claimed);
      if (record === null || hostOf(record) !== this.host || !isLive(record, now, this.sessionTtlMs)) return null;
      // The page is the night's only while day's end holds its claim for that session; any other page write is
      // the chat's own amendment, bound as before (review of #271).
      if (tool === "self_page" && this.counterpart.nightClaimFor(claimed) === null) return null;
      return claimed;
    } catch {
      return null;
    }
  }

  /**
   * AFTER A DESKTOP CALL THAT WAS BOUND. A call that NAMED its session
   * refreshes that session's record — with no hooks, a tool call is the only
   * sign a Desktop session is alive — and moves its write-up pacer
   * (`sessions.ts#touchDesktopSession`), and only such a call carries the
   * write-up ask. A call bound by the most-recent FALLBACK moves nothing and is
   * never asked (review of #294, finding 1): it may be another chat's, and the
   * ask would tell chat A to write up chat B. Its result says it was filed that
   * way, and how to name the session instead. Fail-open: a registry that will
   * not write costs the refresh, never the call.
   */
  private afterDesktopCall(name: string, result: ToolResult): ToolResult {
    this.countChatBind(name);
    const session = this.callSession;
    if (session === null) return this.withUnboundReason(result);
    const writing = name === "session_end" || name === "chapter";
    // The first meeting holds the write-up ask here too (2026-10-12): never on
    // a `meet` result, nor while the meeting runs in this chat.
    const held = name === "meet" || meetingHold(this.counterpart.store, session, this.nowFn()) === "running";
    let ask = false;
    try {
      const touched = touchDesktopSession(this.registryDir, session, {
        now: this.nowFn(),
        wroteUp: writing && result.isError !== true,
        mayAsk: !writing && !held,
        // Only a call that NAMED its session moves that session's record or
        // carries its ask (review of #294, finding 1): a fallback-bound call
        // may be another chat's.
        named: this.callBoundBy === "named",
        askCalls: ADAPTER_TUNABLES.DESKTOP_ASK_CALLS,
        askAfterMs: ADAPTER_TUNABLES.DESKTOP_ASK_AFTER_MS,
      });
      ask = touched?.ask === true;
      this.emit("mcp.desktop.call", session, {
        tool: name,
        boundBy: this.callBoundBy,
        refreshed: touched !== null && this.callBoundBy === "named",
        calls: touched?.desk.calls ?? null,
        ask,
      });
    } catch {
      /* the refresh is host trivia; the call already happened */
    }
    const extra: Record<string, unknown> = {};
    if (this.callBoundBy === "most-recent") {
      extra["boundTo"] = session;
      extra["boundBy"] = "most-recent";
      extra["bindNote"] = chatWordsFor(this.host).bindNote(session);
    }
    if (ask) extra["writeUpAsk"] = desktopWriteUpAsk(session);
    if (Object.keys(extra).length === 0) return result;
    return this.result({ ...result.structuredContent, ...extra }, result.isError === true);
  }

  /**
   * A NAMED SESSION THAT DID NOT BIND, SAID ON THE RESULT (review of #309). A
   * tool that needs a session already refuses with the reason; one that does
   * not (`remember`, `recall`, `status`, …) runs unbound under `claude-desktop:`,
   * and used to say nothing — so a Code-tab note under a stale id came back
   * `stored: true` with nobody the wiser. Now the result carries why.
   */
  private withUnboundReason(result: ToolResult): ToolResult {
    const why = this.callRefusal;
    if (why === null || result.structuredContent["reason"] === why.reason) return result;
    return this.result(
      {
        ...result.structuredContent,
        sessionRefused: why.reason,
        sessionNote: `${why.detail} So this call ran with no session, under ${chatWordsFor(this.host).placeWords}.`,
      },
      result.isError === true,
    );
  }

  /** The lifecycle Desktop's `wake` runs a session start with — built on first
   *  use, so a Claude Code server constructs nothing it did not before. */
  private lifecycle(): Lifecycle {
    if (this.lifecycleInst !== null) return this.lifecycleInst;
    const o = this.lifecycleOpts;
    const config: AdapterConfig = { ...(o.config ?? {}), dataDir: o.config?.dataDir ?? this.counterpart.store.dir };
    this.lifecycleInst = new Lifecycle({
      counterpart: this.counterpart,
      config,
      host: this.host,
      command: o.command ?? process.execPath,
      args: o.args ?? scriptArgs(WORKER_RUNNER_PATH, o.command ?? process.execPath),
      ...(o.spawner === undefined ? {} : { spawner: o.spawner }),
      ...(o.configPath === undefined ? {} : { configPath: o.configPath }),
      scope: this.scopeVerdict(),
      now: this.nowFn,
      // The lifecycle's own ring events join this server's (the process log).
      onEvent: (e) => this.emit(e.name, undefined, e.data),
    });
    return this.lifecycleInst;
  }

  private async dispatch(name: string, args: Record<string, unknown>): Promise<ToolResult> {
    // THE SCOPE GATE, BEFORE EVERYTHING ELSE — before the observer stand-down and
    // before any session bind. A directory somebody switched `off` gets no
    // deposits, no reads and no census, and the refusal is NAMED (`scope-off`)
    // so it is not mistaken for a broken server, an unbound session or a
    // stand-down. The one exception is `scope` itself: every other tool
    // refusing there means a door that refused too would lock from the outside,
    // and turning a directory back on from inside the session that wants it is
    // the whole point of the tool.
    if (name !== "scope") {
      const verdict = this.scopeVerdict();
      if (stanceOfMode(verdict.mode) === "off") return this.refuseScopeOff(name, verdict);
    }
    // A READER HOST (CX2, 2026-11-09: Codex). Its model reads the counterpart's
    // memory without being the counterpart, so what is the counterpart's own
    // — the self page, the night's tools, the first meeting — is not its to
    // write. Reads still answer (`self_page` with no body).
    const readerRefusal = this.readerHostRefusal(name, args);
    if (readerRefusal !== null) return readerRefusal;
    // A WRITE-UP RUNNER WRITES UP AND NOTHING ELSE (2026-10-01, review of #308,
    // HIGH). The nightly catch-up's runner is bound to the launching session's
    // directory, so an ordinary `session_end` — or a `remember`, a `chapter`, a
    // handoff — from it would mint first-hand memories there in nobody's name.
    // Any session whose record carries a grant (`mayWriteUp`), and any id with
    // the runner's prefix, may call `session_end` WITH `writeUp`, and read
    // (`recall`, `status`); everything else is refused by name.
    if (this.isWriteUpRunner(args["session"]) && !(name === "session_end" && typeof args["writeUp"] === "string" && args["writeUp"].length > 0) && name !== "recall" && name !== "status") {
      return this.refuse(name, "write-up-runner", {
        detail: "This session was started to write up other sessions, and does only that: call session_end with writeUp. It writes no memories, chapters or handoffs of its own.",
      });
    }
    switch (name) {
      case "remember":
        return this.rememberTool(args);
      case "recall":
        return this.withHeldNotice(this.observerRead(this.noteOpened(await this.recallTool(args))));
      case "status":
        return this.statusTool();
      case "session_end":
        return this.sessionEndTool(args);
      case "chapter":
        return this.chapterTool(args);
      case "scope":
        return this.scopeTool(args);
      case "self_page":
        return this.selfPageTool(args);
      case "dream":
        return this.dreamTool(args);
      case "wake":
        // Claude Desktop's only (`tools.ts#WAKE`). A Claude Code client never
        // reaches here over the wire (`toolSpec` refuses it first); a direct
        // call gets the same answer any tool this host does not have gets.
        return this.desktop ? this.wakeTool(args) : this.refuse(name, "unknown-tool", { tool: name });
      case "reflect":
        return this.reflectTool(args);
      case "meet":
        return await this.meetTool(args);
      case "delete_memory":
        // claude.ai's own (`tools.ts#CLAUDE_AI_DELETE`, DIR1): `remember`'s
        // `remove`, as a tool of its own so its annotations can say it deletes.
        return this.host === CLAUDE_AI_HOST ? this.deleteMemoryTool(args) : this.refuse(name, "unknown-tool", { tool: name });
      default:
        return this.refuse(name, "unknown-tool", { tool: name });
    }
  }

  /**
   * IS THE STORE STILL THE ONE THIS CODE WAS WRITTEN FOR? — asked on every
   * tool call, because this process is the one that cannot find out any other
   * way.
   *
   * A host starts this server once per session and keeps it; the hooks are
   * fresh processes at every event. After an upgrade the hooks run the new
   * build and this server keeps the one it loaded (LAUNCH-STATUS I36). If the
   * new build migrated the store, `SCHEMA_AHEAD` — which is decided at OPEN —
   * never runs again here: this process opened the store before the migration
   * and holds the handle still. So the stamps are re-read here, on the handle
   * it already has (`Store.schemaVersions`: two primary-key reads, no write),
   * and a store or cache AHEAD of this code refuses EVERY tool — `scope` and
   * `status` included — with one sentence, before any tool body has read or
   * written a thing. Behind is not refused: an older store is the hooks' to
   * migrate, exactly as before.
   *
   * It runs BEFORE the scope gate, so in a directory switched `off` it still
   * reads the two stamps — a version number, not a memory, and nothing is
   * written — and every tool there answers this one sentence rather than some
   * `scope-off` and some not: a stale server is the more urgent thing to say.
   *
   * A read that throws refuses too, under its own reason: the point of the
   * gate is to touch nothing when this code cannot know what it is touching.
   * A LOCK is told apart from an unreadable stamp (`db.ts#isLocked`, the same
   * test the hooks' stand-down uses): a store busy past the wait gets a retry,
   * not a reconnect that would not fix it. No refusal writes — the event goes
   * to this process's ring and the host's `onEvent`, never to the store.
   *
   * Entry is not the only moment that matters, because three tools can WAIT
   * between here and their writes: `recall` embeds its question in line, and
   * `remember` and `session_end` embed at write time — once per entry, in a loop —
   * whenever this server's counterpart has a live embedder (#187 re-review,
   * N5). So the same verdict is asked again at EVERY store write, by the
   * store itself (`writeGuard`, installed in the constructor), and `recall`
   * also asks it right after its await (#187 review, MAJOR-3), before
   * `deliberateRecall` and the host-state line its handle path writes.
   *
   * Cost, measured: `NOTES.md` ("The schema gate").
   */
  private schemaGate(tool: string): ToolResult | null {
    const verdict = this.schemaVerdict();
    return verdict.kind === "ok" ? null : this.refusalFor(tool, verdict, "entry");
  }

  /** The two stamps, read now, as a verdict. Never throws. */
  private schemaVerdict(): SchemaVerdict {
    let found;
    try {
      found = this.counterpart.store.schemaVersions();
    } catch (err) {
      return { kind: isLocked(err) ? "busy" : "unreadable" };
    }
    const storeAhead = schemaAhead(found.store, SCHEMA_VERSION);
    const cacheAhead = schemaAhead(found.cache, CACHE_SCHEMA_VERSION);
    if (!storeAhead && !cacheAhead) return { kind: "ok" };
    return { kind: "ahead", store: found.store, cache: found.cache, storeAhead, cacheAhead };
  }

  /**
   * THE WRITE GUARD the store runs before each write (`Store.guardWrites`): the
   * same verdict, at the moment of the write. Anything but `ok` is remembered
   * for `call` and thrown, so the write stages nothing.
   */
  private writeGuard(site: string): void {
    const verdict = this.schemaVerdict();
    if (verdict.kind === "ok") return;
    this.writeTripped = verdict;
    throw new StoreError("SCHEMA_AHEAD", { site, refusedBy: "mcp-write-guard", verdict: verdict.kind });
  }

  /** One refusal per verdict, the same sentence whether it was caught on
   *  entry or at a write (`at` says which, for the ring). */
  private refusalFor(tool: string, verdict: Exclude<SchemaVerdict, { kind: "ok" }>, at: "entry" | "write"): ToolResult {
    if (verdict.kind === "busy") {
      this.emit("mcp.schema.busy", undefined, { tool, at });
      return this.refuse(tool, "store-busy", { detail: STORE_BUSY_REFUSAL });
    }
    if (verdict.kind === "unreadable") {
      this.emit("mcp.schema.unreadable", undefined, { tool, at });
      return this.refuse(tool, "schema-unreadable", { detail: schemaUnreadableRefusal(this.host) });
    }
    this.emit("mcp.schema.ahead", undefined, {
      tool,
      at,
      store: verdict.store,
      cache: verdict.cache,
      storeExpected: SCHEMA_VERSION,
      cacheExpected: CACHE_SCHEMA_VERSION,
    });
    return this.refuse(tool, "schema-ahead", {
      // The store's stamp ahead is a newer build this server has not loaded;
      // the cache's alone is a newer build's cache (`cacheAheadRefusal`).
      // Both in the words of this copy's route (U1a): a plugin's Reconnect
      // restarts its old folder (`newerStoreRoute`).
      detail: verdict.storeAhead
        ? newerStoreRefusal({ ...this.newerStoreRoute(), host: this.host })
        : cacheAheadRefusal(paths.cache(this.counterpart.store.dir), this.host, this.newerStoreRoute()),
      store: { expected: SCHEMA_VERSION, found: verdict.store, ahead: verdict.storeAhead },
      cache: { expected: CACHE_SCHEMA_VERSION, found: verdict.cache, ahead: verdict.cacheAhead },
    });
  }

  /**
   * WHAT THIS SERVER'S ROUTE SAYS ABOUT A NEWER STORE (U1a, 2026-10-27): the
   * facts `update-words.ts#newerStoreWords` decides from. Only a Claude Code
   * server off the npm route reads Claude Code's plugin record — the one
   * file that says whether `/reload-plugins` would load something newer. The
   * writer is the wake's build stamp, said only when it is newer than this.
   * Never throws: a fact it cannot read is a null, which gives the update
   * words, and those work either way.
   */
  private newerStoreRoute(): Omit<NewerStoreInput, "who" | "host"> {
    const loaded = this.identity?.build.version ?? installedVersion();
    let recorded: string | null = null;
    let writer: string | null = null;
    if (this.host === DEFAULT_HOST && this.install !== "npm") {
      try {
        recorded = this.pluginVersion();
      } catch {
        recorded = null;
      }
      try {
        // Only a version-shaped stamp is ever said (`versionCore`).
        const wrote = versionCore(this.counterpart.store.getMeta(WAKE_BUILD_KEY));
        writer = coreNewer(wrote, loaded) ? wrote : null;
      } catch {
        writer = null;
      }
    }
    return {
      route: this.install,
      loaded,
      recorded,
      writer,
      codeTab: (this.env["CLAUDE_CODE_ENTRYPOINT"] ?? "") === CODE_TAB_ENTRYPOINT,
    };
  }

  // ── the launch record ──────────────────────────────────────────────────────

  /**
   * LEAVE THIS SERVER'S BUILD WHERE THE HOOKS CAN SEE IT — from launch
   * (`bin/serve.ts`) to exit, as `sessions/mcp-server@<pid>.json` under the
   * registry dir (`adapters/sessions.ts#recordServerLaunch`).
   *
   * It is not written into the SESSION's record, which is where the owner's
   * ruling of 2026-09-23 put it, because at launch this process does not know
   * its session: the host passes none (`bin/serve.ts`'s header), and the lazy
   * bind happens at the first Stop ask this server answers. The UserPromptSubmit
   * hook — which knows its session and runs the installed build — finds this
   * record by scope and compares (`sessions.ts#decideUpdateNotice`).
   *
   * An observer writes nothing, this included — and nothing is written while
   * this directory is set `off` or `paused` (#187 review, MAJOR-2): the refusal
   * there says "nothing is recorded or read here", the hooks write no session
   * record there (claude-code CONTRACT §19), and a notice could not reach that
   * directory anyway, because its hooks return before asking.
   *
   * THE HEARTBEAT (`beat`, every `SERVER_HEARTBEAT_MS` on an unref'd timer, so
   * it never keeps the process alive) does two things each tick. It pins the
   * record to this process rather than to a pid the OS may reuse after a hard
   * kill (`sessions.ts#serverBelieved`), by touching it. And it re-reads the
   * scope setting (#187 re-review, N2): switched `off` or `paused` since the
   * last tick, the record is taken away and not touched again; switched back
   * on — or on for the first time, for a server launched in an off directory —
   * the record is written. The record's identity (pid, host pid, start time,
   * build) is fixed at launch, so the file that comes back is the one that
   * went. `heartbeatMs: 0` turns the timer off, for a test. Never throws.
   */
  recordLaunch(opts: { pid?: number; hostPid?: number; heartbeatMs?: number } = {}): ServerRecord | null {
    if (this.observer) return null;
    this.identity = {
      pid: opts.pid ?? process.pid,
      hostPid: opts.hostPid ?? process.ppid,
      scope: canonicalScope(this.placeScope),
      startedAt: this.nowFn(),
      build: installedBuild(),
      // So a newer window can name this one's step if it ends up older (U1a).
      route: this.install,
      ...((this.env["CLAUDE_CODE_ENTRYPOINT"] ?? "") === CODE_TAB_ENTRYPOINT ? { codeTab: true } : {}),
    };
    const record = this.beat(true);
    const every = opts.heartbeatMs ?? SERVER_HEARTBEAT_MS;
    if (every > 0 && this.heartbeat === null) {
      const timer = setInterval(() => {
        this.beat(false);
      }, every);
      timer.unref?.();
      this.heartbeat = timer;
    }
    this.emit("mcp.launch.recorded", undefined, {
      recorded: record !== null,
      ...(record === null ? { reason: this.launchOff ? "scope-off" : "not-written" } : {}),
      version: this.identity.build.version,
      storeSchema: SCHEMA_VERSION,
      cacheSchema: CACHE_SCHEMA_VERSION,
    });
    return record;
  }

  /**
   * One tick: the scope setting decides whether the record exists, and a record
   * that should exists gets touched (or written, if it is missing). The FIRST
   * write may make the `sessions/` directory; a tick never does
   * (`sessions.ts#refreshServerLaunch`). Never throws.
   */
  private beat(first: boolean): ServerRecord | null {
    const identity = this.identity;
    if (identity === null) return null;
    try {
      // The SERVER's place, never a call's: this tick can land while a
      // Code-tab call served as a Claude Code session is awaiting (`callAs`).
      const off = stanceOfMode(this.scopeVerdict(this.placeScope).mode) === "off";
      if (off) {
        if (!this.launchOff || first) forgetServerLaunch(this.registryDir, identity.pid);
        if (!this.launchOff && !first) this.emit("mcp.launch.scope", undefined, { recorded: false });
        this.launchOff = true;
        return null;
      }
      const wasOff = this.launchOff;
      this.launchOff = false;
      const written = first
        ? recordServerLaunch(this.registryDir, {
            scope: identity.scope,
            build: identity.build,
            pid: identity.pid,
            hostPid: identity.hostPid,
            at: identity.startedAt,
            ...(identity.route === undefined ? {} : { route: identity.route }),
            ...(identity.codeTab === true ? { codeTab: true } : {}),
          })
        : refreshServerLaunch(this.registryDir, identity)
          ? identity
          : null;
      if (wasOff && !first) this.emit("mcp.launch.scope", undefined, { recorded: written !== null });
      return written;
    } catch {
      return null;
    }
  }

  /** Stop the heartbeat and take the launch record away at a clean exit.
   *  Best-effort, never throws. */
  forgetLaunch(): void {
    if (this.heartbeat !== null) {
      clearInterval(this.heartbeat);
      this.heartbeat = null;
    }
    if (this.identity === null) return;
    forgetServerLaunch(this.registryDir, this.identity.pid);
    this.identity = null;
  }

  // ── the scope registry ─────────────────────────────────────────────────────

  /**
   * What `<config dir>/scopes.json` says about THIS server's directory, read
   * fresh. Absent registry, absent file, unreadable file: all `unset`, which is
   * on — the same fail direction the hooks take, and for the same reason (a
   * tool may not fail on host trivia).
   */
  private scopeVerdict(scope: string = this.scope): ScopeVerdict {
    if (this.scopesFile === null) return { mode: "unset", matched: null, entry: null };
    return lookupScope(readScopes(this.scopesFile).registry, scope);
  }

  /**
   * ANOTHER LOCAL APP WITH NO PROJECT OPEN (2026-12-26): its server started in the home folder, or above it (`/`),
   * where a setting would govern every folder inside. Its chats file there as such an app's calls always did, and
   * what the person set there holds. The one change taken there is turning that very folder back on when it has its
   * own `off` or pause (`noProjectBackOn`).
   */
  private noProjectOpen(): boolean {
    if (this.host !== LOCAL_APP_HOST || isPseudoScope(this.scope)) return false;
    const home = canonicalScopePath(homedir());
    const here = canonicalScopePath(this.scope);
    return here === home || dirname(here) === here || home.startsWith(`${here}${sep}`);
  }

  /**
   * With no project open: the way back on, for a folder that was itself turned off or paused, and only that. "" where
   * nothing was set there, where a folder above is not on (turning this one on would reach every folder that one keeps
   * off), and at the top (`/`), whose entry is the setting for every folder.
   */
  private noProjectBackOn(): string {
    if (this.scopesFile === null) return "";
    const { registry } = readScopes(this.scopesFile);
    const own = ownEntry(registry, this.scope)?.mode;
    const above = dirname(canonicalScopePath(this.scope));
    if ((own !== "off" && own !== "paused") || above === canonicalScopePath(this.scope)) return "";
    return ["on", "unset"].includes(lookupScope(registry, above).mode) ? localAppTurnBackOn(own === "paused") : "";
  }

  /** Is `scope`'s write shut here? Desktop's own `observer` entry never shuts it; a store's, or another app's launch folder's, does. */
  private scopeShut(): boolean {
    if (!this.desktop || this.callAs !== null) return this.observer;
    return this.storeObserver || (this.host === LOCAL_APP_HOST && this.launchObserver);
  }

  /**
   * WHICH FOLDERS ARE ON, FOR THE REFLECTION'S MARKS (review of #558): those
   * the folder setting has on (or unset, which is on), as
   * `lifecycle.ts#chapterExports` decides what crosses. A folder's work,
   * written in one set off or paused, is neither offered to be marked nor
   * marked anything but work — marked owner, us or world it would reach every
   * folder's wake. No setting file: every one. A setting that will not read:
   * none. Read once per call.
   */
  private folderOn(): ((scope: string) => boolean) | undefined {
    return this.scopesFile === null ? undefined : foldersOn(this.scopesFile);
  }

  /**
   * A NIGHT'S DOOR WHILE THE FOLDER SETTING WON'T READ (2026-10-30): the refusal,
   * or null. Everything with a folder is closed to the night then, so it holds
   * rather than write the page or a dream from what's left (`nightHeldWords`).
   */
  private nightHeld(tool: string, phase: unknown): ToolResult | null {
    if (this.scopesFile === null) return null;
    const read = readScopes(this.scopesFile);
    return read.error === null ? null : this.refuse(tool, "folder-setting-unreadable", { phase, detail: wordingFor(this.placeHost).scopeShowsRegistry ? nightHeldWords(this.scopesFile, read.error) : SETTING_UNREADABLE });
  }

  /** The named refusal every tool but `scope` gets in a directory set `off`. */
  private refuseScopeOff(tool: string, verdict: ScopeVerdict): ToolResult {
    this.emit("mcp.scope.off", undefined, { tool, matched: verdict.matched, mode: verdict.mode });
    const words = wordingFor(this.placeHost);
    return this.refuse(tool, "scope-off", {
      scope: this.scope,
      ...(verdict.matched === null || this.noProjectOpen() ? {} : { setBy: verdict.matched }),
      // In the host's words (`hosts.ts`): Claude Code's name the directory and
      // the entry that set it; Desktop's name its own place. Never `.`.
      detail: this.noProjectOpen()
        ? `Counterparts is ${verdict.mode} here. Nothing is recorded or read. ${LOCAL_APP_NO_FOLDER}${this.noProjectBackOn()}`
        : (verdict.mode === "paused" ? words.pausedRefusal : words.offRefusal)(this.refusalPlace(verdict)),
    });
  }

  /**
   * THE PLACE A SCOPE REFUSAL NAMES (2026-10-10): this place and, when an
   * ancestor's entry set it, that ancestor, each with its console line built
   * here (`scopes.ts#scopeCommand`) — the folder named, the plugin's launcher
   * and `--config` when this install needs them.
   */
  private refusalPlace(verdict: ScopeVerdict): RefusalPlace {
    const ctx =
      this.scopeCommandCtx ??
      scopeCommandContext({ configPath: this.lifecycleOpts.configPath, pluginRoot: null, home: homedir() });
    const here = canonicalScopePath(this.scope);
    const entry = verdict.matched === null ? here : canonicalScopePath(verdict.matched);
    return {
      here: shortPath(here, ctx.home),
      inherited: entry === here ? null : shortPath(entry, ctx.home),
      entryCommand: (flag) => scopeCommand(entry, flag, ctx),
      hereCommand: (flag) => scopeCommand(here, flag, ctx),
    };
  }

  /** The update check's switch as this server sees it: the config it read, the store, its environment. */
  private updateCheckSwitch(): UpdateSwitch {
    return updateSwitch({ config: this.lifecycleOpts.config ?? {}, asked: askedOff(this.counterpart.store), env: process.env });
  }

  /**
   * `scope` with `updates` (U1b, 2026-10-28) — the person telling their Claude
   * to stop (or start) Counterparts' daily update check. Mike's must-have
   * (Q4): saying so to the AI is enough. Recorded as one store setting
   * (`update-check.ts#UPDATE_OFF_KEY`), which the worker reads before it asks
   * npm and every wake and doctor read before they say anything, wherever
   * they run. Passed alone; refused under observer like any write; not on
   * claude.ai, whose memory is always current and makes no check.
   */
  private updatesTool(args: Record<string, unknown>): ToolResult {
    const value = args["updates"];
    if (this.host === CLAUDE_AI_HOST) {
      return this.refuse("scope", "updates-not-here", {
        detail: "Counterparts Online is always current and checks for nothing, so there is no update check to switch here.",
      });
    }
    if (args["mode"] !== undefined || args["note"] !== undefined) {
      return this.refuse("scope", "updates-alone", { detail: "Pass `updates` on its own — not with `mode` or `note`." });
    }
    if (value !== "off" && value !== "on") {
      return this.refuse("scope", "updates-unusable", { detail: "`updates` takes off or on." });
    }
    if (this.scopeShut()) return this.standDown("scope");
    const store = this.counterpart.store;
    if (value === "off") store.setMeta(UPDATE_OFF_KEY, "off");
    else store.updateMeta(UPDATE_OFF_KEY, (current) => (current === undefined ? undefined : null));
    const sw = this.updateCheckSwitch();
    this.emit("mcp.scope.updates", undefined, { updates: value, switch: sw });
    const still =
      value === "on" && sw === "config"
        ? ` It is still off in the configuration: "updateCheck": false in ${this.lifecycleOpts.configPath ?? "claude-code.json"} — the person can remove that line.`
        : value === "on" && sw === "env"
          ? ` It is still off where Counterparts runs: ${UPDATE_CHECK_ENV}=off is set.`
          : value === "on" && sw === "nonessential"
            ? ` Claude Code's ${NONESSENTIAL_TRAFFIC_ENV} is set, so it still makes no request.`
            : "";
    return this.result(
      {
        updates: sw === "none" ? "on" : "off",
        ...(sw === "none" || sw === "asked" ? {} : { offBy: sw }),
        detail:
          value === "off"
            ? "Done: Counterparts no longer asks npm for the newest version, and no session will mention updates. Tell the person it's off, and that they can ask you to turn it back on."
            : `Done: the daily check for a newer version is back on.${still}`,
      },
      false,
    );
  }

  /**
   * `scope` — read, or set, what this directory is for (owner asks G41–G43).
   *
   * The path is `this.scope` and there is no argument for one: a model that
   * could name the directory could switch off a project it is not in. Reading
   * is allowed in every stance, including observer and `off`, because "why did
   * this session record nothing" must always be answerable; writing refuses
   * under observer exactly as every other write does.
   */
  private scopeTool(args: Record<string, unknown>): ToolResult {
    if (args["updates"] !== undefined) return this.updatesTool(args);
    const mode = args["mode"];
    const file = this.scopesFile;
    const verdict = this.scopeVerdict();
    const read = file === null ? null : readScopes(file);
    const words = wordingFor(this.placeHost);
    // The registry's path only where its person can open it (`hosts.ts#scopeShowsRegistry`).
    const registry = file !== null && words.scopeShowsRegistry ? { registry: file } : {};

    if (mode === undefined) {
      this.emit("mcp.scope.read", undefined, { mode: verdict.mode, matched: verdict.matched });
      return this.result(
        {
          scope: this.scope,
          mode: verdict.mode,
          stance: stanceOfMode(verdict.mode),
          // With no project open the entry is one for every folder inside: only what holds here is said.
          ...(verdict.matched === null || this.noProjectOpen()
            ? {}
            : {
                setBy: verdict.matched,
                ...(verdict.entry?.since === undefined ? {} : { since: verdict.entry.since }),
                ...(verdict.entry?.note === undefined ? {} : { note: verdict.entry.note }),
                ...(verdict.mode === "paused" ? { resumesTo: resumeTarget(verdict.entry) } : {}),
              }),
          ...registry,
          // Counterparts' daily update check (U1b), on or off, for "are you checking?".
          ...(this.host === CLAUDE_AI_HOST ? {} : { updates: this.updateCheckSwitch() === "none" ? "on" : "off" }),
          // A registry in trouble is never silent, on any surface that has a
          // reader (#92 review, F2): entries nobody can honour read as unset,
          // which is ON, and this is the one place a model can see that.
          ...(read === null || read.error === null ? {} : { registryError: read.error }),
          ...(read === null || read.refused.length === 0
            ? {}
            : { registryRefused: read.refused.map((r) => `${r.key} (${r.detail})`) }),
          detail: this.noProjectOpen() ? `${LOCAL_APP_NO_FOLDER}${this.noProjectBackOn()}` : verdict.mode === "unset" ? words.scopeReadUnset : words.scopeReadSet,
        },
        false,
      );
    }

    if (typeof mode !== "string" || !["on", "observer", "off", "pause", "resume"].includes(mode)) {
      return this.refuse("scope", "mode-unusable", {
        detail: "`mode` takes on, observer, off, pause or resume — or omit it to read the setting.",
      });
    }
    // In Desktop an `observer` that comes only from `claude-desktop:`'s own
    // entry does not lock this door: the scope tool is how that entry is
    // changed back, as it is the one door an `off` leaves open. The store's own
    // observer bit still does.
    // A call served AS a Claude Code session (G21) stands where that session's
    // own server stands: its directory's `observer` locks this door too, as it
    // does in Claude Code (review of #309) — Desktop's exemption is for
    // `claude-desktop:`'s own entry only.
    if (this.scopeShut()) return this.standDown("scope");
    if (file === null) {
      return this.refuse("scope", "no-registry", {
        detail:
          "This server was launched without a scope registry to write, so it can only read. Use `counterparts scope <path> --on|--observer|--off` instead.",
      });
    }
    // With no project open, the one change taken is undoing that very folder's own `off` or pause.
    if (this.noProjectOpen()) {
      const back = this.noProjectBackOn();
      if (back === "" || (mode !== "on" && mode !== "resume")) return this.refuse("scope", "no-folder", { detail: `Nothing was changed. ${LOCAL_APP_NO_FOLDER}${back}` });
    }
    if (read !== null && read.error !== null) {
      return this.refuse("scope", "registry-unreadable", {
        ...registry,
        detail: words.scopeShowsRegistry
          ? `The registry could not be read — ${read.error}. Nothing was changed; a person has to fix it (\`counterparts scope <path> --off --force\` replaces it).`
          : SETTING_UNREADABLE,
      });
    }
    // ENTRIES THIS READ REFUSED (#92 review, F2). The file parses, so this tool
    // COULD write — and a write rewrites the whole file from what parsed, which
    // would silently delete another directory's `off`. A model may not make that
    // trade on somebody's behalf: it refuses, names them, and leaves it to the
    // person at the console (`counterparts scope <path> --off --force`).
    if (read !== null && read.refused.length > 0) {
      return this.refuse("scope", "registry-partly-unreadable", {
        ...registry,
        refused: read.refused.map((r) => `${r.key} (${r.detail})`),
        detail: !words.scopeShowsRegistry
          ? SETTING_UNREADABLE
          : `${String(read.refused.length)} ${read.refused.length === 1 ? "entry" : "entries"} in this registry could not be read, and every write rewrites the whole file — so writing here would drop ${read.refused.length === 1 ? "it" : "them"}. Nothing was changed. Tell the user; fixing the file, or \`counterparts scope <path> --<mode> --force\`, is a person's call.`,
      });
    }

    let target: ScopeMode;
    if (mode === "resume") {
      const own = ownEntry(read?.registry ?? null, this.scope);
      if (own === null) {
        return this.refuse("scope", "nothing-to-resume", {
          detail:
            verdict.entry === null
              ? "Nothing is set for this directory, so it is already on."
              : `Nothing is set for this directory itself — it inherits ${verdict.matched ?? "?"}. Set this one directly instead.`,
        });
      }
      target = resumeTarget(own);
    } else {
      target = mode === "pause" ? "paused" : (mode as ScopeMode);
    }

    // ONE function for the change, applied to the registry this call read and —
    // if the file moved under it — to what is there now (#92 review, F3). The
    // other writer is the console `scope` command, in another process.
    const apply = (from: ScopeRegistry | null): ScopeRegistry =>
      setScope(from, this.scope, target, {
        at: new Date(this.nowFn()).toISOString(),
        // ONE RULE FOR THE NOTE ON BOTH SURFACES (#92 review, F5): an omitted
        // note CARRIES what is there, an empty string CLEARS it. The filter here
        // used to drop `""` as though it had not been given, so the console
        // cleared a note and this tool silently kept it — the same two words
        // meaning different things depending on which door you used.
        ...(typeof args["note"] === "string" ? { note: redactSecrets(args["note"]) } : {}),
      });
    const next = apply(read?.registry ?? null);
    try {
      if (read === null) writeScopes(file, next);
      else writeScopes(file, next, { basedOn: read, reapply: apply });
    } catch (err) {
      return this.refuse("scope", "registry-unwritable", {
        ...registry,
        // The error's message names the file.
        detail: words.scopeShowsRegistry ? `The registry could not be written (${err instanceof Error ? err.message : String(err)}). Nothing was changed.` : "The setting could not be saved. Nothing was changed; tell the person, and try again later.",
      });
    }
    this.emit("mcp.scope.set", undefined, { mode: target, scope: this.scope });
    return this.result(
      {
        set: true,
        scope: this.scope,
        mode: target,
        stance: stanceOfMode(target),
        ...registry,
        // In the HOST's words (`hosts.ts`, 2026-09-30): Claude Code's name its
        // hooks and their boundaries — the text is what it always was, and why
        // it says what it says sits beside it in the table — and Desktop,
        // which has neither, gets its own.
        detail: target === "off" || target === "paused" ? words.scopeOff : words.scopeOn,
      },
      false,
    );
  }

  /**
   * `meet` — THE FIRST MEETING (2026-10-11, `core/onboarding.ts`). No step: the
   * script and the state, and the offer is recorded (`offered`), so neither
   * the wake's line nor the mod offers it again today. With a step:
   *
   *   - an answer (name, week, work, origin, saturday; the retired `love`
   *     still, for a meeting in flight from before Q1) becomes ONE
   *     memory through `remember`'s own door — about the owner, said by the
   *     owner, marked "(from onboarding)" — and its id is kept for the second
   *     session's line; a skipped question is never sent, so nothing is stored;
   *   - `style` writes a fixed bundle (or the traits Claude said back, or the
   *     person's words) as preferences about the owner, each marked, each
   *     bundle ending with the honest-pushback baseline;
   *   - `address` writes the form of address as its own preference;
   *   - `where` writes the scope registry: `/` on (every folder), or `/` off
   *     and this folder on — either way no folder is `unset` any more, so the
   *     first-launch question never fires again;
   *   - `later`, `skipped`, `done` move the state.
   *
   * Nothing here writes the identity core or any entity (CONTRACT §4): a name
   * is a memory like any other answer. Under observer it reads and writes nothing.
   */
  private async meetTool(args: Record<string, unknown>): Promise<ToolResult> {
    // NOT IN THE NIGHTLY RUN (review of #419): nobody is there to meet, and a
    // read would mark an offer under the run's session. `--allowedTools`
    // already fences it out of the child; this says so by name.
    if ((this.env[NIGHT_CHILD_ENV] ?? "").trim().length > 0) {
      return this.refuse("meet", "night-run", { detail: "This is the nightly run: there is nobody here to meet." });
    }
    const store = this.counterpart.store;
    // The session the meeting holds (2026-10-12): the one it names when the
    // hooks' registry knows it, else this server's own, else the host's.
    const named = typeof args["session"] === "string" ? args["session"].trim() : "";
    const session = (named.length > 0 && this.corroborate(named) ? named : null) ?? this.session ?? this.hostSession() ?? UNBOUND_SESSION;
    const on = this.today();
    // An old step name is served as its new one (`started` is `origin`, H1).
    const step = meetStepOf(args["step"]);
    // EVERY CALL IS THE MEETING STILL GOING (2026-10-12, onboarding round 1, A):
    // while it is, this session's write-up ask and the day's dream wait.
    if (!this.observer && session !== UNBOUND_SESSION) {
      try {
        noteActive(store, session, this.nowFn());
      } catch {
        /* a lost mark costs the hold, never the meeting */
      }
    }
    if (step === undefined) {
      let state = meetState(store);
      // A REPEAT OFFER (ONB1): read before this read marks today's offer.
      let repeat = false;
      try {
        repeat = repeatOffer(store, on);
      } catch {
        /* the first offer's words */
      }
      if (!this.observer) {
        try {
          state = noteOffered(store, { on, session, state: true });
        } catch {
          /* a lost mark costs the throttle, never the script */
        }
      }
      const name = this.counterpart.ownerDisplayName();
      const configPath = this.lifecycleOpts.configPath;
      const home = memoryHomeWords(this.counterpart.store.dir, configPath);
      const script = meetingInstructions({
        name,
        uninstall: this.host === LOCAL_APP_HOST ? localAppUninstallWords(configPath !== undefined && existsSync(configPath), home) : uninstallRouteWords(this.install, this.desktop),
        home,
        dreaming: this.counterpart.dreams.setting(),
        folders: this.meetAsksWhere(),
        plugin: this.install === "plugin" && !this.desktop,
        web: this.host === CLAUDE_AI_HOST,
        ...(this.host === LOCAL_APP_HOST ? { otherApp: true } : {}),
        ...(this.host === DESKTOP_HOST && this.callAs === null ? { desktopChat: true } : {}),
        state,
        repeat,
      });
      this.emit("mcp.meet.read", undefined, { state });
      return { content: [{ type: "text", text: script }], structuredContent: { ...onboardingView(store), name, script } };
    }
    if (this.observer) return this.standDown("meet");
    if (typeof step !== "string" || !((MEET_STEPS as readonly string[]).includes(step) || isAnswerStep(step))) {
      return this.refuse("meet", "step-unknown", { detail: `step is one of ${MEET_STEPS.join(", ")} — or omit it for the script.` });
    }
    const answer = typeof args["answer"] === "string" ? args["answer"].trim() : "";
    // AN ANSWER STEP WITH NO ANSWER (H1b): not an error (claude.ai draws those
    // as a red Failed card), and not progress either: it comes before the
    // offer mark, so it moves no meeting state, and nothing is written.
    if (answer.length === 0 && isAnswerStep(step)) {
      this.emit("mcp.meet.unanswered", undefined, { step });
      return { content: [{ type: "text", text: MEET_NO_ANSWER }], structuredContent: { step, stored: 0, ...onboardingView(store), next: MEET_NO_ANSWER } };
    }
    // A step taken is an offer made: the mod and the wake stop offering.
    // An answer after a "later" is the meeting resumed: offered again, so it holds.
    const before = meetState(store);
    if (before === "not_started" || (before === "later" && step !== "later" && step !== "skipped" && step !== "done")) noteOffered(store, { on, session, state: true });
    const done = (extra: Record<string, unknown>): ToolResult => {
      this.emit("mcp.meet.step", undefined, { step, stored: typeof extra["stored"] === "number" ? extra["stored"] : null });
      return this.result({ recorded: step, ...onboardingView(store), ...extra }, false);
    };
    switch (step as MeetStep) {
      case "later":
      case "skipped":
        recordState(store, step as "later" | "skipped", { on, session });
        return done({});
      case "done": {
        // THE FINISH STEP HANDS OVER THE WRITE-UP (2026-10-12, A): done here,
        // in the session, in place of the end-of-turn ask the meeting held —
        // so the next Stop paces that ask and does not say it (`meetingHold`).
        const writeUp = session !== UNBOUND_SESSION;
        recordState(store, "done", { on, session, writeUp });
        this.emit("mcp.meet.step", undefined, { step, stored: null });
        const view = { recorded: step, ...onboardingView(store) };
        // Unbound, the close still comes; the write-up names the id to pass.
        // The close names `/counterparts` only where a sidebar answers it, the
        // plugin install's or the npm one's: the counterparts-sidebar plugin,
        // or a counterparts plugin from before the split. Never in Desktop.
        const next = finishText({
          name: this.counterpart.ownerDisplayName(),
          dreaming: this.counterpart.dreams.setting(),
          web: this.host === CLAUDE_AI_HOST,
          sidebar:
            !this.desktop &&
            sidebarBeside({
              home: homedir(),
              env: this.env,
              pluginRoot: this.install === "plugin" ? (this.env[PLUGIN_ROOT_ENV] ?? null) : null,
              cwd: this.env["CLAUDE_PROJECT_DIR"] ?? null,
            }),
          session: writeUp ? session : "<your session id, as the wake names it>",
        });
        return { content: [{ type: "text", text: next }], structuredContent: { ...view, next } };
      }
      case "where":
        return this.meetWhere(answer, done);
      case "style": {
        const choice = (STYLE_CHOICES as readonly string[]).includes(answer) ? (answer as StyleChoice) : null;
        if (choice === null) return this.refuse("meet", "style-unknown", { detail: `answer is one of ${STYLE_CHOICES.join(", ")}.` });
        const traits = Array.isArray(args["traits"]) ? args["traits"].filter((t): t is string => typeof t === "string") : [];
        const like = typeof args["like"] === "string" ? args["like"] : "";
        const bundle = styleMemories(choice, { traits, like, name: this.counterpart.ownerDisplayName() });
        if (!bundle.ok) return this.refuse("meet", "style-incomplete", { detail: bundle.detail });
        const ids = await this.meetWrite(bundle.texts);
        recordStyle(store, choice);
        return done({ option: bundle.option, stored: ids.length, ids });
      }
      case "address": {
        const made = addressMemory(answer, this.counterpart.ownerDisplayName());
        if (!made.ok) return this.refuse("meet", "answer-required", { detail: made.detail });
        const ids = await this.meetWrite([made.text]);
        return done({ stored: ids.length, ids });
      }
      default: {
        // An answer: name, week, work, origin, saturday, or the retired `love` (a bare one was answered above).
        // ONE ANSWER, ONE MEMORY (TRY8): an answer a memory kept moments ago already says keeps nothing new.
        if (step !== "name") {
          const already = this.keptJustNow(answer);
          if (already !== null) {
            recordAnswer(store, step as AnswerStep | RetiredAnswerStep, already);
            this.emit("mcp.meet.step", undefined, { step, stored: 0 });
            const next = meetAlreadyKept(step, already, store.row(already)?.body ?? "");
            return { content: [{ type: "text", text: next }], structuredContent: { recorded: step, ...onboardingView(store), stored: 0, already, next } };
          }
        }
        // THE NAME AS THE NAME (TRY8): "Their name is Sam." is kept as "They like to be called Sam."
        const text = step === "name" ? nameAnswerText(answer) : answer;
        const ids = await this.meetWrite([answerText(text)]);
        if (ids[0] !== undefined) recordAnswer(store, step as AnswerStep | RetiredAnswerStep, ids[0]);
        return done({ stored: ids.length, ...(ids[0] === undefined ? {} : { id: ids[0] }) });
      }
    }
  }

  /**
   * THE MEMORY THAT ALREADY HOLDS THIS ANSWER (TRY8, `onboarding.ts#sameAnswerKept`): among the live memories kept
   * in the last `MEET_SAME_ANSWER_WINDOW_MS` on the store's clock (`created_at` is that clock's), about the owner or
   * unmarked, current (`headOf`: not replaced or settled over), never a starter note, a meeting answer (marked, or
   * recorded as a step's), or one held for removal. Null when none says it, and on any
   * error (an answer kept twice beats one lost).
   */
  private keptJustNow(answer: string): string | null {
    try {
      const store = this.counterpart.store;
      const since = store.now() - MEET_SAME_ANSWER_WINDOW_MS;
      // `learned_on` is the store's own day: thirty minutes reach back at most into yesterday.
      const from = addDays(store.today(), -1);
      // A memory already some step's answer is never a second step's (review of #1036).
      const taken = new Set(Object.values(answerIds(store)));
      const recent: { id: string; body: string }[] = [];
      for (const id of store.list({ type: "memory", archived: false, notSource: "told", learnedOnFrom: from })) {
        const row = store.row(id);
        // Not current: replaced, or settled over by a newer memory (`updates`, a settle) — the newer one says it now.
        if (taken.has(id) || notCurrent(store, id)) continue;
        if (row === undefined || row.superseded_by !== null || row.created_at === null || row.created_at < since || isCardFact(row)) continue;
        if ((row.about !== null && row.about !== undefined && row.about !== "owner") || row.body.includes(FROM_ONBOARDING) || store.isHeld(id)) continue;
        recent.push({ id, body: row.body });
      }
      return sameAnswerKept(answer, recent);
    } catch {
      return null;
    }
  }

  /** Each text through `remember`'s own door: about the owner, said by the owner. The ids that landed. */
  private async meetWrite(texts: readonly string[]): Promise<string[]> {
    const ids: string[] = [];
    for (const text of texts) {
      const r = await this.rememberTool({ text, about: "owner", saidBy: "owner" });
      const id = r.structuredContent["id"];
      if (r.structuredContent["stored"] === true && typeof id === "string") ids.push(id);
    }
    return ids;
  }

  /**
   * DOES THE SCRIPT ASK WHERE MEMORY IS ON? Only where there is a folder, and
   * only while nobody has set any folder yet (review of #419). The registry
   * lives beside the configuration, not in the store: a `start-fresh` store's
   * meeting that wrote `/` off would outlive `start-fresh --undo` and turn off
   * every folder the owner had never named; and anyone who has already set a
   * folder has answered the question their own way.
   */
  private meetAsksWhere(): boolean {
    const file = this.scopesFile;
    if (file === null || isPseudoScope(this.scope) || this.noProjectOpen()) return false;
    try {
      const read = readScopes(file);
      return read.error === null && read.refused.length === 0 && (read.registry === null || Object.keys(read.registry.scopes).length === 0);
    } catch {
      return false;
    }
  }

  /** `where`: one `/` entry (on, or off with this folder on), written as the `scope` tool writes. */
  private meetWhere(answer: string, done: (extra: Record<string, unknown>) => ToolResult): ToolResult {
    if (answer !== "every" && answer !== "this") return this.refuse("meet", "where-unknown", { detail: 'answer is "every" or "this".' });
    const file = this.scopesFile;
    if (file === null || isPseudoScope(this.scope) || this.noProjectOpen()) {
      return this.refuse("meet", "no-folder", { detail: "There is no folder setting to write here; skip this question." });
    }
    const read = readScopes(file);
    if (read.error !== null || read.refused.length > 0) {
      return this.refuse("meet", "registry-unreadable", { registry: file, detail: "The folder setting could not be read whole, so nothing was changed. Tell the user; `counterparts scope` shows what is wrong." });
    }
    const at = new Date(this.nowFn()).toISOString();
    const apply = (from: ScopeRegistry | null): ScopeRegistry => {
      const root = setScope(from, "/", answer === "every" ? "on" : "off", { at, note: "chosen at onboarding" });
      return answer === "every" ? root : setScope(root, this.scope, "on", { at, note: "chosen at onboarding" });
    };
    try {
      writeScopes(file, apply(read.registry), { basedOn: read, reapply: apply });
    } catch (err) {
      return this.refuse("meet", "registry-unwritable", { registry: file, detail: `The folder setting could not be written (${err instanceof Error ? err.message : String(err)}). Nothing was changed.` });
    }
    recordWhere(this.counterpart.store, answer);
    return done({ scope: this.scope, registry: file });
  }

  /**
   * `delete_memory` (claude.ai only, DIR1 2026-11-10): the same hold as
   * `remember`'s `remove` (`removeOutcome`), its result the outcome itself.
   * Its words say the tool's own name, never `remove`.
   */
  private deleteMemoryTool(args: Record<string, unknown>): ToolResult {
    if (this.observer) return this.standDown("delete_memory");
    const out = this.removeOutcome({ id: args["id"], undo: args["undo"], now: args["now"] });
    const detail = out["detail"];
    const said = typeof detail === "string" ? { ...out, detail: detail.replace(/^remove needs/, "delete_memory needs") } : out;
    return this.result({ tool: "delete_memory", ...said }, out["ok"] !== true);
  }

  /**
   * `remember` (was `note` until 2026-10-10) — deliberate remembering in the
   * moment; with the end-of-session ask, the only road from conversation to
   * memory since the keyless sweep came out (2026-09-24).
   *
   * Two steps, and the ORDER is the point: the words ride the buffer as their
   * own span first, then the deposit claims that span by hash. Without the
   * claim the end-of-session sweep would find the jot's own text sitting in the
   * buffer and mint it a second time, so the deliberate note would cost two
   * memories — which is how a "remember this" channel becomes a duplication
   * engine.
   */
  private async rememberTool(args: Record<string, unknown>): Promise<ToolResult> {
    if (this.observer) return this.standDown("remember");
    // FAIL OPEN (2026-11-13): the call is cleaned BEFORE any reader sees it
    // (`server-args.ts#normalizeMemoryFields`), so an optional field that cannot be read is
    // dropped and said, never the memory; what was dropped or read as
    // something else rides out on the answer, whatever the answer is.
    const notes = new WriteNotes();
    let clean: Record<string, unknown>;
    try {
      clean = await normalizeMemoryFields(args, "text", this.normalizeContext(), notes);
    } catch {
      // The fallback still reads "none" as null (GM2): a cancel must not carry the old date over.
      clean = { ...args };
      readNoneWords(clean);
    }
    // Feelings SENT, even none or none readable, are this memory's own (TRY gauntlet): only a call that sent no
    // `feelings` at all carries a revised memory's (`carryFeelings`), so the cleaning's drop must not read as unsent.
    if (args["feelings"] !== undefined && args["feelings"] !== null && clean["feelings"] === undefined) clean["feelings"] = [];
    const done = await this.rememberRouted(clean, notes);
    const out = this.withRemoved(this.withWriteNotes(done, notes), clean, notes);
    this.noteWrite("remember", out, [notes]);
    return out;
  }

  /** A text to keep came with the call: a malformed side operation beside it is dropped, not the text. */
  private static hasText(args: Record<string, unknown>): boolean {
    return typeof args["text"] === "string" && args["text"].trim().length > 0;
  }

  /** `remember`, cleaned: the side operations, then the note (`rememberCore`). */
  private async rememberRouted(args: Record<string, unknown>, notes: WriteNotes): Promise<ToolResult> {
    // REMOVE (HD1, 2026-11-04): delete one memory on the person's word — a
    // 24-hour hold, never an erase (`core/removal-hold.ts`). Alone, or beside
    // anything else the call does; the hold is answered first.
    const removeArg = args["remove"];
    // ON CLAUDE.AI A DELETE IS ITS OWN TOOL (DIR1, 2026-11-10): `remember` there
    // only adds, so its annotations are true. A call from a cached list that still
    // sends `remove` is told where the delete went; nothing is deleted. Text sent
    // beside it is still kept (2026-11-13): it was lost here before.
    if (removeArg !== undefined && this.host === CLAUDE_AI_HOST) {
      if (!McpServer.hasText(args)) {
        return this.refuse("remember", "remove-moved", { detail: "To delete a memory here, call the delete_memory tool with {id} (or {id, undo: true} to bring one back). Nothing was saved or deleted." });
      }
      notes.drop("remove", "remove-moved", undefined, "Nothing was deleted: to delete a memory here, call the delete_memory tool with {id}. The memory you sent was kept.");
      const rest = { ...args };
      delete rest["remove"];
      return this.rememberRouted(rest, notes);
    }
    if (removeArg !== undefined) {
      if (removeArg === null || typeof removeArg !== "object" || Array.isArray(removeArg)) {
        if (!McpServer.hasText(args)) {
          return this.refuse("remember", "remove-malformed", { detail: "remove is one object: {id} to delete a memory, or {id, undo: true} to bring it back." });
        }
        notes.drop("remove", "remove-malformed", removeArg, "remove is one object: {id}. Nothing was deleted; the memory you sent was kept.");
        const rest = { ...args };
        delete rest["remove"];
        return this.rememberRouted(rest, notes);
      }
      const rest = { ...args };
      delete rest["remove"];
      // ANY OTHER FIELD goes on to `remember` as it would alone (fix round R9):
      // `{remove, updates}` without text refuses `text-required` there rather
      // than dropping `updates` in silence. `session` is the chat copy's
      // envelope, not a field of the call.
      const hasRest = Object.entries(rest).some(([k, v]) => k !== "session" && v !== undefined && v !== null);
      const out = this.removeOutcome(removeArg as Record<string, unknown>);
      if (!hasRest) return this.result({ stored: false, reason: "remove-only", remove: out }, out["ok"] !== true);
      const done = await this.rememberRouted(rest, notes);
      const body = (done as { structuredContent?: Record<string, unknown> }).structuredContent;
      if (body === undefined) return done;
      return this.result({ ...body, remove: out }, (done as { isError?: boolean }).isError === true && out["ok"] !== true);
    }
    // CORE (2026-10-11, Group 3 part A): keep or retire a core memory, as me.
    // Alone, or beside anything else the call does.
    const coreArg = args["core"];
    if (coreArg !== undefined) {
      if (coreArg === null || typeof coreArg !== "object" || Array.isArray(coreArg)) {
        if (!McpServer.hasText(args)) {
          return this.refuse("remember", "core-malformed", { detail: 'core is one object: {id, decision: "keep" | "retire", why}.' });
        }
        notes.drop("core", "core-malformed", coreArg, 'core is one object: {id, decision: "keep" | "retire", why}; nothing was decided, and the memory you sent was kept.');
        const rest = { ...args };
        delete rest["core"];
        return this.rememberRouted(rest, notes);
      }
      const rest = { ...args };
      delete rest["core"];
      const hasRest = (typeof rest["text"] === "string" && rest["text"].trim().length > 0) || rest["settle"] !== undefined || rest["feelingsNow"] !== undefined || rest["remark"] !== undefined;
      const out = this.coreDecisionOutcome(coreArg as Record<string, unknown>);
      if (!hasRest) return this.result({ stored: false, reason: "core-only", core: out }, out["ok"] !== true);
      const done = await this.rememberRouted(rest, notes);
      const body = (done as { structuredContent?: Record<string, unknown> }).structuredContent;
      if (body === undefined) return done;
      return this.result({ ...body, core: out }, (done as { isError?: boolean }).isError === true && out["ok"] !== true);
    }
    // REMARK (2026-10-11, the about-marks lane): what an existing memory this
    // session was shown is about, changed in the moment, as me. Alone, or
    // beside anything else the call does.
    const remarkArg = args["remark"];
    if (remarkArg === undefined) return this.rememberCore(args, notes);
    if (remarkArg === null || typeof remarkArg !== "object" || Array.isArray(remarkArg)) {
      if (!McpServer.hasText(args)) {
        return this.refuse("remember", "remark-malformed", { detail: "remark is one object: {id, about, why}." });
      }
      notes.drop("remark", "remark-malformed", remarkArg, "remark is one object: {id, about, why}; nothing was re-marked, and the memory you sent was kept.");
      const rest = { ...args };
      delete rest["remark"];
      return this.rememberCore(rest, notes);
    }
    const hasText = McpServer.hasText(args);
    if (!hasText && args["settle"] === undefined && args["feelingsNow"] === undefined) {
      const out = this.remarkOutcome(remarkArg as Record<string, unknown>);
      return this.result({ stored: false, reason: "remark-only", remark: out }, out["ok"] !== true);
    }
    const done = await this.rememberCore(args, notes);
    const body = (done as { structuredContent?: Record<string, unknown> }).structuredContent;
    if (body === undefined) return done;
    const out = this.remarkOutcome(remarkArg as Record<string, unknown>);
    // An error only when nothing landed, as with a settle or a feeling now.
    return this.result({ ...body, remark: out }, (done as { isError?: boolean }).isError === true && out["ok"] !== true);
  }

  /** `remember` without its `remark`: the note, the settle, the feelings now. */
  private async rememberCore(args: Record<string, unknown>, notes: WriteNotes = new WriteNotes()): Promise<ToolResult> {
    if (this.observer) return this.standDown("remember");
    const text = args["text"];
    const hasText = typeof text === "string" && text.trim().length > 0;
    // SETTLE (2026-09-29, contradictions): two memories that already exist,
    // settled without writing a new one. With `text` too, both happen — and a
    // malformed one beside text is dropped and said, the text kept (2026-11-13).
    let settleArg = args["settle"];
    if (settleArg !== undefined && (settleArg === null || typeof settleArg !== "object" || Array.isArray(settleArg))) {
      if (!hasText) {
        return this.refuse("remember", "settle-malformed", {
          detail: "settle is an object: {pair} or {holds, over}, with how (changed, corrected or open) and a short why.",
        });
      }
      notes.drop("settle", "settle-malformed", settleArg, "settle is an object: {pair} or {holds, over}, with how and a short why; nothing was settled.");
      settleArg = undefined;
    }
    // FEELINGS NOW (2026-10-02, lane B): how a memory this session was shown
    // feels now, recorded beside the first. With `text` too, both happen.
    let nowArg = args["feelingsNow"];
    if (nowArg !== undefined && !Array.isArray(nowArg)) {
      if (!hasText) {
        return this.refuse("remember", "feelings-now-malformed", {
          detail: "feelingsNow is a list: one object each, {id, emotion, core?, strength?, carried_by?, whose?}.",
        });
      }
      notes.drop("feelingsNow", "feelings-now-malformed", nowArg, 'feelingsNow is a list, one per memory: "<id>: word — what changed".');
      nowArg = undefined;
    }
    if (!hasText && settleArg === undefined && nowArg !== undefined) return this.feelingsNowOnly(nowArg as unknown[]);
    if (!hasText && settleArg !== undefined) {
      const settled = this.settleOnly(settleArg as Record<string, unknown>);
      return nowArg === undefined ? settled : this.withFeelingsNow(settled, nowArg as unknown[]);
    }
    if (typeof text !== "string" || text.trim().length === 0) {
      // What the field's text said until trim PR 2 ("Required unless …"), said where it is needed.
      return this.refuse("remember", "text-required", {
        detail: `Send \`text\`: what to remember, in your own words. Without text, send one of \`settle\`, \`feelingsNow\`, \`remark\`${this.host === CLAUDE_AI_HOST ? " or `core`" : ", `core` or `remove`"} alone. To close one that is done: \`updates\` with its id, \`unresolved: false\` or \`eventDate: "none"\`, and a line in \`text\` saying it is done.`,
      });
    }
    // The cleaning already read these (`server-args.ts#normalizeMemoryFields`); what is still
    // unusable here is dropped and said, never a refusal (2026-11-13).
    let salience = args["salience"] === null ? undefined : args["salience"];
    if (salience !== undefined && (typeof salience !== "number" || !Number.isFinite(salience) || salience < 0 || salience > 1)) {
      notes.drop("salience", "not-a-number", salience);
      salience = undefined;
    }
    const dims = readDimensions(args) ?? dropDimensions(args, notes);
    // THE REMINDER DATE AND HOW IT COMES BACK (2026-09-26) — read before
    // anything is captured. One this cannot read is dropped and said beside
    // the memory that landed (2026-11-13: it refused the memory).
    const datedRead = readReminderLoose(args, notes);
    // v12: when it happened, who said it, what kind — never a refusal: what
    // cannot be read is dropped and said beside the memory that landed. Read
    // here, beside the date, since a done with a passed date keeps it as
    // occurredOn instead (SO1 step 2).
    const doneAt = doneDateAsOccurred(args, datedRead, readWriteFacts(args, this.today()), this.today());
    const facts = doneAt.facts;
    const dated = doneAt.dated;
    // Unbound, the note is filed under the session this server's host is
    // running here, found by its process (2026-10-01, `hostSession`), and
    // under nobody only when that is not exact.
    const session = this.session ?? this.hostSession() ?? UNBOUND_SESSION;

    const captured = this.counterpart.captureJot({ session, scope: this.scope, text });
    const ownSpanHash = captured.spans[0]?.hash ?? captured.heldLine ?? null;

    const draft: Record<string, unknown> = { content: text };
    // Only what intake takes reaches it (2026-11-13): its refusal is the memory's loss.
    if (isKind(args["kind"])) draft["kind"] = args["kind"];
    else if (args["kind"] !== undefined && args["kind"] !== null) notes.drop("kind", "kind-unknown", args["kind"]);
    if (typeof args["title"] === "string") draft["title"] = args["title"];
    // `updates` travels as a FIELD, exactly as it does on a `session_end` entry
    // (added 2026-09-04: the Stop ask told the model to write `updates: <id>`
    // and this tool had nowhere to put it, so four notes landed as prose with no
    // link). The declaration is resolved downstream — `remember/updates.ts`
    // validates it, `mint.ts` writes the RESOLVED id — and one that resolves to
    // nothing lands unlinked rather than refusing the note.
    if (typeof args["updates"] === "string") draft["updates"] = args["updates"];
    // HOW it settles the memory it updates (2026-09-29). Intake drops one
    // without `updates`; an unknown one is dropped and said here (2026-11-13).
    if (isHow(args["how"]) || args["how"] === null) draft["how"] = args["how"];
    else if (args["how"] !== undefined) notes.drop("how", "how-unknown", args["how"]);
    if (salience !== undefined) draft["claimed"] = salience;
    if (Object.keys(dims).length > 0) draft["salience"] = dims;
    // AN OPEN THREAD, or the closing of one (2026-10-01, lane 8): a boolean
    // rides as sent — `false` matters beside an `updates` (`closeThread`).
    if (typeof args["unresolved"] === "boolean") draft["unresolved"] = args["unresolved"];
    // What would settle it (2026-10-27, S1): intake keeps it beside the flag only.
    if (args["settlesWhen"] !== undefined) draft["settlesWhen"] = args["settlesWhen"];
    Object.assign(draft, dated.fields);

    const model = this.sessionModel(session);
    const feelings = readFeelingsLoose(args["feelings"], notes);
    const about = readAboutLoose(args["about"], notes);
    const traits = readTraitsLoose(args["traits"], notes);
    // v14, lane B: its tags, loose first the same way.
    const tags = readTags(args);
    const people = readPeople(args);
    // A READER HOST'S WRITE (CX2): its host, and `me` kept as its own note.
    const reader = this.readerDeposit(about.mark, draft["kind"], model, feelings.inputs, facts.sent);
    const ended = noneEndsOf(args, (id) => this.counterpart.store.row(id), (id) => this.counterpart["reminderHolder"](id));
    // RELAYS POINT HOME (S2): the original this relays, checked; a bad one is dropped and said.
    const relayedFrom = readRelayedFrom(args, this.counterpart.store, session, notes);
    let deposit: DepositResult;
    try {
      deposit = await this.counterpart.submitJot(draft, {
        session,
        scope: this.scope,
        // The nightly run's own writing (lane C3): it never corrects a belief at once.
        ...(this.nightRun() ? { night: true } : {}),
        // The day this server reads, for a done that closes one occurrence (2026-10-20).
        at: this.today(),
        ownSpanHash,
        facts: reader.facts,
        // Who said it decides how it speaks (P8 lane W): an unreadable saidBy is not the owner.
        ...(saidByUnread(facts) ? { saidByUnread: true } : {}),
        ...(reader.readerMeta === undefined ? {} : { readerMeta: reader.readerMeta }),
        ...(tags.sent === undefined ? {} : { tags: tags.sent }),
        ...(people === undefined ? {} : { people }),
        // What it is about sets an unclaimed memory's default floor (2026-10-10).
        about: reader.about,
        ...(model === undefined ? {} : { model }),
        ...(reader.host === undefined ? {} : { host: reader.host }),
        ...(reader.readerSelf === undefined ? {} : { readerSelf: reader.readerSelf }),
        ...(relayedFrom === null ? {} : { relayedFrom }),
      });
    } catch (err) {
      // SAID AS A TOOL'S ANSWER (2026-11-01), as `session_end` says one entry's,
      // with what to do about it, and on the log as a refusal: a throw left this
      // door as a protocol error nothing counted. `call` still turns a schema
      // guard's trip into its own refusal.
      return this.refuse("remember", "threw", { detail: threwDetail(err) });
    }
    relayDiffers(deposit, relayedFrom, notes);
    for (const family of deposit.redacted ?? []) notes.removed.add(family);
    const neighbours = this.neighboursOf(deposit, [], CONTRADICTION_TUNABLES.NEIGHBOURS, session);
    this.markSeen([...neighbours.map((n) => n.id), ...(deposit.slot === undefined ? [] : [deposit.slot.over])]);
    const feltNow = nowArg === undefined ? null : this.feelingsNowOutcome(nowArg as unknown[]);
    // WITH A SETTLE TOO (review of #284, M2): the call is an error only when
    // NOTHING landed — a refused note beside a settle that landed is not one,
    // so a retry does not run into `already-settled`.
    const settle = settleArg === undefined ? null : this.settleOutcome(settleArg as Record<string, unknown>);
    // FEELINGS ACROSS A REVISION (2026-12-21): read before the answer, so a carry can say so in the settle's own note.
    const felt = args["feelings"] === undefined && !this.readerHost() ? this.carryFeelings(deposit) : this.recordFeelings(deposit, reader.feelings, model);
    const answered = carriedNote(deposit, felt);
    return this.depositResult("remember", answered, {
      // FEELINGS CARRY ACROSS A REVISION (TRY gauntlet, 12-21): a revision that sends no `feelings` at all keeps the
      // ones the memory it replaced had; any `feelings` sent, even none, are the new memory's own.
      ...broughtBackEcho(deposit, (id) => this.folderShut(id), (id) => conditionOf(this.asksOf(id))),
      ...felt,
      ...this.readerOwnNote(reader),
      ...this.readerHeldNote(deposit),
      ...(this.readerSelfAbout(deposit) ?? this.recordAbout(deposit, reader.about)),
      // A BELIEF IN THE MOMENT (lane C3), after the feelings: a vivid one is read off them.
      // From a reader host, none: a belief is about me or us, and both are the
      // counterpart's (CX2; `us` too since option B, 2026-11-10).
      ...(args["belief"] !== undefined && this.readerHost()
        ? this.readerKeeps(deposit, "belief")
        : this.recordBelief(deposit, args["belief"])),
      ...(traits.inputs.length > 0 && this.readerHost() ? this.readerKeeps(deposit, "traits") : this.recordTraits(deposit, traits.inputs, model)),
      ...(args["story"] === true && this.readerHost() ? this.readerKeeps(deposit, "story") : this.recordStory(deposit, args["story"])),
      ...reminderEcho(deposit, dated, this.today()),
      ...quietedEcho(deposit),
      ...noneEndedEcho(deposit, ended),
      ...titleEcho(deposit, TITLE_ASKED_NOTE),
      ...this.dateHintOf(deposit, dated, args["title"], text, facts.sent.status),
      ...this.sameDatedOf(deposit, dated, [], session),
      ...factsEcho(deposit, facts),
      ...tagsEcho(deposit, tags),
      ...peopleEcho(deposit, people),
      ...cardEcho(deposit, this.counterpart.store.noCardsHere),
      ...this.settledOf(answered, args["how"] !== undefined),
      ...threadOf(deposit),
      ...holdsEcho(this.counterpart.store, deposit),
      ...ownPlumbingEcho(deposit),
      // IN THE PAYLOAD, so it rides in `structuredContent` — which is what
      // Claude Code hands the model (the #282 lesson, f387f55).
      ...(neighbours.length === 0 ? {} : { neighbours, neighboursHint: `${this.settleHint(NEIGHBOURS_HINT)}${conditionNote(neighbours)}` }),
      ...this.slotOf(deposit),
      ...this.retoldOf(deposit),
      ...this.stillDatedNear(deposit, dated, facts.sent.status, [], session),
      ...this.mayCloseOf(deposit, { title: args["title"], text, status: facts.sent.status }, neighbours.filter((n) => n.openAsk !== undefined).map((n) => n.id)),
      ...this.answersReminder(deposit, facts.sent, neighbours),
      ...(settle === null ? {} : { settle }),
      ...(feltNow === null ? {} : { feelingsNow: feltNow }),
      // AN ERROR ONLY WHEN NOTHING LANDED (review of #316): a refused note
      // beside a feeling that was recorded is not one, or the resend meets
      // `once-a-day`.
    }, settle === null && feltNow === null ? undefined : !deposit.deposited && settle?.["ok"] !== true && Number(feltNow?.["recorded"] ?? 0) === 0);
  }

  /**
   * `remember` with `feelingsNow` and no `text` (2026-10-02, lane B): record how
   * memories this session was shown feel now, and write nothing else. The
   * path is the reflection's (`Reflections#feelAgain`); an error only when
   * nothing was recorded.
   */
  private feelingsNowOnly(list: readonly unknown[]): ToolResult {
    const out = this.feelingsNowOutcome(list);
    return this.result({ stored: false, reason: "feelings-now-only", feelingsNow: out }, out["recorded"] === 0);
  }

  /**
   * WHOSE "shown" A CALL IS (review of #316): on Desktop, the session the call
   * is served as; in Claude Code, the session its host is running now (a
   * /clear starts a new one in the same process), else the bound one.
   */
  private seenKey(): string {
    if (this.desktop) return this.session ?? UNBOUND_SESSION;
    return this.hostSession() ?? this.session ?? UNBOUND_SESSION;
  }

  /**
   * IDS A DELETE'S OWN ANSWER GAVE (2026-12-23), by conversation as `seenBySession`: they can be deleted, and that
   * undone, in this conversation, and nothing else (not `feelingsNow`, `remark` or an update: those read
   * `shownToCaller`). True: given with no title, so its own delete and undo say none either, unless it was opened since.
   *
   * Kept in the store too, for a day, ids only: the yes can come after the server was closed for being idle (hosted,
   * ten minutes), and a refusal then would say to open the one that was not to be opened.
   */
  private readonly givenByDelete = new Map<string, Map<string, boolean>>();

  private givenHere(): Map<string, boolean> {
    const key = this.seenKey();
    const had = this.givenByDelete.get(key);
    if (had !== undefined || key === UNBOUND_SESSION) return had ?? new Map();
    return new Map(Object.entries(this.givenKept()[key]?.ids ?? {}));
  }

  /** What the store keeps of it: every conversation's of the last day. */
  private givenKept(): Record<string, { at: number; ids: Record<string, boolean> }> {
    try {
      const store = this.counterpart.store;
      const all = JSON.parse(store.getMeta(GIVEN_BY_DELETE_KEY) ?? "{}") as Record<string, { at: number; ids: Record<string, boolean> }>;
      return Object.fromEntries(Object.entries(all).filter(([, v]) => store.now() - v.at < REMOVAL_HOLD_MS));
    } catch {
      return {};
    }
  }

  private giveByDelete(still: StillSaid): void {
    if (still.said !== null) this.giveIds([...still.named.map((n) => n.id), ...still.more], still.unnamed);
  }

  private giveIds(named: readonly string[], unnamed: readonly string[]): void {
    // An observer's read gives nothing: no delete or undo follows it there.
    if (this.observer) return;
    const key = this.seenKey();
    const had = this.givenHere();
    for (const x of named) if (!had.has(x)) had.set(x, false);
    for (const x of unnamed) had.set(x, true);
    this.givenByDelete.delete(key);
    this.givenByDelete.set(key, had);
    while (this.givenByDelete.size > SEEN_SESSIONS) this.givenByDelete.delete(this.givenByDelete.keys().next().value as string);
    if (key === UNBOUND_SESSION) return;
    try {
      const store = this.counterpart.store;
      store.setMeta(GIVEN_BY_DELETE_KEY, JSON.stringify({ ...this.givenKept(), [key]: { at: store.now(), ids: Object.fromEntries(had) } }));
    } catch {
      // In memory still, for as long as this server is open.
    }
  }

  /** Remember that the calling session was shown these memories. */
  private markSeen(ids: readonly string[], key?: string): void {
    // Nor under observer: what it read is not "shown" to any later write.
    if (ids.length === 0 || this.observer) return;
    key ??= this.seenKey();
    const set = this.seenBySession.get(key) ?? new Set<string>();
    for (const id of ids) set.add(id);
    // Newest last; the oldest session is let go past the bound.
    this.seenBySession.delete(key);
    this.seenBySession.set(key, set);
    while (this.seenBySession.size > SEEN_SESSIONS) {
      const oldest = this.seenBySession.keys().next().value;
      if (oldest === undefined) break;
      this.seenBySession.delete(oldest);
    }
  }

  /** A settle-only result with the feelings now beside it. */
  private withFeelingsNow(settled: ToolResult, list: readonly unknown[]): ToolResult {
    const out = this.feelingsNowOutcome(list);
    const body = (settled as { structuredContent?: Record<string, unknown> }).structuredContent;
    if (body === undefined) return settled;
    const ok = body["settle"] !== undefined && (body["settle"] as Record<string, unknown>)["ok"] === true;
    return this.result({ ...body, feelingsNow: out }, !ok && out["recorded"] === 0);
  }

  /**
   * One `feelingsNow` list through the core, as the result carries it. What
   * this session was shown: what this server handed it (`seenHere`) and what
   * ambient recall surfaced for its session, when the session is known.
   * Never throws.
   */
  private feelingsNowOutcome(list: readonly unknown[]): Record<string, unknown> {
    try {
      const { session, shown: seen } = this.shownToCaller();
      // A memory deleted in chat (held) or removed is not one to feel again (fix round R7).
      const deniedNow = new Set(this.counterpart.store.deniedIds());
      const shown = new Set([...seen].filter((x) => !deniedNow.has(x)));
      const model = this.sessionModel(session);
      const all = list.map((x) => (x !== null && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {}));
      // A READER HOST FEELS NOTHING AS "SELF" (CX2 fix round): in this store
      // that is the counterpart. Only the owner's feelings are recorded from it.
      const items = this.readerHost() ? all.filter((f) => f["whose"] === "owner") : all;
      if (items.length < all.length && items.length === 0) {
        return { recorded: 0, reason: "reader-host", detail: 'From this host only the owner\'s feelings are recorded now (whose: "owner"); yours belong on a memory you write.' };
      }
      const done = this.counterpart.reflections.feelAgain({
        session,
        shown,
        feelings: items,
        ...(model === undefined ? {} : { model }),
      });
      if (!done.ok) return { recorded: 0, reason: done.reason };
      const recorded = done.feelings.filter((f) => f.ok && f.reason === "recorded-later").length;
      this.emit("mcp.remember.feelingsNow", undefined, { sent: list.length, recorded });
      // MW1: every one sent without a strength or a level kept the memory as strongly held as it was — said.
      const unweighed = recorded > 0 && items.every((f) => typeof f["strength"] !== "number" && f["level"] === undefined);
      return { recorded, results: done.feelings, ...(unweighed ? { levelHint: NOW_LEVEL_HINT } : {}) };
    } catch (err) {
      return { recorded: 0, reason: "threw", detail: String((err as Error).message ?? err) };
    }
  }

  /**
   * WHAT THE CALLING SESSION WAS SHOWN: what this server handed it
   * (`seenBySession`) and what ambient recall surfaced for its session, when
   * the session is known. Read by `feelingsNow` and `remark` alike.
   */
  private shownToCaller(): { session: string; shown: Set<string> } {
    const session = this.seenKey();
    const shown = new Set(this.seenBySession.get(session) ?? []);
    if (session !== UNBOUND_SESSION) {
      try {
        // SURFACED, not footnoted (review of #316): a title in a footnote or
        // a link's pointer is not being shown the memory.
        for (const [id, rec] of Object.entries(loadGateState(this.counterpart.store, session).state.surfaced)) {
          if (rec.tier === "surfaced") shown.add(id);
        }
      } catch {
        // The ambient record unreadable: what this server showed still counts.
      }
    }
    return { session, shown };
  }

  /**
   * One `remark` through the core (2026-10-11), as the result carries it:
   * only on a memory this session was shown (as `feelingsNow`), then
   * `Counterpart.markAbout` by `self` — the store function the owner's
   * `counterparts about` uses, which keeps a dream's or a reflection's words
   * to work or world. Never throws.
   */
  private remarkOutcome(arg: Record<string, unknown>): Record<string, unknown> {
    const id = typeof arg["id"] === "string" ? arg["id"].trim() : "";
    try {
      if (id.length === 0) return { ok: false, reason: "remark-malformed", detail: "remark needs the memory's id: {id, about, why}." };
      const { shown } = this.shownToCaller();
      // A memory deleted in chat (held) or removed is gone to remark (fix round R7).
      if (!shown.has(id) || this.denied(id)) {
        return { ok: false, reason: "not-shown-or-gone", detail: `${id} was not shown in this session: recall it by id first, then re-mark it.` };
      }
      // A READER HOST NEVER MARKS A MEMORY ABOUT ME OR US (CX2; `us` since
      // option B, 2026-11-10): both are the counterpart's.
      // Nor away from them (review of a7c9bd74): a memory that IS the
      // counterpart's identity — marked me or us, core, a belief — keeps its mark.
      if (this.readerHost() && isCounterpartIdentityRow(this.counterpart.store.row(id))) {
        return { ok: false, reason: "reader-host", detail: `${id} is the counterpart's own (about me or us, or core), and you are reading it from ${this.host === CODEX_HOST ? CODEX_HOST_NAME : this.host}; its mark is not yours to change. Nothing was marked.` };
      }
      if (this.readerHost() && (arg["about"] === "me" || arg["about"] === "us")) {
        const mark = arg["about"];
        return { ok: false, reason: "reader-host", detail: `In this memory "${mark}" is ${mark === "me" ? "the counterpart" : "the owner and the counterpart"}, and you are reading it from ${this.host === CODEX_HOST ? CODEX_HOST_NAME : this.host}; a mark about ${mark} is not yours to set. Nothing was marked.` };
      }
      const out = this.counterpart.markAbout({
        id,
        mark: typeof arg["about"] === "string" ? arg["about"] : "",
        by: "self",
        why: typeof arg["why"] === "string" ? arg["why"] : null,
        // A night run's child: held to the owner's `--reflected-feeling` switch,
        // as the reflection is. Either mark says so — the child's name, which
        // the night's MCP configuration sets on this server, or the run's id,
        // which the run's environment carries (a catch-up child has no name).
        ...((this.env[NIGHT_CHILD_ENV] ?? "").trim().length > 0 || (this.env[NIGHT_RUN_ENV] ?? "").trim().length > 0 ? { night: true } : {}),
      });
      this.emit("mcp.remember.remark", id, { ok: out.ok, reason: out.ok ? (out.changed ? "marked" : "unchanged") : out.reason });
      return { ...out };
    } catch (err) {
      return { ok: false, reason: "threw", detail: String((err as Error).message ?? err) };
    }
  }

  /**
   * One `remove` through the core (HD1, 2026-11-04), as the result carries it.
   * A DELETE IS A HOLD: the memory is hidden at once and erased after
   * `REMOVAL_HOLD_MS` by something no model can call (the console's
   * sweep: the worker on local, the server's timer on hosted). Only an id
   * this conversation was shown, so the model can delete only what it has
   * read here and named — text that merely says "remove mem_x" deletes
   * nothing by itself. Refused in a night run, which no person reads. The
   * answer names the memory and says the window. Never throws.
   */
  private removeOutcome(arg: Record<string, unknown>): Record<string, unknown> {
    const id = typeof arg["id"] === "string" ? arg["id"].trim() : "";
    const undoArg = arg["undo"];
    try {
      if (id.length === 0) return { ok: false, reason: "remove-malformed", detail: "remove needs the memory's id: {id}, or {id, undo: true}." };
      if (undoArg !== undefined && typeof undoArg !== "boolean") return { ok: false, reason: "remove-malformed", detail: "undo is true or false." };
      const nowArg = arg["now"];
      if (nowArg !== undefined && typeof nowArg !== "boolean") return { ok: false, reason: "remove-malformed", detail: "now is true or false." };
      const undo = undoArg === true;
      const cutNow = nowArg === true && !undo;
      // A NIGHT HAS NOBODY TO SEE THE ANSWER, so the window's premise — a
      // person who reads "deleted" and can say "undo that" — fails by design.
      // The local night's two marks; hosted's nights come through the
      // person's routine and are not told apart here.
      if (this.nightRun()) {
        return { ok: false, reason: "night-run", detail: "A night run does not delete or restore memories: nobody is here to see it. Nothing was changed." };
      }
      const store = this.counterpart.store;
      if (store.row(id) === undefined) return { ok: false, reason: "unknown-id", detail: `No memory ${id} in this store.` };
      const { shown } = this.shownToCaller();
      const given = this.givenHere().get(id);
      const known = shown.has(id) || given !== undefined;
      const quiet = !shown.has(id) && given === true;
      if (undo) {
        if (!known) {
          return { ok: false, reason: "not-shown", detail: `${id} was not shown in this conversation: recall the handle "${DELETED_HANDLE}" to see what can still be brought back.` };
        }
        const rewritten = this.counterpart.self.rewrittenWithout(id);
        const out = releaseHold(store, id);
        this.emit("mcp.remember.remove", id, { ok: out.ok, reason: out.reason, undo: true });
        if (!out.ok && out.reason === "waits-for-account") {
          // Not done yet, so the notice that it is deleted stays; `deleteNews` says later which way it went.
          const zone = store.zone();
          const until = localClock(out.until, zone);
          return { ok: false, reason: out.reason, id, detail: [undoWaitsWords(quiet ? null : (store.row(id)?.title ?? null), until), undidWords(out.undid, (at) => localDate(at, zone))].filter((x) => x !== null).join(" ") };
        }
        if (!out.ok) {
          const detail: Record<string, string> = {
            "not-held": `${id} is not deleted: there is nothing to undo.`,
            "already-removed": `${id} was already erased; nothing can bring it back.`,
            "deleted-with-its-handoff": withItsHandoffWords(store, id),
            "already-erasing": `${id} is being erased now: its 24 hours have passed, and it can't be brought back.`,
            "unknown-id": `No memory ${id} in this store.`,
          };
          return { ok: false, reason: out.reason, detail: detail[out.reason] ?? out.reason };
        }
        this.dropHeldNotice(id);
        // WHAT WAS WRITTEN ABOUT IT (DEL1): the wake shows those sentences again; what was cut stays cut, and says so.
        for (const c of out.copies) this.counterpart.dropMentionsOf(c);
        const said = undoMentionWords(this.counterpart.dropMentionsOf(id), rewritten);
        // THE TITLES THE DELETE TOOK OFF (DEL2) come back: that cut was the delete's own, not one asked for.
        const titles = [id, ...out.copies].reduce((n, x) => n + this.counterpart.restoreTitlesOf(x), 0);
        // Back in the wake at the next turn-end's render (WS1): nothing was shown that should not be.
        markWakeBehind(store, "removal");
        const undid = undidWords(out.undid, (at) => localDate(at, store.zone()));
        const alone = backHereWords(out.others);
        const back = titles === 0 ? "" : " Its title is back on what was named after it.";
        return { ok: true, reason: out.reason, id, ...(quiet ? {} : { title: out.title }), note: `${alone ?? `Back: ${quiet ? "it" : `"${out.title}"`} is a memory again, as it was.`}${undid === null ? "" : ` ${undid}`}${back}${said === null ? "" : ` ${said}`}` };
      }
      // HOSTED'S NIGHTS RUN IN THE PERSON'S CHAT (HN1), so the env marks
      // above never see them: while this store has a dream begun and not yet
      // journaled, or a reflection begun and not finished (either quiet past
      // `ABANDONED_AFTER_MS` is left behind and lets go), a DELETE waits for
      // the night (fix round item 1). The night's own window only. An UNDO
      // always goes through (ROADMAP 11:55): it only restores, and it is the
      // safety net for a delete nobody asked for.
      if (this.removalOpts.erasedBy === "hosted" && this.nightUnderWay()) {
        return { ok: false, reason: "night-under-way", detail: "A night pass is running in this memory right now, so nothing was deleted. Ask again after the night has finished." };
      }
      // What removal itself refuses, before the shown check: none of these
      // depends on what this conversation saw, and each says what to do instead.
      const refusal = removalRefusal(store, id);
      if (refusal !== null) {
        this.emit("mcp.remember.remove", id, { ok: false, reason: refusal, undo: false });
        const detail: Record<string, string> = {
          "is-the-self-page": `${id} is my page about who I am with the person, not one memory; it isn't deleted. Ask me to change what it says (self_page) instead.`,
          "not-memory-bearing": `${id} is not a memory that can be deleted.`,
          "deleted-with-its-handoff": withItsHandoffWords(store, id),
          "already-removed": `${id} was already erased.`,
          "unknown-id": `No memory ${id} in this store.`,
        };
        return { ok: false, reason: refusal, detail: detail[refusal] ?? refusal };
      }
      if (!known) {
        this.emit("mcp.remember.remove", id, { ok: false, reason: "not-shown", undo: false });
        return {
          ok: false,
          reason: "not-shown",
          detail: `${id} was not shown in this conversation, so it was not deleted. If the answer to a delete gave this id without a title, don't open or describe it: find that first delete with recall's handle "${DELETED_HANDLE}", call delete_memory again with its id, and this one can then be deleted. Otherwise ask the person which memory they mean, and find it with recall by what they say.`,
        };
      }
      const out = holdForRemoval(store, id, { unnamed: quiet });
      this.emit("mcp.remember.remove", id, { ok: out.ok, reason: out.reason, undo: false });
      if (!out.ok) return { ok: false, reason: out.reason, detail: out.reason };
      // The host's clock is told when the earliest waiting hold falls due
      // (hosted's timer). Only for a new hold: a second ask changed nothing.
      if (out.reason === "held") {
        try {
          const next = Math.min(...store.pendingHolds().map((h) => h.at)) + REMOVAL_HOLD_MS;
          if (Number.isFinite(next)) this.removalOpts.onHeld?.(next);
        } catch {
          // The timer's index only: the local worker's sweep reads the store itself.
        }
      }
      // WHERE ELSE IT IS MENTIONED (DEL1, 2026-12-10): my page, chapter
      // summaries, handoffs, found while its words can still be read and
      // recorded by place and sentence key (never words), so the wake leaves
      // them out from now on and the night rewrites them. "Remove it now"
      // (`now`) cuts them at once — on a second ask too, a turn later.
      const words = store.heldProse(id);
      const mentioned = this.counterpart.recordMentionsOf(id, words, cutNow);
      // Its joined exact copies went with it (2026-12-23): a copy can have a title of its own.
      const copies = out.copies.map((c) => ({ id: c, words: store.heldProse(c) }));
      for (const c of copies) this.counterpart.recordMentionsOf(c.id, c.words, cutNow);
      // A TITLE THAT QUOTES IT (DEL2, 2026-12-15): a chapter, or its summary,
      // named after the memory loses that name at once — a name is not prose
      // and does not wait for the night; an undo puts it back.
      const titlesCut = { ...this.counterpart.cutTitlesOf(id, words) };
      for (const c of copies) {
        const more = this.counterpart.cutTitlesOf(c.id, c.words);
        titlesCut.chapters += more.chapters;
        titlesCut.summaries += more.summaries;
      }
      // What still says it, and stays: the memories a merge was put together from, or the merge, for one of those.
      const on = this.folderOn();
      const still = stillSaid(store, id, out.copies, { ...(on === undefined ? {} : { on }), here: this.scope, quiet });
      this.giveByDelete(still);
      const cut = cutNow ? this.counterpart.cutMentions({ ids: [id, ...out.copies], by: "session", night: false, session: this.session }) : null;
      this.emit("mcp.remember.remove.mentions", id, { places: mentionCount(mentioned), cut: cut === null ? false : cut.items > 0 });
      if (out.reason === "already-held" && cut !== null && cut.items > 0) this.republishWake();
      if (out.reason === "held") {
        if (!quiet) this.noteHeld(id, out.title);
        this.republishWake();
        // WHAT ELSE HOLDS ITS WORDS BESIDE THE STORE (WS2, 2026-12-09), as the
        // console's removal chases them: the turn lane's cached lists, and the
        // sidebar's status file (local only: hosted writes none).
        forgetOwedItems(store);
        if (this.removalOpts.erasedBy !== "hosted") {
          for (const x of [id, ...out.copies]) {
            const sidebar = chaseSidebarStatus(store.dir, x);
            if (sidebar !== null) this.emit("mcp.remember.remove.sidebar", x, { chased: sidebar.chased });
          }
        }
      }
      const zone = store.zone();
      return {
        ok: true,
        reason: out.reason,
        id,
        ...(quiet ? {} : { title: out.title, written: localDate(out.createdAt, zone) }),
        erasedAfter: new Date(out.erasableAt).toISOString(),
        note: [
          deletedNote(quiet ? null : out.title, this.removalOpts.erasedBy ?? "local", still.said !== null, syncStopped(store) && deletesThatWait(store).includes(id) ? ERASED_ONCE_ONLINE : null),
          out.again === undefined ? null : AGAIN_WORDS,
          // What stays comes first; the lines after it are about the one deleted again.
          still.said === null ? null : `${still.said} About the deleted one:`,
          copiesNote(out.copies.length, quiet ? [] : remindersGoing(store, id, out.copies)),
          titleCutWords(titlesCut),
          mentionWords(mentioned, { cut: cut !== null && cut.items > 0, here: this.scope, nightRuns: this.counterpart.dreams.setting() !== "off", pageWaits: cut?.pageWaits === true }),
          SHOWN_BEFORE_NOTE,
          still.said !== null && this.removalOpts.erasedBy === "hosted" ? PROVIDER_NOTE : null,
          still.shared ? SHARED_WORDS : null,
          // Last, since it asks; not again on a second ask that only cuts what mentions it.
          out.reason === "already-held" && cutNow ? null : stillSaidAsk(still),
        ]
          .filter((x): x is string => x !== null)
          .join(" "),
        ...(mentionCount(mentioned) === 0 ? {} : { alsoMentioned: mentionPlaces(mentioned, { here: this.scope }) }),
        ...(out.copies.length === 0 ? {} : { copies: out.copies }),
        ...(still.said === null ? {} : { stillHere: { named: still.named, more: still.more, unnamed: still.unnamed } }),
        ...(cut === null ? {} : { cut: { page: cut.page, summaries: cut.summaries, handoffs: cut.handoffs } }),
        ...(titlesCut.chapters + titlesCut.summaries === 0 ? {} : { titlesCut }),
      };
    } catch (err) {
      return { ok: false, reason: "threw", detail: String((err as Error).message ?? err) };
    }
  }

  /**
   * THE WAKE COMPOSED AGAIN AT ONCE AFTER A DELETE (WS1, 2026-12-09): the
   * published bundle was composed before the hold and may carry the memory's
   * words. Every reader already reads past it (`self/index.ts#briefingStale`);
   * this republishes it under the ceiling it was composed for, one render
   * (no model), so they need not. Never fails the delete: what threw is a ring
   * event, and the next turn-end renders.
   */
  private republishWake(): void {
    try {
      const store = this.counterpart.store;
      // No bundle published yet (as the console's removal): nothing carries its words, nothing to compose again.
      if (store.getMeta(BRIEFING_KEY) === undefined) return;
      this.counterpart.refreshWake({ at: localDate(this.nowFn(), store.zone()), trigger: "removal" });
    } catch (err) {
      this.emit("mcp.remember.remove.wake.failed", undefined, { code: err instanceof Error ? err.name : "UNKNOWN" });
    }
  }

  /**
   * One `core` decision through the core (2026-10-11, Group 3 part A): keep a
   * core memory (`Counterpart.keepCore`) or retire it (`demoteCore`), by
   * `self`, with the why. Any core memory: the owner's and my door alike.
   * Never throws.
   */
  private coreDecisionOutcome(arg: Record<string, unknown>): Record<string, unknown> {
    const id = typeof arg["id"] === "string" ? arg["id"].trim() : "";
    const decision = arg["decision"];
    const why = typeof arg["why"] === "string" ? arg["why"] : "";
    try {
      if (id.length === 0) return { ok: false, reason: "core-malformed", detail: 'core needs the memory\'s id: {id, decision, why}.' };
      if (decision !== "keep" && decision !== "retire") return { ok: false, reason: "core-malformed", detail: 'decision is "keep" or "retire".' };
      // THE CORE IS THE COUNTERPART'S (option B, 2026-11-10): a reader host neither keeps nor retires it.
      if (this.readerHost()) {
        return { ok: false, reason: "reader-host", detail: `The core is the counterpart's own, and you are reading it from ${this.host === CODEX_HOST ? CODEX_HOST_NAME : this.host}: a keep or a retire is not yours to make. Nothing was changed.` };
      }
      const row = this.counterpart.store.row(id);
      if (row === undefined) return { ok: false, reason: "unknown-id", detail: `No memory ${id} in this store.` };
      // Deleted in chat (held) or removed: gone, not "not in the core" (fix round R7).
      if (this.denied(id)) return { ok: false, reason: "not-shown-or-gone", detail: `${id} was deleted; there is no core decision to make about it.` };
      const out = decision === "keep" ? this.counterpart.keepCore(id, { why, actor: "self" }) : this.counterpart.demoteCore(id, { reason: why, actor: "self" });
      const detail: Record<string, string> = {
        "reason-required": "Say why: the decision is kept with its reason.",
        "not-core": `${id} is not in the core.`,
        "unknown-id": `No memory ${id} in this store.`,
        observer: "This session is an observer: nothing was changed.",
      };
      this.emit("mcp.remember.core", id, { ok: out.ok, reason: out.reason, decision });
      return out.ok
        ? { ok: true, reason: out.reason, id, note: out.reason === "restored" ? "Back in the core: a reflection had retired it, and this keep undoes that. It is not reconsidered again for what it is." : out.reason === "confirmed" ? "A reflection had already retired it; this retire is now recorded as mine, so a session's keep will not put it back (the owner's still can)." : decision === "keep" ? "Kept in the core; it is no longer being reconsidered for what it is." :"Retired: it fades like any other memory from today, and the core's lanes will not promote it again." }
        : { ok: false, reason: out.reason, detail: detail[out.reason] ?? out.reason };
    } catch (err) {
      return { ok: false, reason: "threw", detail: String((err as Error).message ?? err) };
    }
  }

  /**
   * `remember` with `settle` and no `text` (2026-09-29): settle two memories that
   * already exist — a flagged pair, or two a write showed — and write nothing
   * else. The settle is `reconsolidation.ts#settle`'s, attributed to this
   * session on the trail.
   */
  private settleOnly(arg: Record<string, unknown>): ToolResult {
    const outcome = this.settleOutcome(arg);
    this.emit("mcp.remember.settle", typeof outcome["pair"] === "string" ? outcome["pair"] : undefined, {
      ok: outcome["ok"] === true,
      reason: typeof outcome["reason"] === "string" ? outcome["reason"] : null,
    });
    return this.result({ stored: false, reason: "settle-only", settle: outcome }, outcome["ok"] !== true);
  }

  /** One settle through the core, as the result carries it. Never throws. */
  private settleOutcome(arg: Record<string, unknown>): Record<string, unknown> {
    const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim().length > 0 ? v.trim() : undefined);
    if (arg["undo"] === true) return this.settleUndo(arg);
    try {
      const pair = str(arg["pair"]);
      const holds = str(arg["holds"]);
      const over = str(arg["over"]);
      const out = this.counterpart.settleContradiction({
        ...(pair === undefined ? {} : { pair }),
        ...(holds === undefined ? {} : { holds }),
        ...(over === undefined ? {} : { over }),
        how: typeof arg["how"] === "string" ? arg["how"] : "",
        why: typeof arg["why"] === "string" ? arg["why"] : null,
        actor: "session",
        actorId: this.session ?? null,
        // From a reader host the core refuses any settle touching the counterpart's identity (option B).
        ...(this.readerHost() ? { readerHost: true } : {}),
      });
      return this.settled({ ...out, ...this.cardAfterSettle(out) });
    } catch (err) {
      return { ok: false, reason: "threw", detail: String((err as Error).message ?? err) };
    }
  }

  /**
   * A settle over a fact on a person's card (changed or corrected): the memory that holds takes its place at once
   * (`dream/cards.ts#placeTaken`), and the answer says so. Nothing when it was no card's fact. Never throws.
   */
  private cardAfterSettle(out: { readonly ok: boolean; readonly over?: string | null }): Record<string, unknown> {
    try {
      if (!out.ok || typeof out.over !== "string" || this.observer || this.counterpart.store.noCardsHere) return {};
      const took = placeTaken(this.counterpart.store, out.over);
      if (took === null) return {};
      const person = took.name === null || took.name === undefined ? {} : { person: took.name };
      if (!took.on) return { card: { onCard: false, ...person, off: out.over, note: `The fact it changed came off the card, and nothing took its place: ${took.why}.` } };
      return { card: { onCard: true, ...person, memory: took.heir, replaced: out.over, note: "It took the place on the person's card of the fact it changed." } };
    } catch {
      return {};
    }
  }

  /**
   * With `keepsWakeFresh` a settle that landed puts the stored briefing behind: one of its two memories no longer reads
   * as it did, and that host's wake is the stored briefing. Elsewhere a settle leaves no mark (2026-12-22).
   */
  private settled(out: Record<string, unknown>): Record<string, unknown> {
    if (this.keepsWakeFresh && out["ok"] === true) markWakeBehind(this.counterpart.store, "memory");
    return out;
  }

  /** Is this server's place on: not off, paused or observing? Read fresh. */
  placeOn(): boolean {
    return !["off", "paused", "observer"].includes(this.scopeVerdict().mode);
  }

  /**
   * START THE STORE'S WORKER, for a host that keeps the stored briefing fresh between wakes (`hosted/src/refresh.ts`):
   * the one a wake starts, with no session behind it. False when it didn't start: an observer, a place set off or
   * paused, or the spawn's own refusal.
   */
  startWorker(): boolean {
    if (this.observer || !this.placeOn()) return false;
    return this.lifecycle().spawnWorker().started;
  }

  /**
   * `settle {pair, undo: true}` (C1, 2026-12-16): the session's own undo, for
   * a settle the ENGINE made because a write retold an older memory
   * (`retellSettleStands`): the fade is divided back out and the pair is
   * withdrawn, on the trail as the session's. Any other settle — the owner's,
   * a writer's, a dream's — stays where it is and the answer says whose it
   * is. The pair by its id, or by the two memories. Never throws.
   */
  private settleUndo(arg: Record<string, unknown>): Record<string, unknown> {
    const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim().length > 0 ? v.trim() : undefined);
    try {
      const store = this.counterpart.store;
      const holds = str(arg["holds"]);
      const over = str(arg["over"]);
      const pairId = str(arg["pair"]) ?? (holds !== undefined && over !== undefined ? store.contradictionBetween(holds, over)?.id : undefined);
      if (pairId === undefined) return { ok: false, undo: true, reason: "pair-required", detail: "Name the pair to undo: settle {pair: <its ctr_ id>, undo: true}." };
      const pair = store.contradiction(pairId);
      if (pair === undefined) return { ok: false, undo: true, reason: "pair-unknown", detail: `There is no contradiction ${pairId}.` };
      if (pair.source === RETELL_SOURCE && pair.state !== "settled") {
        return { ok: false, undo: true, reason: "already-undone", detail: `${pair.id} was already undone: the two stand as separate memories.` };
      }
      if (!retellSettleStands(store, pair.id)) {
        return {
          ok: false,
          undo: true,
          reason: "not-engine-settled",
          detail: `${pair.id} was not settled by the engine as a near-copy, so it was not undone: only those can be undone from a conversation. Undoing any other settle is the owner's.`,
        };
      }
      const out = this.counterpart.undoContradiction({
        pair: pair.id,
        actor: "session",
        actorId: this.session ?? null,
        why: typeof arg["why"] === "string" && arg["why"].trim().length > 0 ? arg["why"] : "not a retelling: two different things",
      });
      return this.settled({ ...out, undo: true });
    } catch (err) {
      return { ok: false, undo: true, reason: "threw", detail: String((err as Error).message ?? err) };
    }
  }

  /**
   * WHAT THE `updates` DID (2026-09-29): on an ordinary memory, how it was
   * settled or why it was not; on a belief, a core memory, a current-state
   * fact, an entity or a protected memory, when the writer SENT a `how`, that
   * it was not applied and which path ran instead. Nothing when nothing was
   * declared. `noSettle`: a writer that can't settle isn't asked to.
   */
  private settledOf(deposit: DepositResult, sentHow: boolean, noSettle = false): Record<string, unknown> {
    // HELD (2026-10-09, the update guard): the memory named in `updates`
    // looked unrelated, so nothing was settled or linked. Its own words come
    // back with the ask the neighbours carry, and the two ids to settle with.
    const h = deposit.held;
    if (h !== undefined) {
      return {
        settled: {
          ok: false,
          held: true,
          reason: "looks-unrelated",
          how: h.how,
          holds: deposit.memoryId,
          over: h.over,
          ...(h.title === null ? {} : { title: h.title }),
          ...(h.text === null ? {} : { text: h.text }),
          detail: this.settleHint(HELD_HINT),
        },
      };
    }
    const r = deposit.revision;
    if (r === undefined) return {};
    const o = r.settle;
    if (o !== undefined) {
      if (!o.ok) return { settled: { ok: false, reason: o.reason, detail: o.detail } };
      return {
        settled: {
          ok: true,
          pair: o.pair,
          how: o.how,
          ...(o.how === "open" ? { with: r.targetId } : { over: o.over }),
          ...(o.faded === null ? {} : { faded: { before: o.faded.before, after: o.faded.after } }),
          ...(o.archived === null ? {} : { archived: o.archived }),
          ...(o.closed.length === 0 ? {} : { closedFlags: o.closed }),
          ...(o.note === undefined ? {} : { note: o.note }),
          ...(noSettle || o.over === null ? {} : this.theirsBehind(deposit, o.how, o.over)),
        },
      };
    }
    // A REMOVED memory named in `updates` (review of #422): said whether or not
    // a `how` was sent — the writer named one memory, and it is not there.
    if (r.reason === "target-removed") {
      return {
        settled: {
          ok: false,
          applied: false,
          path: r.path,
          reason: r.reason,
          detail: "the memory named in updates was removed, so nothing was updated; this one is stored on its own, unlinked.",
        },
      };
    }
    if (!sentHow) return {};
    const why =
      r.path === "belief"
        ? "the memory it updates is a belief, which changes by pressure over days"
        : r.path === "identity"
          ? `the memory it updates is a core memory, which changes by pressure over days${r.pressurePair === undefined ? "" : `; meanwhile the pair is recorded unsettled (${r.pressurePair}), so recall shows the older one as possibly out of date`}`
          : r.path === "current-state"
            ? "the memory it updates is a current-state fact, which is replaced now"
            : r.reason === "target-is-an-entity"
              ? "the memory it updates is an entity card, which only links"
              : r.reason === "protected-refuses-revision"
                ? "the memory it updates is protected by the owner"
                : `the update did not reach an ordinary memory (${r.reason})`;
    return { settled: { ok: false, applied: false, path: r.path, reason: r.reason, detail: `how was not applied: ${why}.` } };
  }

  /**
   * THE PERSON'S WORDS, NOW BEHIND SOMETHING NOT SAID TO BE THEIRS (2026-12-22;
   * a line, not a gate): the write that did it is told: a plain one with the way back, any other to check with them.
   * A label only copied from the old memory (`facts.inherited`) says nothing
   * about who said the new words, so it is told too. Not when a `done`
   * memory settles over an ask, a plan or a proposal: they asked, and it is
   * finished. A standing rule stays told: a writer often marks its own guess `done`.
   */
  private theirsBehind(deposit: DepositResult, how: string, over: string): { theirs?: string } {
    if ((how !== "changed" && how !== "corrected") || deposit.memoryId === null) return {};
    const store = this.counterpart.store;
    const holds = deposit.memoryId;
    const [now, was] = [store.row(holds), store.row(over)];
    if (now === undefined || was === undefined || theySaid(was) === null) return {};
    const plan = statusOf(was.status);
    if (now.status === "done" && plan !== null && PLAN_STATUSES.includes(plan)) return {};
    if (theySaid(now) !== null && deposit.facts?.inherited.includes("saidBy") !== true) return {};
    // Already behind a newer one of theirs: not their current words.
    const behind = store.contradictionsOf([over]).get(over) ?? [];
    if (behind.some((p) => p.state === "settled" && p.over === over && p.holds !== null && p.holds !== holds && theySaid(store.row(p.holds)) !== null)) return {};
    // Turning it round brings back neither a date nor a closed item, and the guard refuses it for a reading or the world.
    const back = how === "changed" && deposit.reminder === undefined && deposit.thread?.closed !== true && (!slotExempt(now) || slotExempt(was));
    return { theirs: theirsBehindNote(back, over, holds) };
  }

  /**
   * THE NEAREST FEW EXISTING MEMORIES of one just stored (2026-09-29), when
   * any clear the similarity bar — minus the one it updates. Ids, titles and
   * a short excerpt; empty when nothing is close or nothing was stored.
   */
  private neighboursOf(
    deposit: DepositResult,
    siblings: readonly string[] = [],
    room: number = CONTRADICTION_TUNABLES.NEIGHBOURS,
    session: string | null = null,
    openAsk: boolean | "elsewhere" = true,
  ): readonly Neighbour[] {
    if (!deposit.deposited || deposit.memoryId === null) return [];
    // AN ASK FROM ANOTHER FOLDER KEEPS ITS SLOT (W2, 2026-12-20): a long
    // dump spends `NEIGHBOURS_PER_CALL` on its first entries, and an answer
    // late in it would lose the one line its own ask can't give it.
    if (room <= 0 && openAsk === false) return [];
    // Not the memory it updates, and not a sibling written by the same call
    // (review of #284, M1): those are this writer's own words, not existing ones.
    // A held one (2026-10-09) is already shown whole, beside its own ask, and
    // a slot the detector proposed (2026-10-11) beside its own.
    // A retelling the engine settled (C1) is settled already: not asked about again.
    const exclude = [deposit.revision?.targetId, deposit.mint?.updates, deposit.held?.over, deposit.slot?.over, deposit.retold?.over, ...siblings].filter((x): x is string => typeof x === "string");
    const askFolders = openAsk === false ? undefined : this.askFolders(openAsk === "elsewhere");
    const near = this.counterpart.writeNeighbours(deposit.memoryId, { exclude, session, ...(openAsk === false ? { openAsk: false } : {}), ...(askFolders === undefined ? {} : { askFolders }) });
    const shown = room <= 0 ? near.slice(0, 1).filter((n) => n.openAsk !== undefined) : near.slice(0, room);
    // Its words end at 160 characters or so, and may stop before the part that says who may be told: that comes first (2027-01-02).
    return shown.map(({ id, standing, ...rest }) => ({ id, ...(standing === undefined ? {} : { standing }), ...conditionOf(this.asksOf(id)), ...rest }));
  }

  /** Is this memory's folder off, paused or observer (`memoryClosedTo`)? This folder's own never is. */
  private folderShut(id: string): boolean {
    const on = this.folderOn();
    const row = this.counterpart.store.row(id);
    const here = (this.scope ?? "").trim();
    return on !== undefined && (row === undefined || memoryClosedTo(this.counterpart.store, row, on, here === "" ? undefined : here));
  }

  /**
   * THE FOLDER RULES FOR A WRITE'S OPEN ASK (W2, 2026-12-20). The save-time
   * neighbours read every folder, and AS1's line rode on them unfenced; now
   * the one flagged ask obeys the folder setting as `mayCloseOf` does
   * (`memoryClosedTo`: off, paused or observer never pushes a title into
   * another folder's result), and one from outside this folder's project
   * carries its folder. `elsewhereOnly`: `session_end`, whose own ask lists
   * this session's open items. No folder here: nothing is elsewhere.
   */
  private askFolders(elsewhereOnly: boolean, scope: string | null = this.scope): AskFolders {
    const store = this.counterpart.store;
    const on = this.folderOn();
    const here = (scope ?? "").trim();
    let projects: ReadonlySet<string> | null = null;
    const ours = (): ReadonlySet<string> => (projects ??= new Set(projectFolders(store, here, this.counterpart.self.tunables.PROJECTS_TRAVEL, on).map(projectFolder)));
    return {
      ...(on === undefined ? {} : { closed: (row: MemoryRow) => memoryClosedTo(store, row, on, here === "" ? undefined : here) }),
      elsewhere: (row: MemoryRow) => {
        if (here === "") return null;
        const folder = memoryFolder(store, row);
        if (folder === null || folder.trim() === "") return null;
        const f = projectFolder(folder);
        return ours().has(f) ? null : f;
      },
      ...(elsewhereOnly ? { elsewhereOnly: true } : {}),
    };
  }

  /**
   * MAY A FOLDED MEMORY'S WORDS BE SHOWN UNDER ITS SUMMARY HERE (`facts-part.ts`,
   * 2026-12-22): not one the folder setting closes (`memoryClosedTo`), nor another
   * project's work (`Counterpart#anotherProjects`, ambient recall's own rule). The
   * setting and the project are read on the first ask. Unreadable: no.
   */
  private mayShowPart(): (id: string) => boolean {
    let folders: AskFolders | null = null;
    let another: ((id: string) => boolean) | null = null;
    return (id) => {
      try {
        const row = this.counterpart.store.row(id);
        if (row === undefined) return false;
        folders ??= this.askFolders(false);
        if (folders.closed?.(row) === true) return false;
        another ??= this.counterpart.anotherProjects(this.scope);
        return !another(id);
      } catch {
        return false;
      }
    };
  }

  /**
   * A WRITE THAT LOOKS LIKE IT ANSWERS A REMINDER DUE NOW (2026-10-20, an
   * experiment, lightly held). "The backup ran" written as a fresh memory —
   * no `updates` — leaves the weekly reminder open, and it comes back the
   * same day. So when a write says something was `done`, or that the owner
   * said it, and one of its listed neighbours (already shown, close by the
   * neighbours' own bars) is a dated memory whose occurrence is due today or
   * overdue inside its window (or, in the next one's lead days, the one
   * before it still unclosed: what a done would close) and not yet closed,
   * it is named with the way to close it. Never closed here: a close neighbour can be another thing.
   */
  private answersReminder(deposit: DepositResult, sent: { readonly status?: unknown; readonly saidBy?: unknown }, neighbours: readonly Neighbour[]): Record<string, unknown> {
    if (!deposit.deposited || deposit.memoryId === null || neighbours.length === 0) return {};
    if ((deposit.proposal?.updates?.declared ?? null) !== null) return {};
    if (sent.status !== "done" && sent.saidBy !== "owner") return {};
    const today = this.today();
    const out: { id: string; title: string | null; due: string; recurring?: string }[] = [];
    for (const n of neighbours) {
      // The occurrence a done would close (`doneOccurrence`, review of #540):
      // in the next one's lead days, an overdue one still unclosed.
      const open = this.counterpart.prospective.doneOccurrence(n.id, today);
      if (open === null || open.closed || today < open.firstDay) continue;
      out.push({ id: n.id, title: n.title, due: open.occurrence, ...(open.recurring === null ? {} : { recurring: open.recurring }) });
    }
    return out.length === 0 ? {} : { answers: out, answersHint: ANSWERS_HINT };
  }

  /**
   * OTHER OPEN DATED MEMORIES NEAR A CLOSE (2026-10-14, Group 1 check-in,
   * lightly held). One obligation was found on several memories — a plain
   * reminder, a moved chain, a list — and a "done" that `updates` one left the
   * others dated. When a write closes a dated memory, or meant to (`updates`
   * with `eventDate: null` or `status: done`), the nearest memories of the
   * new one and of the one it closed that still hold a date are LISTED, by id
   * and title, so the writer can close them in the same step. Never closed
   * here: a nearby date can be another obligation. Empty when none. Not
   * beside a `done` that closed one occurrence of a repeat (2026-10-20): the
   * reminder stays, so there is no obligation ended to look for copies of.
   */
  private stillDatedNear(deposit: DepositResult, dated: ReminderRead, sentStatus: unknown, siblings: readonly string[], session: string | null): Record<string, unknown> {
    if (!deposit.deposited || deposit.memoryId === null || deposit.occurrence !== undefined) return {};
    // A date left behind for another day named (DB4) ended no obligation.
    const closed = deposit.reminder !== undefined && deposit.reminder.eventDate === null && deposit.reminder.namedOther === undefined;
    const declared = (deposit.proposal?.updates?.declared ?? null) !== null;
    const meant = declared && (("fields" in dated && dated.fields.eventDate === null) || sentStatus === "done");
    if (!closed && !meant) return {};
    const exclude = [
      deposit.memoryId,
      deposit.mint?.updates,
      deposit.revision?.targetId,
      deposit.reminder?.from,
      ...(deposit.reminder?.alsoClosed ?? []),
      ...siblings,
    ].filter((x): x is string => typeof x === "string");
    const anchors = [deposit.memoryId, deposit.reminder?.from, deposit.mint?.updates].filter((x): x is string => typeof x === "string");
    const out: { id: string; title: string | null; eventDate: string; skipped?: true }[] = [];
    const seen = new Set<string>(exclude);
    // The chain's own memories this write could not close (protected) come
    // first, marked (review of #493).
    for (const id of deposit.reminder?.chainSkipped ?? []) {
      seen.add(id);
      const row = this.counterpart.store.asShown().row(id);
      if (row === undefined || row.event_date === null) continue;
      out.push({ id, title: row.title ?? lineOf({ body: row.body }), eventDate: row.event_date, skipped: true });
    }
    for (const anchor of [...new Set(anchors)]) {
      const near = this.counterpart.writeNeighbours(anchor, { exclude, session, limit: CONTRADICTION_TUNABLES.NEIGHBOURS_PER_CALL });
      for (const n of near) {
        if (seen.has(n.id) || out.filter((x) => x.skipped !== true).length >= STILL_DATED_SHOWN) continue;
        seen.add(n.id);
        const row = this.counterpart.store.row(n.id);
        if (row === undefined || row.archived === 1 || row.event_date === null) continue;
        out.push({ id: n.id, title: n.title, eventDate: row.event_date });
      }
    }
    if (out.length === 0) return {};
    this.markSeen(out.map((n) => n.id));
    return { stillDated: out, stillDatedHint: STILL_DATED_HINT };
  }

  /**
   * OPEN ITEMS THIS WRITE LOOKS LIKE IT SETTLES (2026-11-07, SO1 step 1b,
   * `core/close-hint.ts`): from any folder, by the same version series, the
   * same pull request, or what the item's `settlesWhen` names — at most three,
   * nearest first, each with its folder, and `MAY_CLOSE_HINT`. The writing
   * model decides; nothing is closed here. One asked of the owner carries a
   * note that only their answer closes it. Each entry that listed any is
   * counted (`noteCloseHintsShown`, with what the read cost). Empty when none.
   */
  private mayCloseOf(deposit: DepositResult, sent: { readonly title: unknown; readonly text: unknown; readonly status: unknown }, siblings: readonly string[]): Record<string, unknown> {
    if (!deposit.deposited || deposit.memoryId === null) return {};
    const started = performance.now();
    // Nearly every write names nothing done: no store read at all for it.
    const closes = mayCloseSubject(sent.title, sent.text);
    const ends = mayEndHolds(sent.title, sent.text);
    if (!closes && !ends) return {};
    const sentStatus = sent.status;
    const row = this.counterpart.store.row(deposit.memoryId);
    if (row === undefined) return {};
    const exclude = [
      deposit.mint?.updates,
      deposit.revision?.targetId,
      deposit.reminder?.from,
      ...(deposit.reminder?.alsoClosed ?? []),
      deposit.thread?.from,
      ...siblings,
    ].filter((x): x is string => typeof x === "string");
    const t = this.counterpart.self.tunables;
    const on = this.folderOn();
    const store = this.counterpart.store;
    const here = (this.scope ?? "").trim();
    const projects = new Set(here === "" ? [] : projectFolders(store, here, t.PROJECTS_TRAVEL, on));
    const entry = {
      id: deposit.memoryId,
      title: row.title,
      body: row.body,
      about: row.about ?? null,
      status: typeof sentStatus === "string" ? sentStatus : (row.status ?? null),
    };
    const opts = {
      day: store.livedDay(),
      carryDays: t.OPEN_CARRY_DAYS,
      glimpses: t.OPEN_CARRY_GLIMPSE_TOUCH,
      exclude,
      projectFolders: projects,
      // The folder setting (review of #783): an item in a folder that is off,
      // paused or observer never has its title pushed into another's result.
      ...(on === undefined ? {} : { closed: (r: OpenItemHead) => memoryClosedTo(store, r, on, this.scope ?? undefined) }),
    };
    const hints = closes ? closeHints(store, entry, opts) : [];
    // A RULE OR FACT THIS WRITE SAYS MAY NO LONGER HOLD (FL3, 2026-12-16,
    // switch `remember.HOLDS_UNTIL`): the same matcher, over what names a `holdsUntil`.
    const holds = ends ? holdsHints(store, entry, opts) : [];
    if (hints.length === 0 && holds.length === 0) return {};
    const ms = performance.now() - started;
    const memoryId = deposit.memoryId;
    if (!this.counterpart.observer) {
      this.telemetry(() => void noteCloseHintsShown(store, memoryId, hints, ms));
      this.telemetry(() => void noteCloseHintsShown(store, memoryId, holds, ms, HOLDS_HINT_SHOWN_EVENT));
    }
    this.markSeen([...hints, ...holds].map((h) => h.id));
    const ended =
      holds.length === 0
        ? {}
        : {
            mayNoLongerHold: holds.map((h) => ({ id: h.id, title: h.title, ...(h.folder === undefined ? {} : { folder: h.folder }), holdsUntil: h.holdsUntil })),
            mayNoLongerHoldHint: MAY_NO_LONGER_HOLD_HINT,
          };
    if (hints.length === 0) return ended;
    const asked = hints.some((h) => h.asked === true) ? mayCloseAskedNote(this.counterpart.ownerDisplayName()) : null;
    const mayClose = hints.map((h) => ({
      id: h.id,
      title: h.title,
      ...(h.folder === undefined ? {} : { folder: h.folder }),
      ...(h.settlesWhen === undefined ? {} : { settlesWhen: h.settlesWhen }),
      ...(h.asked === true && asked !== null ? { note: asked } : {}),
    }));
    return { mayClose, mayCloseHint: MAY_CLOSE_HINT, ...ended };
  }

  /**
   * ONE OBLIGATION, ONE DATED MEMORY (P8 lane W, 2026-12-06,
   * `core/date-hint.ts`): a write that sets a NEW `eventDate` (not a revision)
   * lists its nearby memories whose date is not past and within
   * `SAME_DATED_TUNABLES.NEAR_DAYS` of its own, at most `SHOWN`, with
   * `SAME_DATED_HINT`. Nothing is merged here. Each
   * write that listed any is counted. Empty when none.
   */
  private sameDatedOf(deposit: DepositResult, dated: ReminderRead, siblings: readonly string[], session: string | null): Record<string, unknown> {
    try {
      if (!SAME_DATED_TUNABLES.ON || !deposit.deposited || deposit.memoryId === null || "refused" in dated) return {};
      if (typeof dated.fields.eventDate !== "string") return {};
      if ((deposit.proposal?.updates?.declared ?? null) !== null || deposit.reminder?.from !== undefined) return {};
      const mine = daySpan(dated.fields.eventDate);
      if (mine === null) return {};
      const store = this.counterpart.store;
      const today = this.today();
      const near = SAME_DATED_TUNABLES.NEAR_DAYS;
      const exclude = [deposit.memoryId, ...siblings];
      const out: { id: string; title: string | null; eventDate: string }[] = [];
      for (const n of this.counterpart.writeNeighbours(deposit.memoryId, { exclude, session, limit: CONTRADICTION_TUNABLES.NEIGHBOURS_PER_CALL })) {
        if (out.length >= SAME_DATED_TUNABLES.SHOWN) break;
        const row = store.row(n.id);
        if (row === undefined || row.archived === 1 || row.event_date === null) continue;
        const theirs = daySpan(row.event_date);
        // Not past, and within NEAR_DAYS of this write's date: another day is another obligation.
        if (theirs === null || theirs.last < today) continue;
        if (mine.first > addDays(theirs.last, near) || theirs.first > addDays(mine.last, near)) continue;
        out.push({ id: n.id, title: n.title ?? lineOf({ body: row.body }), eventDate: row.event_date });
      }
      if (out.length === 0) return {};
      const id = deposit.memoryId;
      if (!this.counterpart.observer) {
        this.telemetry(() => void store.appendEvent({ name: SAME_DATED_SHOWN_EVENT, day: store.livedDay(), ref: id, payload: { ids: out.map((o) => o.id) } }));
      }
      this.markSeen(out.map((o) => o.id));
      return { sameDated: out, sameDatedHint: SAME_DATED_HINT };
    } catch {
      return {};
    }
  }

  /**
   * A DAY AHEAD THE WRITE NAMES BUT DOES NOT CARRY (2026-12-06, P8 lane P0,
   * `core/date-hint.ts`): an entry stored with no `eventDate` whose title or
   * text names a calendar day still ahead comes back with `dateHint` naming
   * it, and the writer decides — nothing is dated here. Said in place of the
   * older `reminderHint` when both would be (one hint, the more exact one);
   * that one still answers for weekday words ("remind me Friday"). Each entry
   * shown one is counted. Empty when none.
   */
  private dateHintOf(deposit: DepositResult, dated: ReminderRead, title: unknown, text: unknown, sentStatus: unknown): Record<string, unknown> {
    const older = undatedReminderWarning(deposit, dated, title, text);
    if ("refused" in dated || !deposit.deposited || deposit.memoryId === null) return older;
    // A revision whose date was not inherited because its words name another day (DB4) is hinted too.
    if ("eventDate" in dated.fields || (deposit.reminder !== undefined && deposit.reminder.namedOther === undefined)) return older;
    const status = typeof sentStatus === "string" ? sentStatus : (deposit.facts?.status ?? null);
    // The days the carry declined on, as it read them (its day may be the writer's, not today).
    const declined = deposit.reminder?.namedOther?.days;
    const days = declined !== undefined ? declined.map((day) => ({ day, words: day })) : dateHints({ title, text, status }, this.today());
    if (days.length === 0) return older;
    const id = deposit.memoryId;
    if (!this.counterpart.observer) this.telemetry(() => void noteDateHintShown(this.counterpart.store, id, days));
    return { dateHint: dateHintNote(id, days, deposit.reminder?.namedOther?.remind === "plain"), dateHintDays: days.map((d) => d.day) };
  }

  /**
   * THE SLOT THE DETECTOR PROPOSED for a write (2026-10-11, Group 2): the
   * older memory, by id and title, and the ask — settle it now or let the
   * dream. Empty when none was proposed.
   */
  /**
   * A RETELLING THE ENGINE SETTLED (C1, 2026-12-16): the older memory, its
   * title and the pair, with one line saying nothing is owed and how to undo
   * it if the two are different things. Nothing when none was settled.
   */
  private retoldOf(deposit: DepositResult): Record<string, unknown> {
    const r = deposit.retold;
    if (r === undefined) return {};
    return {
      retold: { pair: r.pair, over: r.over, ...(r.title === null ? {} : { title: r.title }), cosine: r.cosine },
      retoldNote: retoldNote(r.pair, r.over, r.title),
    };
  }

  /** A settle hint as this server says it: the writer tier's note added on a small tier's host (P2). */
  settleHint(text: string): string {
    return smallHint(text, this.writerTier, this.host);
  }

  private slotOf(deposit: DepositResult): Record<string, unknown> {
    const s = deposit.slot;
    if (s === undefined) return {};
    const row = this.counterpart.store.asShown().row(s.over);
    const title = row === undefined ? null : (row.title ?? lineOf({ body: row.body }));
    return { slot: { pair: s.pair, over: s.over, ...(title === null ? {} : { title }), ...(theySaid(row) === null ? {} : { saidBy: THEY_SAID }), rule: s.rule }, slotHint: this.settleHint(SLOT_HINT) };
  }

  /**
   * `recall` — the deeper look. Deposits no memory and touches no physics.
   * Three kinds of ask, exactly one per call:
   *
   *   - a QUESTION, with a `mode` (Release B, 2026-10-03): `facts`
   *     (`facts.ts`; the default since 2026-12-22, #847) or `meaning` (`meaning.ts`), each its own path with its
   *     own ranking and its own answer — labeled lines, shipped as `answer`;
   *   - `ids` or a `handle`: an exact address, read whole (`deliberate.ts`).
   *     They take no mode: opening a memory is not a search. A `mode` sent
   *     beside one is ignored, and the result says so.
   *
   * What it writes is host state and bookkeeping, never a memory: a handle
   * path that was answered leaves a line in `adapters/expansions.ts`'s
   * resolution log, so the boundary's credit pass can tell which memory a
   * TITLE reached (`noteHandleResolution`, `mcp/INTERFACE-GAPS` §9); a
   * question's shown memories are recorded for this session as QUOTABLE
   * (`noteAsked`), so quoting one's words in a reply credits it at the
   * boundary as quoting a loud surfacing does; and one durable `mcp.recall`
   * row (`noteRecall`).
   */
  /**
   * THE SHORT IDS THIS SESSION'S NIGHT RUN HANDED OUT (2026-10-23): the
   * reflection's when this session holds the newest reflection's index (its
   * map starts as its dream's), else the dream's — the night child's own kind
   * first. Null for a session that is not the run's, or a run that went out
   * with real ids.
   */
  private nightAliases(): AliasMap | null {
    const session = this.session;
    if (session === null) return null;
    const store = this.counterpart.store;
    const mine = (m: "dream" | "reflection"): FitIndex | null => {
      const index = readIndex(store, m);
      if (index === null || index.aliases === undefined) return null;
      const row = m === "dream" ? store.dream(index.ref) : store.reflection(index.ref);
      return row !== undefined && row.session === session ? index : null;
    };
    const dream = mine("dream");
    const reflection = mine("reflection");
    // The newer of the two (review of #602: not the child's kind — a dream
    // child that went on to reflect holds the newer map, and the dream's is
    // a prefix of it).
    const pick = reflection !== null && (dream === null || reflection.at >= dream.at) ? reflection : dream;
    return pick === null || pick.aliases === undefined ? null : new AliasMap(pick.aliases);
  }

  /**
   * WHAT THIS RECALL MAY NOT OPEN, when the asker is the night (2026-10-30,
   * `core/dream/slices.ts`): a child of the nightly run, a session with a dream or
   * a reflection under way, or one holding day's end's claim. They write what every
   * session reads. Empty for anyone else: an ordinary session's recall is not
   * fenced. Asked once per recall.
   */
  private nightClosed(): ReadonlySet<string> {
    if (!this.nightReading()) return NOTHING_CLOSED;
    // Nor the starter memories (S1, `core/told.ts`): told, not lived, so never
    // what the night reads, from its bundles or by asking.
    const fenced = this.counterpart.fenceNight(this.folderOn());
    const told = this.counterpart.store.toldIds();
    return told.length === 0 ? fenced : new Set([...fenced, ...told]);
  }

  /** An opening couldn't be recorded: a day this server tells can't be said to be without it. */
  private askedOffUnknown = false;

  /**
   * RECALL HANDED OVER A LINE SOMEBODY ASKED OFF THE PAGE (2026-12-23): recorded
   * whoever asked and by whichever door, so day's end's summary is held when its
   * writer read one (`self/set-down.ts#openedAskedOff`).
   */
  private noteOpened(out: ToolResult): ToolResult {
    if (this.observer) return out;
    try {
      const key = this.seenKey();
      const night = this.nightReading() || (this.env[NIGHT_CHILD_ENV] ?? "").trim().length > 0;
      noteAskedOffOpened(this.counterpart.store, JSON.stringify(out.structuredContent), { session: key === UNBOUND_SESSION ? "" : key, night, at: this.nowFn() });
    } catch {
      this.askedOffUnknown = true;
    }
    return out;
  }

  /**
   * AN OBSERVER'S RECALL SAYS IT WAS ONE (2026-12-31): one field on every
   * answer that ran, saying the read recorded nothing (what the session's end
   * does is the hooks', and not promised here), and one ring event (the path and reason, never an id or a word)
   * so an observer read is told from an ordinary one. A stand-down already
   * says so and is left as it is.
   */
  private observerRead(out: ToolResult): ToolResult {
    if (!this.observer) return out;
    const body = out.structuredContent;
    if (body["stoodDown"] === true) return out;
    this.emit("mcp.observer.read", undefined, {
      tool: "recall",
      path: typeof body["path"] === "string" ? body["path"] : null,
      reason: typeof body["reason"] === "string" ? body["reason"] : null,
    });
    return this.result({ ...body, observerRead: OBSERVER_READ_NOTE }, out.isError === true);
  }

  private nightReading(): boolean {
    if (this.nightRun()) return true;
    const session = this.session;
    if (session === null) return false;
    try {
      // A marker left by a run that crashed doesn't fence the session for good: quiet past
      // `ABANDONED_AFTER_MS`, it's a dream left behind, as `Dreams.begin` reads it. A reflection
      // reads the same, and counts on past its first `finish` while a part sent back is still out.
      return this.counterpart.dreams.busyIn(session) || this.counterpart.reflections.busyIn(session) || this.counterpart.nightClaimFor(session) !== null;
    } catch {
      return false;
    }
  }

  private async recallTool(sent: Record<string, unknown>): Promise<ToolResult> {
    // THE MANUAL (H1, 2026-11-03): first, because it reads no memory, and an
    // observer folder is where "how do I turn this back on?" is asked.
    // Every other handle is one exact name; "manual <words>" is a family, so a
    // memory titled "Manual for the boiler" would lose its exact-title door.
    // Words that name no section go the ordinary way first, and come back as
    // the manual's unknown section only when no memory has that title (review
    // of #730). The same under observer (2026-12-31): recall reads there now,
    // so a memory titled like the manual opens by its title there too.
    const manualAlone = sent["question"] === undefined && sent["query"] === undefined && sent["ids"] === undefined;
    const manual = manualAlone ? manualAsk(sent["handle"]) : null;
    if (manual !== null && (manual.kind === "index" || this.manualNames(manual.asked))) return this.manualTool(manual);
    // UNDER OBSERVER RECALL READS AND LEAVES NO TRACE (2026-12-31; observer-mode
    // §3 "Reads normally", CONTRACT §5 G5). Until then the whole tool stood
    // down, so a wake's footnotes named ids nothing would open. Every write on
    // the way is skipped where it is made (`noteRecall`, `noteAsked`,
    // `markSeen`, `noteHandleResolution`, `noteIdResolutions`,
    // `lookupsFromIndex`, `giveIds`, `noteOpened`, `noteDreamTouched`,
    // `withinCeiling`'s row), by `this.observer`: a launch-directory or Desktop
    // observer has a writable store, so the store's own seam is not the guard.
    // The session logs and `last exchange` still stand down, just below.
    // `query` IS `question` (2026-10-14, lightly held): the model sent `query`
    // about twice a day and was refused `no-argument`. Read at the root rather
    // than refused; `question` wins when both are sent.
    const asSent = sent["question"] === undefined && sent["query"] !== undefined ? { ...sent, question: sent["query"] } : sent;
    // A NIGHT RUN'S SHORT IDS (2026-10-23, lean bundles): `ids` and `handle`
    // from this session's dream or reflection — m14, c2, c2#3 — read back to
    // the real ones before anything else looks at them.
    const night = this.nightAliases();
    const args = night === null ? asSent : (night.resolveIn(asSent, RECALL_ID_KEYS) as Record<string, unknown>);
    const handle = args["handle"];
    // PAST SESSIONS' WORDS (P8 lane S, 2026-12-06): the `transcripts` mode and
    // its two handles, before any other handle or mode is read.
    // Only where it is offered: anywhere else these calls answer exactly as
    // before (a memory titled "transcripts" opens by its handle; the mode is unknown).
    // Under observer it stands down where it would have been offered: the
    // folder's session logs are not the memory an observer reads.
    const logAsk = this.transcriptsWired() ? transcriptsAsk(args) : null;
    if (logAsk !== null) return this.observer ? this.standDown("recall") : this.transcriptsTool(args, logAsk);
    // THE LAST EXCHANGE (2026-10-11): a read of this directory's span buffer.
    // It stands down under observer (G5, review of #392), as the session logs do.
    if (typeof handle === "string" && handle.trim().toLowerCase() === LAST_EXCHANGE_HANDLE && args["question"] === undefined && args["ids"] === undefined) {
      if (this.observer) return this.standDown("recall");
      return this.lastExchangeTool();
    }
    // THIS FOLDER'S HANDOFFS (WK1, 2026-10-30): the door the wake's line counts
    // the rest behind, to expand or retire one, with no bare ids in the wake.
    // `handoffs` is the shaped wake's name for it (WK2, 2026-10-30).
    if (typeof handle === "string" && (handle.trim().toLowerCase() === HANDOFFS_HERE_HANDLE || handle.trim().toLowerCase() === HANDOFFS_HANDLE) && args["question"] === undefined && args["ids"] === undefined) {
      return this.handoffsHereTool();
    }
    // WHAT A CHAT DELETED AND STILL HOLDS (HD1, 2026-11-04): each by title,
    // with when it goes, counted as shown so one can be brought back.
    if (typeof handle === "string" && handle.trim().toLowerCase() === DELETED_HANDLE && args["question"] === undefined && args["ids"] === undefined) {
      return this.deletedTool();
    }
    // WHAT THE PAGE SET DOWN (PG1, 2026-11-09): the door the wake's "Set down
    // from my page last night" line names, newest first, with why and date.
    if (typeof handle === "string" && handle.trim().toLowerCase() === SET_DOWN_HANDLE && args["question"] === undefined && args["ids"] === undefined) {
      return this.setDownTool();
    }
    // WHAT'S DUE (WK2, 2026-10-30): the door the shaped wake's "Coming up" counts behind.
    if (typeof handle === "string" && handle.trim().toLowerCase() === COMING_UP_HANDLE && args["question"] === undefined && args["ids"] === undefined) {
      return this.comingUpTool();
    }
    // OTHER FOLDERS, WITH ROOM (2026-10-30): the door the shaped wake's "+N more folders" counts behind.
    if (typeof handle === "string" && handle.trim().toLowerCase() === ELSEWHERE_HANDLE && args["question"] === undefined && args["ids"] === undefined) {
      const page = args["page"];
      if (page !== undefined && (typeof page !== "number" || !Number.isInteger(page) || page < 1)) {
        return this.refuse("recall", "page-not-a-positive-integer", {});
      }
      return this.elsewhereTool(typeof page === "number" ? page : 1);
    }
    // WHAT'S STILL OPEN (2026-10-25): the list "Still open" carries, by the
    // handle, or by a facts question that asks for exactly that.
    const stillOpenAsked =
      (typeof handle === "string" && handle.trim().toLowerCase() === STILL_OPEN_HANDLE && args["question"] === undefined && args["ids"] === undefined) ||
      (handle === undefined && args["ids"] === undefined && (args["mode"] ?? "facts") === "facts" && typeof args["question"] === "string" && asksStillOpen(args["question"]));
    // LAST NIGHT, WHOLE (2026-10-26, OL1b): "last dream" / "last night".
    if (isLastNightHandle(handle) && args["question"] === undefined && args["ids"] === undefined) {
      return this.lastNightTool(String(handle).trim().toLowerCase());
    }
    if (stillOpenAsked) {
      const page = args["page"];
      if (page !== undefined && (typeof page !== "number" || !Number.isInteger(page) || page < 1)) {
        return this.refuse("recall", "page-not-a-positive-integer", {});
      }
      return this.stillOpenTool(typeof page === "number" ? page : 1, handle === undefined, this.nightClosed(), handle === undefined && args["mode"] === undefined);
    }
    const question = args["question"];
    const ids = args["ids"];
    if (handle !== undefined && typeof handle !== "string") {
      return this.refuse("recall", "handle-not-a-string", {});
    }
    if (question !== undefined && typeof question !== "string") {
      return this.refuse("recall", "question-not-a-string", {});
    }
    if (ids !== undefined && (!Array.isArray(ids) || ids.some((v) => typeof v !== "string"))) {
      return this.refuse("recall", "ids-not-a-string-array", {});
    }
    // PARTS (2026-09-28): which part of each body asked for by id.
    const part = args["part"];
    if (part !== undefined && (typeof part !== "number" || !Number.isInteger(part) || part < 1)) {
      return this.refuse("recall", "part-not-a-positive-integer", {});
    }
    // PAGES (2026-10-03): which page of a question's answer.
    const page = args["page"];
    if (page !== undefined && (typeof page !== "number" || !Number.isInteger(page) || page < 1)) {
      return this.refuse("recall", "page-not-a-positive-integer", {});
    }
    const mode = args["mode"];
    if (mode !== undefined && mode !== "facts" && mode !== "meaning") {
      return this.refuse("recall", "mode-unknown", { modes: RECALL_MODE_WORDS });
    }
    const askedIds = ((ids as string[] | undefined) ?? []).map((s) => s.trim()).filter((s) => s.length > 0);
    const asked = typeof question === "string" && question.trim().length > 0;
    const addressed = (typeof handle === "string" && handle.trim().length > 0) || askedIds.length > 0;

    // A QUESTION, alone: a mode answers it, facts when it names none (#847: a
    // host that loads tools late guesses `{query}`, and a refusal read as "memory failed").
    if (asked && !addressed) {
      return this.askQuestion(question, mode ?? "facts", typeof page === "number" ? page : 1, mode === undefined);
    }

    // Whose call this is, asked ONCE (review of #390): on Claude Code it is a
    // registry scan. Unbound, it is the very session the old
    // `this.session ?? this.hostSession()` found, so the recall is unchanged.
    const key = this.seenKey();
    // HOW LONG THE ANSWER TOOK (FD1 step 5, 2026-11-07): the recall itself,
    // on the server's clock, onto `mcp.recall` as `elapsedMs`.
    const startedAt = this.nowFn();
    const result = deliberateRecall(
      this.counterpart,
      {
        ...(typeof handle === "string" ? { handle } : {}),
        ...(typeof question === "string" ? { question } : {}),
        ...(askedIds.length > 0 ? { ids: askedIds } : {}),
      },
      // `scope` always, empty or not: a handoff opens only in its own folder,
      // the one `recall "handoffs"` lists it for (handoff INTERFACE-GAPS §2).
      { sessionId: this.session ?? key, closed: this.nightClosed(), scope: this.scope ?? "" },
    );
    const elapsedMs = Math.max(0, this.nowFn() - startedAt);
    if (manual !== null && result.reason === "handle-unknown") return this.manualTool(manual);
    const handleResolved = this.noteHandleResolution(handle, result);
    const resolved = this.noteIdResolutions(result) > 0 || handleResolved;
    // THE MEASUREMENT (2026-09-28): did this lookup fetch what a mechanism's
    // index offered only in part? Counted per mechanism, never the ids.
    const payload: Record<string, unknown> = {
      ...this.recallPayload(result, typeof part === "number" ? part : 1),
      ...(mode !== undefined && addressed ? { modeIgnored: "ids and handle are exact addresses; mode applies to a question only." } : {}),
    };
    // Counted from what was DELIVERED (review of #278), not what was asked:
    // an id that waited is not a lookup yet, and one is fetched whole only
    // when its last part went out.
    const delivered = result.path === "handle" ? ((payload["memories"] as { id: string; part?: number; parts?: number }[] | undefined) ?? []) : [];
    const fromIndex = delivered.length > 0 ? this.lookupsFromIndex(delivered.map((m) => ({ id: m.id, whole: (m.part ?? 1) >= (m.parts ?? 1) }))) : {};
    this.emit("mcp.recall", undefined, {
      path: result.path,
      reason: result.reason,
      // G50: did this call earn credit that `reference.ts` could not have given
      // it on its own? Ring-only, like every other number on this row.
      handleResolved: resolved,
      semantic: result.semantic,
      returned: result.memories.length,
      considered: result.considered,
      storeSize: result.storeSize,
      // Scar §2.4: a budget gets an event when it is APPROACHED, not only when
      // it blows. The three overflowed calls of 2026-09-04 emitted nothing.
      chars: payload["chars"] as number,
      truncated: payload["truncated"] === true,
      droppedForBudget: 0,
      elapsedMs,
    });
    // Only what was DELIVERED (review of #316): an id left `waiting` was not shown.
    const deliveredIds = ((payload["memories"] as { id?: unknown }[] | undefined) ?? []).map((m) => m.id).filter((x): x is string => typeof x === "string");
    this.noteRecall(
      {
        path: result.path,
        reason: result.reason,
        semantic: result.semantic,
        considered: result.considered,
        storeSize: result.storeSize,
        expanded: result.path === "handle" ? result.memories.length : 0,
        blockedBy: addressBlocked(result),
        ...(Array.isArray(payload["nights"]) && payload["nights"].length > 0 ? { nights: payload["nights"].length } : {}),
        elapsedMs,
      },
      askedIds.length,
      question,
      resolved,
      payload,
      deliveredIds,
      key,
      fromIndex,
    );
    this.markSeen(deliveredIds, key);
    const bad =
      result.reason === "no-argument" ||
      result.reason === "both-arguments" ||
      result.reason === "handle-unknown" ||
      result.reason === "closed-to-the-night" ||
      result.reason === "ids-too-many";
    return this.result(payload, bad);
  }

  /**
   * Is `recall`'s `transcripts` mode offered here (P8 lane S)? Only when the
   * entry point handed in a wiring, to a Claude Code client or another local
   * app in a folder (as such an app had it before it was a host of its own;
   * never Desktop, claude.ai or Codex, whose host this server may become at
   * `initialize`), and never under observer.
   */
  private transcriptsOffered(): boolean {
    return this.transcriptsWired() && !this.observer;
  }

  /** `transcriptsOffered` but for the stance: where an observer's ask for the log stands down, not reads a title. */
  private transcriptsWired(): boolean {
    return this.transcripts !== null && (this.host === DEFAULT_HOST || this.host === LOCAL_APP_HOST);
  }

  /**
   * `recall` asking past sessions' words (P8 lane S, `mcp/transcripts.ts`).
   * Reads only, like `last exchange`: no memory, no credit, no seen set; one
   * ring event with the kind of ask and the outcome, never the question. Reached
   * only where it is offered; a night run's session is refused.
   */
  private transcriptsTool(args: Record<string, unknown>, ask: "search" | "list" | "log"): ToolResult {
    if (this.nightReading()) {
      this.emit("mcp.recall.transcripts", undefined, { ask, reason: "night" });
      return this.result({ path: "transcripts", reason: "closed-to-the-night", detail: "A night run reads memories, not the log." }, true);
    }
    const out = transcriptsRecall(
      {
        option: this.transcripts as TranscriptsOption,
        dataDir: this.counterpart.store.dir,
        buffer: this.counterpart.spans,
        store: this.counterpart.store,
        ...(this.scopesFile === null ? {} : { scopesFile: this.scopesFile }),
        scope: this.scope ?? null,
        zone: this.counterpart.store.zone(),
        now: this.nowFn(),
        session: this.session ?? this.hostSession(),
      },
      args,
    );
    this.emit("mcp.recall.transcripts", undefined, { ask, reason: String(out.payload["reason"] ?? "") });
    return this.result(out.payload, out.bad);
  }

  /**
   * `recall` with the handle `last exchange` (2026-10-11; Mike's design of
   * 2026-10-10, "pull, not push"): the last thing said to ANOTHER session in
   * this server's directory and that session's last text reply, inside about
   * a day, each cut at a sentence — what the wake's "Last said here" line
   * points at, from the same reader (`Counterpart#lastExchange`). Read at the
   * call and never stored: no memory, no credit, no seen set, no durable row
   * — a ring event only. Never another directory's: the buffer it reads is
   * this one's. Never reached under observer (it stands down, G5). Any
   * session in the folder reads it (owner-only until 2026-10-21, when the
   * yours/guest split was removed).
   */
  private lastExchangeTool(): ToolResult {
    const reader = this.session ?? this.hostSession();
    const ex = this.counterpart.lastExchange({
      scope: this.scope,
      session: reader,
      sessions: () =>
        listSessions(this.registryDir).map((r) => ({
          session: r.sessionId,
          scope: r.scope,
          startedAt: r.startedAt,
          lastAt: Math.max(r.lastBoundaryAt, r.endedAt ?? 0),
          live: isLive(r, this.nowFn(), this.sessionTtlMs),
          endedAt: r.endedAt,
          headless: r.entrypoint !== undefined && NON_INTERACTIVE_ENTRYPOINTS.has(r.entrypoint),
        })),
    });
    this.emit("mcp.recall.lastexchange", undefined, { found: ex !== null });
    if (ex === null) {
      return this.result(
        {
          path: "handle",
          reason: "no-exchange",
          handle: LAST_EXCHANGE_HANDLE,
          detail: "No exchange with another session in this folder in about the last day was captured.",
        },
        false,
      );
    }
    return this.result(
      {
        path: "handle",
        reason: "last-exchange",
        handle: LAST_EXCHANGE_HANDLE,
        ...lastExchangeAnswer(ex, { zone: this.counterpart.store.zone(), now: this.nowFn() }),
      },
      false,
    );
  }

  /**
   * `recall` with the handle `still open` (2026-10-25, the O1 builder;
   * roadmap 10-25, lightly held): everything the wake's "Still open" carries
   * — the open threads the carry rule keeps and the core memories being
   * reconsidered, in the lane's order (`Counterpart#stillOpen`) — with ids,
   * titles and how long since each was touched, `STILL_OPEN_PAGE` to a page.
   * What the lane's tail counts, listed. Also reached by a facts question
   * that asks exactly that ("what's still open", `asksStillOpen`): measured
   * on the owner's 10-25 snapshot, those matched none of 156 open threads.
   * For THIS folder since 2026-10-26 (O2), as its wake reads the lane: its
   * own threads first, the personal ones after, another folder's work not
   * listed and not counted. Then the parked ones (P2, 2026-10-28), listed
   * last and marked `parked: true`, with `parked` their count.
   *
   * Reads only, like `last exchange`: no recall row, no credit, no seen set,
   * no quotable record — a ring event alone. Being listed is not a touch
   * (`self/identity.ts#openCarry`), so asking cannot keep a thread carried.
   * Under observer it reads the same (G5): there is nothing here to skip.
   */
  /**
   * THE NEWEST NIGHT, WHOLE (2026-10-26, OL1b item 3): its dream — title,
   * journal uncut, what it did — and the reflection after it, entry and share
   * uncut (`nights.ts#readLastNight`). Read-only, like every night: it credits
   * nothing and marks nothing seen; the memory ids it names open as usual.
   * Every host's: a chat with no console reads last night this way.
   */
  private lastNightTool(handle: string): ToolResult {
    // The two parts' room, under this server's ceiling with the words beside them (review of #645).
    const readable = this.dreamReadable();
    const night = readLastNight(this.counterpart, Math.min(LAST_NIGHT_WIRE_CHARS, this.resultCeilingChars - 4_000), readable);
    const found = night.dream !== null || night.reflection !== null;
    // Read whole, a dream is recalled: it keeps its reach (D1, `dream/recalled.ts`).
    if (night.dream !== null) this.noteDreamTouched(night.dream.id, "read");
    this.emit("mcp.recall.lastnight", undefined, { dream: night.dream !== null, reflection: night.reflection !== null, cut: night.reflectionCut ?? null });
    const rid = night.reflection?.id ?? "";
    const cutNote =
      night.reflectionCut === "summary"
        ? ` The two together were more than one answer carries, so the reflection comes as a summary (its entry cut; entryChars is the whole length): recall with handle ${rid} reads it whole.`
        : night.reflectionCut === "pointer"
          ? ` The two together were more than one answer carries, so the reflection is named by id only: recall with handle ${rid} reads it whole.`
          : "";
    return this.result(
      {
        path: "handle",
        reason: found ? "last-night" : "no-night",
        handle,
        ...(night.dream === null ? {} : { dream: { ...night.dream } }),
        ...(night.reflection === null ? {} : { reflection: { ...night.reflection } }),
        ...(found ? { nightsGloss: NIGHTS_GLOSS } : {}),
        note: found
          ? `The newest dream, whole, and the reflection after it. Reading it marks nothing: a share it shows as not yet told is still untold, and a later prompt hands it over to tell (marked told as it is handed over).${cutNote}`
          : "No dream or reflection yet: nights have not run on this memory.",
      },
      false,
    );
  }

  /** How many open threads are parked, store-wide (P2, `self/identity.ts#openCarry`); 0 when the store cannot answer. */
  private parkedCount(): number {
    const t = this.counterpart.self.tunables;
    const store = this.counterpart.store;
    return openCarry(store, store.livedDay(), t.OPEN_CARRY_DAYS, t.OPEN_CARRY_GLIMPSE_TOUCH).notCarried.size;
  }

  /**
   * `recall` with the handle `coming up` (WK2, 2026-10-30): what's due, by whole
   * title, for this folder as its wake reads it; other folders' only where the
   * setting lets them be named, and a closed folder's not even as a count.
   */
  /**
   * `recall` with the handle `manual` (H1, 2026-11-03): the installed manual's
   * index, or one section whole (`manual.ts`). Reads the package's own file,
   * never the store, so it writes nothing and credits nothing.
   */
  /** Do these words open a section of the installed manual? A missing manual says yes, so its refusal is what comes back. */
  private manualNames(asked: string): boolean {
    const manual = installedManual();
    return manual === null || findSection(manual, asked) !== null;
  }

  private manualTool(ask: NonNullable<ManualAsk>): ToolResult {
    const manual = installedManual();
    if (manual === null) {
      this.emit("mcp.recall.manual", undefined, { found: false });
      return this.refuse("recall", "manual-missing", { path: MANUAL_PATH });
    }
    const room = this.resultCeilingChars - 1_000;
    if (ask.kind === "index") {
      this.emit("mcp.recall.manual", undefined, { section: 0 });
      return this.result(
        { path: "handle", reason: "manual", handle: MANUAL_HANDLE, sections: manual.sections.length, text: clipWire(manualIndexText(manual), room) },
        false,
      );
    }
    const section = findSection(manual, ask.asked);
    if (section === null) {
      this.emit("mcp.recall.manual", undefined, { section: -1 });
      return this.refuse("recall", "manual-section-unknown", { asked: ask.asked, sections: manual.sections.map((s) => s.handle) });
    }
    this.emit("mcp.recall.manual", undefined, { section: section.n });
    return this.result(
      { path: "handle", reason: "manual", handle: section.handle, section: section.n, of: manual.sections.length, text: clipWire(section.text, room) },
      false,
    );
  }

  private comingUpTool(): ToolResult {
    const on = this.folderOn();
    const closed = this.nightClosed();
    const list = this.counterpart.comingUp({ scope: this.scope, ...(on === undefined ? {} : { exportsFrom: on }) }, closed);
    // A folder by its name; by its path only when another the door names, or this one, has the same name (FS1).
    const among = [this.scope, ...[...list.today, ...list.overdue, ...list.passed, ...list.later, ...list.otherFolders].flatMap((c) => (c.folder === null ? [] : [c.folder]))];
    const shown = (cs: readonly Cue[]): Record<string, unknown>[] =>
      cs
        .filter((c) => !closed.has(c.id))
        .map((c) => ({ c, named: this.listed(c.id, c.title) }))
        .map(({ c, named }) => ({
          id: c.id,
          ...named,
          // Beside the neutral line, only words that ask it themselves.
          ...(c.plain ? { ...(named.title === CONDITION_LINE && !limitsSharing(c.body) ? {} : { text: c.body }), plain: true } : {}),
          ...(c.due === null ? {} : { due: c.due }),
          ...(c.every === null ? {} : { every: c.every }),
          ...(c.settles === null || named.title === CONDITION_LINE ? {} : { settlesWhen: c.settles }),
          ...(list.ahead !== undefined && c.unconfirmed === true ? { unconfirmed: true } : {}),
          ...(c.folder === null ? {} : { folder: placeWords(c.folder, among) }),
          ...this.updatedField(c.id),
        }));
    const today = shown(list.today);
    const overdue = shown(list.overdue);
    const passed = shown(list.passed);
    const later = shown(list.later);
    const otherFolders = shown(list.otherFolders);
    const total = today.length + overdue.length + passed.length + later.length + otherFolders.length;
    this.emit("mcp.recall.comingup", undefined, { total });
    // With `comingUpAhead` (hosted, 2026-12-22): the nearest ahead are listed and the rest counted, those past the look-ahead with the nearest one's date.
    const ahead = list.ahead;
    const said = ahead === undefined ? null : aheadSaid(ahead, false);
    return this.result(
      {
        path: "handle",
        reason: "coming-up",
        handle: COMING_UP_HANDLE,
        total: ahead === undefined ? total : total + ahead.within - ahead.listed,
        ...(said?.atLeast === true ? { atLeast: true } : {}),
        today,
        overdue,
        passed,
        later,
        otherFolders,
        ...(said?.further === undefined ? {} : { further: said.further }),
        note:
          total === 0
            ? said === null || said.words === ""
              ? "Nothing dated is coming up here."
              : `Nothing dated in the next ${String(COMING_UP_AHEAD.DAYS)} days.${said.words}`
            : `What's due: today, then overdue (what's owed, newest first), then passed (dated facts whose day went by, nobody owing them; newest first), then later (soonest first), this folder's and what's about you or the owner; then other folders'. Recall an id to read it whole. ${UPDATED_NOTE}${said?.words ?? ""}${[...today, ...overdue, ...passed, ...later, ...otherFolders].some((c) => c["unconfirmed"] === true) ? UNCONFIRMED_NOTE : ""}${conditionNote([...today, ...overdue, ...passed, ...later, ...otherFolders])}`,
      },
      false,
    );
  }

  /**
   * `recall` with the handle `elsewhere` (2026-10-30): the folders and titles the
   * wake's Elsewhere would show with room, by its own read (`readElsewhere`): the
   * same gate, the same window, the same order, this session as its reader. So a
   * wake's `+N more folders` is what lies past the lines it printed, including
   * the folders it only counts, listed last with no title. A closed folder is
   * neither. Reads only, like `coming up`: a ring event alone.
   */
  private elsewhereTool(page: number): ToolResult {
    const closed = this.nightClosed();
    const scope = this.scope ?? "";
    const session = this.session ?? this.hostSession() ?? "";
    const all = this.lifecycle()
      .elsewhereListed({ sessionId: session, scope }, this.folderOn())
      .filter((e) => e.id === null || !closed.has(e.id));
    const pages = Math.max(1, Math.ceil(all.length / STILL_OPEN_PAGE));
    const at = Math.min(page, pages);
    const shown = all.slice((at - 1) * STILL_OPEN_PAGE, at * STILL_OPEN_PAGE).map((e) => ({ ...e, ...(e.title === null || e.id === null ? {} : this.listed(e.id, e.title)) }) as typeof e & { condition?: string });
    this.emit("mcp.recall.elsewhere", undefined, { total: all.length, page: at, shown: shown.length });
    return this.result(
      {
        path: "handle",
        reason: "elsewhere",
        handle: ELSEWHERE_HANDLE,
        total: all.length,
        page: at,
        pages,
        folders: shown.map((e) => ({
          folder: e.place,
          ...(e.title === null ? {} : { title: e.title }),
          ...(e.condition === undefined ? {} : { condition: e.condition }),
          ...(e.id === null ? {} : { id: e.id }),
          ...(e.age === null ? {} : { age: e.age }),
          ...(e.live ? { live: true } : {}),
        })),
        note:
          all.length === 0
            ? "No other folder has work to name since yesterday."
            : `Other folders' work since yesterday, as the wake's Elsewhere reads it: folders with a session open first, then newest; each one's newest title. A folder with no title was worked in, with nothing to say by title. Recall an id to read it whole.${conditionNote(shown)}`,
      },
      false,
    );
  }

  /** The newest handoff's words for a ChatGPT wake. One that can't be read costs its line, never the wake. */
  private leftOff(): string | null {
    try {
      return leftOffWords(this.counterpart.readHandoffs(this.scope ?? ""));
    } catch {
      return null;
    }
  }

  private handoffsHereTool(): ToolResult {
    const listed = this.counterpart.handoffsHere(this.scope ?? "");
    const after = this.counterpart.sinceNewestHere(this.scope ?? "", this.folderOn());
    const since = after.since.map((s) => ({ id: s.id, ...(s.chapter ? { title: s.title } : this.listed(s.id, s.title)), ...(s.status === null ? {} : { status: s.status }), ...(s.chapter ? { chapter: true } : {}) }));
    this.emit("mcp.recall.handoffshere", undefined, { total: listed.length });
    return this.result(
      {
        path: "handle",
        reason: "handoffs-here",
        handle: HANDOFFS_HERE_HANDLE,
        total: listed.length,
        // What the wake's `+N` under "Since, here" and "Yesterday here" count (WK2).
        ...(after.since.length === 0 ? {} : { sinceNewest: since }),
        ...(after.yesterday.length === 0 ? {} : { yesterdayChapters: after.yesterday }),
        handoffs: listed.map((h) => ({
          id: h.id,
          writtenOn: h.writtenOn,
          ...(h.session === null ? {} : { session: h.session.slice(0, 8) }),
          ...(h.model === null ? {} : { model: h.model }),
          excerpt: h.excerpt,
          ...(h.condition === undefined ? {} : { condition: h.condition }),
          daysLeft: h.daysLeft,
        })),
        note:
          listed.length === 0
            ? "No live handoff in this folder."
            : `This folder's live handoffs, newest first. Recall an id to read one whole; retire one whose work is done with session_end's retireHandoff: [id]. daysLeft is the lived days until it stops showing.${conditionNote([...since, ...listed])}`,
      },
      false,
    );
  }

  /**
   * `updated: "YYYY-MM-DD"` for an open or state memory (P8 §4, `core/updated.ts`):
   * the day of its last authored write, not a confirmation. {} for anything else.
   */
  private updatedField(id: string): { updated?: string } {
    const d = updatedDay(this.counterpart.store, id);
    return d === null ? {} : { updated: d };
  }

  /** A listed memory's title, with what it and its newer versions say of who may be told (`said-line.ts#listedAs`, 2026-12-23). */
  private listed(id: string, title: string): { title: string; condition?: string } {
    return listedAs(this.asksOf(id), title);
  }

  /** What it and its newer versions ask of who may be told, without what a reader isn't shown of them (`recall/standing.ts#versionsOver`). */
  private asksOf(id: string): readonly string[] {
    const store = this.counterpart.store.asShown();
    const pending = pendingKeys(store);
    return requestsOf(store, id, (x, body) => shownBody(store, x, body, pending), (x) => this.folderShut(x));
  }

  private stillOpenTool(page: number, routed: boolean, closed: ReadonlySet<string> = NOTHING_CLOSED, modeDefaulted = false): ToolResult {
    // For this folder, as its wake reads it (O2, 2026-10-26): its own first,
    // the personal ones after, another folder's work not listed or counted;
    // a joined folder the setting has off is not this one's (`folderOn`).
    const on = this.folderOn();
    const open = this.counterpart.stillOpen({ scope: this.scope, ...(on === undefined ? {} : { exportsFrom: on }) }, closed);
    const items = closed.size === 0 ? open.items : open.items.filter((i) => !closed.has(i.id));
    const parked = closed.size === 0 ? open.parked : items.filter((i) => i.parked === true).length;
    const comingUp = closed.size === 0 ? open.comingUp : open.comingUp.filter((i) => !closed.has(i.id));
    const pages = Math.max(1, Math.ceil(items.length / STILL_OPEN_PAGE));
    const at = Math.min(page, pages);
    const shown = items.slice((at - 1) * STILL_OPEN_PAGE, at * STILL_OPEN_PAGE);
    // What is listed on this page alone, once each.
    const named = shown.map((i) => this.listed(i.id, i.title));
    const namedNext = at === 1 ? comingUp.map((c) => this.listed(c.id, c.title)) : [];
    this.emit("mcp.recall.stillopen", undefined, { total: items.length, page: at, shown: shown.length, parked, routed });
    const touched = (n: number): string => (n === 0 ? "this lived day" : n === 1 ? "1 lived day ago" : `${String(n)} lived days ago`);
    // MAY BE DONE (2026-11-07, SO1 step 1): what the night saw but would not
    // close, and what the reflection thought looks done but wasn't sure of —
    // listed beside the item, never asked (`open-close.ts#mayBeDoneOf`).
    const maybe = mayBeDoneOf(this.counterpart.store);
    const maybeShown = shown.filter((i) => maybe.has(i.id)).length;
    // THE PARKED, LISTED AND MARKED (P2, 2026-10-28): after every carried
    // item, the open threads nobody touched in `OPEN_CARRY_DAYS` lived days —
    // in no lane of the wake, not closed. Said once here, `parked: true` on each.
    const carried = items.length - parked;
    const parkedNote =
      parked === 0
        ? ""
        : ` ${carried === 0 ? (parked === 1 ? "It is" : "All are") : parked === 1 ? "The last one is" : `The last ${String(parked)} are`} parked (parked: true): open, untouched for ${String(this.counterpart.self.tunables.OPEN_CARRY_DAYS)}+ lived days, so left out of the wake's Still open — not closed. A touch (opened by id and used, quoted, drawn on, revised) brings one back.`;
    return this.result(
      {
        path: "handle",
        reason: "still-open",
        handle: STILL_OPEN_HANDLE,
        // The check-before-advising line (P8 §4), where a transcript source exists.
        ...(this.transcriptsOffered() ? { check: CHECK_LOG_LINE } : {}),
        ...(routed ? { routed: "a facts question asking what is still open is answered by this handle" } : {}),
        ...(modeDefaulted ? { modeDefaulted: RECALL_MODE_DEFAULTED } : {}),
        total: items.length,
        page: at,
        pages,
        ...(parked === 0 ? {} : { parked }),
        items: shown.map((i, k) => ({
          id: i.id,
          ...named[k],
          touched: touched(i.livedDaysSinceTouched),
          ...this.updatedField(i.id),
          ...(i.reconsidering === true ? { reconsidering: "a core memory being reconsidered: keep or retire it" } : {}),
          ...(i.date === undefined ? {} : { date: i.date }),
          ...(i.settlesWhen === undefined || named[k]?.title === CONDITION_LINE ? {} : { settlesWhen: i.settlesWhen }),
          ...(i.parked === true ? { parked: true } : {}),
          ...((): Record<string, unknown> => {
            const m = maybe.get(i.id);
            return m === undefined ? {} : { mayBeDone: m.shows === undefined ? m.why : `${m.why} (${m.shows})` };
          })(),
        })),
        // "COMING UP", BY TITLE (WK1, 2026-10-30): the wake lists what is due
        // today and the oldest overdue and counts the rest, naming this
        // handle as their door. On the first page only. What is due today and the overdue are listed
        // whole; with `comingUpAhead` (hosted) what is ahead is the nearest `COMING_UP_AHEAD.LISTED`,
        // the rest counted in the note; without it, it is the few days the horizon holds.
        ...(comingUp.length === 0 || at !== 1
          ? {}
          : {
              comingUp: comingUp.map((c, k) => ({
                id: c.id,
                ...namedNext[k],
                ...(c.due === undefined ? {} : { due: c.due }),
                ...(c.every === undefined ? {} : { every: c.every }),
                ...(c.overdue === true ? { overdue: true } : {}),
                ...(c.passed === true ? { passed: true } : {}),
                ...(c.unconfirmed === true ? { unconfirmed: true } : {}),
                ...this.updatedField(c.id),
              })),
            }),
        note:
          (items.length === 0
            ? "Nothing is still open."
            : `${carried === 0 ? `Nothing open is carried in the wake's "Still open" now.` : `What "Still open" carries, in the wake's order: what is live first, newest touched first.`}${at < pages ? ` More on page ${String(at + 1)} (page: ${String(at + 1)}).` : ""} Recall an id to read it whole. A lived day is a day the memory was in use. ${UPDATED_NOTE}`) +
          parkedNote +
          (maybeShown === 0
            ? ""
            : ` ${maybeShown === 1 ? "One is" : `${String(maybeShown)} are`} marked mayBeDone: the night thought it may be done but wasn't sure enough to close it, and the memory in brackets is why. If it is done, close it (a write that updates it with unresolved: false); nobody is asked. A question to the owner (status asked) closes only on the owner's answer, never on this mark.`) +
          (comingUp.length === 0 || at !== 1
            ? ""
            : ` comingUp: what the wake's "Coming up" lists or counts, the overdue first (overdue: true, what someone owes; the longest past its date first), then what passed (passed: true, a dated fact nobody owes), then by date.${open.ahead === undefined ? "" : aheadSaid(open.ahead, true).words}${comingUp.some((c) => c.unconfirmed === true) ? UNCONFIRMED_NOTE : ""}`) +
          conditionNote([...named, ...namedNext]),
      },
      false,
    );
  }

  /**
   * A QUESTION, answered by its mode (Release B, 2026-10-03). Embedded in
   * line first — the one deliberate path allowed to (the ruling of
   * 2026-09-04) — with every way the embedding can decline said by name
   * (`deliberate.ts#embedQuestion`, which the console's `ask` shares). The
   * answer is the mode's own rendering, shipped whole as `answer`; the ids it
   * showed go to the seen set and the quotable record.
   */
  private async askQuestion(question: string, mode: "facts" | "meaning", page: number, modeDefaulted: boolean): Promise<ToolResult> {
    const embedded = await embedQuestion(this.embedder, question);
    // THE GATE AGAIN, after this tool's wait: a migration that committed
    // during the embedding's round-trip must not be recalled past.
    const moved = this.schemaGate("recall");
    if (moved !== null) return moved;
    // Asked once (review of #390), as on the address path.
    const key = this.seenKey();
    const ctx = {
      counterpart: this.counterpart,
      sessionId: this.session ?? key,
      ...(this.scope === undefined ? {} : { scope: this.scope }),
      vector: embedded.vector,
      semantic: embedded.semantic,
      asker: "self" as const,
      closed: this.nightClosed(),
    };
    let answer: string;
    let withParts: string | null = null;
    let ids: readonly string[];
    let body: Record<string, unknown>;
    let row: RecallRowFields;
    // HOW LONG THE MODE TOOK (FD1 step 5, 2026-11-07): the mode's own answer,
    // embedding left out (its round-trip is the embedder's, not the journal's),
    // so meaning mode's linear cost in episodes can be watched. On `mcp.recall`
    // as `elapsedMs`; candidate-first selection waits for ~1,000 chapters or a
    // 200 ms ask (the FD1 step 5 read).
    const startedAt = this.nowFn();
    if (mode === "facts") {
      const r = factsRecall({ ...ctx, mayShow: this.mayShowPart() }, question, { page });
      const rendered = renderFactsShown(r);
      // Everything below is measured and chosen on the page without the lines
      // under its summaries; they go in last, if the whole result has room.
      answer = rendered.plain;
      if (rendered.text !== rendered.plain) withParts = rendered.text;
      // The page's results only: the title tail (`r.tail`) is listed, not
      // shown with its words, so it is not seen, not quotable and not in
      // `ids` (2026-10-20, from the benchmark loss read; helps real recall
      // too; lightly held, revisit).
      // The window's best matches from before it (TW1) are shown with their
      // words, as results are: seen and quotable, so in `ids` too.
      // Only when the answer kept them: dropped for room, they were not shown (review of #904).
      ids = [...r.memories.map((m) => m.id), ...rendered.fromBeforeIds];
      body = {
        matched: r.matched,
        page: r.page,
        pages: r.pages,
        ...(r.faded > 0 ? { faded: r.faded } : {}),
      };
      row = {
        path: "question",
        reason: r.reason,
        semantic: r.semantic,
        considered: r.considered,
        storeSize: r.storeSize,
        expanded: 0,
        blockedBy: r.blockedBy,
        mode,
        matched: r.matched,
        shown: r.memories.length,
        faded: r.faded,
        page: r.page,
        ...(r.time === null
          ? {}
          : { time: r.time.soft === true ? "soft" : r.time.thin !== undefined ? "thin" : r.fromBefore?.early !== undefined ? "early" : r.fromBefore?.after === true ? "after" : r.fromBefore?.ahead === true ? "told-before" : (r.time.anchor?.kind ?? "window") }),
        ...(r.tail.length === 0 ? {} : { tail: r.tail.map((t) => t.id) }),
      };
    } else {
      const r = meaningRecall(ctx, question, { page });
      answer = renderMeaning(r);
      ids = r.shown;
      body = { page: r.page, pages: r.pages, counts: { ...r.counts } };
      row = {
        path: "question",
        reason: r.reason,
        semantic: r.semantic,
        considered: r.counts.moments + r.counts.faded,
        storeSize: 0,
        expanded: 0,
        blockedBy: {},
        mode,
        matched: r.counts.moments,
        shown: ids.length,
        faded: r.counts.faded,
        page: r.page,
        counts: { ...r.counts },
      };
    }
    row = { ...row, elapsedMs: Math.max(0, this.nowFn() - startedAt) };
    const payload: Record<string, unknown> = {
      path: "question",
      mode,
      ...(modeDefaulted ? { modeDefaulted: RECALL_MODE_DEFAULTED } : {}),
      reason: row.reason,
      semantic: row.semantic,
      ...body,
      chars: answer.length,
      answer,
      ids: [...ids],
    };
    // DREAMS THE QUESTION REACHES (2026-10-26, OL1b; by what they were about,
    // D1 2026-10-27): a dream is not a memory, so neither mode finds one; it
    // rides beside the answer, labelled [dream] in the answer's own words and
    // in `nights`, on its first page (`nights.ts#nightsForQuestion`). Credits
    // no memory. Worked out BEFORE the row is written (review of #663), so the
    // row says which dream came, why and at what score, and its `chars` is the
    // answer as shipped. Not for the dream's own background agent (review of
    // #663): a session with a dream begun gets no dream lines, so old journals
    // are not folded into tonight's merges.
    const naming = asksAboutDreams(question);
    const readable = this.dreamReadable();
    const candidates = page === 1 && !this.dreamingNow(ctx.sessionId) ? dreamCandidates(this.counterpart, naming, readable) : null;
    const dreams =
      candidates === null
        ? []
        : nightsForQuestion(this.counterpart, question, ids, (t) => contentWords(t), {
            meaning: await this.dreamMeaning(question, embedded.vector, candidates),
            candidates,
            ...(readable === undefined ? {} : { readable }),
          });
    // The answer first (review of #645): a dream that would carry the result
    // past its ceiling stays out, so the net never cuts the answer for it.
    // Measured with the dream's lines in the answer, as it will ship.
    const dreamGloss = `${NIGHTS_GLOSS} recall with handle "last dream" reads the newest whole, and a dream's id alone reads that one whole.`;
    const withDreams = (words = answer): Record<string, unknown> => {
      const shown = dreams.map((d) => ({ night: d.night, why: QUESTION_NIGHT_WHY[d.why] }));
      const text = withDreamLines(words, shown, naming);
      return {
        ...payload,
        chars: text.length,
        answer: text,
        nights: shown.map((d) => ({ ...d.night, why: d.why })),
        nightsGloss: dreamGloss,
      };
    };
    while (dreams.length > 0) {
      if (wireChars(JSON.stringify(withDreams())) <= this.resultCeilingChars) break;
      dreams.pop();
    }
    let shipped = dreams.length > 0 ? withDreams() : payload;
    if (withParts !== null) {
      const more = dreams.length > 0 ? withDreams(withParts) : { ...payload, chars: withParts.length, answer: withParts };
      if (wireChars(JSON.stringify(more)) <= this.resultCeilingChars) shipped = more;
    }
    const shippedChars = typeof shipped["chars"] === "number" ? shipped["chars"] : answer.length;
    this.emit("mcp.recall", undefined, {
      path: "question",
      mode,
      reason: row.reason,
      semantic: row.semantic,
      returned: ids.length,
      considered: row.considered,
      chars: shippedChars,
      truncated: false,
      droppedForBudget: 0,
      elapsedMs: row.elapsedMs ?? 0,
    });
    // On the durable row (review of #663, to calibrate the bar on live use):
    // each dream that came, why, and its meaning score.
    const dreamRow = dreams.length === 0 ? row : { ...row, dreams: dreams.map((d) => ({ id: d.night.id, why: d.why, score: d.score })) };
    this.noteRecall(dreamRow, 0, question, false, shipped, ids, key);
    this.markSeen(ids, key);
    this.noteAsked(ids, key, question);
    if (dreams.length === 0) return this.resultOnce(shipped, "answer");
    this.emit("mcp.recall.nights", undefined, { dreams: dreams.length, why: dreams.map((d) => d.why).join(",") });
    // A dream is recalled (its reach widens, `dream/recalled.ts`) when the
    // question PROMPTED it — matched by words or meaning on a question that
    // asks about dreams — or it is the newest and the question asked when.
    // Not the fallback newest on any question with a dream word ("dream" is a
    // product word here), and not a dream beside an ordinary answer: a list
    // shown credits nothing (the 09-14 rule for memories). Review of #663.
    if (naming) for (const d of dreams) if (TOUCHING_WHYS.has(d.why)) this.noteDreamTouched(d.night.id, "asked");
    return this.resultOnce(shipped, "answer");
  }

  /**
   * IS THIS SESSION DREAMING? A dream begun under its session id and not yet
   * journaled or undone (the dream's own background agent, calling recall
   * mid-dream). Never throws: a read that fails answers no.
   */
  private dreamingNow(session: string): boolean {
    try {
      return this.counterpart.store.dreams({ limit: 5 }).some((d) => d.state === "begun" && d.session === session);
    } catch {
      return false;
    }
  }

  /**
   * THE FOLDER RULE FOR A DREAM (D1, 2026-10-27): a dream written here, or
   * with no folder, reads here; one written in another folder only while the
   * folder setting has that folder on — the rule a chapter or a thread obeys
   * to be named in another folder's wake (`folderOn`). No setting file:
   * every dream. A setting that will not read: only this folder's and the
   * placeless.
   */
  private dreamReadable(): DreamReadable | undefined {
    const on = this.folderOn();
    if (on === undefined) return undefined;
    let here: string;
    try {
      here = canonicalScopePath(this.scope);
    } catch {
      here = this.scope;
    }
    return (scope) => {
      if (scope === null || scope.trim().length === 0) return true;
      let there: string;
      try {
        there = canonicalScopePath(scope);
      } catch {
        there = scope;
      }
      return there === here || on(scope);
    };
  }

  /** Journal vectors, by dream id (and its journal's length and title, should it be written again), for this process's life. */
  private readonly dreamVectors = new Map<string, readonly (readonly number[])[]>();

  /**
   * WHAT EACH REACHABLE DREAM MEANS AGAINST THE QUESTION (D1, 2026-10-27):
   * the best cosine of its title and journal passages (`dreamPassages`)
   * against the question — or, for a question that names dreaming, against
   * what is left once the dream words are out (every journal says "I
   * dreamed", so those words would match them all). Embedded on the fly with
   * the question's own embedder, over `dreamCandidates` (at most
   * `QUESTION_NIGHTS_LOOKBACK` dreams; for a question that does not name
   * dreaming, fewer as they fade), computed once per recall; kept in memory, never in box 3 (NOTES "D1": a
   * `drm_` row there would be read by every memory scan). No embedder, or
   * nothing left to embed: an empty map. Never throws.
   */
  private async dreamMeaning(question: string, questionVector: number[] | null, candidates: readonly DreamRow[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    const embedder = this.embedder;
    if (embedder === null) return out;
    try {
      if (candidates.length === 0) return out;
      let q: number[] | null = questionVector;
      if (asksAboutDreams(question)) {
        const left = dreamlessQuestion(question);
        q = left.length === 0 ? null : await embedder.vector(left);
      }
      if (q === null || q.length === 0) return out;
      for (const d of candidates) {
        const key = `${d.id}:${String(d.journal?.length ?? 0)}:${d.title ?? ""}`;
        let vecs: readonly (readonly number[])[] | undefined = this.dreamVectors.get(key);
        if (vecs === undefined) {
          const made: number[][] = [];
          for (const text of dreamPassages(d)) {
            const v = await embedder.vector(text);
            if (v !== null && v.length === q.length) made.push(v);
          }
          vecs = made;
          // An embedder that failed for every passage is not remembered as "no meaning".
          if (made.length > 0) this.dreamVectors.set(key, vecs);
        }
        let best = Number.NEGATIVE_INFINITY;
        for (const v of vecs) best = Math.max(best, cosine(q, v));
        if (Number.isFinite(best)) out.set(d.id, best);
      }
    } catch {
      return out;
    }
    return out;
  }

  /** A dream was recalled: its reach widens (`dream/recalled.ts`). Never throws; nothing under observer. */
  private noteDreamTouched(id: string, how: DreamTouch): void {
    this.telemetry(() => {
      noteDreamRecalled(this.counterpart.store, this.observer, id, how);
    });
  }

  /**
   * THE QUOTABLE RECORD (Release B, 2026-10-03): the memories a question's
   * answer showed with their words, recorded for the asking session so the
   * boundary's credit pass may count a QUOTE of one (`Counterpart#
   * creditReferences`, `reference.ts`'s verbatim window) — the owner's 09-14
   * rule, opening or quoting credits, extended to deliberate results. A list
   * shown does not credit; only a quote of its words in a reply does. Keyed
   * like the seen set (`seenKey`); nothing for a session nobody identified.
   * Never throws.
   */
  private noteAsked(ids: readonly string[], key?: string, question?: string): void {
    // Not under observer, whose store may be writable (a launch directory's, Desktop's).
    if (ids.length === 0 || this.observer) return;
    const session = key ?? this.seenKey();
    if (session === UNBOUND_SESSION) return;
    this.telemetry(() => {
      this.counterpart.noteAsked(session, ids, question === undefined ? {} : { question });
    });
  }

  /**
   * THE DURABLE ROW for one deliberate recall (2026-09-20, E2).
   *
   * `docs/recall-surfacing-diagnosis-2026-09-18.md`: this adapter wrote no
   * durable row at all, so "the session went looking and nothing came" and "the
   * session never went looking" were the same silence, and the fired view could
   * only call the mechanism blind. The ring emit above is unchanged — it is the
   * live debugging channel and it dies with the process; this is the fact that
   * outlives it.
   *
   * **Never the question.** `queryChars` is its LENGTH: a deliberate question
   * is the one string on this path that could carry somebody's private words,
   * and a row in a store that will be read months later may not hold it (scar
   * §2.20). The ids it DELIVERED are on it, bounded, and its session when
   * known (2026-10-11, `MCP_RECALL_EVENT`'s note) — never the ids it was asked
   * for and did not give.
   *
   * A row written before 2026-10-21 may carry `confidential-withheld` in
   * `blockedBy`; that gate is retired and no new row carries it.
   *
   * A question's row (2026-10-03) carries its `mode`, how many matched, how
   * many were shown and how many listed faded, and the page — still counts.
   *
   * Never throws: a tool answer may not fail because its telemetry did.
   */
  private noteRecall(
    row: RecallRowFields,
    askedIds: number,
    question: unknown,
    handleResolved: boolean,
    payload: Record<string, unknown>,
    delivered: readonly string[],
    // Whose call this was, keyed like the seen set (`seenKey`, asked once by
    // the caller); absent from the row when nobody knows, so a reader falls
    // back on its own guess rather than on a sentinel.
    session: string,
    fromIndex: Partial<Record<FitMechanism, number>> = {},
  ): void {
    // An observer's read leaves no row, whichever way it is an observer: the
    // store's own bit refuses it at the seam, a launch directory's does not.
    if (this.observer) return;
    const byAddress = row.path === "handle";
    const shown = row.shown ?? 0;
    const listed = row.tail === undefined ? null : boundedIds(row.tail);
    this.telemetry(() => {
      this.counterpart.noteAdapterEvent(MCP_RECALL_EVENT, {
        ...(session === UNBOUND_SESSION ? {} : { session }),
        path: row.path,
        reason: row.reason,
        ...(row.mode === undefined ? {} : { mode: row.mode }),
        // WHAT WAS ASKED, as shapes and sizes. Never the words.
        queryChars: typeof question === "string" ? question.trim().length : 0,
        askedIds,
        handleResolved,
        semantic: row.semantic,
        // What came back, split the way the reader's question splits: an
        // expansion answered an address, a question's answer showed results.
        surfaced: byAddress ? 0 : shown,
        expanded: byAddress ? row.expanded : 0,
        // A night opened by its id (review of #538): counted apart, so a row
        // that opened a dream does not read as an address that held nothing.
        ...(row.nights === undefined ? {} : { nights: row.nights }),
        // A question's dreams, why, and score (D1, review of #663).
        ...(row.dreams === undefined ? {} : { dreams: row.dreams }),
        ...(row.matched === undefined ? {} : { matched: row.matched }),
        ...(row.faded === undefined ? {} : { faded: row.faded }),
        ...(row.page === undefined ? {} : { page: row.page }),
        ...(row.time === undefined ? {} : { time: row.time }),
        ...(row.counts === undefined ? {} : { counts: row.counts }),
        // How long the recall took, ms (FD1 step 5): the mode's answer for a
        // question, the address read for an id or handle.
        ...(row.elapsedMs === undefined ? {} : { elapsedMs: row.elapsedMs }),
        considered: row.considered,
        storeSize: row.storeSize,
        chars: payload["chars"] ?? 0,
        truncated: payload["truncated"] === true,
        droppedForBudget: 0,
        // THE POINT OF THE ROW: what kept the rest out, by name.
        blockedBy: row.blockedBy,
        // How many of the expanded ids a mechanism's index had offered only
        // in part (2026-09-28) — the lookup's use, per mechanism. Counts only.
        ...(Object.keys(fromIndex).length > 0 ? { fromIndex } : {}),
        // What it DELIVERED, by id, bounded (2026-10-11): the memories a
        // look-up opened or a question's answer showed.
        ...boundedIds(delivered),
        // What a facts answer LISTED by title only (2026-10-20, from the
        // benchmark loss read; helps real recall too; lightly held, revisit
        // ~10-27): not delivered,
        // so apart from `ids`; joined later against opens by id.
        ...(listed === null || listed.idCount === 0 ? {} : { tail: listed.idCount, tailIds: listed.ids }),
      });
      // The ring emit above already carries this call; a telemetry write that
      // failed must not become the answer the model receives (`telemetry`).
    });
  }

  /**
   * THE HANDLE-EXPANSION CREDIT SEAM (LAUNCH-STATUS G50), the tool half.
   *
   * A deliberate expansion BY TITLE read the whole memory and earned nothing:
   * the boundary's credit pass takes its expansions from the transcript, and
   * `recall/reference.ts` credits literal `mem_…` addresses only — a title is
   * counted `unresolvedHandles` and credits nothing, because that module
   * resolves nothing fuzzily and must not start. The resolution belongs to
   * whoever performed it, which is this tool, so this tool records it
   * (`adapters/expansions.ts`) and the hook translates the transcript's own
   * handle with it.
   *
   * EVERY OUTCOME OF THIS PATH IS RECORDED, and the refusals are recorded as
   * `null` — a shadow that translates nothing and, being the newest answer,
   * overrides an earlier resolution of the same handle IN THE SAME PROJECT.
   * That is not tidiness, it is §5 G6: the log is keyed by the handle, because
   * RESOLUTION is deterministic, but a REFUSAL is not. `handle-unknown` and
   * `handle-ambiguous` shadow — a title since renamed away, or gone ambiguous,
   * must not go on crediting the memory it used to name. (A confidential
   * refusal shadowed too until that gate was retired, 2026-10-21.)
   *
   * **THE SHADOW IS NOT THE WHOLE GUARD, and the first draft of this method
   * said it was.** A shadow only exists where an answer was given.
   * Three askings get no answer and leave no shadow — a call that never reached
   * `expandHandle`, a `{ handle, question }` the dispatcher refuses as
   * `both-arguments` before this path exists, and a refusal whose write failed
   * (`recordHandleResolution` returns false; it may not throw at a tool). Each
   * of those still puts the title in the transcript, so each still reaches a
   * boundary looking for a translation. What stops them is the SCOPE recorded on
   * every line, which `readHandleResolutions` filters on: another project's
   * resolution cannot answer this project's handle. `scope` is therefore
   * load-bearing here, not forensics.
   *
   * Filtering also retires the price the first draft accepted — a stranger's
   * refusal between the owner's call and the owner's Stop costing the owner the
   * credit — because that shadow now carries the stranger's scope.
   *
   * The `ids` path is `noteIdResolutions`' (2026-12-04): a live id is a
   * literal address the credit pass already sees; only one whose use belongs to
   * another memory (superseded since) is recorded, from `perId`.
   *
   * Never throws and never changes the answer. A write that FAILED is not
   * symmetrical, though, and the asymmetry is worth naming: a lost RESOLUTION
   * costs credit (safe), a lost REFUSAL leaves an older resolution standing
   * where a shadow should have been (not safe). Across projects the scope filter
   * makes that moot — the older resolution belongs to a directory the next
   * boundary is not in. Within one project directory it is the residual this
   * seam is known to carry.
   */
  private noteHandleResolution(handle: unknown, result: DeliberateResult): boolean {
    // An observer's read records nothing, a resolution included: the
    // line is a file beside the store, which no store seam would refuse.
    if (this.observer) return false;
    if (typeof handle !== "string" || handle.trim().length === 0) return false;
    if (result.path !== "handle") return false;
    const reached = resolvedIdOf(result);
    if (reached === undefined) return false;
    // An old id passed as the handle reads as itself; its use lands on the
    // memory standing for it now, as on the `ids` path (`creditTargetOf`).
    const id = reached === null ? null : creditTargetOf(this.counterpart.store, reached);
    const written = recordHandleResolution(this.registryDir, {
      handle,
      id,
      scope: this.scope,
      at: this.nowFn(),
    });
    return written && id !== null;
  }

  /**
   * THE IDS PATH'S RESOLUTIONS (2026-12-04, mcp/INTERFACE-GAPS §9's
   * remainder). A literal id is credited at the boundary as typed, so an id
   * since SUPERSEDED credited nobody: the read showed it (or forwarded to its
   * successor), but the boundary saw only the archived row and refused it. Each
   * id whose use belongs to another memory (`PerIdOutcome.credits`, set by
   * `expandIds`) is recorded here exactly as a handle's resolution is, keyed
   * by the id typed — the transcript carries that string, and
   * `translateExpansions` maps it the same way. A live id records nothing.
   * Returns how many were written. Never throws.
   */
  private noteIdResolutions(result: DeliberateResult): number {
    if (this.observer || result.path !== "handle" || result.perId === undefined) return 0;
    let n = 0;
    for (const p of result.perId) {
      if (p.credits === undefined) continue;
      if (recordHandleResolution(this.registryDir, { handle: p.id, id: p.credits, scope: this.scope, at: this.nowFn() })) n += 1;
    }
    return n;
  }

  /**
   * THE LOOKUP LEDGER, read from the recall tool (2026-09-28): the expanded
   * ids a dream's or a reflection's latest index offered only in part.
   * `noteLookups` also marks them fetched, so a change made from one reads as
   * made from the whole. Never throws: a tool answer may not fail because its
   * measurement did.
   */
  private lookupsFromIndex(delivered: readonly { id: string; whole: boolean }[]): Partial<Record<FitMechanism, number>> {
    let counted: Partial<Record<FitMechanism, number>> = {};
    // `noteLookups` marks what it counts, so an observer's read is not counted.
    if (this.observer) return counted;
    this.telemetry(() => {
      counted = noteLookups(this.counterpart.store, delivered);
    });
    return counted;
  }

  /**
   * The ADDRESS payload, BOUNDED: `handle` or `ids` answers "what did it
   * say" and ships as much body as the total budget allows, in parts. See
   * `deliberate.ts`'s size constants for the measurement that set them. (A
   * question's answer is its mode's rendering — `askQuestion`.)
   */
  private recallPayload(result: DeliberateResult, part = 1): Record<string, unknown> {
    // By address, IN PARTS (2026-09-28): each body a part at a time, the ids
    // past the total waiting by name.
    const bounded = boundById(result.memories, part);
    const lastPart = Math.max(1, ...bounded.memories.map((m) => m.parts ?? 1));
    // NIGHTS SHARE THE SAME ROOM (review of #538): a summary is bounded on its
    // own (`nights.ts`'s caps), but ten of them beside the memories could
    // still pass the ceiling. They take what the memories left, weighed the
    // way `boundById` weighs, and a night past it WAITS by id like a memory.
    let wire = bounded.memories.reduce((n, m) => n + 2 * wireChars(JSON.stringify(m, null, 2)), 0);
    const nights: NightSummary[] = [];
    const nightsWaiting: string[] = [];
    for (const n of result.nights ?? []) {
      const cost = 2 * wireChars(JSON.stringify(n, null, 2));
      const shipped = bounded.memories.length + nights.length > 0;
      if (nightsWaiting.length > 0 || (shipped && wire + cost > RECALL_ID_RESULT_CHARS)) {
        nightsWaiting.push(n.id);
        continue;
      }
      wire += cost;
      nights.push(n);
    }
    // A dream opened by its id is recalled: it keeps its reach (D1, `dream/recalled.ts`).
    for (const n of nights) if (n.kind === "dream") this.noteDreamTouched(n.id, "read");
    const waiting = [...(bounded.waiting ?? []), ...nightsWaiting];
    return {
      path: result.path,
      reason: result.reason,
      semantic: result.semantic,
      considered: result.considered,
      storeSize: result.storeSize,
      returned: bounded.memories.length,
      chars: bounded.chars,
      truncated: bounded.truncated,
      ...(bounded.truncated
        ? {
            budget: `By id, a body comes in parts of ${RECALL_BODY_CHARS} characters ("part" of "parts" on each; bodyChars is the whole length).${part < lastPart ? ` Ask again with the same ids and part: ${String(part + 1)} for the next.` : " That was the last part."}`,
          }
        : {}),
      ...(waiting.length > 0
        ? {
            waiting,
            more: `No room for ${String(waiting.length)} of the ids in one result: ask again with ids: [${waiting.join(", ")}].`,
          }
        : {}),
      ...(result.ambiguous.length > 0 ? { ambiguous: [...result.ambiguous] } : {}),
      // `credits` is bookkeeping for the boundary, not the answer: off the wire.
      ...(result.perId === undefined ? {} : { perId: result.perId.map((p) => ({ id: p.id, reason: p.reason })) }),
      ...(result.reason === "ids-too-many"
        ? { refused: `At most ${RECALL_MAX_IDS} ids per call. Effort is not enumeration.` }
        : {}),
      ...(result.reason === "handle-unknown" && result.nightAsked !== undefined
        ? { notFound: `No ${result.nightAsked} by that id in this memory. The console's read-only \`counterparts night\` lists the recent ones.` }
        : {}),
      // A NIGHT asked for by its id (2026-10-20, `nights.ts`): a read-only
      // summary beside the memories. Opening one credits nothing.
      ...(nights.length > 0 ? { nights: nights.map((n) => ({ ...n })), nightsGloss: NIGHTS_GLOSS } : {}),
      ...(result.reason === "closed-to-the-night"
        ? { refused: "That was written in a folder that doesn't export, so the night doesn't read it." }
        : {}),
      ...(result.reason === "both-arguments"
        ? { refused: "One kind of ask per call: a question (with a mode), ids, or a handle." }
        : {}),
      ...(result.reason === "no-argument"
        ? { refused: `Send a question (${RECALL_MODE_WORDS}), or ids, or a handle.` }
        : {}),
      // Opened whole, its own request is in its words; that a newer one in a folder that's off asks for care is nowhere else.
      memories: bounded.memories.map(({ id, ...m }) => ({ id, ...(this.asksOf(id).includes(AWAY_LINE) ? { condition: AWAY_LINE } : {}), ...m })),
      /** The label the ruling of 2026-09-04 put on every delivered chapter,
       *  glossed once here so `journal: true` on a row is not a bare boolean the
       *  reader has to guess the meaning of (`deliberate.ts#JOURNAL_GLOSS`).
       *  CONDITIONAL, like `budget`, `refused` and `withheld` beside it: 207
       *  bytes explaining a flag that is not on any row is the wire budget spent
       *  on a word nobody read. */
      ...(bounded.memories.some((m) => m.journal) ? { journal: JOURNAL_GLOSS } : {}),
    };
  }

  /**
   * `status` — the census (§5 G7). Counts, kinds, bands, dates. No ids, no
   * bodies, and NO CONTENT HASHES: a hash of low-entropy content is
   * brute-forceable, so a hash in the record of a removal is a leak of the
   * thing removed (scar §2.20).
   *
   * The symmetry counters are the useful minimum CONTRACT §7 OQ2 names —
   * created versus exited per kind. They are the numbers that made v1's
   * pathologies visible; a store census on its own never did.
   *
   * REPLACED IS NOT EXITED (2026-09-30, U13). A row a newer reading carries — a
   * revision, a merge, a chapter's copy rebuilt when the chapter grew — is
   * counted under `replaced`, apart from the real exits (let go, removed).
   * Until then every archived row was an exit, and a store whose chapters kept
   * growing read as forgetting its self-kind memories. Which is which is
   * `core/leaving.ts`'s table, asked through `counterpart.leftAs` — the same
   * table the dashboard's archive words read.
   */
  /**
   * `wake` — CLAUDE DESKTOP'S SESSION START (2026-09-30, brief item 1).
   *
   * Desktop has no SessionStart, so this tool is it: it MINTS a session (a
   * fresh id every call — one server serves every chat, and nothing on the
   * wire says which chat is asking), writes that session's registry record
   * through the same lifecycle Claude Code's hooks use (host `claude-desktop`,
   * the place `claude-desktop:`), and returns the same briefing SessionStart
   * composes, with what rides beside it:
   *
   *   - the clock and today's plain reminders, CLAIMED here — a tool result is
   *     certain delivery, so there is no envelope that could drop them;
   *   - the first-prompt-of-the-day checks: the worker is started
   *     (`lifecycle.ts#spawnWorker`), and the day's dream line is offered when
   *     one is due and is an ASK (`wakeDreamLine`) — the headless nightly run
   *     stays Claude Code's;
   *   - a morning share another session left and never told, carried once
   *     (`wakeShareLine`, OL1a 2026-10-26) — this host's only carry;
   *   - the update and doctor notices, as plain lines;
   *   - the next-session write-up pointer, measured against a tool result's
   *     room (`TOOL_RESULT_CHARS`), not a hook's.
   *
   * Not here, on purpose: the first-launch scope question (there is no
   * directory to ask about), the parallel run's primacy, and the headless run.
   */
  private wakeTool(args: Record<string, unknown> = {}): ToolResult {
    return this.composeChatWake(args, false).result;
  }

  /**
   * THE HOOKS DOOR'S WAKE (PLG1, 2026-12-03; hosted `hooks-door.ts`): the same wake `wake` gives a chat host,
   * for a plugin's hook to put in front of the first prompt, with every mark that says "this was shown" held
   * back until the hook says it was (`commit`). A tool result is certain delivery, so `wake` claims as it
   * composes; a hook's answer is not (it can miss its deadline, or the network can drop it), and a mark written
   * for a wake nobody saw hides what it marked from every later wake. So, held for `commit`:
   *   - "Still open"'s raises (`Lifecycle#composeWake`'s `deferStillOpen`);
   *   - today's plain reminders (shown unclaimed; claimed at commit, so a reminder never shown stays due);
   *   - the first meeting's line (`onboardingLine().commit`);
   *   - the first chat's night line (shown from the offer; the day claimed at commit). Two chats opened before
   *     either commits may both be shown it; the dream's own latch lets one run.
   * Left out of this wake, for a later `wake` call to carry (each is a claim that builds its words): a morning
   * share (`carryLine`) and the write-up pointer (`deliverWriteUpAsk`); `later` says whether either may be
   * waiting (reads that write nothing), so the door doesn't tell the model to skip that `wake`. Written at once, as `wake` does: the
   * session's start (its id must work on the connector at once) and the worker's start. `commit` runs once
   * however often it's called, and never throws.
   *
   * Through the same gates as `call`: the place's setting (`hookPlaceShut`, asked again at `commit`, which is false
   * when it marked nothing), the schema gate, a stand-down, the size ceiling. Only a chat host
   * has a wake; any other gets `wake`'s refusal and nothing to commit.
   *
   * `fitBytes` (PLG1-F, the spike: a hook's output past ~10,000 characters reaches the model as a 2 KB
   * preview): the wake's text is fitted to that many bytes as a hook prints it (`chat-wake.ts#fitClaudeAiWake`,
   * which says what goes first). A part it leaves out isn't marked: "Still open" left out holds no raises, and
   * a wake that had to be cut on a line holds no mark at all.
   */
  hookWake(opts: { readonly fitBytes?: number } = {}): { readonly result: ToolResult; readonly commit: () => boolean; readonly later: { readonly share: boolean; readonly pointer: boolean } } {
    const none = (): boolean => false;
    const nothing = { share: false, pointer: false };
    const shut = this.hookPlaceShut();
    if (shut !== null) return { result: shut, commit: none, later: nothing };
    const stale = this.schemaGate("wake");
    if (stale !== null) return { result: stale, commit: none, later: nothing };
    if (!this.desktop) return { result: this.refuse("wake", "unknown-tool", { tool: "wake" }), commit: none, later: nothing };
    const { result, commits, later } = this.composeChatWake({}, true, opts.fitBytes);
    let done = false;
    const commit = (): boolean => {
      if (done || this.hookPlaceShut() !== null) return false;
      done = true;
      for (const c of commits) {
        try {
          c();
        } catch {
          /* a mark lost is the item shown again later, never a failed commit */
        }
      }
      this.emit("mcp.wake.committed", undefined, { marks: commits.length });
      return true;
    };
    return { result: this.withinCeiling("wake", {}, result), commit, later };
  }

  /**
   * The hook wake's refusal while this place is off or paused, in the `wake` tool's words, read fresh each time; null
   * when it's on. A setting that is there and won't read, whole or in part, is refused too.
   */
  private hookPlaceShut(): ToolResult | null {
    const verdict = this.scopeVerdict();
    if (stanceOfMode(verdict.mode) === "off") return this.refuseScopeOff("wake", verdict);
    const read = this.scopesFile === null ? null : readScopes(this.scopesFile);
    if (read === null || (read.error === null && read.refused.length === 0)) return null;
    return this.refuse("wake", "folder-setting-unreadable", { detail: "Counterparts' memory setting couldn't be read, so no memories were loaded here." });
  }

  /**
   * A RESIDENT'S WAKE (RES1a, 2026-12-17; hosted `residents.ts`): the wake Claude Code's session start hands a
   * session, for a store a chat host serves. Hosted's own frame runs the model in-process for a resident (a
   * counterpart that lives on the server, not a person's account), and a resident like Reel lived its days on Claude
   * Code: the same composition `wake` makes, in Claude Code's order, so what it wakes to reads as it always did.
   *   - the clock, then the notices and today's plain reminders, then the wake with its lanes where the page put
   *     them (claude.ai's `chatLanesFirst` moves "Coming up" and "Still open" above the page; this doesn't);
   *   - no claude.ai session line (the frame passes the session on every call itself; the head tag names it);
   *   - no morning share and no write-up pointer: Claude Code carries neither at a session start;
   *   - no night line, whatever the store's `nights`: the frame runs the night itself;
   *   - its handoffs, as Claude Code shows them, though a `nights: "host"` store's chat wake leaves them out: a
   *     resident moved in from Claude Code left its continuity there (with the place it lived in as its scope, the
   *     render matched its last Claude Code wake lane for lane: RES1a's render diff on take3c's day 37).
   * Claimed as `wake` claims: a result handed in-process is certain delivery. `night`: the night's own quiet wake.
   * Not a tool, and not in `tools/list`: nothing a client can call, and `wake`'s schema is unchanged.
   */
  residentWake(opts: { readonly night?: boolean } = {}): ToolResult {
    const stale = this.schemaGate("wake");
    if (stale !== null) return stale;
    if (!this.desktop) return this.refuse("wake", "unknown-tool", { tool: "wake" });
    return this.withinCeiling("wake", {}, this.composeChatWake(opts.night === true ? { night: true } : {}, false, undefined, true).result);
  }

  /**
   * A RESIDENT'S CONVERSATION ENDED (RES1a; hosted `residents.ts`): its session ends in the registry, as Claude Code's
   * SessionEnd hook ends one (`noteSession("end")`), so a later wake doesn't name it "Open here now". Hosted's frame
   * calls it when a conversation closes, when a quiet session replaces an idle one, and after a night. Not a tool.
   * Never throws: a registry line, never a failure.
   */
  residentSessionEnd(sessionId: string): void {
    if (this.observer || !/^[0-9a-f-]{36}$/.test(sessionId)) return;
    try {
      this.lifecycle().noteSession("end", { sessionId, scope: this.scope, at: localDate(this.nowFn(), this.counterpart.store.zone()) });
    } catch {
      /* the record ages out on its own */
    }
  }

  /**
   * `wakeTool`'s body, and `hookWake`'s with `defer` (see there): the result, the marks held back, and (deferred
   * only) whether a later `wake` would carry what this one left out: a share (`wakeSharePending`) or the
   * write-up pointer (`Lifecycle#writeUpPointerMayBeDue`). Both are reads that write nothing. `fitBytes`
   * (deferred only, `hookWake`): the text fitted to it, and the marks of what it left out dropped. `code`
   * (`residentWake`): Claude Code's order, with no share, night line or pointer.
   */
  private composeChatWake(
    args: Record<string, unknown>,
    defer: boolean,
    fitBytes?: number,
    code = false,
  ): { result: ToolResult; commits: (() => void)[]; later: { share: boolean; pointer: boolean } } {
    const commits: (() => void)[] = [];
    if (this.observer) return { result: this.standDown("wake"), commits, later: { share: false, pointer: false } };
    // A NIGHT'S OWN WAKE (2026-10-26, OL1b, from OL1a's review): the routine
    // that runs the night passes `night: true`, and wakes quiet, as the
    // headless nightly run does (`SessionInput.nightRun`): no share carried —
    // after a day with no chat it would claim the share the next chat should
    // tell — no plain reminder claimed, no first-meeting line, no dream line,
    // no write-up pointer.
    const night = args["night"] === true;
    const lc = this.lifecycle();
    const store = this.counterpart.store;
    const now = this.nowFn();
    // THE FIRST CHAT ON A STORE THE STDIO SERVER MADE (2026-12-26): begun here, before anything reads it.
    if (!night) {
      try {
        beginServerMade(store);
      } catch {
        /* no offer, never no wake */
      }
    }
    // WHO READS THIS WAKE (the putty's review, 2026-11-13): the host's word
    // (`CLAUDE_CODE_SESSION_ATTENDED`) when it gives one; with none, a chat a
    // person opened, since this tool is only a chat host's. Not attended, the
    // wake follows "Still open"'s schedule but takes no step of it.
    const said = (this.env["CLAUDE_CODE_SESSION_ATTENDED"] ?? "").trim().toLowerCase();
    const nobody = ["0", "false"].includes(said);
    const input: SessionInput = {
      sessionId: randomUUID(),
      scope: this.scope,
      at: localDate(now, store.zone()),
      ...(night ? { nightRun: true } : {}),
      ...(nobody ? { attended: false } : {}),
    };
    lc.noteSession("start", input);
    this.woken.add(input.sessionId);
    // The first meeting's marker rides in the wake's head tag (2026-10-20,
    // ONE TAG), as a Claude Code session start carries it.
    // A host that runs its own nights (`nights: "host"`) has no use for handoffs:
    // its wake says nothing of one, nor of another open session (journal finding 18).
    // A resident's wake (`code`) keeps them: Claude Code's shape, and its own continuity.
    // A ChatGPT chat's (2026-12-26) is composed without them too, as their lines name another conversation, and a
    // handoff shown takes what it names out of "Still open"; the newest one's own words are said after it (`leftOff`).
    const chatGpt = !code && !defer && this.wokenHost() === CHATGPT_HOST;
    const composeInput = { ...input, ...((this.nights === "host" && !code) || chatGpt ? { withoutHandoffs: true } : {}), ...(defer ? { deferStillOpen: true } : {}) };
    // A WAKE READS THE STORE AS IT IS NOW: with no wake budget (the remote door's default), the published bundle is
    // delivered as it is, so one from an earlier day is rendered again first, and with `keepsWakeFresh` one from
    // before a write, on a small store (`Counterpart#catchUpWake`; a no-op otherwise). The budget stays opt-in.
    if (this.host === CLAUDE_AI_HOST && this.lifecycleOpts.config?.injectionBudgetBytes === undefined && input.at !== undefined) {
      const caught = this.counterpart.catchUpWake(input.at, this.keepsWakeFresh);
      if (caught !== null) this.emit(caught.triggers.includes("day") ? "mcp.wake.day-caught-up" : "mcp.wake.caught-up", undefined, { reason: caught.reason, bytes: caught.bytes });
    }
    // ANOTHER LOCAL APP'S CHAT IS IN A FOLDER, so its wake is put together for that folder at the start, as Claude
    // Code's is. That takes a ceiling, and with none configured the published bundle would come as it is: every
    // folder's open items (a chat host with one shared place has nothing to keep apart). The published one's own
    // ceiling first: under another the core declines to assemble. And where it still declined (a bundle an older
    // build published, or one with no ceiling), the plain line stands in, never the bundle of every folder.
    const ownFolder = this.host === LOCAL_APP_HOST;
    const set = this.lifecycleOpts.config?.injectionBudgetBytes;
    const budget = ownFolder ? (wakeShown(store)?.ceiling ?? set ?? CLAUDE_CODE_BUDGET_BYTES) : set;
    let woke = lc.composeWake(composeInput, budget, () => [lc.onboardingMarker(input)]);
    if (ownFolder && woke.reason !== "absent" && woke.shape?.assembled !== true) woke = { ...woke, text: LOCAL_APP_NO_BRIEFING, tagged: false };
    // Said in the lead of a chat on a store the stdio server made, until a memory is in it; then no other line says so.
    const fresh = newMemoryLine(store);
    const plainer = fresh !== null ? "" : ownFolder ? LOCAL_APP_NO_BRIEFING : BOOTSTRAP;
    const wokeText = woke.reason === "absent" ? woke.text.replace(BOOTSTRAP, () => plainer) : woke.text;
    const stillOpenShown = (): void => lc.noteStillOpenShownFor(input, woke);
    const cardsShown = (): void => lc.noteStartCardsFor(input, woke);
    if (defer) commits.push(stillOpenShown, cardsShown);
    // A wake tool call can be a routine's or a hosted run's with nobody there: an
    // unsaid folder's reminder crosses (SO1 step 3) only when the host says a person
    // is (`CLAUDE_CODE_SESSION_ATTENDED`, what the session start's `interactive` reads).
    const attended = ["1", "true"].includes((this.env["CLAUDE_CODE_SESSION_ATTENDED"] ?? "").trim().toLowerCase());
    const plain = lc.plainFor(input, { cross: attended && !night });
    // Deferred (`hookWake`): every due reminder shown, claimed at the commit.
    const told = defer ? plain.due : lc.claimPlain(input, plain.due);
    if (defer && plain.due.length > 0) commits.push(() => void lc.claimPlain(input, plain.due));
    const spawn = lc.spawnWorker(input);
    // NO CORE DREAM LINE ON CLAUDE.AI (2026-10-26, OL1b): the ask relayed in a
    // chat read as "say dream if you want". Its own night line instead (HN1,
    // 2026-11-04): the first conversation of a day that owes a night runs it,
    // or asks first (`claudeAiNight`). And none — no share, no owner-facing
    // ask — in a night's own wake (`night`).
    const claudeAi = this.host === CLAUDE_AI_HOST;
    const dream = claudeAi || night || defer || code ? null : this.wakeDreamLine(input);
    // A host that runs nights itself (`nights: "host"`, JS1): no line, no claim.
    // A client whose chat can't hold the night's chain (GW1): one plain line, no claim. Never the hooks door's (`defer`).
    const noChain = !defer && runsNoNightChain(this.callClient === undefined ? this.clientName : this.callClient);
    // A connection the door doesn't know (it restarted since that client's `initialize`), on a store that has
    // had such a client (`NO_NIGHT_CHAIN_SEEN_KEY`): it could be one, so nothing of the night and no claim; the
    // next freshly initialized chat gets it. A store that never had one keeps the fallback (claude.ai keeps
    // its connection ids all day, remote NOTES), deploy or not.
    const unknown = !noChain && !defer && this.callUnknownConnection && this.noNightChainSeen();
    const firstChat = claudeAi && !night && !code && this.nights === "first-chat";
    if (unknown && firstChat) this.quietUnknownNight(input);
    const nightLine = firstChat && !unknown ? this.claudeAiNight(input, defer ? commits : null, noChain) : null;
    // Deferred: no share (carrying it is its claim, and builds its words), so a later `wake` carries it.
    const share = night || defer || code ? null : this.wakeShareLine(input);
    // A CHAT'S DELETES STILL HELD (HD1): counted, never titled — titles would
    // show again what was asked gone. Not in a night's own wake.
    const notices = [this.wakeUpdateLine(), this.wakeDoctorLine(night), night ? null : this.wakeHeldLine(), ...(night ? [] : this.deleteNewsLines(defer ? commits : null))].filter((l): l is string => l !== null);
    const head = `Counterparts session for this chat: ${input.sessionId}. Pass session: ${input.sessionId} on session_end, chapter, dream and reflect in this chat.`;
    // Or, when the wake has no head tag, as one tag in front of it (`tagLead`).
    const tags = tagLead(woke.tags ?? [lc.onboardingMarker(input)], woke.text, woke.tagged === true);
    const lead = [lc.nowLine(), ...(fresh === null ? [] : [fresh]), ...(ONE_TAG_LINE ? [] : [tags.trimEnd()]), ...told.map((r) => plainContextLine(r))].join("\n");
    // THE FIRST MEETING'S LINE (2026-10-11): the same offer, or the second
    // session's memory, a Claude Code session start carries. A tool result is
    // certain delivery, so it is committed here.
    const meet = lc.onboardingLine(input);
    if (meet !== null) {
      if (defer) commits.push(() => meet.commit());
      else meet.commit();
    }
    // THE SHARE right after the session line: carrying it is a CLAIM. Nothing
    // here trims the wake (the briefing is composed to its budget beforehand,
    // and the write-up pointer gives way when there is no room), but a host
    // that cuts a long tool result cuts from the end — so it rides first.
    const parts: ClaudeAiWakeParts = {
      session: input.sessionId,
      // WK-feel: the feelings ask, in a daytime chat's wake; not a night's own (the demo's), nor the hooks door's.
      feelings: night || defer ? null : CHAT_FEELINGS_LINE,
      share: share === null ? [] : [share],
      lead,
      wake: `${ONE_TAG_LINE ? tags : ""}${woke.text}`,
      // No host shares a claude.ai store yet: the line waits for one that does.
      sameYou: sameYouLine(this.counterpart.ownerDisplayName(), []),
      leftOff: chatGpt && !night && this.nights !== "host" ? this.leftOff() : null,
      notices,
      night: nightLine,
      meet: meet === null ? null : meet.text,
    };
    // THE HOOK'S CAP (PLG1-F): fitted, deferred only, and a part left out keeps no mark.
    let fitted: HookWakeFit | null = null;
    if (defer && fitBytes !== undefined && claudeAi) {
      fitted = fitClaudeAiWake(parts, fitBytes);
      // Person cards go before anything else is trimmed, and then hold no mark.
      const cards = woke.cards?.block ?? "";
      if (cards !== "" && (fitted.cut || fitted.dropped.size > 0)) {
        fitted = fitClaudeAiWake({ ...parts, wake: parts.wake.replace(`${cards}\n\n`, () => "") }, fitBytes);
        commits.splice(commits.indexOf(cardsShown), 1);
      }
      if (fitted.cut) commits.length = 0;
      else if (!fitted.threadsShown && commits.includes(stillOpenShown)) commits.splice(commits.indexOf(stillOpenShown), 1);
    }
    const composed = code
      ? // A RESIDENT'S (`residentWake`): Claude Code's session start, the clock, its lines, then the wake as composed.
        [`${[lc.nowLine(), ...(ONE_TAG_LINE ? [] : [tags.trimEnd()]), ...notices, ...told.map((r) => plainContextLine(r))].join("\n")}\n${ONE_TAG_LINE ? tags : ""}${woke.text}`.trimEnd(), ...(meet === null ? [] : [meet.text])].join("\n\n")
      : claudeAi
      ? // CLAUDE.AI'S SHAPE (`chat-wake.ts`): one short session line, what is
        // for the person first, the same words otherwise.
        (fitted?.text ?? claudeAiWakeText(parts))
      : [
          head,
          ...(share === null ? [] : [share]),
          `${lead}\n${ONE_TAG_LINE ? tags : ""}${wokeText}`.trimEnd(),
          ...(notices.length === 0 ? [] : [notices.join("\n")]),
          ...(dream === null ? [] : [`${dream}\n${chatWordsFor(this.host).dreamNote}`.trimEnd()]),
          ...(meet === null ? [] : [meet.text]),
        ].join("\n\n");
    // Another chat host's shape has no fit of its own (no door carries it today): cut on a line, holding no mark.
    const cutHere = defer && fitBytes !== undefined && !claudeAi && hookBytes(composed) > fitBytes;
    if (cutHere) commits.length = 0;
    const body = cutHere && fitBytes !== undefined ? cutToFit(composed, fitBytes) : composed;
    // Deferred: no write-up pointer (delivering it is its mark); a later `wake` gives it.
    // Nor on ChatGPT: it asks for another conversation's words by that conversation's id. Unclaimed, so another host gets it.
    // Nor another local app's: the stretch it would point at is a Claude Code session's in the same folder.
    const pointer = defer || code || chatGpt || this.host === LOCAL_APP_HOST
      ? ""
      : lc.deliverWriteUpAsk(input, Buffer.byteLength(body, "utf8"), {
          limit: ADAPTER_TUNABLES.TOOL_RESULT_CHARS,
          label: "wake",
        });
    const text = pointer.length === 0 ? body : `${body}\n\n${pointer}`;
    // Deferred: what a later `wake` would carry that this one left out (reads only; the door words its lead by it).
    const later = defer && !night ? { share: this.wakeSharePending(input), pointer: lc.writeUpPointerMayBeDue(input) } : { share: false, pointer: false };
    try {
      // Desktop's "last wake", which doctor's Desktop line reads; not claude.ai's.
      if (this.host === DESKTOP_HOST) store.setMeta(DESKTOP_WAKE_KEY, String(now));
    } catch {
      /* a lost "last wake" is a doctor line, never a wake */
    }
    this.emit("mcp.wake", input.sessionId, {
      ok: woke.ok,
      reason: woke.reason,
      bytes: Buffer.byteLength(text, "utf8"),
      plain: told.length,
      spawned: spawn.started,
      dream: dream !== null || (nightLine !== null && !noChain),
      share: share !== null,
      night,
      notices: notices.length,
      pointer: pointer.length > 0,
      ...(defer ? { deferred: commits.length, later: (later.share ? 1 : 0) + (later.pointer ? 2 : 0) } : {}),
      // The hook's cap (PLG1-F): how many parts the fit left out, and whether it had to cut on a line.
      ...(defer && fitBytes !== undefined ? { trimmed: fitted?.dropped.size ?? 0, cut: fitted?.cut === true || cutHere } : {}),
    });
    // GAUNTLET-R2 (12-19, item 2): on the remote door the scope is the one `claude-ai:` place every AI on the account
    // shares, a name no model needs; ChatGPT read it out as "the Claude AI scope". So that door's payload leaves it
    // out (nothing reads it: the call log and the hooks door take `session`, residents `session` and `wake`). The
    // scope itself is unchanged, and Desktop's payload keeps it.
    const payload: Record<string, unknown> = {
      session: input.sessionId,
      ...(this.host === CLAUDE_AI_HOST ? {} : { scope: this.scope }),
      host: this.wokenHost(),
      wake: text,
    };
    // THE BRIEFING AS TEXT, not as JSON: whichever of the two a host hands the
    // model, it reads the wake as the wake, with the id on its first line.
    return { result: { content: [{ type: "text", text }], structuredContent: payload }, commits, later };
  }

  /**
   * Would `wakeShareLine` carry a share for this session? The same reads, and nothing after them: no carry, no
   * event (the hooks door's wake, PLG1, which leaves the share for a later `wake`). Never throws (false).
   */
  private wakeSharePending(input: SessionInput): boolean {
    if (this.observer) return false;
    try {
      if (this.shareIsClaudes()) return false;
      const pending = this.counterpart.reflections.pendingShare({ session: input.sessionId });
      if (pending === null) return false;
      const record = pending.session === null ? null : readSession(this.registryDir, pending.session);
      return reflectorDone(record, this.nowFn(), this.sessionTtlMs);
    } catch {
      return false;
    }
  }

  /** Another local app where Claude has been lately: the night, and so its share, is Claude's to tell. */
  private shareIsClaudes(): boolean {
    return this.host === LOCAL_APP_HOST && this.claudeWasHereLately();
  }

  /**
   * THE MORNING SHARE NO ONE TOLD, for a hookless wake (2026-10-26, OL1a): the
   * newest share offered from another session, carried here — once, a claim
   * (`Reflections.carryLine`) — when the session that reflected has let go of
   * it (`sessions.ts#reflectorDone`). A claude.ai routine's session never ends,
   * so it counts as ended once its reflection finished; a live Claude Code
   * session that reflected keeps its share to tell. Claude Code's own carry is
   * its prompt hook's (`hooks.ts#dreamLines`), by the same rule. A tool result
   * is certain delivery, so the claim is safe here. Never throws.
   *
   * ANOTHER LOCAL APP takes one only where Claude has not been lately, as
   * with the night's offer; otherwise it stays unclaimed, for Claude to tell.
   */
  private wakeShareLine(input: SessionInput): string | null {
    if (this.observer) return null;
    try {
      if (this.shareIsClaudes()) {
        this.emit("mcp.wake.share", input.sessionId, { carried: false, reason: "claudes" });
        return null;
      }
      const reflections = this.counterpart.reflections;
      const pending = reflections.pendingShare({ session: input.sessionId });
      if (pending === null) return null;
      const record = pending.session === null ? null : readSession(this.registryDir, pending.session);
      if (!reflectorDone(record, this.nowFn(), this.sessionTtlMs)) {
        this.emit("mcp.wake.share", input.sessionId, { reflection: pending.id, carried: false, reason: "reflector-live" });
        return null;
      }
      const line = reflections.carryLine({ session: input.sessionId, reflection: pending.id });
      this.emit("mcp.wake.share", input.sessionId, { reflection: pending.id, carried: line !== null });
      return line;
    } catch {
      return null;
    }
  }

  /**
   * THE FIRST CHAT OF THE DAY RUNS THE NIGHT, for claude.ai's `wake` (HN1,
   * 2026-11-04). The day's offer, read as every host reads it (`Dreams#offer`:
   * null when no night is owed, one already ran or is under way, or the day
   * was already claimed — by another conversation, or a routine's launch), and
   * CLAIMED here: `dream_asks` holds one row per calendar day, so of two
   * conversations racing, one wins (`claimOffer`), and only that one is told.
   * A tool result is certain delivery, so the claim is safe here. No run is
   * started — this host has none to start; the words are the start: on `auto`
   * (headless) the model runs the night, then answers; on `ask` it asks.
   * A claim the model never acts on is taken up by a later conversation once
   * it has been quiet `ABANDONED_AFTER_MS`, at most `RELAUNCHES_PER_DAY`
   * times (`Dreams#mayStartAgain`), as a launch nobody followed is. Never throws.
   *
   * `deferTo` (`hookWake`, PLG1): the line is built from the offer and the claim waits there, for the hook's
   * commit; an offer another chat already claimed is still null here, as before.
   */
  /** Has this store had a client in `NO_NIGHT_CHAIN_CLIENTS` (GW1)? Never throws (false). */
  private noNightChainSeen(): boolean {
    try {
      return this.counterpart.store.getMeta(NO_NIGHT_CHAIN_SEEN_KEY) !== undefined;
    } catch {
      return false;
    }
  }

  /** An unknown connection's wake on such a store (GW1): said nothing, claimed nothing; logged when a night is owed. */
  private quietUnknownNight(input: SessionInput): void {
    if (this.observer || input.at === undefined) return;
    try {
      const offer = this.counterpart.dreams.offer({ at: input.at, session: input.sessionId });
      if (offer !== null && offer.setting !== "off") this.emit("mcp.wake.dream", input.sessionId, { told: false, reason: "unknown-connection" });
    } catch {
      /* a log line, never a wake */
    }
  }

  private claudeAiNight(input: SessionInput, deferTo: (() => void)[] | null = null, noChain = false): string | null {
    if (this.observer || input.at === undefined) return null;
    try {
      // The chat that is about to offer the first meeting: nobody has been here before, so there is no night to sort,
      // though a demo save's own worker has lived the store's first day (12-23, `hosted/src/demo.ts#moveTo`). This
      // same wake records the offer, so the next day's asks as ever.
      const store = this.counterpart.store;
      if (meetState(store) === "not_started" && lastOffer(store) === null) return null;
      const dreams = this.counterpart.dreams;
      const offer = dreams.offer({ at: input.at, session: input.sessionId });
      if (offer === null || offer.setting === "off") return null;
      // GW1 (2026-12-05): a client that can't hold the chain (`hosts.ts#NO_NIGHT_CHAIN_CLIENTS`) is told
      // nothing to run, on auto or ask, and CLAIMS NOTHING: `offer` is a read, so the day stays another
      // host's first chat's to run.
      if (noChain) {
        this.emit("mcp.wake.dream", input.sessionId, { told: false, reason: "client-no-chain", setting: offer.headless ? "auto" : "ask" });
        return NO_CHAIN_NIGHT_LINE;
      }
      if (deferTo !== null) deferTo.push(() => void dreams.claimOffer(offer));
      else if (!dreams.claimOffer(offer)) {
        this.emit("mcp.wake.dream", input.sessionId, { told: false, reason: "claimed-elsewhere" });
        return null;
      }
      const setting = offer.headless ? "auto" : "ask";
      this.emit("mcp.wake.dream", input.sessionId, { told: true, state: offer.state, setting, firstChat: true, reflects: offer.reflects !== null });
      return claudeAiNightLine({ setting, reflects: offer.reflects, who: this.counterpart.ownerDisplayName() ?? "the person" });
    } catch {
      return null;
    }
  }

  /**
   * THE DAY'S DREAM LINE, for Desktop's `wake`: offered, and CLAIMED here — a
   * tool result is certain delivery — only when it is an ask. A HEADLESS offer
   * (the owner's setting `auto`) is left unclaimed and unsaid: claiming it
   * writes `launched` on the day's row, and only the host that starts the run
   * may do that, which is Claude Code's first prompt of the day (`askLine`'s
   * rule, review of #282 finding 9). When today's headless run could not start,
   * core's offer is already an ask again, and is said here. Never throws.
   */
  private wakeDreamLine(input: SessionInput): string | null {
    if (this.observer || input.at === undefined) return null;
    try {
      const dreams = this.counterpart.dreams;
      // ANOTHER LOCAL APP TAKES NO NIGHT THAT IS CLAUDE'S (2026-12-26): it asks only on "ask" (on "auto", not even
      // when the headless run could not start) and only where Claude has not been lately. Unclaimed, so the day's
      // question still reaches a Claude Code or Claude Desktop session. Asked for in words, the night runs.
      if (this.host === LOCAL_APP_HOST && (dreams.setting() === "auto" || this.claudeWasHereLately())) {
        this.emit("mcp.wake.dream", undefined, { left: "claude" });
        return null;
      }
      const offer = dreams.offer({ at: input.at, session: input.sessionId });
      if (offer === null) return null;
      if (offer.headless) {
        this.emit("mcp.wake.dream", undefined, { left: "headless" });
        return null;
      }
      if (!dreams.claimOffer(offer)) return null;
      this.emit("mcp.wake.dream", undefined, { told: true, state: offer.state });
      if (this.host === LOCAL_APP_HOST) return localAppDreamLine({ session: input.sessionId, reflects: offer.reflects, who: this.counterpart.ownerDisplayName() ?? "the person" });
      return offer.context;
    } catch {
      return null;
    }
  }

  /** Did a person use this store from Claude Code or Claude Desktop in the last 7 days? (The registry keeps a record that long.) */
  private claudeWasHereLately(): boolean {
    const since = this.nowFn() - SESSION_PRUNE_MS;
    return listSessions(this.registryDir).some(
      (r) =>
        [DEFAULT_HOST, DESKTOP_HOST].includes(hostOf(r)) &&
        Math.max(r.lastBoundaryAt, r.endedAt ?? 0) >= since &&
        !r.sessionId.startsWith(NIGHT_RUNNER_PREFIX) &&
        !NON_INTERACTIVE_ENTRYPOINTS.has(r.entrypoint ?? ""),
    );
  }

  /**
   * "COUNTERPARTS WAS UPDATED", for a Desktop wake: the build this process
   * loaded against the package on disk now. Desktop's server is started with
   * the app and there is no per-turn hook running the installed build beside
   * it, so this process has to look for itself (`manifestVersionOnDisk`).
   *
   * AND A NEWER BUILD THAT WROTE THE STORE (2026-10-02): the build stamp on
   * the published wake (`self/behind.ts#WAKE_BUILD_KEY`) newer than this
   * process says the same, for a store shared with an install this process
   * cannot see on its own disk.
   */
  private wakeUpdateLine(): string | null {
    return this.updateReading()?.line ?? null;
  }

  /**
   * What the two checks say, or null when neither moved. `reconnect` is
   * whether reconnecting would load something newer: only when the package
   * on THIS process's disk moved. A newer stamp with this disk unchanged is
   * another install (another path, `npx`) writing the same store (review of
   * #318): reconnecting would load this same version again, so the line says
   * what happened and offers no remedy that does not work.
   */
  private updateReading(): { line: string; reconnect: boolean } | null {
    try {
      const loaded = this.identity?.build.version ?? installedVersion();
      if (loaded === null) return null;
      const onDisk = this.manifestVersion();
      if (onDisk !== null && loaded !== onDisk) {
        const stamp = (version: string): ReturnType<typeof installedBuild> => ({ ...installedBuild(), version });
        const older = serverIsNewer(stamp(loaded), stamp(onDisk));
        return { line: `Counterparts was ${older ? "changed to an older version" : "updated"}. ${wordingFor(this.host).reconnect}`, reconnect: true };
      }
      let wrote: string | null = null;
      try {
        wrote = this.counterpart.store.getMeta(WAKE_BUILD_KEY) ?? null;
      } catch {
        return null;
      }
      if (!versionNewer(wrote, loaded)) return null;
      // A PLUGIN'S SERVER (U1a): "installed somewhere else" was the review of
      // #318's answer for a copy this disk does not hold, and for an npm
      // server it still is. The plugin keeps old folders beside the new one,
      // so its newer copy may be installed right here and only not reloaded:
      // its step is the route's (`update-words.ts`), reload or update.
      if (this.host === DEFAULT_HOST && this.install !== "npm") {
        const route = this.newerStoreRoute();
        const step = newerStoreRemedy({ ...route, who: "server", host: this.host });
        return {
          line: `A newer version of Counterparts (${String(wrote)}) has written this memory; this window still runs ${loaded}. To use it here, ${step}.`,
          reconnect: true,
        };
      }
      return {
        line: `A newer Counterparts (${String(wrote)}), installed somewhere else, has written this memory store; this server is ${loaded}.`,
        reconnect: false,
      };
    } catch {
      return null;
    }
  }

  /**
   * THE SAME LINE ON EVERY OTHER RESULT (2026-10-02). A server left open
   * across an install keeps the tool list it loaded, so an argument the new
   * version added — `remember`'s `about`, `unresolved` — is dropped without a
   * word until the host reconnects, and Desktop had no notice at all outside
   * `wake`. Now every result says it, in `updated`, while the two builds
   * differ: one manifest read and one meta read per call. The line names what
   * may be lost. Never throws, never refuses: the call already ran.
   */
  private withUpdateNotice(name: string, result: ToolResult): ToolResult {
    if (name === "wake") return result;
    const reading = this.updateReading();
    if (reading === null) return result;
    this.emit("mcp.update.noticed", undefined, { tool: name, reconnect: reading.reconnect });
    const said = reading.reconnect
      ? `${reading.line} Until then this server runs the version it started with, and it ignores anything newer, such as a field added to a tool since.`
      : `${reading.line} It ignores anything newer, such as a field added to a tool since; updating this install is what brings it level.`;
    return this.result({ ...result.structuredContent, updated: said }, result.isError === true);
  }

  /** Is this id on the deny-list now: deleted in chat (held) or removed? Never throws (false). */
  private denied(id: string): boolean {
    try {
      return this.counterpart.store.deniedIds().includes(id);
    } catch {
      return false;
    }
  }

  /**
   * IS A NIGHT RUNNING IN THIS STORE, in any chat (fix round item 1): a
   * dream begun and not journaled, or a reflection begun and not finished,
   * neither left behind. Never throws (false).
   */
  private nightUnderWay(): boolean {
    try {
      return this.counterpart.dreams.busyAnywhere() || this.counterpart.reflections.busyAnywhere();
    } catch {
      return false;
    }
  }

  /**
   * THE NEXT RECALL AFTER A HOLD NAMES IT (R5, ROADMAP 10:33): a chat's
   * delete is answered in the remove result, which the model may or may not
   * relay; the next recall block in the same conversation says it again,
   * plainly, once — so a delete the person didn't ask for is in front of
   * them while the day to undo it runs. Visibility is the mitigation; there
   * is no refusal and no cap. Keyed like `shown` (`seenKey`).
   */
  private readonly heldNotices = new Map<string, { id: string; title: string }[]>();

  private noteHeld(id: string, title: string): void {
    const key = this.seenKey();
    const list = (this.heldNotices.get(key) ?? []).filter((n) => n.id !== id);
    list.push({ id, title });
    this.heldNotices.set(key, list);
  }

  private dropHeldNotice(id: string): void {
    for (const [key, list] of this.heldNotices) {
      const kept = list.filter((n) => n.id !== id);
      if (kept.length === 0) this.heldNotices.delete(key);
      else this.heldNotices.set(key, kept);
    }
  }

  /** `heldForRemoval` on a recall result, once per hold, while it is still undoable. Never throws. */
  private withHeldNotice(res: ToolResult): ToolResult {
    try {
      const key = this.seenKey();
      const list = this.heldNotices.get(key) ?? [];
      const body = (res as { structuredContent?: Record<string, unknown> }).structuredContent;
      if (body === undefined) return res;
      const news = this.nightRun() ? [] : this.deleteNewsLines(null);
      if (list.length === 0 && news.length === 0) return res;
      this.heldNotices.delete(key);
      const store = this.counterpart.store;
      const lines = list
        .filter((n) => store.isHeld(n.id))
        // claude.ai's delete is its own tool (DIR1, `tools.ts#CLAUDE_AI_DELETE`), so its undo is too.
        .map((n) => `held for removal: "${n.title}" · undo within 24h: ${this.host === CLAUDE_AI_HOST ? "delete_memory with" : "remember with remove:"} {id: "${n.id}", undo: true}`);
      if (lines.length === 0 && news.length === 0) return res;
      // Beside what the recall said, in both copies: a host that reads the
      // structured result and one that reads only the text each see it.
      const content = (res as { content?: unknown[] }).content ?? [];
      return { ...res, content: [...content, { type: "text", text: [...lines, ...news].join("\n") }], structuredContent: { ...body, ...(lines.length === 0 ? {} : { heldForRemoval: lines }), ...(news.length === 0 ? {} : { deleteNews: news }) } } as ToolResult;
    } catch {
      return res;
    }
  }

  /**
   * WHAT A DELETE OR AN UNDO CAME TO ON THE PERSON'S OTHER COMPUTERS (sync,
   * 2027-01-01, `core/sync/deletes.ts#deleteNews`), said once: in a wake made
   * here, or beside the next recall, whichever comes first. And that this
   * computer's sign-in was lost (`signInLost`), the same way. `commits`: a wake
   * that may not be delivered says so after it was. Never throws.
   */
  private deleteNewsLines(commits: (() => void)[] | null): readonly string[] {
    try {
      const store = this.counterpart.store;
      if (this.observer || store.syncRead((t) => t.on()) !== true) return [];
      const news = deleteNews(store);
      const lost = signInLost(store);
      if (news.lines.length === 0 && lost === null) return [];
      const told = (): void => {
        this.giveIds(news.ids, []);
        if (news.lines.length > 0) news.told();
        lost?.told();
      };
      if (commits === null) told();
      else commits.push(told);
      return lost === null ? news.lines : [lost.line, ...news.lines];
    } catch {
      return [];
    }
  }

  /** The count of a chat's deletes still on their hold (HD1), or null. Never throws. */
  private wakeHeldLine(): string | null {
    try {
      return heldWakeLine(heldList(this.counterpart.store).length);
    } catch {
      return null;
    }
  }

  /**
   * "UNDO THAT" AFTER A DELETE IS THE MEMORY'S (2026-12-23): is a memory
   * deleted since `at` still waiting to be erased, as far as this
   * conversation goes? One it was shown, or, since what it was shown is lost
   * when the server restarts, any deleted in the last few minutes. The dream
   * tool's `undo` with no id asks, and takes back no night when it is so.
   */
  private deletedSince(at: number): boolean {
    const store = this.counterpart.store;
    const holds = store.pendingHolds().filter((h) => h.at >= at);
    if (holds.length === 0) return false;
    const { shown } = this.shownToCaller();
    // Claude Code runs one server a chat: what it showed before it knew its session was shown here too.
    if (!this.desktop) for (const id of this.seenBySession.get(UNBOUND_SESSION) ?? []) shown.add(id);
    const recent = store.now() - JUST_DELETED_MS;
    return holds.some((h) => shown.has(h.id) || h.at >= recent);
  }

  /**
   * recall's `deleted` handle (HD1, 2026-11-04): the memories a chat deleted
   * that still wait to be erased, by title, with when each was deleted and
   * when it goes. They count as shown, so one can be undone from a later chat
   * than the one that deleted it. One deleted without being named has its id
   * and dates only: it can be undone too, and does not count as shown.
   */
  private deletedTool(): ToolResult {
    const store = this.counterpart.store;
    const zone = store.zone();
    const items = heldList(store);
    const unnamed = items.filter((i) => i.title === null).map((i) => i.id);
    this.markSeen(items.filter((i) => i.title !== null).map((i) => i.id));
    if (unnamed.length > 0) this.giveIds([], unnamed);
    // Those this computer can't erase before it has reached the account: no day is given that isn't theirs.
    const waiting = new Set(syncStopped(store) ? deletesThatWait(store) : []);
    const like = likeList(store);
    this.markSeen(like.map((l) => l.id));
    const ask = this.host === CLAUDE_AI_HOST ? "delete_memory with" : "remember with remove:";
    this.emit("mcp.recall.deleted", undefined, { total: items.length });
    return this.result({
      path: "handle",
      reason: "deleted",
      handle: DELETED_HANDLE,
      total: items.length,
      items: items.map((i) => ({ id: i.id, ...(i.title === null ? {} : { title: i.title }), deleted: localDate(i.heldAt, zone), ...(waiting.has(i.id) ? { waitsToBeOnline: true } : { erasedAfter: new Date(i.erasableAt).toISOString() }) })),
      ...(like.length === 0
        ? {}
        : {
            hiddenNotDeleted: like.map((l) => ({ id: l.id, title: l.title, like: l.like, hidden: localDate(l.hiddenAt, zone), ...(l.maybeSent ? { mayBeElsewhere: true } : {}) })),
            hiddenNote: `Hidden, not deleted: each says nearly what a deleted memory said, so this computer hides it too. It isn't erased, and hasn't left this computer${like.some((l) => l.maybeSent) ? " unless it says mayBeElsewhere" : ""}. Ask which to keep: ${ask} {id, undo: true} keeps it; {id} lets it go, 24 hours after that.`,
          }),
      note:
        items.length === 0
          ? "Nothing deleted in chat is waiting to be erased."
          : `Each is hidden, and erased once its time passes.${waiting.size === 0 ? "" : ` One that says waitsToBeOnline: ${ERASED_ONCE_ONLINE}`} ${ask} {id, undo: true} brings one back before then.${unnamed.length === 0 ? "" : " One with no title here wasn't named when it was deleted: give its dates, and don't open or describe it."}`,
    }, false);
  }

  /**
   * recall's `set down` handle (PG1, 2026-11-09): the lines the page set
   * down, newest first — each word for word, with why, the night's date,
   * whether the writer named it, and whether it is on the page again. They
   * count as shown, so one quoted or opened afterwards is credited.
   */
  private setDownTool(): ToolResult {
    const store = this.counterpart.store;
    const closed = this.nightClosed();
    const rows = readSetDowns(store, SET_DOWN_LIMITS.LISTED).filter((r) => !closed.has(r.id));
    const night = this.nightReading();
    const page = (night ? this.counterpart.self.nightPage() : this.counterpart.self.page())?.body ?? null;
    const prepared = page === null ? null : preparePage(page);
    this.markSeen(rows.map((r) => r.id));
    this.emit("mcp.recall.set_down", undefined, { total: rows.length });
    return this.result(
      {
        path: "handle",
        reason: "set-down",
        handle: SET_DOWN_HANDLE,
        total: rows.length,
        items: rows.map((r) => ({
          id: r.id,
          line: r.line,
          why: r.why,
          date: r.date,
          named: r.named,
          ...(r.section.length === 0 ? {} : { section: r.section }),
          leftVersion: r.from,
          ...(r.lines === undefined ? {} : { lines: r.lines }),
          ...(r.quiet === true ? { quiet: true } : {}),
          ...(prepared !== null && lineOnPage(r.line, prepared) ? { onPageAgain: true } : {}),
        })),
        note:
          rows.length === 0
            ? "The page has set nothing down yet."
            : "Lines the nightly page writers took out of the page, newest first: each kept as a memory, word for word. named: false means the writer did not account for it and the engine's diff caught it; quiet means it may only have been reworded (or it holds the lines past one write's cap, in lines), so the wake didn't quote it. One that holds again can go back on the page.",
      },
      false,
    );
  }

  /** The doctor's red-only notice (and the search-by-meaning line), from the
   *  entry point's closure. Never throws. */
  private wakeDoctorLine(night: boolean): string | null {
    try {
      return this.wakeNotice?.({ night }) ?? null;
    } catch {
      return null;
    }
  }

  private statusTool(): ToolResult {
    if (this.observer) return this.standDown("status");
    const census = this.census();
    this.emit("mcp.status", undefined, {
      live: census["live"] as number,
      removed: (census["removed"] as Record<string, unknown>)["count"] as number,
    });
    return this.result(census, false);
  }

  private census(): Record<string, unknown> {
    const store = this.counterpart.store;
    const kinds: Kind[] = ["self", "person", "entity", "skill", "place", "fact"];
    const bands: Band[] = ["episodic", "semantic", "identity"];

    const denied = new Set(store.deniedIds());
    const created: Record<string, number> = {};
    const exited: Record<string, number> = {};
    const replaced: Record<string, number> = {};
    const byBand: Record<string, number> = {};
    let live = 0;
    let archived = 0;
    let superseded = 0;
    // Journal entries, counted APART. An episode is the source a memory was
    // made from, not a memory: it is outside every sleep phase
    // (`sleep/types.ts#isJournal`), so counting it among the memories would
    // report as "held" a row that neither decays nor exits. Reported rather
    // than dropped, because a number that quietly excludes something is the
    // kind of census §16 forbids.
    let journal = 0;

    for (const kind of kinds) {
      const ids = store.list({ kind });
      let born = 0;
      let gone = 0;
      let swapped = 0;
      for (const id of ids) {
        const row = store.row(id);
        if (row === undefined) continue;
        if (row.type === "episode") {
          if (row.archived === 0 && !denied.has(id)) journal += 1;
          continue;
        }
        // An earlier version of a handoff is not a memory born or replaced: the
        // handoff is counted once, however often its session wrote it.
        if (earlierHandoffOf(row) !== null) continue;
        born += 1;
        if (denied.has(id)) {
          gone += 1;
          continue;
        }
        if (row.archived === 1) {
          archived += 1;
          // An unknown reason with nothing superseding it counts as an exit:
          // never hidden under "nothing was forgotten".
          if (this.counterpart.leftAs(row.archived_reason, row.superseded_by !== null) === "replaced") swapped += 1;
          else gone += 1;
          continue;
        }
        if (row.superseded_by !== null) {
          swapped += 1;
          superseded += 1;
          continue;
        }
        live += 1;
        byBand[row.band] = (byBand[row.band] ?? 0) + 1;
      }
      created[kind] = born;
      exited[kind] = gone;
      replaced[kind] = swapped;
    }
    for (const band of bands) byBand[band] = byBand[band] ?? 0;

    // Removals: counts, kinds, dates. Never an id — the enumeration of what was
    // removed is the CLI's owner-side surface, not the model's.
    const dates = new Set<string>();
    const removedKinds: Record<string, number> = {};
    const removedIds = new Set<string>();
    for (const row of store.removalRecord()) {
      if (row.stage !== "complete") continue;
      const removed = store.row(row.memory_id);
      // Counted with the handoff it was an earlier version of, when that went too.
      const of = removed === undefined ? null : earlierHandoffOf(removed);
      if (of !== null && denied.has(of)) continue;
      removedIds.add(row.memory_id);
      dates.add(localDate(row.at, store.zone()));
      const kind = removed?.kind ?? "unknown";
      removedKinds[kind] = (removedKinds[kind] ?? 0) + 1;
    }

    return {
      live,
      archived,
      superseded,
      journal,
      byKind: created,
      byBand,
      /** OQ2's symmetry counters: born versus left, per kind — and, apart from
       *  the exits, the rows a newer reading replaced. */
      symmetry: { created, exited, replaced },
      removed: {
        count: removedIds.size,
        kinds: removedKinds,
        dates: [...dates].sort(),
        note: "Counts, kinds and dates only. No ids, no bodies, no hashes.",
      },
      counts: "Every number above is MEMORIES. `journal` is the first-person episodes those memories were made from: it is the source, not a memory, and it neither decays nor is pruned. In `symmetry`, `exited` is only what left for good (let go, or removed); `replaced` is what a newer reading carries (a revision, a merge, a journal copy rebuilt when its chapter grew) — nothing there was forgotten.",
      clock: {
        livedDay: store.livedDay(),
        lastActiveDate: store.getMeta("lastActiveDate") ?? null,
      },
      // WHAT WOULD SETTLE THEM (2026-10-27, S1): every open item, carried or
      // not, and how many name a trigger — counted so a "let it go" offer
      // for the rest can be decided later. Nothing acts on it yet.
      // And how many are parked (P2, 2026-10-28, `openCarry`).
      openItems: {
        ...openSettlesCounts(store),
        parked: this.parkedCount(),
        note: `Open items (unresolved), carried or not: how many name what would settle them (settlesWhen), how many have only a date (eventDate), and how many have neither. parked: untouched for ${String(this.counterpart.self.tunables.OPEN_CARRY_DAYS)}+ lived days with no date still to come and no settlesWhen, so left out of the wake's Still open — not closed; recall "still open" lists them last.`,
      },
      stance: { observer: this.observer },
    };
  }

  private sessionEndTool(args: Record<string, unknown>): Promise<ToolResult> {
    return sessionEndPart.sessionEndTool(this, args);
  }

  private depositEntries(
    raw: readonly unknown[],
    session: string,
    cover?: false | { readonly session: string },
    scope?: string,
    writeUp?: { readonly session: string; readonly happenedOn: string | null },
    check?: { readonly since: number },
  ): Promise<{ outcomes: Record<string, unknown>[]; deposited: number; duplicates: number; entries: Record<string, unknown>[]; notes: WriteNotes[] }> {
    return sessionEndPart.depositEntries(this, raw, session, cover, scope, writeUp, check);
  }

  private writeUpField(args: Record<string, unknown>, extra: Record<string, unknown>): Promise<ToolResult> {
    return sessionEndPart.writeUpField(this, args, extra);
  }

  private drewOnField(raw: unknown, via: "session_end" | "chapter"): Record<string, unknown> | null {
    return sessionEndPart.drewOnField(this, raw, via);
  }

  private ratedField(raw: unknown, drewOn: Record<string, unknown> | null): Record<string, unknown> | null {
    return sessionEndPart.ratedField(this, raw, drewOn);
  }

  private writeHandoffField(raw: unknown): Record<string, unknown> | null {
    return sessionEndPart.writeHandoffField(this, raw);
  }

  private unnamedHandoffField(raw: unknown): Record<string, unknown> | null {
    return sessionEndPart.unnamedHandoffField(this, raw);
  }

  private retireHandoffField(raw: unknown, justWritten: string | null = null): Record<string, unknown>[] | null {
    return sessionEndPart.retireHandoffField(this, raw, justWritten);
  }

  private chapterTool(args: Record<string, unknown>): Promise<ToolResult> {
    return sessionEndPart.chapterTool(this, args);
  }

  private dreamTool(args: Record<string, unknown>): Promise<ToolResult> {
    return selfTools.dreamTool(this, args);
  }

  private reflectTool(args: Record<string, unknown>): ToolResult {
    return selfTools.reflectTool(this, args);
  }

  private selfPageTool(args: Record<string, unknown>): ToolResult {
    return selfTools.selfPageTool(this, args);
  }

  private selfPageRead(): ToolResult {
    return selfTools.selfPageRead(this);
  }

  private bindForPageWriter(claimed: unknown): string | null {
    return selfTools.bindForPageWriter(this, claimed);
  }

  /** The person's calendar day now, in the store's zone (docs/time.md rule 3),
   *  off this server's injectable clock — what a past `eventDate` is told against. */
  private today(): string {
    return todayIn(this.counterpart.store.zone(), this.nowFn());
  }

  /**
   * The model the hooks last saw answer in THIS server's bound session — the
   * relay a chapter's model takes (self NOTES §24), used since 2026-09-25 for
   * the `model` column on every row a tool writes (schema v7). Undefined when
   * no session is bound (`remember` and `self_page` work unbound) or the record
   * names none; the row then records NULL rather than a guess. On the live
   * host the server is launched with no session, so a `remember` before the first
   * `chapter` / `session_end` binds it records NULL — accepted (review N3).
   */
  private sessionModel(session: string | null = this.session): string | undefined {
    if (session === null || !isKnownSession(session)) return undefined;
    try {
      return readSession(this.registryDir, session)?.model;
    } catch {
      return undefined;
    }
  }

  /**
   * THE SESSION THIS SERVER'S HOST IS RUNNING HERE, found by process
   * (2026-10-01, random-f2's items 4 and 12) — for a write or a read made
   * before any claim bound this server. The host that launched this server
   * (`identity.hostPid`, fixed at launch) is the parent of the hook that
   * opened the session (`opened.hookPpid`), so one live record in this scope
   * with that pid is this server's session (`sessions.ts#sessionOfHost`).
   * Not a bind: nothing is frozen, so a later `/clear` — a new session in the
   * same host — is found afresh, and a `chapter` claim binds as it always
   * did. Null for Claude Desktop (one server, every chat: `bindDesktopCall`),
   * for a server that recorded no launch, and whenever the match is not
   * exact. Never throws.
   */
  private hostSession(): string | null {
    // Claude Code only, by its own environment (review of #311): another
    // client's host process says nothing about Claude Code's sessions.
    if (this.desktop || this.identity === null || claudeCodeEnvMarker(this.env) === null) return null;
    const found = sessionOfHost(this.registryDir, {
      hostPid: this.identity.hostPid,
      scope: this.scope,
      now: this.nowFn(),
      launchedAt: this.identity.startedAt,
      ttlMs: this.sessionTtlMs,
    });
    // Seen, matched or not: a match nobody can see made is the failure here.
    this.emit("mcp.session.host", found ?? undefined, { matched: found !== null });
    return found;
  }

  /** Known to the hooks' registry, live, and in THIS server's scope — the same
   *  three tests `requireBoundSession` makes, asked without the side effect. */
  private corroborate(claimed: string): boolean {
    const record = readSession(this.registryDir, claimed);
    if (record === null) return false;
    if (!isLive(record, this.nowFn(), this.sessionTtlMs) || !this.mayBeMine(record)) return false;
    return sameScope(record.scope, this.scope);
  }

  /**
   * ANOTHER LOCAL APP AND CLAUDE CODE CAN SHARE A FOLDER (2026-12-26), so the folder no longer tells their sessions
   * apart: an app's server takes only an app's session, and every other server never takes one.
   */
  private mayBeMine(record: SessionRecord): boolean {
    return (hostOf(record) === LOCAL_APP_HOST) === (this.host === LOCAL_APP_HOST);
  }

  private pageWriterMark(
    claimedSession: string | null,
  ): { about: string; mode: PageWriterMode } | null {
    try {
      // THE NIGHTLY RUN'S CLAIM (2026-09-28), the channel the default mode
      // uses now: the claim the run's `writer` phase wrote names the session.
      // Only a write that NAMES that session in its call counts — the writer
      // instruction says to — never the session this server happens to be
      // bound to: the run binds it early, and a page edit the owner directs in
      // the same session must stay an ordinary amendment (review of #271).
      const night = claimedSession === null ? null : this.counterpart.nightClaimFor(claimedSession);
      if (night !== null) return { about: night.about, mode: night.mode };
      const about = this.pageWriterClaim(claimedSession);
      if (about === null) return null;
      // THE MODE COMES FROM THE CLAIM THIS IS CLOSING, not from the channel the
      // mark arrived by (S2 review, MINOR-2): the open claim knows which it was.
      const open = this.counterpart
        .pageWriterRuns({ about })
        .find((r) => r.outcome === "asked" || r.outcome === "started");
      if (open === undefined || !this.counterpart.pageWriterClaimOpen(about)) return null;
      return { about, mode: open.mode };
    } catch {
      return null;
    }
  }

  /**
   * The older channel the mark can arrive by, and it is not the tool call: the
   * REGISTRY mark the retired SessionStart ask wrote (nothing writes it now; it
   * is still read). Checked against the night's claim by the caller. (The
   * removed host mode's ENVIRONMENT pin, `COUNTERPARTS_PAGE_WRITER`, was the
   * other channel until 2026-09-29.)
   */
  private pageWriterClaim(claimedSession: string | null): string | null {
    // The session this call NAMED and that corroborated, else the one this
    // server was launched bound to. Never an uncorroborated claim.
    const id = claimedSession ?? this.session;
    if (id === null) return null;
    const about = readSession(this.registryDir, id)?.pageWriterFor;
    return about === undefined || about.length === 0 ? null : about;
  }

  private requireBoundSession(claimed: unknown, tool: ToolName): ToolResult | null {
    const bound = this.session;
    if (bound !== null) {
      if (claimed !== undefined && claimed !== bound) {
        this.emit("mcp.session.mismatch", undefined, {
          bound: true,
          source: this.launchedSession !== null ? "launch" : "registry",
        });
        return this.refuse(tool, "session-mismatch", {
          detail:
            "This server is already bound to a different session, for the life of the process. A dump belongs to the session that lived it.",
        });
      }
      return null;
    }

    // CLAUDE DESKTOP (2026-09-30): this call was bound, or not, by
    // `bindDesktopCall` — per call, never frozen for the process — and a call
    // it could not bind is refused here by the reason it found.
    if (this.desktop) {
      const why = this.callRefusal ?? { reason: "session-required", detail: chatWordsFor(this.host).noSession };
      this.emit("mcp.session.unbound", undefined, { reason: why.reason, host: this.host });
      return this.refuse(tool, why.reason, { detail: why.detail });
    }

    if (typeof claimed !== "string" || claimed.length === 0) {
      this.emit("mcp.session.unbound", undefined, { reason: "no-claim" });
      return this.refuse(tool, "session-required", {
        detail:
          "This server was launched without a session. Pass `session` — the session id the end-of-session ask named — and it will bind to it.",
      });
    }

    const record = readSession(this.registryDir, claimed);
    if (record === null || !this.mayBeMine(record)) {
      this.emit("mcp.session.unbound", undefined, { reason: "unknown" });
      return this.refuse(tool, "session-unknown", {
        detail:
          "No live session by that id has been recorded by this host's hooks. Use the id the end-of-session ask named, exactly.",
      });
    }
    if (!isLive(record, this.nowFn(), this.sessionTtlMs)) {
      this.emit("mcp.session.unbound", undefined, {
        reason: record.endedAt === null ? "stale" : "ended",
      });
      return this.refuse(tool, "session-not-live", {
        detail:
          "That session has ended or has been silent too long to still be writing its own day. Its memories belong to the sweep now.",
      });
    }
    if (!sameScope(record.scope, this.scope)) {
      this.emit("mcp.session.unbound", undefined, { reason: "scope-mismatch" });
      return this.refuse(tool, "scope-mismatch", {
        detail:
          "That session is running in a different project than this server. A dump belongs to the project that lived it.",
      });
    }

    this.lazySession = claimed;
    this.emit("mcp.session.bound", claimed, { source: "registry", scope: this.scope });
    return null;
  }

  // ── result shapes ──────────────────────────────────────────────────────────

  /**
   * FEELINGS ACROSS A REVISION (2026-12-21; physics NOTES "Not carried across a revision ... Named, not solved").
   * Feelings belong to a memory id and a revision mints a new id, so an update written with no `feelings` left the
   * newest version without the feeling the older ones had (a date corrected, the eagerness about it gone). Only when
   * the call sent no `feelings` key at all, and by how the old memory was settled:
   *   changed (the default) and a replace: its feelings are copied onto the new memory as they were (whose, word,
   *     strength, valence, what carried it, which sits beneath which) at their own moment (`createdAt`,
   *     `recordedDay`: softening keeps its clock, as a dream's merge carries them). The old memory keeps its rows; a
   *     `changed` one stays live, so the store-wide reads count the moment once, on the newest (`notCarriedOn`).
   *   corrected: nothing is copied (the old one was wrong, and so may its feelings be); the answer lists them, as
   *     resendable strings, and asks the writer to send those that still hold.
   *   open: both stand; nothing.
   * A throw costs the carry, never the memory, and says so.
   */
  private carryFeelings(deposit: DepositResult): Record<string, unknown> {
    if (!deposit.deposited || deposit.memoryId === null) return {};
    const r = deposit.revision;
    const settle = r?.settle;
    const how = settle !== undefined && settle.ok ? settle.how : r !== undefined && r.verdict === "replace" && r.successorId === deposit.memoryId ? "replace" : null;
    const from = settle !== undefined && settle.ok ? settle.over : how === "replace" ? (r?.targetId ?? null) : null;
    if (how === null || how === "open" || from === null || from === deposit.memoryId) return {};
    const store = this.counterpart.store;
    try {
      const rows = store.asShown().feelingsFor(from);
      if (rows.length === 0 || store.feelingsFor(deposit.memoryId).length > 0) return {};
      if (how === "corrected") {
        const said = rows.map((f) => `${f.whose}: ${f.other_word ?? f.emotion} ${String(Math.round(f.strength * 100) / 100)}`);
        return {
          feelings: {
            stored: 0,
            notCarried: { from, how, feelings: said },
            detail: `This corrects ${from}, so its feelings did not come with it: ${said.join("; ")}. Send feelings with the ones that still hold.`,
          },
        };
      }
      const index = new Map(rows.map((f, i) => [f.id, i]));
      const inputs: FeelingInput[] = rows.map((f) => {
        const under = f.beneath_id === null ? undefined : index.get(f.beneath_id);
        return {
          whose: f.whose,
          core: f.core,
          emotion: f.emotion,
          ...(f.other_word === null ? {} : { otherWord: f.other_word }),
          strength: f.strength,
          ...(f.valence === null || f.valence === undefined ? {} : { valence: f.valence }),
          ...(f.carried_by.length === 0 ? {} : { carriedBy: f.carried_by }),
          ...(under === undefined ? {} : { beneath: under }),
        };
      });
      const onto = deposit.memoryId;
      const added = store.door(() => store.addFeelings(onto, inputs, {
        provenance: rows.map((f) => ({ source: f.source, recordedLater: f.recorded_later, createdAt: f.created_at, recordedDay: f.recorded_day ?? null })),
        // The writer's model, when every one carried had the same (the store records one per call).
        ...(rows.every((f) => f.model === rows[0]!.model) && typeof rows[0]!.model === "string" ? { model: rows[0]!.model } : {}),
      }));
      const n = added.ids.length;
      return {
        feelings: {
          stored: n,
          carried: { from, count: n },
          detail: `No feelings were sent, so the ${String(n)} feeling${n === 1 ? "" : "s"} of the memory it updates came with it. Send feelings to set this memory's own instead.`,
        },
      };
    } catch (err) {
      return { feelings: { stored: 0, reason: "carry-failed", detail: `The memory was stored; the feelings of the memory it updates did not come with it (${err instanceof Error ? err.message : String(err)}).` } };
    }
  }

  /**
   * The feelings half of a deposit (schema v7): written onto the memory that
   * just minted, and answered as `feelings: { stored, other? }` — `other`
   * listing each emotion kept as `other` with the wheel keys nearest it, so the
   * caller can rewrite. Nothing when none were sent or nothing minted. A throw
   * here costs the feelings, never the memory, and says so.
   */
  private recordFeelings(
    deposit: DepositResult,
    inputs: readonly FeelingInput[],
    model: string | undefined,
    /** Say the level hint here (remember); `session_end` says it once for the call. */
    hint: boolean = true,
  ): Record<string, unknown> {
    if (inputs.length === 0) return {};
    // A note that did not land (a duplicate, a gate) takes its feelings with it
    // — and SAYS so (review N6), rather than dropping them without a word.
    if (!deposit.deposited || deposit.memoryId === null) {
      return {
        feelings: {
          stored: 0,
          reason: "memory-not-stored",
          detail: `The memory was not stored (${deposit.reason}), so its ${String(inputs.length)} feeling${inputs.length === 1 ? " was" : "s were"} not stored either.`,
        },
      };
    }
    try {
      const added = this.counterpart.addFeelings(deposit.memoryId, inputs, model === undefined ? {} : { model });
      // Two kinds of notice (emotion part A): a word kept as the writer's own
      // (`other`), with a suggestion ONLY when a wheel word is genuinely close;
      // and a word read as a wheel word (`readAs`: thankful → grateful).
      const kept = added.notices.filter((n) => n.readAs === undefined);
      const read = added.notices.filter((n) => n.readAs !== undefined);
      return {
        feelings: {
          stored: added.ids.length,
          ...(kept.length === 0
            ? {}
            : {
                other: kept.map((n) => ({
                  index: n.index,
                  word: n.word,
                  core: n.core,
                  closest: n.closest,
                  note:
                    n.closest.length === 0
                      ? `"${n.word}" is not on the feelings wheel, so it was kept as your own word.`
                      : `"${n.word}" is not on the feelings wheel, so it was kept as your own word. If you meant ${n.closest.join(" or ")}, say it that way next time.`,
                })),
              }),
          ...(read.length === 0
            ? {}
            : {
                readAs: read.map((n) => ({
                  index: n.index,
                  word: n.word,
                  as: n.readAs,
                  note: `"${n.word}" was stored as ${String(n.readAs)}.`,
                })),
              }),
          // ACCEPT AND REPAIR (2026-09-28): an emotion that carried a phrase
          // was split into the word and carried_by, rather than refused.
          ...(added.repairs.length === 0
            ? {}
            : { repaired: added.repairs.map((r) => ({ index: r.index, field: r.field, now: r.now, note: r.note })) }),
          // MW1 (2026-12-15): every feeling left at its ordinary strength — said,
          // so a feeling that was more or less than ordinary gets its level next time.
          ...(added.ids.length > 0 && inputs.every(atOrdinary) ? { atDefault: true, ...(hint ? { levelHint: LEVEL_HINT } : {}) } : {}),
        },
      };
    } catch (err) {
      return { feelings: { stored: 0, reason: "threw", detail: String((err as Error).message ?? err) } };
    }
  }

  /**
   * A STORY NOMINATION (PS1, 2026-11-09, `self/stories.ts`): `story: true`
   * tags the memory just written, and the night's writer sees it first. Said
   * back only when one was asked for; anything but `true` is no nomination.
   */
  private recordStory(deposit: DepositResult, story: unknown): Record<string, unknown> {
    if (story !== true) return {};
    if (deposit.memoryId === null) return { story: { nominated: false, reason: "memory-not-stored" } };
    nominateStory(this.counterpart.store, deposit.memoryId);
    return { story: { nominated: true, note: "Nominated as a story for your page: the night's writer sees it first and still decides." } };
  }

  /**
   * The `about` half of a deposit (schema v9): what the memory is about, set
   * by the writer who just wrote it (`about_by = 'writer'`). Nothing when none
   * was sent, unless a revision carried its memory's over; said when the
   * memory did not land. A `skill` memory is the craft
   * — how I work — and is never core (`aboutMe` never reads one as a
   * candidate), so a core mark on one is stored as asked, with a note
   * (2026-09-28: it was refused `skill-is-how-i-work`).
   */
  private recordAbout(deposit: DepositResult, mark: AboutMark | null): Record<string, unknown> {
    // None sent: a revision took the mark of the memory it revises (2026-10-11), and says so.
    if (mark === null) {
      const carried = deposit.aboutCarried;
      return carried === undefined ? {} : { about: { stored: true, mark: carried.mark, carriedFrom: carried.from } };
    }
    if (!deposit.deposited || deposit.memoryId === null) {
      return { about: { stored: false, reason: "memory-not-stored" } };
    }
    // A memory about this system's own plumbing is never about me or us (TC1): `ownPlumbing` says why.
    if (deposit.ownPlumbing?.aboutRefused === mark) {
      return { about: { stored: false, reason: "own-plumbing" } };
    }
    try {
      const row = this.counterpart.store.row(deposit.memoryId);
      const skill = row?.kind === "skill" && (CORE_ABOUT_MARKS as readonly string[]).includes(mark);
      // A MEMORY SAID AGAIN keeps the mark its person set on it (2027-01-02).
      if (deposit.broughtBack !== undefined && row?.about_by === "owner") {
        return { about: { stored: false, reason: "owner-set", mark: row.about, note: "The person set this memory's mark themselves, so it stays as they left it." } };
      }
      const { memoryId } = deposit;
      this.counterpart.store.door(() => this.counterpart.store.setAbout(memoryId, mark, { by: "writer" }));
      return {
        about: {
          stored: true,
          mark,
          ...(skill ? { note: "A skill memory is the craft — how I work — and never becomes core, whatever its mark." } : {}),
        },
      };
    } catch (err) {
      return { about: { stored: false, reason: "threw", detail: String((err as Error).message ?? err) } };
    }
  }

  /**
   * Is this server the nightly run's — a child's (`NIGHT_CHILD_ENV`) or its
   * catch-up's (`NIGHT_RUN_ENV`)? The same two marks `remark` reads.
   */
  private nightRun(): boolean {
    return (this.env[NIGHT_CHILD_ENV] ?? "").trim().length > 0 || (this.env[NIGHT_RUN_ENV] ?? "").trim().length > 0;
  }

  // ── a reader host (CX2, 2026-11-09: Codex) ─────────────────────────────────

  /** Does this server serve a host whose model is not the counterpart (`hosts.ts#isReaderHost`)? */
  private readerHost(): boolean {
    return isReaderHost(this.host);
  }

  /**
   * WHAT A READER HOST MAY NOT DO (CX2; Mike, 2026-11-09): write the self page
   * (a read still answers), run the night's tools (`dream`, `reflect` — Codex
   * runs no night, and the reflection rewrites the page), or hold the first
   * meeting (the counterpart getting to know its person). Null for anything else.
   */
  private readerHostRefusal(name: string, args: Record<string, unknown>): ToolResult | null {
    if (!this.readerHost()) return null;
    const host = this.host === CODEX_HOST ? CODEX_HOST_NAME : this.host;
    if (name === "self_page" && (args["body"] !== undefined || args["short"] !== undefined || args["summary"] !== undefined)) {
      return this.refuse(name, "reader-host", {
        detail: `The self page is the counterpart's own, and this is ${host}: you read this memory without being the counterpart, so its page is shown for history and is not yours to write. Nothing was written. Read it with no body; write what you learned as a memory with remember.`,
      });
    }
    if (name === "dream" || name === "reflect" || name === "meet") {
      return this.refuse(name, "reader-host", {
        detail: `${name} is the counterpart's own and runs in Claude, not in ${host}. Nothing was done.`,
      });
    }
    return null;
  }

  /**
   * THE DEPOSIT FIELDS A READER HOST'S WRITE CARRIES (CX2): its host, always,
   * and — for a memory `about: me` or `kind: self` — the reader's note about
   * itself, with no `me` mark (`core/reader-note.ts`). Nothing for the
   * counterpart's own hosts.
   */
  private readerDeposit(
    about: AboutMark | null,
    kind: unknown,
    model: string | undefined,
    feelings: readonly FeelingInput[] = [],
    facts: SentFacts = {},
  ): {
    host?: string;
    readerSelf?: ReaderSelf;
    about: AboutMark | null;
    /** The feelings the counterpart's table takes: all of them, or a reader's `whose: owner` and others. */
    feelings: readonly FeelingInput[];
    /** The facts the row takes: a reader's `saidBy: self` sent as none. */
    facts: SentFacts;
    readerMeta?: Record<string, unknown>;
  } {
    if (!this.readerHost()) return { about, feelings, facts };
    // A READER'S OWN FEELINGS AND WORDS (CX2 fix round, `reader-note.ts`): in
    // this store `whose: self` and `said_by = self` are the counterpart, so
    // the model's ride the memory's meta, labelled, and never the table or column.
    const own = feelings.filter((f) => f.whose === "self");
    const said = facts.saidBy === "self";
    const label = { host: this.host, model: model ?? null };
    // ITS `us` (option B, Mike 2026-11-10): the owner and THIS model, so the
    // same way — labelled in the meta, never the counterpart's `us` mark.
    const self = writesReaderSelf(about, typeof kind === "string" ? kind : null);
    const us = !self && writesReaderUs(about);
    const readerMeta: Record<string, unknown> = {
      ...(own.length === 0 ? {} : { [READER_FEELINGS_META_KEY]: { ...label, feelings: own.map((f) => ({ ...f })) } }),
      ...(said ? { [READER_SAID_BY_META_KEY]: { ...label, saidBy: "self" } } : {}),
      ...(us ? { [READER_US_META_KEY]: { ...label } } : {}),
    };
    const rest = {
      feelings: feelings.filter((f) => f.whose !== "self"),
      facts: said ? { ...facts, saidBy: null } : facts,
      ...(Object.keys(readerMeta).length === 0 ? {} : { readerMeta }),
    };
    if (self) return { host: this.host, readerSelf: label, about: null, ...rest };
    if (us) return { host: this.host, about: null, ...rest };
    return { host: this.host, about, ...rest };
  }

  /** What a reader's own feelings and said-by became, in a result (CX2 fix round). */
  private readerOwnNote(reader: { readerMeta?: Record<string, unknown> }): Record<string, unknown> {
    const meta = reader.readerMeta;
    if (meta === undefined) return {};
    const host = this.host === CODEX_HOST ? CODEX_HOST_NAME : this.host;
    return {
      readerOwn: {
        note: `Your own ${meta[READER_FEELINGS_META_KEY] !== undefined ? "feelings (whose: self)" : ""}${meta[READER_FEELINGS_META_KEY] !== undefined && meta[READER_SAID_BY_META_KEY] !== undefined ? " and " : ""}${meta[READER_SAID_BY_META_KEY] !== undefined ? "saidBy: self" : ""} were kept on the memory, labelled as yours in ${host}: in this memory "self" is the counterpart.`,
      },
    };
  }

  /** A reader host's `updates` at the counterpart's identity, not taken (option B, 2026-11-10): what the result says. */
  private readerHeldNote(deposit: DepositResult): Record<string, unknown> {
    const h = deposit.readerHeld;
    if (h === undefined) return {};
    const host = this.host === CODEX_HOST ? CODEX_HOST_NAME : this.host;
    const what = h.about === "me" ? "about me" : h.about === "us" ? "about us" : h.why === "belief" ? "a belief" : "core to who I am";
    return {
      updatesNotTaken: {
        over: h.over,
        reason: "counterpart-identity",
        note: `Not a revision of ${h.over}: it is the counterpart's own (${what}), and a memory written from ${host} never changes, settles or fades it. Yours was kept as a new memory of its own, linked to nothing.`,
      },
    };
  }

  /** What a reader host's note about itself (or itself and the owner) says in a result: where it went, and what it is not. */
  private readerSelfAbout(deposit: DepositResult): Record<string, unknown> | null {
    const us = deposit.readerSelf === undefined ? deposit.readerUs : undefined;
    if (us !== undefined) {
      const label = readerLabel(us, us.host === CODEX_HOST ? CODEX_HOST_NAME : us.host);
      return {
        about: {
          stored: false,
          reason: "reader-us-note",
          note: `Kept as your own note about you and the owner (${label}), recallable and labelled so — not about us: in this memory "us" is the owner and the counterpart.`,
        },
      };
    }
    const self = deposit.readerSelf;
    if (self === undefined) return null;
    const label = readerLabel(self, self.host === CODEX_HOST ? CODEX_HOST_NAME : self.host);
    return {
      about: {
        stored: false,
        reason: "reader-self-note",
        note: `Kept as your own note about yourself (${label}), recallable and labelled so — not about me: in this memory "me" is the counterpart, and its self is not yours to write.`,
      },
    };
  }

  /** A reader host's write keeps no traits, story or `me` belief: those are the counterpart's (CX2). */
  private readerKeeps(deposit: DepositResult, part: "traits" | "story" | "belief"): Record<string, unknown> {
    void deposit;
    const host = this.host === CODEX_HOST ? CODEX_HOST_NAME : this.host;
    return { [part]: { stored: false, reason: "reader-host", note: `Not kept: ${part === "belief" ? "a belief about me or us" : part === "story" ? "a story for the self page" : "a trait"} is the counterpart's own, and this memory was written from ${host}. The memory itself was kept.` } };
  }

  /** `remember`'s `belief` (lane C3, 2026-10-21): born beside the memory, or said why not. */
  private recordBelief(deposit: DepositResult, arg: unknown): Record<string, unknown> {
    if (arg === undefined) return {};
    if (arg === null || typeof arg !== "object" || Array.isArray(arg) || typeof (arg as Record<string, unknown>)["statement"] !== "string") {
      return { belief: { stored: false, reason: "belief-malformed", note: 'belief is one object: {statement, about?: "me" | "us"}.' } };
    }
    if (!deposit.deposited || deposit.memoryId === null) return { belief: { stored: false, reason: "memory-not-stored" } };
    const a = arg as Record<string, unknown>;
    const out = this.counterpart.sessionBelief({
      memoryId: deposit.memoryId,
      statement: a["statement"] as string,
      ...(a["about"] === "us" || a["about"] === "me" ? { about: a["about"] } : {}),
    });
    return {
      belief: {
        stored: out.ok && out.reason === "born",
        reason: out.reason,
        ...(out.id === null ? {} : { id: out.id }),
        ...(out.note === undefined ? {} : { note: out.note }),
        // B1: a near-duplicate's filing outcome, beside the refusal.
        ...(out.support === undefined ? {} : { support: out.support }),
      },
    };
  }

  /**
   * The trait half of a deposit (folded into v9): the nudges written onto
   * the memory that just minted, answered as `traits: { stored }`. Nothing
   * when none were sent; said when the memory did not land. A throw here
   * costs the nudges, never the memory, and says so.
   */
  private recordTraits(deposit: DepositResult, inputs: readonly TraitInput[], model: string | undefined): Record<string, unknown> {
    if (inputs.length === 0) return {};
    if (!deposit.deposited || deposit.memoryId === null) {
      return {
        traits: {
          stored: 0,
          reason: "memory-not-stored",
          detail: `The memory was not stored (${deposit.reason}), so its ${String(inputs.length)} trait ${inputs.length === 1 ? "nudge was" : "nudges were"} not stored either.`,
        },
      };
    }
    try {
      const added = this.counterpart.addTraits(deposit.memoryId, inputs, model === undefined ? {} : { model });
      return {
        traits: {
          stored: added.ids.length,
          // ACCEPT AND REPAIR (2026-09-28): an over-long carried_by was kept to its length.
          ...(added.repairs.length === 0 ? {} : { repaired: added.repairs.map((r) => ({ index: r.index, note: r.note })) }),
        },
      };
    } catch (err) {
      return { traits: { stored: 0, reason: "threw", detail: String((err as Error).message ?? err) } };
    }
  }

  private depositResult(tool: string, deposit: DepositResult, extra: Record<string, unknown> = {}, isError?: boolean): ToolResult {
    this.emit(`mcp.${tool}`, deposit.memoryId ?? undefined, {
      stored: deposit.deposited,
      reason: deposit.reason,
      gate: deposit.gate,
      covers: deposit.covers.length,
    });
    const lifted = deposit.mint?.lifted ?? false;
    return this.result(
      {
        stored: deposit.deposited,
        reason: deposit.reason,
        ...(deposit.memoryId === null ? {} : { id: deposit.memoryId }),
        ...(deposit.gate === null ? {} : { gate: deposit.gate }),
        ...(lifted ? { salienceLifted: true } : {}),
        ...extra,
      },
      isError ?? !deposit.deposited,
    );
  }

  /**
   * The stand-down (§5 G5, scars E7/§2.4). It is loud on purpose: a tool that
   * returned nothing under observer would be indistinguishable from a tool that
   * crashed, and v1 shipped exactly that ambiguity.
   */
  private standDown(tool: string): ToolResult {
    this.emit("mcp.observer.standdown", undefined, { tool });
    return this.result(
      {
        stoodDown: true,
        tool,
        stance: "observer",
        reason:
          "This session is an observer: it reads the store as an instrument and changes nothing in it. The tool did not run.",
      },
      true,
    );
  }

  /** What the write tools' cleaning reads against: today in the store's zone, and the embedder when there is one. */
  private normalizeContext(): NormalizeContext {
    const embedder = this.embedder;
    return {
      today: this.today(),
      zone: this.counterpart.store.zone(),
      placeByMeaning: embedder === null ? null : meaningPlacer(embedder),
      // As `carryThread` finds the thread it would carry on (review of #1022, F2).
      isOpen: (id) => this.counterpart.openThreadOf(id) !== null,
    };
  }

  /**
   * A `remember` answer with what the cleaning dropped and read as something
   * else (`dropped`, `readAs`), whatever the answer was — and the three
   * fields' own drops (`facts.dropped`) beside them, so one list names
   * everything the write left out.
   */
  private withWriteNotes(result: ToolResult, notes: WriteNotes): ToolResult {
    const body = result.structuredContent;
    const facts = body["facts"];
    const factDrops =
      facts !== null && typeof facts === "object" && Array.isArray((facts as Record<string, unknown>)["dropped"])
        ? factsDropped({ dropped: (facts as { dropped: { field: string; note: string }[] }).dropped })
        : [];
    const extra = notes.payload(factDrops);
    if (Object.keys(extra).length === 0) return result;
    return this.result({ ...body, ...extra }, result.isError === true);
  }

  /** The answer with its `removed` sentence, when there is one (`server-args.ts#removedOf`). */
  private withRemoved(result: ToolResult, args: Record<string, unknown>, notes: WriteNotes): ToolResult {
    const body = result.structuredContent;
    const said = removedOf(args, body["stored"] === true, body["gate"], notes.removed);
    return said.removed === undefined ? result : this.result({ ...body, ...said }, result.isError === true);
  }

  /**
   * THE DURABLE ROW FOR A WRITE THAT DID NOT LAND WHOLE (`MCP_WRITE_EVENT`,
   * 2026-11-13): which entries were refused (reason codes), which fields
   * were dropped (field and code, list indexes folded, read off each answer's
   * `dropped`), how many values were read as something else, and the feeling
   * words nothing placed (one plain word each, else "(phrase)"). Codes,
   * counts and those words only — never a memory's text. Written only when
   * something was refused or dropped: values only read as something else
   * (`readAs`) leave no row. A telemetry write: a busy store loses the row, never
   * the answer.
   */
  private noteWrite(tool: "remember" | "session_end", result: ToolResult, notes: readonly WriteNotes[], outcomes?: readonly Record<string, unknown>[]): void {
    const body = result.structuredContent;
    const refused: Record<string, number> = {};
    const count = (bag: Record<string, number>, key: string): void => {
      bag[key] = (bag[key] ?? 0) + 1;
    };
    const entries = outcomes ?? [body];
    let stored = 0;
    for (const o of entries) {
      if (o["stored"] === true) stored += 1;
      // A side operation alone ("remove-only", "core-only", …) wrote no memory and was asked to write none.
      else if (o["stoodDown"] !== true && typeof o["reason"] === "string" && !o["reason"].endsWith("-only")) count(refused, typeof o["malformed"] === "string" ? `${o["reason"]}:${o["malformed"]}` : o["reason"]);
    }
    // WHAT WAS DROPPED is read off each answer's own `dropped` list (the
    // cleaning's drops and the three fields' unreadable ones alike), so a
    // remember row and a session_end row count the same things (review of #818).
    const dropped: Record<string, number> = {};
    for (const o of entries) {
      const list = o["dropped"];
      if (!Array.isArray(list)) continue;
      for (const d of list as { field?: unknown; reason?: unknown }[]) {
        if (typeof d.field === "string" && typeof d.reason === "string") count(dropped, `${d.field.replace(/\[\d+\]/gu, "[]")}:${d.reason}`);
      }
    }
    let readAs = 0;
    const unplaced: string[] = [];
    for (const n of notes) {
      readAs += n.readAs.length;
      for (const w of n.unplaced) if (unplaced.length < 20) unplaced.push(w);
    }
    // Only a write that lost something — a refusal or a real drop. A value only
    // read as something else is said in its answer and leaves no row.
    if (Object.keys(refused).length === 0 && Object.keys(dropped).length === 0) return;
    this.telemetry(() => {
      this.counterpart.noteAdapterEvent(MCP_WRITE_EVENT, {
        tool,
        entries: entries.length,
        stored,
        refused,
        dropped,
        readAs,
        unplaced,
      });
    });
  }

  private refuse(
    tool: string,
    reason: string,
    extra: Record<string, unknown>,
  ): ToolResult {
    this.emit("mcp.refused", undefined, { tool, reason });
    return this.result({ stored: false, tool, reason, ...extra }, true);
  }

  /**
   * THE LAST WORD ON SIZE (2026-10-02). Every result leaves through here, the
   * last step of `call`. The caps upstream (the dream's and the reflection's
   * parts, the writer's day, recall's rooms) all derive from one ceiling
   * (`fit/TOOL_RESULT_CEILING`) and should keep every result under it; this is
   * the net for the one that does not. Measured the way Claude Code measures —
   * `structuredContent` serialized, which is what it hands the model — by
   * `wireChars`, so a non-ASCII character counts toward the token line too.
   *
   * Over it, the result is NOT shipped to be spilled: its longest top-level
   * string (a bundle, the writer's block, the wake) is cut to fit, a `cut`
   * field says so in words, and one durable `mcp.result.oversize` row records
   * the tool, the phase and the sizes — never the text — so doctor goes amber.
   * A result with no long string to cut (a list) is shipped as it is, and
   * recorded the same way. A guard by a margin and a stated cut, never a
   * refusal: the part that fits still reaches the model.
   */
  private withinCeiling(name: string, args: Record<string, unknown>, result: ToolResult): ToolResult {
    const ceiling = this.resultCeilingChars;
    const sc = result.structuredContent;
    const measured = wireChars(JSON.stringify(sc));
    if (measured <= ceiling) return result;
    let field: string | null = null;
    for (const [k, v] of Object.entries(sc)) {
      if (typeof v === "string" && (field === null || v.length > (sc[field] as string).length)) field = k;
    }
    const phase = typeof args["phase"] === "string" ? args["phase"] : null;
    const noteFor = (f: string): string =>
      `This answer came to ${String(measured)} characters, more than the ${String(ceiling)} one tool answer carries whole, ` +
      `so the server cut \`${f}\` to fit: what is shown is its beginning, and the rest did not reach you. ` +
      `Work with what is here and say so; nothing was refused.`;
    // The rest of the result, measured with the note beside it. When the bulk
    // is not that string (a list), cutting it cannot bring the result under:
    // it ships as it is, recorded, rather than losing an instruction for nothing.
    const rest = field === null ? measured : wireChars(JSON.stringify({ ...sc, [field]: "", cut: noteFor(field) }));
    if (rest > ceiling) field = null;
    let out = result;
    let cutTo = measured;
    if (field !== null) {
      const value = sc[field] as string;
      const note = noteFor(field);
      // The field gets what is left — a FIXED target (review of #315: the first
      // version shrank its target each try and kept about (2−r)⁶ of what fits
      // for escaped text). The longest cut whose ESCAPED cost fits is found by
      // halving: `clipWire` keeps more as its limit grows, so the search is exact.
      const target = Math.max(0, ceiling - rest);
      const escaped = (s: string): number => wireChars(JSON.stringify(s)) - 2;
      let lo = 0;
      let hi = target;
      let kept = clipWire(value, 0);
      while (lo <= hi) {
        const mid = Math.floor((lo + hi) / 2);
        const tried = clipWire(value, mid);
        if (escaped(tried) <= target) {
          kept = tried;
          lo = mid + 1;
        } else hi = mid - 1;
      }
      if (escaped(kept) > target) kept = "";
      const payload: Record<string, unknown> = { ...sc, [field]: kept, cut: note };
      // The text copy follows the shape it had: the wake rides as its own text,
      // everything else as the payload's JSON.
      const asText = result.content.length === 1 && result.content[0]?.text === value;
      out = {
        content: [{ type: "text", text: asText ? `${kept}\n\n${note}` : JSON.stringify(payload, null, 2) }],
        structuredContent: payload,
        ...(result.isError === true ? { isError: true } : {}),
      };
      cutTo = wireChars(JSON.stringify(payload));
    }
    this.emit("mcp.result.oversize", undefined, { tool: name, phase, chars: measured, cutTo });
    // The cut already happened; a lost row costs doctor's amber, never the answer.
    // None under observer (its recall reads now, so a result can be this long there).
    if (this.observer) return out;
    this.telemetry(() => {
      this.counterpart.noteAdapterEvent(MCP_OVERSIZE_EVENT, {
        tool: name,
        phase,
        chars: measured,
        ceiling,
        field,
        cut: field !== null,
        cutTo,
      });
    });
    return out;
  }

  /**
   * A TELEMETRY WRITE, never the answer (review of #315). The store's write
   * guard records a `busy` or `ahead` verdict in `writeTripped`, and `call`
   * turns any tripped verdict into the tool's refusal — right for a tool's own
   * write, wrong for the row a READ leaves behind (a part handed, a recall
   * counted): a lock held for a moment would turn the part into a refusal.
   * So the verdict is put back as it was, and the row is simply lost.
   */
  private telemetry(write: () => void): void {
    const before = this.writeTripped;
    try {
      write();
    } catch {
      /* evidence, never a reason to fail the call */
    } finally {
      this.writeTripped = before;
    }
  }

  /**
   * A PART HANDED (2026-10-02): one durable `mcp.part` row per part — part 1
   * being the begin — so doctor can hold the parts a begin promised against
   * the parts that were fetched. The handler only marks it (`notePart`); the
   * row is written by `call` AFTER the net (`writePart`), so `chars` is what
   * left the server and `cut` says whether the net had to act (review of
   * #315: it recorded the size from before the cut). Counts and ids only.
   */
  private notePart(mechanism: FitMechanism, ref: string, part: number, of: number): void {
    this.partHanded = { mechanism, ref, part, of };
  }

  private writePart(result: ToolResult): void {
    const p = this.partHanded;
    this.partHanded = null;
    if (p === null) return;
    const cut = typeof result.structuredContent["cut"] === "string";
    this.telemetry(() => {
      this.counterpart.noteAdapterEvent(MCP_PART_EVENT, { ...p, chars: wireChars(JSON.stringify(result.structuredContent)), cut });
    });
  }

  private result(payload: Record<string, unknown>, isError: boolean): ToolResult {
    // THE WHOLE PAYLOAD IN BOTH (2026-09-29, the first real headless run).
    // From 2026-09-28 the long `bundle` rode only in the text, with
    // `bundleChars` in its place in `structuredContent`, on the guess that a
    // host counts both copies. Claude Code (2.1.284) does not count both: when
    // a result carries `structuredContent` it hands the MODEL that — serialized
    // — and drops the text items. So every dream and reflection was shown
    // counts and no memories: the run said "the bundles came back to me as
    // counts only", and missed a contradiction it was seeded with. The text
    // stays the whole payload too, for a host that reads only the text.
    return {
      content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
      structuredContent: payload,
      ...(isError ? { isError: true } : {}),
    };
  }

  /**
   * ONE FIELD SENT ONCE ON CLAUDE.AI (DIR3b, 2026-12-15, the directory policy
   * pass's O14 / 5.B): the night's `prompt` (dream and reflect launch) and a
   * question's `answer` are long, and `result` puts the whole payload in both
   * the text and `structuredContent`. Served as claude.ai (`placeHost`) to a
   * client SHOWN to hand the model the text (`hosts.ts#TEXT_READING_CLIENTS`,
   * empty until a probe fills it), the field rides in the text alone, and
   * `structuredContent` says where it went (`inText`). Every other client,
   * Claude Code included, gets both, as every local host does.
   *
   * ONLY A CALL WHOSE OWN CONNECTION NAMES ITS CLIENT (the door's `client`): a
   * connection the door doesn't know, one with no id, or no name keeps both.
   * `clientName` (whoever initialized last) is never trusted for this.
   *
   * MARKED HERE, CUT LAST (`sendOnce`, at the end of `call`): a result is
   * rebuilt from its `structuredContent` on the way out (the unbound note, the
   * Desktop extras, the net), and a field already cut would be lost from both.
   */
  private resultOnce(payload: Record<string, unknown>, field: string): ToolResult {
    const client = this.callClient;
    if (this.placeHost === CLAUDE_AI_HOST && typeof client === "string" && !this.callUnknownConnection && readsText(client)) this.onceField = field;
    return this.result(payload, false);
  }

  /** `resultOnce`'s cut: only when a text item carries the very same field, so the field is never lost. */
  private sendOnce(out: ToolResult): ToolResult {
    const field = this.onceField;
    this.onceField = null;
    if (field === null || !(field in out.structuredContent)) return out;
    const value = out.structuredContent[field];
    const carried = out.content.some((c) => {
      if (c.type !== "text") return false;
      try {
        const p = JSON.parse(c.text) as unknown;
        return p !== null && typeof p === "object" && (p as Record<string, unknown>)[field] === value;
      } catch {
        return false;
      }
    });
    if (!carried) return out;
    const { [field]: _sent, ...rest } = out.structuredContent;
    return { ...out, structuredContent: { ...rest, inText: field } };
  }

  private emit(
    name: string,
    ref?: string,
    data?: Record<string, string | number | boolean | null>,
  ): void {
    const event: McpEvent = { at: this.nowFn(), name };
    if (ref !== undefined) event.ref = ref;
    if (data !== undefined) event.data = data;
    this.ring.push(event);
    if (this.ring.length > EVENT_RING) this.ring.shift();
    this.onEvent?.(event);
  }

  /** True once a client has completed the handshake. Host trivia, checkable. */
  ready(): boolean {
    return this.initialized;
  }
}

/**
 * THE SETTLE'S FEELING ASK, AFTER A CARRY OR A CORRECTION (2026-12-21): a settle over a felt memory asks for a
 * feeling-now on the old one (`reconsolidation.ts#feelingInvite`), true of a settle on its own. When this same write
 * carried those feelings onto the new memory (`carryFeelings`: `feelings.carried`), the old one's no longer count
 * (`Store#notCarriedOn`), so the ask is said about the new one. When it corrected the old one instead
 * (`feelings.notCarried`), the answer already asks for the feelings that still hold, on the new memory, so the
 * settle's ask about the now-archived old one is left out: one ask, not two. Anything else: the deposit as it was.
 */
function carriedNote(deposit: DepositResult, felt: Record<string, unknown>): DepositResult {
  const said = felt["feelings"] as { carried?: { from?: unknown }; notCarried?: { from?: unknown } } | undefined;
  const from = said?.carried?.from ?? said?.notCarried?.from;
  const settle = deposit.revision?.settle;
  if (from === undefined || settle === undefined || !settle.ok || settle.note === undefined || deposit.memoryId === null) return deposit;
  const over = String(from);
  const at = settle.note.indexOf(`${over} still carries a feeling`);
  if (at < 0) return deposit;
  const tail = "the first is kept.";
  const end = settle.note.indexOf(tail, at);
  if (end < 0) return deposit;
  const instead = said?.carried !== undefined ? `${over}'s feelings came with ${deposit.memoryId}, counted once there; if it sits differently now, send ${deposit.memoryId} its own feelings.` : "";
  const note = `${settle.note.slice(0, at)}${instead}${settle.note.slice(end + tail.length)}`.replace(/\s{2,}/g, " ").trim();
  return { ...deposit, revision: { ...deposit.revision!, settle: note.length === 0 ? (({ note: _n, ...rest }) => rest)(settle) : { ...settle, note } } };
}
