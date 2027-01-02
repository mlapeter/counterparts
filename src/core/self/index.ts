/**
 * `self/` — the autobiographical self: identity elements, the first-person
 * episode journal, and the wake briefing that restores a continuous self at
 * session start.
 *
 * The module's spine, and where each piece lives:
 *
 *   `identity.ts`  ranking by strength, the identity/protected enumeration, the
 *                  standing self-schema byte counter
 *   `briefing.ts`  the composed budget, the declared trim order, the header and
 *                  tail sentinel — no model, no network, no prompt
 *   `freeze.ts`    freeze-but-keep-counting: the lived-salience doctrine as a
 *                  pure verdict both arms compute
 *   `episodes.ts`  substance-paced chapters, live append, add-first ingestion
 *   `tunables.ts`  every knob, in one visible place — and NOT the byte budget
 *
 * Three properties are structural here and worth stating at the top.
 *
 * **RENDER and WAKE are different halves of different sessions.** `boundary()`
 * composes and publishes; `wake()` reads what was published and verifies it. The
 * briefing is the previous boundary's last content write, and wake performs no
 * computation, no model call, and no network access — nor any WRITE, which is the
 * part v1's own design left implicit and then leaned on.
 *
 * **The budget is the caller's.** `budgetBytes` is required on the request
 * because the injection ceiling is a host capability the adapter reports (scar
 * §2.18). v1's 9,000 was 90% of one host's cliff and there is deliberately no
 * such constant in this module.
 *
 * **The freeze withholds movement, never measurement.** `noteSelfConfirmation`
 * runs one walk with one set of guards and emits one event name; `frozen` is a
 * field on that event, not a different code path, so the frozen rate and the live
 * rate share a denominator (§14.2 G4).
 *
 * There is **no tool surface in this module**. v1's self-store tool is superseded
 * by experiencer authorship (contract §4): the doctrine that identity strength
 * comes from lived salience is kept whole, and the end-of-session write *is* the
 * front door it names. Authorship arrives through `remember/`; `self/` is where
 * it lands. *If a doctrine names the only legitimate inputs, those inputs must be
 * reachable by construction, not by a tool description nobody reads.*
 */
import type { Band, Kind } from "../types.js";
import { settlesWhenOf } from "../types.js";
import { TOLD_SOURCE } from "../told.js";
import { defaultClaimFor, strength } from "../physics/index.js";
import type { CreditOutcome, UseTier } from "../physics/index.js";
import type { AboutMark, ProseDoc, Store } from "../store/index.js";
import { CHAPTER_SUMMARY_META, CLAIMED_DEFAULT_SPELLED, aboutMarkOf, hashText } from "../store/index.js";
import type { ChapterSummaryKind } from "../store/index.js";
import { REDACTED_REFLECTION } from "../store/reflection-words.js";
import { chaptersOf } from "../handoff/last-here.js";
import { owedOf } from "../prospective/index.js";
import {
  SUMMARY_CHAPTER_META,
  automaticSummaryText,
  chapterSummaries,
  SUMMARY_DUPLICATE_REASON,
  chaptersCoveredByCopies,
  summaryOf,
  summaryTitle,
} from "./summaries.js";
import { redactSecrets, redactTitle, scanSecrets } from "../encode/secrets.js";
import {
  IDENTITY_CORE_ROLE,
  byteLength,
  RENDERED_PREFIX,
  enumerate,
  findIdentityCore,
  hintReading,
  identityCoreName,
  openCarry,
  rankLanes,
  hintLine,
  hintWithheld,
  rankedAs,
  scanActive,
  scanOne,
  reconsideringIds,
  waitingIds,
  schemaBytes,
} from "./identity.js";
import { coveredByPage } from "./covered.js";
import { ASKS_BYTES, SAID_NAMES, saidLine } from "../said-line.js";
import { sayingLess } from "./briefing.js";
import type { SaidLine } from "../said-line.js";
import type {
  Enumeration,
  HintLine,
  IdentityCoreSpec,
  LaneName,
  Lanes,
  OpenCarry,
  Ranked,
  Scanned,
  SchemaBytesReport,
} from "./identity.js";
import {
  BRIEFING_KEPT_LOG_CAP,
  BRIEFING_TRIM_LOG_CAP,
  FRAMING,
  LANE_ORDER,
  TRIM_ORDER,
  WAKE_SYSTEM,
  applyPreface,
  arrivingTense,
  flatten,
  isPageFrameLine,
  PAGE_FLOOR_RESERVE_BYTES,
  pageBlockBytes,
  pageDateline,
  pageEndLine,
  pageTooLargeLine,
  pageTopLine,
  PREFACE_RESERVE_BYTES,
  prefaceLine,
  readSentinel,
  render,
} from "./briefing.js";
import type {
  BriefingRequest,
  BriefingResult,
  PageBlock,
  PageRung,
  Resolve,
  Resolved,
  SentinelReading,
} from "./briefing.js";
import { bareWake, comingUpForReader, dayLineForReader, hintsForReader } from "./briefing.js";
import {
  PAGE_META_BY,
  PAGE_META_REASON,
  PAGE_META_REVISED_DAY,
  PAGE_META_REVISED_ON,
  PAGE_CLEARED_BODY,
  PAGE_META_CLEARED,
  PAGE_META_SHORT,
  PAGE_META_TRACE,
  PAGE_TITLE,
  SELF_PAGE_REFUSED_EVENT,
  SELF_PAGE_REVISED_EVENT,
  SELF_PAGE_ROLE,
  findPageRow,
  findSelfPage,
  headingsText,
  outlineText,
  pageOutline,
  readSelfPage,
  readStoredPage,
  carryTrace,
  shortOf,
  splicePageLane,
  storedTraceOf,
  stripRevisedLines,
  traceFor,
} from "./page.js";
import type { SelfPage, SelfPageAuthor, StoredTrace, TraceInput } from "./page.js";
import {
  SELF_PAGE_WRITER_EVENT,
  dayMemories,
  nightClaimFor,
  pageFormOf,
  pageWriterClaimOpen,
  pageWriterDue,
  pageWriterNight,
  pageWriterRuns,
  pageWriterStatus,
} from "./writer.js";
import type {
  PageWriterDue,
  PageWriterMode,
  PageWriterOutcome,
  PageWriterRun,
  PageWriterStatus,
  WriterInput,
  WriterJournal,
} from "./writer.js";
import { COUNTER_PREFIX, FROZEN_KINDS, counterKey, decide } from "./freeze.js";
import type { ClaimDirection, ClaimSource, FreezeReason, FreezeVerdict } from "./freeze.js";
import {
  NO_GATE,
  CHAPTER_ABOUT_META,
  EPISODE_ABOUT_META,
  appendChapter,
  chapterAbout,
  askDue,
  askText,
  asksSpentOn,
  freshEpisodeState,
  ingestKey,
  intakeEpisode,
  loadEpisodeState,
  rebasedWatermark,
  stateKey,
} from "./episodes.js";
import type {
  AskVerdict,
  EpisodeGate,
  EpisodeIntakeReason,
  EpisodeProposal,
  EpisodeState,
  IngestResult,
  PaceOptions,
  Substance,
} from "./episodes.js";
import { chapterHosts, chapterTitleLine } from "./episodes.js";
import { HOST_META_KEY } from "../reader-note.js";
import {
  backfillJournalCopies,
  noteJournalCopy,
  syncCutCopies,
  syncJournalCopy,
} from "./journal-file.js";
import type { JournalCopyOutcome } from "./journal-file.js";
import { lineOf } from "../fit/index.js";
import { SELF_TUNABLES, withTunables } from "./tunables.js";
import { craftBornDay, craftSince, projectFolder, threadPlace } from "./work.js";
import type { SelfTunables } from "./tunables.js";
import { calendarDate } from "./calendar.js";
import { daySpan, isDay, yearOf } from "../time.js";
import { markWakeBehind } from "./behind.js";
import { openedAskedOff, recordSetDowns, setDownHolds, setDownsTouched } from "./set-down.js";
import { PAGE_CORE_HEADING, claimKey, coreBytes, coreClaims, cutSentences, pageClaims } from "./page.js";
import { MENTION_CUT_REVISE_REASON, NO_MENTIONS, mentionMatcher, pendingKeys, recordMentions, sayingIt } from "./mentions.js";
import { withHidden } from "../store/page-words.js";
import { TITLE_CUT_REASON, TITLE_RESTORE_REASON } from "./deleted-titles.js";
import type { SetDownNamed, SetDownRecord, SetDownTouched } from "./set-down.js";
import { STORY_RESERVE, STORY_RESERVE_BASE_KEY, STORY_RESERVE_BASE_LINES_KEY, STORY_RESERVE_BASE_ON_KEY, STORY_RESERVE_ENTERED_MAX, STORY_RESERVE_EVENT, STORY_RESERVE_LAST_ON_KEY, STORY_RESERVE_STALE_DAYS, calendarDaysBetween, nominatedIds, storyHeadStart, storyReserveRoom } from "./stories.js";
import { UNSEEN_META, cutForNight, keptFromNight, nightUnseen, weave, withoutHeld, wovenTrace } from "../sync/page-cut.js";
import { pairOrder, standingOf, unsettledAmong, withNewer } from "../recall/standing.js";

export * from "./behind.js";
export * from "./briefing.js";
export * from "./calendar.js";
export * from "./journal-file.js";
export * from "./page.js";
export * from "./writer.js";
export * from "./episodes.js";
export * from "./chapter-address.js";
export * from "./freeze.js";
export * from "./identity.js";
export * from "./tunables.js";
export * from "./work.js";
export * from "./stories.js";

/** Telemetry: ids, counts, bytes, reasons, flags. NEVER statement text. */
export interface SelfEvent {
  at: number;
  name: string;
  ref?: string;
  data?: Record<string, string | number | boolean | null>;
}

/**
 * The published briefing lives in box 2, under one key, written by one
 * transactional `setMeta` — so a concurrent read sees the old bundle or the new
 * one and never an empty string. v1's `wake.md` was the one live-read file still
 * written non-atomically, and because an empty string is falsy, an empty
 * concurrent read printed "your persistent memory is initializing" over a full
 * store: identity amnesia disguised as a fresh install (scar §2.3).
 * INTERFACE-GAPS #4 records the store-owned render file this should become.
 */
export const BRIEFING_KEY = "self.briefing";

/**
 * WHAT THE REMOVAL RECORD SAID WHEN THE PUBLISHED BUNDLE WAS COMPOSED (WS1,
 * 2026-12-09): `Store#removalSeq`, read before the compose and written in the
 * publish's one transaction, with the bundle's hash since WS2 (`removalStamp`). A chat's delete (the hold), the owner's removal
 * and the sweep's erase all write the removal record and nothing else, and the
 * bundle is a frozen copy composed before them: without this a reader of the
 * published bundle (the dashboard, a delivery that cannot assemble, the
 * night's dream) got a held memory's words until the next publish, which no
 * removal asked for. `briefingStale` compares; `Self#publishedText` is the
 * one read of the bundle that honours it.
 */
export const BRIEFING_REMOVALS_KEY = "self.briefing.removals";

/** The stamp's form (WS2): the removal record's newest row at the compose, and the hash of the bundle it was written with. */
const STAMP = /^(\d+):([0-9a-f]+)$/;

/** The stamp a publish writes beside its bundle (WS2): `briefingStale` reads it back. */
export function removalStamp(seq: number, bundleHash: string): string {
  return `${String(seq)}:${bundleHash}`;
}

/** In place of a stamp, beside a bundle whose words were let go (`clearStaleWake`): stale until the next publish, whatever is denied. */
const clearedStamp = (bundle: string): string => `cleared:${hashText(bundle)}`;

/** The last resort when a stale bundle has nothing fresher to stand in for it (WS1). */
export const STALE_WAKE_LINE =
  "The wake is being composed again because a memory was deleted; recall still reaches everything else.";

/**
 * IS THE PUBLISHED BUNDLE OLDER THAN A DENIAL (WS1)? True when an id is denied
 * now (`Store#deniedIds`: held or taken dark) that was not when the bundle was
 * composed, so its words may be in the bundle. A bundle with no stamp (an older
 * build's) is stale when anything at all is denied. A release is not a denial:
 * a bundle that left a memory out while it was held stays good. Reads only;
 * a store that will not answer is stale (fail closed).
 */
export function briefingStale(store: Pick<Store, "getMeta" | "removalSeq" | "deniedIds" | "deniedIdsAsOf">): boolean {
  return bundleAsRead(store).stale;
}

/**
 * THE BUNDLE AND WHETHER IT IS STALE, FROM ONE READ OF EACH (WS2): the stamp
 * first, then the bundle, and the bundle judged is the bundle returned — read
 * twice, a bundle an older build wrote between the reads would be served on
 * the first one's verdict. `Self#publishedText` serves `bundle`.
 */
export function bundleAsRead(store: Pick<Store, "getMeta" | "removalSeq" | "deniedIds" | "deniedIdsAsOf">): { stale: boolean; bundle: string | undefined } {
  let bundle: string | undefined;
  try {
    // THE STAMP SPEAKS FOR ONE BUNDLE (WS2, 2026-12-09): `<seq>:<hash>`, the
    // hash of the bundle it was written with. A bundle written without it (an
    // older build's process, after this one's republish) has no stamp of its
    // own, whatever the key holds; so does a stamp in WS1's bare-seq form.
    const raw = store.getMeta(BRIEFING_REMOVALS_KEY);
    bundle = store.getMeta(BRIEFING_KEY);
    if (bundle !== undefined && raw === clearedStamp(bundle)) return { stale: true, bundle };
    const m = raw === undefined ? null : STAMP.exec(raw);
    const stamp = m === null || m[2] !== hashText(bundle ?? "") ? null : Number(m[1]);
    if (stamp !== null && stamp >= store.removalSeq()) return { stale: false, bundle };
    const denied = store.deniedIds();
    if (denied.length === 0) return { stale: false, bundle };
    const before = new Set(stamp === null ? [] : store.deniedIdsAsOf(stamp));
    return { stale: denied.some((id) => !before.has(id)), bundle };
  } catch {
    // A store that will not answer is stale (fail closed).
    return { stale: true, bundle };
  }
}

/**
 * THE WORDS OF A STALE BUNDLE, LET GO (2027-01-01), for a delete that came from another computer: nobody is served them
 * (`publishedText`), but the delete's own door composes the wake again at once and the log has nothing to compose with,
 * so they would stay in the file until somebody saves here. One plain line takes their place. What the bundle showed
 * (ids, and its room) is kept, so the next session start assembles from it as ever, without what is denied, and the
 * next turn-end publishes. True when there was something to let go.
 *
 * `says`: an erase's own measure, in its blanking write. What the wake quotes may be somebody else's line that this erase
 * just took out (a reflection's), which is no denial; and one showing a reflection's memory that went empty goes too,
 * where the words never were to ask with.
 */
export function clearStaleWake(store: Store, says?: (text: string) => boolean): boolean {
  const { stale, bundle } = bundleAsRead(store);
  const emptied = (): boolean => {
    const s = wakeShown(store);
    return s !== null && [...s.identity, ...s.craft, ...s.hints, ...(s.fill ?? [])].some((id) => store.row(id)?.body === REDACTED_REFLECTION);
  };
  if (bundle === undefined || (!stale && (says === undefined || !(says(bundle) || emptied()))) || store.getMeta(BRIEFING_REMOVALS_KEY) === clearedStamp(bundle)) return false;
  const line = bareWake(store.livedDay(), STALE_WAKE_LINE);
  const shown = wakeShown(store);
  store.setMetaMany([
    [BRIEFING_KEY, line],
    [BRIEFING_REMOVALS_KEY, clearedStamp(line)],
    ...(shown !== null && shown.hash === hashText(bundle) ? [[WAKE_SHOWN_KEY, JSON.stringify({ ...(JSON.parse(store.getMeta(WAKE_SHOWN_KEY) ?? "{}") as object), hash: hashText(line) })] as const] : []),
  ]);
  return true;
}

/**
 * THE IDS THE PUBLISHED BUNDLE LISTS UNDER "Still open:" (review of #332,
 * 2026-10-09): a JSON array, written beside `BRIEFING_KEY` at each publish,
 * so a line the delivery adds — the handoff's "since" line — can leave out
 * what the wake already says is open rather than name it twice. Kept, not
 * ranked, as the identity rotation's ids are.
 */
export const THREADS_SHOWN_KEY = "self.threads.shown";

/** The ids the published bundle lists under "Still open:" — none when the
 *  key is absent (a bundle published before it) or unreadable. Never throws. */
export function threadsShown(store: Pick<Store, "getMeta">): Set<string> {
  try {
    const raw: unknown = JSON.parse(store.getMeta(THREADS_SHOWN_KEY) ?? "[]");
    return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

/**
 * WHAT THE PUBLISHED BUNDLE SHOWED, AND IN WHAT ROOM (2026-10-10): a JSON
 * record written beside `BRIEFING_KEY` at each publish, so a session start can
 * ASSEMBLE its wake (`Self#assemble`) rather than read one composed at the last
 * turn-end. The stateful lanes stay the turn-end's — the identity rotation and
 * "Nearby", whose showing is written at publish (`recordHintDisplay`, the
 * rotation stamps) — so their ids are kept here, in order; the stateless ones
 * ("Still open", "Arriving", "Yesterday", the page) are read fresh. The room
 * is the turn-end's too: the budget the composition had and what the
 * delivery's rooms lent it, decided where reading every directory's handoffs,
 * chapters and work lines is affordable. `ceiling` is the host's reported
 * budget that room was cut from; a session start under another ceiling
 * delivers the published bundle as it is.
 */
export const WAKE_SHOWN_KEY = "self.briefing.shown";

export interface WakeShown {
  readonly v: 1;
  /** The published bundle's hash (`hashText`): the record speaks for that
   *  bundle only. */
  readonly hash: string;
  /** The host's reported budget the render was composed under, or null. */
  readonly ceiling: number | null;
  /**
   * The date the render was composed for (GAUNTLET-R4, 2026-12-20): what "Coming up" read as today. Absent on a
   * record written before it, or a render that named no date. `Counterpart#catchUpWake` reads it.
   */
  readonly at?: string;
  /** The composition's budget (`BriefingRequest.budgetBytes`). */
  readonly budget: number;
  readonly lend: number;
  readonly handoffLend: number;
  readonly handoffKeep: number;
  /** Kept ids, in rendered order. */
  readonly identity: readonly string[];
  readonly craft: readonly string[];
  readonly hints: readonly string[];
  /** Which of the hints, listed or left out, were filled in from below the
   *  floor (`identity.ts#youngFill`, 2026-12-23): a session start gives them
   *  leftover room only, as the publish did. Absent: none. */
  readonly fill?: readonly string[];
  /** What each list lane left out, by id — its "N more" line's. For
   *  "Nearby" (2026-10-12), only the hints the lane CHOSE and the trim
   *  popped — never its cap's, which is the rest of the store — so a session
   *  start can list or count them in its own room, not drop them silently. */
  readonly more: { readonly identity: readonly string[]; readonly craft: readonly string[]; readonly hints: readonly string[] };
}

/** The record `WAKE_SHOWN_KEY` holds, or null — absent (a bundle published
 *  before it), unreadable, or of another version. Never throws. */
export function wakeShown(store: Pick<Store, "getMeta">): WakeShown | null {
  try {
    const raw: unknown = JSON.parse(store.getMeta(WAKE_SHOWN_KEY) ?? "null");
    if (raw === null || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    const ids = (v: unknown): string[] | null =>
      Array.isArray(v) && v.every((x) => typeof x === "string") ? (v as string[]) : null;
    const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
    const more = (r["more"] ?? {}) as Record<string, unknown>;
    const identity = ids(r["identity"]);
    const craft = ids(r["craft"]);
    const hints = ids(r["hints"]);
    const moreIdentity = ids(more["identity"] ?? []);
    const moreCraft = ids(more["craft"] ?? []);
    // Absent on a record written before 2026-10-12: nothing carried.
    const moreHints = ids(more["hints"] ?? []) ?? [];
    const fill = ids(r["fill"] ?? []) ?? [];
    const budget = num(r["budget"]);
    const hash = r["hash"];
    if (typeof hash !== "string" || hash.length === 0) return null;
    if (r["v"] !== 1 || identity === null || craft === null || hints === null || moreIdentity === null || moreCraft === null || budget === null) {
      return null;
    }
    const at = r["at"];
    return {
      v: 1,
      hash,
      ceiling: num(r["ceiling"]),
      ...(typeof at === "string" && at.length > 0 ? { at } : {}),
      budget,
      lend: num(r["lend"]) ?? 0,
      handoffLend: num(r["handoffLend"]) ?? 0,
      handoffKeep: num(r["handoffKeep"]) ?? 0,
      identity,
      craft,
      hints,
      ...(fill.length === 0 ? {} : { fill }),
      more: { identity: moreIdentity, craft: moreCraft, hints: moreHints },
    };
  } catch {
    return null;
  }
}

/** One item the `still open` handle lists (`Self#stillOpen`, 2026-10-25). */
export interface StillOpenItem {
  readonly id: string;
  /** Its title, else its first line, on one line, at most `STILL_OPEN_TITLE_CHARS`. */
  readonly title: string;
  /** Lived days (days the memory was in use) since it was last touched, as the carry rule reads a touch (`openCarry`). */
  readonly livedDaysSinceTouched: number;
  /** A core memory being reconsidered, which waits on a keep-or-retire decision. */
  readonly reconsidering?: true;
  /** Its date, when it has one (the wake lists such a thread under "Coming up"). */
  readonly date?: string;
  /** What would settle it, when one was named (`meta.settlesWhen`, S1 2026-10-27). */
  readonly settlesWhen?: string;
  /** Parked (P2, 2026-10-28): untouched `OPEN_CARRY_DAYS` lived days, so in
   *  no lane of the wake; not closed, and a touch un-parks it. Listed after
   *  every carried item. */
  readonly parked?: true;
}

/**
 * ONE OF "COMING UP"'S DATED ITEMS, AS THE `still open` HANDLE LISTS IT (WK1,
 * 2026-10-30, `Self#comingUpList`): the wake lists what is due today and the
 * oldest overdue, and counts the rest with this handle as their door.
 */
export interface ComingUpItem {
  readonly id: string;
  /** Its title, else its first line, at most `STILL_OPEN_TITLE_CHARS`. */
  readonly title: string;
  /** The date it is due as `prospective/` stated it: `YYYY-MM-DD`, or a range `YYYY-MM-DD..YYYY-MM-DD` (2026-11-16). */
  readonly due?: string;
  /** How often it comes round, in words, when it repeats. */
  readonly every?: string;
  /** Past its date (a one-off in its grace days), and someone owes it (`prospective#owedOf`). */
  readonly overdue?: true;
  /** Past its date and nobody owes it: a dated fact whose day went by (2026-11-18). Never `overdue`. */
  readonly passed?: true;
  /** Not the owner's word (`prospective#unconfirmedOf`); said only with `comingUpAhead`. */
  readonly unconfirmed?: true;
}

/** The most characters of a title the `still open` handle gives. */
export const STILL_OPEN_TITLE_CHARS = 160;

/**
 * WHAT A SESSION START HANDS `Self#assemble` (2026-10-10): what the turn-end
 * render was handed, read again for the moment the session starts — the
 * arriving items and the Yesterday line for the session's own date — plus the
 * "Today, elsewhere" line, and the host's ceiling now. The room is the
 * published one (`WakeShown`).
 */
export interface AssembleRequest
  extends Pick<
    BriefingRequest,
    "day" | "yesterday" | "yesterdayShorter" | "todaySoFarSummaries" | "elsewhere" | "elsewhereShorter"
  > {
  readonly ceilingBytes: number;
  /** The session's calendar date (`BoundaryRequest.at`). */
  readonly at?: string;
  /** The hash of the bundle published now (`hashText`): a record written
   *  beside another bundle is not this one's. */
  readonly publishedHash: string;
  readonly horizon?: readonly HorizonItem[];
  readonly horizonMore?: readonly string[];
  /** `horizonMore` with their dates (`BoundaryRequest.horizonMoreItems`). */
  readonly horizonMoreItems?: readonly HorizonItem[];
  /**
   * A "Nearby" item this session may not be shown (review of Y2,
   * 2026-10-25): the published bundle's hints are chosen store-wide, for no
   * reader, so the caller names the ones its reader's folder rules keep out
   * (`Counterpart#hintKeptOut`: a chapter's summary from a folder whose scope
   * setting is off). Left out of the lane, neither listed nor counted.
   * Absent: every hint the bundle chose.
   */
  readonly hintKeptOut?: (id: string) => boolean;
  /**
   * WHO READS "STILL OPEN" (O2, 2026-10-26): the reader's folders, this one
   * first and its project's after (`work.ts#projectFolders`, the host's
   * setting applied). Their open threads lead, the personal ones follow, and
   * another folder's work is neither listed nor counted
   * (`work.ts#threadPlace`). An empty list — a reader that names no folder —
   * fails closed: every folder's work is left out. Absent: every open thread,
   * as the turn-end composes for no reader.
   */
  readonly reader?: ThreadReader;
  /**
   * "STILL OPEN" ON THE RAISE SCHEDULE (the putty, 2026-11-13;
   * `core/owner-waits.ts#laneHeld`): what holds an open thread out of the
   * lane's lines today. "waiting" is counted with the lane's more, "parked"
   * with its parked; a dated thread or a core memory being reconsidered keeps
   * its own rule. Absent: every thread as before.
   */
  readonly laneHeld?: (id: string) => "waiting" | "parked" | null;
}

/** One reader's folders, for "Still open" (`AssembleRequest.reader`, `Self#stillOpen`). */
export interface ThreadReader {
  readonly folders: readonly string[];
}

/**
 * The honest bootstrap line, and the ONLY case that may be shown in place of a
 * bundle: no bundle has ever been published. A present-but-damaged bundle is an
 * error with its own reason — never this line.
 */
export const BOOTSTRAP = "No briefing has been composed yet — this store has not lived a boundary.";

export interface SelfOptions {
  store: Store;
  tunables?: Partial<SelfTunables>;
  /** Episode ingestion runs the ordinary gate battery. Absent means REFUSE. */
  gate?: EpisodeGate;
  onEvent?: (e: SelfEvent) => void;
  /** Told about each memory an episode ingestion mints, so the composition can
   *  credit the cards it names (schemas NOTES §15). */
  onMemoryMinted?: (m: { id: string; title: string | null; body: string; day: number }) => void;
  /**
   * Told the words a CHAPTER'S SUMMARY stands for (2026-10-15): the chapter's
   * own text, so the composition credits the cards it names and links the
   * summary to them as subjects — a summary names fewer people than the
   * chapter, and the 419 subject links the full copies held must not thin.
   * `credit: false` links without crediting (words already credited once).
   */
  onSummaryNamed?: (m: { id: string; text: string; day: number; credit: boolean }) => void;
  /**
   * `associate.retargetOnSupersede`, so a regrown copy inherits the links its
   * archived copy had learned (2026-10-09) — the same callback `schemas/` and
   * `dream/` are handed, injected because `self/` may not import `associate/`.
   * Absent: the new copy starts with no links (the behaviour before).
   */
  retarget?: (oldId: string, newId: string, day: number) => void;
  now?: () => number;
  /**
   * The IANA zone the CALENDAR day is taken in — the ask cap's day and the page
   * writer's night (`core/time.ts`). Absent: the STORE's zone (`Store#zone`: the
   * config's `timeZone`, else the machine's), so the day a chapter is headed
   * with and the `learned_on` its rows carry are one calendar (2026-09-25). A
   * test pins it so it passes on any machine.
   */
  zone?: string;
  /**
   * THE STORY RESERVE (A, 2026-12-04, `stories.ts#STORY_RESERVE`): the host's
   * `"lookBack": true`. On, day's end is held to the room less what is still
   * held for a story (`Self#storyReserve`). Absent or false: nothing of it is
   * read, written or said.
   */
  storyReserve?: boolean;
}

/** An arriving occasion. `prospective/` owns the ordering (INTERFACE-GAPS #3). */
export interface HorizonItem {
  readonly id: string;
  /**
   * The date the occasion is due, as `prospective/` stated it (`Arrival
   * .eventDate`), so the "Arriving:" line says when as well as when it was
   * learned (2026-10-01). Absent: the line carries the learned date alone.
   */
  readonly due?: string;
  /**
   * How often it comes round, in words, when the date repeats (`time.ts
   * #readableRecurrence`, 2026-10-09): the line says `(due 2027-05-14, every
   * May 14)`. Absent: a date that happens once.
   */
  readonly every?: string;
  /**
   * True when `due` is already behind the day the wake is composed for — a
   * one-off in its grace days (2026-10-09). The line then says `(was due …)`.
   * The caller knows that day (`core/briefing.ts#selfRenderer`); absent: not
   * past, as far as the caller said.
   */
  readonly past?: boolean;
  /**
   * A PLAIN reminder due the day the wake is read (2026-10-10): its date is
   * the day the wake is composed for, or the next — the evening boundary's
   * wake is read the next morning. The person asked to be told; the caller
   * knows the day and the cue mode (`core/briefing.ts#selfRenderer`). It
   * leads the lane, no lane below it takes its room, and the self page gives
   * its borrowing back for it (`briefing.ts#ROOM_ORDER`'s `due`).
   */
  readonly plainDue?: boolean;
  /**
   * AT SESSION START, DUE WITHIN THE NEXT FEW DAYS (2026-10-12): `due` no
   * later than `ARRIVING_NEAR_DAYS` after the session's date and not behind
   * it (a grace day's "was due" line is not near; review of #445). Set only by the session-start assembly
   * (`Counterpart#assembleWake`). Such lines come before the other dated
   * lines and take room down to, not into, the newest handoff's own (`briefing.ts
   * #ROOM_ORDER`'s `arrivingNear`).
   */
  readonly near?: boolean;
  /**
   * DUE ON THE DAY THE WAKE IS FOR (2026-10-16): `due` is the date the
   * caller asked about (`core/briefing.ts#horizonFor`). With `past` and
   * `plainDue`, what "Coming up" lists while `COMING_UP_TODAY_ONLY` is on.
   */
  readonly today?: boolean;
}

export interface BoundaryRequest extends BriefingRequest {
  /**
   * "STILL OPEN" ON THE RAISE SCHEDULE for the published bundle (the putty,
   * 2026-11-13), as `AssembleRequest.laneHeld`: the owner's wake only
   * (ignored with `omit`). Absent: every thread as before.
   */
  readonly laneHeld?: (id: string) => "waiting" | "parked" | null;
  /**
   * THE CALENDAR DATE THE WAKE IS COMPOSED FOR (2026-10-16), `YYYY-MM-DD`:
   * the date the horizon was asked about (`core/briefing.ts#selfRenderer`,
   * `Counterpart#assembleWake`). Its year is the one a date prints short in
   * (`time.ts#shortDay`), and "Coming up" lists what is due by it
   * (`COMING_UP_TODAY_ONLY`). Absent: the store's today.
   */
  readonly at?: string;
  /**
   * THE HOST'S REPORTED BUDGET this composition's `budgetBytes` was cut from
   * (2026-10-10), recorded with what it showed (`WAKE_SHOWN_KEY`) so a
   * session start assembles only under the same ceiling. Absent: recorded as
   * unknown, and a session start delivers the bundle as published.
   */
  readonly ceilingBytes?: number;
  readonly horizon?: readonly HorizonItem[];
  /**
   * ARRIVING ITEMS PAST THE CALLER'S COUNT, by id (review of #367,
   * 2026-10-10): `prospective/`'s `HORIZON_ITEMS` offers the lane two, and a
   * third dated item was in no wake line and no count. They join the lane's
   * overflow, so its "N more coming up" line names them for recall. The
   * owner's wake only (ignored with `omit`).
   */
  readonly horizonMore?: readonly string[];
  /**
   * THE SAME ITEMS WITH THEIR DATES (2026-10-16), in `horizonMore`'s order:
   * one due today or past its date is listed under `COMING_UP_TODAY_ONLY`
   * although `prospective/`'s count left it out. Absent: `horizonMore`'s
   * ids are counted, as before.
   */
  readonly horizonMoreItems?: readonly HorizonItem[];
  /** When supplied, the boundary ensures the identity core's home row exists in
   *  the shape `schemas/` indexes. Idempotent (schemas/INTERFACE-GAPS #5). */
  readonly identityCore?: IdentityCoreSpec;
  /** Override the id → statement seam (tests, replay, the dashboard). */
  readonly resolve?: Resolve;
  /**
   * Stand an active memory OUT of this composition, before any lane sees it.
   *
   * The owner's own wake never passes one — it is the owner-facing surface and
   * shows everything the store holds (`identity.ts#rankLanes`). It exists for a
   * composition that will LEAVE THE MACHINE: `Counterpart.sweepFallback` wakes
   * the crash-fallback interpreter with the self before it reads a transcript,
   * and that prompt is an egress surface, so protected rows are omitted there
   * (the same stand-aside `schemas/` makes for the interpreter's cards, §14.1
   * G2). The predicate lives with the CALLER, which knows where the
   * composition goes.
   *
   * Filtering here rather than after ranking is deliberate: an omitted row must
   * not occupy a lane slot or a byte of the budget it will never render into.
   *
   * PASSING ONE ALSO SUPPRESSES THE DAY-0 LINE (see `build`): an empty identity
   * lane means "nothing survived the filter" here, not "this store has no self",
   * and the two must not render the same sentence.
   */
  readonly omit?: (s: Scanned) => boolean;
}

export type PublishReason = "published" | "observer";

export interface BoundaryResult {
  readonly briefing: BriefingResult;
  readonly schema: SchemaBytesReport;
  readonly published: boolean;
  readonly reason: PublishReason;
  /** Content hash of the published text — telemetry that is not the text. */
  readonly hash: string;
}

export type WakeReason =
  | "delivered"
  | "absent"
  | "empty-read"
  | "sentinel-missing"
  | "sentinel-mismatch";

export interface WakeResult {
  /** What to inject. The bootstrap line ONLY when nothing was ever published. */
  readonly text: string;
  /** True when a bundle was read and its sentinel verified against its bytes. */
  readonly ok: boolean;
  readonly reason: WakeReason;
  /** Bytes of what is INJECTED — the preface included, when one was composed. */
  readonly bytes: number;
  /** The sentinel of the injected text: with a preface, the rewritten one. */
  readonly sentinel: string | null;
  /** The integrity reading of the STORED bundle, before any preface. */
  readonly reading: SentinelReading | null;
  /** The delivery-time line, or null when none was asked for or it could not
   *  be applied (a damaged bundle is never rewritten). */
  readonly preface: string | null;
}

/**
 * What the DELIVERING host knows and the stored bundle cannot: today's date.
 * Passing this object at all is the request for a delivery preface; passing
 * nothing returns the published bundle byte for byte, which is what every
 * non-delivering reader (the dashboard, a test, replay) wants.
 */
export interface WakeDelivery {
  /** Today's calendar date as the host reports it. Absent ⇒ no date is stated. */
  readonly date?: string;
}

export interface ClaimOccasion {
  /** The address the confirmation names. It may be stale; it is resolved. */
  readonly elementId: string;
  readonly source: ClaimSource;
  readonly direction: ClaimDirection;
  readonly tier?: UseTier;
  readonly day?: number;
  /** The session it came in (2026-10-11): written on the return a confirmation earns (`returns.session`). */
  readonly session?: string | null;
}

export type ClaimReason = FreezeReason | "unresolved" | "observer";

export interface ClaimOutcome {
  readonly frozen: boolean;
  readonly reason: ClaimReason;
  readonly resolvedId: string | null;
  readonly kind: Kind | null;
  readonly band: Band | null;
  /** Whether physics was asked to move anything. */
  readonly reinforced: boolean;
  readonly credit: CreditOutcome | null;
  /** Strength before and after the walk. Equal is the guarantee, not an aside. */
  readonly strengthBefore: number | null;
  readonly strengthAfter: number | null;
  /** The occasion's counter after this occasion — the measurement that survives
   *  the withheld movement (§14.2 G4). */
  readonly count: number;
}

export interface ChapterAsk {
  readonly asked: boolean;
  readonly verdict: AskVerdict;
  /** The ask text, or null when no ask is due. */
  readonly ask: string | null;
  readonly chapter: number;
}

export interface ChapterAppend {
  readonly episodeId: string | null;
  readonly chapter: number;
  readonly created: boolean;
  /** True when this append OPENED the chapter (and wrote its heading). A second
   *  append inside one chapter continues it — the live-append case (§13 G2). */
  readonly heading: boolean;
  readonly reason: "appended" | "observer" | "anonymous-session" | "gate-refused";
  /**
   * What happened to the markdown copy under `<store>/journal/` (F6). Null when
   * no chapter was written. A `failed` here is NEVER a failed append: the row is
   * canonical and landed before the copy was attempted.
   */
  readonly copy: JournalCopyOutcome | null;
  /** What happened to the chapter's summary memory (2026-10-15). Null when no chapter was written. */
  readonly summary: SummaryOutcome | null;
}

/**
 * THE CHAPTER'S SUMMARY, AS THE `chapter` CALL LEFT IT (2026-10-15):
 *   `written`   — the summary given became the chapter's summary memory;
 *   `rewritten` — it replaced the AUTOMATIC one a boundary had written (the
 *                 same row, revised: its id and links stay);
 *   `kept`      — the chapter already had a summary the session wrote, and a
 *                 summary is written once — the new text was not used;
 *   `refused`   — the gate turned the summary away (`reason`); the chapter
 *                 stands, and the boundary writes an automatic one;
 *   `absent`    — none was given; one already stands (`id`), or the boundary
 *                 writes an automatic one;
 *   `failed`    — the write threw; the chapter stands.
 */
export interface SummaryOutcome {
  readonly outcome: "written" | "rewritten" | "kept" | "refused" | "absent" | "failed";
  /** The summary memory standing for the chapter afterwards, when there is one. */
  readonly id: string | null;
  /** The chapter (1-based) it stands for. */
  readonly chapter: number;
  readonly reason?: string;
}

/**
 * Why a page write did not land. Every one of them is named to the caller.
 *
 * `version-moved` is the optimistic check (adversarial review M4): a caller that
 * passes the version it READ is told when somebody else has written since, and
 * is handed the current page so it can merge rather than revert. A caller that
 * passes nothing behaves exactly as before — it is a courtesy between writers,
 * not a lock, which is what keeps it inside the owner's "no safeguards up front".
 */
export type PageRefusal =
  | "empty"
  | "too-large"
  | "gate-refused"
  | "version-moved"
  | "no-page"
  | "page-appeared"
  | "forged-markers"
  | "no-such-version"
  // A short version added on its own (`addPageShort`, 2026-10-10): not
  // needed — the page is within its room — or not kept by its gates.
  | "short-not-needed"
  | "short-refused"
  // THE PAGE SPLIT (2026-10-23): a reflection's write with headings but no
  // "## Core", so nothing in its lane.
  | "lane-empty"
  // Sync: what a night wasn't shown of the page can't be told, so its page, which would drop it, isn't written.
  | "held-unknown"
  // A page past its room from a nightly door (the page writer, the
  // reflection), the first time in a night (2026-10-20, `PAGE_HELD_TO_ROOM`):
  // cut and sent again, it is written; sent again still past it, it is kept.
  | "past-room";

/**
 * The `ifVersion` a caller passes to mean "I read NO PAGE". A version is a
 * non-negative integer, so -1 cannot collide with one, and the two ends of the
 * check then speak the same vocabulary: `present: false` on a read carries this
 * number, and passing it back is the claim "nothing was there when I looked".
 */
export const NO_PAGE_VERSION = -1;

/** `pageBlock`'s third answer: there IS a page and this ceiling has no room for
 *  a word about it. Distinct from `null`, which means there is none. */
export const NO_ROOM = Symbol("self-page-no-room");

export interface PageRevision {
  readonly written: boolean;
  /** `created` / `revised` / `cleared` when it landed; the refusal's own name
   *  when it did not, with `observer` for a stood-down instrument. */
  readonly reason: "created" | "revised" | "cleared" | PageRefusal | "observer";
  readonly id: string | null;
  /** The version this write produced — 0 for a page written for the first time. */
  readonly version: number | null;
  readonly bytes: number;
  /** Which gate refused, when one did. Null on every other outcome. */
  readonly gate: { readonly gate: string; readonly reason: string } | null;
  /**
   * ACCEPTED, AND CHANGED ON THE WAY IN. The gate battery redacts before
   * anything is stored, and until the adversarial review nothing told the
   * writer: a page carrying an API key was accepted, stored redacted, and the
   * console printed "Wrote the page — 93 bytes". The owner who wrote a file from
   * his editor was not told the file had been altered, on the one row that is
   * then read aloud at the start of every session. Null when the stored text is
   * the text that was sent.
   */
  readonly redacted: { readonly gate: string; readonly bytesBefore: number } | null;
  /** On `version-moved` only: what is actually there now, so the caller can
   *  re-read and merge instead of guessing. */
  readonly current: { readonly version: number; readonly body: string } | null;
  /**
   * WRITTEN PAST ITS ROOM (2026-10-10): the room (`PAGE_ROOM_BYTES`) when the
   * page landed larger than it — kept whole, and on a day the wake cannot hold
   * it, sessions read its short version or its outline instead. Null when it
   * is within the room, or nothing was written. The caller says so, and asks
   * for a short version when none was kept.
   */
  readonly overRoom: number | null;
  /** What became of the short version sent with it; null when none was sent. */
  readonly short: PageShortOutcome | null;
  /** Sentences its writer wasn't shown, as they stay on this computer, and that are still on the page (sync). */
  readonly putBack?: number;
  /**
   * Its claims and how many a sent trace named (2026-10-20): `unmatched`, the
   * passages that named no sentence. Absent when no trace was sent or nothing
   * was written.
   */
  readonly traced?: { readonly claims: number; readonly cited: number; readonly unmatched: number };
  /**
   * THE PAGE SPLIT (2026-10-23, `self.PAGE_SPLIT`): sections this nightly
   * door's write changed or dropped outside its lane, taken from the page as
   * it stood instead, by heading. Absent when none was.
   */
  readonly laneKept?: readonly string[];
  /** Claims whose ids came forward from the page before, kept word for word (`page.ts#carryTrace`). Absent when none. */
  readonly carried?: number;
  /** What a nightly write set down (PG1, `self/set-down.ts`). Absent at the other doors, or when the record failed. */
  readonly setDown?: SetDownRecord;
}

/**
 * WHAT BECAME OF A SHORT VERSION (2026-10-10). `kept` — stored beside this
 * version of the page; `not-needed` — the page is within its room, so the
 * wake shows it whole and a short version would never be read; `too-large` —
 * past the room itself (`room`); `gate-refused` / `forged-markers` — the
 * page's own gates, applied to it. A short version that is not kept never
 * costs the page: the page is written either way.
 */
export interface PageShortOutcome {
  readonly kept: boolean;
  readonly reason: "kept" | "not-needed" | "too-large" | "gate-refused" | "forged-markers";
  /** Its bytes as stored, or as sent when it was not kept. */
  readonly bytes: number;
  /** The room it has to fit (`PAGE_ROOM_BYTES`). */
  readonly room: number;
  /** The gate's redaction, when it changed the short version on the way in. */
  readonly redacted: boolean;
}

/** Why a short version was not kept, in the words every door says it in. */
const SHORT_NOT_KEPT: Readonly<Record<Exclude<PageShortOutcome["reason"], "kept">, string>> = {
  "not-needed": "the page is within its room, so the wake shows it whole",
  "too-large": "it is past the room itself",
  "gate-refused": "the credential gate turned it away",
  "forged-markers": "it carries the wake's own markers (`<!-- counterparts:wake`)",
};

/**
 * WHAT A WRITE IS TOLD ABOUT ITS ROOM (2026-10-10), one sentence or two, the
 * same at every door — the self_page tool, the console, the reflection —
 * each passing its own way to add a short version (`howToAdd`). Null for a
 * page within its room with no short version sent. Pure.
 */
export function pageRoomNote(
  written: Pick<PageRevision, "written" | "bytes" | "overRoom" | "short">,
  room: number,
  howToAdd: string,
): string | null {
  const s = written.short;
  if (written.overRoom === null) {
    if (s === null || s.kept) return null;
    return `The short version was not kept: ${SHORT_NOT_KEPT[s.reason as Exclude<PageShortOutcome["reason"], "kept">]}.`;
  }
  const over = `The page is ${String(written.bytes)} bytes, past its ${String(room)}-byte room. It is kept whole`;
  if (s !== null && s.kept) {
    return `${over}, and on a day the wake has no room for it, sessions read the short version (${String(s.bytes)} bytes) instead, marked as such.`;
  }
  const outline = "on a day the wake has no room for it, sessions read only each section's heading and first sentence";
  if (s === null) return `${over}, but ${outline}. Add a short version under ${String(room)} bytes — the whole of it, condensed: ${howToAdd}.`;
  return `${over}, but the short version was not kept (${String(s.bytes)} bytes: ${SHORT_NOT_KEPT[s.reason as Exclude<PageShortOutcome["reason"], "kept">]}), so ${outline}. Send one under ${String(room)} bytes: ${howToAdd}.`;
}

/** The structural markers a page body may not carry (adversarial review m3). */
export const WAKE_MARKER = "<!-- counterparts:wake";

export interface PageWriteOptions {
  /** One line saying what changed, kept with the version this write produces. */
  readonly reason: string;
  /** Which DOOR this came through. Not claimable from outside the adapter. */
  readonly by: SelfPageAuthor;
  /** WHICH SESSION, when the door knows one. Null/absent is recorded as null —
   *  the log says "unknown", never a guess. */
  readonly session?: string | null;
  /**
   * The version the caller believes it is amending. When it does not match, the
   * write is refused as `version-moved` and the answer carries what is actually
   * there. Omit it and the write behaves exactly as it always has.
   */
  readonly ifVersion?: number;
  /** Keys of the sentences this write is made to take out ("remove it now"). */
  readonly takesOut?: ReadonlySet<string>;
  /** A part of the night is under way in the session that writes. */
  readonly inNight?: boolean;
  readonly day?: number;
  /**
   * The model writing the page, from host state (schema v7's `memories.model`;
   * the prior version keeps the model that wrote IT). The MCP door reads it off
   * the session registry record; the owner's console and a door with no named
   * model leave it out, and the row records NULL.
   */
  readonly model?: string;
  /**
   * A SHORT VERSION of this page, written with it (2026-10-10): kept only when
   * the page is past its room (`PAGE_ROOM_BYTES`) and the short version is
   * within it, after the same gates the page passes. The wake shows it on a
   * day the page does not fit whole, and only while this exact text stands.
   */
  readonly short?: string;
  /**
   * THE RUN'S END KEEPING A HELD PAGE (2026-10-20, `Self#keepHeldPage`): the
   * one write a nightly door makes past the room without being held. Core
   * only; no door passes it.
   */
  readonly keepPastRoom?: boolean;
  /** The body was made from the page as STORED (a cut, a restore), so nothing hidden is missing from it. Core only. */
  readonly fromStored?: boolean;
  /**
   * WHAT THE PAGE RESTS ON, per claim (2026-10-20, `page.ts#PAGE_META_TRACE`):
   * the whole page's ids and passages with theirs, matched against the text
   * as stored. Absent, the trace already there is kept only for the same text.
   */
  readonly trace?: TraceInput;
  /**
   * WHAT THIS WRITE SETS DOWN (PG1, 2026-11-09, `self/set-down.ts`): the
   * lines of the page as it stood the writer took out and kept nowhere else
   * on it, each with a short why. Read at the nightly doors only; checked
   * against the sentence diff, and a line gone that is not named is recorded
   * anyway.
   */
  readonly setDown?: readonly SetDownNamed[];
}

/** A stored trace sent again, by its sentences' keys (a restore, a held page kept). */
function inputOf(t: StoredTrace): TraceInput {
  return { cites: t.cites, claims: t.claims === null ? null : t.claims.map((c) => ({ of: c.of, cites: c.cites })) };
}

/** A page's room less what its writer isn't shown of it. Never under a quarter. */
const roomLess = (room: number, held: number): number => Math.max(Math.ceil(room / 4), room - held);

/** The nightly doors the room holds (2026-10-20, `PAGE_HELD_TO_ROOM`). */
export const PAGE_HELD_DOORS: readonly SelfPageAuthor[] = ["writer", "reflection"];

/**
 * WHAT "TONIGHT" MEANS TO THE HOLD (review of #541): the last twelve hours by
 * the wall clock, not the calendar date. Keyed on the date, a run that crossed
 * midnight held a door twice and the run's end missed a hold made before it.
 */
export const PAGE_HELD_NIGHT_MS = 12 * 60 * 60_000;

/**
 * HOW FAR BACK A BOUNDARY LOOKS FOR A HELD PAGE TO KEEP (review of #541):
 * longer than a night, because with no run end the next boundary may be the
 * next morning's — an evening launch whose session closed minutes after the
 * hold. The version guard keeps a late keep safe: nothing written since.
 */
export const PAGE_HELD_KEEP_MS = 48 * 60 * 60_000;

/**
 * HOW LONG A HELD PAGE IS LEFT TO ITS WRITER before a boundary with no run end
 * keeps it (review of #541): a night launched from a session, or a run killed
 * after the hold, never reaches `runNight`'s keep. A writer sends again within
 * a minute or two; thirty is well past that.
 */
export const PAGE_HELD_SETTLE_MS = 30 * 60_000;

/** The refusal rows a hold is looked for among — far past one night's count. */
const PAGE_HELD_SCAN = 1_000;

/**
 * WHAT A NIGHTLY WRITER IS TOLD WHEN ITS PAGE IS HELD (2026-10-20), the same at
 * both nightly doors. Pure.
 */
export function pastRoomWords(bytes: number, room: number): string {
  const over = String(bytes - room);
  return `The page is ${String(bytes)} bytes, ${over} over its ${String(room)}-byte room, so it was not written. Cut ${over} bytes or more and send the whole page again — cut, don't add a short version. Keep it thin: say less, merge, drop what no longer holds. Sent again still past the room, it is kept.`;
}

/** The held page a `past-room` refusal carries, read back off its row. */
interface HeldDraft {
  readonly by: SelfPageAuthor;
  readonly session: string | null;
  readonly date: string;
  readonly bytes: number;
  readonly room: number;
  readonly at: number;
  readonly body: string;
  readonly reason: string;
  readonly short?: string;
  readonly model?: string;
  /** What its claims rest on (2026-10-20), as keys and ids. */
  readonly trace?: StoredTrace;
  /** What it named as set down (PG1), so the run's end keeps the names with the page. */
  readonly setDown?: readonly SetDownNamed[];
  /** The refusal row's wall clock, when read off one. */
  readonly heldAt?: number;
}

function heldDraftOf(payload: string | null): HeldDraft | null {
  let p: Record<string, unknown>;
  try {
    p = JSON.parse(payload ?? "{}") as Record<string, unknown>;
  } catch {
    return null;
  }
  const held = p["held"] as Record<string, unknown> | undefined;
  if (p["reason"] !== "past-room" || held === undefined || held === null || typeof held["body"] !== "string") return null;
  const by = p["by"];
  if (by !== "writer" && by !== "reflection") return null;
  const trace = storedTraceOf({ [PAGE_META_TRACE]: held["trace"] }, held["body"]);
  return {
    by,
    session: typeof p["session"] === "string" ? p["session"] : null,
    date: typeof p["date"] === "string" ? p["date"] : "",
    bytes: Number(p["bytes"] ?? 0),
    room: Number(p["room"] ?? 0),
    at: typeof p["at"] === "number" ? p["at"] : NO_PAGE_VERSION,
    body: held["body"],
    reason: typeof held["reason"] === "string" ? held["reason"] : "",
    ...(typeof held["short"] === "string" ? { short: held["short"] } : {}),
    ...(typeof held["model"] === "string" ? { model: held["model"] } : {}),
    ...(trace === null ? {} : { trace }),
    ...(Array.isArray(held["setDown"]) ? { setDown: namedSetDowns(held["setDown"]) } : {}),
  };
}

/** A `setDown` list as sent or stored: entries with a line, the why as text ("" when none). Pure. */
export function namedSetDowns(raw: unknown): SetDownNamed[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((e) => {
    if (e === null || typeof e !== "object") return [];
    const line = (e as Record<string, unknown>)["line"];
    const why = (e as Record<string, unknown>)["why"];
    // PS1: a practice moved to a skill memory carries its words in `skill`.
    const skill = (e as Record<string, unknown>)["skill"];
    if (typeof line !== "string" || line.trim().length === 0) return [];
    return [{ line: line.trim(), why: typeof why === "string" ? why.trim() : "", ...(typeof skill === "string" && skill.trim().length > 0 ? { skill: skill.trim() } : {}), ...((e as Record<string, unknown>)["onRequest"] === true ? { onRequest: true } : {}) }];
  });
}

export interface PageVersion {
  readonly seq: number;
  /** The version its own write recorded (`SELF_PAGE_REVISED_EVENT`). */
  readonly wroteAs: number;
  readonly day: number;
  readonly body: string | null;
  readonly bytes: number | null;
  /** The reason the write that PRODUCED this body gave. Null when no durable
   *  row survives for it. */
  readonly reason: string | null;
  /** Which door produced it, same provenance. Null when unrecorded. */
  readonly by: string | null;
  /** What `store.revise` recorded: the reason the write that REPLACED it gave. */
  readonly replacedBy: string;
}

/** A text as the store will hold it — the UTF-8 round trip `store/prose.ts#bodyForStorage`
 *  makes — so a hash taken here is the hash of what lands. */
function storedAs(text: string): string {
  return new TextDecoder().decode(new TextEncoder().encode(text));
}

/** A fenced code block's opening or closing line, as `page.ts` reads one. */
const FENCE_LINE = /^\s{0,3}(?:```|~~~)/u;

/**
 * THE PAGE IN ITS OWN WORDS (review of #363): without its own "last revised"
 * lines (`stripRevisedLines`, counted in `stripped`), and without the frame
 * the wake prints around every rung — a top line, an end line, the one line
 * (`briefing.ts#isPageFrameLine`, counted in `framed`) — which a page copied
 * out of a wake carries. Outside code fences, and only the line: when it stood
 * between two blank lines, one of them goes with it. Applied where the page
 * and its short version are written and where the page is rendered, so a
 * stored page heals the next time it is written and never prints its frame
 * twice meanwhile. Pure.
 */
function ownWords(text: string): { body: string; stripped: number; framed: number } {
  const dated = stripRevisedLines(text);
  const lines = dated.body.split("\n");
  const out: string[] = [];
  let fenced = false;
  let framed = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (FENCE_LINE.test(line)) fenced = !fenced;
    if (fenced || !isPageFrameLine(line)) {
      out.push(line);
      continue;
    }
    framed += 1;
    const before = out[out.length - 1];
    if ((before === undefined || before.trim() === "") && (lines[i + 1] ?? "x").trim() === "") i += 1;
  }
  return framed === 0
    ? { ...dated, framed: 0 }
    : { body: out.join("\n").trim(), stripped: dated.stripped, framed };
}

/** Whole days between two `YYYY-MM-DD` dates, or null when either is unreadable. */
function daysBetween(from: string, to: string): number | null {
  // The SHAPE is checked, not only the parse: `Date.parse` accepts a great deal
  // that is not a date this store ever wrote, and a page dated by hand is
  // exactly the case this runs on.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return null;
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86_400_000);
}

const EVENT_RING = 500;
/** How many `self.page.revised` rows `pageVersions` reads, newest first. */
const PAGE_REVISION_ROWS = 5000;

export class Self {
  readonly store: Store;
  readonly tunables: SelfTunables;
  /** One predicate, one definition: the store's. Never re-derived here. */
  readonly observer: boolean;

  private readonly gate: EpisodeGate;
  private readonly onEvent: ((e: SelfEvent) => void) | undefined;
  private readonly onMemoryMinted: SelfOptions["onMemoryMinted"];
  private readonly onSummaryNamed: SelfOptions["onSummaryNamed"];
  private readonly retarget: SelfOptions["retarget"];
  private readonly now: () => number;
  private readonly zone: string | undefined;
  /** The story reserve is on (A, `SelfOptions.storyReserve`). */
  readonly storyReserveOn: boolean;
  private readonly ring: SelfEvent[] = [];
  /** Observer-only state that may never be deposited (observer-mode G3/G6). */
  private readonly volatileState = new Map<string, EpisodeState>();
  private readonly volatileCounts = new Map<string, number>();
  /** What a stale published bundle is read as (WS1, `onStaleWake`), or null. */
  private staleWake: (() => string | null) | null = null;

  constructor(opts: SelfOptions) {
    this.store = opts.store;
    this.tunables = withTunables(opts.tunables ?? {});
    this.observer = opts.store.observer;
    this.gate = opts.gate ?? NO_GATE;
    this.onEvent = opts.onEvent;
    this.onMemoryMinted = opts.onMemoryMinted;
    this.onSummaryNamed = opts.onSummaryNamed;
    this.retarget = opts.retarget;
    this.now = opts.now ?? (() => Date.now());
    this.zone = opts.zone;
    this.storyReserveOn = opts.storyReserve === true;
  }

  /**
   * WHAT A STALE BUNDLE IS READ AS (WS1): the root's fresh assembly
   * (`Counterpart#assembleWake`, relaxed, with the deny-list), installed by
   * the one object that holds what an assembly reads. Null from it, or none
   * installed, and the reader gets `minimalWake`.
   */
  onStaleWake(fn: (() => string | null) | null): void {
    this.staleWake = fn;
  }

  /**
   * THE PUBLISHED BUNDLE, AS A READER MAY HAVE IT (WS1, 2026-12-09) — the one
   * read of `BRIEFING_KEY` every reader goes through: `wake` (the dashboard's
   * views, a delivery that could not assemble) and the night's dream.
   *
   * A bundle composed before a memory was held or removed (`briefingStale`) is
   * never handed out: in its place, a fresh assembly with the deny-list
   * (`onStaleWake`); failing that, `minimalWake` — the frame and the page,
   * a whole bundle with its sentinel, never a blank and never the bootstrap
   * line. Absent or empty is returned as it is, so `wake` still tells those
   * apart. Writes nothing; a ring event says it was stale and what replaced it.
   */
  publishedText(): string | undefined {
    // THE STAMP FIRST, THEN THE BUNDLE (review of WS1): read the other way
    // round, a hold and its republish committing between the two reads would
    // pair the old words with the new stamp and serve them as current. This
    // way a republish in between only hands over the newer bundle.
    // One read of each (WS2): the bundle judged is the bundle served.
    const { stale, bundle: raw } = bundleAsRead(this.store);
    if (raw === undefined || raw.length === 0 || !stale) return raw;
    let fresh: string | null = null;
    try {
      fresh = this.staleWake?.() ?? null;
    } catch {
      fresh = null;
    }
    if (fresh !== null && fresh.length > 0) {
      this.emit("self.wake.stale", undefined, { served: "assembled", bytes: byteLength(fresh) });
      return fresh;
    }
    let minimal: string;
    let line = false;
    try {
      minimal = this.minimalWake(raw);
    } catch {
      // Not even the frame composed: one plain line that says why, never the
      // stale words and never the bootstrap line over a full store.
      minimal = bareWake(this.safeDay(), STALE_WAKE_LINE);
      line = true;
    }
    this.emit("self.wake.stale", undefined, { served: line ? "line" : "minimal", bytes: byteLength(minimal) });
    return minimal;
  }

  /** The lived day, or 0 when the store will not say (the last stand-in's sentinel only). */
  private safeDay(): number {
    try {
      return this.store.livedDay();
    } catch {
      return 0;
    }
  }

  /**
   * THE LEAST WAKE (WS1): the composition with every lane empty — the frame,
   * the page on the rung its room allows, the sentinel — under the published
   * room (`WakeShown.budget`, else the stale bundle's own size). What a reader
   * gets when a bundle is stale and nothing fresher can be assembled: it names
   * no memory, so it names no removed one. Reads only.
   */
  minimalWake(stale: string): string {
    const shown = wakeShown(this.store);
    const empty: Lanes = { identity: [], craft: [], threads: [], hints: [], horizon: [] };
    return this.composeLanes(empty, new Map(), new Map(), {
      day: this.store.livedDay(),
      budgetBytes: shown?.budget ?? byteLength(stale),
    }).text;
  }

  /**
   * THE ROOM DAY'S END IS HELD TO TONIGHT under the story reserve (A,
   * 2026-12-04, `stories.ts#STORY_RESERVE`), or null while it is off. Read off
   * the page as it stands: "## Core" against its size when the reserve first
   * acted (written once, here, on a store not in observer mode). Never throws.
   */
  storyReserve(): { room: number; held: number; base: number; core: number; full: number; entered: string[]; first: boolean } | null {
    // Nothing held with the split off (the reflection does not own Core) or on a
    // page with no Core yet: a base of 0 would hold the room for good (review of #946).
    if (!this.storyReserveOn || !SELF_TUNABLES.PAGE_SPLIT) return null;
    const full = this.tunables.PAGE_ROOM_BYTES;
    try {
      const body = this.page()?.body ?? null;
      const core = coreBytes(body);
      if (body === null || core === 0) return null;
      const today = this.calendarToday();
      const raw = this.store.getMeta(STORY_RESERVE_BASE_KEY);
      const stored = raw === undefined || raw.trim().length === 0 || !Number.isFinite(Number(raw)) ? null : Number(raw);
      // THE BASE TAKEN AGAIN (review of #946): none yet, or none read while on for
      // more than a week (the key off: Core changed unwatched) — a fresh base, and
      // day's end hears where to cut first; or Core below it (cut since), which
      // takes the base down so its regrowth counts, and cuts nothing new. The
      // owner's and a session's Core edits move the base with them
      // (`moveStoryBase`), so they neither spend the reserve nor refund it.
      const baseOn = this.store.getMeta(STORY_RESERVE_BASE_ON_KEY);
      const lastOn = this.store.getMeta(STORY_RESERVE_LAST_ON_KEY);
      const acted = [baseOn, lastOn].filter((d): d is string => d !== undefined && d.length > 0).sort().pop();
      const since = acted === undefined ? null : calendarDaysBetween(acted, today);
      const fresh = stored === null || since === null || since > STORY_RESERVE_STALE_DAYS;
      const dip = !fresh && stored !== null && stored > core;
      let base = stored ?? core;
      if (fresh || dip) {
        base = core;
        if (!this.observer) {
          this.store.setMeta(STORY_RESERVE_BASE_KEY, String(core));
          this.store.setMeta(STORY_RESERVE_BASE_LINES_KEY, JSON.stringify(coreClaims(body).map(claimKey)));
          if (fresh) this.store.setMeta(STORY_RESERVE_BASE_ON_KEY, today);
        }
      }
      // Read while on: the base is watched today (so a quiet week with the key on is not a stale one).
      if (!this.observer && lastOn !== today) this.store.setMeta(STORY_RESERVE_LAST_ON_KEY, today);
      const first = fresh || baseOn === today;
      const r = storyReserveRoom(full, base, core, STORY_RESERVE.BYTES);
      // WHAT ENTERED THE RESERVE: Core's sentences not in Core when the base was
      // taken, word for word, while Core stands past it — for the read that
      // classifies them by kind (lineage.py). None while Core is not past it.
      let entered: string[] = [];
      const linesRaw = this.store.getMeta(STORY_RESERVE_BASE_LINES_KEY);
      if (core > base && linesRaw !== undefined) {
        const was = new Set((JSON.parse(linesRaw) as unknown[]).filter((x): x is string => typeof x === "string"));
        entered = coreClaims(body).filter((t) => !was.has(claimKey(t))).slice(0, STORY_RESERVE_ENTERED_MAX);
      }
      return { room: r.room, held: r.held, base, core, full, entered, first };
    } catch {
      return null;
    }
  }

  /**
   * THE BASE MOVED WITH THE OWNER'S CORE EDIT (review of #946): what the owner
   * adds or takes out of Core is theirs, not a story the reserve paid for. Not a
   * session's: each session line would raise the base, hold the whole reserve
   * again, and squeeze day's end night after night (the ratchet), and a night
   * child calling self_page directly is labelled a session too. So the base moves by the edit's bytes and its new lines join the
   * base's — the reserve is neither spent nor refunded by it, and day's end is
   * not squeezed again for stories already in. Runs whether the key is on or
   * off, but only on a base that exists, so a store that never had the reserve
   * on is not written. A base it cannot move is let go, and taken fresh.
   */
  private moveStoryBase(before: string | null, after: string): void {
    try {
      if (this.observer) return;
      const raw = this.store.getMeta(STORY_RESERVE_BASE_KEY);
      if (raw === undefined) return;
      const was = coreClaims(before).map(claimKey);
      const now = coreClaims(after).map(claimKey);
      if (was.join("\n") === now.join("\n")) return;
      const base = Number(raw);
      const linesRaw = this.store.getMeta(STORY_RESERVE_BASE_LINES_KEY);
      if (!Number.isFinite(base) || linesRaw === undefined) {
        for (const k of [STORY_RESERVE_BASE_KEY, STORY_RESERVE_BASE_LINES_KEY, STORY_RESERVE_BASE_ON_KEY]) this.store.updateMeta(k, () => null);
        return;
      }
      const lines = (JSON.parse(linesRaw) as unknown[]).filter((x): x is string => typeof x === "string");
      const inBase = new Set(lines);
      const had = new Set(was);
      const added = now.filter((k) => !had.has(k) && !inBase.has(k));
      // What the stories took before the edit, kept in proportion to the bytes
      // of the entered lines that still stand: a story they delete gives its
      // room back, a line they add takes none.
      const grew = coreBytes(before) - base;
      let taken = grew;
      if (grew > 0) {
        const still = new Set(now);
        const entered = coreClaims(before).filter((t) => !inBase.has(claimKey(t)));
        const all = entered.reduce((n, t) => n + byteLength(t), 0);
        const standing = entered.filter((t) => still.has(claimKey(t))).reduce((n, t) => n + byteLength(t), 0);
        taken = all === 0 ? grew : Math.round((grew * standing) / all);
      }
      this.store.setMeta(STORY_RESERVE_BASE_KEY, String(Math.max(0, coreBytes(after) - taken)));
      if (added.length > 0) this.store.setMeta(STORY_RESERVE_BASE_LINES_KEY, JSON.stringify([...lines, ...added]));
    } catch {
      /* a base not moved is taken down when Core stands below it, or fresh after a week unread */
    }
  }

  /**
   * TODAY, AS THE PERSON LIVES IT — the calendar date in the local zone, read off
   * the store's own provenance clock (`core/time.ts`). The ask cap and the page
   * writer's schedule read THIS. Every PROVENANCE date (`revisedOn`,
   * `learnedOn`, a clearing's `on`) reads `store.today()`, which was UTC until
   * 2026-09-25 and is now the same local day in the store's zone — so the two
   * agree unless a caller pinned `zone` apart from the store's.
   */
  calendarToday(): string {
    return calendarDate(this.store.now(), this.dayZone());
  }

  /** The zone this `Self` names days in: its own when pinned, else the store's. */
  private dayZone(): string {
    return this.zone ?? this.store.zone();
  }

  // ── the briefing ─────────────────────────────────────────────────────────

  /**
   * Compose without publishing. Pure with respect to durable state: it reads,
   * ranks and composes, and writes nothing. Exposed because "render and publish
   * are separate steps" is only a real property if the render is separately
   * callable — a private half is a promise, not a seam.
   */
  build(req: BoundaryRequest): BriefingResult {
    return this.buildWithLanes(req).briefing;
  }

  /** `build`, and the ranked lanes it composed from — what the publish keeps
   *  of the stateful lanes (`WAKE_SHOWN_KEY`). */
  private buildWithLanes(req: BoundaryRequest): { briefing: BriefingResult; lanes: Lanes } {
    const all = scanActive(this.store, req.day);
    // `omit` (see the field): the owner's wake passes none and this is a no-op;
    // a composition bound for a model call outside this machine passes one.
    const kept = req.omit === undefined ? all : all.filter((s) => !req.omit?.(s));
    // ON THE RAISE SCHEDULE (the putty, 2026-11-13), as `assemble` reads it: an
    // open thread waiting its next step, or parked, is no line of the bundle.
    const heldOf = (s: Scanned): "waiting" | "parked" | null =>
      req.laneHeld === undefined || req.omit !== undefined || !s.unresolved || s.band === "identity" || s.reconsidering === true || (s.doc.eventDate !== undefined && s.doc.eventDate.trim() !== "") ? null : req.laneHeld(s.id);
    const held = new Map(kept.map((s) => [s.id, heldOf(s)] as const));
    const settledNow = req.laneHeld === undefined ? new Set<string>() : settledOver(this.store);
    const scanned = kept.filter((s) => held.get(s.id) === null || held.get(s.id) === undefined);
    // A PLAIN REMINDER DUE THE DAY THE WAKE IS READ LEADS THE LANE (2026-10-10),
    // the rest in the order supplied: the lane trims from its end, and its
    // head is what no lane below it may take (`briefing.ts#arrivingHead`).
    // "Coming up" = today (`COMING_UP_TODAY_ONLY`, 2026-10-16): the rest counted.
    const coming = this.comingUp(req.horizon, req.horizonMore, req.horizonMoreItems, req.at);
    const supplied: Ranked[] = coming.listed.map((h) => this.horizonRank(h, req.day));
    // Then, at session start, the ones due within the next few days
    // (`HorizonItem.near`, 2026-10-12): first claim on its room.
    const horizon: Ranked[] = [
      ...supplied.filter((r) => r.due === true),
      ...supplied.filter((r) => r.due !== true && r.near === true),
      ...supplied.filter((r) => r.due !== true && r.near !== true),
    ];
    // Which open threads are still carried (2026-10-22, `openCarry`), and
    // how many are parked — counted on "Still open"'s tail (P2, 2026-10-28).
    const carry = openCarry(this.store, req.day, this.tunables.OPEN_CARRY_DAYS, this.tunables.OPEN_CARRY_GLIMPSE_TOUCH);
    const ranked = rankLanes(scanned, horizon, this.tunables, {
        carry,
        settledOver: settledOver(this.store),
        newer: (id, doc) => withNewer(this.store, id, doc),
        // "Still open"'s unsettled ones rank after the rest (2026-10-18): one
        // read of the pairs, for the open candidates only.
        unsettled: unsettledAmong(this.store, scanned.filter((s) => s.unresolved || s.reconsidering === true).map((s) => s.id)),
        waiting: waitingIds(this.store, req.day),
        coveredByPage: this.pageCovers(scanned),
        noPage: this.page() === null,
        youngFill: req.omit === undefined,
        workAtDelivery: this.tunables.CRAFT_AT_DELIVERY,
        craftSince: craftSince(this.store),
        ...(coming.more.length === 0 || req.omit !== undefined ? {} : { horizonMore: coming.more }),
        ...(coming.later.length === 0 ? {} : { later: coming.later }),
      });
    // What the carry already parks is counted there, not twice.
    const restingIds = kept.filter((s) => held.get(s.id) === "waiting" && !settledNow.has(s.id) && !carry.notCarried.has(s.id)).map((s) => s.id);
    const backedOff = kept.filter((s) => held.get(s.id) === "parked" && !settledNow.has(s.id) && !carry.notCarried.has(s.id)).length;
    const parkedAll = (req.omit === undefined ? carry.notCarried.size : 0) + backedOff;
    const lanes: Lanes = {
      ...(parkedAll > 0 ? { parked: parkedAll } : {}),
      ...ranked,
      // Waiting its next step: counted with the lane's more; alone, its line says none is due today (as `assemble`).
      ...(restingIds.length > 0 ? { resting: restingIds, overflow: { ...(ranked.overflow ?? { identity: [], craft: [], hints: [], threads: [], horizon: [] }), threads: [...(ranked.overflow?.threads ?? []), ...restingIds] } } : {}),
      ...(coming.later.length === 0 || req.omit !== undefined ? {} : { later: coming.later }),
      ...(coming.overdue.length === 0 || req.omit !== undefined ? {} : { overdue: coming.overdue }),
    };
    const docs = new Map<string, ProseDoc>();
    // Provenance rides along from the SAME scan the docs came from: the render
    // dates a migrated element as an upper bound, and a second row read per
    // element to learn that would be a scan the boundary already paid for.
    const sources = new Map<string, string | null>();
    for (const s of scanned) {
      docs.set(s.id, s.doc);
      sources.set(s.id, s.source);
    }
    return { briefing: this.composeLanes(lanes, docs, sources, req), lanes };
  }

  /**
   * "STILL OPEN"'S CANDIDATES, as the wake assembled at session start reads
   * them (2026-10-10; lifted out 2026-10-25 so the `still open` handle reads
   * the same): the open threads still carried (`openCarry`, 2026-10-22) and
   * the core memories being reconsidered, each read once (`scanOne`). Reads
   * only.
   */
  private openScanned(day: number): { open: Scanned[]; carry: OpenCarry; flagged: Set<string> } {
    const flagged = reconsideringIds(this.store);
    // Only the threads still carried (2026-10-22, `openCarry`): one nobody
    // touched in `OPEN_CARRY_DAYS` is in no lane here, as at the turn-end.
    const carry = openCarry(this.store, day, this.tunables.OPEN_CARRY_DAYS, this.tunables.OPEN_CARRY_GLIMPSE_TOUCH);
    const openIds = [...new Set([...this.store.openThreadIds().filter((id) => !carry.notCarried.has(id)), ...flagged])];
    const open: Scanned[] = [];
    for (const id of openIds) {
      const s = scanOne(this.store, id, day);
      if (s === null) continue;
      if (s.band === "identity" && flagged.has(id)) open.push({ ...s, reconsidering: true });
      else if (s.unresolved && s.band !== "identity") open.push(s);
    }
    return { open, carry, flagged };
  }

  /**
   * EVERYTHING "STILL OPEN" CARRIES, IN ITS ORDER (2026-10-25, the O1
   * builder; roadmap 10-25, lightly held): what the `still open` recall
   * handle lists. The same candidates the wake assembled at session start
   * reads (`openScanned`: the carry rule, the core memories being
   * reconsidered) and the same ranking (`rankLanes`, with what is settled
   * over left out and the unsettled ones after) — the lane's listed items,
   * then what its tail counts, in one list. One difference, said: no
   * horizon is passed, so an open thread with a date, which the wake lists
   * under "Coming up" instead, is here too, where the ranking puts it. Reads
   * only: no stamp, no return, no seen set — being listed is not a touch
   * (`openCarry`), so the handle cannot keep a thread carried.
   *
   * THEN THE PARKED (P2, 2026-10-28): every open thread the carry leaves out,
   * listed after the carried ones and marked `parked` — not closed, findable
   * here as well as by what it is about. `parked` counts them.
   *
   * `reader` (O2, 2026-10-26): the folder asking, as the wake assembled there
   * reads it — its threads first, the personal ones after, another folder's
   * work neither listed nor counted as parked. Absent: every thread.
   */
  stillOpen(day: number, reader?: ThreadReader, ownerParked?: ReadonlySet<string>): { items: StillOpenItem[]; parked: number } {
    const { open, carry } = this.openScanned(day);
    const settled = settledOver(this.store);
    const place = reader === undefined ? undefined : this.threadPlaceFor(reader);
    const lanes = rankLanes(open, [], this.tunables, {
      carry,
      settledOver: settled,
      newer: (id, doc) => withNewer(this.store, id, doc),
      unsettled: unsettledAmong(this.store, open.map((s) => s.id)),
      waiting: waitingIds(this.store, day),
      ...(place === undefined ? {} : { threadPlace: place }),
    });
    const byId = new Map(open.map((s) => [s.id, s] as const));
    const item = (s: Scanned, parked: boolean): StillOpenItem => {
      const first = s.doc.body.split("\n").find((l) => l.trim().length > 0) ?? "";
      const whole = flatten((s.doc.title ?? "").trim() || first);
      const title = whole.length <= STILL_OPEN_TITLE_CHARS ? whole : `${whole.slice(0, STILL_OPEN_TITLE_CHARS - 1).trimEnd()}…`;
      const touched = carry.touched.get(s.id) ?? Math.max(s.doc.bornDay, s.physics.lastUsedDay);
      const settles = s.unresolved ? settlesWhenOf(s.doc.meta) : null;
      return {
        id: s.id,
        title,
        livedDaysSinceTouched: Math.max(0, day - touched),
        ...(s.reconsidering === true ? { reconsidering: true } : {}),
        ...(s.doc.eventDate === undefined ? {} : { date: s.doc.eventDate }),
        ...(settles === null ? {} : { settlesWhen: settles }),
        ...(parked ? { parked: true } : {}),
      };
    };
    const out: StillOpenItem[] = [];
    // PARKED BY THE OWNER'S BACKOFF (SO1 step 4, `owner-waits.ts#ownerParked`):
    // an `asked` item raised at every step unanswered leaves the carried list
    // for the parked one, as an item the carry parks does.
    const backedOff: Scanned[] = [];
    for (const id of [...lanes.threads.map((r) => r.id), ...(lanes.overflow?.threads ?? [])]) {
      const s = byId.get(id);
      if (s === undefined) continue;
      if (ownerParked?.has(id) === true) backedOff.push(s);
      else out.push(item(s, false));
    }
    // THE PARKED, AFTER THE CARRIED (P2, 2026-10-28): listed and marked, the
    // most recently touched first; another folder's work is not this
    // reader's (O2), as the wake's count reads them (`parkedOf`).
    const parked = [...backedOff, ...this.parkedOf(carry, day, place)];
    for (const s of parked) out.push(item(s, true));
    return { items: out, parked: parked.length };
  }

  /**
   * "COMING UP"'S DATED ITEMS, FOR THE `still open` HANDLE (WK1, 2026-10-30):
   * what the wake's "Coming up" lists or counts — the overdue first, the
   * longest past their date first, then the rest by date — each by title and
   * date, so the lane's count line can name a door that lists them by title
   * instead of five bare ids. `items` is the caller's horizon for the day
   * (`core/briefing.ts#horizonFor`); `today` is that day. What a later
   * memory settled over, and an identity element, are left out as the lane
   * leaves them. Reads only; never throws (an item that will not read is
   * left out).
   */
  comingUpList(items: readonly HorizonItem[], today: string, day: number): ComingUpItem[] {
    const settled = settledOver(this.store);
    const out: (ComingUpItem & { readonly sortKey: string })[] = [];
    const seen = new Set<string>();
    for (const h of items) {
      if (seen.has(h.id) || settled.has(h.id)) continue;
      seen.add(h.id);
      try {
        const s = scanOne(this.store, h.id, day);
        if (s === null || s.band === "identity") continue;
        const first = s.doc.body.split("\n").find((l) => l.trim().length > 0) ?? "";
        const whole = flatten((s.doc.title ?? "").trim() || first);
        const title = whole.length <= STILL_OPEN_TITLE_CHARS ? whole : `${whole.slice(0, STILL_OPEN_TITLE_CHARS - 1).trimEnd()}…`;
        const due = h.due?.trim() ?? "";
        const late = h.today !== true && h.plainDue !== true && (h.past === true || (isDay(due) && due < today));
        // Only what someone owes is overdue (`prospective#owedOf`, 2026-11-18), as the wake and the `coming up` door say it; the rest passed.
        const overdue = late && owedOf({ status: this.store.row(h.id)?.status ?? null, meta: s.doc.meta }, h.every !== undefined);
        const passed = late && !overdue;
        out.push({
          id: h.id,
          title,
          ...(due === "" ? {} : { due }),
          ...(h.every === undefined ? {} : { every: h.every }),
          ...(overdue ? { overdue: true as const } : {}),
          ...(passed ? { passed: true as const } : {}),
          // Overdue by the day it became overdue: a range by its last day (2026-11-16). Then what passed, the same way; then the rest.
          sortKey: `${overdue ? "0" : passed ? "1" : "2"}${due === "" ? "9999-99-99" : late ? (daySpan(due)?.last ?? due) : due}${h.id}`,
        });
      } catch {
        /* an item that will not read is left out */
      }
    }
    out.sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0));
    return out.map(({ sortKey: _k, ...rest }) => rest);
  }

  /**
   * THE PARKED OPEN THREADS FOR ONE READER (P2, 2026-10-28): what the carry
   * leaves out (`openCarry`'s `notCarried`), less another folder's work when
   * a reader's place is given (O2), the most recently touched first, then by
   * id. One row read each; reads only.
   */
  private parkedOf(carry: OpenCarry, day: number, place?: (s: Scanned) => "here" | "personal" | "out"): Scanned[] {
    const ids = [...carry.notCarried.entries()].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([id]) => id);
    const out: Scanned[] = [];
    for (const id of ids) {
      const s = scanOne(this.store, id, day);
      if (s === null || !s.unresolved) continue;
      if (place !== undefined && place(s) === "out") continue;
      out.push(s);
    }
    return out;
  }

  /**
   * "STILL OPEN"'S PLACE FOR ONE READER (O2, 2026-10-26): `work.ts#threadPlace`
   * with the reader's folders and the rule "Work here" reads (craft travels
   * under `PROJECTS_TRAVEL`, since `craftSince`). Reads only.
   */
  private threadPlaceFor(reader: ThreadReader): (s: Scanned) => "here" | "personal" | "out" {
    const folders = new Set(reader.folders.map(projectFolder).filter((f) => f.length > 0));
    const rule = { craftTravels: this.tunables.PROJECTS_TRAVEL, craftSince: craftSince(this.store) };
    return (s) =>
      threadPlace(
        {
          about: s.about ?? null,
          kind: s.kind,
          originScope: s.originScope ?? null,
          journal: typeof s.doc.meta["episodeId"] === "string",
          bornDay: craftBornDay(s.doc.meta, s.doc.bornDay),
        },
        folders,
        rule,
      );
  }

  /**
   * THE WAKE, ASSEMBLED AT SESSION START (2026-10-10), from reads only: no
   * scan of the store, no model, no embedding, and no write — not even the
   * rotation's stamps or Nearby's showing, which stay the turn-end's (self
   * CONTRACT §5 G1). What it reads:
   *
   *   - "Still open": the open memories (`Store#openThreadIds`), each read
   *     once and ranked as the turn-end ranks them (`rankLanes`);
   *   - "Arriving:": the caller's horizon, asked for the session's own date;
   *   - the Yesterday line: the caller's, for the session's own date;
   *   - the self page: read fresh, on the rung its room allows (`pageBlock`);
   *   - "Who I am" (without a page), craft and "Nearby": the ids the
   *     published bundle showed, in its order (`WAKE_SHOWN_KEY`), less any
   *     that has since gone, become open, arriving or settled over, or — a
   *     hint — that the page now covers;
   *   - the room: the published one, so the delivery's rooms are what the
   *     turn-end sized them to.
   *
   * Then the SAME composition as the turn-end's (`composeLanes`: `render`,
   * `ROOM_ORDER`, the page's ladder), so a session start keeps every rule
   * the published bundle keeps. Null when there is nothing to assemble from
   * — no record (a bundle an older build published), another ceiling — and
   * the caller then delivers the published bundle as it is.
   */
  assemble(req: AssembleRequest): BriefingResult | null {
    const shown = wakeShown(this.store);
    if (shown === null || shown.hash !== req.publishedHash || shown.ceiling === null || shown.ceiling !== req.ceilingBytes) return null;
    const day = req.day;
    const settled = settledOver(this.store);
    const docs = new Map<string, ProseDoc>();
    const sources = new Map<string, string | null>();
    const note = (s: Scanned): Scanned => {
      docs.set(s.id, s.doc);
      sources.set(s.id, s.source);
      return s;
    };
    const bandOf = (id: string): string | null => {
      try {
        return this.store.row(id)?.band ?? null;
      } catch {
        return null;
      }
    };
    // Arriving, as the turn-end ranks it: a due-day plain reminder first, an
    // identity element left to its own lane.
    const coming = this.comingUp(req.horizon, req.horizonMore, req.horizonMoreItems, req.at);
    const supplied = coming.listed.filter((h) => bandOf(h.id) !== "identity").map((h) => this.horizonRank(h, day));
    // Then, at session start, the ones due within the next few days
    // (`HorizonItem.near`, 2026-10-12): first claim on its room.
    const horizon: Ranked[] = [
      ...supplied.filter((r) => r.due === true),
      ...supplied.filter((r) => r.due !== true && r.near === true),
      ...supplied.filter((r) => r.due !== true && r.near !== true),
    ];
    // Still open, from the open memories — and the core memories being
    // reconsidered, which wait on a decision (2026-10-11).
    const { open: openRead, carry, flagged } = this.openScanned(day);
    const place = req.reader === undefined ? undefined : this.threadPlaceFor(req.reader);
    // ON THE RAISE SCHEDULE (the putty, 2026-11-13): a thread raised and not yet
    // due again is counted with the lane's more, one raised to the end with its
    // parked; neither is a line. Another folder's work is neither, as below.
    const heldOf = (s: Scanned): "waiting" | "parked" | null =>
      req.laneHeld === undefined || s.reconsidering === true || (s.doc.eventDate !== undefined && s.doc.eventDate.trim() !== "") ? null : req.laneHeld(s.id);
    const held = new Map(openRead.map((s) => [s.id, heldOf(s)] as const));
    const counted = (s: Scanned): boolean => !settled.has(s.id) && (place === undefined || place(s) !== "out");
    const resting = openRead.filter((s) => held.get(s.id) === "waiting" && counted(s)).map((s) => s.id);
    const backedOff = openRead.filter((s) => held.get(s.id) === "parked" && counted(s)).length;
    const open = openRead.filter((s) => held.get(s.id) === null).map(note);
    // How many are parked for this reader (P2, 2026-10-28): its tail says so.
    const parked = (carry.notCarried.size === 0 ? 0 : this.parkedOf(carry, day, place).length) + backedOff;
    const fresh = rankLanes(open, horizon, this.tunables, {
      carry,
      settledOver: settled,
      newer: (id, doc) => withNewer(this.store, id, doc),
      unsettled: unsettledAmong(this.store, open.map((s) => s.id)),
      waiting: waitingIds(this.store, day),
      workAtDelivery: this.tunables.CRAFT_AT_DELIVERY,
      craftSince: craftSince(this.store),
      ...(place === undefined ? {} : { threadPlace: place }),
      ...(coming.more.length === 0 ? {} : { horizonMore: coming.more }),
      ...(coming.later.length === 0 ? {} : { later: coming.later }),
    });
    // The stateful lanes, as the published bundle showed them.
    // Every open memory, carried or not (2026-10-22): one not carried is in no lane.
    const opened = new Set([...this.store.openThreadIds(), ...flagged]);
    // A later date counted under "Coming up" (2026-10-16) is no other lane's either.
    const arriving = new Set([...fresh.horizon.map((r) => r.id), ...coming.later]);
    const carried = (ids: readonly string[], lane: "identity" | "craft" | "hints"): Scanned[] => {
      const out: Scanned[] = [];
      for (const id of ids) {
        if (lane !== "identity" && (opened.has(id) || arriving.has(id) || settled.has(id))) continue;
        if (lane === "identity" && flagged.has(id)) continue;
        const s = scanOne(this.store, id, day);
        if (s === null || s.doc.body.trim().length === 0) continue;
        if ((lane === "identity") !== (s.band === "identity")) continue;
        // Revised since the bundle was made, or chosen by an older build: the lane's own rule again.
        if (lane === "hints" && hintWithheld(withNewer(this.store, s.id, s.doc), this.tunables)) continue;
        out.push(s);
      }
      return out;
    };
    // "Nearby" as the turn-end CHOSE it — what it listed, then what its trim
    // popped (2026-10-12) — so this composition lists or counts them in its
    // own room rather than leaving the popped ones without a word.
    // A bundle published while the lane was in the wake still names its
    // hints: not carried once a page holds the wake and `HINTS_IN_WAKE` is off
    // (WK1, 2026-10-30).
    const keptOut = req.hintKeptOut;
    const hintIds = this.tunables.HINTS_IN_WAKE || this.page() === null ? [...shown.hints, ...shown.more.hints] : [];
    const hintsScanned = carried(keptOut === undefined ? hintIds : hintIds.filter((id) => !keptOut(id)), "hints");
    const covered = hintsScanned.length === 0 ? new Set<string>() : this.pageCovers(hintsScanned);
    const lanes: Lanes = {
      identity: carried(shown.identity, "identity").map((s) => rankedAs(note(s), "identity")),
      // A bundle published before the craft lane left the wake (2026-10-16)
      // still names its craft: not carried while `CRAFT_IN_WAKE` is off.
      craft: this.tunables.CRAFT_IN_WAKE ? carried(shown.craft, "craft").map((s) => rankedAs(note(s), "craft")) : [],
      hints: hintsScanned.filter((s) => !covered.has(s.id)).map((s) => asFilled(rankedAs(note(s), "hints"), shown)),
      threads: fresh.threads,
      horizon: fresh.horizon,
      overflow: {
        identity: [...shown.more.identity],
        craft: this.tunables.CRAFT_IN_WAKE ? [...shown.more.craft] : [],
        hints: [],
        // Waiting its next step: counted with the lane's more; alone, its line says none is due today.
        threads: [...(fresh.overflow?.threads ?? []), ...resting],
        horizon: fresh.overflow?.horizon ?? [],
      },
      ...(coming.later.length === 0 ? {} : { later: coming.later }),
      ...(coming.overdue.length === 0 ? {} : { overdue: coming.overdue }),
      ...(parked === 0 ? {} : { parked }),
      ...(resting.length === 0 ? {} : { resting }),
    };
    return this.composeLanes(lanes, docs, sources, {
      day,
      ...(req.at === undefined ? {} : { at: req.at }),
      budgetBytes: shown.budget,
      ...(req.horizon === undefined ? {} : { horizon: req.horizon }),
      ...(req.horizonMoreItems === undefined ? {} : { horizonMoreItems: req.horizonMoreItems }),
      ...(req.yesterday === undefined ? {} : { yesterday: req.yesterday }),
      ...(req.yesterdayShorter === undefined ? {} : { yesterdayShorter: req.yesterdayShorter }),
      ...(req.todaySoFarSummaries === undefined ? {} : { todaySoFarSummaries: req.todaySoFarSummaries }),
      ...(req.elsewhere === undefined ? {} : { elsewhere: req.elsewhere }),
      ...(req.elsewhereShorter === undefined ? {} : { elsewhereShorter: req.elsewhereShorter }),
      ...(shown.lend > 0 ? { lendBytes: shown.lend } : {}),
      ...(shown.handoffLend > 0 ? { handoffLendBytes: shown.handoffLend } : {}),
      ...(shown.handoffKeep > 0 ? { handoffKeepBytes: shown.handoffKeep } : {}),
    });
  }

  /**
   * THE WAKE'S SHAPE, THE "WHO AM I?" SECTION (WK2, 2026-10-30): the page on the
   * first rung of its ladder that fits `room`, which is everything the wake has
   * past its frame, since the page has first claim on the room. The ladder stays
   * as a safety net and past-its-room-the-short-first does not apply
   * (`PAGE_SHORT_PAST_ROOM` is the old road's). The other sections take what's
   * left, so no reserve can step the page down.
   *
   * With no page yet, what a wake has of its memories: "Who I am" as the published
   * bundle showed it and "Might be relevant" (WK1's one exception, for a store
   * whose page does not hold the wake yet), composed by the same `render`, within
   * `room`. Reads only. `skip`: a hint that is another section's. The text carries
   * its blank line; empty when there is nothing to say.
   */
  shapedSelf(
    room: number,
    opts: { readonly at: string; readonly day: number; readonly keptOut?: (id: string) => boolean; readonly skip?: ReadonlySet<string> },
  ): { text: string; rung: PageRung | null; ids: readonly string[]; lined: readonly string[]; elements: number } {
    const none = { text: "", rung: null, ids: [], lined: [], elements: 0 };
    if (this.page() !== null) {
      let below: PageRung | undefined;
      for (;;) {
        const { block } = this.pageBlock(room + PAGE_FLOOR_RESERVE_BYTES, 0, below, false);
        if (block === null || block === NO_ROOM) return none;
        const lines = [FRAMING.identity, ...(block.top === null ? [] : [block.top]), block.text, ...(block.dateline === null ? [] : [block.dateline]), ...(block.end === null ? [] : [block.end])];
        const text = `${lines.join("\n")}\n\n`;
        if (byteLength(text) <= room) return { text, rung: block.rung, ids: [], lined: [], elements: 0 };
        below = block.rung;
      }
    }
    const shown = wakeShown(this.store);
    const day = opts.day;
    const docs = new Map<string, ProseDoc>();
    const sources = new Map<string, string | null>();
    const settled = settledOver(this.store);
    const { flagged } = this.openScanned(day);
    const opened = new Set([...this.store.openThreadIds(), ...flagged]);
    const read = (ids: readonly string[], lane: "identity" | "hints"): Scanned[] => {
      const out: Scanned[] = [];
      for (const id of ids) {
        if (lane === "hints" && (opened.has(id) || settled.has(id) || opts.skip?.has(id) === true || opts.keptOut?.(id) === true)) continue;
        if (lane === "identity" && flagged.has(id)) continue;
        const s = scanOne(this.store, id, day);
        if (s === null || s.doc.body.trim().length === 0 || (lane === "identity") !== (s.band === "identity")) continue;
        if (lane === "hints" && hintWithheld(withNewer(this.store, s.id, s.doc), this.tunables)) continue;
        docs.set(s.id, s.doc);
        sources.set(s.id, s.source);
        out.push(s);
      }
      return out;
    };
    const lanes: Lanes = {
      identity: read(shown?.identity ?? [], "identity").map((s) => rankedAs(s, "identity")),
      craft: [],
      hints: read(shown === null ? [] : [...shown.hints, ...shown.more.hints], "hints").map((s) => asFilled(rankedAs(s, "hints"), shown)),
      threads: [],
      horizon: [],
      overflow: { identity: [...(shown?.more.identity ?? [])], craft: [], hints: [], threads: [], horizon: [] },
    };
    let out: BriefingResult;
    try {
      out = this.composeOnce(lanes, docs, sources, { day, at: opts.at, budgetBytes: room });
    } catch {
      return none;
    }
    // Under its framing line and over its closing one: the lanes alone.
    const lines = out.text.split("\n");
    const body = lines.slice(2, -1).join("\n").trim();
    if (body.length === 0) return none;
    const text = `${body}\n\n`;
    if (byteLength(text) > room) return none;
    return { text, rung: null, ids: [...out.kept.identity, ...out.kept.hints], lined: out.lined ?? [], elements: out.kept.identity.length + out.kept.hints.length };
  }

  /**
   * RANKED LANES TO A BRIEFING — the half of `build` after the scan, shared
   * with `assemble` (2026-10-10) so the two compose by one set of rules: the
   * page's ladder and its borrowing, `render` and `ROOM_ORDER`, and the page
   * giving its borrowing back to a due-day plain reminder. Pure: it reads the
   * page and, for a memory not in `docs`, its prose; it writes nothing.
   */
  private composeLanes(
    lanes: Lanes,
    docs: Map<string, ProseDoc>,
    sources: Map<string, string | null>,
    req: BoundaryRequest,
  ): BriefingResult {
    const first = this.composeOnce(lanes, docs, sources, req);
    // AN OVERDUE LINE NEVER COSTS "STILL OPEN" AN ITEM (WK1, 2026-10-30; the
    // brief: the lane's behaviour stays as it was). A dated line outranks the
    // lane's items in the room (`ROOM_ORDER`'s `arriving`), which is right for
    // what is due today and was never meant for an old date: so when the render
    // trimmed "Still open", the listed overdue step back, the newest of them
    // first, as far as gives "Still open" what it keeps with none listed. They
    // are counted again, under the door. More renders only on such a day.
    const late = new Set(lanes.overdue ?? []);
    const listedLate = lanes.horizon.filter((r) => late.has(r.id));
    if (listedLate.length === 0 || !first.trimmed.some((e) => e.lane === "threads")) return first;
    const without = (n: number): Lanes => {
      const back = listedLate.slice(listedLate.length - n).map((r) => r.id);
      const out = new Set(back);
      return {
        ...lanes,
        horizon: lanes.horizon.filter((r) => !out.has(r.id)),
        later: [...back, ...(lanes.later ?? [])],
        overflow: {
          identity: lanes.overflow?.identity ?? [],
          craft: lanes.overflow?.craft ?? [],
          threads: lanes.overflow?.threads ?? [],
          hints: lanes.overflow?.hints ?? [],
          horizon: [...back, ...(lanes.overflow?.horizon ?? [])],
        },
      };
    };
    const none = this.composeOnce(without(listedLate.length), docs, sources, req);
    if (none.kept.threads.length <= first.kept.threads.length) return first;
    for (let n = 1; n < listedLate.length; n++) {
      const some = this.composeOnce(without(n), docs, sources, req);
      if (some.kept.threads.length >= none.kept.threads.length) return some;
    }
    return none;
  }

  /** On inside `withNamesAlone`: items said as short as they go (`briefing.ts#sayingLess`). */
  private namesAlone = false;

  /** What `make` composes with each item said as short as it goes: what a delivery short of room falls back on (2026-12-23). */
  withNamesAlone<T>(make: () => T): T {
    this.namesAlone = true;
    try {
      return make();
    } finally {
      this.namesAlone = false;
    }
  }

  private composeOnce(
    lanes: Lanes,
    docs: Map<string, ProseDoc>,
    sources: Map<string, string | null>,
    req: BoundaryRequest,
  ): BriefingResult {
    const resolved: Resolve = req.resolve ?? ((id) => this.resolveStatement(id, docs, sources));
    // WHOLE TEXT WHERE NOBODY CAN RECALL (review of #508): a composition that
    // passes `omit` is not owner-facing — the background sweep's, read by a
    // model with no recall tool — so a line's `[id]` would point nowhere and
    // its text would be lost. Its items print whole, as before #489 C.
    // SHORT DATES IN THIS YEAR (2026-10-16, the wake trims): the year of
    // the date the composition is for (`at`, else the store's today) rides
    // on every resolved item (`time.ts#shortDay`).
    const year = yearOf(req.at ?? this.store.today());
    const base: Resolve =
      req.omit === undefined
        ? this.namesAlone ? sayingLess((id) => ({ ...resolved(id), year }), SAID_NAMES) : (id) => ({ ...resolved(id), year })
        : (id) => {
            const { line: _line, hint: _hint, said, ...whole } = resolved(id);
            const body = docs.get(id)?.body;
            const all = said === undefined ? undefined : { ...said.whole, cut: false };
            return { ...whole, ...(body === undefined ? {} : { hint: { text: body, cut: false } }), ...(all === undefined ? {} : { said: { line: all, whole: all } }), year };
          };
    // An arriving occasion's due date, beside its learned one (2026-10-01).
    // A repeating one says how often, beside it (2026-10-09).
    // One already behind the day the wake is composed for says it WAS due
    // (2026-10-09).
    const dues = new Map<string, { due: string; every?: string; duePast?: boolean; duePastDays?: number }>();
    for (const h of [...(req.horizon ?? []), ...(req.horizonMoreItems ?? [])]) {
      if (h.due === undefined || h.due.trim() === "") continue;
      const every = h.every?.trim() ?? "";
      // Past its date, it says how long (WK1, 2026-10-30): the line's age.
      // A range's age runs from its last day (2026-11-16).
      const pastDays = req.at === undefined ? null : daysBetween(daySpan(h.due.trim())?.last ?? h.due.trim(), req.at);
      const past = h.past === true || (h.today !== true && h.plainDue !== true && pastDays !== null && pastDays >= 1);
      dues.set(h.id, {
        due: h.due.trim(),
        ...(every === "" ? {} : { every }),
        ...(past ? { duePast: true } : {}),
        ...(past && pastDays !== null ? { duePastDays: pastDays } : {}),
      });
    }
    const resolve: Resolve =
      dues.size === 0
        ? base
        : (id) => {
            const r = base(id);
            const due = dues.get(id);
            return due === undefined ? r : { ...r, ...due };
          };
    // THE DAY-0 LANE (NOTES §11). The lookup is guarded by the empty lane and by
    // nothing else: it reads prose, and a store with even one identity element
    // must not pay for it — nor render the line. On a store that has lived
    // boundaries this branch is unreachable, which is also why the change cannot
    // move a byte of the owner's wake.
    //
    // AND BY `omit` (2026-09-17 review). A composition that passes `omit` is by
    // definition not owner-facing, and the identity lane it sees is the
    // POST-OMIT one: a store whose identity band is entirely protected would
    // otherwise unlock this line and tell a model call — one
    // being asked to write in the first person AS this self — that no identity
    // has formed here. It would also render the core's NAME, which `omit` never
    // saw: the core is a `type: "schema"` row and `scanActive` lists
    // `type: "memory"`. Both by one clause: no day-0 line on a composition that
    // filters.
    const coreName =
      req.omit === undefined && lanes.identity.length === 0 ? identityCoreName(this.store) : null;
    // THE PAGE, cut here rather than in the renderer: the cap is a byte decision
    // that needs the caller's budget AND the page's own prose, and `briefing.ts`
    // composes rather than reads.
    //
    // **DOES IT GO OUT?** A composition that passes `omit` is by definition one
    // that will leave the machine, and the page is born `protected` — the very
    // predicate `sweepFallback` filters on. That flag is the PRUNE's vocabulary
    // and does not decide egress by itself, but the question is too close to it
    // to be answered by an accident, so it is answered by a switch:
    // `PAGE_ON_EGRESS`, default true, the owner's decision of 2026-09-17 (spec
    // §15 item 3). Turn it off and a filtering composition gets no page and
    // falls back to the identity list `omit` left standing, which is what that
    // composition carried before the page existed.
    //
    // **THE PAGE IS NOT CUT FOR THE LANES BESIDE IT** (review of #350,
    // 2026-10-09): it is the self the wake exists to carry, so a page under
    // its cap prints whole. When "Still open" would list nothing beside it,
    // the room for its first item comes out of the other lanes, in the
    // renderer (`briefing.ts#keepFirstOpen`).
    //
    // **AND IT BORROWS BEFORE IT STEPS DOWN** (review of #358, 2026-10-09; a
    // ladder since 2026-10-10, `pageBlock`): a rung that does not fit this
    // composition takes the room the delivery holds for "Work here"
    // (`lendBytes`, the owner's wake only) before the page steps down to the
    // next rung. It takes only what it needs, so a page a few bytes over its
    // room costs "Work here" a few bytes; what is left of the lend is still
    // "Still open"'s.
    const lend = req.lendBytes === undefined || req.omit !== undefined ? 0 : Math.max(0, Math.floor(req.lendBytes));
    const choose = (below?: PageRung): { block: PageBlock | typeof NO_ROOM | null; took: number } =>
      req.omit !== undefined && !this.tunables.PAGE_ON_EGRESS
        ? { block: null, took: 0 }
        : this.pageBlock(req.budgetBytes, lend, below);
    const renderWith = (choice: { block: PageBlock | typeof NO_ROOM | null; took: number }): BriefingResult => {
      const { block, took } = choice;
      // A page that will not FIT is not a page that does not EXIST: the
      // renderer is told `pageExists` so the still-forming line stays off a
      // store that has one, whatever the ceiling did (MINOR-D).
      const page = block === NO_ROOM ? null : block;
      const pageExists = block !== null;
      return render(
        lanes,
        {
          // What the page borrowed is composed into, and is no longer lent.
          budgetBytes: req.budgetBytes + took,
          pageExists,
          day: req.day,
          ...(coreName === null ? {} : { coreName }),
          ...(page === null ? {} : { page }),
          // The "Yesterday" line (2026-10-01): the owner's wake only — a
          // composition that filters (`omit`) is bound elsewhere. Its shorter
          // forms ride beside it (review of #350).
          ...(req.yesterday === undefined || req.omit !== undefined ? {} : { yesterday: req.yesterday }),
          ...(req.yesterdayShorter === undefined || req.yesterday === undefined || req.omit !== undefined
            ? {}
            : { yesterdayShorter: req.yesterdayShorter }),
          // Which of them still carry "Today so far"'s summaries (W1b).
          ...(req.todaySoFarSummaries === undefined || req.yesterday === undefined || req.omit !== undefined
            ? {}
            : { todaySoFarSummaries: req.todaySoFarSummaries }),
          // The delivery's rooms, lent to the lanes above them in
          // `ROOM_ORDER` (review of #350; 2026-10-10): the owner's wake only,
          // which is the one delivered with work lines and handoffs.
          ...(req.lendBytes === undefined || req.omit !== undefined ? {} : { lendBytes: lend - took }),
          ...(req.handoffLendBytes === undefined || req.omit !== undefined
            ? {}
            : { handoffLendBytes: Math.max(0, Math.floor(req.handoffLendBytes)) }),
          // And the room kept for the newest handoff's own block: a due-day
          // plain reminder's alone (`ROOM_ORDER`'s `handoffsKept`).
          ...(req.handoffKeepBytes === undefined || req.omit !== undefined
            ? {}
            : { handoffKeepBytes: Math.max(0, Math.floor(req.handoffKeepBytes)) }),
          // "Today, elsewhere" (2026-10-10): asked for at session start only.
          ...(req.elsewhere === undefined || req.omit !== undefined ? {} : { elsewhere: req.elsewhere }),
          // What "Coming up" counts for its later date (2026-10-16), so its
          // line says "none due today" rather than "no room".
          ...(lanes.later === undefined || lanes.later.length === 0 || req.omit !== undefined ? {} : { horizonLater: lanes.later }),
          // And which of them are past their date, so it says "overdue" (review of #511).
          ...(lanes.overdue === undefined || lanes.overdue.length === 0 || req.omit !== undefined ? {} : { horizonOverdue: lanes.overdue }),
          // How many open threads are parked: "Still open"'s count line says so (P2, 2026-10-28).
          ...(lanes.parked === undefined || lanes.parked === 0 || req.omit !== undefined ? {} : { threadsParked: lanes.parked }),
          ...(lanes.resting === undefined || lanes.resting.length === 0 || req.omit !== undefined ? {} : { threadsResting: lanes.resting }),
          ...(req.elsewhereShorter === undefined || req.elsewhere === undefined || req.omit !== undefined
            ? {}
            : { elsewhereShorter: req.elsewhereShorter }),
        },
        resolve,
        this.tunables,
      );
    };
    const chosen = choose();
    const out = renderWith(chosen);
    // THE PAGE GIVES ITS BORROWING BACK TO A PLAIN REMINDER DUE THE DAY THE
    // WAKE IS READ (2026-10-10, `briefing.ts#ROOM_ORDER`'s `due` above
    // `pageBorrow`): when one is not listed and the page borrowed "Work here"
    // to print on its rung, the page steps down its ladder — whole texts, the
    // rung below and the next — until the reminder is listed, and no further
    // than the first rung that borrows nothing. The page within its own room
    // outranks it, so when even that does not list it, the wake stays as it
    // was composed, and doctor says so (`self.briefing`'s `trimmedLanes`).
    // Not for the "Today, elsewhere" line (review of #380): the page and its
    // borrowing outrank it, so the line takes its room in the render, from
    // the lanes below it.
    const due = lanes.horizon.filter((r) => r.due === true).map((r) => r.id);
    const unlisted = (o: BriefingResult): boolean => due.some((id) => !o.kept.horizon.includes(id));
    let current = chosen;
    while (due.length > 0 && current.took > 0 && unlisted(out) && current.block !== null && current.block !== NO_ROOM) {
      const next = choose(current.block.rung);
      if (next.block === null || next.block === NO_ROOM) break;
      const stepped = renderWith(next);
      if (!unlisted(stepped)) return stepped;
      current = next;
    }
    return out;
  }

  /**
   * The memories the self page already carries, for the Nearby lane to leave
   * out (`covered.ts`): the ones the reflection that wrote it cited, and the
   * ones whose words one paragraph of it holds. Empty with no page; never
   * throws — a page that will not read covers nothing.
   */
  private pageCovers(scanned: readonly Scanned[]): Set<string> {
    try {
      const page = this.page();
      if (page === null) return new Set();
      const cited = new Set<string>();
      const ref = /\breflection (rfl_[0-9a-f]+)/.exec(page.reason ?? "")?.[1];
      if (page.by === "reflection" && ref !== undefined) {
        const raw: unknown = JSON.parse(this.store.reflection(ref)?.cites ?? "[]");
        if (Array.isArray(raw)) for (const id of raw) if (typeof id === "string") cited.add(id);
      }
      return coveredByPage(page.body, scanned, cited);
    } catch {
      return new Set();
    }
  }

  // ── the self page ────────────────────────────────────────────────────────

  /**
   * THE PAGE, READ. Null when none has been written — never a fabricated one:
   * a store with nothing to say says so (contract §3, and the day-0 lane's own
   * reasoning). Pure: no write, no event.
   */
  page(): SelfPage | null {
    return readSelfPage(this.store);
  }

  /** Is this process the nightly run's own, whose readers never got a wake? Only then is what a night wasn't shown of the page sure. */
  get nightAlone(): boolean {
    return this.nightRun !== null;
  }
  /** That run's id. */
  nightRun: string | null = null;

  /** The page as it was last read in this process: its print, and the sentences it was read without, which what is written next didn't take out. */
  private lastRead: { readonly of: string; readonly without: readonly string[] } | null = null;
  /** The page as `self_page` shows it: to a night without what stays on this computer, else as the wake does. */
  pageToRead(night: boolean): SelfPage | null {
    const without = night ? cutForNight(this.store, this.nightRun) : [];
    this.lastRead = { of: hashText(this.page()?.body ?? ""), without };
    return without.length > 0 ? this.nightPage() : this.wakePage();
  }

  /**
   * THE PAGE AS A NIGHT READS IT (sync, 2027-01-01): without the sentences that
   * stay on this computer (`sync/page-cut.ts#cutForNight`). `revisePage` puts
   * them back in what the night writes. With sync off, or none of them, the page.
   */
  nightPage(): SelfPage | null {
    const page = this.page();
    const cut = page === null ? [] : cutForNight(this.store, this.nightRun);
    if (page === null || cut.length === 0) return page;
    const gone = new Set(cut);
    const body = withoutHeld(page.body, cut);
    const claims = page.trace?.claims?.filter((c) => !gone.has(claimKey(c.text))) ?? null;
    return { ...page, body, bytes: byteLength(body), short: null, reason: null, trace: claims === null ? null : { cites: [...new Set(claims.flatMap((c) => c.cites))], claims } };
  }

  /** Is a night shown my page without some of it? */
  nightCuts(): boolean {
    return cutForNight(this.store, this.nightRun).length > 0;
  }

  /** A night's room for the page: less what the sentences it isn't shown take. Never under a quarter of it. */
  nightRoom(room: number): number {
    const held = (this.page()?.bytes ?? 0) - (this.nightPage()?.bytes ?? 0);
    return held <= 0 ? room : roomLess(room, held);
  }

  /**
   * THE PAGE AS THE WAKE SHOWS IT (DEL1, 2026-12-10): the page, less the
   * sentences that mention a deleted memory the night has not yet rewritten
   * around (`mentions.ts#pendingKeys`), its short version too. The stored page
   * is untouched: it waits for the night, or "remove it now". An undo takes
   * the item away, and the page is whole again. Pure.
   */
  wakePage(): SelfPage | null {
    const page = this.page();
    if (page === null) return null;
    const keys = pendingKeys(this.store).page;
    if (keys.size === 0) return page;
    const drop = (s: string): boolean => keys.has(claimKey(s));
    const body = cutSentences(page.body, drop);
    const short = page.short === null ? null : cutSentences(page.short.body, drop);
    if (body.cut === 0 && (short === null || short.cut === 0)) return page;
    return {
      ...page,
      body: body.body,
      bytes: byteLength(body.body),
      short: page.short === null || short === null ? null : short.body.trim().length === 0 ? null : { body: short.body, bytes: byteLength(short.body) },
    };
  }

  /**
   * "REMOVE IT NOW", AND THE NIGHT'S LAST WORD (DEL1, 2026-12-10): the page
   * written again without the sentences whose keys are given, through the
   * page's own door (`revisePage`) — its gates, its version, its trace carried
   * for the sentences that stay, less `deniedId`. `by` is the door the cut
   * came through: the chat's is `session`, the console's and the night's
   * `owner` (a cut no model wrote, on the person's word; neither is a held
   * door, so the lane split and the set-downs leave it alone). Null when no
   * such sentence is on the page.
   */
  cutPage(keys: ReadonlySet<string>, opts: { by: "session" | "owner"; reason: string; deniedIds: readonly string[]; session?: string | null }): PageRevision | null {
    return this.asOneWrite(() => this.cutPageNow(keys, opts));
  }

  private cutPageNow(keys: ReadonlySet<string>, opts: { by: "session" | "owner"; reason: string; deniedIds: readonly string[]; session?: string | null }): PageRevision | null {
    const page = readStoredPage(this.store);
    if (page === null || keys.size === 0) return null;
    const drop = (s: string): boolean => keys.has(claimKey(s));
    const body = cutSentences(page.body, drop);
    const short = page.short === null ? null : cutSentences(page.short.body, drop);
    if (body.cut === 0 && (short === null || short.cut === 0)) return null;
    let trace: TraceInput | undefined;
    try {
      const row = findPageRow(this.store);
      const stored = row === null ? null : storedTraceOf(this.store.readProse(row).meta, page.body);
      if (stored !== null) {
        const gone = new Set(opts.deniedIds);
        const t = inputOf(stored);
        trace = { cites: t.cites.filter((c) => !gone.has(c)), claims: t.claims === null || t.claims === undefined ? null : t.claims.map((c) => ({ ...c, cites: c.cites.filter((x) => !gone.has(x)) })) };
      }
    } catch {
      trace = undefined;
    }
    // A PAGE LEFT WITH NO SENTENCE IS NEVER WRITTEN, NOR CLEARED: the cut
    // waits (the wake leaves those sentences out), and the night's writer
    // writes the page again around them.
    if (pageClaims(body.body).length === 0) return null;
    return this.revisePage(body.body, {
      by: opts.by,
      fromStored: true,
      reason: opts.reason,
      ...(opts.session === undefined ? {} : { session: opts.session }),
      ...(trace === undefined ? {} : { trace }),
      ...(short === null || short.body.trim().length === 0 ? {} : { short: short.body }),
      takesOut: keys,
    });
  }

  /**
   * Has the page gone unrevised longer than the tunable allows? CALENDAR days,
   * against the store's own clock — the lived clock has run seven days across
   * fifteen calendar ones on the owner's store, so a lived window would report a
   * fortnight of silence as three days.
   */
  pageStale(page: SelfPage | null = this.page()): boolean {
    if (page === null) return false;
    // NO READABLE DATE READS AS STALE. A page whose `revisedOn` is blank or
    // unparseable — only reachable on a hand-minted or hand-edited row — used to
    // read as FRESH, which is the direction that says nothing is wrong about a
    // row nobody can date (adversarial review m6). `pageDateline` says the same
    // thing in words rather than printing nothing.
    const days = daysBetween(page.revisedOn.trim(), this.store.today());
    return days === null ? true : days > this.tunables.PAGE_STALE_DAYS;
  }

  /**
   * How many earlier states the page has — WITHOUT reading a single one of them
   * off disk.
   *
   * Three surfaces wanted only this number and were getting it from
   * `pageVersions().length`, which reads every archived body: on a page revised
   * nightly for a quarter that is ninety file reads of up to 16 KB to print one
   * digit, on every `self_page` read a session makes (adversarial review m9).
   */
  pageVersionCount(): number {
    const id = this.pageRowId();
    return id === null ? 0 : this.store.versions(id).length;
  }

  /**
   * Every earlier state of the page, newest first.
   *
   * **Each body carries the reason and the author of the write that PRODUCED
   * it**, not of the write that replaced it. `store.revise` stores the
   * REPLACING write's reason on the row it archives, so reading `VersionRow.reason`
   * straight through labelled version 1 — the first page — with the second
   * write's words, while the CURRENT page's own `Last change:` line reads the
   * row's meta and is right. Two surfaces using the same word for opposite
   * things is worse than one surface with no word (adversarial review M3). The
   * durable `self.page.revised` rows carry what is wanted: the write that
   * produced version `seq` is the one whose row says `version: seq - 1`, because
   * a revision archives the body that was standing and numbers it with the
   * revision it is making. `replacedBy` keeps the store's own value, named for
   * what it actually is.
   *
   * `bodies: false` skips the per-version file read.
   */
  pageVersions(opts: { bodies?: boolean } = {}): PageVersion[] {
    const id = this.pageRowId();
    if (id === null) return [];
    const wrote = new Map<number, { reason: string | null; by: string | null }>();
    try {
      // Newest first, with a named ceiling, and the newest row for a version
      // wins: the ascending read with the default 500 was the OLDEST rows, so
      // past it the newest versions — the ones anyone opens — read as
      // unattributed. Versions are kept for a window of lived days, so the
      // ceiling is far past what one page's revisions reach.
      for (const row of this.store.asShown().eventLog({ name: SELF_PAGE_REVISED_EVENT, ref: id, order: "desc", limit: PAGE_REVISION_ROWS })) {
        const payload = JSON.parse(row.payload ?? "{}") as Record<string, unknown>;
        const v = payload["version"];
        if (typeof v !== "number" || wrote.has(v)) continue;
        wrote.set(v, {
          reason: typeof payload["reason"] === "string" ? payload["reason"] : null,
          by: typeof payload["by"] === "string" ? payload["by"] : null,
        });
      }
    } catch {
      /* a log that will not read leaves every version unattributed, not wrong */
    }
    return this.store
      .asShown()
      .versions(id)
      .slice()
      .sort((a, b) => b.seq - a.seq)
      .map((v, i, all) => {
        let body: string | null = null;
        if (opts.bodies !== false) {
          try {
            body = this.store.asShown().readVersion(id, v.seq).body;
          } catch {
            body = null;
          }
        }
        // The write that made it is the one that archived the version before it, and carries that number: `seq - 1`, unless
        // an erase moved the page's version in between (2027-01-02, `store/page-words.ts`), which no version is kept of.
        const before = all[i + 1]?.seq ?? (wrote.has(v.seq - 1) ? v.seq - 1 : 0);
        const wroteIt = wrote.get(before) ?? { reason: null, by: null };
        return {
          seq: v.seq,
          wroteAs: before,
          day: v.version_day,
          body,
          bytes: body === null ? null : byteLength(body),
          reason: wroteIt.reason,
          by: wroteIt.by,
          replacedBy: v.reason,
        };
      });
  }

  /**
   * PUT A VERSION BACK, in one command. It is an ordinary revision whose body is
   * that version's, so the restore is itself versioned and itself undoable — the
   * owner never has to hand-edit a file out of `--version <seq>`'s output, which
   * is what he had to do before (the output opens with a header line, so the
   * obvious redirect wrote the header into the page).
   */
  restorePage(seq: number, opts: { reason?: string; day?: number } = {}): PageRevision {
    return this.asOneWrite(() => this.restorePageNow(seq, opts));
  }

  private restorePageNow(seq: number, opts: { reason?: string; day?: number }): PageRevision {
    const id = this.pageRowId();
    const none = {
      id: null,
      version: null,
      bytes: 0,
      gate: null,
      redacted: null,
      current: null,
      overRoom: null,
      short: null,
    } as const;
    // Two different absences, named apart: no page has ever been written here,
    // and there is no version by that number. A caller reaching this seam
    // directly (S2) gets the one that is true.
    if (id === null) return { ...none, written: false, reason: "empty" };
    let body: string;
    let short: string | null = null;
    let trace: StoredTrace | null = null;
    try {
      const doc = this.store.readVersion(id, seq);
      body = doc.body;
      // ITS SHORT VERSION COMES BACK WITH IT (2026-10-10), when that version
      // kept one written with its own text; and its trace (2026-10-20).
      short = shortOf(doc.meta, doc.body)?.body ?? null;
      trace = storedTraceOf(doc.meta, doc.body);
    } catch {
      return { ...none, written: false, reason: "no-such-version" };
    }
    return this.revisePage(body, {
      reason: opts.reason ?? `restored version ${seq}`,
      by: "owner",
      fromStored: true,
      ...(opts.day === undefined ? {} : { day: opts.day }),
      ...(short === null ? {} : { short }),
      // A version from before traces existed comes back untraced (`revisePage`
      // keeps a trace only for the text it traces).
      ...(trace === null ? {} : { trace: inputOf(trace) }),
    });
  }

  /**
   * ADD A SHORT VERSION to the page as it stands (2026-10-10) — for a writer
   * told its page landed past its room with none kept. It is an ordinary
   * revision of the same text with the short version beside it, so it is
   * versioned like every other write and the history says so. `ifVersion`, as
   * on any write, refuses it when the page moved since the caller read it.
   * Refused with nothing written when there is no page, when the page is
   * within its room (`not-needed`: the wake shows it whole), or when the short
   * version itself is not kept — a version that changed nothing is not
   * written.
   */
  addPageShort(short: string, opts: Omit<PageWriteOptions, "short" | "reason"> & { reason?: string }): PageRevision {
    const page = this.page();
    const none = {
      id: null,
      version: null,
      gate: null,
      redacted: null,
      current: null,
      overRoom: null,
    } as const;
    if (this.observer) {
      this.emit("self.observer.standdown", undefined, { site: "addPageShort" });
      return { ...none, written: false, reason: "observer", bytes: 0, short: null };
    }
    // Every refusal leaves its durable row, as `revisePage`'s do: there is no
    // silent no-op on the page's path.
    const refuse = (reason: PageRefusal, detail: Record<string, string | number | boolean>): void => {
      this.emit("self.page.refused", undefined, { reason, by: opts.by, ...detail });
      try {
        this.store.appendEvent({
          name: SELF_PAGE_REFUSED_EVENT,
          day: opts.day ?? this.store.livedDay(),
          payload: { reason, by: opts.by, session: opts.session ?? null, ...detail },
        });
      } catch {
        /* a refusal that cannot be recorded is still a refusal (§5 G7) */
      }
    };
    if (page === null) {
      refuse("no-page", { short: true });
      return { ...none, written: false, reason: "no-page", bytes: 0, short: null };
    }
    if (short.trim().length === 0) {
      refuse("empty", { short: true });
      return { ...none, written: false, reason: "empty", bytes: 0, short: null };
    }
    if (opts.ifVersion !== undefined && opts.ifVersion !== page.version) {
      return this.revisePage(page.body, { ...opts, reason: opts.reason ?? "added a short version", short });
    }
    const verdict = this.shortVerdict(short, page.bytes, opts.by);
    if (!verdict.outcome.kept) {
      const reason = verdict.outcome.reason === "not-needed" ? "short-not-needed" : "short-refused";
      refuse(reason, { short: verdict.outcome.reason, bytes: verdict.outcome.bytes, room: verdict.outcome.room });
      return {
        ...none,
        written: false,
        reason,
        id: page.id,
        version: page.version,
        bytes: page.bytes,
        short: verdict.outcome,
      };
    }
    // A REVISION OF THE PAGE AS IT WAS READ (review of #363): held to that
    // version even when the caller passed none, so a page another process
    // wrote since is refused (`version-moved`), never reverted to this one.
    return this.revisePage(page.body, {
      ...opts,
      ifVersion: opts.ifVersion ?? page.version,
      reason: opts.reason ?? "added a short version",
      short,
    });
  }

  /**
   * WAS THIS NIGHTLY DOOR HELD TO THE ROOM ALREADY TONIGHT, in this session
   * (2026-10-20)? Then its next send past it is kept: the hold asks each door
   * once a night. Per door, not per night: on 10-20 the writer overshot first
   * and the reflection made the night's longest page after it, so a hold the
   * writer used up would never have reached the reflection. Read off the
   * durable refusal rows; never throws.
   */
  private heldTonight(by: SelfPageAuthor, session: string | null): boolean {
    return this.heldSince(this.store.now() - PAGE_HELD_NIGHT_MS).some((h) => h.by === by && h.session === session);
  }

  /**
   * IS A PAGE HELD PAST ITS ROOM STILL WAITING TO BE KEPT (DEL1)? The newest
   * hold of the last `PAGE_HELD_KEEP_MS`, held against the version that still
   * stands: exactly what `keepHeldPage` would keep. Never throws.
   */
  heldPageWaiting(): boolean {
    if (!this.tunables.PAGE_HELD_TO_ROOM) return false;
    try {
      const held = this.heldSince(this.store.now() - PAGE_HELD_KEEP_MS)[0];
      if (held === undefined) return false;
      return (readSelfPage(this.store)?.version ?? NO_PAGE_VERSION) === held.at;
    } catch {
      return false;
    }
  }

  /**
   * The held pages on refusal rows written at or after `since`, newest first. Never throws. Of the log as stored: a page
   * that says a memory deleted since is still one held tonight, and is kept whole, to be read cut (`store/page-words.ts`).
   */
  private heldSince(since: number): HeldDraft[] {
    const out: HeldDraft[] = [];
    try {
      // Bounded in SQL by lived day too (four back covers any 48 hours), so a
      // boundary does not read months of refusal rows to find none.
      const sinceDay = Math.max(0, this.store.livedDay() - 4);
      for (const r of this.store.eventLog({ name: SELF_PAGE_REFUSED_EVENT, sinceDay, order: "desc", limit: PAGE_HELD_SCAN })) {
        if (r.at < since) break;
        const h = heldDraftOf(r.payload);
        if (h !== null) out.push({ ...h, heldAt: r.at });
      }
    } catch {
      /* none read is none held */
    }
    return out;
  }

  /**
   * A HELD PAGE NOT SENT AGAIN IS KEPT AT THE RUN'S END (2026-10-20). The
   * nightly process calls this when its child returns, before the wake
   * catches up: the newest `past-room` refusal of the run (since `sinceAt`,
   * else today's) is written as it was sent — by its own door, its short
   * version beside it — when the page still stands at the version it was
   * held against. Anything written since (the cut resend, the other door's
   * page) moved the version, and then nothing is done. The wake's ladder
   * shows it as it shows any page past its room. A writer's night is
   * recorded `revised`, so the night reads as written. Null when there is
   * nothing to keep; never throws.
   */
  keepHeldPage(opts: { sinceAt?: number; settledMs?: number } = {}): PageRevision | null {
    if (this.observer || !this.tunables.PAGE_HELD_TO_ROOM) return null;
    try {
      return this.asOneWrite(() => this.keepHeldPageNow(opts));
    } catch {
      return null;
    }
  }

  private keepHeldPageNow(opts: { sinceAt?: number; settledMs?: number }): PageRevision | null {
    try {
      // THE RUN'S OWN START when the run's end calls (`sinceAt`), else the last
      // two days (`PAGE_HELD_KEEP_MS`) — never the calendar date, which a run
      // crossing midnight changed under it (review of #541).
      const now = this.store.now();
      const held = this.heldSince(opts.sinceAt ?? now - PAGE_HELD_KEEP_MS)[0];
      if (held === undefined) return null;
      // A BOUNDARY WITH NO RUN END (`settledMs`, review of #541) leaves a fresh
      // hold to its writer, who may still be cutting.
      if (opts.settledMs !== undefined && now - (held.heldAt ?? now) < opts.settledMs) return null;
      const before = readSelfPage(this.store);
      if ((before?.version ?? NO_PAGE_VERSION) !== held.at) return null;
      const over = held.bytes - held.room;
      const where = opts.settledMs === undefined ? "the run's end" : "a later boundary";
      const written = this.revisePage(held.body, {
        by: held.by,
        reason: `${held.reason.length === 0 ? "the night's page" : held.reason}; kept at ${where}, ${String(over)} bytes past its ${String(held.room)}-byte room (not sent again shorter)`,
        session: held.session,
        ifVersion: held.at,
        keepPastRoom: true,
        ...(held.short === undefined ? {} : { short: held.short }),
        ...(held.model === undefined ? {} : { model: held.model }),
        ...(held.trace === undefined ? {} : { trace: inputOf(held.trace) }),
        ...(held.setDown === undefined ? {} : { setDown: held.setDown }),
      });
      if (written.written && held.by === "writer" && held.session !== null) {
        // THE NIGHT READS AS WRITTEN: its claim closed `failed` when the run
        // moved on without the resend; a later `revised` settles it.
        const claim = this.pageWriterRuns().find((r) => r.session === held.session);
        if (claim !== undefined) {
          this.recordPageWriterRun({
            about: claim.about,
            mode: claim.mode,
            outcome: "revised",
            detail: `past-room: kept at ${where}, ${String(over)} over the ${String(held.room)}-byte room`,
            bytesBefore: before === null ? 0 : before.bytes,
            bytesAfter: written.bytes,
            session: held.session,
            ...(claim.run.length === 0 ? {} : { run: claim.run }),
          });
        }
      }
      return written;
    } catch {
      return null;
    }
  }

  /**
   * THE SHORT VERSION'S GATES (2026-10-10): the page's own, in its order —
   * its datelines left out, no wake markers, the credential battery (whose
   * redaction it takes), and the room, measured after the redaction. Kept
   * only when the page it goes with is past that room. Pure but for the gate.
   */
  private shortVerdict(
    raw: string,
    pageBytes: number,
    by: SelfPageAuthor,
  ): { outcome: PageShortOutcome; text: string | null } {
    const room = this.tunables.PAGE_ROOM_BYTES;
    const draft = ownWords(raw.replace(/\r\n/g, "\n").trim()).body;
    const sent = byteLength(draft);
    const out = (reason: PageShortOutcome["reason"], bytes = sent, redacted = false): { outcome: PageShortOutcome; text: null } => ({
      outcome: { kept: false, reason, bytes, room, redacted },
      text: null,
    });
    if (pageBytes <= room) return out("not-needed");
    if (draft.includes(WAKE_MARKER)) return out("forged-markers");
    if (sent > room) return out("too-large");
    const verdict = this.gate({ text: draft, handles: [], sessionId: `page-short:${by}` });
    if (!verdict.ok) return out("gate-refused");
    const text = verdict.text !== undefined && verdict.text.length > 0 ? verdict.text : draft;
    const bytes = byteLength(text);
    if (bytes > room) return out("too-large", bytes, text !== draft);
    return { outcome: { kept: true, reason: "kept", bytes, room, redacted: text !== draft }, text };
  }

  /**
   * The page's row id INCLUDING a cleared one, for the surfaces that read its
   * history. `findSelfPage` lists live rows only — which is what makes a cleared
   * page read as no page — so the version log needs its own lookup.
   */
  private pageRowId(): string | null {
    // ONE ROW, cleared or not — so the history is found by the same lookup that
    // finds the page, and nothing here depends on the event log. The first
    // design archived a cleared page and found it again through its
    // `self.page.revised` row; the second review proved that sleep prunes those
    // at 90 lived days and that the fallback scan then picked the WRONG cleared
    // page, whose body `--restore` would have written as the live one. That
    // whole class of question is gone with the row.
    return findPageRow(this.store);
  }

  /**
   * THE ONE SEAM that writes the page — the MCP tool, the owner's console and
   * (later) the nightly writer all arrive here, so there is one place the row
   * shape, the caps and the durable row are decided.
   *
   * Refusals are NAMED and DURABLE (owner ruling 2's corollary, 2026-09-18: a
   * cap reports what it refused where the owner will see it). There is no silent
   * no-op on this path: every call returns a reason and, unless the store itself
   * is refusing writes, leaves a row saying which it was.
   *
   * `by` is the caller's and is not claimable from the outside by anything but
   * the adapter that opened this seam — the MCP tool writes `session`, the
   * console writes `owner`, and `writer` is S2's.
   */
  revisePage(body: string, opts: PageWriteOptions): PageRevision {
    return this.asOneWrite(() => this.revisePageNow(body, opts));
  }

  /**
   * The page read and written with no erase in between (2027-01-02): what it finds hidden it puts back, and an erase that
   * another process finished meanwhile would have its words back for good. What takes longest, the first look after a
   * delete, is done before, so that nobody waits for it.
   */
  private asOneWrite<T>(fn: () => T): T {
    if (this.observer) return fn();
    readSelfPage(this.store);
    return (this.store.door as (w: () => T) => T).call(this.store, () => this.store.inOneWrite(fn));
  }

  private revisePageNow(body: string, opts: PageWriteOptions): PageRevision {
    // The reason is kept with every version and on the log: scanned too (2026-12-22).
    opts = { ...opts, reason: redactSecrets(opts.reason) };
    const day = opts.day ?? this.store.livedDay();
    // THE PAGE'S OWN "LAST REVISED" LINE IS LEFT OUT (2026-10-09), before the
    // caps and the gate see it: the wake dates the page, and a stored page that
    // carried one printed two. The revision row counts what went
    // (`datelines`), so a hand-written page edited here says so.
    const own = ownWords(body.replace(/\r\n/g, "\n").trim());
    let draft = own.body;
    // THE PAGE SPLIT BY SECTION (2026-10-23, `self.PAGE_SPLIT`, read at use):
    // a nightly door writes its own lane, and what is outside it is taken
    // from the page as it stands (`page.ts#splicePageLane`) before anything
    // below measures it — the writer every section but "## Core", the
    // reflection "## Core" alone. Restored, never refused; the answer names
    // what was kept (`PageRevision.laneKept`).
    let laneKept: readonly string[] | null = null;
    // WHAT THE WRITER WASN'T SHOWN of the page as it stands now goes back in its place, below: only the person,
    // or a writer who saw it, takes a sentence out. A night is its two doors, and any part of its run.
    const night = PAGE_HELD_DOORS.includes(opts.by) || (this.nightAlone && opts.by === "session");
    // A session's own night whose page wasn't read in this process (its server started again since) goes by what is written down.
    const unread = opts.by === "session" && opts.inNight === true && this.lastRead === null;
    const stood = !this.observer && (night || unread || (opts.by === "session" && (this.lastRead?.without.length ?? 0) > 0)) ? readSelfPage(this.store) : null;
    // Read before `keptFromNight`, which reads the page as a night does.
    const unseen = stood === null || !night ? [] : nightUnseen(this.store, readStoredPage(this.store)?.body ?? "");
    let back: readonly string[] = [];
    let untold = false;
    if (stood !== null) {
      try {
        const on = new Set(pageClaims(stood.body).map(claimKey));
        // A line it sets down word for word, it saw.
        const named = new Set((opts.setDown ?? []).flatMap((n) => pageClaims(n.line)).map(claimKey));
        // The very page it read: what it was shown there it may take out, whatever its folder is set to by now.
        const read = this.lastRead;
        const saw = new Set(read === null || read.of !== hashText(stood.body) ? [] : [...on].filter((k) => !read.without.includes(k)));
        back = (night || read === null ? keptFromNight(this.store, saw) : read.without).filter((k) => on.has(k) && opts.takesOut?.has(k) !== true && !named.has(k));
      } catch {
        untold = true;
      }
    }
    const shown = (body: string): string => withoutHeld(body, back);
    if (SELF_TUNABLES.PAGE_SPLIT && !this.observer && (opts.by === "writer" || opts.by === "reflection") && draft.length > 0) {
      const lane = splicePageLane(draft, stood === null ? null : shown(stood.body), opts.by);
      if (lane.empty) {
        this.emit("self.page.refused", undefined, { reason: "lane-empty", by: opts.by });
        try {
          this.store.appendEvent({ name: SELF_PAGE_REFUSED_EVENT, day: opts.day ?? this.store.livedDay(), payload: { reason: "lane-empty", by: opts.by, session: opts.session ?? null } });
        } catch {
          /* a refusal that cannot be recorded is still a refusal (§5 G7) */
        }
        return { id: null, version: null, gate: null, redacted: null, current: null, overRoom: null, short: null, written: false, reason: "lane-empty", bytes: byteLength(draft) };
      }
      draft = lane.body;
      laneKept = lane.kept;
    }
    const said = new Set(back.length === 0 ? [] : pageClaims(draft).map(claimKey));
    const putBack = back.filter((k) => !said.has(k));
    if (stood !== null && putBack.length > 0 && draft.length > 0) draft = weave(stood.body, putBack, draft);
    // What they take of the page: not the writer's to cut.
    const theirs = draft.length === 0 || back.length === 0 ? 0 : Math.max(0, byteLength(draft) - byteLength(shown(draft)));
    let bytes = byteLength(draft);
    const session = opts.session ?? null;
    const none = {
      id: null,
      version: null,
      gate: null,
      redacted: null,
      current: null,
      overRoom: null,
      short: null,
    } as const;
    const refuse = (
      reason: PageRefusal,
      detail: Record<string, string | number | boolean>,
      extra: Partial<PageRevision> = {},
    ): PageRevision => {
      this.emit("self.page.refused", undefined, { reason, by: opts.by, ...detail });
      try {
        this.store.appendEvent({
          name: SELF_PAGE_REFUSED_EVENT,
          day,
          // WHICH SESSION, when the door knows one. Null is written rather than
          // a guess: "a session" is what the log said before, and with five or
          // more running at once that answers nothing.
          payload: { reason, by: opts.by, session, ...detail },
        });
      } catch {
        /* a refusal that cannot be recorded is still a refusal (§5 G7) */
      }
      return { ...none, written: false, reason, bytes, ...extra };
    };

    if (this.observer) {
      // The stand-down comes FIRST and writes nothing at all, the durable row
      // included: an instrument that logged its own refusal would be changing
      // the store it is reading (observer-mode G3).
      this.emit("self.observer.standdown", undefined, { site: "revisePage" });
      return { ...none, written: false, reason: "observer", bytes };
    }
    if (draft.length === 0) return refuse("empty", { bytes: 0 });
    if (untold) return refuse("held-unknown", { bytes });
    // THE CEILING, NOT THE ROOM (2026-10-10). `PAGE_MAX_BYTES` is the sanity
    // ceiling (16,384); the room the wake guarantees (`PAGE_ROOM_BYTES`) is a
    // target the writer is told, and a page past it is KEPT — #358 refused it,
    // a stopgap the page's history kept losing to by a few hundred bytes. On a
    // day the wake cannot hold it whole, the wake steps down a ladder of whole
    // texts (`pageBlock`). In BYTES, as the wake counts them.
    const limit = this.tunables.PAGE_MAX_BYTES;
    const room = this.tunables.PAGE_ROOM_BYTES;
    if (bytes > limit) {
      // Refused, never cut: what gets cut at write time is the only copy.
      return refuse("too-large", { bytes, limit });
    }
    // NO FORGED WAKE STRUCTURE. The page is injected verbatim and FIRST inside
    // the bundle, so a body carrying the wake's own comment markers puts an
    // end-of-memory marker in front of four real lanes for the model reading it,
    // and gives the dashboard's lane splitter a lane the store has no rows for.
    // Nothing downstream breaks — `readSentinel` reads the last line only and
    // the delivery check is already hardened — but the READING is the thing the
    // markers exist for (adversarial review m3). Only the structural markers:
    // the page is meant to carry the session's own prose, headings and all.
    if (draft.includes(WAKE_MARKER)) return refuse("forged-markers", { bytes });
    // THE OPTIMISTIC CHECK, and only when the caller asked for one (M4). Two
    // sessions that both read at 09:00 and both write at 17:00 otherwise leave
    // the second one's page standing and tell the first `stored: true`: not data
    // loss, since every lost body is a version, but silent reversion of a page
    // every session reads, which is the same felt outcome and harder to notice.
    const before = readSelfPage(this.store);
    const stands = readStoredPage(this.store);
    if (opts.ifVersion !== undefined) {
      // "I READ NO PAGE" HAS A VALUE, and it is `NO_PAGE_VERSION` (-1). With no
      // page, `version` is not a number at all, so every integer mismatched and
      // the first write a careful session made — one that read `present: false`
      // and passed the natural 0 back, as the description tells it to — was
      // refused with a sentence saying somebody else had written the page. That
      // was untrue, and there was nothing handed back to merge against
      // (adversarial review MINOR-C). `no-page` and `page-appeared` name the two
      // directions apart from a genuine race.
      const at = before?.version ?? NO_PAGE_VERSION;
      if (at !== opts.ifVersion) {
        const reason: PageRefusal =
          before === null ? "no-page" : opts.ifVersion === NO_PAGE_VERSION ? "page-appeared" : "version-moved";
        return refuse(
          reason,
          { bytes, expected: opts.ifVersion, at },
          {
            current:
              before === null ? null : { version: before.version, body: shown(before.body) },
          },
        );
      }
    }
    // THE BATTERY, on the page as on the journal (SEAMS H). The page is prose
    // that will be injected into every session from here on, so a credential
    // written into it would be the most durable place on the machine to leave
    // one. `NO_GATE`'s refusal is the behaviour of a door nobody wired a battery
    // into, and it is loud rather than open.
    const verdict = this.gate({ text: draft, handles: [], sessionId: `page:${opts.by}` });
    if (!verdict.ok) {
      return refuse(
        "gate-refused",
        { bytes, gate: verdict.gate, gateReason: verdict.reason },
        { gate: { gate: verdict.gate, reason: verdict.reason } },
      );
    }
    // The GATE's text, never the draft: the battery may have redacted it.
    let text = verdict.text !== undefined && verdict.text.length > 0 ? verdict.text : draft;
    // ...and the writer is TOLD when that happened (m1).
    // An ACCEPTING verdict carries no gate name — the battery redacts in the
    // secrets gate and says so only when it refuses — so the class is named
    // here, which is the one the redaction can have come from.
    const redacted = text === draft ? null : { gate: "secrets", bytesBefore: bytes };
    bytes = byteLength(text);
    // ...and measured AGAIN after it (2026-10-09): `[REDACTED:family]` can be
    // longer than what it replaced, so a page at the ceiling could land over it.
    if (bytes > limit) return refuse("too-large", { bytes, limit, redacted: true });

    // THE NIGHTLY WRITERS ARE HELD TO THE ROOM (2026-10-20, Mike's go, lightly
    // held, an experiment; `PAGE_HELD_TO_ROOM`). The page writer and the
    // reflection both write every night, and the room they were told was only
    // a target: on 10-17 the page was 4,928 bytes, on 10-20 the writer made
    // 4,756 and the reflection 4,956, and the wake paid for every byte. Past
    // the room, each door's first send of a night is refused with how far over
    // — "cut, don't add a short version" — inside the retry each door already
    // has. That door's second send past it (the same session, the same night)
    // is kept as before the hold, so a resend always lands; and the refusal row
    // carries the page it held (the gate's text), which the run's end keeps
    // when it was never sent again (`keepHeldPage`). No night loses its
    // rewrite to this. A session's page and the owner's are not held.
    // THE PAGE SPLIT (2026-10-23, review of #603): the reflection writes
    // "## Core" alone, so it is held only when its Core grew the page — not
    // for bytes in sections it cannot cut.
    const coreOnlyHeldFree = laneKept !== null && opts.by === "reflection" && before !== null && bytes <= byteLength(before.body);
    // THE STORY RESERVE (A, 2026-12-04, `stories.ts#STORY_RESERVE`): while
    // the host has it on, day's end is held to the room less what is still
    // held for a story; every other door, and the wake, keep the room. Off:
    // null, and the hold below is the room's, as before.
    // Read for a page kept at the run's end too, for its row; the hold below
    // never applies to one (`keepPastRoom`).
    const reserve = opts.by === "writer" ? this.storyReserve() : null;
    const toldRoom = reserve === null ? room : reserve.room;
    // Less what it wasn't shown, as it was told (`nightRoom`): over it by its own words alone.
    const heldRoom = theirs === 0 ? toldRoom : theirs + roomLess(toldRoom, theirs);
    if (
      this.tunables.PAGE_HELD_TO_ROOM &&
      opts.keepPastRoom !== true &&
      PAGE_HELD_DOORS.includes(opts.by) &&
      bytes > heldRoom &&
      !coreOnlyHeldFree &&
      !this.heldTonight(opts.by, session)
    ) {
      const room = heldRoom;
      const over = bytes - room;
      // THE SHORT VERSION THROUGH ITS GATES BEFORE IT IS STORED (review of
      // #541): the row is durable for the log's retention, so a credential in
      // a raw short version would outlive the refusal by months. Only what the
      // gates keep is carried; the body above is the gate's text already.
      const heldShort = opts.short === undefined || opts.short.trim().length === 0 ? null : this.shortVerdict(opts.short, bytes, opts.by).text;
      this.emit("self.page.refused", undefined, { reason: "past-room", by: opts.by, bytes, room, over });
      try {
        this.store.appendEvent({
          name: SELF_PAGE_REFUSED_EVENT,
          day,
          payload: {
            reason: "past-room",
            by: opts.by,
            session,
            bytes,
            room,
            over,
            date: this.calendarToday(),
            at: before?.version ?? NO_PAGE_VERSION,
            held: {
              body: text,
              reason: opts.reason,
              ...(heldShort === null ? {} : { short: heldShort }),
              ...(opts.model === undefined ? {} : { model: opts.model }),
              // Its trace as keys and ids, never the passages' own words
              // (2026-10-20), so a page kept at the run's end keeps it.
              ...(opts.trace === undefined ? {} : { trace: traceFor(storedAs(text), opts.trace).trace }),
              // What it named as set down (PG1), kept with it for the run's end.
              ...(opts.setDown === undefined || opts.setDown.length === 0 ? {} : { setDown: opts.setDown.map((n) => ({ line: redactSecrets(n.line), why: redactSecrets(n.why), ...(n.skill === undefined ? {} : { skill: n.skill }) })) }),
            },
          },
        });
      } catch {
        /* a refusal that cannot be recorded is still a refusal (§5 G7) */
      }
      return { ...none, written: false, reason: "past-room", bytes: bytes - theirs, overRoom: room - theirs };
    }

    // THE SHORT VERSION, through the page's own gates (2026-10-10), and kept
    // only when this page is past its room — after the redaction, as the wake
    // will measure it. One that is not kept never costs the page.
    const sent = opts.short === undefined || opts.short.trim().length === 0 ? null : this.shortVerdict(opts.short, bytes, opts.by);

    // WHAT THE WRITER COULDN'T SEE GOES BACK (2027-01-02): the page it read was shown without what says a memory deleted
    // less than 24 hours ago, and an undo has to find that. Where its own words around it are unchanged; `bytes` stay what
    // it sent, so nobody is asked to cut what they aren't shown.
    if (opts.fromStored !== true) text = withHidden(text, stands?.body ?? "", before?.body ?? null);

    // THE PAGE'S ROW, cleared or not: a write after a clear revives the SAME row
    // and its whole version chain rather than minting a fresh one beside it.
    // `store.revise` merges meta, so the cleared flag is dropped explicitly —
    // and so is a short version this write did not bring: one written with
    // the text before is not a short version of this one (`PAGE_META_SHORT`).
    const existing = findPageRow(this.store);
    // WHAT ITS CLAIMS REST ON (2026-10-20, `PAGE_META_TRACE`), matched against
    // the text as stored — after the datelines and the gate's redaction — so a
    // sentence the gate changed reads as uncited rather than wrongly cited.
    // A write that brought none keeps the trace already there only when it
    // traces this exact text (a short version added, the same words written
    // again); otherwise the key is set to null, since `revise` merges meta.
    const stored = storedAs(text);
    const traced = opts.trace === undefined ? null : traceFor(stored, opts.trace);
    let trace: StoredTrace | null = traced?.trace ?? null;
    if (opts.trace === undefined && existing !== null) {
      try {
        trace = storedTraceOf(this.store.readProse(existing).meta, stored);
      } catch {
        trace = null;
      }
    }
    // A KEPT SENTENCE KEEPS WHAT IT RESTED ON (2026-10-23, `self.PAGE_SPLIT`):
    // the ids the page before gave a sentence this write kept word for word
    // and did not cite itself (`page.ts#carryTrace`). Off: as before.
    let carried = 0;
    // The trace of the page it replaces, for what a set-down line rested on (PG1).
    let prevTrace: StoredTrace | null = null;
    if (existing !== null && (PAGE_HELD_DOORS.includes(opts.by) || putBack.length > 0)) {
      try {
        const prev = this.store.readProse(existing);
        prevTrace = storedTraceOf(prev.meta, prev.body);
      } catch {
        prevTrace = null;
      }
    }
    if (SELF_TUNABLES.PAGE_SPLIT && existing !== null) {
      try {
        const prev = this.store.readProse(existing);
        const out = carryTrace(stored, trace, storedTraceOf(prev.meta, prev.body));
        trace = out.trace;
        carried = out.carried;
      } catch {
        /* the page before unread: nothing carried */
      }
    }
    if (back.length > 0) {
      const own = new Set(trace?.claims?.map((c) => c.of) ?? []);
      trace = wovenTrace(stored, trace, prevTrace, back.filter((k) => !own.has(k)));
    }
    const meta: Record<string, unknown> = {
      role: SELF_PAGE_ROLE,
      [PAGE_META_BY]: opts.by,
      [PAGE_META_REASON]: opts.reason,
      [PAGE_META_REVISED_ON]: this.store.today(),
      [PAGE_META_REVISED_DAY]: day,
      [PAGE_META_CLEARED]: null,
      [PAGE_META_SHORT]: sent === null || sent.text === null ? null : { body: sent.text, of: hashText(stored), bytes },
      [PAGE_META_TRACE]: trace,
      ...(this.nightAlone && unseen.length > 0 ? { [UNSEEN_META]: { of: hashText(stored), keys: [...unseen] } } : {}),
    };
    let id: string;
    let version: number;
    if (existing === null) {
      id = this.store.put({
        type: "schema",
        kind: "self",
        title: PAGE_TITLE,
        body: text,
        meta,
        learnedOn: this.store.today(),
        ...(opts.model === undefined ? {} : { model: opts.model }),
        // PROTECTED AT BIRTH — the one flag that keeps the floor prune off it
        // (`physics#pruneVerdict` blocks on it by name). It buys no exemption
        // anywhere else.
        physics: { protected: true },
      });
      version = 0;
    } else {
      id = existing;
      version = this.store.revise(id, {
        body: text,
        title: PAGE_TITLE,
        meta,
        reason: opts.reason,
        ...(opts.model === undefined ? {} : { model: opts.model }),
      });
      // A page written before this flag existed — or one whose row was minted by
      // hand — is put beyond the prune here rather than at some later repair.
      if (this.store.row(id)?.protected !== 1) this.store.updatePhysics(id, { protected: true });
    }
    this.store.appendEvent({
      name: SELF_PAGE_REVISED_EVENT,
      day,
      ref: id,
      payload: {
        by: opts.by,
        // WHICH SESSION WROTE IT, when the door knows one — `by` says which DOOR
        // and cannot be forged, but with five or more sessions running at once
        // "a session" answers nothing. Null when the door has no id; never a
        // guess (adversarial review M3).
        session,
        reason: opts.reason,
        bytes,
        // What the gate took out on the way in, so the log carries the fact the
        // caller was told (m1).
        ...(redacted === null ? {} : { redacted: true, redactedBy: redacted.gate }),
        version,
        created: existing === null,
        limit,
        // The room it was written against, and what became of a short
        // version sent with it (2026-10-10).
        room,
        ...(sent === null ? {} : { short: sent.outcome.reason, shortBytes: sent.outcome.bytes }),
        ...(own.stripped === 0 ? {} : { datelines: own.stripped }),
        ...(own.framed === 0 ? {} : { frameLines: own.framed }),
        // How the trace sent with it landed (2026-10-20): claims, how many it named, and passages that named none.
        ...(traced === null ? {} : { claims: traced.claims, claimsCited: traced.cited, claimsUnmatched: traced.unmatched }),
        // The split (2026-10-23): sections taken from the page as it stood, and claims whose ids were carried.
        ...(laneKept === null || laneKept.length === 0 ? {} : { laneKept: [...laneKept] }),
        ...(carried === 0 ? {} : { claimsCarried: carried }),
        // Sentences its writer wasn't shown, put back (sync).
        ...(putBack.length === 0 ? {} : { putBack: putBack.length }),
      },
    });
    this.emit("self.page.revised", id, {
      by: opts.by,
      bytes,
      version,
      created: existing === null,
      overRoom: bytes > room,
      short: sent?.outcome.reason ?? null,
    });
    if (opts.by !== "owner") this.noteMentions(stored, trace);
    // The wake leads with this page, so it is now behind (`behind.ts`): the
    // next process with a budget re-renders rather than the next lived day.
    markWakeBehind(this.store, "page");
    // THE STORY RESERVE'S ROW, one per day's-end write KEPT under it (a send
    // refused for the held room records none): the room it was held to, and
    // the Core lines that entered the reserve. Its date keeps the base fresh.
    if (reserve !== null) {
      try {
        const date = this.calendarToday();
        this.store.appendEvent({
          name: STORY_RESERVE_EVENT,
          day,
          payload: { by: opts.by, session, bytes, room: reserve.room, full: reserve.full, held: reserve.held, base: reserve.base, core: reserve.core, entered: reserve.entered, first: reserve.first, kept: opts.keepPastRoom === true ? "run-end" : "sent", date },
        });
        if (!this.observer) this.store.setMeta(STORY_RESERVE_LAST_ON_KEY, date);
      } catch {
        /* a measure that cannot be recorded changes nothing */
      }
    }
    // The owner's change to Core moves the reserve's base with it. A session's
    // does not: its additions count as spent, as the reflection's do (a night
    // child calling self_page is a session too, so moving there would ratchet).
    if (opts.by === "owner") this.moveStoryBase(stands?.body ?? null, stored);
    // WHAT THIS WRITE SET DOWN (PG1, 2026-11-09, `set-down.ts`): a nightly
    // door's write only, against the page it replaced (as stored, after the
    // gate, so a redaction is not a drop). A record that fails never costs
    // the page: the page is written, and the ring says why.
    let setDown: SetDownRecord | undefined;
    if (PAGE_HELD_DOORS.includes(opts.by) && stands !== null && existing !== null) {
      try {
        // Of what says a deleted memory nothing is set down: that would be a new memory of the words, which no erase finds.
        // Not what the writer wasn't shown, nor what it says of a line that does stay. Counted now, not as at the delete.
        const seen = new Set(pageClaims(before?.body ?? "").map(claimKey));
        const stood = pageClaims(stands.body);
        const says = this.store.saysHidden(stood);
        const hidden = stood.filter((s, i) => says[i] === true || !seen.has(claimKey(s))).map(claimKey);
        const told = this.store.saysHidden((opts.setDown ?? []).map((n) => JSON.stringify(n)));
        setDown = recordSetDowns(this.store, {
          before: { body: stands.body, version: stands.version, trace: prevTrace },
          after: stored,
          version,
          named: (opts.setDown ?? []).filter((_, i) => told[i] !== true),
          by: opts.by,
          session,
          date: this.calendarToday(),
          day,
          pageId: id,
          claim: defaultClaimFor({ about: "me", kind: "self" }).claim,
          skip: new Set([...pendingKeys(this.store).page, ...hidden]),
          ...(opts.model === undefined ? {} : { model: opts.model }),
        });
        if (setDown.ids.length > 0 || setDown.back.length > 0) {
          this.emit("self.page.set_down", id, { by: opts.by, set: setDown.ids.length, named: setDown.named, unnamed: setDown.unnamed, folded: setDown.folded, reworded: setDown.reworded, back: setDown.back.length });
        }
      } catch (err) {
        this.emit("self.page.set_down.failed", id, { by: opts.by, error: err instanceof Error ? err.name : "unknown" });
        setDown = undefined;
      }
    }
    return {
      written: true,
      reason: existing === null ? "created" : "revised",
      id,
      version,
      bytes,
      gate: null,
      redacted,
      current: null,
      overRoom: bytes > (theirs === 0 ? room : theirs + roomLess(room, theirs)) ? room : null,
      short: sent?.outcome ?? null,
      ...(putBack.length === 0 ? {} : { putBack: putBack.length }),
      ...(traced === null ? {} : { traced: { claims: traced.claims, cited: traced.cited, unmatched: traced.unmatched } }),
      ...(laneKept === null || laneKept.length === 0 ? {} : { laneKept }),
      ...(carried === 0 ? {} : { carried }),
      ...(setDown === undefined ? {} : { setDown }),
    };
  }

  /**
   * WHAT THE PAGE JUST WRITTEN SAYS ABOUT A DELETED MEMORY IN OTHER WORDS (2027-01-02): recorded as at the delete
   * (`mentions.ts`), which found the page as it stood then. The wake leaves it out, the night cuts it, an undo drops the
   * record. Never throws.
   */
  private noteMentions(body: string, trace: StoredTrace | null): void {
    try {
      for (const { id } of this.store.pendingHolds()) {
        const hit = mentionMatcher(this.store, id, this.store.heldProse(id), body);
        const cited = (trace?.claims ?? []).filter((c) => c.cites.includes(id)).map((c) => c.of);
        // What says it in its own words is hidden without a record, and an undo has it, whatever night comes between.
        const quoted = new Set(sayingIt(this.store, id, [body]));
        const page = [...new Set([...pageClaims(body).filter(hit).map(claimKey), ...cited])].filter((k) => !quoted.has(k));
        if (page.length > 0) recordMentions(this.store, id, { ...NO_MENTIONS, page }, this.store.now());
      }
    } catch {
      /* the page is written; what is about it is found at the night's own look */
    }
  }

  /**
   * Before an undo: how many sentences that say this memory the page had since the delete and has no more, as somebody
   * wrote that part anew meanwhile. Earlier versions have them, and the undo's answer says so. Never throws.
   */
  rewrittenWithout(id: string): number {
    try {
      const row = this.pageRowId();
      const at = this.store.pendingHolds().find((h) => h.id === id)?.at;
      if (row === null || at === undefined) return 0;
      const was = this.store.versions(row).filter((v) => v.archived_at >= at).map((v) => v.body);
      const left = this.store.pageTextsWithout(id, was);
      const now = new Set(pageClaims(readStoredPage(this.store)?.body ?? "").map(claimKey));
      const gone = was.flatMap((body, i) => {
        const stays = new Set(pageClaims(left[i] ?? body).map(claimKey));
        return pageClaims(body).map(claimKey).filter((k) => !stays.has(k) && !now.has(k));
      });
      return new Set(gone).size;
    } catch {
      return 0;
    }
  }

  // ── the nightly page writer (S2) ───────────────────────────────────────────

  /**
   * IS A RUN OWED for the day just gone? Pure — it decides, it does not claim.
   *
   * The caller that acts on `due: true` writes the claim with
   * `recordPageWriterRun({ outcome: "asked" | "started" })`, and from then on
   * this says `already-claimed`.
   */
  pageWriterDue(opts: { mode: PageWriterMode; today?: string }): PageWriterDue {
    // The night is ours to decide unless the caller named a day: the LOCAL
    // calendar, held back to a provenance date that has closed (`writer.ts#
    // pageWriterNight`). A caller that passes `today` gets the plain rule.
    const night = opts.today === undefined ? pageWriterNight(this.store, this.dayZone()) : null;
    return pageWriterDue(this.store, {
      mode: opts.mode,
      today: opts.today ?? (night as { today: string }).today,
      ...(night === null ? {} : { about: night.about }),
      observer: this.observer,
      asksPerDay: this.tunables.PAGE_WRITER_ASKS_PER_DAY,
    });
  }

  /**
   * WHAT THE WRITER IS HANDED: the page as it stands, and the day just gone,
   * bounded by `PAGE_WRITER_MEMORY_BYTES` and ordered by salience.
   *
   * `omit` is the CALLER's, exactly as `build`'s is and for the same reason:
   * the caller knows where the composition goes. None is passed by default
   * (2026-10-21); what one hides is counted onto the run's row rather than
   * disappearing.
   *
   * Pure: it reads and composes. Nothing here writes.
   */
  pageWriterInput(opts: {
    about: string;
    today?: string;
    day?: number;
    budgetBytes?: number;
    max?: number;
    omit?: (m: { id: string; protectedRow: boolean }) => boolean;
    /** The day's journal, composed by the caller (2026-10-15, `dream/slices.ts#dayJournal`). */
    journal?: WriterJournal;
    /** Day's end's block (2026-10-23, `self.DAYS_END_INPUT`): the memories with their ids, the moment named. */
    daysEnd?: boolean;
    /** PG1: the set-downs to name, read once by a caller that builds this block more than once. Absent: read here. */
    setDownsBack?: readonly SetDownTouched[];
  }): WriterInput {
    const day = opts.day ?? this.store.livedDay();
    const own = pageFormOf(this.store) === "own";
    // PS1 (`stories.ts`): the day's story nominations lead (every store), and
    // on an own-form store a memory marked me or us gets a head start.
    const nominated = nominatedIds(this.store);
    const picked = dayMemories(this.store, {
      about: opts.about,
      day,
      budgetBytes: opts.budgetBytes ?? this.tunables.PAGE_WRITER_MEMORY_BYTES,
      max: opts.max ?? this.tunables.PAGE_WRITER_MEMORY_MAX,
      ...(opts.omit === undefined ? {} : { omit: opts.omit }),
      ...(nominated.size === 0 ? {} : { nominated }),
      ...(own ? { headStart: (about: string | null) => storyHeadStart(about, true) } : {}),
    });
    const page = this.nightPage();
    const back = opts.setDownsBack ?? this.setDownsBack(page?.body ?? null);
    return {
      about: opts.about,
      today: opts.today ?? this.calendarToday(),
      page,
      ...(back.length === 0 ? {} : { setDownsBack: back }),
      memories: picked.memories,
      dropped: picked.dropped,
      omitted: picked.omitted,
      bytes: picked.bytes,
      ...(opts.journal === undefined ? {} : { journal: opts.journal }),
      ...(opts.daysEnd === true ? { daysEnd: true } : {}),
      // PF1: the store keeps its page's own form (`PAGE_FORM_KEY`); absent on every other store.
      ...(own ? { pageForm: "own" as const } : {}),
    };
  }

  /**
   * THE WAY BACK, FOR DAY'S END (PG1, `set-down.ts#setDownsTouched`):
   * set-downs life touched since, from the sections day's end writes (all
   * of them with the page split off), not on `page` now. Never throws.
   */
  setDownsBack(page: string | null): SetDownTouched[] {
    return setDownsTouched(this.store, { page, lane: SELF_TUNABLES.PAGE_SPLIT ? "rest" : null, core: PAGE_CORE_HEADING });
  }

  /**
   * THE RUN'S DURABLE ROW — the only thing this mechanism writes besides the
   * page, and the page goes through `revisePage` like every other write.
   *
   * An observer records nothing (observer-mode G3: an instrument that logged
   * its own activity would be changing the store it is reading), and an append
   * that will not land costs the ROW and never the run (§5 G7).
   */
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
    /** One row per key, ever. For the rows that would otherwise repeat at every
     *  session start of every day — a deferral has no other bound. */
    dedupKey?: string;
    /** The nightly run's claim (2026-09-28): the session that claimed the night, and the run (its dream). */
    session?: string;
    run?: string;
    /** Day's end's day summary (2026-10-23, lane D2), and the memory ids it rests on. */
    summary?: string;
    summaryCites?: readonly string[];
    /** The writer cited a set-down line, may have opened one asked off, or an earlier row found the summary not apart: never marked. */
    drewOnSetDown?: boolean;
  }): boolean {
    const summary = (run.summary ?? "").trim();
    const claimed = summary.length === 0 ? 0 : (this.pageWriterRuns({ about: run.about }).find((r) => r.outcome === "asked")?.at ?? 0);
    const apart = summary.length > 0 && run.drewOnSetDown !== true && !openedAskedOff(this.store, run.session ?? "", claimed) && setDownHolds(this.store, run.about, summary) === null;
    const day = run.day ?? this.store.livedDay();
    const payload = {
      about: run.about,
      // The date the run HAPPENED on, beside the one it is about: a claim is
      // only in flight while the day that made it is still running. The LOCAL
      // calendar day, because `pageWriterStatus`/`pageWriterClaimOpen` compare
      // it against the local `today` — one clock on both sides of the `<`.
      on: this.calendarToday(),
      mode: run.mode,
      outcome: run.outcome,
      detail: run.detail ?? "",
      bytesBefore: run.bytesBefore ?? 0,
      bytesAfter: run.bytesAfter ?? 0,
      considered: run.considered ?? 0,
      omitted: run.omitted ?? 0,
      ...(run.session === undefined || run.session.length === 0 ? {} : { session: run.session }),
      ...(run.run === undefined || run.run.length === 0 ? {} : { run: run.run }),
      ...(run.summary === undefined || run.summary.trim().length === 0 ? {} : { summary: run.summary, summaryCites: [...(run.summaryCites ?? [])] }),
      ...(summary.length === 0 ? {} : { apart: apart ? hashText(summary) : "no" }),
    };
    if (this.observer) {
      this.emit("self.observer.standdown", undefined, { site: "recordPageWriterRun" });
      return false;
    }
    try {
      this.store.appendEvent({
        name: SELF_PAGE_WRITER_EVENT,
        day,
        payload,
        ...(run.dedupKey === undefined ? {} : { dedupKey: run.dedupKey }),
      });
    } catch {
      this.emit("self.page.writer.unrecorded", undefined, { about: run.about, outcome: run.outcome });
      return false;
    }
    this.emit("self.page.writer.ran", undefined, {
      about: run.about,
      mode: run.mode,
      outcome: run.outcome,
      bytesAfter: payload.bytesAfter,
    });
    return true;
  }

  /** How a date came out, with the derivation named. Pure. */
  pageWriterStatus(about: string, today?: string): PageWriterStatus {
    return pageWriterStatus(this.store, about, today ?? this.calendarToday());
  }

  /** Every recorded attempt, newest first. Pure. */
  pageWriterRuns(opts: { about?: string; limit?: number } = {}): PageWriterRun[] {
    return pageWriterRuns(this.store, opts);
  }

  /** Is that night's claim still open — the question the page's door asks
   *  before it writes `by: "writer"` on a revision. Pure. */
  pageWriterClaimOpen(about: string, today?: string): boolean {
    return pageWriterClaimOpen(this.store, about, today ?? this.calendarToday());
  }

  /** The nightly run's open claim for this session, or null (2026-09-28). Pure. */
  nightClaimFor(session: string, today?: string): PageWriterRun | null {
    return nightClaimFor(this.store, session, today ?? this.calendarToday());
  }

  /**
   * UNWRITE THE PAGE — the owner's door, and only the owner's.
   *
   * The adversarial review found the dead end: `revisePage("")` refuses as
   * `empty`, the dashboard is read-only, and the only affordance an owner had
   * for "stop leading my wake with this page" was `counterparts remove <id>` —
   * which tombstones the row and, until the `schemas/` skip lands, leaves a
   * store that will not open at all. This is the door that removal was standing
   * in for.
   *
   * **How "no page" is represented, and why.** ONE ROW FOR THE LIFE OF THE PAGE:
   * the clear is an ordinary REVISION — so the body it replaces becomes an
   * ordinary version, attributed like every other — to a fixed cleared-body line,
   * with `meta.cleared` set. The row stays live and keeps its whole version
   * chain. `readSelfPage` returns null for a cleared row, so every reader — the
   * wake, the doctor, the dashboard, the MCP read, the console — sees a store
   * with no page and the wake goes back to its empty-page behaviour exactly as
   * if none had ever been written. The next write or restore revises the SAME
   * row and drops the flag.
   *
   * The first design archived the row instead, and the second review proved what
   * that cost: `revisePage` finds live rows, so the next write — including the
   * `--restore <seq>` the clear message itself recommends — minted a fresh row
   * and orphaned four versions with full attribution on a row no surface could
   * reach. The undo mechanism closed behind the owner as he walked through it.
   * Deleting was never available (not a verb `store/` has, on purpose), and
   * blanking the body would leave a live page whose text is a placeholder, which
   * is the "empty is a valid state" failure the bootstrap line exists to avoid
   * (§1 G5): a page that says nothing and a store with no page must not render
   * the same. The flag is what tells those two apart.
   *
   * It is the owner's door alone: no MCP tool reaches it. A session that could
   * unwrite the page could erase the self between two turns, and nothing about
   * a session's judgement in the moment earns that.
   */
  clearPage(opts: { reason: string; day?: number }): PageRevision {
    return this.store.door(() => this.clearPageIn(opts));
  }

  private clearPageIn(opts: { reason: string; day?: number }): PageRevision {
    opts = { ...opts, reason: redactSecrets(opts.reason) };
    const day = opts.day ?? this.store.livedDay();
    const none = {
      id: null,
      version: null,
      bytes: 0,
      gate: null,
      redacted: null,
      current: null,
      overRoom: null,
      short: null,
    } as const;
    if (this.observer) {
      this.emit("self.observer.standdown", undefined, { site: "clearPage" });
      return { ...none, written: false, reason: "observer" };
    }
    const page = readSelfPage(this.store);
    if (page === null) return { ...none, written: false, reason: "empty" };
    // `revise` archives what was there FIRST, so the page that was cleared is a
    // version on this same row and `--restore <seq>` reaches it — with its
    // short version, which goes with it (2026-10-10), and its trace (review
    // of #550: the same words written after a clear start untraced).
    const version = this.store.revise(page.id, {
      body: PAGE_CLEARED_BODY,
      meta: {
        [PAGE_META_REASON]: opts.reason,
        [PAGE_META_CLEARED]: { on: this.store.today(), reason: opts.reason },
        [PAGE_META_SHORT]: null,
        [PAGE_META_TRACE]: null,
      },
      reason: opts.reason,
    });
    this.store.appendEvent({
      name: SELF_PAGE_REVISED_EVENT,
      day,
      ref: page.id,
      payload: {
        by: "owner",
        session: null,
        reason: opts.reason,
        cleared: true,
        bytes: page.bytes,
        version,
        created: false,
        limit: this.tunables.PAGE_MAX_BYTES,
      },
    });
    this.emit("self.page.revised", page.id, { by: "owner", cleared: true, version });
    markWakeBehind(this.store, "page");
    return { ...none, written: true, reason: "cleared", id: page.id, version, bytes: page.bytes };
  }

  /**
   * The page as the wake will print it — on the first rung of its ladder that
   * fits — and how much of `lend` it took to fit. Null when there is no page.
   * Pure.
   *
   * THE LADDER (2026-10-10, `briefing.ts#PageRung`), every rung whole text:
   * the page; the short version its writer wrote with this text; each `##`
   * section's heading and first sentence; the headings alone; one line. The
   * first four carry a top line (what this is, the page's size, the exact
   * line it ends with, both doors) and that end line after the dateline, all
   * counted (`pageBlockBytes`). #358 had two rungs, the page or the line; the
   * owner's page kept landing a few hundred bytes past the room, and a
   * session woke to one line about itself.
   *
   * THE ROOM is the caller's ceiling LESS the furniture that wake will wrap
   * the page in (`PAGE_FLOOR_RESERVE_BYTES`), and not the whole ceiling: the
   * page is furniture the trim loop cannot pop, so a page sized against the
   * whole budget puts the composition over it with nothing left to trim
   * (adversarial review B2). NOT CUT FOR THE LANES BESIDE IT (review of #350):
   * they give way to it — "Still open" gets its first item out of the other
   * lanes (`briefing.ts#keepFirstOpen`), never out of the page.
   *
   * IT BORROWS BEFORE IT STEPS DOWN (review of #358, kept): each rung that
   * does not fit is tried again with `lend` — the room the delivery holds for
   * "Work here", the first thing that gives way in `keepFirstOpen` too —
   * before the next rung down; it takes only what it needs (`took`), the rest
   * is still "Still open"'s. The page is worth more than a directory's work
   * lines, and so is the writer's own short version.
   *
   * `NO_ROOM` when not even the line fits, and not `null`: a page that does
   * not FIT and a page that does not EXIST must not reach the renderer as the
   * same thing — with `PAGE_EMPTY_SHOWS_LIST` off, `null` made a store that
   * HAS a page print "no page has been written here yet" (adversarial review
   * MINOR-D). A ceiling that small has every lane empty too, and the floor's
   * own over-budget tripwire is left for a host that really is misconfigured.
   *
   * `below` (2026-10-10): only the rungs after that one — the page stepping
   * down to give its borrowing back to a plain reminder due the day the wake
   * is read (`build`, `briefing.ts#ROOM_ORDER`).
   */
  private pageBlock(budgetBytes: number, lend = 0, below?: PageRung, shortPastRoom: boolean = this.tunables.PAGE_SHORT_PAST_ROOM): { block: PageBlock | typeof NO_ROOM | null; took: number } {
    const page = this.wakePage();
    if (page === null) return { block: null, took: 0 };
    const dateline = pageDateline(
      page.revisedOn,
      this.pageStale(page),
      this.tunables.PAGE_STALE_DAYS,
      this.store.today(),
    );
    // THE PAGE'S OWN "LAST REVISED" LINE IS NOT PRINTED (2026-10-09): the
    // dateline above is the wake's, and a page that carried one of its own
    // printed two. A page that is nothing else is printed as it is. Nor the
    // wake's own frame around it, copied in from an older wake (review of
    // #363, `ownWords`): the frame below is this wake's.
    const own = ownWords(page.body);
    const body = own.body.length === 0 ? page.body : own.body;
    const wholeBytes = byteLength(body);
    const room = budgetBytes - PAGE_FLOOR_RESERVE_BYTES;
    const outline = pageOutline(body);
    const rung = (r: PageRung, text: string | null): PageBlock | null =>
      text === null || text.trim().length === 0
        ? null
        : {
            text,
            top: pageTopLine(r, wholeBytes),
            end: pageEndLine(r),
            dateline: r === "line" ? null : dateline,
            rung: r,
            truncated: r !== "whole",
            wholeBytes,
          };
    // PAST ITS ROOM, THE SHORT VERSION FIRST (2026-10-20, `PAGE_SHORT_PAST_ROOM`,
    // with the nightly writers held to the room). The room is the page's
    // target, a thousand bytes under what the wake can print whole, so that
    // the lanes beside it have room (the wake trims, 2026-10-16). Until now a
    // page past it printed whole whenever it fit at all, and the short version
    // its writer was asked for was never read at the default ceiling: a 4,956-
    // byte page took its extra 356 bytes out of the lanes. With a short version
    // written with this text, that is what the wake shows; with none, the page
    // whole when it fits, as before. The ladder below is unchanged.
    const shortFirst = shortPastRoom && page.short !== null && wholeBytes > this.tunables.PAGE_ROOM_BYTES;
    const ladder = [
      shortFirst ? null : rung("whole", body),
      rung("short", page.short?.body ?? null),
      rung("outline", outlineText(outline)),
      rung("headings", headingsText(outline)),
      rung("line", pageTooLargeLine(wholeBytes)),
    ].filter((b): b is PageBlock => b !== null);
    const from = below === undefined ? 0 : ladder.findIndex((b) => b.rung === below) + 1;
    for (const block of ladder.slice(from)) {
      const cost = pageBlockBytes(block);
      if (cost <= room) return { block, took: 0 };
      if (lend > 0 && cost <= room + lend) return { block, took: cost - room };
    }
    return { block: NO_ROOM, took: 0 };
  }

  /**
   * THE SCHEDULED RECONCILER (contract §5 G12). Every derived surface owes one,
   * and "a script the owner runs occasionally" is not one: v1's identity index
   * was seeded once and the routine that would have added newly-formed elements
   * was never called at a boundary, so elements formed after seed day were
   * invisible at cold start until a human remembered to run something.
   *
   * This is that call. It re-ranks from the live store, re-composes, and
   * republishes — so a briefing cannot be stale by more than one boundary, by
   * construction rather than by diligence.
   */
  boundary(req: BoundaryRequest): BoundaryResult {
    if (req.identityCore !== undefined) this.ensureIdentityCore(req.identityCore);
    // THE REMOVAL RECORD AS THIS COMPOSE SAW IT (WS1), read BEFORE it: a hold
    // that lands while the lanes are read is past the stamp, so the bundle
    // that may still carry its words reads as stale (`briefingStale`).
    const removals = this.store.removalSeq();
    const { briefing, lanes } = this.buildWithLanes(req);
    const schema = schemaBytes(this.store, req.day, this.tunables);
    const hash = hashText(briefing.text);

    for (const t of briefing.trimmed) {
      this.emit("self.briefing.trim", t.id, { lane: t.lane, strength: round(t.strength) });
    }
    this.emit("self.briefing.rendered", undefined, {
      day: req.day,
      bytes: briefing.bytes,
      budget: briefing.budgetBytes,
      elements: briefing.elements,
      identity: briefing.counts.identity,
      craft: briefing.counts.craft,
      threads: briefing.counts.threads,
      hints: briefing.counts.hints,
      horizon: briefing.counts.horizon,
      trimmed: briefing.trimmed.length,
      // WHICH IDS EACH LANE KEPT (F1, 2026-10-30), for the durable row; this
      // ring's fields are flat, so a list goes as `untoldLanes` does.
      ...Object.fromEntries(
        LANE_ORDER.filter((l) => briefing.kept[l].length > 0).map((l) => [`kept:${l}`, briefing.kept[l].slice(0, BRIEFING_KEPT_LOG_CAP).join(",")] as const),
      ),
      // WHAT THE WAKE COUNTS RATHER THAN LISTS, AND WHAT IT LEFT UNSAID
      // (2026-10-12): `counted` is the step-downs ("N more", a collapsed or
      // the folded line), never a fault; `untold` is ids no line names —
      // a silent drop, which doctor's Wake line reads in red.
      counted: Object.values(briefing.more).reduce((n, k) => n + (k ?? 0), 0),
      folded: briefing.folded,
      untold: Object.values(briefing.untold).reduce((n, k) => n + (k ?? 0), 0),
      untoldLanes: LANE_ORDER.filter((l) => (briefing.untold[l] ?? 0) > 0).join(","),
      // "Nearby" left uncounted by rank: a step-down, not a drop (2026-10-12).
      quiet: Object.values(briefing.quiet).reduce((n, k) => n + (k ?? 0), 0),
      // WHETHER THE PAGE RENDERED, AND WHETHER IT WAS CUT. Zero and false mean
      // "no page in this render", which is what a store with none looks like;
      // without these a wake led by a 6 KB page and a wake led by nothing are
      // the same row, and the cut is the thing nobody would otherwise see.
      page: briefing.page?.bytes ?? 0,
      pageWhole: briefing.page?.wholeBytes ?? 0,
      pageTruncated: briefing.page?.truncated ?? false,
      // WHICH RUNG OF ITS LADDER IT PRINTED ON (2026-10-10) — what doctor's
      // Self page line reports. "none": a page this ceiling had no room to
      // say a word about; "": no page at all.
      pageRung: briefing.page?.rung ?? (this.page() === null ? "" : "none"),
      hash,
    });
    // A budget gets an event when APPROACHED and an event when crossed; a number
    // in a log is not a monitor (scar §2.4).
    if (briefing.pressure) {
      this.emit("self.briefing.pressure", undefined, {
        bytes: briefing.bytes,
        budget: briefing.budgetBytes,
      });
    }
    if (briefing.overBudget) {
      this.emit("self.briefing.overbudget", undefined, {
        bytes: briefing.bytes,
        budget: briefing.budgetBytes,
        floor: true,
      });
    }
    if (schema.quarantined > 0) {
      // The F8 quarantine, observable: a stood-aside row is counted, never
      // silently absent (scar §2.4).
      this.emit("self.schema.quarantined", undefined, {
        count: schema.quarantined,
        bytes: schema.quarantinedBytes,
      });
    }
    if (schema.pressure) {
      this.emit("self.schema.pressure", undefined, {
        bytes: schema.bytes,
        at: schema.pressureAt,
        elements: schema.elements,
      });
    }
    if (schema.tripped) {
      this.emit("self.schema.tripped", undefined, {
        bytes: schema.bytes,
        trip: schema.trip,
        elements: schema.elements,
      });
    }

    if (this.observer) {
      // An instrument composes and reports; it deposits nothing (scar E7).
      this.emit("self.observer.standdown", undefined, { site: "boundary:publish" });
      return { briefing, schema, published: false, reason: "observer", hash };
    }

    // ONE TRANSACTION for the bundle and what is read beside it (2026-10-10):
    // what this bundle lists as still open, so the delivery's "since" line
    // does not name it again (review of #332) — written at every publish, an
    // empty lane included, so it never describes an older bundle — and what it
    // showed of the stateful lanes and in what room, with the bundle's hash,
    // so a session start assembles around THIS bundle or not at all
    // (`assemble`).
    this.store.setMetaMany([
      [BRIEFING_KEY, briefing.text],
      [THREADS_SHOWN_KEY, JSON.stringify(briefing.kept.threads)],
      [WAKE_SHOWN_KEY, JSON.stringify(shownRecord(briefing, lanes, req, hash))],
      [BRIEFING_REMOVALS_KEY, removalStamp(removals, hash)],
    ]);
    // The rotation's memory: the identity ids this bundle KEPT, stamped with
    // the day. Kept, not ranked — an element the budget trimmed did not render
    // and keeps its place at the front of the next rotation.
    if (briefing.kept.identity.length > 0) {
      this.store.setMetaMany(
        briefing.kept.identity.map((id) => [`${RENDERED_PREFIX}${id}`, String(req.day)] as const),
      );
    }
    this.emit("self.briefing.published", undefined, { bytes: briefing.bytes, hash });
    // WHAT THE HINTS LANE SHOWED (v8, 2026-09-26): the kept hint ids, each with
    // the habituation load this showing leaves (`identity.ts#hintReading`), so
    // the next render rotates, and so a use while a memory is showing is known
    // not to be a return (physics §5.11). Kept, not ranked — as for identity.
    // Every other open showing is closed today. After the publish, and never
    // allowed to fail it.
    try {
      const displays = this.store.wakeDisplays();
      const kept = briefing.kept.hints.map((id) => ({
        id,
        load: hintReading(this.store.physicsOf(id), displays.get(id), req.day, this.tunables).nextLoad,
      }));
      this.store.recordHintDisplay(req.day, kept);
    } catch (err) {
      this.emit("self.hints.display.failed", undefined, { error: err instanceof Error ? err.name : "UNKNOWN" });
    }
    // THE JOURNAL'S BACKFILL (F6), and this is the only place it runs.
    //
    // A store whose `journal/` was deleted — or one whose episodes predate this
    // code, which is every store that existed before today — gets its copies
    // back here, a bounded handful per pass. It is AFTER the publish on purpose:
    // the briefing is this method's job and a slow disk must not be able to
    // delay it.
    //
    // WHERE THIS RUNS: `Self.boundary` is the consolidation cycle's last content
    // write, through `core/briefing.ts#selfRenderer` — so this is the DETACHED
    // WORKER, not the session's Stop hook (that calls `Counterpart.boundary`,
    // which is a different method). Bounded twice all the same, because the
    // worker is watchdogged and shares its cycle with decay, dedup and the
    // prune. The honest consequence is in `journal-file.ts`: a long-standing
    // store fills over many worker runs, and the chapter door is what keeps a
    // live one current.
    this.backfillJournal(req.day);
    return { briefing, schema, published: true, reason: "published", hash };
  }

  /**
   * Fill in missing journal files, a bounded pass. Never throws; an observer
   * never reaches it (the publish arm above returns first).
   */
  private backfillJournal(day: number): void {
    try {
      // First, and not on the pass's budget: what a delete cut from a chapter and its file still says.
      const cut = syncCutCopies(this.store, [MENTION_CUT_REVISE_REASON, TITLE_CUT_REASON, TITLE_RESTORE_REASON]);
      for (const result of cut) noteJournalCopy(this.store, result, { day, site: "cut" });
      if (cut.length > 0) this.emit("self.journal.cut", undefined, { files: cut.length, failed: cut.filter((r) => r.outcome === "failed").length });
    } catch {
      /* the next boundary's */
    }
    try {
      const report = backfillJournalCopies(this.store);
      for (const result of report.results) {
        noteJournalCopy(this.store, result, { day, site: "backfill" });
      }
      if (report.written > 0 || report.failed > 0 || report.sweptTemps > 0) {
        this.emit("self.journal.backfill", undefined, {
          written: report.written,
          failed: report.failed,
          swept: report.sweptTemps,
          more: report.more,
        });
      }
    } catch {
      /* a derived copy never takes a boundary down (§1.5) */
    }
  }

  /**
   * WAKE: read what the previous boundary published, and verify it. No model, no
   * network, no ranking, no write — and observers receive it unchanged (§1 G8).
   *
   * Failure is never silence and never a lie: a store that has published nothing
   * gets the honest bootstrap line, and a store whose bundle is present but
   * damaged gets the bundle it has, flagged, because printing "initializing" over
   * a full store is the identity-amnesia failure this guarantee exists for.
   *
   * **The one cost, named:** a caller asking for a delivery preface also buys two
   * meta reads and one `COUNT(*)` — the store's size is a delivery-time fact and
   * a bundle rendered yesterday cannot state it. Still no ranking, no prose read,
   * no model and no write; the cost is a single aggregate, not O(store) prose,
   * and a caller that passes nothing pays exactly the old one meta row
   * (INTERFACE-GAPS #2).
   *
   * `hintKeptOut` (P1, 2026-10-25): a delivery of the PUBLISHED bundle — no
   * `assembled` text — takes the reader's "Might be relevant" read the
   * assembly takes (`AssembleRequest.hintKeptOut`), through
   * `briefing-delivery.ts#hintsForReader`. Not applied to a read that is not
   * a delivery (the owner's dashboard), nor to an assembled wake, which
   * applied it already.
   *
   * `dayForms` (review of P1, 2026-10-25; INTERFACE-GAPS §14): on the same
   * road, the published Yesterday line — every folder's chapter titles, for
   * no reader — is replaced by this reader's gated line, widest form first
   * (`Counterpart#yesterdayFor` with a reader), through
   * `briefing-delivery.ts#dayLineForReader`; none given or none that fits,
   * and the line is not printed. Asked only on this road.
   *
   * Either read throwing delivers nothing (fail closed): the bundle it was
   * reading for cannot be shown unread.
   */
  wake(delivery?: WakeDelivery, assembled?: string, hintKeptOut?: (id: string) => boolean, dayForms?: () => readonly string[], comingUp?: (listed: readonly string[]) => readonly string[]): WakeResult {
    // A wake ASSEMBLED at session start (`assemble`, 2026-10-10) is delivered
    // in place of the published one, with the same preface and tense.
    let raw = assembled ?? this.publishedText();
    // THE PUBLISHED BUNDLE, FOR THIS READER (P1): its hints were chosen
    // store-wide; what this reader may not be shown is taken out before the
    // preface, matched to its lines by the record published beside it when
    // that record speaks for this very bundle.
    let hintsOut: { lines: number; ids: number; blind: boolean } | null = null;
    let dayLine: boolean | null = null;
    if (assembled === undefined && delivery !== undefined && (hintKeptOut !== undefined || dayForms !== undefined) && raw !== undefined && raw.length > 0) {
      try {
        if (hintKeptOut !== undefined) {
          const shown = wakeShown(this.store);
          const reader = hintsForReader(raw, shown !== null && shown.hash === hashText(raw) ? shown.hints : null, hintKeptOut);
          if (reader.text !== raw) {
            raw = reader.text;
            hintsOut = { lines: reader.lines, ids: reader.ids, blind: reader.blind };
          }
        }
        if (dayForms !== undefined) {
          const day = dayLineForReader(raw, dayForms());
          raw = day.text;
          dayLine = day.changed;
        }
        // "Coming up" with what is ahead, on a host that asks for it (`counterpart-coming-up-lane.ts`, 2026-12-22).
        if (comingUp !== undefined) raw = comingUpForReader(raw, comingUp);
      } catch (err) {
        this.emit("self.wake.reader.failed", undefined, { code: err instanceof Error ? err.name : "unknown" });
        raw = undefined;
      }
    }
    if (raw === undefined) {
      this.emit("self.wake", undefined, { ok: false, reason: "absent", bytes: 0 });
      return {
        text: BOOTSTRAP,
        ok: false,
        reason: "absent",
        bytes: byteLength(BOOTSTRAP),
        sentinel: null,
        reading: null,
        preface: null,
      };
    }
    if (raw.length === 0) {
      // An empty read is an ERROR, never a silently-valid state (§1 G5).
      this.emit("self.wake", undefined, { ok: false, reason: "empty-read", bytes: 0 });
      return {
        text: BOOTSTRAP,
        ok: false,
        reason: "empty-read",
        bytes: 0,
        sentinel: null,
        reading: null,
        preface: null,
      };
    }
    const reading = readSentinel(raw);
    const reason: WakeReason = !reading.present
      ? "sentinel-missing"
      : reading.intact
        ? "delivered"
        : "sentinel-mismatch";
    // THE DELIVERY PREFACE, composed here and never at the boundary: which
    // system this is, which lived day, today's date, how big the store is now.
    // A damaged bundle is delivered exactly as found — `applyPreface` refuses to
    // rewrite a byte count that is already telling the truth about damage.
    const preface =
      delivery === undefined || reason !== "delivered"
        ? null
        : prefaceLine({
            system: WAKE_SYSTEM,
            day: this.store.livedDay(),
            ...(delivery.date === undefined ? {} : { date: delivery.date }),
            // The lived memories are the number; the starter notes are said apart (S1; ROADMAP, 11-03).
            memories: this.store.countMemories({ type: "memory", archived: false, notSource: TOLD_SOURCE }),
            starter: this.store.countMemories({ type: "memory", archived: false, source: TOLD_SOURCE }),
            // THE SECOND NUMBER, and it is recall's own denominator (U4): the
            // same filter minus the type clause, so "live rows" here and
            // `storeSize` there cannot mean two things.
            liveRows: this.store.countMemories({ archived: false }),
            ...(assembled === undefined ? {} : { assembled: true }),
          });
    // THE TENSE, at the same moment and from the same date (2026-10-09): an
    // Arriving line whose date is behind the person's today says it WAS due —
    // in what the preface's reserve leaves: the line itself, its newline, and
    // one more digit in each of the two byte counts the splice re-solves.
    const body =
      preface === null || delivery?.date === undefined
        ? raw
        : arrivingTense(raw, delivery.date, PREFACE_RESERVE_BYTES - byteLength(preface) - 1 - 2);
    // Only through the splice: a bundle `applyPreface` will not rewrite (an
    // opening line it does not recognise) is delivered exactly as found, and a
    // tensed body there would carry byte counts that no longer describe it
    // (review2 of #350).
    const spliced = preface === null ? null : applyPreface(body, preface);
    const delivered = preface === null || spliced === null || spliced.applied ? spliced : applyPreface(raw, preface);
    this.emit("self.wake", undefined, {
      ok: reason === "delivered",
      reason,
      bytes: delivered?.bytes ?? reading.actualBytes,
      stated: reading.statedBytes,
      elements: reading.statedElements,
      preface: delivered?.applied ?? false,
      ...(hintsOut === null ? {} : { hintsKeptOut: hintsOut.lines + hintsOut.ids, hintsBlind: hintsOut.blind }),
      ...(dayLine === true ? { dayLineForReader: true } : {}),
    });
    return {
      text: delivered?.text ?? raw,
      ok: reason === "delivered",
      reason,
      bytes: delivered?.bytes ?? reading.actualBytes,
      sentinel: delivered?.sentinel ?? reading.line,
      reading,
      preface: delivered?.applied === true ? preface : null,
    };
  }

  /**
   * The DELIVERY-side event, distinct from the render-side one (scar §2.3: "we
   * rendered it" is not "they received it"). v1 shipped eleven days of truncated
   * wakes because only the render was instrumented.
   *
   * The host calls this with what it saw where the wake's last line should be:
   * the expectation when that is what stood there, `null` when nothing did, and
   * some other string when something else did. The adapter that reads a
   * transcript passes `""` for that third case on purpose — the text around a
   * sentinel found inside a bundle is the owner's memories, and this seam needs
   * the verdict, not the line.
   */
  noteDelivered(sentinelSeen: string | null, expected: string | null): boolean {
    const ok = expected !== null && sentinelSeen === expected;
    this.emit("self.wake.delivered", undefined, {
      ok,
      sawSentinel: sentinelSeen !== null,
      expected: expected !== null,
    });
    return ok;
  }

  // ── identity, enumerated ─────────────────────────────────────────────────

  /**
   * The identity band and the protected set, side by side (constitution 16, scar
   * §2.19: everything permanent is enumerable on demand — a list, not a cadence).
   * Reads are pure: this writes nothing and logs nothing (§14.1 G8).
   */
  enumerate(day?: number): Enumeration {
    return enumerate(this.store, day ?? this.store.livedDay());
  }

  /**
   * Mint the identity core's home row, once, in the shape `schemas/` indexes:
   * `type: "schema"`, `kind: "self"`, `meta: { role: "entity", name, aliases }`
   * (schemas/INTERFACE-GAPS #5). Idempotent — a second call returns the existing
   * row and mints nothing, because a second identity core is a category error no
   * evidence could justify.
   *
   * The NAME is the caller's: this module will not invent one, and there is no
   * default. `boundary({ identityCore })` is the door that reaches this, so it is
   * not a method waiting for someone to remember it (scar §2.17).
   */
  ensureIdentityCore(spec: IdentityCoreSpec): { id: string | null; created: boolean; reason: "created" | "exists" | "observer" | "no-name" } {
    const existing = findIdentityCore(this.store);
    if (existing !== null) return { id: existing, created: false, reason: "exists" };
    if (spec.name.trim().length === 0) {
      this.emit("self.core.skipped", undefined, { reason: "no-name" });
      return { id: null, created: false, reason: "no-name" };
    }
    if (this.observer) {
      this.emit("self.observer.standdown", undefined, { site: "ensureIdentityCore" });
      return { id: null, created: false, reason: "observer" };
    }
    // Empty except its names: birth creates a PLACE for memories to attach,
    // never a claim about what is true of the thing.
    const id = this.store.put({
      type: "schema",
      kind: "self",
      title: spec.name,
      body: spec.name,
      meta: {
        role: IDENTITY_CORE_ROLE,
        name: spec.name,
        aliases: [...(spec.aliases ?? [])],
      },
    });
    this.emit("self.core.minted", id, { aliases: (spec.aliases ?? []).length });
    return { id, created: true, reason: "created" };
  }

  /** The standing self-schema counter (contract §5 G4). Pure; `boundary()` emits. */
  schemaBytes(day?: number): SchemaBytesReport {
    return schemaBytes(this.store, day ?? this.store.livedDay(), this.tunables);
  }

  // ── freeze, but keep counting ────────────────────────────────────────────

  /**
   * One walk, one event, one withheld movement.
   *
   * Everything before the single `if` is identical in both arms — resolution,
   * kind lookup, the strength reading, the counter, the event — because a frozen
   * rate measured on a different denominator would not be comparable to the live
   * one, and comparability is the whole reason the freeze keeps counting.
   */
  noteSelfConfirmation(occasion: ClaimOccasion): ClaimOutcome {
    const day = occasion.day ?? this.store.livedDay();
    const tier: UseTier = occasion.tier ?? "referenced";

    // G8: the freeze is decided on the RESOLVED element, so a confirmation
    // addressed to a superseded id still freezes.
    let resolvedId: string;
    try {
      resolvedId = this.store.resolve(occasion.elementId);
    } catch {
      this.emit("self.claim.unresolved", occasion.elementId, {
        source: occasion.source,
        direction: occasion.direction,
      });
      return {
        frozen: false,
        reason: "unresolved",
        resolvedId: null,
        kind: null,
        band: null,
        reinforced: false,
        credit: null,
        strengthBefore: null,
        strengthAfter: null,
        count: 0,
      };
    }

    const before = this.store.physicsOf(resolvedId);
    const row = this.store.row(resolvedId);
    const band: Band = row?.band ?? "episodic";
    const kind = before.kind;
    const verdict: FreezeVerdict = decide(kind, occasion.source, occasion.direction);
    const strengthBefore = strength(before, day);

    // Softening is untouched on every kind (§14.2 G3, contract §5 G6) — and it
    // is not reinforcement, so it never moves through here: the verdict says
    // `live-softening` and the revision path (physics' pressure accumulator) is
    // the caller's next stop, unimpeded. Freezing both directions would make the
    // identity model unrevisable in both.
    const wouldMove = occasion.direction === "confirm";
    const credit =
      !verdict.frozen && wouldMove && !this.observer
        ? this.store.reinforce(resolvedId, day, tier, { session: occasion.session ?? null })
        : null;

    const after = this.store.physicsOf(resolvedId);
    const count = this.bumpCount(kind, verdict.frozen);

    // The SAME event, from both arms, with a frozen marker: the event IS the
    // measurement; the movement is what is withheld (§14.2 G4, scar §2.4).
    this.emit("self.claim.repeat", resolvedId, {
      frozen: verdict.frozen,
      reason: this.observer ? "observer" : verdict.reason,
      kind,
      band,
      source: occasion.source,
      direction: occasion.direction,
      tier,
      day,
      addressed: occasion.elementId === resolvedId ? "direct" : "forwarded",
      reinforced: credit?.credited === true,
      count,
    });
    if (this.observer) {
      this.emit("self.observer.standdown", resolvedId, { site: "noteSelfConfirmation" });
    }

    return {
      frozen: verdict.frozen,
      reason: this.observer ? "observer" : verdict.reason,
      resolvedId,
      kind,
      band,
      reinforced: credit?.credited === true,
      credit,
      strengthBefore,
      strengthAfter: strength(after, day),
      count,
    };
  }

  /** Every claim counter, frozen and live, by kind. A read: writes nothing. */
  claimCounts(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const kind of ["self", "skill", "person", "entity", "place", "fact"] as const) {
      for (const frozen of [true, false]) {
        const key = counterKey(kind, frozen);
        const value = this.observer
          ? (this.volatileCounts.get(key) ?? 0)
          : Number(this.store.getMeta(key) ?? "0");
        if (value > 0) out[key] = value;
      }
    }
    return out;
  }

  // ── episodes ─────────────────────────────────────────────────────────────

  episodeState(sessionId: string, day?: number): EpisodeState {
    const d = day ?? this.store.livedDay();
    if (this.observer) {
      return this.volatileState.get(sessionId) ?? freshEpisodeState(sessionId, d);
    }
    return loadEpisodeState(this.store, sessionId, d).state;
  }

  /** The state a chapter is appended by. An entry the person deleted (held or erased) takes no more chapters: the state
   *  forgets it, so the next one starts a new entry (2026-12-23). Read here, not in `episodeState`, so an undo before
   *  any new chapter still finds the old entry the session's own. */
  private openEntryState(sessionId: string, day: number): EpisodeState {
    const state = this.episodeState(sessionId, day);
    if (state.episodeId === null || !this.store.deniedIds().includes(state.episodeId)) return state;
    return { ...state, episodeId: null, chapters: 0, ingestedKey: null, ingestedMemoryId: null, firstIngestDay: null };
  }

  /** Pure: is a chapter due? No state advances, nothing is written. Reads the
   *  watermark `openChapter` would re-base to, so the two agree. */
  askDue(sessionId: string, substance: Substance, day?: number, opts: PaceOptions = {}): AskVerdict {
    const d = day ?? this.store.livedDay();
    return askDue(this.pacedState(sessionId, substance, d, opts).state, substance, this.tunables, {
      observer: this.observer,
      today: this.calendarToday(),
      unwritten: opts.unwritten ?? null,
    });
  }

  /** The session's state as the pacer should read it: re-based when it carries
   *  an old-counting watermark (`rebasedWatermark`), unless the caller says the
   *  substance is not a real count. */
  private pacedState(
    sessionId: string,
    substance: Substance,
    day: number,
    opts: PaceOptions,
  ): { state: EpisodeState; rebased: boolean } {
    const state = this.episodeState(sessionId, day);
    if (opts.rebase === false || sessionId.trim().length === 0) return { state, rebased: false };
    const rebased = rebasedWatermark(state, substance);
    return rebased === null ? { state, rebased: false } : { state: rebased, rebased: true };
  }

  /**
   * Ask for a chapter — ONE ask, and **the advance is committed before the ask
   * blocks** (§13 G3–G4), so a crash cannot re-ask in a loop. The state write
   * happens here, before the caller ever hands the text to a model.
   */
  openChapter(sessionId: string, substance: Substance, day?: number, opts: PaceOptions = {}): ChapterAsk {
    const d = day ?? this.store.livedDay();
    // The CALENDAR day the allowance is charged to, read once so the verdict and
    // the advance cannot straddle midnight (`episodes.ts#asksSpentOn` carries
    // why it is the calendar date and not the lived one). LOCAL midnight since
    // 2026-09-23 (`calendar.ts`), not UTC's.
    const today = this.calendarToday();
    // Persisted once, whether or not an ask is due, so a watermark left by an
    // older counting rule cannot hold the re-ask off (`rebasedWatermark`).
    const paced = this.pacedState(sessionId, substance, d, opts);
    const state = paced.state;
    if (paced.rebased) {
      this.emit("self.episode.rebased", sessionId, {
        fromTurns: this.episodeState(sessionId, d).askedAtTurns,
        toTurns: state.askedAtTurns,
      });
      this.persistState(state, "rebase");
    }
    const verdict = askDue(state, substance, this.tunables, {
      observer: this.observer,
      today,
      unwritten: opts.unwritten ?? null,
    });
    if (!verdict.due) {
      this.emit("self.episode.ask.skipped", sessionId, {
        reason: verdict.reason,
        chapter: verdict.chapter,
        sinceTurns: verdict.sinceTurns,
        sinceBytes: verdict.sinceBytes,
      });
      return { asked: false, verdict, ask: null, chapter: verdict.chapter };
    }
    // The ask count advances; the CHAPTER count does not. What the model wrote
    // is the only thing that may claim to be a chapter (2026-09-04: the hook's
    // count ran to 7 while the episode held none).
    const advanced: EpisodeState = {
      ...state,
      asks: state.asks + 1,
      asksToday: asksSpentOn(state, today) + 1,
      asksDay: today,
      // WHEN, as well as how many: the third arm counts its half hour and its
      // new pieces from here (`PaceOptions.unwritten`, 2026-09-30).
      lastAskAt: this.store.now(),
      askedAtTurns: substance.turns,
      askedAtBytes: substance.bytes,
      lastDay: d,
    };
    this.persistState(advanced, "openChapter");
    this.emit("self.episode.ask", sessionId, {
      chapter: verdict.chapter,
      reason: verdict.reason,
      turns: substance.turns,
      bytes: substance.bytes,
      // Asks THIS SESSION has raised in its whole life, and the ones it has
      // spent TODAY — the second is the one `MAX_ASKS_PER_SESSION` refuses on,
      // so the distance to the cap is readable in the ring. How many asks a
      // calendar DATE held ACROSS sessions is a question the durable
      // `adapter.ask` rows answer, each stamped with its date and outcome; no
      // second counter is kept for it.
      asks: advanced.asks,
      asksToday: advanced.asksToday,
      asksDay: today,
    });
    return { asked: true, verdict, ask: askText(verdict.chapter), chapter: verdict.chapter };
  }

  /**
   * Append a chapter in the moment. The episode is created on the first one and
   * revised thereafter — `store.revise` archives the prior version first, so the
   * open journal keeps every state it passed through.
   */
  appendChapter(
    sessionId: string,
    text: string,
    /** `scope`: the directory it was written in, recorded on a NEW episode's
     *  origin (2026-09-30). `about`: what the session was about — on the
     *  episode's meta, and on the chapter's summary (2026-10-01; the copy
     *  until 2026-10-15). `summary`: the chapter's summary memory, in the
     *  session's own words (2026-10-15) — written once per chapter. */
    opts: { day?: number; title?: string; happenedOn?: string; model?: string; scope?: string; about?: AboutMark; summary?: string; host?: string; newDayOpens?: boolean; drewOn?: readonly string[] } = {},
  ): ChapterAppend {
    const d = opts.day ?? this.store.livedDay();
    if (sessionId.trim().length === 0) {
      // Identity-safe join (§13 G7): every anonymous session collapses to the
      // same marker, so one session's account would pool into another's.
      this.emit("self.episode.skipped", undefined, { reason: "anonymous-session" });
      return { episodeId: null, chapter: 0, created: false, heading: false, reason: "anonymous-session", copy: null, summary: null };
    }
    if (this.observer) {
      this.emit("self.observer.standdown", sessionId, { site: "appendChapter" });
      return { episodeId: null, chapter: 0, created: false, heading: false, reason: "observer", copy: null, summary: null };
    }
    // Every ingestion entrance runs the battery — a chapter is canonical prose,
    // and a credential in one landed durably before this gate existed (found by
    // the composition root's caller-universality test, fixed the same day). The
    // gate's text — possibly redacted — is what gets written, never the draft.
    // The title is scanned by itself (2026-12-22), whole, before the line below may cut it.
    if (opts.title !== undefined) {
      const { title, ...rest } = opts;
      const kept = redactTitle(title);
      opts = kept === "" && title.trim() !== "" ? rest : { ...rest, title: kept };
    }
    // A CHAPTER TITLE IS A LINE (OM27-A, P3(a)): on the episode's first
    // chapter, the one whose title is kept, a title that is the chapter
    // written into its heading moves whole to the head of the text, before
    // the gate, and keeps its first clause (`chapterTitleLine`). A later
    // chapter's title is not stored, so it is left as it came.
    if (opts.title !== undefined && this.openEntryState(sessionId, d).episodeId === null) {
      const line = chapterTitleLine(opts.title, text);
      if (line.title !== opts.title) {
        text = line.text;
        opts = { ...opts, title: line.title };
      }
    }
    const verdict = this.gate({ text, handles: [], sessionId });
    if (!verdict.ok) {
      this.emit("self.episode.chapter.refused", sessionId, {
        gate: verdict.gate,
        reason: verdict.reason,
      });
      return { episodeId: null, chapter: 0, created: false, heading: false, reason: "gate-refused", copy: null, summary: null };
    }
    const gatedText = verdict.text ?? text;
    const state = this.openEntryState(sessionId, d);
    // The calendar day the chapter is written on, in the person's own zone —
    // the heading prints it beside the lived day (owner, 2026-09-24).
    const append: Parameters<typeof appendChapter>[3] = {
      day: d,
      date: calendarDate(this.store.now(), this.dayZone()),
    };
    if (opts.title !== undefined) append.title = opts.title;
    if (opts.happenedOn !== undefined) append.happenedOn = opts.happenedOn;
    if (opts.model !== undefined) append.model = opts.model;
    if (opts.scope !== undefined && opts.scope.length > 0) append.scope = opts.scope;
    if (opts.about !== undefined) append.about = opts.about;
    if (opts.host !== undefined && opts.host.length > 0) append.host = opts.host;
    if (opts.newDayOpens === true) append.newDayOpens = true;
    if (opts.drewOn !== undefined) append.drewOn = opts.drewOn;
    const { written, summary } = this.store.door(() => {
      const written = appendChapter(this.store, state, gatedText, append);
      // WHICH CHAPTER THIS IS, by place among the engine headings — the number
      // a summary carries and an address names (`epi_…#N`).
      let place = written.chapter;
      try {
        place = chaptersOf(this.store.readProse(written.episodeId).body).length;
      } catch {
        /* the store's own count stands */
      }
      // THE MARK REACHES THE COPY NOW (2026-10-01, lane 8). Since 2026-10-15 the
      // frozen full copy of an episode from before summaries, and the summary
      // of THIS chapter if it has one: every other chapter's summary keeps its
      // own chapter's mark. The latest act wins. Never fails the chapter.
      if (opts.about !== undefined) {
        try {
          // `Store#copiesOf`: the live copies with their marks, in one read.
          const own = chapterSummaries(this.store, [written.episodeId]).get(written.episodeId);
          const others = new Set([...(own?.values() ?? [])].filter((s) => s.chapter !== place).map((s) => s.id));
          for (const copy of this.store.copiesOf([written.episodeId]).get(written.episodeId) ?? []) {
            if (others.has(copy.id)) continue;
            if (copy.about !== opts.about) this.store.setAbout(copy.id, opts.about, { by: "writer" });
          }
        } catch (err) {
          this.emit("self.episode.about.failed", written.episodeId, { error: err instanceof Error ? err.name : "UNKNOWN" });
        }
      }
      const summary = this.summaryAtChapter({
        sessionId,
        episodeId: written.episodeId,
        chapter: place,
        continued: !written.heading,
        appended: gatedText,
        given: opts.summary,
        about: opts.about,
        day: d,
      });
      return { written, summary };
    });
    this.persistState(
      {
        ...state,
        episodeId: written.episodeId,
        chapters: Math.max(state.chapters, written.chapter),
        // This append ANSWERS the open ask: the next one continues this chapter
        // rather than opening another (§13 G2's headline case).
        appendedAtAsk: state.asks,
        lastDay: d,
      },
      "appendChapter",
    );
    this.emit("self.episode.chapter", written.episodeId, {
      session: sessionId,
      chapter: written.chapter,
      created: written.created,
      bytes: byteLength(gatedText),
      summary: summary.outcome,
    });
    // THE MARKDOWN COPY, AFTER THE ROW AND NEVER INSTEAD OF IT (F6). The
    // chapter is committed above; this is a derived file, it cannot throw, and
    // a failure is a durable row rather than a failed `chapter` call. Written
    // per append rather than once at session end because the plan's one
    // undetermined question (§7.6) resolves that way in the code: the episode
    // row is rewritten per append, so the file is a whole-file rewrite either
    // way, and per-append is the reading that does not lose a crashed session's
    // last chapter.
    const copy = syncJournalCopy(this.store, written.episodeId);
    noteJournalCopy(this.store, copy, {
      day: d,
      chapters: written.chapter,
      site: "chapter",
    });
    this.emit("self.journal.copy", written.episodeId, {
      outcome: copy.outcome,
      bytes: copy.bytes,
      ...(copy.reason === null ? {} : { reason: copy.reason }),
    });
    return { ...written, reason: "appended", copy: copy.outcome, summary };
  }

  /**
   * THE CHAPTER'S SUMMARY, AT THE `chapter` CALL (2026-10-15). Written ONCE
   * per chapter: a summary the session gave becomes the chapter's summary
   * memory — or replaces the AUTOMATIC one a boundary wrote meanwhile, in
   * place — and a chapter that already has one the session wrote keeps it.
   * Through the same gate as the chapter. The cards the CHAPTER names are
   * credited to the summary and linked to it (`onSummaryNamed`); an append
   * that continues a chapter credits its new words to the summary standing.
   * Never throws: a summary that cannot be written costs the summary, never
   * the chapter, and the boundary writes an automatic one.
   */
  private summaryAtChapter(input: {
    sessionId: string;
    episodeId: string;
    chapter: number;
    continued: boolean;
    appended: string;
    given: string | undefined;
    about: AboutMark | undefined;
    day: number;
  }): SummaryOutcome {
    const { episodeId, chapter } = input;
    try {
      const doc = this.store.readProse(episodeId);
      const chapterText = (chaptersOf(doc.body)[chapter - 1]?.text ?? input.appended).trim();
      // Written once, live or not: a summary the prune or a merge took is not written again.
      const had = chapterSummaries(this.store, [episodeId], { archived: true }).get(episodeId)?.get(chapter) ?? null;
      const standing = had !== null && !had.archived ? had : null;
      const creditNew = (id: string): void => {
        if (input.continued) this.onSummaryNamed?.({ id, text: input.appended, day: input.day, credit: true });
      };
      const given = input.given?.trim() ?? "";
      if (given.length === 0) {
        if (standing !== null) creditNew(standing.id);
        return { outcome: "absent", id: standing?.id ?? null, chapter };
      }
      if (had !== null && had.kind === "written") {
        if (standing !== null) creditNew(standing.id);
        return { outcome: "kept", id: standing?.id ?? null, chapter };
      }
      const verdict = this.gate({ text: given, handles: [], sessionId: input.sessionId });
      if (!verdict.ok) {
        this.emit("self.episode.summary.refused", episodeId, { chapter, gate: verdict.gate, reason: verdict.reason });
        if (standing !== null) creditNew(standing.id);
        return { outcome: "refused", id: standing?.id ?? null, chapter, reason: verdict.reason };
      }
      const body = verdict.text !== undefined && verdict.text.length > 0 ? verdict.text : given;
      if (standing !== null && standing.kind === "automatic") {
        // THE SESSION'S OWN WORDS OVER THE ENGINE'S, on the same row: its id,
        // links and marks stay, and the automatic words are its version.
        this.store.revise(standing.id, { body, meta: { [CHAPTER_SUMMARY_META]: "written" }, reason: "summary-written" });
        // `revise` relinks the subjects its own words name; the chapter's go back on.
        this.onSummaryNamed?.({ id: standing.id, text: chapterText, day: input.day, credit: false });
        creditNew(standing.id);
        this.emit("self.episode.summary", episodeId, { chapter, memory: standing.id, kind: "written", replaced: "automatic" });
        return { outcome: "rewritten", id: standing.id, chapter };
      }
      const id = this.putSummary({ episodeId, doc, chapter, kind: "written", body, sessionId: input.sessionId, handles: [], about: input.about ?? null });
      // An automatic one a boundary wrote meanwhile leaves (written once).
      const kept = this.settleSummaries(episodeId, chapter, input.day);
      if (kept !== null && kept !== id) return { outcome: "kept", id: kept, chapter };
      this.onSummaryNamed?.({ id, text: chapterText, day: input.day, credit: true });
      this.emit("self.episode.summary", episodeId, { chapter, memory: id, kind: "written", bytes: byteLength(body) });
      return { outcome: "written", id, chapter };
    } catch (err) {
      this.emit("self.episode.summary.failed", episodeId, { chapter, error: err instanceof Error ? err.name : "UNKNOWN" });
      return { outcome: "failed", id: null, chapter };
    }
  }

  /**
   * WRITTEN ONCE, EVEN ACROSS PROCESSES (review of #504): the check for a
   * chapter's summary and the write of one are two steps, and another
   * session's boundary may write an automatic summary between them. After a
   * write, the chapter's live summaries are settled: a written one stands
   * over an automatic one, then the oldest; any other is archived
   * `SUMMARY_DUPLICATE_REASON` and its links go to the one that stands.
   * Returns the id that stands (null when none reads). Never throws.
   */
  private settleSummaries(episodeId: string, chapter: number, day: number): string | null {
    try {
      const live = (this.store.copiesOf([episodeId]).get(episodeId) ?? [])
        .map((c) => summaryOf(this.store, c.id))
        .filter((s): s is NonNullable<typeof s> => s !== null && s.chapter === chapter)
        .sort((a, b) => (a.kind === b.kind ? a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1) : a.kind === "written" ? -1 : 1));
      const [stands, ...others] = live;
      if (stands === undefined) return null;
      for (const other of others) {
        this.store.archive(other.id, SUMMARY_DUPLICATE_REASON);
        try {
          this.retarget?.(other.id, stands.id, day);
        } catch {
          /* the links, never the summary */
        }
        this.emit("self.episode.summary.duplicate", episodeId, { chapter, archived: other.id, stands: stands.id });
      }
      return stands.id;
    } catch {
      return null;
    }
  }

  /**
   * ONE SUMMARY MEMORY, in the shape the chapter copy had (so every reader of
   * that shape keeps working): a self-kind memory, `source: episode`,
   * `origin_ref` the chapter's id, `meta.episodeId`, plus `meta.chapter` and
   * `meta.chapterSummary`. It FADES like an ordinary memory (Mike,
   * 2026-10-15), so it is born with a default floor, recorded `claimedDefault`
   * like a note's since nobody claimed it, rather than the copy's zero, which
   * would have put it below reach from its first day. The floor goes by its
   * chapter's mark as written (F1, 2026-10-30): me, us, owner or world keep the
   * self-kind default (`physics.defaultClaimFor`, 0.4); unmarked or work start
   * at `CHAPTER_SUMMARY_CLAIM`. A later re-mark moves the mark and never the claim. Its title is the episode's, with the chapter's number
   * after the first. Its mark: its own chapter's (the episode's latest only for an episode from before per-chapter marks).
   */
  private putSummary(input: {
    episodeId: string;
    doc: ProseDoc;
    chapter: number;
    kind: ChapterSummaryKind;
    body: string;
    sessionId: string;
    handles: readonly string[];
    about: AboutMark | null;
  }): string {
    const { doc } = input;
    // ITS OWN CHAPTER'S MARK (review of e6920860): the one given, else the one
    // that chapter's call recorded (`meta.abouts`). Only an episode from before
    // per-chapter marks (no `abouts` at all) falls back to the episode's latest
    // mark; otherwise an unmarked chapter's summary is unmarked, never another
    // chapter's "owner" with that mark's floor.
    const legacy = doc.meta[CHAPTER_ABOUT_META] === undefined;
    const mark = input.about ?? aboutMarkOf(chapterAbout(doc.meta, input.chapter)) ?? (legacy ? aboutMarkOf(doc.meta[EPISODE_ABOUT_META]) : null);
    // ITS CHAPTER'S FOLDER (2026-10-25, Y1): the directory the episode was
    // born in (`appendChapter` sets it at birth), so a privacy read of the
    // summary (the Yesterday-from-summary gate) knows where it was written.
    // Until then every summary was born with none. An episode from before
    // folders has none to give, and its summary none either.
    const folder = this.store.row(input.episodeId)?.origin_scope ?? null;
    // A READER HOST'S CHAPTER (option B, `episodes.ts#CHAPTER_HOSTS_META`): its
    // summary is that model's words too, so it carries the host as every row
    // a reader host writes does (`reader-note.ts#isReaderHostRow`).
    const readerHost = chapterHosts(doc.meta)[String(input.chapter)];
    const put: Parameters<Store["put"]>[0] = {
      type: "memory",
      kind: "self",
      body: input.body,
      meta: {
        episodeId: input.episodeId,
        sessionId: input.sessionId,
        handles: [...input.handles],
        [SUMMARY_CHAPTER_META]: input.chapter,
        [CHAPTER_SUMMARY_META]: input.kind,
        [CLAIMED_DEFAULT_SPELLED]: true,
        ...(readerHost === undefined ? {} : { [HOST_META_KEY]: readerHost }),
      },
      source: "episode",
      origin: { session: input.sessionId, ref: input.episodeId, ...(folder === null || folder.length === 0 ? {} : { scope: folder }) },
      // Unmarked or work: its own lower start (F1, 2026-10-30). Any other mark:
      // the self-kind default, as before. Read off the mark above, once, at birth.
      salience: { claimed: mark === null || mark === "work" ? this.tunables.CHAPTER_SUMMARY_CLAIM : defaultClaimFor({ about: mark, kind: "self" }).claim },
    };
    // THE TITLE, THROUGH THE SECRETS SCAN ONLY (review of #293, B3): the
    // battery's content floor is for bodies, and a title that is nothing but
    // a credential is dropped and said.
    const title = summaryTitle(doc.title, input.chapter);
    if (title !== undefined) {
      const scan = scanSecrets(title, "title");
      if (scan.emptyAfterRedaction) this.emit("self.episode.title.dropped", input.episodeId, { reason: "empty-after-redaction" });
      else put.title = scan.redacted;
    }
    // THE DAY IT HAPPENED: the calendar day its chapter's heading names (the
    // summary's words carry no heading to read it from), else the episode's.
    const chapterDay = chaptersOf(doc.body)[input.chapter - 1]?.date ?? null;
    if (chapterDay !== null) put.happenedOn = chapterDay;
    else if (doc.happenedOn !== undefined) put.happenedOn = doc.happenedOn;
    if (mark !== null) {
      put.about = mark;
      put.aboutBy = "writer";
    }
    return this.store.put(put);
  }

  /**
   * THE CHAPTERS THIS SESSION'S EPISODE STILL OWES A SUMMARY, written now as
   * AUTOMATIC ones (2026-10-15; until then: the whole episode ingested as one
   * full copy, regrown as it grew). Every chapter has one summary memory,
   * written once: the session's own, given with the `chapter` call, or — when
   * it gave none — one the engine writes here from the chapter's title and
   * opening lines (`summaries.ts#automaticSummaryText`), marked `automatic`.
   * The chapters a frozen full copy already stands for are owed nothing
   * (`chaptersCoveredByCopies`), and neither is a chapter that ever had a
   * summary, live or not. Each summary crosses the same battery as any
   * ingestion (§13 G8). Idempotent: run twice, the second writes nothing.
   *
   * The name and the result keep the old door's shape — `ingested` when it
   * wrote at least one (`summaries` lists them, `memoryId` is the last),
   * `already-ingested` when nothing was owed — so the boundary's report and
   * every caller of the composition root read the same.
   */
  ingestEpisode(
    input: EpisodeProposal | { sessionId: string; day?: number; handles?: readonly string[] },
  ): IngestResult {
    return this.store.door(() => this.ingestEpisodeIn(input));
  }

  private ingestEpisodeIn(
    input: EpisodeProposal | { sessionId: string; day?: number; handles?: readonly string[] },
  ): IngestResult {
    const intake = intakeEpisode({ content: "-", ...input });
    const none = (
      reason: IngestResult["reason"],
      intakeReason: EpisodeIntakeReason | null = null,
    ): IngestResult => ({
      ingested: false,
      reason,
      memoryId: null,
      episodeId: null,
      key: null,
      archived: [],
      summaries: [],
      gate: null,
      intake: intakeReason,
    });
    if (!intake.ok) {
      // The intake's own reason is carried through: an anonymous session and a
      // malformed handle list are different refusals and must read differently.
      const reason = intake.reason === "SESSION_MISSING" ? "anonymous-session" : "malformed-input";
      this.emit("self.episode.skipped", undefined, { reason, intake: intake.reason });
      return none(reason, intake.reason);
    }
    const sessionId = input.sessionId;
    const d = input.day ?? this.store.livedDay();
    if (this.observer) {
      this.emit("self.observer.standdown", sessionId, { site: "ingestEpisode" });
      return none("observer");
    }

    const state = this.episodeState(sessionId, d);
    if (state.episodeId === null) {
      this.emit("self.episode.ingest.skipped", sessionId, { reason: "no-episode" });
      return none("no-episode");
    }
    const episodeId = state.episodeId;
    const doc = this.store.readProse(episodeId);
    const key = ingestKey(episodeId, doc.body);
    const chapters = chaptersOf(doc.body);
    const covered = chaptersCoveredByCopies(this.store, episodeId);
    const had = chapterSummaries(this.store, [episodeId], { archived: true }).get(episodeId);
    const handles = [...(input.handles ?? [])];
    const written: string[] = [];
    let refused: { gate: string; reason: string } | null = null;
    for (let k = covered + 1; k <= chapters.length; k += 1) {
      if (had?.has(k) === true) continue;
      const chapterText = (chapters[k - 1]?.text ?? "").trim();
      const auto = automaticSummaryText(chapterText);
      if (auto.length === 0) continue;
      const verdict = this.gate({ text: auto, handles, sessionId });
      if (!verdict.ok) {
        // A first-person account is not exempt from never durably encoding a
        // credential (§13 G8, scar §2.7) — nor, here, from the content floor:
        // a chapter of a few words has no summary until it grows.
        refused = { gate: verdict.gate, reason: verdict.reason };
        this.emit("self.episode.ingest.refused", episodeId, { chapter: k, gate: verdict.gate, reason: verdict.reason });
        continue;
      }
      const body = verdict.text !== undefined && verdict.text.length > 0 ? verdict.text : auto;
      // The mark this chapter's call gave (putSummary reads it).
      const id = this.putSummary({ episodeId, doc, chapter: k, kind: "automatic", body, sessionId, handles, about: null });
      // A session's summary that landed meanwhile stands; this one leaves.
      const stands = this.settleSummaries(episodeId, k, d);
      if (stands !== null && stands !== id) continue;
      this.onSummaryNamed?.({ id, text: chapterText, day: d, credit: true });
      this.emit("self.episode.summary", episodeId, { chapter: k, memory: id, kind: "automatic", bytes: byteLength(body) });
      written.push(id);
    }
    // THE BODY THIS PASS READ is recorded whatever it wrote, so the boundary's
    // cheap skip (`reconcileEpisodes`) passes the episode until it grows again
    // — a chapter the gate refused is tried again then, never on every boundary.
    this.persistState(
      {
        ...state,
        ingestedKey: key,
        ingestedMemoryId: written[written.length - 1] ?? state.ingestedMemoryId,
        firstIngestDay: state.firstIngestDay ?? d,
        lastDay: d,
      },
      "ingestEpisode",
    );
    if (written.length === 0) {
      if (refused !== null) {
        return { ingested: false, reason: "gate-refused", memoryId: null, episodeId, key, archived: [], summaries: [], gate: refused, intake: null };
      }
      this.emit("self.episode.ingest.skipped", episodeId, { reason: "already-ingested", covered });
      return { ingested: false, reason: "already-ingested", memoryId: null, episodeId, key, archived: [], summaries: [], gate: null, intake: null };
    }
    this.emit("self.episode.ingested", episodeId, {
      summaries: written.length,
      covered,
      handles: handles.length,
      bytes: byteLength(doc.body),
    });
    return {
      ingested: true,
      reason: "ingested",
      memoryId: written[written.length - 1] ?? null,
      episodeId,
      key,
      archived: [],
      summaries: written,
      gate: null,
      intake: null,
    };
  }

  /**
   * THE DOOR THAT REACHES INGESTION (contract §3: "every identity surface owes
   * an answer to *which door reaches this?*", §5 G12: every derived surface owes
   * a SCHEDULED reconciler, asserted to run at a boundary).
   *
   * Measured 2026-09-04: `ingestEpisode` had no caller outside this module and
   * its own tests. An episode that nobody ingests is a file, not a memory — the
   * "context and source, in that order" half of §13 G6 was unreachable in
   * production for the whole run. This is that scheduled pass: every live
   * episode whose CURRENT text has not been read is read here, at the
   * boundary, and each chapter that has no summary gets its automatic one.
   *
   * Cheap by construction: the skip is a state read plus a hash, so an episode
   * already read at its current text costs no scan of the memory table.
   */
  reconcileEpisodes(day?: number): {
    considered: number;
    ingested: number;
    regrown: number;
    skipped: number;
  } {
    const d = day ?? this.store.livedDay();
    let considered = 0;
    let ingested = 0;
    let skipped = 0;
    for (const id of this.store.list({ type: "episode", archived: false })) {
      let doc: ProseDoc;
      try {
        doc = this.store.readProse(id);
      } catch {
        continue;
      }
      const sessionId = doc.meta["sessionId"];
      // The identity-safe join again: an episode with no session is skipped
      // outright rather than pooled into anyone's day (§13 G7).
      if (typeof sessionId !== "string" || sessionId.trim().length === 0) continue;
      considered += 1;
      const state = this.episodeState(sessionId, d);
      if (state.ingestedKey === ingestKey(id, doc.body)) {
        skipped += 1;
        continue;
      }
      const out = this.ingestEpisode({ sessionId, day: d });
      // `ingested` counts SUMMARIES written, not episodes.
      if (out.ingested) ingested += out.summaries.length;
      else skipped += 1;
    }
    // `regrown` stays in the shape and is always 0: nothing regrows since 2026-10-15.
    this.emit("self.episode.reconciled", undefined, {
      considered,
      ingested,
      regrown: 0,
      skipped,
      day: d,
    });
    return { considered, ingested, regrown: 0, skipped };
  }

  /**
   * The orphanable tail: substance accumulated after the last ask, which no ask
   * can cover because only a blocked stop hands the model a pen and nobody knows
   * which stop is last. It is bounded by the re-ask thresholds and LOGGED, so the
   * miss is measurable before anyone debates a reconstruction fallback — the
   * right shape for an unfixable gap: bound it, measure it, don't pretend.
   */
  noteOrphanTail(sessionId: string, substance: Substance, day?: number, opts: PaceOptions = {}): AskVerdict {
    // The SAME verdict the ask would get, from the session's own state and the
    // same re-based watermark: the tail telemetry and the ask must never
    // disagree about why nothing was asked.
    const verdict = this.askDue(sessionId, substance, day, opts);
    this.emit("self.episode.tail", sessionId, {
      sinceTurns: verdict.sinceTurns,
      sinceBytes: verdict.sinceBytes,
      boundTurns: this.tunables.REASK_TURNS,
      boundBytes: this.tunables.REASK_TEXT_BYTES,
      chapters: this.episodeState(sessionId, day).chapters,
    });
    return verdict;
  }

  events(name?: string): SelfEvent[] {
    return this.ring.filter((e) => name === undefined || e.name === name).map((e) => ({ ...e }));
  }

  // ── internals ────────────────────────────────────────────────────────────

  /**
   * "COMING UP" = TODAY (2026-10-16, the wake trims; Mike, lightly held).
   * `listed`: the arriving items the lane lists — due on the day the wake
   * is for (`today`, else `at`, else the store's today), a plain reminder due
   * the day it is read (`plainDue`), or one with no date (nothing to count it
   * by) — including one `prospective/`'s count left out (`horizonMoreItems`).
   * `later`: every id it counts instead, the overdue first. `overdue`: those
   * past their date (`past`, or a day before), which the count line names
   * as such (review of #511). `more`: what the lane's overflow takes, the
   * later ids and then any of the count's ids that came without a date. Off
   * (`COMING_UP_TODAY_ONLY`): the items and the count as supplied. Reads
   * only the store's clock.
   */
  private comingUp(
    items: readonly HorizonItem[] | undefined,
    moreIds: readonly string[] | undefined,
    moreItems: readonly HorizonItem[] | undefined,
    at: string | undefined,
  ): { listed: HorizonItem[]; later: string[]; overdue: string[]; more: string[] } {
    if (!this.tunables.COMING_UP_TODAY_ONLY) return { listed: [...(items ?? [])], later: [], overdue: [], more: [...(moreIds ?? [])] };
    // The composition's date as well as the caller's word (`today`, `past`):
    // a caller that names only the date is read by it.
    const today = at ?? this.store.today();
    const due = (h: HorizonItem): string => h.due?.trim() ?? "";
    const lastDue = (h: HorizonItem): string => daySpan(due(h))?.last ?? due(h);
    // Listed: due today, a plain reminder due the day it is read
    // (`plainDue`), or no date to count it by. Past its date (`past`, or a
    // day before today) is counted as overdue, not listed (2026-10-16,
    // review of #511: "just what's due today").
    const now = (h: HorizonItem): boolean => h.plainDue === true || h.today === true || due(h) === "" || (isDay(due(h)) && due(h) === today);
    const late = (h: HorizonItem): boolean => !now(h) && (h.past === true || (isDay(due(h)) && due(h) < today));
    const all = [...(items ?? []), ...(moreItems ?? [])];
    const dated = new Set((moreItems ?? []).map((h) => h.id));
    // THE OLDEST OVERDUE ARE LISTED (WK1, 2026-10-30; ROADMAP's call, for
    // Mike's review): up to `COMING_UP_OVERDUE_LISTED`, the longest past
    // their date first, each by title and its "was due" date, after what is
    // due today; the rest counted, and listed by the `still open` handle.
    // Until then every overdue item was a count with five bare ids.
    const lateAll = all.filter(late);
    const oldest = [...lateAll]
      // By the day each became overdue: a range by its last day (2026-11-16).
      .sort((a, b) => (lastDue(a) < lastDue(b) ? -1 : lastDue(a) > lastDue(b) ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .slice(0, Math.max(0, this.tunables.COMING_UP_OVERDUE_LISTED));
    const oldestIds = new Set(oldest.map((h) => h.id));
    const listed = [...all.filter(now), ...oldest];
    const overdue = lateAll.map((h) => h.id);
    // Every id counted rather than listed, overdue first, so the count line
    // names them first (`moreLine`).
    const later = [...overdue.filter((id) => !oldestIds.has(id)), ...all.filter((h) => !now(h) && !late(h)).map((h) => h.id)];
    const undated = (moreIds ?? []).filter((id) => !dated.has(id));
    return { listed, later, overdue, more: [...later, ...undated] };
  }

  private horizonRank(item: HorizonItem, day: number): Ranked {
    let kind: Kind = "fact";
    let bornDay = day;
    let s = 0;
    try {
      const physics = this.store.physicsOf(item.id);
      kind = physics.kind;
      bornDay = physics.birthDay;
      s = strength(physics, day);
    } catch {
      /* an occasion whose memory has gone is still an occasion; it renders by id */
    }
    return {
      id: item.id,
      lane: "horizon",
      kind,
      band: "episodic",
      strength: s,
      protected: false,
      bornDay,
      personScoped: false,
      lastRendered: -1,
      ...(item.plainDue === true ? { due: true } : {}),
      ...(item.near === true ? { near: true } : {}),
    };
  }

  /**
   * Id → statement AND its dates, at render time only. A missing doc renders as
   * its own id, undated: there is nothing left to date it by, and inventing
   * today's date for a memory whose prose has gone is the exact lie the dates
   * exist to prevent. The dates come from the SAME read as the text, so an
   * element's age can never be one boundary older than its words.
   */
  private resolveStatement(
    id: string,
    docs: Map<string, ProseDoc>,
    sources: Map<string, string | null>,
  ): Resolved {
    let doc = docs.get(id);
    if (doc === undefined) {
      try {
        doc = this.store.asShown().readProse(id);
      } catch {
        return { statement: id };
      }
    }
    // The horizon lane's ids never went through `scanActive`, so their
    // provenance is read here — the one row read the scan did not already make.
    const source = sources.has(id) ? sources.get(id) ?? null : this.store.row(id)?.source ?? null;
    const paragraph = doc.body.split(/\n\s*\n/).find((p) => p.trim().length > 0) ?? doc.body;
    const statement = flatten(paragraph);
    const out: {
      statement: string;
      learnedOn?: string;
      happenedOn?: string;
      boundedDate?: boolean;
      standing?: { prefix: string; suffix: string };
      line?: string;
      hint?: HintLine;
      said?: { line: SaidLine; whole: SaidLine };
      settles?: string;
    } = { statement: statement.length > 0 ? statement : id };
    // "Might be relevant"'s own words for it, and the other lists' (2026-12-23).
    if (doc.body.trim().length > 0) {
      out.hint = hintLine(doc, this.tunables);
      out.said = saidOfDoc(withNewer(this.store, id, doc), statement, this.tunables.WAKE_LINE_BYTES);
    }
    // What would settle it, while it is still open (S1, 2026-10-27).
    if (doc.meta["unresolved"] === true) {
      const settles = settlesWhenOf(doc.meta);
      if (settles !== null) out.settles = settles;
    }
    // A LONG ITEM'S LINE (#489 C, 2026-10-16): its title, else `lineOf`'s
    // first line — offered only past `WAKE_LINE_BYTES`, and only when the line
    // and its id are shorter than the statement. Which lanes print it is
    // `briefing.ts#asLine`'s decision.
    if (Buffer.byteLength(statement) > this.tunables.WAKE_LINE_BYTES) {
      const line = lineOf(doc);
      if (line.length > 0 && Buffer.byteLength(`${line} [${id}]`) < Buffer.byteLength(statement)) out.line = line;
    }
    // Its standing in a contradiction — the same words recall uses (review of
    // #284, S3): hints, threads and identity alike. Never fails a render.
    try {
      const st = standingOf(this.store, id);
      if (st !== null) out.standing = { prefix: st.prefix, suffix: st.suffix };
    } catch {
      /* no standing */
    }
    // A CORE MEMORY BEING RECONSIDERED (2026-10-11, Group 3 part A) says so,
    // and how to answer: `remember` with `core`. Beside a standing label, not
    // instead of it (2026-10-20): an unsettled one still says keep or retire.
    try {
      if (this.store.coreStanding(id)?.action === "reconsidering" && this.store.row(id)?.promoted_identity === 1) {
        const core = `Core, being reconsidered — keep or retire it (remember core) [${id}]`;
        out.standing = out.standing === undefined || out.standing.prefix === "" ? { prefix: `${core}: `, suffix: out.standing?.suffix ?? "" } : { prefix: `${core}; ${out.standing.prefix}`, suffix: out.standing.suffix };
      }
    } catch {
      /* no flag read: shown as it is */
    }
    // Blank is how a chased row reads (`owner-op-seam`), and blank is not a date.
    if (doc.learnedOn.trim() !== "") out.learnedOn = doc.learnedOn;
    if (doc.happenedOn !== undefined && doc.happenedOn.trim() !== "") {
      out.happenedOn = doc.happenedOn;
    }
    // A MIGRATED element's encode date is an upper bound, not a claim: the
    // importer wrote the import date wherever v1 carried none, and the row does
    // not say which it did (measured live 2026-09-05 — all eleven elements read
    // the import day, a July incident among them).
    //
    // UNLESS THE ROW NOW SAYS WHICH. `counterparts repair-dates --apply` writes
    // `meta.dateRepaired` when it re-dates a migrated row from the row's own
    // evidence, and a date recovered at HIGH confidence — the v1 document's own
    // `created` field, or an engram-era id that is a millisecond timestamp — is a
    // claim again, not a bound. Only `high`: `medium` and `low` came from the
    // session, the element's statement or the source path, which are all still
    // "no later than", and hedging them is the honest render.
    if (source === "migrated" && !repairedAtHighConfidence(doc)) out.boundedDate = true;
    return out;
  }

  /**
   * The counter. One row per (kind, arm), so the frozen rate and the live rate
   * share a denominator. It is telemetry, not physics: it moves on every
   * occasion, frozen or live, and moving it is not moving the memory.
   */
  private bumpCount(kind: Kind, frozen: boolean): number {
    const key = counterKey(kind, frozen);
    if (this.observer) {
      const next = (this.volatileCounts.get(key) ?? 0) + 1;
      this.volatileCounts.set(key, next);
      return next;
    }
    const next = Number(this.store.getMeta(key) ?? "0") + 1;
    this.store.setMeta(key, String(next));
    return next;
  }

  private persistState(state: EpisodeState, site: string): void {
    if (this.observer) {
      this.volatileState.set(state.sessionId, state);
      this.emit("self.observer.standdown", state.sessionId, { site: `persist:${site}` });
      return;
    }
    this.store.setMeta(stateKey(state.sessionId), JSON.stringify(state));
  }

  private emit(
    name: string,
    ref?: string,
    data?: Record<string, string | number | boolean | null>,
  ): void {
    const e: SelfEvent = { at: this.now(), name };
    if (ref !== undefined) e.ref = ref;
    if (data !== undefined) e.data = data;
    this.ring.push(e);
    if (this.ring.length > EVENT_RING) this.ring.shift();
    this.onEvent?.(e);
  }
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/**
 * Did `counterparts repair-dates` recover this row's date from the row's OWN
 * strongest evidence?
 *
 * The marker is prose meta, written by the repair beside the corrected date
 * (`adapters/cli/repair-dates.ts`, `DATE_REPAIRED_META`), so the document stays
 * self-describing: the claim and the reason to believe it travel together and
 * survive a copy of the store. Read STRUCTURALLY rather than by importing the
 * adapter's constant — `self/` may not import an adapter — and a shape check that
 * fails renders the bound, which is the safe direction.
 */
function repairedAtHighConfidence(doc: ProseDoc): boolean {
  const marker = doc.meta["dateRepaired"];
  if (typeof marker !== "object" || marker === null || Array.isArray(marker)) return false;
  return (marker as Record<string, unknown>)["confidence"] === "high";
}

export type {
  AskVerdict,
  Band,
  BriefingRequest,
  BriefingResult,
  ClaimDirection,
  ClaimSource,
  Enumeration,
  HintLine,
  EpisodeGate,
  EpisodeProposal,
  EpisodeState,
  FreezeReason,
  IngestResult,
  Kind,
  LaneName,
  Lanes,
  Ranked,
  Resolve,
  Resolved,
  SchemaBytesReport,
  SentinelReading,
  Substance,
  UseTier,
};
export { BRIEFING_TRIM_LOG_CAP, COUNTER_PREFIX, FRAMING, FROZEN_KINDS, LANE_ORDER, TRIM_ORDER };

/** A hint carried from the published record, still marked as filled in when it was (`WakeShown.fill`). */
function asFilled(r: Ranked, shown: WakeShown | null): Ranked {
  return shown?.fill?.includes(r.id) === true ? { ...r, fill: true } : r;
}

/** The `WAKE_SHOWN_KEY` record for a published briefing and its lanes. */
function shownRecord(briefing: BriefingResult, lanes: Lanes, req: BoundaryRequest, hash: string): WakeShown {
  const lost = (lane: "identity" | "craft"): string[] => {
    const kept = new Set(briefing.kept[lane]);
    return [...lanes[lane].map((r) => r.id), ...(lanes.overflow?.[lane] ?? [])].filter((id) => !kept.has(id));
  };
  const whole = (n: number | undefined): number => Math.max(0, Math.floor(n ?? 0));
  const fill = lanes.hints.filter((r) => r.fill === true).map((r) => r.id);
  return {
    v: 1,
    hash,
    ceiling: req.ceilingBytes === undefined || req.omit !== undefined ? null : req.ceilingBytes,
    ...(req.at === undefined ? {} : { at: req.at }),
    budget: req.budgetBytes,
    lend: req.omit !== undefined ? 0 : whole(req.lendBytes),
    handoffLend: req.omit !== undefined ? 0 : whole(req.handoffLendBytes),
    handoffKeep: req.omit !== undefined ? 0 : whole(req.handoffKeepBytes),
    identity: briefing.kept.identity,
    craft: briefing.kept.craft,
    hints: briefing.kept.hints,
    ...(fill.length === 0 ? {} : { fill }),
    more: {
      identity: lost("identity"),
      craft: lost("craft"),
      hints: lanes.hints.map((r) => r.id).filter((id) => !briefing.kept.hints.includes(id)),
    },
  };
}

/**
 * THE MEMORIES A LATER ONE HAS SETTLED OVER (2026-10-01, random-f2's item 11):
 * the `over` side of a settled `changed` or `corrected` pair, closed directly
 * (a pair closed through another speaks through that one). `rankLanes` keeps
 * them out of every lane but identity, so an answered question is not shown
 * alone as still open.
 *
 * ONLY WHILE SOMETHING LIVE HOLDS (review of #311). A memory is hidden when it
 * is the `over` of a standing settled pair (the newest such, when there are
 * several) and that pair's `holds` leads to a live memory: followed through
 * its own settles and through `superseded_by` to the live end. A later pair in
 * which it HOLDS does not re-affirm it (2026-10-11, Group 3 part B: a settle
 * reorders only the pair it names; it re-affirmed it from #311 until then).
 * A `holds` that is archived, or superseded with no live successor, hides
 * nothing, and the `over` stays visible. One ERASED since still hides it
 * (2026-12-23, lightly held): what it had changed is not current again. Never throws — a store that
 * will not answer has settled nothing.
 */
export function settledOver(store: Pick<Store, "contradictions" | "row">): Set<string> {
  const out = new Set<string>();
  try {
    // Oldest first, so the newest pair naming a memory is the last one seen.
    // The store reads newest first; reversed, a tie on the clock keeps the
    // order the pairs were made in.
    const pairs = [...store.contradictions({ state: "settled", limit: 100_000 })]
      .reverse()
      .filter((p) => p.via === null && p.over !== null && p.holds !== null && (p.how === "changed" || p.how === "corrected"))
      // Raised order, not answered order (`recall/standing.ts#pairOrder`, Group 2b).
      .sort(pairOrder);
    // A settle speaks only about the pair it names (2026-10-11, Group 3 part
    // B; random-06, lightly held): the newest pair in which a memory is the
    // `over` decides; one in which it holds no longer re-affirms it.
    const newest = new Map<string, { role: "over"; holds: string }>();
    for (const p of pairs) newest.set(p.over as string, { role: "over", holds: p.holds as string });
    const live = (id: string): boolean => {
      const r = store.row(id);
      return r !== undefined && r.archived === 0 && r.superseded_by === null && !(r.body === "" && r.content_hash === "");
    };
    // Erased by the person: what it had changed is still not current, and its settle was kept (2026-12-23).
    const erased = (id: string): boolean => {
      const r = store.row(id);
      return r !== undefined && r.archived === 1 && r.body === "" && r.content_hash === "";
    };
    const visiting = new Set<string>();
    // Each memory's live end, once (review of #311: a 400-settle chain walked
    // its whole tail for every link). A cycle's members memoise as null.
    const ends = new Map<string, string | null>();
    // The live memory `id` leads to, not hidden itself; null when none.
    const liveEnd = (id: string, depth = 0): string | null => {
      const known = ends.get(id);
      if (known !== undefined) return known;
      if (depth > 5_000 || visiting.has(id)) return null;
      visiting.add(id);
      let end: string | null = null;
      try {
        end = walk(id, depth);
      } finally {
        visiting.delete(id);
      }
      ends.set(id, end);
      return end;
    };
    const walk = (id: string, depth: number): string | null => {
      const r = store.row(id);
      if (r === undefined) return null;
      if (!live(id)) return r.superseded_by === null ? null : liveEnd(r.superseded_by, depth + 1);
      // Live, and itself settled over by something live: that is the end.
      const n = newest.get(id);
      const further = n !== undefined && n.role === "over" ? liveEnd(n.holds, depth + 1) : null;
      return further ?? id;
    };
    for (const [id, n] of newest) if (n.role === "over" && (liveEnd(n.holds) !== null || erased(n.holds))) out.add(id);
  } catch {
    return new Set();
  }
  return out;
}

const SAID = new WeakMap<ProseDoc, { readonly statement: string; readonly at: number; readonly said: { line: SaidLine; whole: SaidLine } }>();

/**
 * A memory as the composed lanes say it (`core/said-line.ts`, 2026-12-23): as a
 * list item, its first paragraph when that is within `at` bytes, else its title
 * or first line, with "…" for the rest (all of a short body instead cost a nearly
 * full wake its last lines; one that carries a request is still said whole); as whole text, its first paragraph,
 * however long. Kept per document: a render asks for the same ones many times.
 */
function saidOfDoc(doc: ProseDoc, statement: string, at: number): { line: SaidLine; whole: SaidLine } {
  const had = SAID.get(doc);
  if (had !== undefined && had.at === at && had.statement === statement) return had.said;
  const said = {
    line: saidLine(doc, { lead: Buffer.byteLength(statement) <= at ? statement : lineOf(doc), max: at }),
    whole: saidLine(doc, { lead: statement, max: Buffer.byteLength(statement) + ASKS_BYTES }),
  };
  SAID.set(doc, { statement, at, said });
  return said;
}
