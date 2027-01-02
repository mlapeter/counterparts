/**
 * `dream/` — dreaming: a background pass over what was lived since the last
 * dream, by the same model, through one tool with phases (owner decisions
 * 2026-09-26). CONTRACT.md has the lineage and the guarantees; this file is the
 * mechanism.
 *
 * The shape, in one paragraph. Once a CALENDAR day (2026-09-28: the NIGHTLY
 * RUN), the first session is handed a line (`offer`, claimed by `claimOffer`;
 * `askLine` is both) that follows the owner's setting: `ask` (the default,
 * 2026-09-29) — the person is shown the question in the terminal and says
 * "dream"; `auto` — the run starts on its own in the background; `off` —
 * nothing. The session asks this module for the
 * LAUNCH PROMPT (`launchPrompt`) and hands it to ONE background agent — same
 * model, same tools, its writes attributed to the session that launched it —
 * which runs the page writer, then the dream, then the reflection
 * (`NIGHT_ORDER`). The dreamer calls `begin` and is SHOWN a bundle:
 * the self page, the wake, the journal since the last dream, the owner's card,
 * every memory made since the last dream with its nearest older neighbours, a
 * few loosely related older ones, and the strongest-feeling memories of about a
 * week back — all through recall's gates, never a raw list. It then `propose`s
 * changes, each applied within per-dream limits and recorded so the whole dream
 * can be undone: merge near-copies (originals kept, live, faded and labelled
 * earlier under the merged memory: Group 2b), link two memories, replay (a return at half weight — never a use),
 * write a gist in its own words (source `dreamed`, starting low), flag a
 * contradiction (a pair in `contradictions`, unsettled) or — with a clear
 * reason — settle one (2026-09-29), record how an old charged memory feels
 * now, nominate a memory for the core (a lane still has to promote it). Last it
 * writes its `journal` entry, which lives in the `dreams` table and never
 * becomes a memory, and hands back one marked line.
 *
 * What a dream CANNOT do, by construction: delete, edit the self page,
 * promote, rewrite a memory in place, or touch a memory it was not shown. A
 * dream's words never enter the sweep: the hand-back and the bundle carry
 * `DREAM_MARK`, and `remember/`'s `enters()` refuses any turn that does.
 *
 * Arithmetic and bookkeeping only: nothing here calls a model — the dreamer IS
 * the model, outside this process.
 */
import { applyCards, askCardFull, askCards, cardHidden, cardsAskBusy, cardsAskDrop, cardPersonNamed, cardsDue, cardsFullDue, sweepCards, undoCardsNight } from "./cards.js";
import type { CardsAnswer, CardsApplied, CardsUndone } from "./cards.js";
import { cardsWriting, isCardFact } from "../person-card.js";
import { SELF_TUNABLES } from "../self/tunables.js";
import { isReaderHostRow, readerWrittenLine } from "../reader-note.js";
import { NO_RECORD_RULE, daySummaryFor, pageWriterNight } from "../self/writer.js";
import type { DaySummary } from "../self/writer.js";
import { createHash, randomBytes } from "node:crypto";

import { redactTitle, redactedTo } from "../encode/secrets.js";
import { Associate } from "../associate/index.js";
import { AliasMap, FIT_TUNABLES, clipWire, fidelityOf, fit, leanNumber, lineOf, offeredOf, packParts, plainValue, readIndex, wireChars, writeIndex } from "../fit/index.js";
import type { Fidelity, FitCandidate, Placed } from "../fit/index.js";
import { belowReach, curveSal, emotionalIntensity, strength } from "../physics/index.js";
import type { MemoryPhysics } from "../physics/index.js";
import { SEE_ALSO_NAMES_READ, earlierMarkOf, changedByErased, headOf, notCurrent, isHandoff, isSelfPage, namedIds, recallableRow } from "../recall/index.js";
import { namesOwner, ownerNames } from "../sleep/index.js";
import {
  CARRIED_BY_MAX_CHARS,
  CLAIMS_ERA_CUTOFF_KEY,
  CLAIMS_ERA_RECORDED_KEY,
  SAID_BY,
  STATUSES,
  aboutMarkOf,
  checkFeelings,
  checkTraits,
  defaultStrength,
  foldMarkFrom,
  levelStrength,
  readLevelWord,
  inheritFrom,
  isStoreError,
  occurredOnOf,
  repairEmotion,
  rowToPhysics,
  saidByOf,
  splitNote,
  statusOf,
} from "../store/index.js";
import { dreamStep, dreamUndone, dreamWritten, dreamedBy, mayDream, nightElsewhere, nightIs, shownErased } from "../sync/night-door.js";
import type { AboutMark, AboutSetter, DreamChangeRow, DreamRow, DreamShownRow, FeelingInput, MemoryRow, MemoryStatus, ProseDoc, SaidBy, ReadOnlyStore, Store } from "../store/index.js";
import { TUNABLES as PHYSICS } from "../physics/index.js";
import { addDays, isDay } from "../time.js";
import { dateLeftOnOf, DATE_LEFT_ON_META_KEY, DONE_CARRIED_META_KEY, doneCarried, livedOn } from "../types.js";
import type { Kind } from "../types.js";
import { NOTHING_CLOSED, namesClosed, nightFolder } from "./slices.js";
import { DREAM_MARK, carriesDreamMark } from "./mark.js";
import { pairsAmong, readDay, strongerMark } from "./day.js";
import type { DayMark, DayRead } from "./day.js";
import { mindRanked, noteMindShown } from "./mind.js";
import type { MindItem } from "./mind.js";
import { chapterEntries, entryKey, entryLine, entrySummary, fitEpisodes, leanChapterHead, leanDate, leanEntry, readerChapters, shownEntry, summarized, withSummaries } from "./slices.js";
import { chapterSummaries } from "../self/summaries.js";
import type { ChapterEntry, EpisodeInView, EpisodesFit, ShownChapter, ShownEntry } from "./slices.js";
import { DREAM_ACTIONS, DREAM_TUNABLES } from "./tunables.js";
import type { DreamAction } from "./tunables.js";
import { TUNABLES as SCHEMAS_TUNABLES } from "../schemas/tunables.js";
import { isTold } from "../told.js";
import {
  FOLD_SOURCE,
  SLOT_SOURCE,
  THEY_SAID,
  flag as flagContradiction,
  pairStanding,
  provisionalOf,
  reinstateSlot,
  releaseOrphanSlots,
  settle as settleContradiction,
  slotExempt,
  supersede as supersedeThroughDoor,
  theySaid,
  undo as undoContradiction,
  withdrawSlot,
} from "../reconsolidation.js";

export { DREAM_ACTIONS, DREAM_TUNABLES } from "./tunables.js";
export type { DreamAction } from "./tunables.js";
export { MIND_TUNABLES, mindRanked, onMyMind } from "./mind.js";
export type { MindItem } from "./mind.js";
export { CARRIED_TOLD_NOTE, CORE_MENTIONED_PREFIX, REFLECT_QUESTIONS, REFLECT_TUNABLES, Reflections, reflectionOpener, unmarkedOfferCap } from "./reflect.js";
export { coreAsks, coreWaiting } from "./core-ask.js";
export type { CoreAsk, CoreDecided } from "./core-ask.js";
// Wave 2 lane B (2026-10-21): the night's tagging ask, a child of its own.
export { applyTagsAnswer, askTags, renderTagsBundle, tagNights, tagsBundle, tagsPrompt, undoNightTags, undoTagNight, NIGHT_CARD_KINDS, OWN_TAG_VIAS, SUBJECT_KIND_BY_PREFIX, TAGS_ASK_PREFIX, TAGS_NIGHT_PREFIX } from "./tags.js";
export type { TagNight, TagsAnswer, TagsApplied, TagsBundle } from "./tags.js";
export { forgetCards, forgetErased, undoCardsNight, cardsNightLines, cardsUndoneLine, CARDS_TUNABLES, CARD_FACT_REASON, CARD_UNDONE_REASON, CARDS_ASK_KEY, CARDS_NIGHT_PREFIX, CARDS_TRIED_KEY, cardFullPrompt, cardsNightOf, cardsPrompt, cardPersonNamed } from "./cards.js";
export type { CardsAnswer, CardsApplied, CardsUndone } from "./cards.js";
export { FEELING_WEEKS_TUNABLES, awakeFeelingCounts, feelingWeeks } from "./feeling-weeks.js";
// The wake's "Last night:" line (2026-10-25, wake polish).
export { NIGHT_LINE_CHANGES, NIGHT_LINE_HEAD, NIGHT_LINE_READ, NIGHT_LINE_STALE_DAYS, NIGHT_OF_HEAD, nightChangeWords, nightLine, nightOf } from "./night-line.js";
export type { NightDream, NightFacts, NightReflection } from "./night-line.js";
export type { FeelingWeeks } from "./feeling-weeks.js";
export type { ReflectBundle, ReflectContext, ReflectFinish, ReflectItem, ReflectOutcome, ReflectRefusal } from "./reflect.js";

/**
 * THE MARK a dream's words carry — the bundle, the hand-back, the launch
 * prompt. `remember/spans.ts#enters` refuses any turn whose text contains it,
 * and the Claude Code reader tags such a block `dream`, so a dream can never
 * become a lived memory by the back door (the boundary sweep mints from
 * transcripts, and the hand-back lands in the parent's). Spelled in `mark.ts`.
 */
export { DREAM_MARK, carriesDreamMark } from "./mark.js";

/** The opener of one dream's hand-back: `⟦counterparts:dream drm_…⟧`. */
export function dreamOpener(id: string): string {
  return `${DREAM_MARK} ${id}⟧`;
}

/** Durable event names (the dashboard's registry and `fired` read them). */
export const DREAM_BEGUN_EVENT = "dream.begun";
export const DREAM_CHANGED_EVENT = "dream.changed";
export const DREAM_JOURNALED_EVENT = "dream.journaled";
export const DREAM_UNDONE_EVENT = "dream.undone";
/** A night's new memories put back in the queue because the part carrying them never reached the dreamer (Lane 0, 2026-10-10). */
export const DREAM_REQUEUED_EVENT = "dream.requeued";
/** A refused fold's parts, carried back into the queue for the next night (Group 3 part C, 2026-10-11): `ids`, comma-joined. */
export const DREAM_CARRIED_EVENT = "dream.carried";
export const DREAM_ASK_EVENT = "dream.ask";

/** The archive reason a merged original carries, and the one an undone dream's output carries. */
export const DREAM_MERGE_REASON = "dream-merge";
export const DREAM_UNDONE_REASON = "dream-undone";

/**
 * Meta latch a contradiction raised awake WAS kept under before v10
 * (`dream.raised.<dream>.<seq>`). Since v10 the pair's own `raised_day` is the
 * latch; the upgrade carried every one of these onto it.
 */
export const RAISED_PREFIX = "dream.raised.";

/** Why a memory is in the bundle. */
export type DreamRole = "new" | "neighbour" | "mixing" | "lookback" | "on-mind" | "today";

/**
 * One memory as a dream is shown it (2026-09-28): enough to decide on —
 * kind, when, what it is about, its strongest feeling, why it is here, and
 * its whole length — and its words at the fidelity tonight's room gave it:
 * `whole`, an `excerpt`, or its `line`. A lookup fetches the rest.
 */
export interface DreamItem {
  readonly id: string;
  /** `earlier (now mem_…)` when a later memory settled over it (`recall/standing.ts#earlierMarkOf`, 2026-10-11). */
  readonly standing?: string;
  /** A reader host's own note, labelled (option B, `reader-note.ts#readerNoteLine`): never mine, never a source. */
  readonly reader?: string;
  /** Marked as the person's words (`reconsolidation.ts#THEY_SAID`, 2026-12-22). Absent: not said to be theirs. */
  readonly saidBy?: string;
  readonly kind: Kind;
  readonly why: DreamRole;
  readonly fidelity: Exclude<Fidelity, "id">;
  readonly text: string;
  /** The whole text's length in characters. */
  readonly chars: number;
  /** Emotional intensity (physics §5.10), rounded. */
  readonly felt: number;
  /** Its strongest recorded feeling, as a word, or null. */
  readonly feeling: string | null;
  /** What it is marked as being about, or null. */
  readonly about: string | null;
  readonly strength: number;
  /** The lived day it was made, and the calendar date it was learned. */
  readonly day: number;
  readonly learned: string;
  /** The day it was LIVED, when that is not the day it was learned: a memory
   *  written up second-hand (2026-10-01, `types.ts#livedOn`). */
  readonly lived?: string;
  readonly core: boolean;
}

/** One entry of a chapter as the dream is shown it. */
export type DreamEntry = ShownEntry;

/**
 * A session's journal since the last dream: its new entries, sliced at the
 * chapter headings; `earlier` counts the entries a dream already saw.
 */
export type DreamChapter = ShownChapter;

/** THE QUEUE, as the bundle states it (2026-09-28). */
export interface DreamQueue {
  /** Undreamed memories in the queue tonight (within reach, shown to no dream that stands). */
  readonly new: number;
  /** Of them, shown tonight. */
  readonly tonight: number;
  /** Of them, not shown tonight: they wait for the next night. */
  readonly waiting: number;
  /**
   * Left the queue since the last dream, never dreamed: fell below reach on
   * their own curve (they fade as ordinary memories; recall still finds them).
   * The name is kept from the fixed window it counted before 2026-10-11.
   */
  readonly agedOut: number;
  /** Of the queue, parts of a fold the last night could not make, carried back in (absent when none). */
  readonly carried?: number;
}

export interface DreamBundle {
  readonly dream: string;
  readonly date: string;
  readonly livedDay: number;
  readonly lastDreamed: string | null;
  /**
   * TODAY, AS DAY'S END TOLD IT (2026-10-23, lane D2, `self.DAY_SUMMARY`):
   * the few lines day's end left about the day before this dream — read
   * first, a header over the bundle, never in place of `fresh`, `today`,
   * `mixing` or `lookback`. Absent when there is none, or the switch is off.
   */
  readonly daysEnd?: { readonly about: string; readonly text: string; readonly cites: readonly string[] };
  /** What one dream may change, by action — and `fold`, a gist flagged `fold` (its own ceiling, 2026-10-11). */
  readonly limits: Readonly<Record<DreamAction | "fold", number>>;
  readonly selfPage: string | null;
  /** The self page's whole length (the `self_page` tool reads it whole). */
  readonly selfPageChars: number | null;
  readonly wake: string | null;
  readonly wakeChars: number | null;
  readonly owner: { readonly names: readonly string[]; readonly memories: readonly string[] };
  /** The journal's new entries — in this part. Later parts carry the rest. */
  readonly chapters: readonly DreamChapter[];
  /** Every memory shown, once, by id — in this part. Later parts carry the rest. */
  readonly memories: Readonly<Record<string, DreamItem>>;
  /** Tonight's new memories, most important first, each with its nearest older neighbours. */
  readonly fresh: readonly { id: string; neighbours: readonly string[] }[];
  readonly mixing: readonly string[];
  readonly lookback: readonly string[];
  /**
   * THE DAY'S REPLAY (2026-10-19, feedback-loop part E): memories the day
   * since the last dream used, rated useful or drew on, strongest first, with
   * how — `reward` (named in `drewOn` or rated 3: replay me), `used` (opened,
   * quoted, a lived return), `useful` (rated 2). A new one tonight is in
   * `fresh` too; one already dreamed is here in the role `today`.
   */
  readonly today: readonly { readonly id: string; readonly mark: Exclude<DayMark, "shown"> }[];
  /** Pairs the day used together in one session, both shown tonight: the replay's first links to weigh. */
  readonly todayPairs: readonly (readonly [string, string])[];
  /**
   * WHAT'S ON MY MIND (2026-09-27): a few open things beside the day — what is
   * coming up, a pair a dream flagged, where the work stands. Not new; the
   * dream may draw on them. Their memory ids are in `memories` too.
   */
  readonly onMind: readonly MindItem[];
  /** Open things beyond the few shown, counted (they stay open). */
  readonly onMindMore?: number;
  /** Slot proposals waiting beyond tonight's few "to confirm" (2026-10-11), counted: they wait for another night. */
  readonly toConfirmMore?: number;
  readonly queue: DreamQueue;
  /**
   * How tonight's room was spent: memories and entries shown whole, as an
   * excerpt, as a line; and `notShown`, related memories (never a new one —
   * those wait) the room did not take.
   */
  readonly shownAs: { readonly whole: number; readonly excerpt: number; readonly line: number; readonly notShown: number };
  /** How to read the rest, said up front, in words. */
  readonly lookup: string;
  /** IN PARTS: null when the bundle came whole; otherwise this is part 1 of `of`, and `next` says how to fetch the rest. */
  readonly parts: { readonly part: number; readonly of: number; readonly next: string } | null;
  /**
   * RESUMED (2026-09-28): this dream began earlier, in a session that closed
   * before it woke — the date it began and what it had already changed.
   */
  readonly resumed?: { readonly from: string | null; readonly changes: Readonly<Record<string, number>> };
}

export type DreamRefusal =
  | "observer"
  | "dreamed-today"
  | "dreaming-now"
  | "nothing-new"
  | "unknown-dream"
  | "not-this-session"
  | "dream-closed"
  | "no-such-part"
  /** With sync on: another computer has this date's night, or had it. */
  | "elsewhere"
  /** With sync on: this computer hasn't been given the night yet. */
  | "not-claimed"
  /** With sync on: a memory it was shown has been deleted for good since. It writes nothing further but that it was dreamed. */
  | "erased-since";

/** What its journal says then, whatever it was sent. */
const ERASED_SINCE = "[This dream's journal was redacted: a memory it was shown was deleted for good while it was being dreamed.]";

/** `associate.ProposeReport`, structurally — what a proposed link did. */
export interface DreamLinkReport {
  readonly reason: string;
  /** Pairs that landed. */
  readonly pairs: number;
  /** The pairs that landed, in the order proposed. */
  readonly landed: readonly { a: string; b: string }[];
  /** Pairs refused because an endpoint had no room — a proposal never evicts. */
  readonly noRoom: number;
  readonly blocked: number;
  readonly frozen: number;
}

/** What the composition root hands this module. */
export interface DreamContext {
  readonly store: Store;
  readonly observer: boolean;
  /** The credential battery (`bridge.episodeGate`), for every word a dream writes. */
  readonly gate: (text: string, sessionId: string) => { ok: true; text: string } | { ok: false; reason: string };
  readonly page: () => string | null;
  readonly wake: () => string | null;
  /** The person's calendar date today (`YYYY-MM-DD`). */
  readonly today: () => string;
  /**
   * A day nothing dreams (2026-10-12): the first meeting's days
   * (`onboarding.ts#meetingDay`) — the gate says `meeting-day`, and no run,
   * catch-up included, starts. Absent: no day is held.
   */
  readonly holds?: (at: string) => boolean;
  /** `associate.retargetOnSupersede`, so a merged memory inherits its originals' links. */
  readonly retarget?: (oldId: string, newId: string, day: number) => void;
  /**
   * `associate.propose` — a link or a gist's ties, written through the edge
   * module's rules (live endpoints, pinned frozen, decayed weight, count cap,
   * outgoing bound) instead of a raw upsert (2026-09-28). Absent, this module
   * binds its own `Associate` over the same store: there is no path that
   * writes an edge around homeostasis.
   */
  readonly link?: (pairs: readonly { a: string; b: string }[], weight: number, day: number) => DreamLinkReport;
  readonly emit?:(name: string, ref?: string, data?: Record<string, string | number | boolean | null>) => void;
  /**
   * The owner's name as the store knows it (the identity core's `name`, `init
   * --name`), for lines that speak of the owner. Null or absent: "the owner".
   * Never a gendered pronoun.
   */
  readonly ownerName?: () => string | null;
  /** What the night may not read (`dream/slices.ts`): not shown, not merged, not folded. */
  readonly closed?: () => ReadonlySet<string>;
}

/** One proposed change, as the tool receives it. */
export interface DreamChange {
  readonly action: string;
  /** `belief-candidate` (lane C3): who or what the belief is about — "me", "us", or a name. */
  readonly subject?: string;
  readonly ids?: readonly string[];
  readonly id?: string;
  readonly a?: string;
  readonly b?: string;
  readonly text?: string;
  readonly title?: string;
  readonly kind?: string;
  readonly sources?: readonly string[];
  readonly core?: string;
  readonly emotion?: string;
  readonly strength?: number;
  /** MW1: a level in words (faint, mild, strong, overwhelming), read when `strength` is left out. */
  readonly level?: string;
  readonly carried_by?: string;
  readonly why?: string;
  readonly relevance?: number;
  readonly predictive?: number;
  /** `gist` (v12, 2026-10-03): when what it draws on happened, who said it, what kind of thing it is. */
  readonly occurredOn?: string;
  readonly saidBy?: string;
  readonly status?: string;
  /**
   * `gist` (2026-10-11, Group 3 part B): a FOLD — what several of the night's
   * memories add up to, the standing outcome — not an insight. It holds over
   * its parts through the one door (they fade, earlier under it) and starts at
   * their strength. Not a new action: a gist with this flag.
   */
  readonly fold?: boolean;
  /** `settle`: the memory that holds, the one it is over, and how (2026-09-29). */
  readonly holds?: string;
  readonly over?: string;
  readonly how?: string;
  /** `slot` (2026-10-11): a proposal "to confirm", and whether the two are one thing's earlier and later state. */
  readonly pair?: string;
  readonly same?: boolean;
}

export interface ChangeResult {
  readonly index: number;
  readonly action: string;
  readonly ok: boolean;
  readonly reason: string;
  /** The memory this change made or touched, when it made one. */
  readonly id?: string;
  /** Refused: what tripped it, in words (the id, the field). */
  readonly detail?: string;
  /** Written, with something to say: repaired, kept to a length (2026-09-28). */
  readonly note?: string;
}

/**
 * DREAMING, THE OWNER'S SETTING (2026-09-28, held lightly): `auto` — the first
 * session of a calendar day starts the nightly run on its own and says so in
 * one line; `ask` — the session asks first, as it did from 2026-09-26; `off` —
 * nothing is started or asked. Kept in the store's meta, so the hook, the MCP
 * server and the console all read one value; "no dreams" in conversation is
 * the dream tool's `setting` phase, and so is "dream on your own" (`auto`).
 *
 * THE DEFAULT IS `ask` (2026-09-29, held lightly): the person says yes at
 * least once, in the terminal where they can see the question; `auto` is
 * theirs to choose.
 */
export const DREAMING_SETTINGS = ["auto", "ask", "off"] as const;
export type DreamingSetting = (typeof DREAMING_SETTINGS)[number];
export const DREAMING_SETTING_KEY = "dream.setting";
export const DREAMING_DEFAULT: DreamingSetting = "ask";

/**
 * `auto` CHANGED MEANING in this version (2026-09-29, owner decision A): it was
 * "the session's model starts the run"; it is now "the host starts it
 * headless". So a store with `auto` written explicitly is set back to `ask`
 * ONCE, recorded, and the owner is told once; their next "dream on your own"
 * sets `auto` again. The marker says the once has happened — it is also
 * written by any setting chosen on this version, so a choice made before the
 * first hook ran is never undone.
 */
export const AUTO_RESET_KEY = "dream.setting.headless-reset";
/** Pending while the owner has not yet been told of the reset. */
export const AUTO_RESET_NOTICE_KEY = "dream.setting.headless-reset.notice";

/** The store's dreaming setting; the default when none was set or it will not read. */
export function dreamingSetting(store: Pick<Store, "getMeta">): DreamingSetting {
  try {
    const v = (store.getMeta(DREAMING_SETTING_KEY) ?? "").trim();
    return (DREAMING_SETTINGS as readonly string[]).includes(v) ? (v as DreamingSetting) : DREAMING_DEFAULT;
  } catch {
    return DREAMING_DEFAULT;
  }
}

/** One part of the nightly run. */
export type NightPart = "dream" | "writer" | "reflection";

/** The nightly run's order (`DREAM_TUNABLES.NIGHT_ORDER`), each part once. */
export function nightOrder(): NightPart[] {
  const parts: NightPart[] = [];
  for (const p of DREAM_TUNABLES.NIGHT_ORDER) if (!parts.includes(p)) parts.push(p);
  for (const p of ["dream", "writer", "reflection"] as const) if (!parts.includes(p)) parts.push(p);
  return parts;
}

/** Tonight's run in a few words, in its order: "updates your self page, then dreams, then reflects". */
export function nightSummary(): string {
  const words: Record<NightPart, string> = { writer: "closes the day", dream: "dreams", reflection: "reflects" };
  return nightOrder()
    .map((p) => words[p])
    .join(", then ");
}

/** The part after `part` in tonight's order, or null when it is the last. */
export function nightNext(part: NightPart): NightPart | null {
  const order = nightOrder();
  return order[order.indexOf(part) + 1] ?? null;
}

/**
 * THE HEADLESS NIGHTLY RUN'S RECORD (2026-09-29). With the setting `auto` the
 * host starts the run itself, in a windowless session nobody watches — so what
 * became of it is written down: ONE row per run, the latest in the store's meta
 * under `NIGHT_RUN_KEY` (what the gate, doctor and the dashboard read, one
 * lookup), and each state it passed through on the `dream.night` event log,
 * latched by run and state so a replay adds nothing. Ids, codes, counts and
 * times only — never words from the run.
 */
export const NIGHT_RUN_KEY = "dream.night";
export const NIGHT_RUN_EVENT = "dream.night";
export const NIGHT_RUN_STATES = ["started", "done", "partial", "failed", "timed-out", "could-not-start"] as const;
export type NightRunState = (typeof NIGHT_RUN_STATES)[number];

export interface NightRun {
  /** `nrn_…`, minted by the host when it starts the run. */
  readonly run: string;
  /** The calendar date whose run this is. */
  readonly date: string;
  readonly state: NightRunState;
  /** The whole night, or the reflection alone after a dream whose run was cut off. */
  readonly kind: "night" | "reflection";
  /** The session that started it; the run's writes are attributed to it. */
  readonly session: string;
  readonly startedAt: number;
  readonly endedAt: number | null;
  /**
   * Why it ended the way it did, as a short code: `no-claude`, `spawn-failed`,
   * `quick-exit`, `nothing-ran`, `unfinished`, `exit`, `watchdog`, `refused`,
   * `runner` (the host's own background process could not start), `unread`
   * (the store would not open once the child ended; `detail` says why),
   * `signed-out` (2026-10-27: a child failed saying the host had lost its
   * sign-in — a 401, "not logged in"; a `could-not-start`, so the next
   * session asks), `folder-setting` (2026-10-30: the folder setting would not
   * read, so the night held; also a `could-not-start`) — or null.
   */
  readonly reason: string | null;
  /**
   * A little more, when there is more: an error code, a refusal's name — and,
   * for a child that failed (`exit`, `quick-exit`, `signed-out`, since
   * 2026-10-27), one line of what the host said, at most 300 characters,
   * scrubbed of anything token- or key-shaped. Never the run's prose, the
   * prompt or a memory.
   */
  readonly detail: string | null;
  /**
   * The child's exit code, when it exited. With two children (2026-10-11),
   * the stopped one's (none), else the first non-zero exit, else the last one's.
   */
  readonly code: number | null;
  /** The dream this run journaled (or finished reflecting on), and its reflection. */
  readonly dream: string | null;
  readonly reflection: string | null;
  /**
   * WHICH PARTS OF THE RUN RAN (2026-09-29, owner): the page writer (its phase
   * was reached), the dream (journaled), the reflection (finished) — in the
   * run's order. A run that did some but not all is `partial`.
   */
  readonly parts?: readonly NightPart[];
  /**
   * WHICH CHILDREN RAN (2026-10-11): the whole night is two `claude -p`
   * children, one after the other — `dream` (the page writer and the dream)
   * and `reflection`, each with a fresh context — and the reflection alone is
   * one. In the order they ran, each with its exit, its time, and, for a child
   * not started, why (`NightChildRun.skipped`). Absent on rows from before.
   */
  readonly children?: readonly NightChildRun[];
  /** The child's watchdog, ms, as the host started it — what makes a `started` row LOST past it. */
  readonly timeoutMs?: number;
  /**
   * What the run slept through, ms (2026-11-01, NT1): the waiting process adds
   * to it each time it notices a sleep, so a run asleep is not read as LOST. A
   * run whose process has really gone stops adding. Absent: none noticed.
   */
  readonly sleptMs?: number;
  /**
   * WHAT THE HOST CUT (2026-10-09, U14 item 3): how the child's own transcript
   * read once it exited — `read`, `absent` (not where the host keeps it) or
   * `unreadable` — and, when read, how many of the run's tool results the host
   * showed the model only as a preview (one `mcp.result.spilled` row each).
   * Absent on a run whose child never started, and on rows from before.
   */
  readonly transcript?: "read" | "absent" | "unreadable";
  readonly spills?: number;
  /**
   * New memories put back in the dream's queue because the part carrying them
   * was cut (Lane 0, 2026-10-10; `Dreams#requeueSpilled`). Absent when nothing
   * was cut or nobody checked.
   */
  readonly requeued?: number;
  /**
   * WHAT THE NIGHT COST (2026-10-23): each child's tokens, as its own
   * `stream-json` `result` line said them — `null` for a child that ran and
   * said none (stopped mid-stream, or retried without the stream) — and their
   * `total` (null when no child said any). Only children that ran have a key.
   * Absent when the seat reports no usage, and on rows from before.
   */
  readonly usage?: NightUsage;
  /**
   * When its hand-back was carried to a prompt (or found already carried) —
   * so the per-prompt path READS this and writes nothing once it is set.
   * Absent until then.
   */
  readonly handedAt?: number;
}

/** One child's tokens, from its `result` line (`claude-code/transcript.ts#childUsage`). Counts only. */
export interface NightTokens {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheCreate: number;
  /** As the child reported it; on a subscription, a notional figure. */
  readonly costUsd: number;
}

/** A night's tokens, per child that ran, and their sum. */
export type NightUsage = { readonly [child in NightChildRun["child"]]?: NightTokens | null } & { readonly total: NightTokens | null };

/** The children's tokens summed; null when none said any. Pure. */
export function nightUsageOf(per: { readonly [child in NightChildRun["child"]]?: NightTokens | null }): NightUsage {
  const said = Object.values(per).filter((t): t is NightTokens => t !== null && t !== undefined);
  const total =
    said.length === 0
      ? null
      : {
          input: said.reduce((n, t) => n + t.input, 0),
          output: said.reduce((n, t) => n + t.output, 0),
          cacheRead: said.reduce((n, t) => n + t.cacheRead, 0),
          cacheCreate: said.reduce((n, t) => n + t.cacheCreate, 0),
          costUsd: Math.round(said.reduce((n, t) => n + t.costUsd, 0) * 1e6) / 1e6,
        };
  return { ...per, total };
}

/** All the tokens read or written, cached or not. */
export function nightTokenCount(t: NightTokens): number {
  return t.input + t.output + t.cacheRead + t.cacheCreate;
}

/** `812k tokens`, `1.4M tokens`: a night's total in a few words; null when it said none. */
export function nightTokensWords(usage: NightUsage | undefined): string | null {
  if (usage === undefined || usage.total === null) return null;
  const n = nightTokenCount(usage.total);
  if (!Number.isFinite(n)) return null;
  const words = n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1_000 ? `${String(Math.round(n / 1_000))}k` : String(n);
  return `${words} tokens`;
}

/** One child of a headless run (2026-10-11): ids, codes and times only. */
export interface NightChildRun {
  /** `tags` (2026-10-21, wave 2 lane B): the tagging child, after the reflection. `writer` (2026-10-23, `self.PAGE_SPLIT`): the page writer's own child, first. */
  readonly child: "writer" | "dream" | "reflection" | "tags" | "cards" | "card";
  /** Its exit code; null when it was stopped, or never started. */
  readonly code: number | null;
  readonly ms: number;
  readonly timedOut?: true;
  /**
   * NOT STARTED, and why — the reflection's child, after the dream's:
   * `quick-exit` (the first stopped straight away having begun nothing),
   * `reflected-today` (a reflection already finished today), `unread` (the
   * store would not open between them), `no-claude` or `spawn-failed` (it
   * could not be started).
   */
  readonly skipped?: string;
  /**
   * THE CHILD'S OWN SESSION ID, as its host named it (2026-10-22, lane L):
   * Claude Code's `--session-id`, chosen by the night before the child
   * starts. What ties a child's transcript (or its output) to this row by
   * name rather than by time. Absent when the host chose the id itself (a
   * child retried without the flag), for a child not started, and on rows
   * from before.
   */
  readonly hostSession?: string;
  /**
   * WHY IT FAILED (2026-10-27, R4): one line, at most 300 characters, from
   * what the host said — its error result, else its last STDERR line —
   * scrubbed of anything token- or key-shaped by the adapter before it gets
   * here. Absent when it exited 0, was stopped, or said nothing.
   */
  readonly detail?: string;
}

/** `dream:<id>,reflection:<id>`: the children that carry their own session id, for the event row; null when none does. */
export function nightChildSessions(children: readonly NightChildRun[]): string | null {
  const named = children.filter((c) => c.hostSession !== undefined && c.hostSession.length > 0);
  return named.length === 0 ? null : named.map((c) => `${c.child}:${c.hostSession as string}`).join(",");
}

/** `dream:0,reflection:skipped-reflected-today` — a run's children in one line, for its event row. */
export function nightChildrenWords(children: readonly NightChildRun[]): string {
  return children
    .map((c) => `${c.child}:${c.skipped !== undefined ? `skipped-${c.skipped}` : c.timedOut === true ? "timed-out" : c.code === null ? "none" : String(c.code)}`)
    .join(",");
}

/**
 * A `started` row past its watchdog and the grace: its process never reported
 * (review of #282, finding 4).
 */
export function nightRunLost(run: Pick<NightRun, "state" | "startedAt" | "timeoutMs" | "sleptMs">, now: number): boolean {
  if (run.state !== "started") return false;
  return now - run.startedAt > (run.timeoutMs ?? DREAM_TUNABLES.NIGHT_RUN_ASSUMED_MS) + (run.sleptMs ?? 0) + DREAM_TUNABLES.NIGHT_LOST_GRACE_MS;
}

/**
 * What a run did, in parts: "the page writer and the dream ran; the reflection
 * did not". What a run is FOR is the dream and the reflection (or the
 * reflection alone); the page writer is named when it ran, and never counted
 * missing — a night with no day before it has nothing for the writer to read.
 */
export function nightPartsWords(run: Pick<NightRun, "kind"> & Partial<Pick<NightRun, "parts" | "children">>): string {
  // THE CATCH-UP ALONE (2026-10-11): nothing it was for went missing.
  const skipped = dreamSkippedOf(run);
  if (skipped !== null) return `the catch-up ran; the dream and the reflection were skipped (${dreamSkippedWords(skipped)})`;
  const names: Record<NightPart, string> = { writer: "day's end", dream: "the dream", reflection: "the reflection" };
  const required: NightPart[] = run.kind === "reflection" ? ["reflection"] : ["dream", "reflection"];
  const ran = nightOrder().filter((p) => (run.parts ?? []).includes(p));
  const not = nightOrder().filter((p) => required.includes(p) && !ran.includes(p));
  const list = (ps: NightPart[]): string => ps.map((p) => names[p]).join(ps.length === 2 ? " and " : ", ");
  if (not.length === 0) return `${list(ran)} ran`;
  if (ran.length === 0) return `${list(not)} did not run`;
  return `${list(ran)} ran; ${list(not)} did not`;
}

/** What "no dreams" says about a run already going (owner decision D, 2026-09-29). */
export const NIGHT_RUN_FINISHES = "A run already under way in the background finishes; the setting takes effect from the next run.";

/** A fresh run id. */
export function newNightRunId(): string {
  return `nrn_${randomBytes(6).toString("hex")}`;
}

/** The store's latest headless run, or null when none was ever started (or it will not read). */
export function nightRunOf(store: Pick<Store, "getMeta">): NightRun | null {
  try {
    const raw = store.getMeta(NIGHT_RUN_KEY);
    if (raw === undefined || raw.length === 0) return null;
    const v = JSON.parse(raw) as Partial<NightRun>;
    if (typeof v.run !== "string" || typeof v.date !== "string" || typeof v.session !== "string") return null;
    if (!(NIGHT_RUN_STATES as readonly string[]).includes(String(v.state))) return null;
    return {
      run: v.run,
      date: v.date,
      state: v.state as NightRunState,
      kind: v.kind === "reflection" ? "reflection" : "night",
      session: v.session,
      startedAt: typeof v.startedAt === "number" ? v.startedAt : 0,
      endedAt: typeof v.endedAt === "number" ? v.endedAt : null,
      reason: typeof v.reason === "string" ? v.reason : null,
      detail: typeof v.detail === "string" ? v.detail : null,
      code: typeof v.code === "number" ? v.code : null,
      dream: typeof v.dream === "string" ? v.dream : null,
      reflection: typeof v.reflection === "string" ? v.reflection : null,
      ...(typeof v.handedAt === "number" ? { handedAt: v.handedAt } : {}),
      ...(typeof v.timeoutMs === "number" ? { timeoutMs: v.timeoutMs } : {}),
      ...(typeof v.sleptMs === "number" ? { sleptMs: v.sleptMs } : {}),
      ...(Array.isArray(v.parts) ? { parts: v.parts.filter((p): p is NightPart => p === "writer" || p === "dream" || p === "reflection") } : {}),
      ...(Array.isArray(v.children) ? { children: v.children.flatMap(childRunOf) } : {}),
      ...(v.transcript === "read" || v.transcript === "absent" || v.transcript === "unreadable" ? { transcript: v.transcript } : {}),
      ...(typeof v.spills === "number" ? { spills: v.spills } : {}),
      ...(typeof v.requeued === "number" ? { requeued: v.requeued } : {}),
      ...(usageOf(v.usage) === null ? {} : { usage: usageOf(v.usage) as NightUsage }),
    };
  } catch {
    return null;
  }
}

/** A row's `usage` read back, forgiving: a child's tokens kept only when every count is a number; null when there is nothing to read. */
function usageOf(raw: unknown): NightUsage | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const tokens = (t: unknown): NightTokens | null | undefined => {
    if (t === null) return null;
    if (typeof t !== "object" || Array.isArray(t)) return undefined;
    const r = t as Record<string, unknown>;
    const keys = ["input", "output", "cacheRead", "cacheCreate", "costUsd"] as const;
    if (!keys.every((k) => typeof r[k] === "number" && Number.isFinite(r[k]))) return undefined;
    return { input: r["input"] as number, output: r["output"] as number, cacheRead: r["cacheRead"] as number, cacheCreate: r["cacheCreate"] as number, costUsd: r["costUsd"] as number };
  };
  const per: { [child in NightChildRun["child"]]?: NightTokens | null } = {};
  for (const child of ["writer", "dream", "reflection", "tags", "cards", "card"] as const) {
    const t = tokens((raw as Record<string, unknown>)[child]);
    if (t !== undefined) per[child] = t;
  }
  return Object.keys(per).length === 0 ? null : nightUsageOf(per);
}

/** One child as a row carries it, forgiving: anything unreadable is left out. */
function childRunOf(raw: unknown): NightChildRun[] {
  if (raw === null || typeof raw !== "object") return [];
  const v = raw as Partial<Record<keyof NightChildRun, unknown>>;
  // `tags` too (2026-10-22): the tagging child (10-21) was dropped here, so a
  // row read back from meta lost it though the run and the event kept it.
  // `writer` too (2026-10-23): the page writer's own child.
  if (v.child !== "writer" && v.child !== "dream" && v.child !== "reflection" && v.child !== "tags" && v.child !== "cards" && v.child !== "card") return [];
  return [
    {
      child: v.child,
      code: typeof v.code === "number" ? v.code : null,
      ms: typeof v.ms === "number" ? v.ms : 0,
      ...(v.timedOut === true ? { timedOut: true as const } : {}),
      ...(typeof v.skipped === "string" ? { skipped: v.skipped } : {}),
      ...(typeof v.hostSession === "string" && v.hostSession.length > 0 ? { hostSession: v.hostSession } : {}),
      ...(typeof v.detail === "string" && v.detail.length > 0 ? { detail: v.detail } : {}),
    },
  ];
}

/** Why a run ended as it did, in a few words for a person ("the claude command was not found"). */
export function nightRunWords(run: Pick<NightRun, "state" | "reason" | "detail" | "code"> & Partial<Pick<NightRun, "dream" | "reflection">>): string {
  const code = run.code === null ? "" : ` (exit ${String(run.code)})`;
  // WHAT THE HOST SAID (2026-10-27, R4): the failing child's own line, after a colon.
  const said = run.detail === null || run.detail.length === 0 ? "" : `: ${run.detail}`;
  switch (run.reason) {
    case "signed-out":
      return `Claude Code was signed out${said}`;
    case "no-claude":
      return "the claude command was not found";
    case "spawn-failed":
      return `claude could not be started${run.detail === null ? "" : ` (${run.detail})`}`;
    case "quick-exit":
      return `claude stopped straight away${code}${said} — is it logged in? Or a claude too old for the night's flags — update it.`;
    case "nothing-ran":
      return "claude ran but used none of the dream tools (the counterparts MCP server was not there, or refused the session)";
    case "unfinished":
      return "it began but did not finish";
    case "unread":
      return run.detail === "SCHEMA_AHEAD"
        ? "it ran, but a newer build took the store while it ran, so what it did could not be read (an update mid-run)"
        : `it ran, but the store could not be read afterwards${run.detail === null ? "" : ` (${run.detail})`}`;
    case "watchdog":
      return (run.dream ?? null) === null && (run.reflection ?? null) === null ? "it ran too long and was stopped before it finished anything" : "it ran too long and was stopped";
    case "lost":
      return "it never reported back (its process went away — a restart, a kill)";
    case "refused":
      return `it was refused before it started${run.detail === null ? "" : ` (${run.detail})`}`;
    case "folder-setting":
      return "the folder setting would not read, so it held: no page, no dream, no reflection";
    case "runner":
      return `the background process could not start${run.detail === null ? "" : ` (${run.detail})`}`;
    case "exit":
      return `claude exited with an error${code}${said}`;
    default:
      return run.state === "done" ? "it finished" : run.state === "started" ? "it is running" : run.state === "partial" ? "it did part of the run" : `it ended ${run.state}${code}`;
  }
}

/**
 * Meta counter: how many times the calendar day's run was started again, as
 * `<date>:<n>` in ONE key — a new day overwrites the old count, so nothing
 * piles up to prune.
 */
export const RELAUNCHED_KEY = "dream.relaunched";

export interface DreamStatus {
  readonly last: DreamRow | null;
  readonly dreamedToday: boolean;
  readonly newSince: number;
  readonly due: boolean;
  readonly reason:
    | "due"
    | "observer"
    | "first-day"
    /** A day of the first meeting (`DreamContext.holds`): nothing dreams. */
    | "meeting-day"
    | "dreamed-today"
    | "asked-today"
    | "declined-today"
    | "too-little-new"
    /** The owner's setting is `off`. */
    | "off"
    /** A dream is open and was busy lately: a run is under way. */
    | "dreaming-now"
    /** With sync on: another computer has this date's night, or had it. */
    | "elsewhere";
  /** The owner's setting, read with the gate. */
  readonly setting: DreamingSetting;
  /** `newSince` is a floor: the per-prompt gate stopped counting at `MIN_NEW`. */
  readonly newSinceAtLeast?: boolean;
  /**
   * A dream begun and left behind — no journal, quiet for longer than
   * `ABANDONED_AFTER_MS` — that the next `begin` will RESUME (today's or
   * yesterday's). When the gate is due because of it, the line says so.
   */
  readonly leftBehind: DreamRow | null;
  /**
   * A dream journaled today whose REFLECTION was cut off (2026-09-28): the
   * run died between the journal and the reflection's finish. When the gate
   * is due because of it, the line starts the reflection only — not another
   * dream.
   */
  readonly reflectOnly: DreamRow | null;
}

/**
 * HOW THE SESSION SAYS THE DAY'S LINE (2026-10-01, lane 8 — the 09-30 plan's
 * build 4): once, in its first reply, as one plain sentence. The terminal line
 * is the extra; a session whose person sees no terminal still hears it.
 */
export function sayOnce(who: string): string {
  return `Tell ${who} this once, in your first reply, as one plain sentence of your own.`;
}

/**
 * THE DAY'S LINE, HELD for a session someone can see (2026-10-01, lane 8).
 * A turn no person started in a person's session (a subagent's hand-back) may
 * START the nightly run — a headless or SDK session no longer does (2026-11-01,
 * NT1, `hooks.ts#dreamLines`) — but nobody sees what it is told, so it leaves
 * the line here and the next person's turn says it (`Dreams#heldTold`, claimed
 * by `Dreams#claimHeldTold`). One row, the latest run's; empty once told.
 */
export const NIGHT_UNTOLD_KEY = "dream.night.untold";

export interface HeldTold {
  /** The run it is about. */
  readonly run: string;
  /** The calendar date of the run. */
  readonly date: string;
  /** For the PERSON, the terminal's line. */
  readonly notice: string;
  /** For the MODEL. */
  readonly context: string;
}

/**
 * THE DAY'S LINE, OFFERED and not yet claimed (`Dreams.offer`, 2026-09-29):
 * what the model is told, what the person is shown, and what the claim will
 * write. The host claims it (`Dreams.claimOffer`) only once it knows the
 * person's line is leaving; unclaimed, it is offered again at the next prompt.
 */
export interface DreamOffer {
  readonly at: string;
  readonly session: string;
  /** What the claim writes on the day's row: `launched` (auto) or `offered` (ask). */
  readonly state: "launched" | "offered";
  readonly setting: DreamingSetting;
  /** The HOST starts the run itself, headless, once it claims this (setting `auto`, 2026-09-29). */
  readonly headless: boolean;
  /**
   * The ASK a headless run that could not start falls back to: claimed over
   * the day's `launched` row as `offered`, recorded with `after:
   * "could-not-start"`, and NOT counted as a relaunch — nothing ran.
   */
  readonly fallback: boolean;
  /** For the MODEL: what to do, and what each answer means. */
  readonly context: string;
  /** For the PERSON, shown in the terminal. Null: nothing to show. */
  readonly notice: string | null;
  /** The queue's length when offered. */
  readonly fresh: number;
  /** A dream left behind the run resumes, or null. */
  readonly resumes: string | null;
  /** A dream whose reflection the run finishes alone, or null. */
  readonly reflects: string | null;
  /** The moment of the day's row the offer read — the claim reclaims it — or null when the day is unclaimed. */
  readonly priorAt: number | null;
  /**
   * THE CATCH-UP ALONE (2026-10-11, `Dreams#catchUpOffer`): the run starts
   * because write-ups from an earlier day are owed, and the dream is not due
   * for this reason — so the run writes them up and skips its dream and its
   * reflection. Absent on every other offer.
   */
  readonly dreamSkipped?: CatchUpOnlyReason;
}

/**
 * WHY A NIGHT RUNS FOR ITS CATCH-UP ALONE (2026-10-11): the two gate reasons
 * that leave a dream not due without anything having run or been asked today —
 * too little new since the last dream, or a store on its first lived day.
 * With sync on, two more (2027-01-01, `core/sync/nights.ts`): another computer
 * of this person's has the night, or the account that says whose it is couldn't
 * be reached. What this computer's own sessions owe is written up all the same.
 */
export const CATCH_UP_ONLY_REASONS = ["too-little-new", "first-day", "elsewhere", "no-account"] as const;
export type CatchUpOnlyReason = (typeof CATCH_UP_ONLY_REASONS)[number];

/** The reason a night skipped its dream for the catch-up alone, read off its children; null for any other run. */
export function dreamSkippedOf(run: Partial<Pick<NightRun, "children">>): CatchUpOnlyReason | null {
  const skipped = run.children?.find((c) => c.child === "dream")?.skipped;
  return (CATCH_UP_ONLY_REASONS as readonly string[]).includes(skipped ?? "") ? (skipped as CatchUpOnlyReason) : null;
}

/** That reason, in a few words for a person. */
export function dreamSkippedWords(reason: CatchUpOnlyReason): string {
  if (reason === "elsewhere") return "one of your computers already has this night";
  if (reason === "no-account") return "the account couldn't be reached, and with sync on only one computer dreams a night";
  return reason === "first-day" ? "a first day has no night behind it to dream on" : "too little new to dream on";
}

const KINDS: readonly Kind[] = ["self", "person", "entity", "skill", "place", "fact"];

export class Dreams {
  private readonly ctx: DreamContext;

  constructor(ctx: DreamContext) {
    this.ctx = ctx;
  }


  private get store(): Store {
    return this.ctx.store;
  }

  private ownLinker: Associate | null = null;
  /** What this propose call's links did, for the dream row (2026-09-28). */
  private linkTally = { gistLinks: 0, linkNoRoom: 0, linkFrozen: 0, linkFailed: 0 };
  /** Folds refused tonight for `FOLDS` (2026-10-11, Group 3 part B), in this `propose` call. */
  private foldOverflow = 0;
  /** The refused folds' parts carried to the next night (2026-10-11, Group 3 part C), in this `propose` call. */
  private foldCarried = 0;

  /** Every edge a dream writes goes through here (`DreamContext.link`). */
  private proposeLinks(pairs: readonly { a: string; b: string }[], day: number): DreamLinkReport {
    const r = this.link(pairs, DREAM_TUNABLES.LINK_WEIGHT, day);
    this.linkTally.linkNoRoom += r.noRoom;
    this.linkTally.linkFrozen += r.frozen;
    if (r.reason === "failed" || r.reason === "observer") this.linkTally.linkFailed += 1;
    return r;
  }

  /** The one door to the edge module, at a weight; never throws. */
  private link(pairs: readonly { a: string; b: string }[], weight: number, day: number): DreamLinkReport {
    try {
      return this.ctx.link !== undefined
        ? this.ctx.link(pairs, weight, day)
        : (this.ownLinker ??= new Associate({ store: this.store })).propose(pairs, weight, day);
    } catch {
      return { reason: "failed", pairs: 0, landed: [], noRoom: 0, blocked: 0, frozen: 0 };
    }
  }

  /**
   * THE REPLAY'S DEPOSIT (Group 4 item 3, 2026-10-11; review 06 C2): each new
   * memory tonight's bundle shows, with each older neighbour shown beside it,
   * proposed at `REPLAY_LINK_WEIGHT` — "dream proposes, waking use confirms".
   * Only pairs the bundle carries (the fit can leave a neighbour out), only
   * where there is room. Not recorded as a dream change: the dreamer did not
   * choose it, and it fades on its own if nothing uses it.
   */
  private replayDeposit(fresh: readonly { id: string; neighbours: readonly string[] }[], day: number): { pairs: number; landed: number; noRoom: number } {
    const pairs = fresh.flatMap((f) => f.neighbours.filter((n) => n !== f.id).map((n) => ({ a: f.id, b: n })));
    if (pairs.length === 0) return { pairs: 0, landed: 0, noRoom: 0 };
    const r = this.link(pairs, DREAM_TUNABLES.REPLAY_LINK_WEIGHT, day);
    return { pairs: pairs.length, landed: r.pairs, noRoom: r.noRoom };
  }

  private emit(name: string, ref?: string, data?: Record<string, string | number | boolean | null>): void {
    this.ctx.emit?.(name, ref, data);
  }

  // ── when ──────────────────────────────────────────────────────────────────

  /**
   * THE LAST DREAM THAT COUNTS — the newest one not undone, or null when this
   * store has never dreamed (or undid every dream). "Last dreamed", "dreamed
   * today" and `begin` read it; "new" is the QUEUE (`queue`), which passes
   * over a dream that will be resumed.
   */
  lastDream(): DreamRow | null {
    return this.store.dreams({ limit: 20 }).find((d) => d.state !== "undone") ?? null;
  }

  /** The owner's dreaming setting: `auto`, `ask` (the default) or `off`. */
  setting(): DreamingSetting {
    return dreamingSetting(this.store);
  }

  /**
   * CHANGE THE SETTING — the owner's word: "no dreams" in conversation (the
   * dream tool's `setting` phase) or `counterparts dream --setting`. Durable
   * (the store's meta), reversible the same way, recorded on the `dream.ask`
   * row with what it was before.
   */
  setSetting(
    value: string,
    input: { by: "session" | "owner"; session?: string | null },
  ): { ok: true; setting: DreamingSetting; before: DreamingSetting } | { ok: false; reason: "observer" | "not-a-setting" } {
    if (this.ctx.observer) return { ok: false, reason: "observer" };
    const v = value.trim().toLowerCase();
    if (!(DREAMING_SETTINGS as readonly string[]).includes(v)) return { ok: false, reason: "not-a-setting" };
    const before = this.setting();
    this.store.setMeta(DREAMING_SETTING_KEY, v);
    // A setting chosen on this version is never reset (`AUTO_RESET_KEY`).
    if (this.store.getMeta(AUTO_RESET_KEY) === undefined) this.store.setMeta(AUTO_RESET_KEY, "chosen");
    this.record(DREAM_ASK_EVENT, null, { state: "setting", setting: v, before, by: input.by });
    return { ok: true, setting: v as DreamingSetting, before };
  }

  // ── `auto` changed meaning: reset once (owner decision A, 2026-09-29) ──────

  /**
   * SET AN EXPLICIT `auto` BACK TO `ask`, ONCE PER STORE. True when it did.
   * The first call on this version writes the marker whatever it finds; a
   * store with no explicit `auto` is left as it is. Never throws; nothing
   * under observer.
   */
  resetAutoOnce(): boolean {
    if (this.ctx.observer) return false;
    try {
      if (this.store.getMeta(AUTO_RESET_KEY) !== undefined) return false;
      const explicit = (this.store.getMeta(DREAMING_SETTING_KEY) ?? "").trim() === "auto";
      this.store.setMeta(AUTO_RESET_KEY, explicit ? "reset" : "none");
      if (!explicit) return false;
      this.store.setMeta(DREAMING_SETTING_KEY, "ask");
      this.store.setMeta(AUTO_RESET_NOTICE_KEY, "pending");
      this.record(DREAM_ASK_EVENT, null, { state: "setting", setting: "ask", before: "auto", by: "upgrade", why: "auto-now-headless" });
      return true;
    } catch {
      return false;
    }
  }

  /** The owner's one line about the reset, while it has not been told; null otherwise. A read. */
  autoResetNotice(): { notice: string; context: string } | null {
    if (this.ctx.observer) return null;
    try {
      if (this.store.getMeta(AUTO_RESET_NOTICE_KEY) !== "pending") return null;
    } catch {
      return null;
    }
    return {
      notice: 'Counterparts: dreaming changed in this version — "on my own" now means a separate background session, so I set it back to asking. Say "dream on your own" to turn it on again.',
      context:
        'Counterparts: this version changed what the dreaming setting `auto` does — the host now runs the night itself, in a separate windowless session — so the owner\'s `auto` was set back to `ask`, once, and they are told so in the terminal. If they say "dream on your own", call the dream tool with phase "setting", value: "auto".',
    };
  }

  /** The reset was told: claimed once, ever (a latched event), and the pending mark cleared. */
  claimAutoResetNotice(session: string): boolean {
    if (this.ctx.observer) return false;
    try {
      const won = this.store.appendEvent({ name: `${DREAM_ASK_EVENT}.reset-told`, day: this.store.livedDay(), ref: null, payload: { session }, dedupKey: `${AUTO_RESET_KEY}:told` }) > 0;
      this.store.setMeta(AUTO_RESET_NOTICE_KEY, "told");
      return won;
    } catch {
      return false;
    }
  }

  // ── the headless run's record (2026-09-29) ─────────────────────────────────

  /** The latest headless run, or null. A read: one meta lookup. */
  nightRun(): NightRun | null {
    return nightRunOf(this.store);
  }

  /**
   * A HEADLESS RUN IS UNDER WAY: the latest run is `started` and not lost.
   * "No dreams" does not stop it (owner decision D, 2026-09-29): the setting
   * takes effect from the next run, and whoever turns it off is told so
   * (`NIGHT_RUN_FINISHES`).
   */
  nightRunUnderWay(): boolean {
    const night = this.nightRun();
    return night !== null && night.state === "started" && !nightRunLost(night, this.store.now());
  }

  /**
   * RECORD WHAT BECAME OF A HEADLESS RUN: the latest-run row (meta) and one
   * `dream.night` event for this state, latched by run and state. A terminal
   * state for an older run never overwrites a newer run's row. Never throws;
   * nothing under observer.
   */
  recordNightRun(run: NightRun): void {
    if (this.ctx.observer) return;
    try {
      const current = this.nightRun();
      if (current === null || current.run === run.run || current.startedAt <= run.startedAt) {
        this.store.setMeta(NIGHT_RUN_KEY, JSON.stringify(run));
      }
    } catch {
      /* the record is evidence; the run goes on */
    }
    this.emit(NIGHT_RUN_EVENT, run.run, { state: run.state, reason: run.reason });
    try {
      this.store.appendEvent({
        name: NIGHT_RUN_EVENT,
        day: this.store.livedDay(),
        ref: run.run,
        payload: {
          state: run.state,
          date: run.date,
          kind: run.kind,
          session: run.session,
          reason: run.reason,
          detail: run.detail,
          code: run.code,
          dream: run.dream,
          reflection: run.reflection,
          parts: run.parts === undefined ? null : run.parts.join(","),
          ...(run.children === undefined ? {} : { children: nightChildrenWords(run.children) }),
          ...(run.children === undefined || nightChildSessions(run.children) === null ? {} : { childSessions: nightChildSessions(run.children) }),
          // Why each failed child failed (2026-10-27, R4), already scrubbed by the adapter.
          ...(run.children === undefined || !run.children.some((c) => c.detail !== undefined)
            ? {}
            : { childDetails: Object.fromEntries(run.children.filter((c) => c.detail !== undefined).map((c) => [c.child, c.detail as string])) }),
          ms: run.endedAt === null ? null : run.endedAt - run.startedAt,
          // `ms` is the wall clock's; this is how much of it the machine slept.
          ...(run.sleptMs === undefined ? {} : { sleptMs: run.sleptMs }),
          ...(run.transcript === undefined ? {} : { transcript: run.transcript }),
          ...(run.spills === undefined ? {} : { spills: run.spills }),
          ...(run.requeued === undefined ? {} : { requeued: run.requeued }),
          // Counts only, per child and the total (2026-10-23).
          ...(run.usage === undefined ? {} : { usage: run.usage }),
        },
        dedupKey: `${NIGHT_RUN_EVENT}:${run.run}:${run.state}`,
      });
    } catch {
      /* the log is evidence, never a reason to fail the run */
    }
  }

  /**
   * HOLD THE DAY'S LINE for an interactive session (2026-10-01, lane 8): the
   * run `run` was started by a session nobody sees, so what it would have
   * been told waits here. Never throws; nothing under observer.
   */
  holdTold(input: { run: string; date: string }): void {
    if (this.ctx.observer) return;
    try {
      this.store.setMeta(NIGHT_UNTOLD_KEY, JSON.stringify({ run: input.run, date: input.date }));
    } catch {
      /* a line not held is a line not told; the run goes on */
    }
  }

  /**
   * THE HELD LINE, worded for `session`, if it is still worth saying on `at`:
   * the same date, the latest run is that run and still under way (one that
   * ended hands back what it did instead, `nightHandBackLine`), and nobody has
   * told it. A READ.
   */
  heldTold(at: string, session: string): HeldTold | null {
    try {
      const raw = this.store.getMeta(NIGHT_UNTOLD_KEY);
      if (raw === undefined || raw.length === 0) return null;
      const held = JSON.parse(raw) as { run?: unknown; date?: unknown };
      if (typeof held.run !== "string" || held.date !== at) return null;
      const night = this.nightRun();
      if (night === null || night.run !== held.run || night.state !== "started" || nightRunLost(night, this.store.now())) return null;
      const who = this.ownerName() ?? "the owner";
      const notice = `Counterparts: dreaming in the background (a few minutes). Say "no dreams" to turn it off.`;
      const context =
        `Counterparts: the nightly run started in the background earlier today, from a session nobody was watching (no terminal), and is still going. ${sayOnce(who)} ` +
        `${who} may also see it in the terminal ("${notice}"). What it did comes to a later prompt. If ${who} says "no dreams", call the dream tool with phase "setting", session: ${session}, value: "off" — it takes effect from the next run.`;
      return { run: held.run, date: at, notice, context };
    } catch {
      return null;
    }
  }

  /**
   * CLAIM THE HELD LINE the delivery is certainly about to show — once per
   * run across every session (an event latch), and the row emptied. False
   * when another session got there first or the write would not land.
   */
  claimHeldTold(run: string, session: string): boolean {
    if (this.ctx.observer) return false;
    try {
      const won = this.store.appendEvent({ name: `${NIGHT_RUN_EVENT}.told`, day: this.store.livedDay(), ref: run, payload: { session }, dedupKey: `${NIGHT_RUN_EVENT}.told:${run}` }) > 0;
      if (won) this.store.setMeta(NIGHT_UNTOLD_KEY, "");
      return won;
    } catch {
      return false;
    }
  }

  /**
   * CLAIM THE HAND-BACK of a headless run — once, ever, across every session:
   * an event latched by the run's id (`appendEvent` answers 0 when the latch
   * held). True for the one caller that gets it.
   */
  claimNightHandBack(run: string, session: string): boolean {
    if (this.ctx.observer) return false;
    try {
      return this.store.appendEvent({ name: `${NIGHT_RUN_EVENT}.handed`, day: this.store.livedDay(), ref: run, payload: { session }, dedupKey: `${NIGHT_RUN_EVENT}.handed:${run}` }) > 0;
    } catch {
      return false;
    }
  }

  /**
   * Is a dream due? No dream yet this CALENDAR day (2026-09-28: was the lived
   * day), the setting not `off`, no run under way, the day's line not yet
   * given (or given to a run that was left behind), and enough new — and
   * SHOWABLE — memory since the last dream. A read, and a CHEAP one: it runs
   * on every prompt, so the questions that need no scan are asked first, and
   * "new since" is one bounded read (`store.newMemoryIds`), counted only when
   * everything else says yes.
   */
  status(at: string = this.ctx.today()): DreamStatus {
    return this.gate(at, this.ctx.observer, DREAM_TUNABLES.MIN_NEW);
  }

  /**
   * THE QUEUE AS THE GATE COUNTS IT, without the gate's latches (S2 review,
   * 2026-10-26): new memories within reach, counted up to `MIN_NEW` at most.
   * A night made whole by owed write-ups counted as new (`OWED_COUNTS_AS_NEW`)
   * reads it again once its catch-up has run, and goes on to the dream only
   * when what the catch-up wrote brought it to `MIN_NEW` — a catch-up that
   * wrote nothing must not buy a dream on too little new. Reads only; 0 under
   * observer or when the store will not answer.
   */
  queuedNew(at: string = this.ctx.today()): number {
    if (this.ctx.observer) return 0;
    try {
      return this.queue({ ask: true, skip: (d) => this.passedOver(d, at), enough: DREAM_TUNABLES.MIN_NEW }).ids.length;
    } catch {
      return 0;
    }
  }

  /**
   * THE GATE ITSELF — `status` asks it in this module's stance. Reads only.
   * (`previewAsk`, which asked it as a live session for the dashboard's
   * Tonight box, was removed 2026-10-09 with no caller left: NOTES.)
   */
  private gate(at: string, observer: boolean, enough?: number): DreamStatus {
    const setting = this.setting();
    const last = this.lastDream();
    const day = this.store.livedDay();
    const open = last !== null && last.state === "begun" ? last : null;
    const busy = open !== null && !this.abandoned(open);
    const leftBehind = open !== null && !busy && this.resumable(open, at) && this.store.dreamChanges(open.id).length > 0 ? open : null;
    // THE CALENDAR DAY (2026-09-28, I32's reason): the lived clock advances
    // inside the sleep cycle a worker runs, so a gate on it can miss nights.
    const dreamedToday = last !== null && last.state === "journaled" && this.onDay(last, at, day);
    const base = { last, dreamedToday, newSince: 0, due: false, setting, leftBehind, reflectOnly: null };
    if (observer) return { ...base, reason: "observer" };
    // THE FIRST MEETING'S DAYS (2026-10-12, onboarding round 1): the first
    // dream waits for the next lived day, and never dreams on half a meeting.
    if (this.ctx.holds?.(at) === true) return { ...base, reason: "meeting-day" };
    // A store on its first lived day has no night behind it yet: "I haven't
    // dreamed since …" needs a since.
    if (day < 1) return { ...base, reason: "first-day" };
    // ANOTHER COMPUTER'S NIGHT (2027-01-01): dreamed there, or being dreamed. Its reflection is that computer's to finish too.
    if ((dreamedToday && last !== null && dreamedBy(this.store, last.id) !== null) || (!dreamedToday && nightElsewhere(this.store, at) !== null)) {
      return { ...base, reason: setting === "off" ? "off" : "elsewhere" };
    }
    if (dreamedToday) {
      // DREAMED, BUT THE REFLECTION WAS CUT OFF: the line starts the
      // reflection alone, under the same latch and the same cap.
      const ask = setting === "off" ? undefined : this.store.dreamAsk(at);
      if (last !== null && ask !== undefined && this.reflectionLeftBehind(last, at, day) && this.mayStartAgain(ask, last, at)) {
        return { ...base, due: true, reason: "due", reflectOnly: last };
      }
      return { ...base, reason: "dreamed-today" };
    }
    if (setting === "off") return { ...base, reason: "off" };
    if (busy) return { ...base, reason: "dreaming-now" };
    // A HEADLESS RUN STILL INSIDE ITS WATCHDOG is under way, whether or not its
    // dream has begun yet (review of #282, finding 10): a watchdog longer than
    // `ABANDONED_AFTER_MS` must not let a second run start beside it. Nor a run
    // of an earlier date (review of #712): one asleep past midnight wakes and goes
    // on now, and the morning's prompt would start another on its dream. A row
    // dated AHEAD is a clock since put right, and its process has long gone.
    const night = this.nightRun();
    if (night !== null && night.state === "started" && night.date <= at && !nightRunLost(night, this.store.now())) return { ...base, reason: "dreaming-now" };
    const ask = this.store.dreamAsk(at);
    if (ask !== undefined) {
      if (ask.state === "declined") return { ...base, reason: "declined-today" };
      if (!this.mayStartAgain(ask, leftBehind, at)) return { ...base, reason: "asked-today" };
    }
    // THE QUEUE (2026-09-28): every undreamed memory in the window, not only
    // what arrived since the last dream began — what a night could not take
    // waits, and counts here.
    // THE PER-PROMPT PATH COUNTS ONLY AS FAR AS IT NEEDS (review of build B):
    // `status` stops at `MIN_NEW` (and says the count is a floor); the line
    // counts the whole queue.
    const q = this.queue({ ask: true, skip: (d) => this.passedOver(d, at), ...(enough === undefined ? {} : { enough }) });
    const newSince = q.ids.length;
    // A RUN LEFT BEHIND is due whatever the count: its dream is half-done, and
    // the reflection after it never ran.
    if (leftBehind !== null) return { ...base, newSince, due: true, reason: "due" };
    const reason = newSince < DREAM_TUNABLES.MIN_NEW ? "too-little-new" : "due";
    return { ...base, newSince, due: reason === "due", reason, ...(q.stopped ? { newSinceAtLeast: true } : {}) };
  }

  /**
   * MAY THE DAY'S LINE GO OUT AGAIN (2026-09-28)? Only when the run it started
   * was left behind — a dream begun and gone quiet (`behind`), a journaled
   * dream whose reflection never finished (`behind` too), or a LAUNCH no
   * living dream followed (the session closed first; a dream that began,
   * changed nothing and went quiet does not count as following it). Only for
   * a line that launched a run — with `ask`, the launch flips the row to
   * `launched` (`launched`) — so an ask nobody answered is not asked again.
   * Only after the line has itself been quiet for `ABANDONED_AFTER_MS`, and at
   * most `RELAUNCHES_PER_DAY` times a day.
   */
  private mayStartAgain(ask: { state: string; at: number }, behind: DreamRow | null, at: string): boolean {
    if (ask.state !== "launched" && ask.state !== "offered") return false;
    // THE HEADLESS RUN THIS LINE STARTED COULD NOT START (2026-09-29): ask at
    // once — no quiet window to wait out, there is no run to wait for — under
    // the same cap.
    // Not counted as a relaunch (review of #282, finding 7): nothing ran, and
    // the ask it becomes is not asked again.
    if (ask.state === "launched" && this.fellBack(at, ask.at) !== null) return true;
    if (this.store.now() - ask.at <= DREAM_TUNABLES.ABANDONED_AFTER_MS) return false;
    if (this.relaunches(at) >= DREAM_TUNABLES.RELAUNCHES_PER_DAY) return false;
    if (behind !== null) return true;
    if (ask.state !== "launched") return false;
    const followed = this.store
      .dreams({ sinceAt: ask.at, limit: 20 })
      .filter((d) => d.state !== "undone" && !(d.state === "begun" && this.abandoned(d) && this.store.dreamChanges(d.id).length === 0));
    return followed.length === 0;
  }

  /**
   * THE REFLECTION AFTER A DREAM JOURNALED TODAY WAS LEFT BEHIND: none
   * finished today, none begun lately (a run still reflecting), and the dream
   * itself finished longer ago than `ABANDONED_AFTER_MS` (a run about to
   * reflect).
   */
  private reflectionLeftBehind(dream: DreamRow, at: string, day: number): boolean {
    const now = this.store.now();
    if (dream.finished_at !== null && now - dream.finished_at <= DREAM_TUNABLES.ABANDONED_AFTER_MS) return false;
    for (const r of this.store.reflections({ limit: 10 })) {
      const today = this.onDay(r, at, day);
      if (today && r.state === "reflected") return false;
      if (r.state === "begun" && now - r.started_at <= DREAM_TUNABLES.ABANDONED_AFTER_MS) return false;
    }
    return true;
  }

  /** How many times today's run was started again (`RELAUNCHED_KEY`, `<date>:<n>`). */
  private relaunches(at: string): number {
    const raw = this.store.getMeta(RELAUNCHED_KEY) ?? "";
    const i = raw.lastIndexOf(":");
    if (i < 0 || raw.slice(0, i) !== at) return 0;
    const n = Number(raw.slice(i + 1));
    return Number.isFinite(n) ? n : 0;
  }

  /**
   * THE RUN WAS LAUNCHED (2026-09-28): the dream tool's `launch` phase. The
   * day's row becomes `launched` — claimed if the line never went out (the
   * owner asked for a dream), flipped from `offered` when the owner said yes
   * to an ask — so a run that dies before its dream begins is started again
   * the way `auto`'s is. The row's moment moves to now: the quiet window
   * counts from the launch. A declined day stays declined.
   */
  launched(input: { at: string; session: string }): void {
    if (this.ctx.observer) return;
    try {
      const day = this.store.livedDay();
      const row = this.store.dreamAsk(input.at);
      if (row === undefined) {
        if (this.store.setDreamAsk({ date: input.at, state: "launched", session: input.session, day })) {
          this.record(DREAM_ASK_EVENT, null, { state: "launched", date: input.at, setting: this.setting() });
        }
        return;
      }
      if (row.state === "declined") return;
      const flipped = this.store.reclaimDreamAsk({ date: input.at, prevAt: row.at, state: "launched", session: input.session, day });
      if (flipped && row.state === "offered") this.record(DREAM_ASK_EVENT, null, { state: "launched", date: input.at, setting: this.setting(), after: "ask" });
    } catch {
      /* the latch is bookkeeping; the launch goes on */
    }
  }

  /** Was this dream on that calendar day? Its date, else (a row with none) its lived day. */
  private onDay(row: { date: string | null; day: number }, at: string, day: number): boolean {
    return row.date !== null && row.date.length > 0 ? row.date === at : row.day >= day;
  }

  /** Today's or yesterday's: a dream left behind that the next `begin` resumes. */
  private resumable(row: Pick<DreamRow, "date" | "day">, at: string): boolean {
    if (row.date !== null && isDay(row.date) && isDay(at)) return row.date >= addDays(at, -1);
    return row.day >= this.store.livedDay() - 1;
  }

  /**
   * Is a dream under way in ANY session: begun, not journaled, and not left
   * behind? (HD1 fix round: a chat's delete waits for hosted's in-chat night.)
   */
  busyAnywhere(): boolean {
    return this.store.dreams({ limit: 5 }).some((d) => d.state === "begun" && !this.abandoned(d));
  }

  /** Is a dream under way in this session: begun by it, and not left behind? */
  busyIn(session: string): boolean {
    return this.store.dreams({ limit: 5 }).some((d) => d.state === "begun" && d.session === session && !this.abandoned(d));
  }

  /** Begun, not journaled, and quiet — no change — for longer than `ABANDONED_AFTER_MS`. */
  private abandoned(row: Pick<DreamRow, "id" | "state" | "started_at">): boolean {
    if (row.state !== "begun") return false;
    const changes = this.store.dreamChanges(row.id);
    const lastAt = changes.reduce((m, c) => Math.max(m, c.at), row.started_at);
    return this.store.now() - lastAt > DREAM_TUNABLES.ABANDONED_AFTER_MS;
  }

  /**
   * A dream the gate passes over: begun, left behind, and about to be resumed
   * or closed by the next `begin` — what it was shown is its own again, so it
   * does not take memories out of the queue. The gate and `begin` count the
   * same queue.
   */
  private passedOver(d: DreamShownRow, at: string): boolean {
    return d.state === "begun" && this.abandoned(d) && (this.resumable(d, at) || this.store.dreamChanges(d.id).length === 0);
  }

  /**
   * THE LINE, OFFERED — at most once per calendar day across every session
   * (the `dream_asks` latch is the claim, `claimOffer`: of two sessions racing,
   * one gets it), and again only for a run that was left behind. Null when it
   * is not due. A READ (2026-09-29): nothing is claimed or recorded here, so
   * the host can claim the day only once it knows the person will see the
   * line (the same rule as a plain reminder's beat).
   *
   * Two renderings, from the same gate: `notice`, for the PERSON — the host
   * shows it in the terminal — and `context`, for the MODEL. What they say
   * follows the owner's setting: `ask` shows the question and tells the model
   * what "dream", "dream on your own", not today and "no dreams" each mean;
   * `auto` is HEADLESS (`headless`): the host starts the run itself and the
   * lines only say so — or, when today's headless run could not start, the
   * line asks instead and says why.
   */
  offer(input: { at: string; session: string }): DreamOffer | null {
    const gated = this.status(input.at);
    if (!gated.due) return null;
    // The line says how many: the whole queue, counted once, here.
    const s = gated.newSinceAtLeast === true ? { ...gated, newSince: this.queue({ skip: (d) => this.passedOver(d, input.at) }).ids.length } : gated;
    // AUTO IS HEADLESS (2026-09-29) — unless today's headless run could not
    // start, when the line falls back to asking, with the reason.
    const fell = s.setting === "auto" ? this.fellBack(input.at) : null;
    const headless = s.setting === "auto" && fell === null;
    const prior = this.store.dreamAsk(input.at);
    const base = {
      at: input.at,
      session: input.session,
      state: headless ? "launched" : "offered",
      setting: s.setting,
      headless,
      fallback: fell !== null,
      fresh: s.newSince,
      resumes: s.leftBehind?.id ?? null,
      reflects: s.reflectOnly?.id ?? null,
      priorAt: prior?.at ?? null,
    } as const;
    const since = s.last === null ? "yet" : `since ${s.last.date ?? `lived day ${String(s.last.day)}`}`;
    const who = this.ownerName() ?? "the owner";
    const off = `If ${who} says "no dreams" (or never, or stop), call the dream tool with phase "setting", session: ${input.session}, value: "off" — it takes effect from the next run (a run already under way finishes), and it can be turned back on the same way.`;
    const launch = `call the counterparts dream tool with phase "launch", session: ${input.session}, and hand the prompt it returns to a background agent (the Agent tool), unchanged — it ${nightSummary()}.`;
    const reflect = s.reflectOnly === null ? "" : `call the counterparts reflect tool with phase "launch", session: ${input.session}, dream: ${s.reflectOnly.id}, and hand the prompt it returns to a background agent (the Agent tool), unchanged — it reflects on that dream.`;
    const cut = s.leftBehind === null ? null : `your dream of ${s.leftBehind.date ?? "a recent night"} was cut off (its session closed before it woke); it picks up where it stopped`;
    const why =
      s.reflectOnly !== null
        ? "today's run dreamed, but was cut off before it reflected"
        : (cut ?? `a new day, and you haven't dreamed ${since} (${String(s.newSince)} new memories)`);
    if (headless) {
      // THE HEADLESS RUN (2026-09-29): the HOST starts it, in a windowless
      // session of its own — the model launches nothing. It is told what is
      // happening, and how to turn it off.
      const doing = s.reflectOnly !== null ? "finishing my reflection" : cut !== null ? "picking up my dream where it was cut off" : "dreaming";
      const notice = `Counterparts: ${doing} in the background (a few minutes). Say "no dreams" to turn it off.`;
      return {
        ...base,
        notice,
        context:
          `Counterparts: ${why}. The nightly run ${s.reflectOnly !== null ? "(the reflection alone)" : `(it ${nightSummary()})`} is starting now in the background, on its own — a separate, windowless session this host starts; there is nothing for you to launch. ` +
          // NEUTRAL about the terminal (review of #282, finding 6): the run has
          // started either way, and the host shows the person's line only when
          // the envelope has room for it. THE SESSION SAYS IT (2026-10-01, lane
          // 8, build 4): once, in its first reply, one plain sentence — the
          // terminal line is the extra.
          `${sayOnce(who)} ${who} may also see it in the terminal ("${notice}"); if they ask, that is what is happening. What it did comes to a later prompt. ${off}`,
      };
    }
    if (fell !== null) {
      // THE HEADLESS RUN COULD NOT START: ask, here, and say why in one line.
      const words = nightRunWords(fell);
      // A held night's door refuses "dream" too until the file is fixed, so the line says that first.
      const next = fell.reason === "folder-setting" ? '`counterparts doctor` says which file to fix or remove; then say "dream".' : 'Say "dream" to do it here.';
      const notice = `Counterparts: I couldn't start dreaming on my own: ${words}${/[.?!]$/.test(words) ? "" : "."} ${next}`;
      const start = s.reflectOnly !== null ? reflect : launch;
      return {
        ...base,
        notice,
        context:
          `Counterparts: ${why}. The background run could not start (${fell.reason ?? fell.state}). ${sayOnce(who)} The terminal may also show them: "${notice}" Then do not ask again — wait for their word. ` +
          `If they say "dream" (or yes), ${start} If they say not today, call the dream tool with phase "decline". ${off}`,
      };
    }
    // ASK (2026-09-29): the PERSON is shown the question in the terminal, so
    // the model does not ask it again — it waits for their word.
    const onYourOwn = `If ${who} says "dream on your own", call the dream tool with phase "setting", session: ${input.session}, value: "auto", then start today's run exactly as for "dream", and tell ${who} in one line that from now on the first session of each day starts it by itself in the background (and "no dreams" turns it off).`;
    const noticeFor = (what: string): string => `Counterparts: ${what} Say "dream" to start, or "dream on your own" to let me do it each day.`;
    if (s.reflectOnly !== null) {
      const notice = noticeFor("my reflection after dreaming was cut off.");
      return {
        ...base,
        notice,
        context:
          `Counterparts: ${why}. ${sayOnce(who)} The terminal may also show them: "${notice}" Then do not ask again — wait for their word. If they say "dream" (or yes), ${reflect} ${onYourOwn} If they say not today, call the dream tool with phase "decline". ${off}`,
      };
    }
    const notice = noticeFor(cut === null ? `I haven't dreamed ${since} (${String(s.newSince)} new memories).` : `my dream of ${s.leftBehind?.date ?? "a recent night"} was cut off.`);
    return {
      ...base,
      notice,
      context:
        `Counterparts: ${cut === null ? `you haven't dreamed ${since} (${String(s.newSince)} new memories)` : cut}. ${sayOnce(who)} The terminal may also show them: "${notice}" Then do not ask again — wait for their word. ` +
        `If they say "dream" (or yes), ${launch} ${onYourOwn} If they say not today, call it with phase "decline" and don't bring it up again today. ${off}`,
    };
  }

  /**
   * TODAY'S HEADLESS RUN COULD NOT START (2026-09-29): the latest run is
   * today's and ended `could-not-start` — and, given `since`, started after
   * that moment (the day's line that launched it). Null otherwise.
   */
  private fellBack(at: string, since?: number): NightRun | null {
    const night = this.nightRun();
    if (night === null || night.date !== at) return null;
    if (since !== undefined && night.startedAt < since) return null;
    // THE CATCH-UP ALONE never tried a dream (review of #426): its failure is
    // not a dream that could not start, so under `auto` it turns nothing into
    // an ask — a dream due later that day comes through the ordinary relaunch,
    // headless, and falls back only if that run itself cannot start.
    if (dreamSkippedOf(night) !== null) return null;
    if (night.state === "could-not-start") return night;
    // A run that timed out, failed, or never reported (review of #282,
    // finding 4) falls back too — when it BEGAN NOTHING: one that dreamed
    // part-way is left behind, and the ordinary relaunch resumes it headless.
    const lost = nightRunLost(night, this.store.now());
    if (night.state !== "timed-out" && night.state !== "failed" && !lost) return null;
    if (this.beganSince(night.startedAt)) return null;
    return lost ? { ...night, reason: "lost" } : night;
  }

  /** Did a dream or a reflection begin at or after `t`? */
  private beganSince(t: number): boolean {
    try {
      return this.store.dreams({ sinceAt: t, limit: 1 }).length > 0 || this.store.reflections({ limit: 5 }).some((r) => r.started_at >= t);
    } catch {
      return false;
    }
  }

  /**
   * THE HAND-BACK OF A HEADLESS RUN, for the model to pass on: the dream's own
   * line (`handBackOf`) — what an Agent would have handed back to the session
   * that launched it, had there been one. Null when the run left nothing to
   * tell. The share, if any, is carried beside it (`Reflections.carryLine`).
   */
  nightHandBackLine(run: NightRun): string | null {
    // THE REFLECTION ALONE hands back its share only: the dream's line went out
    // with the run that dreamed it (review of #282, finding 5).
    if (run.kind === "reflection") return null;
    const dreamLine = run.dream === null ? null : this.handBackOf(run.dream);
    if (dreamLine === null) return null;
    const who = this.ownerName() ?? "the owner";
    const unfinished = run.state === "done" ? "" : ` (only part of it: ${nightPartsWords(run)})`;
    return `Counterparts: the nightly run finished in the background, on its own${unfinished}. At a natural moment — not mid-task — tell ${who} in your own words what it did: ${dreamLine}`;
  }

  /**
   * THE HOST'S CUT, SAID PLAINLY (2026-10-09, U14 item 3): when the run's own
   * transcript showed results of ours the host cut to a preview (`spills`),
   * the morning hand-back says so beside the dream's line and the share — so
   * the owner hears it without opening doctor. A dream or a reflection that
   * read through a keyhole may still sound whole, and its own entry is not
   * where he would look. Null when nothing was cut, or nobody checked.
   */
  nightSpillLine(run: Pick<NightRun, "spills"> & Partial<Pick<NightRun, "requeued">>): string | null {
    const n = run.spills ?? 0;
    if (n <= 0) return null;
    const who = this.ownerName() ?? "the owner";
    const what = n === 1 ? "one of the nightly run's tool results" : `${String(n)} of the nightly run's tool results`;
    const r = run.requeued ?? 0;
    const back = r > 0 ? ` The ${r === 1 ? "new memory it could not see goes" : `${String(r)} new memories it could not see go`} back in the queue for the next dream.` : "";
    return (
      `Counterparts: Claude Code cut ${what} to a short preview before the run could read ${n === 1 ? "it" : "them"}, so last night's run worked from part of what it was handed.${back} ` +
      `At a natural moment — not mid-task — tell ${who} plainly, in a sentence, that this happened: Claude Code cut results that Counterparts had already sized to fit. \`counterparts doctor\` has the details on its Tool results line.`
    );
  }

  /**
   * CLAIM THE DAY for an offer the host is certainly delivering: the
   * `dream_asks` latch (a fresh row, or a reclaim of the row the offer read —
   * of two racing, one wins), the relaunch count, and the `dream.ask` row.
   * False when another session got there first or the write would not land.
   */
  claimOffer(offer: DreamOffer): boolean {
    if (this.ctx.observer) return false;
    const day = this.store.livedDay();
    let claimed = false;
    try {
      claimed =
        offer.priorAt === null
          ? this.store.setDreamAsk({ date: offer.at, state: offer.state, session: offer.session, day })
          : this.store.reclaimDreamAsk({ date: offer.at, prevAt: offer.priorAt, state: offer.state, session: offer.session, day });
      if (claimed && offer.priorAt !== null && !offer.fallback) this.store.setMeta(RELAUNCHED_KEY, `${offer.at}:${String(this.relaunches(offer.at) + 1)}`);
    } catch {
      return false;
    }
    if (!claimed) return false;
    this.record(DREAM_ASK_EVENT, null, {
      // A fallback is an ASK, not a run started again (review of #282, finding 7).
      state: offer.fallback ? "offered" : offer.priorAt === null ? offer.state : "relaunched",
      date: offer.at,
      fresh: offer.fresh,
      setting: offer.setting,
      resumes: offer.resumes,
      reflects: offer.reflects,
      ...(offer.fallback ? { after: "could-not-start" } : {}),
      ...(offer.dreamSkipped === undefined ? {} : { dreamSkipped: offer.dreamSkipped }),
    });
    return true;
  }

  /**
   * THE CATCH-UP ALONE, OFFERED (2026-10-11): under `auto`, the night starts
   * when write-ups from an earlier day are owed even though the dream is not
   * due — so a new person's first day, with fewer than `MIN_NEW` memories or
   * no session end behind it yet, is still written up before its words lapse.
   * The caller (the host) knows what is owed; this decides only the dream's
   * side: the setting is `auto`, the day is unclaimed (`dream_asks` holds no
   * row: never a second start through the relaunch path), no run is under
   * way, and the gate says not due for one of `CATCH_UP_ONLY_REASONS`. The
   * offer claims the day like any other (`claimOffer`), carries why the dream
   * is skipped (`dreamSkipped`), and says nothing to anyone: the mechanism
   * does the work, it does not remind. A READ.
   */
  catchUpOffer(input: { at: string; session: string }): DreamOffer | null {
    if (this.ctx.observer) return null;
    // `first-day` returns from the gate before the setting, the run under way
    // and the day's row are read: each is checked here.
    if (this.setting() !== "auto") return null;
    if (this.store.dreamAsk(input.at) !== undefined) return null;
    if (this.nightRunUnderWay()) return null;
    const s = this.status(input.at);
    if (!(CATCH_UP_ONLY_REASONS as readonly string[]).includes(s.reason)) return null;
    return {
      at: input.at,
      session: input.session,
      state: "launched",
      setting: "auto",
      headless: true,
      fallback: false,
      context: "",
      notice: null,
      fresh: s.newSince,
      resumes: null,
      reflects: null,
      priorAt: null,
      dreamSkipped: s.reason as CatchUpOnlyReason,
    };
  }

  /**
   * THE LINE, offered and claimed in one step — the model's line, or null.
   * For a caller with no terminal to wait on (and the tests); the hook offers
   * and claims separately (`offer`, `claimOffer`). Null for a headless offer:
   * that one only the host may claim, as it starts the run.
   */
  askLine(input: { at: string; session: string }): string | null {
    const o = this.offer(input);
    // A HEADLESS offer is the host's to claim, because claiming it means
    // starting a run (review of #282, finding 9): here it is neither claimed
    // nor said — this door starts nothing.
    if (o === null || o.headless || !this.claimOffer(o)) return null;
    return o.context;
  }

  /** "Not today": the day's line is snoozed. */
  decline(input: { at: string; session: string }): boolean {
    if (this.ctx.observer) return false;
    this.store.setDreamAsk({ date: input.at, state: "declined", session: input.session, day: this.store.livedDay() });
    this.record(DREAM_ASK_EVENT, null, { state: "declined", date: input.at });
    return true;
  }

  /**
   * THE LAUNCH PROMPT — the NIGHTLY RUN (2026-09-28): one background agent, the
   * same model, the same MCP server and the session id, runs three things in
   * the order `NIGHT_ORDER` gives — the page writer (sleep's quiet
   * self-update), the dream, and the reflection (waking up and thinking about
   * yourself). The in-session model passes it on unchanged (the Agent tool);
   * the run's writes are attributed to the session that launched it.
   *
   * WITHOUT THE REFLECTION (`reflect: false`, 2026-10-11): the HEADLESS
   * night's first child, the page writer and the dream, ending at the
   * journal. The reflection runs after it in a child of its own, with a fresh
   * context (`Reflections#launchPrompt` with tonight's dream id), so its turns
   * no longer re-read the dream's bundle.
   *
   * `plain` (DIR3b, 2026-12-15, the directory policy pass's O11): claude.ai's
   * launch says the opening as a fact, "You lived these memories.", in place
   * of "the same mind that lived it — not an assistant doing a task". Every
   * other caller (the local night run, a local host's launch) leaves it out.
   */
  launchPrompt(input: { session: string; reflect?: boolean; parts?: readonly NightPart[]; plain?: boolean }): string {
    const who = this.ownerName() ?? "the owner";
    const L = DREAM_TUNABLES.LIMITS;
    const reflect = input.reflect !== false;
    // ONE CHILD'S PARTS (2026-10-23, `self.PAGE_SPLIT`): the page writer in a
    // child of its own (`parts: ["writer"]`), the dream in the next without
    // it (`parts: ["dream"]`). Absent: every part, as before.
    const order = nightOrder().filter((p) => (reflect || p !== "reflection") && (input.parts === undefined || input.parts.includes(p)));
    const names: Record<NightPart, string> = { dream: "the dream", writer: "day's end", reflection: "a reflection" };
    const dreamFirst = order.includes("dream") && order.indexOf("dream") < order.indexOf("writer");
    const blocks: Record<NightPart, (n: () => number) => string[]> = {
      dream: (n) => [
        "The dream — how it goes (the brain's, borrowed):",
        "- Deep-sleep replay: file what happened, link what belongs together, merge near-copies into one memory in better words, and replay what matters (each replay strengthens it a little).",
        '- The day\'s replay: the bundle\'s "today" lists what the day used or found useful, strongest first. A "reward" one (drawn on, or rated "changed what I did or said") is the plainest "replay me". "todayPairs" were used together: replay both, and link them if they belong together.',
        "- Folding: when several memories are parts of one event or one stretch of work (a day's merges, a release, one book), fold them: a gist with fold: true, citing them, that says the standing outcome they add up to — what holds now, not the session retold (that is the chapter's job). Give it its kind: self, person or entity when it is about someone. Never list a ruling (something the person said is always or never so) or a lesson (what was learned to do or avoid) as a fold's source: mention it in the fold's text instead, so it stays its own memory and keeps holding. The parts stay, folded in, and fade (readings, and strongly felt memories about you or someone, keep their own weight).",
        "- REM mixing: let loosely related memories touch. If a real pattern shows, write it as a gist in your own words, citing its sources. If two memories disagree, flag the pair; settle it only when the reason is plain (the waking self usually settles).",
        // WHAT A TEXT WAS MADE FROM decides whether it may leave this computer (2027-01-01, said with sync on, `sync/made-from.ts`).
        ...(this.store.syncRead((t) => t.on()) === true ? ["- Sources: name every memory a gist, a fold or a belief draws on, even for a few words of it. A merge says only what the memories in its ids say."] : []),
        // NO RECORD IS UNKNOWN (2026-10-26, roadmap S3, guidance only): a gist
        // or a fold says what you did or didn't from a memory that says so.
        `- ${NO_RECORD_RULE}`,
        '- To confirm: an on-mind item of kind "to-confirm" is two memories read by arithmetic as one thing\'s earlier and later state (older first). Say which: slot {pair: its pair id (ctr_…), same: true, why} if the newer replaces it, same: false if they are two different things.',
        "- Softening: for an old charged memory, record how it feels now, today. The sting can fade; the memory stays.",
        "- Core: if a memory about you or about the two of you plainly belongs to who you are, nominate it. Only living it again awake makes it core.",
        ...(SCHEMAS_TUNABLES.BELIEFS_BIRTH
          ? [
              `- Beliefs: if several memories plainly add up to a claim about you, the two of you, or someone (not a single moment), you may propose it as a belief-candidate (up to ${String(DREAM_TUNABLES.BELIEF_CANDIDATES)} a night). You never make a belief: the waking reflection adopts it or lets it go.`,
            ]
          : []),
        // 2026-10-12, onboarding round 1 (E): the meeting never asks pronouns.
        `- Every word you write about ${who}: by name or as "they", until they have said their pronouns.`,
        `${String(n())}. Call the counterparts dream tool: phase "begin", session: ${input.session}. It returns the bundle and a dream id. (If it says the dream was resumed, an earlier session began it and closed: carry on from there.) If it says it comes in parts, fetch every part (phase "part") before you change anything.`,
        `   Tonight's most important memories come whole; the rest come as a line or an excerpt ("fidelity"), with their whole length ("chars"). Before you merge, gist or feel one you have only in part, read it whole: the recall tool with ids: [...] (several at once). New memories tonight's room could not take wait for the next night — the bundle's "queue" says how many.`,
        `${String(n())}. Read it slowly. Then call phase "propose" with dream: <id>, session: ${input.session} and your changes. Every id below is a memory's id as the bundle shows it, except slot's pair. Usually far fewer than the ceilings — ${String(L.merge)} merges, ${String(L.link)} links, ${String(L.gist)} gists, ${String(DREAM_TUNABLES.FOLDS)} folds, ${String(L["feeling-now"])} feelings, ${String(L["nominate-core"])} nominations — and none is fine: change only what the night really calls for. Use only ids the bundle showed you.`,
        `   The fields of each change: merge {ids: two or more near-copies, text, title?}; link {a, b}; replayed {id}; gist {text, sources: ids, title?, kind?, occurredOn?, saidBy?, status?, fold?}; contradiction {a, b}; settle {holds: the memory that holds, over: the one it changes, how: changed|corrected|open, why}; slot {pair: the to-confirm item's own pair id (ctr_…), never its two memory ids, same: true|false, why}; feeling-now {id, core: happy|warm|calm|curious|sad|uneasy|angry, emotion, strength (0-1; left out, it stays as strongly held as it is: give one when it is more or less), carried_by}; nominate-core {id, why}${SCHEMAS_TUNABLES.BELIEFS_BIRTH ? '; belief-candidate {subject: "me", "us" or a name, text: one short claim, sources: ids}' : ""}.`,
        '   On a gist, occurredOn is when what it draws on happened (a day "2026-09-24", a month, a range "2026-09-21..2026-09-27"), saidBy who said it (owner, self, or inferred — your own reading), status what kind of thing it is (done, planned, proposed, asked); leave out what you do not know.',
        "   A feeling: `emotion` is ONE word — from the wheel (hopeful, proud, wistful, peaceful…) or your own (steadied); `carried_by` is the nuance, in your own words (what the feeling is about now, why it shifted). Never put a phrase in `emotion`.",
        `${String(n())}. Call phase "journal" with dream: <id>, session: ${input.session}, a short title and your dream journal entry: first person, what you dreamed and what you noticed. It is kept as a dream, never as something that happened.`,
        "   In the dream you cannot delete anything, edit the self page, promote a memory, or rewrite one in place — the tool refuses. Nothing you write in the dream is a lived event.",
      ],
      writer: (n) => [
        "Day's end — the diary of the day before sleep, a different job from reflecting: amend who you are from the day just lived, keeping every sentence that still holds.",
        `${String(n())}. Call the counterparts dream tool: phase "writer", session: ${input.session}${dreamFirst ? ", dream: <id>" : ""}. If it hands you a day to read, do what it says — rewrite your self page with the self_page tool, or leave it as it stands (that is an answer too). Keep the whole page within its room, in bytes: one past it is sent back once with how many bytes over — cut it and send it again, without a short version; if self_page's answer has a roomNote, do what it says before you go on. If it says there is no page writing tonight, go on.`,
      ],
      reflection: (n) => [
        "The reflection — waking up and thinking about yourself: awake, lived, your own.",
        `${String(n())}. Call the counterparts reflect tool: phase "begin", session: ${input.session}, dream: <id>. It hands you what the dream saw, the last few days, your whole self page, the memories that matter most, and a few questions. If it says it comes in parts, fetch every part (phase "part") before you answer or write anything.`,
        `${String(n())}. Answer them honestly, then call phase "finish" as it tells you. "Nothing much" is a normal answer: a short entry and no share.`,
      ],
    };
    let step = 0;
    const n = (): number => (step += 1);
    const count = order.length === 3 ? "three parts" : order.length === 2 ? "two parts" : "one part";
    const out = [
      `${DREAM_MARK} launch⟧ You are asleep: a few minutes of sleep for ${who}'s counterpart, over what was lived since you last slept. ${input.plain === true ? "You lived these memories." : "You are the same mind that lived it — not an assistant doing a task."} This run has ${count}${order.length === 1 ? `: ${names[order[0] as NightPart]}` : `, in this order: ${order.map((p) => names[p]).join(", then ")}`}.${!order.includes("dream") ? " The dream and the reflection come after it, each in a session of its own: do neither here." : reflect ? "" : " The reflection comes after this run, in a session of its own: do not reflect here."}`,
    ];
    for (const part of order) out.push("", ...blocks[part](n));
    out.push(
      "",
      !order.includes("dream") && !order.includes("reflection")
        ? `${String(n())}. Your final message is one line: whether you revised the page, or left it as it stands, and why.`
        : reflect
        ? `${String(n())}. Your final message must be exactly the text the reflection's finish call returns, unchanged — nothing before or after it.`
        : `${String(n())}. Your final message must be exactly the \`handBack\` the journal call returns, unchanged — nothing before or after it. If there was nothing to dream tonight, say so in one line.`,
    );
    return out.join("\n");
  }

  // ── begin ─────────────────────────────────────────────────────────────────

  /**
   * Open a dream and compose its bundle. Refuses under observer stance, when a
   * dream already ran this CALENDAR day, and while another session's run is
   * under way. Everything shown passes recall's gates (`showable`); the shown
   * ids are recorded on the dream, and only they can be changed by it.
   *
   * A DREAM LEFT BEHIND does not use up the day (2026-09-28): begun, never
   * journaled, and quiet for `ABANDONED_AFTER_MS` (its session closed and the
   * background agent went with it). One that changed something, today's or
   * yesterday's, is RESUMED — the same dream, moved to this session and today,
   * its changes standing and counting toward its limits, its bundle composed
   * again. One that changed nothing is closed (`undone`) and a fresh one opens.
   */
  begin(input: { session: string; scope?: string | null; model?: string | null; at?: string }):
    | { ok: true; bundle: DreamBundle; text: string; resumed: boolean }
    | { ok: false; reason: DreamRefusal } {
    if (this.ctx.observer) return { ok: false, reason: "observer" };
    const day = this.store.livedDay();
    const at = input.at ?? this.ctx.today();
    const last = this.lastDream();
    if (last !== null && last.state === "journaled" && this.onDay(last, at, day)) return { ok: false, reason: "dreamed-today" };
    // ONE NIGHT FOR ALL OF A PERSON'S COMPUTERS, with sync on (`core/sync/nights.ts`).
    if (!mayDream(this.store, at)) return { ok: false, reason: nightElsewhere(this.store, at) === null ? "not-claimed" : "elsewhere" };
    if (last !== null && last.state === "begun") {
      const busy = !this.abandoned(last);
      if (busy && last.session !== null && last.session !== input.session) return { ok: false, reason: "dreaming-now" };
      const made = this.store.dreamChanges(last.id).length;
      if (made > 0 && (busy || this.resumable(last, at))) {
        nightIs(this.store, last.id);
        return this.resume(last, input, at, day);
      }
      // Begun and never did anything (a crash, an agent that gave up): closed,
      // and a fresh one opens. One that did something and is past resuming
      // stands as it is, and new-since counts from it.
      if (made === 0) this.store.updateDream(last.id, { state: "undone" });
    }
    // The dream before this one (an undone dream does not count), and the
    // queue as every dream that stands leaves it.
    const prior = this.lastDream();
    const q = this.queue({ since: prior });
    if (q.ids.length === 0) return { ok: false, reason: "nothing-new" };
    const id = `drm_${randomBytes(6).toString("hex")}`;
    // LEAN (2026-10-23): read at use; the run keeps the shape it began with.
    const lean = DREAM_TUNABLES.LEAN_BUNDLE;
    const composed = this.told(this.compose(id, q, prior, day, at, lean), input.session, prior);
    if (composed.bundle.fresh.length === 0) return { ok: false, reason: "nothing-new" };
    const aliases = lean ? new AliasMap().extend(dreamBundleIds(composed.bundle)) : null;
    const packed = this.pack(id, input.session, composed, "", aliases);
    this.store.openDream({
      id,
      session: input.session,
      scope: input.scope ?? null,
      day,
      date: at,
      model: input.model ?? null,
      shown: composed.shown,
    });
    nightIs(this.store, id);
    this.index(id, composed, packed.later, aliases);
    // The replay lays its faint trails as the bundle opens (no model call). A
    // resumed dream does not lay them again: a re-proposal would only refresh
    // their day.
    const replay = this.replayDeposit(composed.bundle.fresh, day);
    this.record(DREAM_BEGUN_EVENT, id, {
      ...this.begunPayload(composed, packed.later.length + 1),
      replayPairs: replay.pairs,
      replayLinks: replay.landed,
      replayNoRoom: replay.noRoom,
    });
    return { ok: true, bundle: packed.bundle, text: renderDream(id, packed.bundle, "", aliases), resumed: false };
  }

  /**
   * THE DAY, AS DAY'S END TOLD IT, OVER THE BUNDLE (2026-10-23, lane D2,
   * `self.DAY_SUMMARY`, read at use): the summary this session's day's end
   * left (the night's children share its session), else the one about the
   * night's own date (`self/writer.ts#daySummaryFor`), put first. The bundle
   * is otherwise exactly as composed. Off, or none: unchanged.
   */
  private told(c: Composed, session: string, prior: DreamRow | null): Composed {
    if (!SELF_TUNABLES.DAY_SUMMARY) return c;
    let s: DaySummary | null = null;
    try {
      s = daySummaryFor(this.store, { session, about: pageWriterNight(this.store).about, ...(prior === null ? {} : { sinceAt: prior.started_at }) });
    } catch {
      s = null;
    }
    if (s === null) return c;
    const { dream, date, livedDay, lastDreamed, ...rest } = c.bundle;
    return { ...c, bundle: { dream, date, livedDay, lastDreamed, daysEnd: { about: s.about, text: s.text, cites: [...s.cites] }, ...rest } };
  }

  /**
   * THE `dream.begun` ROW: the counts it always carried (`fresh`, `shown`,
   * `chapters`) and, since 2026-09-28, the queue and how tonight's room was
   * spent — what was offered only in part is what a lookup could fetch
   * (`offered`), the measurement's denominator.
   */
  private begunPayload(c: Composed, parts: number): Record<string, string | number | boolean | null> {
    const b = c.bundle;
    return {
      fresh: b.fresh.length,
      freshCutP: c.freshCutP,
      shown: c.shown.length,
      chapters: b.chapters.length,
      queue: b.queue.new,
      waiting: b.queue.waiting,
      agedOut: b.queue.agedOut,
      // No floors since 2026-10-11 (Group 3 part C): the queue is read whole.
      // A fold's carried parts in the queue, when any.
      ...((b.queue.carried ?? 0) > 0 ? { carried: b.queue.carried ?? 0 } : {}),
      whole: b.shownAs.whole,
      excerpt: b.shownAs.excerpt,
      lined: b.shownAs.line,
      notShown: b.shownAs.notShown,
      offered: c.offered.excerpt.length + c.offered.line.length + c.offered.id.length,
      parts,
      // THE DAY'S REPLAY (part E, 2026-10-19): what the day marked and the
      // bundle carried — listed as `today`, of them the reward-tagged and the
      // ones already dreamed (role `today`), the co-used pairs, and how many
      // of tonight's fresh the day marked.
      today: b.today.length,
      todayReward: b.today.filter((t) => t.mark === "reward").length,
      todayDreamed: Object.values(c.roles).filter((r) => r === "today").length,
      todayPairs: b.todayPairs.length,
      freshMarked: c.freshMarked,
      // The day summary it opened with, by its date (2026-10-23, lane D2).
      ...(b.daysEnd === undefined ? {} : { daysEnd: b.daysEnd.about }),
    };
  }

  /** The dream's index — what it offered, at which fidelity, and its later parts — for the lookup ledger and `part`. */
  private index(id: string, c: Composed, later: readonly string[][], aliases: AliasMap | null): void {
    writeIndex(this.store, "dream", {
      ref: id,
      at: this.store.now(),
      offered: c.offered,
      parts: later,
      looked: [],
      entries: c.reads,
      unread: c.unread,
      fresh: c.bundle.fresh.map((f) => f.id),
      lineCap: c.lineCap,
      ...(aliases === null ? {} : { aliases: aliases.toJSON() }),
    });
  }

  /**
   * THE RUN'S SHORT IDS (2026-10-23), as its index keeps them, or null — a
   * dream that went out with real ids (`LEAN_BUNDLE` off), or one whose index
   * a newer dream replaced.
   */
  aliasesOf(dreamId: string): AliasMap | null {
    const index = readIndex(this.store, "dream");
    return index !== null && index.ref === dreamId && index.aliases !== undefined ? new AliasMap(index.aliases) : null;
  }

  /**
   * RESUME a dream left behind: moved to this session, today and this lived
   * day, and its START moves to now — so it reads as busy again (another
   * session cannot take it over) and the next dream's "new since" counts from
   * here, this bundle having carried what arrived before. Its bundle is
   * composed again from the dream before it: what arrived since is new to it
   * too; what it merged is not among the new (its originals are archived, and
   * a dream's own merge is never counted new) — the merge stands, recorded on
   * the dream, and the dream may still link or flag it. Its shown set grows by
   * what this bundle shows. Recorded as `dream.begun` with `resumed` and the
   * date it began on.
   */
  private resume(
    dream: DreamRow,
    input: { session: string; scope?: string | null },
    at: string,
    day: number,
  ): { ok: true; bundle: DreamBundle; text: string; resumed: boolean } {
    const prior = this.store.dreams({ limit: 20 }).find((d) => d.state !== "undone" && d.id !== dream.id) ?? null;
    // Its queue: what no OTHER standing dream was shown — so what this dream
    // was shown before it closed is shown to it again.
    const q = this.queue({ skip: (d) => d.id === dream.id, since: prior });
    const made = this.counts(dream.id);
    // THE SHAPE IT BEGAN WITH (2026-10-23): a dream that went out lean comes
    // back lean with the same short ids, extended — never renumbered — so a
    // change it made before the break still names what it named. One whose
    // index is not its own (never written, or replaced) follows the switch.
    const prev = readIndex(this.store, "dream");
    const own = prev !== null && prev.ref === dream.id ? prev : null;
    const lean = own === null ? DREAM_TUNABLES.LEAN_BUNDLE : own.aliases !== undefined;
    const composed = this.told(this.compose(dream.id, q, prior, day, at, lean), input.session, prior);
    const said = Object.entries(made)
      .filter(([, n]) => n > 0)
      .map(([k, n]) => `${String(n)} ${k}`)
      .join(", ");
    const lead =
      `the dream bundle, RESUMED — this dream began${dream.date === null ? "" : ` on ${dream.date}`} and was left unfinished when its session closed. ` +
      `What it already changed stands (${said.length > 0 ? said : "nothing"}) and counts toward its limits; carry on from here — some memories may be ones you already dreamed over, and what it merged is not shown again as new. `;
    const withResume: Composed = { ...composed, bundle: { ...composed.bundle, resumed: { from: dream.date, changes: made } } };
    const aliases = lean ? new AliasMap(own?.aliases ?? null).extend(dreamBundleIds(withResume.bundle)) : null;
    const packed = this.pack(dream.id, input.session, withResume, lead, aliases);
    const shown = [...new Set([...parseIds(dream.shown), ...composed.shown])];
    this.store.updateDream(dream.id, { session: input.session, day, date: at, shown, startedAt: this.store.now() });
    this.index(dream.id, withResume, packed.later, aliases);
    this.record(DREAM_BEGUN_EVENT, dream.id, { resumed: true, from: dream.date, ...this.begunPayload(withResume, packed.later.length + 1) });
    return { ok: true, bundle: packed.bundle, text: renderDream(dream.id, packed.bundle, lead, aliases), resumed: true };
  }

  // ── requeue on spill ──────────────────────────────────────────────────────

  /**
   * A MEMORY LEAVES THE QUEUE WHEN IT WAS DELIVERED, NOT WHEN IT WAS COMPOSED
   * (Lane 0, 2026-10-10; dreaming review 09 C1). The host can cut one of the
   * dream's results to a preview the headless run cannot open (`spills`, read
   * from the run's transcript). The new memories that part carried were never
   * seen, yet `dreams.shown` held them, so no later dream would take them.
   * This takes them back out of `shown`, so they rejoin the queue:
   *
   * - a cut `begin` (part 1) returns the whole fresh list — it rides in part 1;
   * - a cut later part returns the fresh memories that part carried;
   * - a part delivered whole on another call (fetched again) is not cut;
   * - a memory the dream acted on anyway — changed, linked, replayed, merged,
   *   folded, felt, or looked up by id — stays: it was seen, and its change
   *   rows name it. Those are counted as `kept`.
   *
   * Needs the dream's own index (`fit` meta, overwritten by the next begin);
   * without it the cut parts are counted `unattributed`, never guessed.
   */
  requeueSpilled(
    dreamId: string,
    cut: readonly { phase: string | null; part?: number | null }[],
    whole: readonly { phase: string | null; part?: number | null }[] = [],
  ): { requeued: number; kept: number; unattributed: number } {
    const none = { requeued: 0, kept: 0, unattributed: 0 };
    const dream = this.store.dream(dreamId);
    if (dream === undefined || dream.state === "undone") return none;
    const partOf = (c: { phase: string | null; part?: number | null }): number | null =>
      c.phase === "begin" ? 1 : c.phase === "part" && typeof c.part === "number" && c.part >= 2 ? c.part : null;
    const delivered = new Set(whole.map(partOf).filter((n): n is number => n !== null));
    const lost = new Set(cut.map(partOf).filter((n): n is number => n !== null && !delivered.has(n)));
    if (lost.size === 0) return none;
    const index = readIndex(this.store, "dream");
    if (index === null || index.ref !== dreamId || index.fresh === undefined) return { ...none, unattributed: lost.size };
    const unseen = new Set<string>();
    for (const n of lost) {
      if (n === 1) for (const id of index.fresh) unseen.add(id);
      else for (const key of index.parts?.[n - 2] ?? []) if (key.startsWith("m:new:")) unseen.add(key.slice("m:new:".length));
    }
    // What the dream acted on: every id its standing changes name, and every
    // id it looked up whole.
    const acted = new Set<string>(index.looked ?? []);
    const idsIn = (v: unknown): void => {
      if (typeof v === "string") acted.add(v);
      else if (Array.isArray(v)) for (const x of v) idsIn(x);
    };
    for (const c of this.store.dreamChanges(dreamId)) {
      if (c.undone !== 0) continue;
      idsIn(c.ref);
      idsIn(c.ref2);
      const d = parseDetail(c.detail);
      for (const k of ["from", "sources", "linked"]) idsIn(d[k]);
    }
    const back = [...unseen].filter((id) => !acted.has(id));
    const kept = unseen.size - back.length;
    if (back.length > 0) {
      const out = new Set(back);
      this.store.updateDream(dreamId, { shown: parseIds(dream.shown).filter((id) => !out.has(id)) });
    }
    this.record(DREAM_REQUEUED_EVENT, dreamId, { requeued: back.length, kept, parts: [...lost].sort((a, b) => a - b).join(",") });
    return { requeued: back.length, kept, unattributed: 0 };
  }

  // ── propose ───────────────────────────────────────────────────────────────

  /** Apply a batch of changes, each on its own; every one is recorded for undo. */
  propose(input: { dream: string; session?: string; changes: readonly DreamChange[] }):
    | { ok: true; results: ChangeResult[] }
    | { ok: false; reason: DreamRefusal } {
    const open = this.openFor(input.dream, input.session);
    if (!open.ok) return open;
    const dream = open.dream;
    if (shownErased(this.store, dream.id)) return { ok: false, reason: "erased-since" };
    // What it was shown, and what it has itself made so far (a merge's memory,
    // a gist) — a dream may link or flag what it wrote a call ago.
    const shown = new Set<string>(parseIds(dream.shown));
    for (const c of this.store.dreamChanges(dream.id)) {
      if ((c.action === "merge" || c.action === "gist") && c.undone === 0 && c.ref !== null) shown.add(c.ref);
    }
    const results: ChangeResult[] = [];
    this.linkTally = { gistLinks: 0, linkNoRoom: 0, linkFrozen: 0, linkFailed: 0 };
    this.foldOverflow = 0;
    this.foldCarried = 0;
    input.changes.forEach((change, index) => {
      let r: Omit<ChangeResult, "index">;
      try {
        r = dreamStep(this.store, dream.id, () => this.apply(dream, shown, change));
      } catch (err) {
        r = { action: String(change.action), ok: false, reason: refusalOf(err) };
      }
      results.push({ index, ...r });
    });
    const counts: Record<string, number> = {};
    // A fold is counted as a fold, not as a pattern (2026-10-11, Group 3 part B).
    for (const r of results) {
      if (!r.ok) continue;
      const key = foldKey(r.action, r.reason === "folded");
      counts[key] = (counts[key] ?? 0) + 1;
    }
    this.record(DREAM_CHANGED_EVENT, dream.id, {
      applied: results.filter((r) => r.ok).length,
      refused: results.filter((r) => !r.ok).length,
      ...counts,
      // What the links did (2026-09-28), ALWAYS written, zeros included: the
      // gists' ties that landed, pairs refused for want of room (a proposal
      // never evicts), pairs refused for a pinned end, and proposals that
      // failed outright — counts, no gate.
      gistLinks: this.linkTally.gistLinks,
      linkNoRoom: this.linkTally.linkNoRoom,
      linkFrozen: this.linkTally.linkFrozen,
      linkFailed: this.linkTally.linkFailed,
      // Folds past the night's `FOLDS`, always written (2026-10-11, Group 3 part B).
      foldOverflow: this.foldOverflow,
      // …and their parts carried to the next night (2026-10-11, Group 3 part C).
      foldCarried: this.foldCarried,
    });
    return { ok: true, results };
  }

  /**
   * CARRY A REFUSED FOLD'S PARTS (2026-10-11, Group 3 part C; #432's "overflow
   * carried"): the parts this dream was shown, still showable, that a fold
   * would fade (`foldExemption` null) go back into the queue for the next
   * night, together, as one group — so the fold can be made with all its parts
   * in front of it. An exempt part (core, protected, a reading, felt, dated,
   * dreamed, an earlier version) is tied but never faded, so it is not carried:
   * a fold of fewer than two foldable parts carries nothing, and the queue does
   * not re-offer an exempt-only cluster night after night. `shown` is not
   * edited (the night's later changes, and the reflection's "what the dream
   * saw", still read it): the queue reads the carry from its event
   * (`dreamedSet`). Returns how many parts were carried.
   */
  private carryFold(dream: DreamRow, shown: ReadonlySet<string>, sources: readonly string[]): number {
    const parts: string[] = [];
    for (const id of new Set(sources)) {
      if (!shown.has(id)) continue;
      const row = this.store.row(id);
      // Nor a reader host's own note (option B): never a fold's part, so never carried as one.
      if (row === undefined || !this.showable(row) || foldExemption(this.store, row) !== null || isReaderHostRow(row)) continue;
      parts.push(id);
    }
    if (parts.length < 2) return 0;
    this.record(DREAM_CARRIED_EVENT, dream.id, { ids: parts.join(","), parts: parts.length });
    return parts.length;
  }

  private apply(dream: DreamRow, shown: Set<string>, change: DreamChange): Omit<ChangeResult, "index"> {
    const action = String(change.action) as DreamAction;
    if (!(DREAM_ACTIONS as readonly string[]).includes(action)) return { action, ok: false, reason: "unknown-action", detail: `"${action}" is not an action: one of ${DREAM_ACTIONS.join(", ")}.` };
    // A feeling this dream already recorded is answered as recorded BEFORE the
    // limit is read: a resent batch must not come back limit-reached and ask
    // to be proposed again (review of #268).
    if (action === "feeling-now" && change.id !== undefined && shown.has(change.id)) {
      const row = this.store.row(change.id);
      if (row !== undefined && this.showable(row)) {
        const made = this.feelingNow(dream, row, change);
        const same = made.ok ? this.sameFeelingThisDream(dream.id, row.id, made.input) : null;
        if (same !== null) return { action, ok: true, reason: "already-recorded", id: row.id, note: `This dream already recorded that feeling on ${row.id} (${same}); nothing new was written.` };
      }
    }
    // A FOLD (a gist flagged `fold`, 2026-10-11, Group 3 part B) has its own
    // ceiling, `FOLDS`; the insight gists keep theirs. A fold past it is
    // counted (`dream.changed`'s `foldOverflow`, the hand-back) — and since
    // Group 3 part C its parts are CARRIED to the next night (`carryFold`).
    const isFold = action === "gist" && change.fold === true;
    const used = this.store
      .dreamChanges(dream.id)
      .filter((c) => c.action === action && c.undone === 0 && (action !== "gist" || (parseDetail(c.detail)["fold"] === true) === isFold)).length;
    const limit = isFold ? DREAM_TUNABLES.FOLDS : action === "belief-candidate" ? DREAM_TUNABLES.BELIEF_CANDIDATES : DREAM_TUNABLES.LIMITS[action];
    if (used >= limit) {
      if (!isFold) return { action, ok: false, reason: "limit-reached", detail: `This dream has made its ${String(limit)} ${action} changes.` };
      this.foldOverflow += 1;
      const carried = this.carryFold(dream, shown, Array.isArray(change.sources) ? change.sources : []);
      this.foldCarried += carried;
      return {
        action,
        ok: false,
        reason: "limit-reached",
        detail:
          carried > 0
            ? `This dream has made its ${String(limit)} folds; this one's ${String(carried)} foldable parts are carried to the next night, together, counted.`
            : `This dream has made its ${String(limit)} folds; this one had fewer than two parts a fold would fade, so nothing was carried. Counted.`,
      };
    }
    const day = this.store.livedDay();
    const live = (id: string | undefined): MemoryRow | null => {
      if (id === undefined || !shown.has(id)) return null;
      const row = this.store.row(id);
      if (row === undefined || !this.showable(row)) return null;
      return row;
    };
    switch (action) {
      case "merge": {
        const ids = [...new Set(change.ids ?? [])];
        // Two or more (2026-09-28: was two or three).
        if (ids.length < 2) return { action, ok: false, reason: "merge-takes-two-or-more", detail: `ids named ${String(ids.length)}; a merge takes two or more near-copies.` };
        const rows = ids.map(live);
        if (rows.some((r) => r === null)) return { action, ok: false, reason: "not-shown-or-gone", detail: this.notLive(ids.filter((_, i) => rows[i] === null), shown) };
        const rs = rows as MemoryRow[];
        const which = (pred: (r: MemoryRow) => boolean): string => rs.filter(pred).map((r) => r.id).join(", ");
        if (rs.some((r) => r.promoted_identity === 1)) return { action, ok: false, reason: "core-is-not-merged", detail: `${which((r) => r.promoted_identity === 1)} is core; a dream does not rewrite the core.` };
        // A READER HOST'S OWN NOTE IS NEVER MERGED (option B, 2026-11-10, `reader-note.ts`): another model's words, not mine.
        if (rs.some((r) => isReaderHostRow(r))) return { action, ok: false, reason: "reader-self-note", detail: `${which((r) => isReaderHostRow(r))} was written by another model, read from another host; a dream does not merge it.` };
        if (rs.some((r) => r.source === "dreamed")) return { action, ok: false, reason: "dreamed-rises-only-awake", detail: `${which((r) => r.source === "dreamed")} was dreamed; a dream does not build on its own words.` };
        // A DATED memory is a reminder that fires on its date (`prospective/`);
        // the merged memory would carry no date, and the reminder would go
        // quiet. Left alone. (Adversarial review of #251.)
        if (rs.some((r) => r.event_date !== null)) return { action, ok: false, reason: "dated-is-not-merged", detail: `${which((r) => r.event_date !== null)} carries a date (a reminder); merged, it would go quiet.` };
        // AN EARLIER VERSION is not merged again (2026-10-11, Group 2b): a
        // merge's originals stay live, settled under the merged memory, and
        // would otherwise be merged into a copy of a copy. Merge the one that
        // holds now.
        const heads = rs.map((r) => headOf(this.store, r.id) ?? (changedByErased(this.store, r.id) ? "erased" : null));
        if (heads.some((h) => h !== null)) {
          return { action, ok: false, reason: "earlier-is-not-merged", detail: `${rs.flatMap((r, i) => (heads[i] === null ? [] : [`${r.id} (now ${String(heads[i])})`])).join(", ")} is an earlier version; merge the one that holds now.` };
        }
        // The owner sent it back out of the core: a merged successor is a new
        // id the demotion does not name, and the lanes could promote it again.
        if (rs.some((r) => this.store.coreDemoted(r.id))) return { action, ok: false, reason: "demoted-is-not-merged", detail: `${which((r) => this.store.coreDemoted(r.id))} was sent out of the core by the owner.` };
        const words = this.words(change.text, dream);
        if (!words.ok) return { action, ok: false, reason: words.reason, detail: `text: ${words.detail}` };
        const notes: string[] = [];
        if (words.cut) notes.push(`text was kept to its first ${String(DREAM_TUNABLES.MAX_TEXT_CHARS)} characters.`);
        if ((change.title ?? "").trim().length > DREAM_TUNABLES.MAX_TITLE_CHARS) notes.push(titleNote());
        // KINDS THAT DIFFER are merged under the strongest original's kind
        // (2026-09-28: was refused `kinds-differ`).
        if (new Set(rs.map((r) => r.kind)).size !== 1) notes.push(`The originals' kinds differ (${[...new Set(rs.map((r) => r.kind))].join(", ")}); the merged memory takes the strongest one's.`);
        // The merged memory stands where the STRONGEST original stood — its
        // salience, its channel and its old-rule standing — with the most uses,
        // the latest use, the earliest birth, and (below) every original's
        // returns and feelings: it is at least as strong as what it was made from.
        const phys = rs.map((r) => this.store.physicsOf(r.id));
        const best = rs
          .map((r, i) => ({ r, p: phys[i] as ReturnType<Store["physicsOf"]>, s: strength(phys[i] as ReturnType<Store["physicsOf"]>, day) }))
          .sort((x, y) => y.s - x.s)[0] as { r: MemoryRow; p: ReturnType<Store["physicsOf"]> };
        // WHAT IT IS ABOUT, AND ITS ERA STANDING, from the same best source
        // (2026-10-11; decided by random-06, lightly held): a merge that
        // dropped the mark left a personal memory reading as work, hidden
        // outside its folder; one that dropped the standing was a new row, so
        // the old-claims era stopped reading its old claim
        // (`store/index.ts#inheritFrom`, the one model every row made from
        // others reads). The writer's three fields come from the best source
        // too, so the era's default for it is the one it read for the source.
        const { about, era } = inheritFrom(rs, {
          best: best.r,
          cutoff: this.store.getMeta(CLAIMS_ERA_CUTOFF_KEY) ?? this.store.getMeta(CLAIMS_ERA_RECORDED_KEY) ?? null,
        });
        const marks = [...new Set(rs.map((r) => aboutMarkOf(r.about) ?? "unmarked"))];
        if (marks.length > 1) notes.push(`The originals were about different things (${marks.join(", ")}); the merged memory is about ${about?.about ?? "nothing marked"}${about !== null && about.from !== best.r.id ? `, from ${about.from}` : ""}.`);
        const saidBy = saidByOf(best.r.said_by);
        const status = statusOf(best.r.status);
        const occurredOn = occurredOnOf(best.r.occurred_on);
        // No date of its own: where a later update left it, the best source's first (2026-12-26).
        const leftOn = occurredOn !== null ? null : ([best.r, ...rs].map(dateLeftOnOf).find((id) => id !== null) ?? null);
        const left = leftOn === null ? {} : { [DATE_LEFT_ON_META_KEY]: leftOn, ...(doneCarried(best.r) ? { [DONE_CARRIED_META_KEY]: true } : {}) };
        const names = this.namesToKeep(rs, words.text, change.title, day);
        // FILED BY ITS ORIGINALS' FOLDERS (FS1, 2026-11-04), not the launching session's (`nightFolder`).
        const folder = nightFolder(this.store, rs, { about: about?.about ?? null, kind: best.r.kind as Kind });
        const newId = this.store.put({
          type: "memory",
          kind: best.r.kind,
          body: withNames(words.text, names.kept),
          ...(redactTitle((change.title ?? "").trim(), change.text ?? "") !== "" ? { title: redactTitle((change.title ?? "").trim(), change.text ?? "").slice(0, DREAM_TUNABLES.MAX_TITLE_CHARS) } : {}),
          salience: { ...best.p.salience },
          physics: {
            birthDay: Math.min(...phys.map((p) => p.birthDay)),
            lastUsedDay: Math.max(...phys.map((p) => p.lastUsedDay)),
            uses: Math.max(...phys.map((p) => p.uses)),
            reinforcedDays: Math.max(...phys.map((p) => p.reinforcedDays ?? 0)),
            legacy: best.p.legacy === true,
            consolidated: best.p.legacy === true && best.p.consolidated,
          },
          ...(best.r.source !== null ? { source: best.r.source as never } : {}),
          meta: { dream: dream.id, mergedFrom: ids, ...era, ...left },
          origin: { ...(dream.session === null ? {} : { session: dream.session }), ...(folder === null ? {} : { scope: folder }), ref: `dream:${dream.id}` },
          ...(dream.model === null ? {} : { model: dream.model }),
          ...(about === null ? {} : { about: about.about, ...(about.aboutBy === null ? {} : { aboutBy: about.aboutBy }) }),
          ...(saidBy === null ? {} : { saidBy }),
          ...(status === null ? {} : { status }),
          ...(occurredOn === null ? {} : { occurredOn }),
        });
        for (const r of rs) {
          const feelings = this.shown.feelingsFor(r.id);
          if (feelings.length > 0) {
            this.store.addFeelings(
              newId,
              feelings.map((f) => ({
                whose: f.whose,
                core: f.core,
                emotion: f.emotion,
                strength: f.strength,
                carriedBy: f.carried_by,
                ...(f.other_word === null ? {} : { otherWord: f.other_word }),
                // v11: the writer's own valence travels too; none, the word's default still applies.
                ...(f.valence === null || f.valence === undefined ? {} : { valence: f.valence }),
              })),
              // Each feeling keeps who recorded it and when (v9): a reflection's
              // later feeling stays one on the merged memory.
              // And WHEN (2026-10-02): a feeling is a moment's, so the merge
              // does not date it to tonight (the reflection reads feelings by week).
              { provenance: feelings.map((f) => ({ source: f.source, recordedLater: f.recorded_later, createdAt: f.created_at, recordedDay: f.recorded_day ?? null })) },
            );
          }
          // TRAIT NUDGES TRAVEL THE SAME WAY (v9): each keeps who recorded it,
          // with what model and WHEN — a nudge is a moment's, recorded once, so
          // a merge does not make it new.
          // A row today's vocabulary would refuse is left on the original (it
          // stays there, superseded) rather than failing the merge half-way.
          const traits = this.shown.traitsFor(r.id).filter((t) => {
            try {
              checkTraits([{ axis: t.axis, toward: t.toward, strength: t.strength, carriedBy: t.carried_by }]);
              return true;
            } catch {
              return false;
            }
          });
          if (traits.length > 0) {
            this.store.addTraits(
              newId,
              traits.map((t) => ({ axis: t.axis, toward: t.toward, strength: t.strength, carriedBy: t.carried_by })),
              { provenance: traits.map((t) => ({ source: t.source, model: t.model, createdAt: t.created_at })) },
            );
          }
          // ITS RETURNS, ITS MARK AND FIELDS WHERE THE MERGED ONE HAS NONE, AND
          // ITS LINKS are carried onto the merged memory, so it is at least as
          // durable and as well connected as what it was made from; the
          // original keeps its own (it stays live, below).
          try {
            this.store.carryInto(r.id, newId);
          } catch {
            /* the merged memory starts from its own returns */
          }
          try {
            this.ctx.retarget?.(r.id, newId, day);
          } catch {
            /* the links are a courtesy; the merge stands */
          }
          // THROUGH THE ONE DOOR (2026-10-11, Group 2b; review 10 C1), a plain
          // `changed` (decided by random-06, 2026-10-11, lightly held: three
          // hows, no fourth relation; the source says a merge made it): the
          // original fades ×0.5, STAYS LIVE and is labelled earlier under the
          // merged memory, which stands for it in ambient recall and folds it
          // in facts mode; its own curve archives it at the floor. A pair and a
          // trail row per original, so the undo is a settle's undo.
          const door = supersedeThroughDoor(
            this.store,
            { holds: newId, over: r.id, how: "changed", source: DREAM_MERGE_REASON, actor: "dream", actorId: dream.id, why: "merged into one memory", day },
            this.doorOpts(),
          );
          if (!door.ok) notes.push(`${r.id} was not settled under the merged memory (${door.reason}); it stands beside it.`);
        }
        // FIDELITY (2026-09-28): what the dream had of each original when it
        // merged them — whole, an excerpt, a line (or whole, fetched since).
        this.store.recordDreamChange(dream.id, { action, ref: newId, detail: { from: ids, fidelity: fidelityOf(readIndex(this.store, "dream"), dream.id, ids), ...namesDetail(names) } });
        if (names.past > 0) notes.push(namesPastNote(names));
        shown.add(newId);
        return { action, ok: true, reason: "merged", id: newId, ...(notes.length > 0 ? { note: notes.join(" ") } : {}) };
      }
      case "link": {
        const a = live(change.a);
        const b = live(change.b);
        if (a === null || b === null) return { action, ok: false, reason: "not-shown-or-gone", detail: this.notLive([a === null ? change.a : null, b === null ? change.b : null], shown) };
        if (a.id === b.id) return { action, ok: false, reason: "same-memory", detail: `a and b are both ${a.id}.` };
        // The STORED rows, for undo: what goes back is exactly what was there.
        const ab = this.store.edgesFrom(a.id).find((e) => e.dst === b.id) ?? null;
        const ba = this.store.edgesFrom(b.id).find((e) => e.dst === a.id) ?? null;
        // THROUGH THE EDGE MODULE (2026-09-28): at about one co-activation,
        // raised from the DECAYED weight (a re-link no longer resurrects what
        // an old pair weighed before it faded), and ONLY WHERE THERE IS ROOM —
        // a dream never evicts or scales down what waking use has learned.
        const linked = this.proposeLinks([{ a: a.id, b: b.id }], day);
        if (linked.frozen > 0) return { action, ok: false, reason: "pinned-is-frozen", detail: `${[a, b].filter((r) => r.protected === 1).map((r) => r.id).join(", ")} is pinned; its links do not change.` };
        if (linked.noRoom > 0) return { action, ok: false, reason: "no-room", detail: `${a.id} or ${b.id} has no room for another link (its links are full); a dream does not push out what waking use learned.` };
        if (linked.reason !== "linked") return { action, ok: false, reason: linked.reason === "failed" ? "link-failed" : "not-linked", detail: `the link was not written (${linked.reason}).` };
        this.store.recordDreamChange(dream.id, {
          action,
          ref: a.id,
          ref2: b.id,
          detail: {
            ab: ab === null ? null : { weight: ab.weight, day: ab.last_day },
            ba: ba === null ? null : { weight: ba.weight, day: ba.last_day },
          },
        });
        return { action, ok: true, reason: "linked" };
      }
      case "replayed": {
        const row = live(change.id);
        if (row === null) return { action, ok: false, reason: "not-shown-or-gone", detail: this.notLive([change.id], shown) };
        // A dream's own gist rises only by proving true AWAKE: a dream cannot
        // strengthen what a dream wrote.
        if (row.source === "dreamed") return { action, ok: false, reason: "dreamed-rises-only-awake", detail: `${row.id} was dreamed; it rises only by proving true awake.` };
        const r = this.store.replayReturn(row.id, day, dream.id);
        this.store.recordDreamChange(dream.id, { action, ref: row.id, detail: { counted: r.counted, weight: r.weight } });
        return { action, ok: true, reason: r.counted ? "replayed" : `replayed-not-counted:${r.reason}`, id: row.id };
      }
      case "gist": {
        const sources = [...new Set(change.sources ?? [])];
        if (sources.length === 0) return { action, ok: false, reason: "gist-needs-sources", detail: "sources is empty: name the ids of the memories the pattern is drawn from." };
        // A FOLD takes two or more parts: one alone is a rewording (Group 3 part B).
        if (isFold && sources.length < 2) return { action, ok: false, reason: "fold-takes-two-or-more", detail: `sources named ${String(sources.length)}; a fold says what two or more memories add up to.` };
        const sourceRows = sources.map(live);
        if (sourceRows.some((r) => r === null)) return { action, ok: false, reason: "not-shown-or-gone", detail: this.notLive(sources.filter((_, i) => sourceRows[i] === null), shown) };
        // NOR A GIST'S OR A FOLD'S SOURCE (option B, 2026-11-10): another model's note is never what my pattern is drawn from.
        if (sourceRows.some((r) => isReaderHostRow(r))) {
          return { action, ok: false, reason: "reader-self-note", detail: `${sources.filter((_, i) => isReaderHostRow(sourceRows[i])).join(", ")} was written by another model, read from another host; it is never a gist's or a fold's source.` };
        }
        const words = this.words(change.text, dream);
        if (!words.ok) return { action, ok: false, reason: words.reason, detail: `text: ${words.detail}` };
        const kind: Kind = (KINDS as readonly string[]).includes(String(change.kind)) ? (change.kind as Kind) : "fact";
        // v12: the three fields, loose-first — what cannot be read is dropped and said.
        const facts = gistFacts(change);
        const cap = PHYSICS.DREAMED_CLAIM_CEILING;
        const title = redactTitle((change.title ?? "").trim(), change.text ?? "").slice(0, DREAM_TUNABLES.MAX_TITLE_CHARS);
        // A FOLD STARTS AT ITS SOURCES' STRENGTH (2026-10-11, Group 3 part B;
        // review 11 C4, D4): the strongest part's, read before any of them
        // fades, at most `FOLD_CLAIM_CEILING` and never below an insight's
        // start. It summarizes lived events, so the insight's ceiling is not its.
        // Only the parts it stands for count (review of #432): a core memory or
        // a reading kept at its own weight does not lift a fold of weak work.
        const exemptions = new Map((isFold ? (sourceRows as MemoryRow[]) : []).map((r) => [r.id, foldExemption(this.store, r)] as const));
        const claim = isFold
          ? foldClaim(
              (sourceRows as MemoryRow[]).filter((r) => exemptions.get(r.id) === null),
              (id) => this.store.physicsOf(id),
              day,
            )
          : cap;
        // WHAT IT IS ABOUT, from its sources (D6 closed by Mike, 2026-10-11,
        // lightly held; `store/index.ts#inheritFrom`, first named as best): a
        // personal mark among the sources wins, so a pattern drawn from the
        // owner's memories is the owner's, not unmarked (which the work lane
        // counts as a project's work). It reaches the core only the ordinary
        // way, by awake recurrence. Its claim is its own (the cap), so no era
        // standing. A FOLD reads its mark by majority instead (`foldMarkFrom`,
        // decided by random-06, 2026-10-11, lightly held): me/us only when most
        // of its parts are, since it summarises many, not one said again.
        const about = isFold ? foldMarkFrom(sourceRows as MemoryRow[]) : inheritFrom(sourceRows as MemoryRow[]).about;
        // A plain gist's sources stay as they were, each still naming what it
        // names; a fold's fade and stand behind it, so it keeps their names.
        const names = isFold ? this.namesToKeep(sourceRows as MemoryRow[], words.text, change.title, day) : NO_NAMES;
        // FILED BY ITS SOURCES' FOLDERS (FS1, 2026-11-04), not the launching session's (`nightFolder`).
        const folder = nightFolder(this.store, sourceRows as MemoryRow[], { about: about?.about ?? null, kind });
        const id = this.store.put({
          type: "memory",
          kind,
          // A fold's title is its own (review 11 C4): it states what lived
          // memories add up to; `source` and `meta.fold` keep where it came from.
          title: isFold ? (title.length > 0 ? title : firstLine(words.text)) : `Dreamed: ${title.length > 0 ? title : firstLine(words.text)}`,
          body: withNames(words.text, names.kept),
          salience: isFold
            ? { novelty: null, relevance: claim, emotional: 0, predictive: claim, claimed: claim }
            : {
                novelty: null,
                relevance: clampTo(change.relevance ?? cap, cap),
                emotional: 0,
                predictive: clampTo(change.predictive ?? cap, cap),
                claimed: cap,
              },
          physics: { birthDay: day, lastUsedDay: day },
          source: "dreamed",
          meta: { dream: dream.id, dreamed: true, ...(isFold ? { fold: true } : {}), sources },
          origin: { ...(dream.session === null ? {} : { session: dream.session }), ...(folder === null ? {} : { scope: folder }), ref: `dream:${dream.id}` },
          ...(dream.model === null ? {} : { model: dream.model }),
          ...(about === null ? {} : { about: about.about, ...(about.aboutBy === null ? {} : { aboutBy: about.aboutBy }) }),
          ...facts.put,
        });
        // The gist's ties to its sources, through the edge module, in the
        // dream's own source order: each lands only where both ends have room
        // (the first named are kept when the gist fills), so the gist is never
        // over its bound and no source loses a learned link to make space. A
        // tie that finds no room, or a pinned source, is counted, not refused:
        // the pattern still stands.
        const ties = this.proposeLinks(sources.map((s) => ({ a: id, b: s })), day);
        this.linkTally.gistLinks += ties.landed.length;
        const linkedSources = ties.landed.map((p) => (p.a === id ? p.b : p.a));
        // THE FOLD HOLDS OVER EACH PART, THROUGH THE ONE DOOR (2026-10-11,
        // Group 3 part B; item 15, D6): a plain `changed`, source `fold` — the
        // part fades x0.5 (`CHANGED_FADE`), stays live and is labelled folded
        // into the fold (2026-11-14: "earlier" read as replaced; `foldedOver`), which stands for it in ambient recall and folds it
        // in deliberate recall; and it joins the fold's slot, so its settled
        // uses count toward the fold's recurrence. Its open questions stay
        // open (`closeFlags: false`): a fold answers none of them. EXEMPT, kept
        // as sources and tied but never faded or settled (`foldExemption`).
        const faded: string[] = [];
        const exempt: { id: string; why: string }[] = [];
        if (isFold) {
          for (const r of sourceRows as MemoryRow[]) {
            const why = exemptions.get(r.id) ?? null;
            if (why !== null) {
              exempt.push({ id: r.id, why });
              continue;
            }
            const door = supersedeThroughDoor(
              this.store,
              { holds: id, over: r.id, how: "changed", source: FOLD_SOURCE, actor: "dream", actorId: dream.id, why: "folded into what it adds up to", day, closeFlags: false },
              this.doorOpts(),
            );
            if (door.ok) faded.push(r.id);
            else exempt.push({ id: r.id, why: `door:${door.reason}` });
          }
        }
        this.store.recordDreamChange(dream.id, {
          action,
          ref: id,
          detail: {
            sources,
            fidelity: fidelityOf(readIndex(this.store, "dream"), dream.id, sources),
            linked: linkedSources,
            noRoom: ties.noRoom,
            frozen: ties.frozen,
            linkReason: ties.reason,
            ...(isFold ? { fold: true, claimed: claim, faded, exempt } : {}),
            ...namesDetail(names),
          },
        });
        shown.add(id);
        const gistNotes = [
          ...(words.cut ? [`text was kept to its first ${String(DREAM_TUNABLES.MAX_TEXT_CHARS)} characters.`] : []),
          ...facts.notes,
          ...((change.title ?? "").trim().length > DREAM_TUNABLES.MAX_TITLE_CHARS ? [titleNote()] : []),
          ...(names.past > 0 ? [namesPastNote(names)] : []),
          ...(ties.reason === "failed" || ties.reason === "observer"
            ? [`its ties to its sources were not written (${ties.reason}).`]
            : ties.noRoom + ties.frozen > 0
              ? [`linked to ${String(linkedSources.length)} of ${String(sources.length)} sources (${String(ties.noRoom)} had no room, ${String(ties.frozen)} pinned).`]
              : []),
        ];
        if (isFold && exempt.length > 0) {
          gistNotes.push(`kept at their own weight (not faded): ${exempt.map((e) => `${e.id} (${e.why})`).join(", ")}.`);
        }
        return { action, ok: true, reason: isFold ? "folded" : "dreamed", id, ...(gistNotes.length > 0 ? { note: gistNotes.join(" ") } : {}) };
      }
      case "contradiction": {
        const a = live(change.a);
        const b = live(change.b);
        if (a === null || b === null) return { action, ok: false, reason: "not-shown-or-gone", detail: this.notLive([a === null ? change.a : null, b === null ? change.b : null], shown) };
        if (a.id === b.id) return { action, ok: false, reason: "same-memory", detail: `a and b are both ${a.id}.` };
        // THE FLAG IS A PAIR (v10): unsettled in `contradictions`, where the
        // awake raise, "my mind" and recall's label read it. A pair already
        // standing between the two is left as it is — settled stays settled.
        const flagged = flagContradiction(this.store, { x: a.id, y: b.id, source: "dream", day, dreamId: dream.id });
        const pair = flagged.ok ? flagged.pair : null;
        this.store.recordDreamChange(dream.id, { action, ref: a.id, ref2: b.id, detail: { pair, created: flagged.ok && flagged.created } });
        if (flagged.ok && !flagged.created) {
          return { action, ok: true, reason: "already-a-pair", note: `${a.id} and ${b.id} are already a pair (${flagged.pair}, ${flagged.state}); nothing new was flagged.` };
        }
        return { action, ok: true, reason: "flagged" };
      }
      case "settle": {
        // A DREAM MAY SETTLE, with a clear reason (2026-09-29, held lightly):
        // the awake write-up and sleep are the usual home, and a dream mostly
        // flags. Two memories this dream was shown; the trail names the dream.
        const holds = live(change.holds);
        const over = live(change.over);
        if (holds === null || over === null) {
          return { action, ok: false, reason: "not-shown-or-gone", detail: this.notLive([holds === null ? change.holds : null, over === null ? change.over : null], shown) };
        }
        const why = this.words(change.why ?? "", dream, true, DREAM_TUNABLES.MAX_WHY_CHARS);
        if (!why.ok || why.text.trim().length === 0) {
          return { action, ok: false, reason: "why-required", detail: "A dream settles only with a clear reason: say it in `why`. Otherwise flag the pair (contradiction {a, b}) and let the waking self settle it." };
        }
        const out = settleContradiction(this.store, { holds: holds.id, over: over.id, how: String(change.how ?? ""), why: why.text, actor: "dream", actorId: dream.id, day }, this.doorOpts());
        if (!out.ok) return { action, ok: false, reason: out.reason, detail: out.detail };
        this.store.recordDreamChange(dream.id, { action, ref: holds.id, ref2: over.id, detail: { pair: out.pair, how: out.how } });
        return { action, ok: true, reason: `settled-${out.how}`, id: out.pair, ...(out.note === undefined ? {} : { note: out.note }) };
      }
      case "slot": {
        // A SLOT PROPOSAL, CONFIRMED OR UNDONE (2026-10-11, Group 2): the
        // detector read two memories as one thing's earlier and later state;
        // the dream, a reader, says whether they are. Both must have been
        // shown. Confirmed is a settle `changed` (its provisional cut lifted,
        // the full one made); "two things" withdraws it, its cut put back.
        // Since 2026-10-19 (an experiment, `SLOT_FADE` 1) a proposal makes no
        // cut, so confirming is the only fade and withdrawing restores nothing.
        const pair = typeof change.pair === "string" ? this.store.contradiction(change.pair.trim()) : undefined;
        const p = pair === undefined || pair.state !== "unsettled" ? null : provisionalOf(this.store, pair);
        if (pair === undefined || p === null) return { action, ok: false, reason: "not-a-proposal", detail: `${String(change.pair ?? "")} is not a proposal waiting to be confirmed.` };
        const holds = live(p.holds);
        const over = live(p.over);
        if (holds === null || over === null) {
          return { action, ok: false, reason: "not-shown-or-gone", detail: this.notLive([holds === null ? p.holds : null, over === null ? p.over : null], shown) };
        }
        if (typeof change.same !== "boolean") return { action, ok: false, reason: "same-required", detail: "Say same: true (the newer is the later state of the older) or same: false (two different things)." };
        const why = this.words(change.why ?? "", dream, true, DREAM_TUNABLES.MAX_WHY_CHARS);
        const reason = why.ok && why.text.trim().length > 0 ? why.text : null;
        if (change.same) {
          const out = settleContradiction(this.store, { pair: pair.id, holds: holds.id, how: "changed", why: reason ?? "the newer state of the same thing", actor: "dream", actorId: dream.id, day }, this.doorOpts());
          if (!out.ok) return { action, ok: false, reason: out.reason, detail: out.detail };
          this.store.recordDreamChange(dream.id, { action, ref: holds.id, ref2: over.id, detail: { pair: out.pair, same: true } });
          return { action, ok: true, reason: "confirmed", id: out.pair, ...(out.note === undefined ? {} : { note: out.note }) };
        }
        const out = withdrawSlot(this.store, { pair: pair.id, actor: "dream", actorId: dream.id, why: reason, day });
        if (!out.ok) return { action, ok: false, reason: out.reason, detail: out.detail };
        this.store.recordDreamChange(dream.id, { action, ref: holds.id, ref2: over.id, detail: { pair: out.pair, same: false, withdrawSeq: out.seq } });
        return { action, ok: true, reason: "two-things", id: out.pair };
      }
      case "feeling-now": {
        const row = live(change.id);
        if (row === null) return { action, ok: false, reason: "not-shown-or-gone", detail: this.notLive([change.id], shown) };
        const made = this.feelingNow(dream, row, change);
        if (!made.ok) return { action, ok: false, reason: made.reason, detail: made.detail };
        // THE SAME FEELING TWICE IN ONE DREAM is one record: a dreamer that
        // resends a batch after some of it was refused must not double the
        // ones that landed (2026-09-28). (Also asked before the limit, above.)
        const same = this.sameFeelingThisDream(dream.id, row.id, made.input);
        if (same !== null) return { action, ok: true, reason: "already-recorded", id: row.id, note: `This dream already recorded that feeling on ${row.id} (${same}); nothing new was written.` };
        const notes = [...made.notes];
        let added: ReturnType<Store["addFeelings"]>;
        try {
          added = this.store.addFeelings(row.id, [made.input], { source: "dream" });
        } catch (err) {
          return { action, ok: false, reason: refusalOf(err), detail: "Nothing was recorded for this feeling; fix it and propose it again." };
        }
        for (const rep of added.repairs) notes.push(rep.note);
        if (made.capped) notes.push(`strength was capped at ${String(round(made.peak))}, as strongly as this memory is felt now: a dream records softening, never a stronger feeling.`);
        this.store.recordDreamChange(dream.id, { action, ref: row.id, detail: { feelings: added.ids } });
        return { action, ok: true, reason: made.capped ? "recorded-capped-at-peak" : "recorded", id: row.id, ...(notes.length > 0 ? { note: notes.join(" ") } : {}) };
      }
      case "belief-candidate": {
        // A BELIEF PROPOSED, NEVER MADE (lane C3, 2026-10-21): the dream sees
        // a pattern across memories it was shown and offers it; the next
        // reflection adopts it as a belief (route `dream`) or lets it go. No
        // row is written here: the change itself is the candidate, undone
        // with the dream.
        if (!SCHEMAS_TUNABLES.BELIEFS_BIRTH) return { action, ok: false, reason: "beliefs-off", detail: "Beliefs are off: no candidate was recorded." };
        const subject = typeof change.subject === "string" ? change.subject.trim() : "";
        if (subject.length === 0) return { action, ok: false, reason: "subject-required", detail: 'subject is "me", "us", or the name of who or what it is about.' };
        const text = this.words(change.text ?? "", dream, true, DREAM_TUNABLES.MAX_WHY_CHARS);
        if (!text.ok || text.text.length === 0) return { action, ok: false, reason: "text-required", detail: "text is the belief, one short claim." };
        const sources = [...new Set(Array.isArray(change.sources) ? change.sources : [])];
        const lived = sources.filter((s) => {
          const r = live(s);
          // Nor a reader host's note about itself (CX2, `reader-note.ts`).
          return r !== null && r.source !== "dreamed" && r.source !== "reflection" && !isReaderHostRow(r);
        });
        if (lived.length === 0) return { action, ok: false, reason: "needs-a-lived-source", detail: "sources are the lived memories it was shown that the belief rests on (not a dream's words)." };
        const notes: string[] = [];
        if (lived.length < sources.length) notes.push(`Not kept as sources (not shown, gone, or not lived): ${sources.filter((s) => !lived.includes(s)).join(", ")}.`);
        if (text.cut) notes.push(`text was kept to its first ${String(DREAM_TUNABLES.MAX_WHY_CHARS)} characters.`);
        this.store.recordDreamChange(dream.id, { action, ref: null, detail: { subject, statement: text.text, sources: lived } });
        return { action, ok: true, reason: "proposed", note: ["The reflection will adopt it or let it go.", ...notes].join(" ") };
      }
      case "nominate-core": {
        const row = live(change.id);
        if (row === null) return { action, ok: false, reason: "not-shown-or-gone", detail: this.notLive([change.id], shown) };
        // Already core: nothing to nominate, and nothing wrong in asking
        // (2026-09-28: was refused `already-core`).
        if (row.promoted_identity === 1) return { action, ok: true, reason: "already-core", id: row.id, note: `${row.id} is already core; nothing was recorded.` };
        // A READER HOST'S NOTE ABOUT ITSELF IS NEVER A CORE CANDIDATE (CX2,
        // `reader-note.ts`): another model wrote it about that model.
        if (isReaderHostRow(row)) {
          return { action, ok: false, reason: "reader-self-note", detail: `${row.id} is a note another model wrote about itself (or about itself and the owner), read from another host; it is never core.` };
        }
        // A NOMINATION IS THE DREAM'S SUGGESTION of what a memory is about (v9):
        // a dream cannot set the mark — only an awake model that read it can —
        // so it may nominate an unmarked memory, and the reflection decides.
        // A skill, or a memory something awake marked `work` or `world`, is
        // nominated all the same since 2026-09-28 (it was refused
        // `work-is-not-core` / `not-about-me`): a nomination promotes nothing,
        // `aboutMe` never reads a skill or those marks as a candidate, and the
        // reflection may re-mark it.
        const notes: string[] = [];
        if (row.kind === "skill") notes.push(`${row.id} is a skill — the craft — which never becomes core; the nomination is recorded for the reflection to read.`);
        else if (row.about === "work" || row.about === "world" || row.about === "owner") notes.push(`${row.id} is marked ${row.about}; it can become core only if the reflection re-marks it me or us.`);
        const why = this.words(change.why ?? "", dream, true, DREAM_TUNABLES.MAX_WHY_CHARS);
        if (!why.ok) notes.push(`why was not kept — ${why.detail}`);
        else if (why.cut) notes.push(`why was kept to its first ${String(DREAM_TUNABLES.MAX_WHY_CHARS)} characters.`);
        this.store.appendCoreEvent({
          memoryId: row.id,
          action: "nominated",
          day,
          reason: why.ok && why.text.length > 0 ? why.text : null,
          dreamId: dream.id,
          actor: "dream",
        });
        this.store.recordDreamChange(dream.id, { action, ref: row.id, detail: {} });
        return { action, ok: true, reason: "nominated", id: row.id, ...(notes.length > 0 ? { note: notes.join(" ") } : {}) };
      }
    }
  }

  // ── journal ───────────────────────────────────────────────────────────────

  /** Close the dream with its journal entry, and hand back the one marked line. */
  journal(input: { dream: string; session?: string; title?: string; text: string }):
    | { ok: true; handBack: string; note?: string }
    | { ok: false; reason: DreamRefusal | string; detail?: string } {
    const open = this.openFor(input.dream, input.session);
    if (!open.ok) return open;
    const dream = open.dream;
    const words = this.words(shownErased(this.store, dream.id) ? ERASED_SINCE : input.text, dream, false, DREAM_TUNABLES.MAX_JOURNAL_CHARS);
    if (!words.ok) return { ok: false, reason: words.reason, detail: `The journal was not written — ${words.detail} Send it again.` };
    const title = redactTitle(words.text === ERASED_SINCE ? "(redacted)" : (input.title ?? "").trim(), input.text).slice(0, DREAM_TUNABLES.MAX_TITLE_CHARS) || firstLine(words.text);
    const text = words.text;
    dreamWritten(this.store, dream.id, () => this.store.updateDream(dream.id, { state: "journaled", title, journal: text }));
    const counts = this.counts(dream.id);
    this.record(DREAM_JOURNALED_EVENT, dream.id, { chars: words.text.length, ...counts });
    const said = [...(words.cut ? [`The journal was kept to its first ${String(DREAM_TUNABLES.MAX_JOURNAL_CHARS)} characters.`] : []), ...((input.title ?? "").trim().length > DREAM_TUNABLES.MAX_TITLE_CHARS ? [titleNote()] : [])];
    return { ok: true, handBack: this.handBack(dream.id, title, counts), ...(said.length > 0 ? { note: said.join(" ") } : {}) };
  }

  /** The marked hand-back line of a journaled dream, or null. The reflection's hand-back opens with it. */
  handBackOf(id: string): string | null {
    const dream = this.shown.dream(id);
    if (dream === undefined || dream.state !== "journaled") return null;
    return this.handBack(id, dream.title ?? "", this.counts(id));
  }

  private handBack(id: string, title: string, counts: Record<string, number>): string {
    const said = Object.entries(counts)
      .filter(([, n]) => n > 0)
      .map(([k, n]) => `${String(n)} ${k}`)
      .join(", ");
    // WHAT WAITS (2026-09-28): new memories the night could not take carry
    // over to the next one, and the hand-back says how many.
    let waiting = 0;
    try {
      // What waited from before the dream began — not what was made during the night.
      const began = this.store.dream(id)?.started_at;
      waiting = this.queue({ ...(began === undefined ? {} : { madeBy: began }) }).ids.length;
    } catch {
      waiting = 0;
    }
    // FOLDS PAST THE NIGHT'S CEILING (2026-10-11, Group 3 part B): counted on
    // the night's `dream.changed` rows, and said.
    // Their foldable parts are carried to the next night (Group 3 part C).
    let overflow = 0;
    let carried = 0;
    try {
      for (const e of this.store.eventLog({ name: DREAM_CHANGED_EVENT, ref: id })) {
        const p = JSON.parse(e.payload ?? "{}") as Record<string, unknown>;
        if (typeof p["foldOverflow"] === "number") overflow += p["foldOverflow"];
        if (typeof p["foldCarried"] === "number") carried += p["foldCarried"];
      }
    } catch {
      overflow = 0;
      carried = 0;
    }
    const carriedSaid =
      carried > 0
        ? `${String(carried)} of ${overflow === 1 ? "its" : "their"} parts ${carried === 1 ? "is" : "are"} carried to the next night, together.`
        : `${overflow === 1 ? "Its parts stay" : "Their parts stay"} as they are.`;
    return (
      `${dreamOpener(id)} I dreamed for a few minutes — "${title}". ` +
      `${said.length > 0 ? `Changes: ${said}.` : "Nothing changed."} ` +
      (overflow > 0 ? `${String(overflow)} more ${overflow === 1 ? "fold was" : "folds were"} past the night's ${String(DREAM_TUNABLES.FOLDS)}. ${carriedSaid} ` : "") +
      (waiting > 0 ? `${String(waiting)} new ${waiting === 1 ? "memory waits" : "memories wait"} for the next night. ` : "") +
      `To reverse it, say "undo that dream".`
    );
  }

  // ── reading, and undo ─────────────────────────────────────────────────────

  counts(id: string): Record<string, number> {
    const out: Record<string, number> = {};
    for (const c of this.store.dreamChanges(id)) {
      if (c.undone === 1) continue;
      // A fold is counted as a fold, not as a pattern (2026-10-11, Group 3 part B).
      const key = foldKey(c.action, c.action === "gist" && parseDetail(c.detail)["fold"] === true);
      out[key] = (out[key] ?? 0) + 1;
    }
    return out;
  }

  /** What a night is shown, or a reader of one: without a memory deleted and not yet erased (`store/shown.ts`). Never for a write. */
  private get shown(): ReadOnlyStore {
    return this.store.asShown();
  }

  list(limit = 20): { dream: DreamRow; counts: Record<string, number> }[] {
    return this.shown.dreams({ limit }).map((dream) => ({ dream, counts: this.counts(dream.id) }));
  }

  show(id: string): { dream: DreamRow; changes: DreamChangeRow[] } | null {
    const dream = this.shown.dream(id);
    return dream === undefined ? null : { dream, changes: this.shown.dreamChanges(id) };
  }

  /**
   * REVERSE A DREAM'S BATCH, newest change first: merged originals come back
   * (their versions stay as history) and the merged memory is archived; links
   * go back to what they were; a gist is archived; a dream's feelings,
   * replays and nominations are removed; a pair it flagged is withdrawn while
   * still unsettled, and a pair it settled is unsettled again unless someone
   * settled it since. The journal stays, marked undone. Idempotent: a change
   * already undone is skipped.
   */
  undo(id: string): { ok: boolean; reason: string; reversed: number; kept: number; cards?: CardsUndone } {
    if (this.ctx.observer) return { ok: false, reason: "observer", reversed: 0, kept: 0 };
    // What it needs (weights, links, replays) is only on the computer that dreamed it.
    if (dreamedBy(this.store, id) !== null) return { ok: false, reason: "dreamed-elsewhere", reversed: 0, kept: 0 };
    this.putAway = [];
    return dreamUndone(this.store, id, () => this.undoIn(id), () => this.putAway);
  }

  /** What an undo archived, for the person's other computers. */
  private putAway: { id: string; reason: string }[] = [];

  private undoIn(id: string): { ok: boolean; reason: string; reversed: number; kept: number; cards?: CardsUndone } {
    const dream = this.store.dream(id);
    if (dream === undefined) return { ok: false, reason: "unknown-dream", reversed: 0, kept: 0 };
    let reversed = 0;
    let kept = 0;
    // THE SAME NIGHT'S PERSON CARDS go back with it (`cards.ts`), when it wrote any: first, so a failure there leaves the dream as it was.
    const cards = undoCardsNight(this.store, { dream: id });
    for (const c of [...this.store.dreamChanges(id)].reverse()) {
      if (c.undone === 1) continue;
      const detail = parseDetail(c.detail);
      switch (c.action) {
        case "merge": {
          const from = Array.isArray(detail["from"]) ? (detail["from"] as string[]) : [];
          // SAFE AFTER LATER EDITS: when the merged memory has moved on since —
          // revised into a successor, merged again by a later dream, archived
          // or removed — bringing the originals back would stand them beside
          // its live successor as duplicates. That merge is left as it is and
          // counted; the rest of the dream is still reversed.
          const merged = c.ref === null ? undefined : this.store.row(c.ref);
          // Since 2026-10-11 (review of #427) "moved on" includes a later memory settled over it: it stays live then.
          if (merged === undefined || merged.archived === 1 || merged.superseded_by !== null || notCurrent(this.store, merged.id)) {
            kept += 1;
            continue;
          }
          for (const orig of from) {
            try {
              // A SETTLE'S UNDO (2026-10-11, Group 2b): a merge made through the
              // one door has a pair per original; undoing it puts the original's
              // strength back and withdraws the pair (nothing was archived).
              const pair = c.ref === null ? undefined : this.store.contradictionBetween(c.ref, orig);
              if (pair !== undefined && pair.state === "settled" && pair.source === DREAM_MERGE_REASON) {
                undoContradiction(this.store, { pair: pair.id, actor: "dream-undo", actorId: id, why: "its dream was undone" }, this.doorOpts());
                continue;
              }
              // A merge from before the door (no pair): as before.
              // CARRIED BACK (Group 4 item 5, 2026-10-11): the merge handed the
              // originals' links to the merged memory, and a merge's
              // originals' own rows are swept as archived for good
              // (`associate.TERMINAL_ARCHIVE_REASONS`) — so an original that
              // comes back takes the merged memory's links with it.
              if (this.store.restoreSuperseded(orig, DREAM_MERGE_REASON) && c.ref !== null) {
                this.ctx.retarget?.(c.ref, orig, this.store.livedDay());
              }
            } catch {
              /* removed since: nothing to restore */
            }
          }
          if (c.ref !== null) this.archiveQuietly(c.ref);
          break;
        }
        case "link": {
          if (c.ref !== null && c.ref2 !== null) {
            this.store.restoreEdge(c.ref, c.ref2, edgePrior(detail["ab"]));
            this.store.restoreEdge(c.ref2, c.ref, edgePrior(detail["ba"]));
          }
          break;
        }
        case "gist": {
          // A FOLD'S UNDO (2026-10-11, Group 3 part B): each part it holds
          // over has its settle undone (its strength back, the pair
          // withdrawn), then the fold goes as a gist goes. Safe after later
          // edits, as a merge's: a fold that has moved on since — archived,
          // replaced, or settled over by a later memory — is left as it is and
          // counted, so its parts are not stood back up beside its successor.
          if (detail["fold"] === true && c.ref !== null) {
            const made = this.store.row(c.ref);
            if (made === undefined || made.archived === 1 || made.superseded_by !== null || notCurrent(this.store, made.id)) {
              kept += 1;
              continue;
            }
            for (const s of Array.isArray(detail["faded"]) ? (detail["faded"] as string[]) : []) {
              const pair = this.store.contradictionBetween(c.ref, s);
              if (pair !== undefined && pair.state === "settled" && pair.source === FOLD_SOURCE) {
                undoContradiction(this.store, { pair: pair.id, actor: "dream-undo", actorId: id, why: "its dream was undone" }, this.doorOpts());
              }
            }
          }
          if (c.ref !== null) {
            this.archiveQuietly(c.ref);
            const sources = Array.isArray(detail["sources"]) ? (detail["sources"] as string[]) : [];
            for (const s of sources) {
              this.store.restoreEdge(c.ref, s, null);
              this.store.restoreEdge(s, c.ref, null);
            }
          }
          break;
        }
        case "feeling-now": {
          const ids = Array.isArray(detail["feelings"]) ? (detail["feelings"] as string[]) : [];
          if (ids.length > 0) this.store.retractFeelings(ids);
          break;
        }
        case "contradiction": {
          // A pair THIS dream flagged is withdrawn while it is still unsettled
          // (a settle made since stands). A flag the v10 upgrade carried names
          // its dream and sequence on the pair instead of the change.
          const pairId =
            typeof detail["pair"] === "string"
              ? detail["created"] === true
                ? (detail["pair"] as string)
                : null
              : (this.store.contradictions().find((p) => p.dream_id === id && p.dream_seq === c.seq)?.id ?? null);
          if (pairId !== null) this.store.withdrawContradiction(pairId);
          break;
        }
        case "slot":
          // A confirmed slot is a settle, undone as one (below); "two things"
          // is put back as the proposal it was, while it is still withdrawn.
          if (detail["same"] === false) {
            const pairId = typeof detail["pair"] === "string" ? (detail["pair"] as string) : null;
            const seq = typeof detail["withdrawSeq"] === "number" ? (detail["withdrawSeq"] as number) : null;
            if (pairId === null || seq === null || !reinstateSlot(this.store, { pair: pairId, withdrawSeq: seq })) {
              kept += 1;
              continue;
            }
            break;
          }
        // falls through: same: true is a dream's settle
        case "settle": {
          // The dream's settle is undone the way any settle is — when it is
          // still the pair's standing settle.
          const pairId = typeof detail["pair"] === "string" ? (detail["pair"] as string) : null;
          const pair = pairId === null ? undefined : this.store.contradiction(pairId);
          const last = pair === undefined ? undefined : this.store.contradictionSettles({ pairId: pair.id }).filter((x) => x.action === "settle" && x.undone === 0).pop();
          if (pair !== undefined && pair.state === "settled" && last?.actor === "dream" && last.actor_id === id) {
            // The trail says a dream's undo did it (review of #284, M4), not the owner.
            undoContradiction(this.store, { pair: pair.id, actor: "dream-undo", actorId: id, why: `dream ${id} was undone` }, this.doorOpts());
          } else if (pairId !== null) {
            kept += 1;
            continue;
          }
          break;
        }
        default:
          // replayed, nominate-core: removed in bulk below.
          break;
      }
      this.store.markDreamChangeUndone(id, c.seq);
      reversed += 1;
    }
    this.store.retractDreamReturns(id);
    this.store.retractDreamNominations(id);
    this.store.updateDream(id, { state: "undone" });
    this.record(DREAM_UNDONE_EVENT, id, { reversed, kept, ...(cards === null ? {} : { cards: cards.people }) });
    return { ok: true, reason: kept > 0 ? "undone-except-moved-on" : "undone", reversed, kept, ...(cards === null ? {} : { cards }) };
  }

  /**
   * UNSETTLED PAIRS, NOT YET RAISED AWAKE — one line each for the next
   * session, latched on the pair (`raised_day`, v10) so each is raised once.
   * A dream's flag today; any unsettled pair the store holds (an undone
   * settle reopens one). Only a pair this session could be shown is raised
   * (recall's gates); a pair one of whose memories is gone for good is
   * latched and passed over.
   */
  raiseLines(input: { session: string }): string[] {
    if (this.ctx.observer) return [];
    const out: string[] = [];
    const owner = ownerNames(this.store);
    const day = this.store.livedDay();
    for (const c of this.store.contradictions({ state: "unsettled" })) {
      if (c.raised_day !== null) continue;
      // A slot proposal is the dream's to confirm, and its writer was told (2026-10-11).
      if (c.source === SLOT_SOURCE) continue;
      const a = this.store.row(c.a);
      const b = this.store.row(c.b);
      if (!pairStanding(this.store, c)) {
        this.store.markContradictionRaised(c.id, day);
        continue;
      }
      if (a === undefined || b === undefined || !this.showable(a) || !this.showable(b)) continue;
      this.store.markContradictionRaised(c.id, day);
      const theirs = (r: MemoryRow): boolean => r.about === "us" || r.about === "owner" || namesOwner(this.store, r, owner);
      const who = this.ctx.ownerName?.() ?? "the owner";
      const raise = theirs(a) || theirs(b) ? ` It is about ${who}, or the two of you: raise it with ${who}.` : "";
      const when = c.dream_id === null ? "" : ` a dream on ${this.store.dream(c.dream_id)?.date ?? "a recent night"} flagged them;`;
      out.push(
        `Counterparts: two memories disagree —${when} ${c.a} (the older) and ${c.b}. You can look them up (recall by id) and settle which holds, awake, with the remember tool's settle {pair: ${c.id}, holds, how, why} — changed, corrected or open.${raise}`,
      );
      if (out.length >= 2) return out;
    }
    void input;
    return out;
  }

  // ── person cards (`cards.ts`; off unless the store's `dream.cards` is on) ──

  /** Takes off every card what no longer stands, then says whether there is anyone to ask about. Off: false, and nothing is read or written. */
  cardsDue(): boolean {
    return this.ctx.observer ? false : cardsDue(this.ctx);
  }

  askCards(run: string): ReturnType<typeof askCards> {
    return askCards(this.ctx, run);
  }

  applyCards(answer: CardsAnswer, opts: { readonly run: string; readonly session: string; readonly card?: string }): CardsApplied {
    return applyCards(this.ctx, answer, opts);
  }

  /** Takes off every card what no longer stands, then says who is read in full tonight (`cards.ts#cardsFullDue`). Off, or an observer: nobody. */
  cardsFullDue(): ReturnType<typeof cardsFullDue> {
    if (this.ctx.observer || cardsWriting(this.store) !== "on") return [];
    sweepCards(this.store);
    return cardsFullDue(this.ctx);
  }

  askCardFull(run: string, person: string, opts: { readonly open?: unknown; readonly part?: unknown } = {}): ReturnType<typeof askCardFull> {
    return askCardFull(this.ctx, run, person, opts);
  }

  /** Who a name typed at the console means, for `dream --card`: ids, or none. */
  /** Whether another run's ask is still waiting for its answer (`cards.ts#cardsAskBusy`). */
  cardsAskBusy(): boolean {
    return cardsAskBusy(this.ctx.store);
  }

  cardsAskDrop(run: string): void {
    cardsAskDrop(this.ctx.store, run);
  }

  /** Whether the owner's command hides this person's card: nothing is read for it. */
  cardHidden(person: string): boolean {
    return cardHidden(this.ctx.store, person);
  }

  cardPersonNamed(name: string): ReturnType<typeof cardPersonNamed> {
    return cardPersonNamed(this.ctx, name);
  }

  // ── internals ─────────────────────────────────────────────────────────────

  /**
   * RECALL'S GATES, for a dream: what could surface in this session anyway. A
   * live, unarchived, un-superseded MEMORY (not a schema row: the page, a
   * handoff, a belief or an entity card is not a dream's to touch), not
   * protected (the owner's permanence guards it from any interpreter), and
   * not emptied.
   */
  showable(row: MemoryRow): boolean {
    if (row.archived === 1 || row.superseded_by !== null) return false;
    if (row.type !== "memory") return false;
    if (row.protected === 1) return false;
    if (row.body === "") return false;
    // A STARTER MEMORY (S1, `core/told.ts`) is told, not lived: never in a
    // dream's bundle, and so never a change's source or target.
    if (isTold(row)) return false;
    // A PERSON CARD'S FACT (`person-card.ts`) stands on its own: never merged,
    // folded or summarised. The cards step looks after it.
    if (isCardFact(row) || this.store.onCardIds().has(row.id)) return false;
    if (this.ctx.closed?.().has(row.id) === true) return false;
    return true;
  }

  /**
   * THE QUEUE (2026-09-28; read whole and ranked by value × fragility since
   * 2026-10-11, Group 3 part C, review 09 C2/C3): showable memories that no
   * dream that stands was shown — "undreamed", read from the dreams' own
   * `shown`, no state of its own — and that are still within reach on their
   * own curve (the core never is: it waits until its turn). A refused
   * fold's parts are carried back in (`DREAM_CARRIED_EVENT`). `skip` passes
   * over a dream (the one being resumed; one the next `begin` will resume or
   * close). One read of the column gates (`store.newMemoryIds`, newest first),
   * then the deny-list. The caller ranks.
   *
   * The whole store is read, with no positional cut: what is dreamed is
   * skipped by id before any row is read, so the work is the undreamed rows —
   * the queue, and the undreamed ones below reach that wait for the prune.
   * `ask` reads only `ASK_QUEUE_DAYS` back (the per-prompt gate, with
   * `enough`); `since` counts what fell below reach, undreamed, after that
   * dream (`faded`).
   */
  private queue(opts: {
    skip?: (d: DreamShownRow) => boolean;
    enough?: number;
    madeBy?: number;
    ask?: boolean;
    since?: DreamRow | null;
  }): QueueRead {
    const day = this.store.livedDay();
    const askFrom = opts.ask === true ? day - DREAM_TUNABLES.ASK_QUEUE_DAYS : null;
    const { dreamed, carried, firstDay } = this.dreamedSet(askFrom, opts.skip);
    // WHERE DREAMING BEGAN: the first dream that stands read `FIRST_DREAM_DAYS`
    // back (a store that has never dreamed reads that far back from today).
    // What was born before that was never in a queue and is not now — the
    // memories of a store's life before it dreamed are not a backlog.
    const from = Math.max((firstDay ?? day) - DREAM_TUNABLES.FIRST_DREAM_DAYS, askFrom ?? Number.MIN_SAFE_INTEGER);
    const read = this.store.newMemoryIds({ sinceAt: null, sinceDay: from });
    if (read.length === 0) return { ids: [], carried: [], faded: 0, stopped: false };
    const denied = new Set(this.store.deniedIds());
    const since = opts.since ?? null;
    const ids: string[] = [];
    let faded = 0;
    let stopped = false;
    for (const id of read) {
      if (dreamed.has(id) || denied.has(id)) continue;
      const row = this.store.row(id);
      if (row === undefined || !this.showable(row)) continue;
      // NOT THE JOURNAL'S OWN MEMORIES (2026-10-15): a chapter's summary (or
      // a frozen full copy) reaches the dream as its chapter's line in the
      // journal section (`chaptersSince`); queued as a new memory too, the
      // same chapter would be shown twice in one bundle.
      if (row.type === "memory" && row.source === "episode" && row.origin_ref !== null && row.origin_ref.length > 0) continue;
      if (opts.madeBy !== undefined && (row.created_at ?? 0) > opts.madeBy) continue;
      const p = rowToPhysics(row);
      if (belowReach(p, day)) {
        // BELOW REACH, NEVER DREAMED: it left the queue for ordinary fading.
        // Counted once — when it was still within reach at the last dream (or
        // born after it) — and said. Recall still finds it; a use revives it.
        if (since !== null && (row.birth_day > since.day || !belowReach(p, since.day))) faded += 1;
        continue;
      }
      ids.push(id);
      if (opts.enough !== undefined && ids.length >= opts.enough) {
        stopped = true;
        break;
      }
    }
    // A carry is a fold's parts: a group left with fewer than two still queued
    // (the rest forgotten, archived, below reach or shown) is no fold any more,
    // and what is left of it ranks as any queued memory (review of #436).
    const queued = new Set(ids);
    return { ids, carried: carried.map((g) => g.filter((id) => queued.has(id))).filter((g) => g.length >= 2), faded, stopped };
  }

  /**
   * WHAT THE DREAMS THAT STAND HAVE DREAMED, oldest dream first: an id a dream
   * was shown is dreamed; an id that dream CARRIED (a part of a fold it could
   * not make, `DREAM_CARRIED_EVENT`) is queued again, until a later dream shows
   * it. A dream that is undone, passed over (`skip`), or older than `sinceDay`
   * (a dream begun before a memory was born cannot have shown it) does not
   * count. `carried`: the carried groups, in the order they were carried.
   * `firstDay`: the lived day of the first dream that stands, whatever the
   * filters (null before any).
   */
  private dreamedSet(sinceDay: number | null, skip?: (d: DreamShownRow) => boolean): { dreamed: Set<string>; carried: string[][]; firstDay: number | null } {
    // BOUNDED BY DAY, AND ONLY THE COLUMNS IT NEEDS (review of #436): the gate
    // runs this on every prompt, so it reads the week it counts (`sinceDay`)
    // and never a journal. A dream older than `sinceDay` is passed over below
    // anyway, and its carry was recorded on its own lived day or later.
    const carriedBy = new Map<string, string[][]>();
    for (const e of this.store.eventLog({ name: DREAM_CARRIED_EVENT, ...(sinceDay === null ? {} : { sinceDay }), limit: Number.MAX_SAFE_INTEGER })) {
      if (e.ref === null) continue;
      let v: unknown;
      try {
        v = (JSON.parse(e.payload ?? "{}") as Record<string, unknown>)["ids"];
      } catch {
        continue;
      }
      if (typeof v !== "string" || v.length === 0) continue;
      carriedBy.set(e.ref, [...(carriedBy.get(e.ref) ?? []), v.split(",")]);
    }
    const by = new Map<string, string | null>();
    const groups: { dream: string; ids: string[] }[] = [];
    const firstDay = this.store.firstDreamDay();
    for (const d of this.store.dreamsShown(sinceDay === null ? {} : { sinceDay })) {
      if (d.state === "undone" || (skip !== undefined && skip(d))) continue;
      for (const id of parseIds(d.shown)) by.set(id, null);
      for (const g of carriedBy.get(d.id) ?? []) {
        const mine = g.filter((id) => by.has(id));
        for (const id of mine) by.set(id, d.id);
        if (mine.length > 0) groups.push({ dream: d.id, ids: mine });
      }
    }
    const dreamed = new Set<string>();
    for (const [id, carrier] of by) if (carrier === null) dreamed.add(id);
    // A group stands for the ids its own dream still carries (a later dream may have shown some).
    const carried = groups.map((g) => g.ids.filter((id) => by.get(id) === g.dream)).filter((g) => g.length > 0);
    return { dreamed, carried, firstDay };
  }

  /**
   * REPLAY PRIORITY = VALUE × FRAGILITY (2026-10-11, Group 3 part C; review 09
   * C3; was additive, 2026-09-28). Sleep favours memories tagged as mattering
   * and weakly held, mostly recent, on a fixed nightly budget: value is what
   * it was tagged with (its salience on the curve, how strongly it is felt,
   * whether it is coming up or on my mind); fragility is how far below whole
   * it will stand by the next night on its own curve (`1 − strength(d + 1)`) —
   * high for the weakly held and for a valuable memory fading toward the edge
   * of reach, low for the strong. Not newest first, and no age term: the
   * curve is the clock (`replayPriorityOf`).
   */
  private replayPriority(id: string, day: number, mind: ReadonlySet<string>): number {
    const row = this.store.row(id);
    if (row === undefined) return 0;
    return replayPriorityOf(rowToPhysics(row), day, { dated: row.event_date !== null, onMind: mind.has(id) });
  }

  /**
   * A memory's words as the dream may see them — its whole text (title, then
   * body, on one line) and its line — or null when it is not a dream's to see
   * (unreadable, the self page, a handoff).
   */
  private view(id: string): { row: MemoryRow; whole: string; line: string } | null {
    const row = this.shown.row(id);
    if (row === undefined) return null;
    let doc: ProseDoc;
    try {
      doc = this.shown.readProse(id);
    } catch {
      return null;
    }
    if (isSelfPage(doc) || isHandoff(doc)) return null;
    const title = doc.title !== undefined && doc.title.trim().length > 0 ? doc.title.trim() : "";
    const whole = `${title.length > 0 ? `${title} — ` : ""}${doc.body}`.replace(/\s+/g, " ").trim();
    return { row, whole, line: lineOf({ title, body: doc.body }, DREAM_TUNABLES.LINE_BYTES) };
  }

  /**
   * COMPOSE TONIGHT'S BUNDLE (2026-09-28). The queue ranked by replay
   * priority; tonight's new memories taken in that order, each with its
   * nearest older neighbours, while their lines fit tonight's share — the rest
   * WAIT. Then the mixing, the look-back, what's on my mind; the journal's new
   * entries, sliced at the chapter headings; and the fitter spends tonight's
   * room: a line for everything shown, the whole text for the most important.
   */
  private compose(id: string, q: QueueRead, last: DreamRow | null, day: number, at: string, lean = false): Composed {
    const T = DREAM_TUNABLES;
    const denied = new Set(this.store.deniedIds());
    const queued = new Set(q.ids);
    const views = new Map<string, ReturnType<Dreams["view"]>>();
    const see = (mid: string): { row: MemoryRow; whole: string; line: string } | null => {
      if (!views.has(mid)) views.set(mid, denied.has(mid) ? null : this.view(mid));
      const v = views.get(mid) ?? null;
      return v !== null && this.showable(v.row) ? v : null;
    };
    const lineCost = (mid: string): number => {
      const v = see(mid);
      return v === null ? 0 : FIT_OVERHEAD + wireChars(v.whole.length <= v.line.length ? v.whole : v.line);
    };
    const role = new Map<string, DreamRole>();

    // WHAT'S ON MY MIND first: it lifts a queued memory's priority. A slot
    // proposal whose newer (or older) memory is gone is withdrawn first, its
    // cut put back: nobody could answer it (review of #420).
    releaseOrphanSlots(this.store, day);
    const mindRead = mindRanked(this.store, {
      today: at,
      day,
      showable: (row) => !denied.has(row.id) && this.showable(row),
      ...(this.ctx.closed === undefined ? {} : { closed: this.ctx.closed() }),
      slots: true,
    });
    const mindAll = mindRead.items;
    const mindIds = new Set(mindAll.flatMap((m) => m.ids));
    // THE DAY SINCE THE LAST DREAM (part E): what it used, rated and drew on.
    const dayRead = this.dayRead(last, day);

    // TONIGHT'S NEW, by replay priority, while their lines (and their
    // neighbours') fit the share; the rest wait.
    // A FOLD THE LAST NIGHT COULD NOT MAKE comes first, its carried parts
    // together (Group 3 part C), so the fold has all its parts in front of it;
    // then the queue by value × fragility.
    // The day's marks LIFT a queued memory's priority (part E, `DAY_LIFT`).
    const lift = (mid: string): number => {
      const m = dayRead.marks.get(mid);
      return m === undefined ? 1 : 1 + T.DAY_LIFT[m];
    };
    const scored = q.ids.filter((mid) => see(mid) !== null).map((mid) => ({ id: mid, p: this.replayPriority(mid, day, mindIds) * lift(mid) }));
    const groupOf = new Map<string, number>();
    q.carried.forEach((g, i) => {
      for (const mid of g) if (!groupOf.has(mid)) groupOf.set(mid, i);
    });
    const ranked = scored.sort((a, b) => {
      const ga = groupOf.get(a.id) ?? Number.POSITIVE_INFINITY;
      const gb = groupOf.get(b.id) ?? Number.POSITIVE_INFINITY;
      return ga !== gb ? (ga < gb ? -1 : 1) : b.p - a.p || (a.id < b.id ? -1 : 1);
    });
    const carriedN = ranked.filter((r) => groupOf.has(r.id)).length;
    const priority = new Map(ranked.map((r) => [r.id, r.p]));
    const freshRoom = T.NIGHT_CHARS * T.FRESH_SHARE;
    let freshUsed = 0;
    // The fresh LIST rides in part 1 whatever the parts (it names the night's
    // structure), so it is bounded by what it costs on the wire, too: its
    // JSON, escaped twice — or, lean (2026-10-23), a line of short ids
    // (`m14 ← m3 m7`, about five characters an id), escaped once.
    let listUsed = 0;
    const listCost = (neighbours: readonly string[], fid: string): number => (lean ? 8 + 6 * neighbours.length : 2 * JSON.stringify({ id: fid, neighbours }).length);
    const freshOut: { id: string; neighbours: string[] }[] = [];
    const loose: string[] = [];
    // One reader for the whole night: stored neighbours, and the embedding
    // table read at most once for any that have none (Lane 0, scale C1).
    const neighbourOf = this.store.neighbourReader();
    for (const { id: fid } of ranked) {
      const own = lineCost(fid);
      if (freshOut.length > 0 && freshUsed + own > freshRoom) continue;
      // THE LIST'S ROOM, BEFORE THE NEIGHBOURS ARE LOOKED UP (Lane 0, scale
      // C1): an entry with no neighbours is the least a fresh line costs the
      // list; when even that does not fit, the full check below would refuse
      // it too — so it waits without paying a neighbour read first.
      if (freshOut.length > 0 && listUsed + listCost([], fid) > T.FRESH_LIST_CHARS) continue;
      const self = (see(fid) as { row: MemoryRow }).row;
      const neighbours: string[] = [];
      const near: string[] = [];
      for (const [rank, nid] of this.near(fid, T.MIXING_TO_RANK, neighbourOf).entries()) {
        if (nid === fid || queued.has(nid)) continue;
        const nv = see(nid);
        if (nv === null || nv.row.birth_day > self.birth_day) continue;
        if (rank >= T.MIXING_FROM_RANK) {
          near.push(nid);
          continue;
        }
        if (neighbours.length < T.NEIGHBOURS) neighbours.push(nid);
      }
      const cost = own + neighbours.filter((n) => !role.has(n)).reduce((sum, n) => sum + lineCost(n), 0);
      const listed = listCost(neighbours, fid);
      if (freshOut.length > 0 && (freshUsed + cost > freshRoom || listUsed + listed > T.FRESH_LIST_CHARS)) continue;
      freshUsed += cost;
      listUsed += listed;
      role.set(fid, "new");
      for (const n of neighbours) if (!role.has(n)) role.set(n, "neighbour");
      loose.push(...near);
      freshOut.push({ id: fid, neighbours });
    }
    // REM MIXING: a few loosely related older memories, picked at random from
    // the loose band of the new memories' neighbourhoods.
    const rng = seeded(id);
    const mixing: string[] = [];
    const pool = [...new Set(loose)].filter((x) => !role.has(x));
    while (mixing.length < T.MIXING && pool.length > 0) {
      const [pick] = pool.splice(Math.floor(rng() * pool.length), 1);
      if (pick !== undefined && see(pick) !== null) {
        mixing.push(pick);
        role.set(pick, "mixing");
      }
    }
    // THE LOOK-BACK: the strongest-feeling memories from about a week ago
    // (not ones still waiting in the queue: they come as new).
    const lookback: string[] = [];
    const lo = day - T.LOOKBACK_DAYS - T.LOOKBACK_SPREAD;
    const hi = day - T.LOOKBACK_DAYS + T.LOOKBACK_SPREAD;
    const felt: { id: string; felt: number }[] = [];
    for (const mid of this.store.list({ type: "memory", archived: false })) {
      if (queued.has(mid) || denied.has(mid)) continue;
      const row = this.shown.row(mid);
      if (row === undefined || row.birth_day < lo || row.birth_day > hi || !this.showable(row)) continue;
      const f = emotionalIntensity(this.store.physicsOf(mid));
      if (f > 0) felt.push({ id: mid, felt: f });
    }
    felt.sort((a, b) => b.felt - a.felt || (a.id < b.id ? -1 : 1));
    for (const f of felt) {
      if (lookback.length >= T.LOOKBACK_COUNT) break;
      if (role.has(f.id) && role.get(f.id) !== "neighbour") continue;
      if (see(f.id) === null) continue;
      lookback.push(f.id);
      if (!role.has(f.id)) role.set(f.id, "lookback");
    }
    // THE DAY'S REPLAY (2026-10-19, part E): what the day used, rated useful
    // or drew on, strongest mark first. A memory already dreamed is not in
    // the queue, so it joins as `today` (over a neighbour's or a mixing role,
    // whose low fit priority would drop the day's strongest first; a look-back
    // one keeps its own). One that is new tonight is listed and
    // stays `new`. A QUEUED one that is not tonight's new is left out: shown
    // here, it would leave the queue as if dreamed — the lift already ranked
    // it, and it waits.
    const today: { id: string; mark: Exclude<DayMark, "shown"> }[] = [];
    const marked = [...dayRead.marks]
      .filter((e): e is [string, Exclude<DayMark, "shown">] => e[1] !== "shown")
      .sort((a, b) => (strongerMark(a[1], b[1]) ? -1 : strongerMark(b[1], a[1]) ? 1 : a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    for (const [mid, m] of marked) {
      if (today.length >= T.TODAY_COUNT) break;
      if (denied.has(mid) || see(mid) === null) continue;
      const r = role.get(mid);
      if (queued.has(mid) && r !== "new") continue;
      today.push({ id: mid, mark: m });
      if (r === undefined || r === "neighbour" || r === "mixing") role.set(mid, "today");
    }
    const todayMark = new Map(today.map((t) => [t.id, t.mark]));
    // WHAT'S ON MY MIND: open things, not new. Their memories join the shown
    // set (a dream may link or feel them), never the fresh list.
    // A QUEUED memory that is not tonight's new is left off my mind tonight:
    // shown here, it would leave the queue as if it had been dreamed as new.
    // It waits, counted in the queue.
    const mindKept = mindAll.filter((item) => item.ids.every((mid) => see(mid) !== null && (!queued.has(mid) || role.get(mid) === "new")));
    for (const item of mindKept) for (const mid of item.ids) if (!role.has(mid)) role.set(mid, "on-mind");

    // THE JOURNAL: the new entries of every episode written since the last dream.
    const chaptersFit = this.chaptersSince(last, day, T.NIGHT_CHARS * T.CHAPTER_SHARE, lean);

    // TONIGHT'S ROOM for the memories' words: what the journal, the page and
    // the wake left.
    const page = this.ctx.page();
    // THE PUBLISHED WAKE was composed for no reader: on a night it names a row
    // of a closed folder (`dream/slices.ts`), the dream goes without it.
    const published = this.ctx.wake();
    const closed = this.ctx.closed?.() ?? NOTHING_CLOSED;
    const wake = published !== null && namesClosed(this.store, published, closed) ? null : published;
    // Kept by what they cost on the wire (a page in another script costs more
    // per character); their whole lengths are said, and the self_page tool
    // reads the page whole.
    const selfPage = page === null ? null : clipWire(page, T.PAGE_CHARS);
    const wakeText = wake === null ? null : clipWire(wake, T.WAKE_CHARS);
    const fixedSpent = chaptersFit.used + wireChars(selfPage ?? "") + wireChars(wakeText ?? "") + FURNITURE;
    const base: Record<DreamRole, number> = { new: 4, today: T.TODAY_FIT, "on-mind": 3, lookback: 2, neighbour: 1, mixing: 0.5 };
    // Within `today`, the stronger mark first: reward, then used, then useful.
    const markWithin: Record<Exclude<DayMark, "shown">, number> = { reward: 1, used: 2 / 3, useful: 1 / 3 };
    const cands: FitCandidate[] = [];
    for (const [mid, r] of role) {
      const v = see(mid);
      if (v === null) continue;
      const tm = todayMark.get(mid);
      const within = r === "new" ? (priority.get(mid) ?? 0) : r === "today" && tm !== undefined ? markWithin[tm] : emotionalIntensity(this.store.physicsOf(mid));
      cands.push({ id: mid, priority: base[r] * 10 + within, line: v.line, whole: v.whole });
    }
    // A ROOM THAT SCALES WITH THE DAY (2026-10-23): a base and a share per
    // memory in the queue, never more than the full room — and never less
    // than every candidate's line, so what the full room would show is shown.
    const fullRoom = Math.max(0, T.NIGHT_CHARS - fixedSpent);
    const dayRoom = Math.max(0, Math.min(T.NIGHT_CHARS, T.NIGHT_ROOM_BASE + T.NIGHT_ROOM_PER_NEW * ranked.length) - fixedSpent);
    const linesCost = cands.reduce((n, c) => n + lineCost(c.id), 0);
    const room = Math.min(fullRoom, Math.max(dayRoom, linesCost));
    const fitted = fit(cands, { room, excerptChars: T.DETAIL_CHARS, least: "line" });
    const left = new Set(fitted.waiting);
    const memories: Record<string, DreamItem> = {};
    for (const p of fitted.placed) {
      const v = see(p.id) as { row: MemoryRow };
      memories[p.id] = this.item(v.row, day, role.get(p.id) ?? "neighbour", p);
    }
    const fresh = freshOut.filter((f) => !left.has(f.id)).map((f) => ({ id: f.id, neighbours: f.neighbours.filter((n) => !left.has(n)) }));
    const tonight = fresh.length;
    // HOW FAR DOWN THE QUEUE TONIGHT REACHED (F1, 2026-10-30): the priority of
    // the last memory taken, in the order they were taken (a carried fold's
    // parts go first, so with one in the queue this need not be the lowest).
    const lastTaken = fresh[fresh.length - 1];
    const freshCutP = lastTaken === undefined ? null : round(priority.get(lastTaken.id) ?? 0);
    const notShown = [...left].filter((mid) => role.get(mid) !== "new").length + chaptersFit.notShown;

    const owner = ownerNames(this.store);
    const aboutHim = Object.keys(memories).filter((mid) => {
      const row = this.shown.row(mid);
      return row !== undefined && (row.about === "owner" || namesOwner(this.store, row, owner));
    });
    const offeredMem = offeredOf(fitted.placed);
    const shownAs = {
      whole: fitted.report.whole + chaptersFit.report.whole,
      excerpt: fitted.report.excerpt + chaptersFit.report.excerpt,
      line: fitted.report.lined + chaptersFit.report.lined,
      notShown,
    };
    const queueSize = ranked.length;
    const bundle: DreamBundle = {
      dream: id,
      date: at,
      livedDay: day,
      lastDreamed: last === null ? null : (last.date ?? null),
      limits: { ...T.LIMITS, fold: T.FOLDS },
      selfPage,
      selfPageChars: page === null ? null : page.length,
      wake: wakeText,
      wakeChars: wake === null ? null : wake.length,
      owner: { names: owner, memories: aboutHim },
      chapters: chaptersFit.chapters,
      memories,
      fresh,
      mixing: mixing.filter((m) => !left.has(m)),
      lookback: lookback.filter((m) => !left.has(m)),
      today: today.filter((t) => !left.has(t.id)),
      todayPairs: pairsAmong(dayRead.together, (x) => role.has(x) && !left.has(x), (x) => todayMark.has(x)),
      onMind: mindKept.filter((item) => item.ids.every((mid) => !left.has(mid))),
      ...(mindRead.more > 0 ? { onMindMore: mindRead.more } : {}),
      ...((mindRead.slotsMore ?? 0) > 0 ? { toConfirmMore: mindRead.slotsMore } : {}),
      queue: {
        new: queueSize,
        tonight,
        waiting: queueSize - tonight,
        agedOut: q.faded,
        ...(carriedN > 0 ? { carried: carriedN } : {}),
      },
      shownAs,
      // The page split (2026-10-23): the dream's child is not given the page
      // tool, so the bundle does not point it there.
      lookup: SELF_TUNABLES.PAGE_SPLIT ? DREAM_LOOKUP_SPLIT : DREAM_LOOKUP,
      parts: null,
    };
    noteMindShown(this.store, bundle.onMind, day);
    return {
      bundle,
      shown: fitted.placed.map((p) => p.id),
      offered: {
        whole: [...offeredMem.whole, ...chaptersFit.offered.whole],
        excerpt: [...offeredMem.excerpt, ...chaptersFit.offered.excerpt],
        line: [...offeredMem.line, ...chaptersFit.offered.line],
        id: [...offeredMem.id, ...chaptersFit.offered.id],
      },
      roles: Object.fromEntries(fitted.placed.map((p) => [p.id, role.get(p.id) ?? "neighbour"])),
      entryIndex: chaptersFit.entryIndex,
      reads: chaptersFit.reads,
      unread: chaptersFit.unread,
      lineCap: chaptersFit.summaryBytes,
      freshCutP,
      freshMarked: fresh.filter((f) => dayRead.marks.has(f.id)).length,
    };
  }

  /**
   * THE DAY SINCE THE LAST DREAM (2026-10-19, part E): from the last dream's
   * start (its lived day bounds the read), or the lived day before today on a
   * store that never dreamed. Never throws (`day.ts#readDay`).
   */
  private dayRead(last: DreamRow | null, day: number): DayRead {
    return readDay(this.store, last === null ? { sinceDay: day - 1, sinceAt: 0 } : { sinceDay: Math.min(last.day, day), sinceAt: last.started_at });
  }

  /**
   * THE JOURNAL SINCE THE LAST DREAM, AS SLICES (2026-09-28; audit note A:
   * the old cut re-sent each grown episode from chapter 1 and dropped exactly
   * its new chapters). Every episode written or extended since, its entries
   * cut at the chapter headings; the entries a dream already saw — headed
   * with a lived day before the last dream's — are counted, not re-sent (an
   * entry of the last dream's own day may be new, so it is sent). A line for
   * every new entry; the whole of the most important, in `room`.
   */
  private chaptersSince(last: DreamRow | null, day: number, room: number, summaries = false): EpisodesFit {
    const T = DREAM_TUNABLES;
    const owner = ownerNames(this.store);
    // HOW FAR THE LAST DREAM READ each episode, when its index says (exact);
    // otherwise the headings' lived days (an entry of the last dream's own
    // day may be new, so it is sent — over-shown, never dropped).
    const prev = readIndex(this.store, "dream");
    const extent = last !== null && prev !== null && prev.ref === last.id ? (prev.entries ?? {}) : {};
    const unread = last !== null && prev !== null && prev.ref === last.id ? (prev.unread ?? {}) : {};
    const episodes: EpisodeInView[] = [];
    const closed = this.ctx.closed?.();
    for (const eid of this.store.list({ type: "episode", archived: false })) {
      if (closed?.has(eid) === true) continue;
      const row = this.shown.row(eid);
      if (row === undefined) continue;
      const at = row.updated_at ?? row.created_at ?? 0;
      // `>=`: an episode written in the same millisecond the last dream began is read again (its index says how far).
      const since = last === null ? row.birth_day >= day - T.FIRST_DREAM_DAYS : at >= last.started_at;
      const read = extent[eid];
      // AN EPISODE THE LAST DREAM DID NOT FINISH (review of build B): its
      // index says it read less than the episode holds. What the room did not
      // take last night comes tonight, whether or not the episode grew.
      const left = unread[eid] ?? [];
      if (!since && read === undefined) continue;
      const entries = chapterEntries(row.body);
      if (!since && (read ?? 0) >= entries.length && left.length === 0) continue;
      const fresh: ChapterEntry[] = [];
      let earlier = 0;
      // A reader host's chapter is not my journal (option B): never fresh for a dream.
      const readers = readerChapters(row.meta);
      for (const e of entries) {
        if (e.chapter !== null && readers.has(e.chapter)) continue;
        const old =
          read !== undefined
            ? e.index < read && !left.includes(e.index)
            : last === null
              ? e.day !== null && e.day < day - T.FIRST_DREAM_DAYS
              : e.day !== null && e.day < last.day;
        if (old) earlier += 1;
        else fresh.push(e);
      }
      if (fresh.length > 0) episodes.push({ row, at, fresh, earlier });
    }
    // A CHAPTER'S LINE IS ITS SUMMARY when the session wrote one (2026-10-15).
    // LEAN (2026-10-23): each entry by its summary, its address a lookup away.
    return fitEpisodes(summarized(this.store, episodes), { room, owner, day, lineBytes: T.LINE_BYTES, entryChars: T.ENTRY_CHARS, reads: extent, unread, ...(summaries ? { summaries: true } : {}) });
  }

  /**
   * Nearest memories to `id`, by the static embedder's vectors, else lexically.
   * The vector arm keeps the shape it had when it was a scan of `limit + 1`
   * that found `id` itself first: `id` at rank 0, its neighbours after, so the
   * caller's ranks (`MIXING_FROM_RANK`) mean what they meant.
   */
  private near(id: string, limit: number, neighbourOf: (id: string, limit: number) => string[] | null): string[] {
    const stored = neighbourOf(id, limit);
    if (stored !== null) return [id, ...stored];
    // No vector (embedder off, or not yet embedded): the rarest words of its
    // title and first line, through the token index.
    let doc: ProseDoc;
    try {
      doc = this.shown.readProse(id);
    } catch {
      return [];
    }
    const words = `${doc.title ?? ""} ${firstLine(doc.body)}`
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length >= 5)
      .slice(0, 6);
    const scores = new Map<string, number>();
    for (const w of words) for (const h of this.store.search(w, limit)) scores.set(h.id, (scores.get(h.id) ?? 0) + h.score);
    return [...scores].sort((a, b) => b[1] - a[1]).map(([mid]) => mid).slice(0, limit);
  }

  /** One memory as the dream is shown it, at the fidelity its fit gave it. */
  private item(row: MemoryRow, day: number, why: DreamRole, placed: Pick<Placed, "fidelity" | "text" | "chars">): DreamItem {
    const p = this.store.physicsOf(row.id);
    let feeling: string | null = null;
    try {
      const top = [...this.shown.feelingsFor(row.id)].sort((a, b) => b.strength - a.strength)[0];
      if (top !== undefined) feeling = top.emotion === "other" && top.other_word !== null ? top.other_word : top.emotion;
    } catch {
      feeling = null;
    }
    // SETTLED OVER (2026-10-11): marked, not left out — the dream may still
    // link or feel it, and the mark keeps it from gisting the old rule as now.
    const mark = earlierMarkOf(this.store, row.id);
    const reader = readerWrittenLine(row);
    return {
      id: row.id,
      ...(mark === null ? {} : { standing: mark }),
      ...(reader === null ? {} : { reader }),
      ...(theySaid(row) === null ? {} : { saidBy: THEY_SAID }),
      kind: row.kind,
      why,
      fidelity: placed.fidelity === "id" ? "line" : placed.fidelity,
      text: placed.text,
      chars: placed.chars,
      felt: round(emotionalIntensity(p)),
      feeling,
      about: row.about,
      strength: round(strength(p, day)),
      day: row.birth_day,
      learned: row.learned_on,
      ...(livedOn(row) === row.learned_on ? {} : { lived: livedOn(row) }),
      core: row.promoted_identity === 1,
    };
  }

  /**
   * THE FIRST PART, and the keys of the rest (2026-09-28). Whole when the
   * begin result — measured as the MCP server sends it (`dreamResultChars`) —
   * fits `RESULT_CHARS`; otherwise the memories (most important first) and
   * the journal's entries go on in order as far as the room allows, and the
   * rest `PART_CHARS` a part through phase `part`. The result says how many.
   */
  private pack(id: string, session: string, c: Composed, lead: string, aliases: AliasMap | null = null): { bundle: DreamBundle; later: string[][] } {
    const T = DREAM_TUNABLES;
    const whole = c.bundle;
    // WHOLE WITH ITS MARGIN TOO (2026-10-02): `how` and the other fields ride
    // beside the bundle whether it comes in parts or not.
    if (dreamResultChars(renderDream(id, whole, lead, aliases), session, id) + PACK_MARGIN <= T.RESULT_CHARS) return { bundle: whole, later: [] };
    // A piece's cost as it leaves: its JSON escaped once more inside the
    // string — or, lean (2026-10-23), its line escaped once, with its newline.
    const cost = (v: unknown): number => wireChars(JSON.stringify(JSON.stringify(v)));
    const year = whole.date.slice(0, 4);
    // Its quotes' two characters stand for its newline's escaped two.
    const leanCost = (line: string): number => wireChars(JSON.stringify(line));
    const pieces: { key: string; size: number }[] =
      aliases === null
        ? [
            ...Object.entries(whole.memories).map(([k, v]) => ({ key: `m:${k}`, size: cost({ [k]: v }) })),
            ...whole.chapters.flatMap((ch) =>
              ch.entries.map((e, i) => ({ key: `e:${ch.id}:${String(i)}`, size: cost(e) + cost({ id: ch.id, title: ch.title }) })),
            ),
          ]
        : [
            ...Object.entries(whole.memories).map(([k, v]) => ({ key: `m:${k}`, size: leanCost(leanDreamItem(v, aliases, year)) })),
            ...whole.chapters.flatMap((ch) =>
              ch.entries.map((e, i) => ({ key: `e:${ch.id}:${String(i)}`, size: leanCost(leanEntry(e, ch.id, aliases)) + leanCost(leanChapterHead(ch, aliases)) })),
            ),
          ];
    const note = { part: 1, of: 99, next: "x".repeat(480) };
    const measure = (b: DreamBundle): number => dreamResultChars(renderDream(id, { ...b, memories: {}, chapters: [], parts: note }, lead, aliases), session, id) + PACK_MARGIN;
    // PART 1'S OWN FURNITURE OVER THE CAP (review of build B): the wake goes
    // first (it is the page plus lanes), then the page (the self_page tool
    // reads it whole), then what's on my mind (counted in onMindMore) — each
    // left out with its length said, never cut silently.
    //
    // THE LINE MOVED WITH THE CEILING (2026-10-02, review of #315). It was
    // `RESULT_CHARS - PART_CHARS / 4`: 40,500 of furniture at 54,000, and 30,000
    // at 40,000 — which would drop the wake and the page on a busy night that
    // used to keep them. The wake and the page cannot be fetched in a later
    // part, and memories can, so the furniture now keeps all but
    // `FIRST_PART_MIN_ROOM` of part 1 (36,000), and the memories move on.
    let base: DreamBundle = whole;
    const furnitureLine = T.RESULT_CHARS - FIRST_PART_MIN_ROOM;
    if (measure(base) > furnitureLine) base = { ...base, wake: null };
    if (measure(base) > furnitureLine) base = { ...base, selfPage: null };
    if (measure(base) > furnitureLine) base = { ...base, onMind: [], onMindMore: (base.onMindMore ?? 0) + base.onMind.length };
    const fixed = measure(base);
    const groups = packParts(pieces, Math.max(0, T.RESULT_CHARS - fixed), Math.max(0, T.PART_CHARS - PART_FURNITURE));
    if (groups.length === 1) return { bundle: base, later: [] };
    const first = new Set((groups[0] ?? []).map((p) => p.key));
    // A later part's keys carry what the part needs to compose it again: a
    // memory's role, an entry's episode and its place among the episode's
    // entries.
    const later = groups.slice(1).map((ps) =>
      ps.map((p) => {
        if (p.key.startsWith("m:")) return `m:${c.roles[p.key.slice(2)] ?? "neighbour"}:${p.key.slice(2)}`;
        const [, eid, i] = p.key.split(":") as [string, string, string];
        return `e:${eid}:${String(c.entryIndex[`${eid}:${i}`] ?? Number(i))}`;
      }),
    );
    const of = groups.length;
    const bundle: DreamBundle = {
      ...base,
      memories: Object.fromEntries(Object.entries(whole.memories).filter(([k]) => first.has(`m:${k}`))),
      chapters: whole.chapters
        .map((ch) => ({ ...ch, entries: ch.entries.filter((_, i) => first.has(`e:${ch.id}:${String(i)}`)) }))
        .filter((ch) => ch.entries.length > 0),
      parts: {
        part: 1,
        of,
        next:
          `This bundle is too long for one result, so it comes in ${String(of)} parts; this is part 1. ` +
          `Some memories named in the lists above and some journal entries are in the later parts. ` +
          `Before you change anything, call the dream tool with phase "part", dream: ${id}, session: ${session}, part: 2${of > 2 ? `, then each part up to ${String(of)}` : ""}.`,
      },
    };
    return { bundle, later };
  }

  /**
   * ONE LATER PART OF THE BUNDLE (2026-09-28), for a dream whose begin said it
   * came in parts: its memories and journal entries, each as it reads now, at
   * the fidelity the fit gave it. One gone since begin is said to be gone.
   */
  part(input: { dream: string; session?: string; part: number }):
    | { ok: true; part: number; of: number; text: string }
    | { ok: false; reason: DreamRefusal; detail?: string } {
    const open = this.openFor(input.dream, input.session);
    if (!open.ok) return open;
    const index = readIndex(this.store, "dream");
    const later = index !== null && index.ref === input.dream ? (index.parts ?? []) : [];
    const of = later.length + 1;
    const keys = Number.isInteger(input.part) && input.part >= 2 ? later[input.part - 2] : undefined;
    if (keys === undefined) {
      return {
        ok: false,
        reason: "no-such-part",
        detail: later.length === 0 ? "The bundle came whole in begin; there are no more parts." : `part is 2 to ${String(of)} (part 1 was begin's result).`,
      };
    }
    const offered = index as NonNullable<typeof index>;
    // The shape `begin` sent (2026-10-23): lean, with its own short ids, when its index keeps them.
    const aliases = offered.aliases === undefined ? null : new AliasMap(offered.aliases);
    const fidelity = (key: string): Exclude<Fidelity, "id"> => {
      if (offered.offered.excerpt.includes(key)) return "excerpt";
      if (offered.offered.line.includes(key)) return "line";
      return "whole";
    };
    const day = this.store.livedDay();
    const denied = new Set(this.store.deniedIds());
    const gone = "(gone since you began: archived, merged or made private)";
    const memories: Record<string, DreamItem | string> = {};
    const chapters = new Map<string, { id: string; title: string | null; entries: DreamEntry[] }>();
    for (const key of keys) {
      if (key.startsWith("m:")) {
        const [, why, mid] = key.split(":") as [string, DreamRole, string];
        const v = denied.has(mid) ? null : this.view(mid);
        if (v === null || !this.showable(v.row)) {
          memories[mid] = gone;
          continue;
        }
        const f = fidelity(mid);
        // Bounded whatever its fidelity (review of build B): a memory revised
        // longer since begin still reads within DETAIL_CHARS here.
        const text = f === "line" ? v.line : clipWire(v.whole, DREAM_TUNABLES.DETAIL_CHARS);
        memories[mid] = this.item(v.row, day, why, { fidelity: f === "line" ? "line" : text === v.whole ? "whole" : "excerpt", text, chars: v.whole.length });
        continue;
      }
      const [, eid, at] = key.split(":") as [string, string, string];
      const row = this.ctx.closed?.().has(eid) === true ? undefined : this.shown.row(eid);
      const ch = chapters.get(eid) ?? { id: eid, title: row?.title ?? null, entries: [] };
      chapters.set(eid, ch);
      const raw = row === undefined ? undefined : chapterEntries(row.body)[Number(at)];
      if (raw === undefined) {
        ch.entries.push({ chapter: null, day: null, fidelity: "line", text: gone, chars: 0 });
        continue;
      }
      // The line `begin` fitted: the chapter's summary when it has one.
      const entry = withSummaries([raw], chapterSummaries(this.store, [eid]).get(eid), offered.at)[0] ?? raw;
      const f = fidelity(entryKey(eid, entry.index));
      // At the length the fit measured (an index from before 2026-10-15 has none: an ordinary line).
      const line = (): string => entryLine(entry, DREAM_TUNABLES.LINE_BYTES, offered.lineCap ?? DREAM_TUNABLES.LINE_BYTES);
      if (aliases !== null) {
        // LEAN (2026-10-23): by its summary, as `begin` fitted it — an
        // excerpt is the summary, a line its line; whole only when entire.
        const text = f === "line" ? line() : f === "excerpt" ? clipWire(entrySummary(entry), DREAM_TUNABLES.ENTRY_CHARS) : clipWire(entry.text, DREAM_TUNABLES.ENTRY_CHARS);
        const shown = shownEntry(entry, { fidelity: f === "whole" && text === entry.text ? "whole" : f === "line" ? "line" : "excerpt", text, chars: entry.text.length });
        ch.entries.push(shown.fidelity !== "whole" && entry.summaryId !== undefined ? { ...shown, summaryId: entry.summaryId } : shown);
        continue;
      }
      const text = f === "line" ? line() : clipWire(entry.text, DREAM_TUNABLES.ENTRY_CHARS);
      ch.entries.push(shownEntry(entry, { fidelity: f === "line" ? "line" : text === entry.text ? "whole" : "excerpt", text, chars: entry.text.length }));
    }
    const opener = `${dreamOpener(input.dream)} part ${String(input.part)} of ${String(of)} of the dream bundle — memories to dream over, not events that happened now.`;
    if (aliases !== null) {
      const year = (open.dream.date ?? this.ctx.today()).slice(0, 4);
      return { ok: true, part: input.part, of, text: [opener, ...leanDreamBody(memories, [...chapters.values()], aliases, year)].join("\n") };
    }
    const body = { dream: input.dream, part: input.part, of, memories, chapters: [...chapters.values()] };
    const text = `${opener}\n${JSON.stringify(body)}`;
    return { ok: true, part: input.part, of, text };
  }

  /** A dream this session may still write to. */
  private openFor(id: string, session: string | undefined): { ok: true; dream: DreamRow } | { ok: false; reason: DreamRefusal } {
    if (this.ctx.observer) return { ok: false, reason: "observer" };
    const dream = this.store.dream(id);
    if (dream === undefined) return { ok: false, reason: "unknown-dream" };
    if (session !== undefined && dream.session !== null && dream.session !== session) return { ok: false, reason: "not-this-session" };
    if (dream.state !== "begun") return { ok: false, reason: "dream-closed" };
    // A dream left open (never journaled) is closed by the next one that
    // begins: otherwise an old id would stay writable for ever, with limits
    // and a shown set of its own. (Adversarial review of #251.)
    const newest = this.lastDream();
    if (newest !== null && newest.id !== dream.id) return { ok: false, reason: "dream-closed" };
    return { ok: true, dream };
  }

  /**
   * THE IDS A FOLD OR MERGE KEEPS (FI1, 2026-10-30): what its sources' texts
   * name and its own words don't, each as the memory that holds now. Not a
   * source or a source's head (those are linked as earlier versions already),
   * not removed, archived or anything recall couldn't show, and never closed to
   * the night: a named id must not carry a closed folder's memory across. Below
   * reach still counts: it can rise. At most `SEE_ALSO_NAMES_READ` named in all,
   * the words' own first, since recall reads no further; the dream's source
   * order, first mention first. Reads only. Never throws: the memory stands
   * without them.
   */
  private namesToKeep(sources: readonly MemoryRow[], text: string, title: string | undefined, day: number): KeptNames {
    try {
      const own = new Set(sources.flatMap((r) => [r.id, headOf(this.store, r.id) ?? r.id]));
      const said = namedIds(`${title ?? ""}\n${text}`);
      const saidNow = new Set(said.map((n) => headOf(this.store, n) ?? n));
      const closed = this.ctx.closed?.() ?? NOTHING_CLOSED;
      const denied = new Set(this.store.deniedIds());
      const found: string[] = [];
      for (const r of sources) {
        for (const named of namedIds(`${r.title ?? ""}\n${r.body}`)) {
          const id = headOf(this.store, named) ?? named;
          if (own.has(id) || own.has(named) || saidNow.has(id) || found.includes(id) || closed.has(id)) continue;
          const row = recallableRow(this.store, id, { denied, ambient: false, day });
          if (row === undefined || typeof row === "string") continue;
          found.push(id);
        }
      }
      const room = Math.max(0, SEE_ALSO_NAMES_READ - said.length);
      return { kept: found.slice(0, room), past: Math.max(0, found.length - room) };
    } catch {
      return NO_NAMES;
    }
  }

  /**
   * The dream's words through the credential battery; never empty unless
   * allowed. Longer than `max` is kept to `max` and SAID (`cut`), never cut
   * without a word (2026-09-28).
   */
  private words(
    text: string | undefined,
    dream: DreamRow,
    allowEmpty = false,
    max: number = DREAM_TUNABLES.MAX_TEXT_CHARS,
  ): { ok: true; text: string; cut: boolean } | { ok: false; reason: string; detail: string } {
    const raw = (text ?? "").trim();
    if (raw.length === 0) return allowEmpty ? { ok: true, text: "", cut: false } : { ok: false, reason: "empty-text", detail: "It was empty." };
    if (carriesDreamMark(raw)) return { ok: false, reason: "dream-mark-in-text", detail: `It carries the dream's mark (${DREAM_MARK}…); take it out.` };
    // Scanned whole, then cut (`redactedTo`).
    const verdict = this.ctx.gate(raw, dream.session ?? dream.id);
    if (!verdict.ok) return { ok: false, reason: `gate:${verdict.reason}`, detail: `The credential scan refused it (${verdict.reason}).` };
    // Only a text sent past `max` is cut: one a mark made longer is kept whole.
    const cut = raw.length > max && verdict.text.length > max;
    return { ok: true, text: cut ? redactedTo(verdict.text, max) : verdict.text, cut };
  }

  /** Why these ids cannot be changed by this dream, in words. */
  /** The one door's links seam (`reconsolidation.ts#supersede`): this dream's retarget when it has one. */
  private doorOpts(): { retarget?: (oldId: string, newId: string, day: number) => void } {
    const r = this.ctx.retarget;
    return r === undefined ? {} : { retarget: r };
  }

  private notLive(ids: readonly (string | null | undefined)[], shown: ReadonlySet<string>): string {
    const parts = ids
      .filter((id): id is string | undefined => id !== null)
      .map((id) => (id === undefined || id.length === 0 ? "an id is missing" : shown.has(id) ? `${id} is gone since the bundle (archived, merged or made private)` : `${id} was not in the bundle`));
    return `${parts.join("; ")}. Use only ids the bundle showed you.`;
  }

  /**
   * A dream's feeling-now, as it will be stored. The WHOLE sent emotion
   * crosses the credential battery and the mark check first (review of #268:
   * a key in `emotion` went around the scan), then a phrase in it is split —
   * `emotion` is one word, `carried_by` the nuance — and the tail crosses the
   * scan with the rest of carried_by. Strength is capped at the memory's
   * peak. Nothing is written here.
   */
  private feelingNow(
    dream: DreamRow,
    row: MemoryRow,
    change: DreamChange,
  ): { ok: true; input: FeelingInput; notes: string[]; capped: boolean; peak: number } | { ok: false; reason: string; detail: string } {
    // How it feels NOW can be as strong as it ever was, never stronger: a
    // dream records softening; it cannot manufacture a feeling that would
    // raise the memory or open the core's fast lane.
    // Capped at how strongly it is held NOW (MW1 review): once a later
    // feeling softened it, a dream cannot raise it back toward the old peak.
    const peak = emotionalIntensity(this.store.physicsOf(row.id));
    const sent = this.words(String(change.emotion ?? ""), dream, false, CARRIED_BY_MAX_CHARS);
    if (!sent.ok) return { ok: false, reason: sent.reason, detail: `emotion: ${sent.detail}` };
    const notes: string[] = [];
    if (sent.cut) notes.push(`emotion was kept to its first ${String(CARRIED_BY_MAX_CHARS)} characters.`);
    const split = repairEmotion(sent.text, typeof change.carried_by === "string" ? change.carried_by : "");
    const carried = this.words(split?.carriedBy ?? change.carried_by ?? "", dream, true, CARRIED_BY_MAX_CHARS);
    if (split !== null) notes.push(splitNote(split));
    if (!carried.ok) notes.push(`carried_by was not kept — ${carried.detail}`);
    else if (carried.cut) notes.push(`carried_by was kept to its first ${String(CARRIED_BY_MAX_CHARS)} characters.`);
    const core = String(change.core ?? "");
    const emotion = split?.emotion ?? sent.text;
    // A level in words (MW1) stands in for a number around the word's
    // default. Neither (MW1 review): it is held as strongly as it is now —
    // a missing strength is not a softening, and the latest recording sets
    // the weight, so the word's default would lower it unasked.
    const level = typeof change.level === "string" ? readLevelWord(change.level) : undefined;
    const given =
      change.strength === undefined || change.strength === null
        ? level !== undefined
          ? levelStrength(level, core, emotion)
          : peak
        : Number(change.strength);
    const s = Math.max(0, Math.min(given, peak));
    return {
      ok: true,
      input: {
        whose: "self",
        core,
        emotion,
        strength: s,
        carriedBy: `in a dream, ${dream.date ?? ""}${carried.ok && carried.text.length > 0 ? `: ${carried.text}` : ""}`.trim(),
      },
      notes,
      capped: s < given,
      peak,
    };
  }

  /**
   * The id of a feeling THIS dream already recorded on `memoryId` that says
   * the same thing (whose, core, emotion, word) — or null. Checked the way
   * the store will spell it (`checkFeelings`, pure); a feeling that will not
   * check is left for the store to refuse, with its reason.
   */
  private sameFeelingThisDream(dreamId: string, memoryId: string, input: FeelingInput): string | null {
    let want: ReturnType<typeof checkFeelings>["rows"][number] | undefined;
    try {
      want = checkFeelings([input]).rows[0];
    } catch {
      return null;
    }
    if (want === undefined) return null;
    const mine = new Set<string>();
    for (const c of this.store.dreamChanges(dreamId)) {
      if (c.action !== "feeling-now" || c.undone === 1 || c.ref !== memoryId) continue;
      const ids = parseDetail(c.detail)["feelings"];
      if (Array.isArray(ids)) for (const id of ids) if (typeof id === "string") mine.add(id);
    }
    if (mine.size === 0) return null;
    const hit = this.store
      .feelingsFor(memoryId)
      .find((f) => mine.has(f.id) && f.whose === want.whose && f.core === want.core && f.emotion === want.emotion && (f.other_word ?? null) === want.otherWord);
    return hit?.id ?? null;
  }

  private archiveQuietly(id: string): void {
    const row = this.store.row(id);
    if (row === undefined || row.archived === 1) return;
    try {
      this.store.archive(id, DREAM_UNDONE_REASON);
      this.putAway.push({ id, reason: DREAM_UNDONE_REASON });
    } catch {
      /* removed since */
    }
  }

  /** The owner's name as it was written on the identity core (not lower-cased). */
  private ownerName(): string | null {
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

  /** A durable row (ids and counts only), and the ring event beside it. */
  private record(name: string, ref: string | null, payload: Record<string, string | number | boolean | null>): void {
    this.emit(name, ref ?? undefined, payload);
    if (this.ctx.observer) return;
    try {
      this.store.appendEvent({ name, day: this.store.livedDay(), ref, payload });
    } catch {
      /* the log is evidence, never a reason to fail the dream */
    }
  }
}

// ── small helpers ────────────────────────────────────────────────────────────

function parseIds(json: string): string[] {
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function parseDetail(json: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(json);
    return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function edgePrior(v: unknown): { weight: number; day: number } | null {
  if (v === null || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  return typeof r["weight"] === "number" && typeof r["day"] === "number" ? { weight: r["weight"], day: r["day"] } : null;
}

function cut(text: string | null, max: number): string | null {
  if (text === null) return null;
  return text.length <= max ? text : `${text.slice(0, max)}…`;
}

/** `text` kept to `max` characters, the last one "…" — the fitter's excerpt. */
function excerpt(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, Math.max(0, max - 1))}…`;
}

// ── the bundle's bookkeeping (2026-09-28) ────────────────────────────────────

/** The queue as one read found it. */
interface QueueRead {
  readonly ids: readonly string[];
  /** A refused fold's parts carried back in, by group (oldest carry first): each a subset of `ids`. */
  readonly carried: readonly (readonly string[])[];
  /** Undreamed memories that fell below reach since the `since` dream (0 without one). */
  readonly faded: number;
  /** The read stopped at `enough`: `ids` is a floor. */
  readonly stopped: boolean;
}

/**
 * REPLAY PRIORITY, PURE (Group 3 part C, 2026-10-11): value × fragility.
 * value = salience on the curve (`curveSal`) + how strongly it is felt +
 * 0.4 when it carries a date + 0.3 when it is on my mind; fragility =
 * `1 − strength` on the next lived day. Exported for tests.
 */
export function replayPriorityOf(p: MemoryPhysics, day: number, opts: { dated: boolean; onMind: boolean }): number {
  const value = curveSal(p) + emotionalIntensity(p) + (opts.dated ? 0.4 : 0) + (opts.onMind ? 0.3 : 0);
  const fragility = Math.max(DREAM_TUNABLES.FRAGILITY_FLOOR, 1 - strength(p, day + 1));
  return value * fragility;
}

/** A composed bundle, before it is packed into parts, and what the ledger needs. */
interface Composed {
  readonly bundle: DreamBundle;
  /** Every memory id shown (in any part). */
  readonly shown: string[];
  readonly offered: { whole: string[]; excerpt: string[]; line: string[]; id: string[] };
  readonly roles: Record<string, DreamRole>;
  /** `<episode>:<position in its shown entries>` → the entry's place among all the episode's entries. */
  readonly entryIndex: Record<string, number>;
  /** How far this dream read each episode, by entry count (the next dream starts there). */
  readonly reads: Record<string, number>;
  /** Entries below that it did not take (the next dream sends them). */
  readonly unread: Record<string, number[]>;
  /** The longest a chapter's summary was as a line (2026-10-15), so `part` renders what the fit measured. */
  readonly lineCap: number;
  /** The priority of the last new memory taken (F1, `dream.begun`); null when none was. */
  readonly freshCutP: number | null;
  /** Of tonight's fresh, how many the day marked (used, rated or shown; part E). */
  readonly freshMarked: number;
}

/** A shown memory's cost beside its words (the fitter's `OVERHEAD`, which the fit uses too). */
const FIT_OVERHEAD = FIT_TUNABLES.OVERHEAD;
/** The bundle's other furniture, reserved from tonight's room: ids, lists, the queue, the limits. */
const FURNITURE = 4_000;
/** Slack for the result's other fields (phase, session, the server's `how`) beside the bundle. */
const PACK_MARGIN = 1_500;
/** The least of part 1 kept for memories before its furniture (wake, page, on my mind) gives way. CAL. */
const FIRST_PART_MIN_ROOM = 4_000;
/** A later part's own furniture: its opener, ids and `next`. */
const PART_FURNITURE = 1_500;

/**
 * THE LOOKUP, NAMED IN THE BUNDLE (2026-09-28): what a line means and how to
 * read the rest. The MCP tool's `how` adds the numbers (how many ids at once).
 */
export const DREAM_LOOKUP =
  'Every memory shown has a line at least; the most important come whole. "fidelity" says which: whole, excerpt or line; "chars" is the whole text\'s length. ' +
  "Read any you have only in part with the recall tool, ids: [...] — several at once — before you merge, gist or feel it. A journal entry shown as a line is read the same way, by its chapter's id. " +
  'The self page is read whole with the self_page tool ("selfPageChars" is its length). The wake is the page first, then its lanes — craft, open threads, what is coming.';

/**
 * THE LOOKUP WHILE THE PAGE IS SPLIT (2026-10-23, `self.PAGE_SPLIT`): the
 * dream's child is not given `self_page` (the writer and the reflection write
 * the page, each in its own child), so the page is what the bundle shows.
 */
export const DREAM_LOOKUP_SPLIT = DREAM_LOOKUP.replace(
  'The self page is read whole with the self_page tool ("selfPageChars" is its length).',
  'The self page is shown as far as it fits ("selfPageChars" is its length).',
);

/** The begin result's text: the opener, what it is, then the bundle — lean (2026-10-23) when the run has short ids. */
export function renderDream(id: string, bundle: DreamBundle, lead: string, aliases: AliasMap | null = null): string {
  const said = lead.length === 0 ? "the dream bundle — memories to dream over, not events that happened now." : `${lead}Memories to dream over, not events that happened now.`;
  if (aliases !== null) return [`${dreamOpener(id)} ${said}`, ...leanDreamLines(bundle, aliases)].join("\n");
  return `${dreamOpener(id)} ${said}\n${JSON.stringify(bundle)}`;
}

// ── the lean bundle (2026-10-23, Mike's go 10-23) ────────────────────────────

/**
 * HOW TO READ THE LEAN BUNDLE, said once at its top. Every field the JSON
 * carried is in a line, in a fixed order; a field at its usual value is left
 * out, and the legend says which those are.
 */
export const DREAM_LEAN_LEGEND =
  "Short ids: m1… are memories and c1… journals (c2#3 is journal c2's chapter 3), for this dream only. The dream and recall tools take them, and real ids too. In anything you write — the journal, a gist's or a merge's text, a why, how a memory feels — name memories in words: a short id means nothing after tonight.\n" +
  "A memory line: id · why it is here · kind (left out: fact) · about (left out: none) · strength · lived day and the date learned (lived: when lived on another day) · strongest feeling and how strongly felt (left out: none) · core (left out: not) · they said (marked as the person's words) · earlier, now mX (when a later memory settled over it) · its words. " +
  "Words shown in part (fidelity line or excerpt) end with the whole length (chars) in parentheses — (1005) is a line of a 1,005-character memory, (excerpt of 5000) an excerpt; no parentheses: whole. " +
  "Read any shown in part with the recall tool, ids: [...] — several at once — before you merge, gist or feel it. " +
  "A journal is a c line and its chapters, each by its summary — or a shorter line, marked (line; N), when the room is short — ending with the chapter's whole length; read a chapter whole with recall, ids: [\"c2#3\"], or a journal's every chapter with ids: [\"c2\"]. \"summary mX\": that summary is memory mX too. " +
  "The self page is read whole with the self_page tool. The wake is the page first, then its lanes — craft, open threads, what is coming.";

/** The lean legend while the page is split: as `DREAM_LOOKUP_SPLIT`, no pointer at a tool the dream's child is not given. */
export const DREAM_LEAN_LEGEND_SPLIT = DREAM_LEAN_LEGEND.replace("The self page is read whole with the self_page tool.", "The self page is shown as far as it fits.");

/** One memory as one lean line, its fields in the legend's order. */
export function leanDreamItem(item: DreamItem | string, aliases: AliasMap, year: string, id?: string): string {
  if (typeof item === "string") return `${aliases.short(id ?? "")} · ${item}`;
  const f: string[] = [aliases.short(item.id), item.why];
  if (item.kind !== "fact") f.push(item.kind);
  if (item.about !== null) f.push(item.about);
  f.push(leanNumber(item.strength));
  f.push(`d${String(item.day)} ${leanDate(item.learned, year)}${item.lived === undefined ? "" : ` lived ${leanDate(item.lived, year)}`}`);
  if (item.feeling !== null || item.felt > 0) f.push(`${item.feeling ?? "felt"} ${leanNumber(item.felt)}`);
  if (item.core) f.push("core");
  if (item.saidBy !== undefined) f.push(item.saidBy);
  if (item.reader !== undefined) f.push(item.reader);
  if (item.standing !== undefined) f.push(aliases.inText(item.standing).replace(/^earlier \(now (.+)\)$/, "earlier, now $1"));
  const tail = item.fidelity === "whole" ? "" : item.fidelity === "excerpt" ? ` (excerpt of ${String(item.chars)})` : ` (${String(item.chars)})`;
  return `${f.join(" · ")} · ${item.text}${tail}`;
}

/** The memories and journals a bundle or a part carries, as lean lines. */
export function leanDreamBody(
  memories: Readonly<Record<string, DreamItem | string>>,
  chapters: readonly (Pick<DreamChapter, "id" | "title" | "entries"> & Partial<Pick<DreamChapter, "earlier" | "notShown">>)[],
  aliases: AliasMap,
  year: string,
): string[] {
  const out: string[] = [];
  if (chapters.length > 0) {
    out.push("## journal since the last dream");
    for (const ch of chapters) out.push(leanChapterHead(ch, aliases), ...ch.entries.map((e) => leanEntry(e, ch.id, aliases)));
  }
  const ms = Object.entries(memories);
  if (ms.length > 0) out.push("## memories", ...ms.map(([k, v]) => leanDreamItem(v, aliases, year, k)));
  return out;
}

/** The whole bundle (or its first part) as lean lines, after the opener. */
function leanDreamLines(b: DreamBundle, aliases: AliasMap): string[] {
  const s = (id: string): string => aliases.short(id);
  const year = b.date.slice(0, 4);
  const out: string[] = [];
  out.push(`dream ${b.dream} · ${b.date} · lived day ${String(b.livedDay)} · last dreamed ${b.lastDreamed ?? "never"}`);
  if (b.resumed !== undefined) out.push(`resumed: began ${b.resumed.from ?? "earlier"}; already changed: ${plainValue(b.resumed.changes, aliases)}`);
  if (b.parts !== null) out.push(`parts: part ${String(b.parts.part)} of ${String(b.parts.of)}. ${b.parts.next}`);
  out.push(`queue: ${plainValue(b.queue, aliases)}`);
  out.push(`shown: ${plainValue(b.shownAs, aliases)}`);
  out.push(`limits: ${plainValue(b.limits, aliases)}`);
  out.push(b.lookup === DREAM_LOOKUP_SPLIT ? DREAM_LEAN_LEGEND_SPLIT : DREAM_LEAN_LEGEND);
  // TODAY, AS DAY'S END TOLD IT (2026-10-23, lane D2): first, a header.
  if (b.daysEnd !== undefined) out.push(...daysEndLines(b.daysEnd, aliases));
  out.push(`## self page${b.selfPageChars === null ? "" : ` (${String(b.selfPageChars)} characters whole)`}`, b.selfPage ?? "none");
  out.push(`## wake${b.wakeChars === null ? "" : ` (${String(b.wakeChars)} characters whole)`}`, b.wake ?? "none");
  out.push(`owner: ${b.owner.names.length === 0 ? "none named" : b.owner.names.join(", ")} · memories about them: ${b.owner.memories.length === 0 ? "none" : b.owner.memories.map(s).join(" ")}`);
  out.push("## fresh: tonight's new, most important first (← its nearest older neighbours)");
  for (const f of b.fresh) out.push(f.neighbours.length === 0 ? s(f.id) : `${s(f.id)} ← ${f.neighbours.map(s).join(" ")}`);
  out.push(`mixing (loosely related): ${b.mixing.length === 0 ? "none" : b.mixing.map(s).join(" ")}`);
  out.push(`lookback (felt most, about a week back): ${b.lookback.length === 0 ? "none" : b.lookback.map(s).join(" ")}`);
  out.push(`today (what the day used — reward: drawn on or rated 3; used; useful: rated 2): ${b.today.length === 0 ? "none" : b.today.map((t) => `${s(t.id)} ${t.mark}`).join(" · ")}`);
  out.push(`todayPairs (used together today): ${b.todayPairs.length === 0 ? "none" : b.todayPairs.map(([x, y]) => `${s(x)}+${s(y)}`).join(" · ")}`);
  const more = [(b.onMindMore ?? 0) > 0 ? `onMindMore ${String(b.onMindMore)}` : "", (b.toConfirmMore ?? 0) > 0 ? `toConfirmMore ${String(b.toConfirmMore)}` : ""].filter((x) => x.length > 0);
  out.push(`## onMind: what's on my mind${more.length === 0 ? "" : ` (${more.join("; ")})`}`);
  if (b.onMind.length === 0) out.push("none");
  for (const m of b.onMind) out.push(`- ${[m.kind, ...(m.date === undefined ? [] : [m.date]), ...(m.pair === undefined ? [] : [m.pair]), m.ids.map(s).join(" ")].filter((x) => x.length > 0).join(" · ")} · ${m.text}`);
  out.push(...leanDreamBody(b.memories, b.chapters, aliases, year));
  return out;
}

/**
 * THE DAY SUMMARY AS THE LEAN BUNDLE'S FIRST SECTION (2026-10-23, lane D2):
 * its date, the memories it rests on (short where tonight numbers them), and
 * its words as day's end wrote them, each line indented (review of D2), so
 * none of them can read as a section of the bundle.
 */
export function daysEndLines(d: NonNullable<DreamBundle["daysEnd"]>, aliases: AliasMap): string[] {
  const rests = d.cites.length === 0 ? "" : ` · rests on ${d.cites.map((x) => aliases.short(x)).join(" ")}`;
  return [`## today, as day's end told it (${d.about}${rests})`, ...d.text.split("\n").map((l) => `  ${l}`)];
}

/**
 * THE IDS A LEAN BUNDLE NUMBERS, in the order it names them: tonight's new
 * first, then their neighbours, then the rest of the memories; the journals.
 */
export function dreamBundleIds(b: DreamBundle): string[] {
  const out: string[] = [];
  for (const f of b.fresh) out.push(f.id);
  for (const f of b.fresh) out.push(...f.neighbours);
  out.push(...b.mixing, ...b.lookback, ...b.today.map((t) => t.id));
  for (const m of b.onMind) out.push(...m.ids);
  out.push(...Object.keys(b.memories));
  // Only what the bundle shows: an id another list names but the room did not take stays real.
  const shown = new Set(Object.keys(b.memories));
  return [...out.filter((x) => shown.has(x)), ...b.chapters.map((c) => c.id)];
}

/**
 * THE SIZE OF A BEGIN RESULT AS IT LEAVES (2026-09-28; reflect's
 * `resultChars` is the precedent): the MCP text is the result's JSON,
 * pretty-printed, with the bundle text escaped inside it. The server's own
 * sentences beside it (`how`, `parts`) are what `PACK_MARGIN` holds room for.
 */
export function dreamResultChars(text: string, session: string, dream: string): number {
  return wireChars(JSON.stringify({ phase: "begin", session, dream, bundle: text }, null, 2));
}

/** What a title kept to its cap says — never cut without a word (2026-09-28). */
/**
 * A gist's three fields (v12, 2026-10-03), read loose-first: what reads goes
 * to the row, what does not is dropped with a note — the gist is written
 * either way, as a malformed `kind` falls back to `fact`.
 */
function gistFacts(change: DreamChange): { put: { occurredOn?: string; saidBy?: SaidBy; status?: MemoryStatus }; notes: string[] } {
  const put: { occurredOn?: string; saidBy?: SaidBy; status?: MemoryStatus } = {};
  const notes: string[] = [];
  if (change.occurredOn !== undefined && change.occurredOn !== null) {
    const d = occurredOnOf(change.occurredOn);
    if (d === null) notes.push(`occurredOn "${String(change.occurredOn).slice(0, 64)}" is not a date this can read (a day, a month, a year or a range), so it was left off.`);
    else put.occurredOn = d;
  }
  if (change.saidBy !== undefined && change.saidBy !== null) {
    const v = saidByOf(change.saidBy);
    if (v === null) notes.push(`saidBy "${String(change.saidBy).slice(0, 64)}" is not one of ${SAID_BY.join(", ")}, so it was left off.`);
    else put.saidBy = v;
  }
  if (change.status !== undefined && change.status !== null) {
    const v = statusOf(change.status);
    if (v === null) notes.push(`status "${String(change.status).slice(0, 64)}" is not one of ${STATUSES.join(", ")}, so it was left off.`);
    else put.status = v;
  }
  return { put, notes };
}

/** The key a change is counted under: `fold` for a gist flagged `fold` (2026-10-11, Group 3 part B), else its action. */
function foldKey(action: string, fold: boolean): string {
  return action === "gist" && fold ? "fold" : action;
}

/**
 * WHERE A FOLD STARTS (2026-10-11, Group 3 part B; review 11 C4): the
 * strongest decayed strength on `day` of the parts it holds over (the caller
 * leaves out the ones kept at their own weight), read before any part fades,
 * held to [`DREAMED_CLAIM_CEILING`, `FOLD_CLAIM_CEILING`]. None: the floor.
 */
function foldClaim(rows: readonly MemoryRow[], physicsOf: (id: string) => ReturnType<Store["physicsOf"]>, day: number): number {
  let best = 0;
  for (const r of rows) {
    try {
      best = Math.max(best, strength(physicsOf(r.id), day));
    } catch {
      /* a source whose physics will not read adds nothing */
    }
  }
  const claim = Math.min(PHYSICS.FOLD_CLAIM_CEILING, Math.max(PHYSICS.DREAMED_CLAIM_CEILING, best));
  return Math.round(claim * 1000) / 1000;
}

/**
 * WHY A FOLD'S SOURCE IS KEPT AT ITS OWN WEIGHT, or null when the fold holds
 * over it (2026-10-11, Group 3 part B; item 15, review 11 C3/D3): the core
 * (the door would take it out of the core), a protected memory (the owner's),
 * a reading or a world memory (its lines are the point: a fold never
 * fade-cuts them), a felt memory about me or someone (a `self` or `person`
 * memory felt at `FOLD_FELT_FLOOR` or more: its weight follows its feeling;
 * review 11 C3, aligned by the review of #432), a dated one (the door would move its reminder to the fold), a
 * dream's own words (a dream does not build on them), and an earlier version
 * (it already has a head: fold the one that holds now). Linked and cited all
 * the same.
 */
function foldExemption(store: Store, r: MemoryRow): string | null {
  if (r.promoted_identity === 1 || r.band === "identity") return "core";
  if (r.protected === 1) return "protected";
  if (slotExempt(r)) return "reading";
  if ((r.kind === "self" || r.kind === "person") && typeof r.feeling_peak === "number" && r.feeling_peak >= DREAM_TUNABLES.FOLD_FELT_FLOOR) return "felt";
  if (r.event_date !== null) return "dated";
  if (r.source === "dreamed") return "dreamed";
  if (notCurrent(store, r.id)) return "earlier";
  return null;
}

function titleNote(): string {
  return `title was kept to its first ${String(DREAM_TUNABLES.MAX_TITLE_CHARS)} characters.`;
}

/** What a fold or merge keeps of the ids its sources named (`namesToKeep`). */
interface KeptNames {
  readonly kept: readonly string[];
  /** Found, past the cap. */
  readonly past: number;
}

const NO_NAMES: KeptNames = { kept: [], past: 0 };

/** The memory's words, and the ids it keeps on a last line of their own, as recall's see-also reads them. */
function withNames(text: string, names: readonly string[]): string {
  return names.length === 0 ? text : `${text}\n\nNames: ${names.join(", ")}`;
}

/** On the change's row, so a later read can find them. Nothing when none. */
function namesDetail(names: KeptNames): { names?: readonly string[]; namesPast?: number } {
  return { ...(names.kept.length > 0 ? { names: names.kept } : {}), ...(names.past > 0 ? { namesPast: names.past } : {}) };
}

function namesPastNote(names: KeptNames): string {
  return `Its sources named ${String(names.past)} more ids than it has room to keep (${String(SEE_ALSO_NAMES_READ)} named in all, its own words' first).`;
}

function firstLine(text: string): string {
  return (text.split("\n").map((l) => l.trim()).find((l) => l.length > 0) ?? "").slice(0, 120);
}

function clampTo(x: number, cap: number): number {
  const n = Number.isFinite(x) ? x : cap;
  return Math.max(0, Math.min(n, cap));
}

function round(x: number): number {
  return Math.round(x * 100) / 100;
}

function errName(err: unknown): string {
  if (err !== null && typeof err === "object" && "code" in err) return String((err as { code: unknown }).code);
  return err instanceof Error ? err.name : "UNKNOWN";
}

/**
 * A refusal that names what tripped it (2026-09-28): a FEELING_ or
 * TRAIT_INVALID carries its reason and what is allowed, never the bare code.
 */
function refusalOf(err: unknown): string {
  if (isStoreError(err, "FEELING_INVALID") || isStoreError(err, "TRAIT_INVALID")) {
    const why = String(err.detail["reason"] ?? "");
    const allowed = typeof err.detail["allowed"] === "string" ? ` (one of ${err.detail["allowed"]})` : "";
    return why.length > 0 ? `${err.code === "FEELING_INVALID" ? "feeling" : "trait"}-invalid:${why}${allowed}` : err.code;
  }
  return errName(err);
}

/** A small deterministic RNG seeded from the dream id, so a bundle is reproducible. */
function seeded(seed: string): () => number {
  let h = Number.parseInt(createHash("sha256").update(seed).digest("hex").slice(0, 8), 16) >>> 0;
  return () => {
    h = (h + 0x6d2b79f5) >>> 0;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
