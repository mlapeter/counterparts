/**
 * THE HOST LIFECYCLE — what every host does with a session, whatever the host.
 *
 * Until 2026-09-30 all of this lived inside `claude-code/hooks.ts`'s
 * `ClaudeCodeAdapter`, because Claude Code was the only host that had a
 * session to live. The parts below were never about Claude Code: they are what
 * a session IS to this memory — it wakes, it recalls at a turn, it is asked
 * (on one pacer) to write itself up, it reaches a boundary where what was said
 * is captured and credited, it may be pointed at an earlier session that ended
 * unwritten, it leaves a note in the live-session registry at each of those
 * moments, and it starts the detached worker that sleeps and decays. A second
 * host — Claude Desktop's chat, which has an MCP server and no hooks — has all
 * of these too, and has none of Claude Code's machinery: no event names, no
 * JSON envelope, no transcript file, no Stop re-fire, no terminal line.
 *
 * So the split is:
 *
 *   - **Here** — `HostLifecycle`, the interface a host adapter drives, and
 *     `Lifecycle`, its one implementation: the wake's composition and the
 *     registry's expectation of it, plain reminders, recall for a turn and its
 *     durable row, the boundary (capture, the retroactive-capture seal, credit,
 *     the orphan tail), the ask's PACING (whether this boundary asks, and for
 *     which chapter — not its words), the next-session write-up pointer, every
 *     registry write, and the worker spawn with its refusal and start counters.
 *   - **In the host's adapter** — how its events arrive and what they are
 *     called, how its output leaves and how much room it has, what its
 *     transcript looks like, the words of its ask, and anything only it has (for
 *     Claude Code: the wake-arrival check against
 *     the transcript, the update notice, the doctor notice, the first-launch
 *     question, the dream line and the headless nightly run). `ClaudeCodeAdapter`
 *     EXTENDS `Lifecycle`, so its hook bodies read exactly as they did.
 *
 * Nothing here was rewritten on the way over: the bodies moved as they were,
 * their order is their behaviour, and the rows and ring events they leave are
 * the same names with the same fields. `host` is the one addition — which host
 * this lifecycle serves, written onto every registry record it writes
 * (`sessions.ts#SessionRecord.host`, absent reads as Claude Code's).
 *
 * The rules each part keeps are stated where the part is, and they are the
 * claude-code CONTRACT's: no hook fails the host (every method here swallows its
 * own failures or is called inside the adapter's `guard`), telemetry never fails
 * a session, an observer writes nothing, and what cannot fit is deferred, never
 * truncated.
 *
 * It sits beside `sessions.ts` for the reason that file does: every host
 * adapter needs it, and no adapter may import another. It imports no adapter.
 */
import {
  ADAPTER_ASK_EVENT,
  BOUNDARY_EVENT,
  Counterpart,
  ENVELOPE_GAVE_WAY_EVENT,
  RECALL_CREDIT_EVENT,
  RECALL_DELIVERED_EVENT,
  SPAWN_FAILED_EVENT,
  SPAWN_REFUSED_EVENT,
  SPAWN_STARTED_EVENT,
  WRITE_UP_FAILED_EVENT,
} from "../core/counterpart.js";
import type { AdapterDurableEventName, DeliveryWarningName, PlainReminder, WakeHere } from "../core/counterpart.js";
import { readIndex, writeIndex } from "../core/fit/index.js";
import { memoryClosedTo } from "../core/dream/slices.js";
import { noteWakeOpen } from "../core/recall/prime.js";
import { readingWith } from "../core/recall/standing.js";
import type {
  BoundaryKind,
  CaptureResult,
  Turn as CapturedTurn,
} from "../core/remember/index.js";
import { NEVER_VOUCHED, promptKey } from "../core/remember/index.js";
import { ASKS_BYTES, CONDITION_LINE } from "../core/said-line.js";
import { calendarDate } from "../core/self/index.js";
import { ONE_TAG, markerFields, storeMarker } from "./store-id.js";
import { ahaDue, ahaLine, markAha, meetOfferDays, meetPending, meetState, noteOffered, offerDue, offerLine, onboardingMarker, repeatOffer, serverMade, settleOffer } from "../core/onboarding.js";
import { localClock, localDate, localTime, readableDate } from "../core/time.js";
import { PLAIN_CROSS_LOOKBACK_DAYS } from "../core/prospective/index.js";
import { crossingWindow, readPresence } from "./presence.js";
import { isDirectoryScope } from "../core/self/work.js";

import { CONFIG_FILE_EVENT } from "./config-path.js";
import { capabilities, TUNABLES } from "./config.js";
import type { AdapterConfig, CapabilityReport } from "./config.js";
import { countTranslated, readHandleResolutions, translateExpansions } from "./expansions.js";
import type { ExpansionsRead } from "./expansions.js";
import { CLAUDE_AI_HOST, DEFAULT_HOST, LOCAL_APP_HOST } from "./hosts.js";
import { pruneLog } from "./log/index.js";
import {
  SCOPE_EVENT,
  SCOPE_JOINED_LATE_EVENT,
  PROMPT_REFUSED_EVENT,
  SCOPE_REFUSED_EVENT,
  SCOPE_UNREADABLE_EVENT,
  foldersOn,
  lastPause,
  lookupScope,
  pausesIn,
  onSince,
  readScopes,
  scopesPath,
  stanceOfMode,
  type Pause,
} from "./scopes.js";
import type { ScopeVerdict } from "./scopes.js";
import {
  ASK_ROW_COUNTING,
  claimedByOther,
  hostOf,
  isLive,
  listSessions,
  owedWriteUps,
  progressKey,
  pruneSessions,
  pruneWriteUpProgress,
  manifestVersionOnDisk,
  markSinceSeen,
  NIGHT_RUNNER_PREFIX,
  NON_INTERACTIVE_ENTRYPOINTS,
  readSession,
  readWriteUpProgress,
  recordSession,
  saveWriteUpPointer,
  updateWriteUpProgress,
  WRITE_UP_PART_BYTES,
  firstUnwrittenPart,
  writeUpEntries,
  writeUpPartsDated,
  writeUpPlan,
} from "./sessions.js";
import type { ElsewhereListed } from "../core/counterpart-wake-shape.js";
import { cardsShow, namedCards, recordStartCards } from "../core/person-cards-show.js";
import type { FolderOn, SessionPhase } from "./sessions.js";
import { syncsHere } from "./sync/account.js";
import { SYNC_ONLY_ENV, planSpawn, spawnDetached } from "./spawn.js";
import { noteFolder } from "./sync/folders.js";
import { wayBackDue } from "./sync/way-back.js";
import type { SpawnOutcome, Spawner } from "./spawn.js";

/** A turn as the host reports it. `source` is what makes G10/G11 decidable;
 *  `entry` (when the host has one) groups the blocks of one message, so pacing
 *  counts the message once (`claude-code/transcript.ts#TranscriptTurn`). */
export interface HostTurn extends CapturedTurn {
  readonly entry?: number;
  /**
   * PRESENT ON THE FIRST TURN OF A PROMPT THE PERSON TYPED (PC1, 2026-12-07),
   * as the host's reader saw it: `key` is `promptKey` of the typed words, `at`
   * the entry's own time (epoch ms) when the host wrote one. Every turn from
   * here to the next such turn is that prompt's STRETCH, captured only if an
   * on-marker vouches for it (`Lifecycle#gatePrompts`). A host whose reader
   * sets none keeps the Stop-only rule.
   */
  readonly prompt?: PromptStart;
  /**
   * PRESENT ON THE FIRST TURN OF A PROMPT ABSORBED MID-TURN (PC1): not a
   * start, but the prompt hook fires for it, so a marker written for it binds
   * here (the first typed-or-absorbed prompt at or after its `from`) and
   * vouches for nothing later. `sentAt` is when it was typed (`pausedRides`);
   * `cwd`, the folder the turn was in when it was absorbed.
   */
  readonly absorbed?: { readonly key: string; readonly sentAt?: number; readonly cwd?: string };
}

/**
 * HOW LONG AFTER A MARKER A START MAY HAVE BEEN SENT and still be the prompt
 * it was written for (PC2, 2026-12-07). Measured on 2.1.339, a start's send
 * time (`PromptStart.sentAt`) against its marker's `at`, over thirteen starts
 * of every kind: −246 ms to +22 ms (the host stamps the entry before the hook
 * runs, except a slash command's echo, 22 ms after). A marker's own prompt
 * that never reached the file leaves the marker free; without this bound it
 * vouched for the next prompt with the same words, typed any time later —
 * "yes" or "continue" typed while paused. Five seconds is two hundred times
 * the measured spread and far less than it takes to pause and type again.
 */
export const PROMPT_MARK_WINDOW_MS = 5_000;

/**
 * HOW LONG A MARKER LASTS for a Codex prompt, by its entry's stamp
 * (2026-12-22; `PromptStart.stampLimited`). Not for Claude Code's starts with
 * no send time, whose stamp may be any time after they were sent: a slash
 * command's echo is stamped after every prompt hook AND its own inline shell
 * (measured: 125.4 s), a queued prompt when it leaves the queue.
 */
export const PROMPT_MARK_STAMP_MS = 120_000;

/**
 * How near a marker must be to a refused prompt's send time for that prompt to
 * count as typed while on (its words and the hook's differed), not paused: four
 * times the measured spread (−246 ms..+22 ms). A real pause takes a command, so
 * the next prompt typed is seconds from the last marker.
 */
export const MARKED_NEAR_MS = 1_000;

/** The session's pending pause note (`Lifecycle#notePausedStretch`): one meta row each, deleted once told. */
export const PAUSE_NOTE_PREFIX = "adapter.pause-note.";

/** A stretch typed while memory was paused: from the first refused prompt to the resume (epoch ms). */
export interface PauseNote {
  readonly from: number;
  readonly to: number;
}

/**
 * THE LINE A STOP ASK CARRIES AFTER A RESUME (PC2b, 2026-12-07): capture
 * already held the paused turns; this asks the model, which can still see
 * them, to leave them out of what it writes. A request, not a guarantee.
 * Short on purpose: it joins a block of many lines.
 */
export function pauseNoteLine(note: PauseNote, zone: string): string {
  // The date only when the range crosses midnight. Never a refused prompt's
  // words: this line lands in the on stretch and is captured with it.
  const day = localDate(note.from, zone) !== localDate(note.to, zone);
  const at = (t: number): string => `${day ? `${localDate(t, zone)} ` : ""}${localTime(t, zone).slice(0, 5)}`;
  return `Memory was paused for part of this session (${at(note.from)} to ${at(note.to)}): leave out of what you write the turns from when memory was paused until it resumed.`;
}

function readPauseNote(raw: string | undefined): PauseNote | null {
  if (raw === undefined) return null;
  try {
    const v = JSON.parse(raw) as { from?: unknown; to?: unknown };
    return typeof v.from === "number" && typeof v.to === "number" ? { from: v.from, to: v.to } : null;
  } catch {
    return null;
  }
}

/**
 * THE MATCHER (PC1, 2026-12-07; shared with transcript search since P8 lane
 * S3; PC2 the same day): which prompt starts in `turns` an on-marker vouches
 * for, by index. A marker binds to the first typed-or-absorbed prompt at or
 * after its `from` WITH ITS KEY, passing over prompts with other words only
 * when they carry a send time (one without ends the search, as in PC1), and
 * vouches for it only when that is a start sent no later than
 * `PROMPT_MARK_WINDOW_MS` after the marker (a `stampLimited` one: stamped no
 * later than `PROMPT_MARK_STAMP_MS` after it), when the times are known; an
 * absorbed prompt it binds to vouches for nothing later.
 *
 * A marker is never for a prompt sent inside the folder's latest pause
 * (`pause`, as the hook read it): it passes over that one (2026-12-22). Only
 * where the prompt has a send time.
 *
 * PC2 matches by key rather than taking the first prompt of any words: a
 * queued prompt's hook fires when it is TYPED, mid-turn (measured), so a host
 * start can land between its marker's `from` and its entry, and must not take
 * the marker from it. Capture's policy around it (the cursor, the pre-marker
 * cut) is `Lifecycle#gatePrompts`'s; a reader of the host's file applies its
 * own. Pure.
 */
export function vouchedStarts(
  turns: readonly Pick<HostTurn, "prompt" | "absorbed">[],
  marks: readonly { readonly key: string; readonly from: number; readonly at?: number; readonly repeat?: true; readonly pause?: { readonly from: number; readonly to: number } }[],
): Set<number> {
  return matchMarks(turns, marks).vouched;
}

/**
 * `vouchedStarts`, and beside it the starts a marker with their key bound but
 * that were sent past the window (`late`): refused, and counted apart on the
 * boundary row (`refusedLate`) so a window too short for some host shows as
 * itself, not as a pause (fix round of #974, S2).
 */
export function matchMarks(
  turns: readonly Pick<HostTurn, "prompt" | "absorbed">[],
  marks: readonly { readonly key: string; readonly from: number; readonly at?: number; readonly repeat?: true; readonly pause?: { readonly from: number; readonly to: number } }[],
): { vouched: Set<number>; late: Set<number> } {
  const bindable: number[] = [];
  turns.forEach((t, i) => {
    if (t.prompt !== undefined || t.absorbed !== undefined) bindable.push(i);
  });
  const vouched = new Set<number>();
  const late = new Set<number>();
  for (const mark of marks) {
    let passed = false;
    for (const i of bindable) {
      if (i < mark.from) continue;
      const t = turns[i];
      const sent = t?.prompt?.sentAt;
      if ((t?.prompt?.key ?? t?.absorbed?.key) !== mark.key) {
        // Passed over only when it has a send time of its own (a host start
        // landing before a queued prompt's entry, however long the queue
        // waited); one with none ends the search as PC1's matcher did, so a
        // stale marker cannot reach past it (fix rounds of #974, B1 and 2).
        if (sent === undefined) break;
        passed = true;
        continue;
      }
      if (sent !== undefined && mark.pause !== undefined && sent >= mark.pause.from && sent < mark.pause.to) {
        passed = true;
        continue;
      }
      if (t?.prompt !== undefined) {
        // Having passed anything over, the match must prove itself by time.
        // A repeat's marker (`notePrompt`) holds a start with only a stamp to
        // the short window; else only a `stampLimited` one has a limit.
        const repeat = mark.repeat === true;
        const time = sent ?? (repeat ? (t.prompt.at ?? Number.POSITIVE_INFINITY) : t.prompt.stampLimited === true ? t.prompt.at : undefined);
        const limit = sent !== undefined || repeat ? PROMPT_MARK_WINDOW_MS : PROMPT_MARK_STAMP_MS;
        const inWindow = !(passed && sent === undefined) && (time === undefined || mark.at === undefined || time <= mark.at + limit);
        if (inWindow) vouched.add(i);
        else late.add(i);
      }
      break;
    }
  }
  for (const i of vouched) late.delete(i);
  return { vouched, late };
}

/** How long before an absorbed prompt's time its own marker may stand (measured for starts: 246 ms the other way, 22 ms this). */
const OWN_MARK_BEFORE_MS = 1_000;

/**
 * WHAT A PAUSED PROMPT TAKES OUT OF A TURN THAT WAS ON (2026-12-22): a prompt
 * absorbed mid-turn and typed inside a pause, and all that follows it, up to
 * the next prompt typed outside one, absorbed or a start. What the turn said
 * before it stays. Each such turn's index, against the absorbed prompt's.
 *
 * The pauses asked: the session's folder's (`home`), that of the folder it was
 * absorbed in (its line's `cwd`, not always the one it was typed in), and those
 * the session's markers carry, which may be older than the one the setting
 * still holds. An absorbed prompt with no time decides nothing: it
 * rides with what stands before it. Pure.
 *
 * Its own marker says memory was on where it was typed, so it is never refused
 * by a pause that ended after that marker was written. A marker is one
 * message's: the nearest in time with its key, `OWN_MARK_BEFORE_MS` before it to
 * `PROMPT_MARK_WINDOW_MS` after, and never one that stood before the marker's
 * `from`.
 */
export function pausedRides(
  turns: readonly Pick<HostTurn, "prompt" | "absorbed">[],
  marks: readonly { readonly key?: string; readonly from?: number; readonly at?: number; readonly pause?: Pause }[],
  pauseOf: (folder: string) => Pause | undefined,
  home: string | null,
): Map<number, number> {
  const out = new Map<number, number>();
  const known = [...marks.map((m) => m.pause), home === null ? undefined : pauseOf(home)];
  const sentBy = new Map<string, { i: number; sent: number }[]>();
  turns.forEach(({ prompt, absorbed }, i) => {
    const p = prompt ?? absorbed;
    if (p?.sentAt !== undefined) sentBy.set(p.key, [...(sentBy.get(p.key) ?? []), { i, sent: p.sentAt }]);
  });
  const own = new Map<number, number>();
  for (const { key = "", from = 0, at = Number.NaN } of marks) {
    const near = (sentBy.get(key) ?? []).filter(({ i, sent }) => from <= i && at >= sent - OWN_MARK_BEFORE_MS && at <= sent + PROMPT_MARK_WINDOW_MS);
    const best = near.sort((a, b) => Math.abs(at - a.sent) - Math.abs(at - b.sent))[0]?.i;
    if (best !== undefined) own.set(best, Math.min(at, own.get(best) ?? at));
  }
  let by = -1;
  turns.forEach((t, i) => {
    const { sentAt: sent, cwd } = t.absorbed ?? {};
    if (t.prompt !== undefined) by = -1;
    else if (sent !== undefined) {
      const asked = cwd === undefined || cwd === home ? known : [...known, pauseOf(cwd)];
      by = asked.some((p) => p !== undefined && sent >= p.from && sent < p.to && !((own.get(i) ?? p.to) < p.to)) ? i : -1;
    }
    if (by >= 0) out.set(i, by);
  });
  return out;
}

/**
 * A prompt's start, as a host reader tags it (`HostTurn.prompt`). `at` is the
 * entry's own stamp (the pre-marker cut reads it); `sentAt` is when it was
 * sent, for the marker's window, absent when the reader has no time it trusts.
 */
export interface PromptStart {
  readonly key: string;
  readonly at?: number;
  readonly sentAt?: number;
  /** `at` is close enough to the sending to hold it to `PROMPT_MARK_STAMP_MS` (Codex). */
  readonly stampLimited?: true;
}

/**
 * A deliberate-recall call, positioned against the session's turns: after turn
 * `atTurn`, these ids were asked for by name. Structural, so this file imports
 * no host's transcript reader (`claude-code/transcript.ts#Expansion` is one).
 */
export interface TurnExpansion {
  readonly atTurn: number;
  readonly ids: readonly string[];
}

/**
 * ONE MOMENT OF A SESSION, as any host reports it. A host with more to say
 * extends this (`claude-code/hooks.ts#HookInput` adds its transcript's path and
 * the Stop re-fire); what is here is all the lifecycle reads.
 */
export interface SessionInput {
  readonly sessionId: string;
  /** The project scope. The host's cwd, resolved — never a raw relative path. */
  readonly scope: string;
  /** The transcript slice the host can see. The cursor decides what is new. */
  readonly turns?: readonly HostTurn[];
  /** True when the host named a transcript this process could not read: the
   *  empty `turns` are then not a count, and pacing moves no watermark on them. */
  readonly turnsUnread?: boolean;
  /** Deliberate-recall calls positioned against `turns`. */
  readonly expansions?: readonly TurnExpansion[];
  /** What the user typed this turn (`user-prompt-submit`). */
  readonly prompt?: string;
  /** The model that wrote the transcript's last assistant entry, when known. */
  readonly model?: string;
  /**
   * When the host last COMPACTED this conversation, epoch ms, when it says so
   * (Claude Code: the transcript's newest `compact_boundary` line). Ambient
   * recall's echo skip then counts only memories born since (2026-10-19,
   * feedback-loop part C); absent, the whole session's.
   */
  readonly compactedAt?: number;
  /**
   * Lines of the host's transcript its reader read for nothing, by the host's
   * own line type (Claude Code: `transcript.ts#isTurnEntry`, 2026-11-28).
   * Carried onto the boundary row as `held`; absent, the row has no such field.
   */
  readonly held?: Readonly<Record<string, number>>;
  /** Today's calendar date, for the temporal channel and the horizon lane. */
  readonly at?: string;
  /**
   * This session is the HEADLESS NIGHTLY RUN this package started
   * (`claude-code/night-run.ts`, `COUNTERPARTS_NIGHT_RUN` in its environment,
   * 2026-09-29): `claude -p` running the page writer, the dream and the
   * reflection, which nobody watches. It is kept QUIET — it still wakes with
   * the ordinary wake, and nothing else: no capture (so it owes no write-up),
   * no dream lines, no plain reminders, no Stop ask, no write-up pointer, no
   * first-launch question.
   */
  readonly nightRun?: boolean;
  /**
   * How the host was started, from `CLAUDE_CODE_ENTRYPOINT` in the hook's
   * environment (`cli`, `sdk-cli` for `claude -p`, `sdk-ts` / `sdk-py` for the
   * Agent SDK, …). Kept on the session's registry record; a small owed
   * stretch from one that was not a person's interactive conversation is not
   * pointed at (`sessions.ts#NON_INTERACTIVE_ENTRYPOINTS`, review of #285 N2).
   */
  readonly entrypoint?: string;
  /**
   * WHETHER A PERSON IS THERE, when the host says so (the putty's review,
   * 2026-11-13): false is a run nobody reads (a routine calling the chat
   * host's `wake`, `CLAUDE_CODE_SESSION_ATTENDED=0`). Its wake follows "Still
   * open"'s schedule but takes no step of it. Absent: not said.
   */
  readonly attended?: boolean;
}

export interface AdapterEvent {
  readonly at: number;
  readonly name: string;
  readonly data: Record<string, string | number | boolean | null>;
}

export interface LifecycleOptions {
  readonly counterpart: Counterpart;
  readonly config: AdapterConfig;
  /**
   * WHICH HOST THIS LIFECYCLE SERVES (`hosts.ts`), written onto every registry
   * record it writes. Absent: `DEFAULT_HOST`, Claude Code — which is what every
   * caller before 2026-09-30 was, and what a record with no host reads as.
   */
  readonly host?: string;
  /** The interpreter the detached worker runs under. */
  readonly command?: string;
  readonly args?: readonly string[];
  readonly spawner?: Spawner;
  readonly onEvent?: (e: AdapterEvent) => void;
  readonly now?: () => number;
  /**
   * WHICH CONFIGURATION FILE THIS PROCESS READ — an absolute path, resolved by
   * the entry point (`claude-code/bin/hook.ts`, via `adapters/config-path.ts`)
   * and passed in because it is a fact about one process's startup, not
   * something the lifecycle may go and re-derive.
   *
   * The lifecycle does three things with it, all of them recording:
   *   - one ring event at construction;
   *   - the `config` field of every session registry record it writes, which is
   *     the only DURABLE trace a hook can leave of this (a hook has no stdout to
   *     tell the owner with — that channel is the model's context);
   *   - the pin onto the detached worker's environment, so parent and child read
   *     one file rather than resolving two.
   */
  readonly configPath?: string;
  /**
   * WHAT `<config dir>/scopes.json` SAYS ABOUT THIS DIRECTORY, resolved by the
   * entry point before anything opened (`claude-code/bin/hook.ts#hookScopeVerdict`).
   *
   * The lifecycle records it once; the host adapter decides what else it means
   * — for Claude Code, the first-launch question when it is `unset` (G41), and
   * the `off` refusal in its `guard()`, as a second, cheap site behind the
   * entry point's (observer-mode G8's shape).
   */
  readonly scope?: ScopeVerdict;
  /** The sentence a registry that IS there and could not be read produced. */
  readonly scopeUnreadable?: string;
  /**
   * The ENTRIES that registry refused, by key (#92 review, F2). A file can parse
   * while one directory's entry does not, and those directories read as unset —
   * which is ON. Ring event here, and a flag on the wake's durable row, because
   * a hook process lives for one turn and "why is this directory recording
   * again" has to be answerable tomorrow.
   */
  readonly scopeRefused?: readonly string[];
}

/**
 * THE NEXT-SESSION WRITE-UP'S POINTER (roadmap C2, owner 2026-09-23).
 *
 * A session that ended before it was written up — it owes, by `core/coverage/`'s
 * rule, read through `remember/owes.ts#planRetention` — is written up by the
 * NEXT session that starts in its project. The host does not carry its words: it
 * puts a short POINTER beside the wake (Claude Code: in `HookResult.ask`) — how
 * many sessions here are waiting, the oldest one's id, date and size, and the
 * call that fetches it — and the words come back through the MCP door
 * (`mcp/write-up.ts`): `session_end` with `writeUp` and no memories returns the
 * next part, up to ~24 KB; the same call with memories — or `[]`, "nothing
 * worth keeping" — answers it. Nothing leaves the machine beyond what the host
 * already sees; the write-up is in the model's voice. (It is the only route:
 * the opt-in Anthropic API sweep was removed with the key, 2026-09-24.)
 *
 * **Retired under dreaming `auto` (2026-10-11).** There the nightly run writes
 * up everything owed in any directory, and `counterparts catch-up` does it on
 * demand, so a new session no longer spends its start on another session's
 * words (`writeUpPointerRetired`). The night starts for that alone when
 * write-ups from an earlier day are owed and the dream is not due
 * (`claude-code/hooks.ts#catchUpWhenOwed`), so a first day with few memories
 * is still written up. Under `ask` or `off` no night runs, and this
 * pointer is still the way a session in a quiet folder gets written up.
 *
 * **Why a pointer (owner's choice, 2026-09-23, option (b) of claude-code
 * INTERFACE-GAPS §15).** Claude Code caps a hook's whole output at 10,000
 * characters and turns anything longer into a preview — of the WAKE, which
 * comes first. On a store whose wake fills its budget there was no room for the
 * words; an MCP result is not under that cap. The pointer names the ended
 * session ONCE and this session once: ~410 bytes with the host's 36-character
 * ids (measured).
 *
 * **Measured against the host's plain-stdout cap, not the reported budget**
 * (PR #192 review, MAJOR 1). The budget is what the WAKE is composed to; with no
 * owner notice `claude-code/bin/hook.ts#hostDelivery` prints the wake and the
 * asks as PLAIN text, which the host caps at 10,000 characters with no JSON
 * escaping to allow for (bytes ≥ characters, so a byte count under the cap is a
 * character count under it). With a notice, `hostDelivery`'s own rule drops the
 * notice when the envelope would not fit — the wake and its asks win, as
 * always. A pointer that does not fit DEFERS, claims nothing, and says so
 * durably (`sessions.ts#WRITE_UP_POINTER_KEY`), which doctor reads. The count
 * is BYTES against a cap in characters — accepted (PR #192 re-review, NIT): it
 * is the safe direction, and it defers early only for a multi-byte wake over
 * ~9,575 bytes, which is already past the 9,000-byte budget `install` writes.
 *
 * **Once per session, and the day's allowance.** A compaction re-firing
 * SessionStart points at nothing; at most `WRITE_UP_ASKS_PER_DAY` sessions a
 * calendar day (local time) are pointed. It MAY COINCIDE with the page writer's
 * ask or the first-launch question — the roadmap's reading of §13 G3, which is
 * about the blocked Stop: both are carried, the other first. Never under
 * observer, never in a directory set `off` (the entry point returns before
 * anything opens).
 */
export const WRITE_UP_OPEN = "<counterparts-write-up>";
export const WRITE_UP_CLOSE = "</counterparts-write-up>";
/** The door, named the way the other asks name their tools. */
export const WRITE_UP_TOOL = "counterparts session_end";
/** Today's pointer count, beside the spawn tally in box 2's meta: two fixed
 *  keys, the date and the count, so nothing grows without a sweep. */
export const WRITE_UP_ASK_DATE_KEY = "adapter.writeup.asks.date";
export const WRITE_UP_ASK_COUNT_KEY = "adapter.writeup.asks.count";

/** What the pointer adds for a SMALL owed stretch (2026-09-29; since
 *  2026-09-30 `coverage/`'s `small`, under six pieces): one plain sentence. */
export const WRITE_UP_SHORT_LINE = "It was a short session: one line is enough, or memories: [] only if nothing in it held your attention.";

/** THE POINTER the model reads — short, because the words come from the door,
 *  and naming the ended session once. A small owed stretch (`short`) gets the
 *  same pointer and one sentence more. */
export function writeUpPointer(input: {
  waiting: number;
  ended: string;
  endedOn: string;
  bytes: number;
  part: number;
  of: number;
  live: string;
  short?: boolean;
}): string {
  const some =
    input.waiting === 1
      ? "An earlier session here ended before it was written up"
      : `${String(input.waiting)} earlier sessions here ended before they were written up`;
  const size = input.bytes < 1024 ? "under 1 KB" : `~${String(Math.round(input.bytes / 1024))} KB`;
  const part = input.of <= 1 ? "" : `, part ${String(input.part)} of ${String(input.of)}`;
  return [
    WRITE_UP_OPEN,
    `${some}; the oldest, from ${input.endedOn}, left ${size} of what was said there${part}. To write it up, call ${WRITE_UP_TOOL} with session: ${input.live}, writeUp: ${input.ended} and no memories to get the words, then again with what caught your attention, one idea each (memories: [] only if nothing did).${input.short === true ? ` ${WRITE_UP_SHORT_LINE}` : ""}`,
    WRITE_UP_CLOSE,
  ].join("\n");
}

const EVENT_RING = 500;

/** A session id the wake's head may carry as `session=…` (WK3): a host's id, no space, `>` or `-->` in it. */
const SESSION_FIELD = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;

/**
 * Where the per-reason spawn refusal counters live: box 2's meta, under
 * `adapter.spawn.refusals.<reason>`.
 *
 * In the STORE because scar E4's escalation is a claim about a HOST over time
 * and a hook process lives for one turn. I32 is the bill for having kept it in
 * an instance field: the worker was refused at every boundary for a week and
 * `escalate` read false every single time, because every count was the first.
 *
 * Meta keys, not a schema change — the same shape `sleep.pruned.<id>` uses.
 */
export const SPAWN_REFUSAL_PREFIX = "adapter.spawn.refusals.";

/**
 * The other side's counter (2026-09-20, E2): how many times the worker HAS
 * started today. Two fixed keys rather than one per date, because nothing mows
 * meta and the only question the `adapter.spawn.started` row asks of it is "how
 * many today" — the row itself carries the date.
 */
export const SPAWN_START_DATE_KEY = "adapter.spawn.started.date";
export const SPAWN_START_COUNT_KEY = "adapter.spawn.started.count";

/** Plain reminders due today, in both renderings (`Lifecycle#plainFor`). */
export interface PlainLines {
  /** For the MODEL: one line each, each ending in a newline. */
  readonly context: string;
  /** For the PERSON: the bare lines, in the same order. */
  readonly notices: string[];
  /** The records behind them, in the same order — claimed only at delivery. */
  readonly due: PlainReminder[];
  /**
   * What is due and this reader is not told, a closed folder's work or another
   * folder's (`plainFor`):
   * memory ids, so a turn doesn't hand over as a quiet cue what it held back.
   */
  readonly held?: readonly string[];
}

/**
 * THE INTERFACE A HOST ADAPTER DRIVES. One session's moments, in the order a
 * session lives them; every method is host-neutral, and the host adapter owns
 * when each is called and what its result is wrapped in.
 *
 * Every method is fail-open where its body always was: the registry writes, the
 * pointer, the pacing and the spawn never throw; `composeWake`, `recallTurn`
 * and `captureBoundary` are called inside the host adapter's own guard, as
 * they were inside the hooks'.
 */
export interface HostLifecycle {
  /** Which host this lifecycle serves (`hosts.ts`). */
  readonly host: string;
  readonly counterpart: Counterpart;
  readonly config: AdapterConfig;
  readonly observer: boolean;
  /** What the scope registry said about this directory. `unset` when nobody said. */
  readonly scope: ScopeVerdict;

  /** The ring: every event this lifecycle raised, newest last. */
  events(name?: string): AdapterEvent[];
  /** §4 G4: every host-dependent limit, as a checkable value. */
  capabilities(): CapabilityReport[];

  /** The live-session registry, at one of a session's three moments. */
  noteSession(phase: SessionPhase, input: SessionInput): void;
  /** The wake, composed to `budget` for this session and place, and the
   *  registry's note of the sentinel it was printed with; with `tags`, the
   *  host's markers in its head tag (2026-10-20, ONE TAG). */
  composeWake(
    input: SessionInput & { readonly source?: string; readonly withoutHandoffs?: boolean; readonly deferStillOpen?: boolean },
    budget: number | undefined,
    tags?: () => readonly string[],
  ): ReturnType<Counterpart["wake"]> & { readonly tags?: readonly string[]; readonly tagged?: boolean };
  /** "Still open"'s raises for a wake composed with `deferStillOpen`, written now (the hooks door's commit, PLG1). */
  noteStillOpenShownFor(input: SessionInput, woke: ReturnType<Counterpart["wake"]>): void;
  /** The person cards a wake composed with `deferStillOpen` showed, written now. */
  noteStartCardsFor(input: SessionInput, woke: ReturnType<Counterpart["wake"]>): void;
  /** `Now: Fri 25 Sep 2026, 1:40 pm MDT` — the lifecycle's clock, in the store's zone. */
  nowLine(): string;
  /** Plain reminders due today — a READ; nothing is claimed. */
  plainFor(input: SessionInput): PlainLines;
  /** Claim the plain reminders a delivery is certainly about to show. */
  claimPlain(input: SessionInput, due: readonly PlainReminder[]): PlainReminder[];

  /** Recall for a turn, and its durable `recall.delivered` row. */
  recallTurn(
    input: SessionInput,
    text: string,
    opts?: { budgetBytes?: number; withhold?: ReadonlySet<string> },
  ): ReturnType<Counterpart["recallForTurn"]>;

  /** The on-marker for this prompt (PC1): written only where memory is on. */
  notePrompt(input: SessionInput): void;
  /** The boundary: capture, the boundary record, credit, the durable row.
   *  `label` is the host's name for the event, recorded as `hook` on the row. */
  captureBoundary(label: string, kind: BoundaryKind, input: SessionInput): BoundaryCapture;
  /** The orphanable tail, measured at a session's end or a compaction. */
  noteTail(input: SessionInput): void;
  /** The ask's PACING: the chapter this boundary asks for, or null when it
   *  asks nothing. The host words the ask. */
  paceAsk(input: SessionInput, opts?: { coveredBy?: string }): number | null;

  /** The next-session write-up pointer, measured against the room the caller
   *  names; the empty string when there is none, or no room for it. `label`
   *  is the host's name for the moment it rides on, recorded as `hook` when it
   *  gives way (Claude Code: `session-start`, the default; Desktop: `wake`). */
  deliverWriteUpAsk(
    input: SessionInput,
    spent: number,
    opts?: { limit?: number; cost?: (text: string) => number; beside?: string; label?: string },
  ): string;
  /** Whether that pointer is retired: dreaming `auto`, where the nightly run
   *  catches up on everything owed (2026-10-11). A read. */
  writeUpPointerRetired(): boolean;
  /** Whether `deliverWriteUpAsk` might point at a write-up for this session: a READ that writes and emits
   *  nothing, and may say yes where the delivery would then give way (the hooks door, PLG1). */
  writeUpPointerMayBeDue(input: SessionInput): boolean;

  /** The detached worker, planned, started and counted. */
  spawnWorker(input?: SessionInput): SpawnOutcome;
  /** How many times the worker has started TODAY. A read. */
  spawnStarts(): { date: string | null; count: number };
  /** The per-reason refusal counters, as they stand. A read. */
  spawnRefusals(): Record<string, number>;
}

/** What a boundary captured, for the host to fold into its own result. */
export interface BoundaryCapture {
  /** The capture's reason (`remember/`'s vocabulary: `CAPTURED`, `NOTHING_NEW`, …). */
  readonly reason: string;
  readonly spansAppended: number;
}

export class Lifecycle implements HostLifecycle {
  readonly host: string;
  readonly counterpart: Counterpart;
  readonly config: AdapterConfig;
  readonly observer: boolean;

  protected readonly command: string;
  protected readonly args: readonly string[];
  protected readonly spawner: Spawner | undefined;
  protected readonly onEvent: ((e: AdapterEvent) => void) | undefined;
  protected readonly nowFn: () => number;
  /** The configuration file this process read — recorded, pinned, never re-derived. */
  protected readonly configPath: string | undefined;
  /** What the scope registry said about this directory. `unset` when nobody said. */
  readonly scope: ScopeVerdict;
  /**
   * WHETHER THE REGISTRY ITSELF WAS IN TROUBLE when this process read it, for
   * the wake's durable row (#92 review, F2): `unreadable` is the whole file,
   * `partial` is one or more entries refused by name. Null is the ordinary day,
   * and the field is `null` on the row rather than absent, so a reader can tell
   * "the registry was fine" from "this row predates the question".
   */
  protected scopeTrouble: "unreadable" | "partial" | null = null;
  private readonly ring: AdapterEvent[] = [];
  /**
   * Consecutive identical spawn refusals, per reason (scar E4's escalation) —
   * IN MEMORY ONLY when this lifecycle cannot write, which is the observer case.
   *
   * The durable copy lives in box 2's meta under `adapter.spawn.refusals.<reason>`
   * and is the one that counts. This map used to BE the counter, and that is
   * half of why I32 ran for a week: a hook process lives for one turn, so
   * "consecutive" was always 1, `escalate` was always false, and scar E4's
   * widening — a repeated refusal reaches a human — was inert on this host after
   * shipping. An instrument still counts here and nowhere else (§15 G3).
   */
  private readonly volatileRefusals = new Map<string, number>();

  constructor(opts: LifecycleOptions) {
    this.host = opts.host ?? DEFAULT_HOST;
    this.counterpart = opts.counterpart;
    this.config = opts.config;
    this.observer = opts.counterpart.observer;
    this.command = opts.command ?? process.execPath;
    this.args = opts.args ?? [];
    this.spawner = opts.spawner;
    this.onEvent = opts.onEvent;
    this.nowFn = opts.now ?? ((): number => Date.now());
    this.configPath = opts.configPath;
    this.scope = opts.scope ?? { mode: "unset", matched: null, entry: null };
    // ONE event naming the configuration this process read: a hook's stdout
    // belongs to the model, so
    // "which file answered" has nowhere else to go in-process. The durable half
    // is the session record's `config` field (`noteSession`).
    if (opts.configPath !== undefined && opts.configPath.length > 0) {
      this.emit(CONFIG_FILE_EVENT, { path: opts.configPath });
    }
    // ONE event naming the scope verdict this process ran under, and which
    // entry produced it — the answer to "why did this directory record nothing
    // today", which is otherwise a question only a person reading two JSON
    // files can answer.
    this.emit(SCOPE_EVENT, {
      mode: this.scope.mode,
      matched: this.scope.matched,
      stance: stanceOfMode(this.scope.mode),
    });
    // A registry that IS there and could not be read resolved to `unset` — on,
    // today's behaviour — and says so, because a silent fall-back to the
    // default is exactly the shape scar §2.4 is about.
    if (opts.scopeUnreadable !== undefined && opts.scopeUnreadable.length > 0) {
      this.emit(SCOPE_UNREADABLE_EVENT, { detail: opts.scopeUnreadable });
    }
    // The per-ENTRY half of the same fact. Those directories read as unset,
    // which is on: an `off` somebody typed badly is an `off` nobody is keeping.
    if (opts.scopeRefused !== undefined && opts.scopeRefused.length > 0) {
      this.scopeTrouble = "partial";
      this.emit(SCOPE_REFUSED_EVENT, {
        count: opts.scopeRefused.length,
        keys: opts.scopeRefused.join(", "),
      });
    }
    // An unreadable FILE outranks refused entries: there were no entries.
    if (opts.scopeUnreadable !== undefined && opts.scopeUnreadable.length > 0) {
      this.scopeTrouble = "unreadable";
    }
  }

  events(name?: string): AdapterEvent[] {
    return this.ring.filter((e) => name === undefined || e.name === name).map((e) => ({ ...e }));
  }

  /** §4 G4: every host-dependent limit, as a checkable value. */
  capabilities(): CapabilityReport[] {
    return capabilities(this.config);
  }

  /**
   * The registry fields every write from this lifecycle carries: which
   * configuration it read (when it was told), and which host it serves.
   */
  protected recordStamp(): { config?: string; host: string } {
    return {
      ...(this.configPath === undefined || this.configPath.length === 0 ? {} : { config: this.configPath }),
      host: this.host,
    };
  }

  // ── the wake ───────────────────────────────────────────────────────────────

  /**
   * THE WAKE, composed for this session: what the previous boundary published,
   * with the delivery preface (which system, which day, which date) and — WHERE
   * this session woke riding beside WHEN (E1) — the handoff pointer that
   * belongs to this directory, if any. No model call, no network; the
   * composition itself is reads (claude-code §1 G1) — since 2026-10-10 the core
   * ASSEMBLES the lanes that are plain reads for this moment (self CONTRACT §5
   * G1), and the registry's sessions ride along for its "Today, elsewhere" line.
   * What it writes after, once composed: the expectation below, the lookup
   * ledger, the open threads for priming, and "Still open"'s lines as raises
   * (the putty, 2026-11-13: not a night's own wake, a headless session's or one
   * the host says nobody attends).
   *
   * Then THE EXPECTATION, WRITTEN WHERE THE NEXT PROCESS CAN READ IT. This used
   * to be a `Map` on the adapter instance, which is a line that only looks like
   * it works: every hook is its own process, so the hook that tests it always
   * met an empty map. `adapter.wake.delivered` wrote no row in two weeks of
   * running (mechanism inventory 2026-09-17, S2).
   *
   * `tags` (2026-10-20, ONE TAG): the host's markers for this start. With
   * `ONE_TAG` on their fields go into the head tag (`WakeHere.headFields`:
   * the core puts them in after it splices the furniture, when the whole
   * still fits the ceiling), BEFORE the expectation is written, so the tail the next prompt
   * looks for is the one delivered. `tags` on the result: the markers asked
   * for; `tagged`: whether the head carries them (else the host puts
   * `sessionTag` in front). Asked for before the compose: the onboarding
   * marker settles the meeting's state, which the compose does not read.
   */
  composeWake(
    input: SessionInput & { readonly source?: string; readonly withoutHandoffs?: boolean; readonly deferStillOpen?: boolean },
    budget: number | undefined,
    tags?: () => readonly string[],
  ): ReturnType<Counterpart["wake"]> & { readonly tags?: readonly string[]; readonly tagged?: boolean } {
    const dir = this.counterpart.store.dir;
    const asked = tags?.();
    // THE WAKE NAMES ITS SESSION (WK3, 2026-11-09): `reflect` (phase `close`,
    // `told`, …) asks for the session id, and a model had to dig it out of a
    // scratchpad path. A head field (`session=…`), so it costs a few bytes and
    // no line, and rides every road that keeps the head tag.
    const own = input.nightRun === true || !SESSION_FIELD.test(input.sessionId) ? [] : [`session=${input.sessionId}`];
    const fields = [...(asked === undefined || !ONE_TAG ? [] : markerFields(asked)), ...own];
    const composed = this.readingHere(input, () => this.counterpart.wake(
      budget,
      { ...(input.at === undefined ? {} : { date: input.at }) },
      {
        ...this.elsewhereHere(input),
        ...(input.source === undefined ? {} : { source: input.source }),
        // A host that runs its own nights has no use for handoffs (`WakeHere.withoutHandoffs`).
        ...(input.withoutHandoffs === true ? { withoutHandoffs: true } : {}),
        // Another local app's chat sees no other folder's dated work (`WakeHere.ownDatesOnly`).
        ...(this.host === LOCAL_APP_HOST ? { ownDatesOnly: true } : {}),
        // What a handoff's release is compared with (2026-10-01): the version
        // on disk NOW, which a long-running server's own may not be.
        installed: manifestVersionOnDisk(),
        openedWith: (session) => readSession(dir, session)?.opened?.build.version ?? null,
        ...(fields.length === 0 ? {} : { headFields: fields }),
        ...this.cardsAtStart(input),
      },
    ));
    const woke = asked === undefined ? composed : { ...composed, tags: asked, tagged: composed.tagged === true };
    this.noteWakeExpectation(input, woke.sentinel);
    this.noteWakeIndex(input, woke.lined ?? []);
    this.noteWakeThreads(input, woke.threads ?? []);
    // Still open's lines are raises (the putty, 2026-11-13): shown to a person, so
    // not a night's own wake and not a headless (agent) session's, which follow
    // the schedule but use none of it up.
    // `deferStillOpen` (the hooks door, PLG1): not yet; `noteStillOpenShownFor` writes them once the hook says
    // the wake was shown.
    if (input.deferStillOpen !== true) {
      this.noteStillOpenShownFor(input, woke);
      this.noteStartCardsFor(input, woke);
    }
    return woke;
  }

  /**
   * PERSON CARDS AT THIS START (PEOPLE-2; `people.cards.show` = `named-and-start`),
   * not in a night's own wake. The ceiling leaves today's reminders their place
   * beside the wake: a card in spare room never sends one to the first prompt.
   */
  private cardsAtStart(input: SessionInput): Pick<WakeHere, "cards"> {
    if (input.nightRun === true || cardsShow(this.counterpart.store) !== "named-and-start") return {};
    const foldersOn = this.writeUpFolders();
    const beside = Buffer.byteLength(`${this.nowLine()}\n${this.plainFor(input, { cross: true }).context}`, "utf8");
    return { cards: { ceiling: TUNABLES.HOST_OUTPUT_CHARS - beside, ...(foldersOn === undefined ? {} : { foldersOn }) } };
  }

  /** What a delivered wake's cards showed and displaced; for a deferred one, at its commit, as `noteStillOpenShownFor`. */
  noteStartCardsFor(input: SessionInput, woke: ReturnType<Counterpart["wake"]>): void {
    if (woke.cards !== undefined) recordStartCards(this.counterpart, input.sessionId, woke.cards);
  }

  noteStillOpenShownFor(input: SessionInput, woke: ReturnType<Counterpart["wake"]>): void {
    if (input.nightRun !== true && input.attended !== false && !this.headlessSession(input.sessionId)) this.counterpart.noteStillOpenShown(woke.stillOpenShown ?? woke.threads ?? [], input.sessionId);
  }

  /** Whether the registry names this session as one nobody attends (an agent's, `NON_INTERACTIVE_ENTRYPOINTS`). Unknown: attended. */
  private headlessSession(session: string): boolean {
    try {
      const e = readSession(this.counterpart.store.dir, session)?.entrypoint;
      return e !== undefined && NON_INTERACTIVE_ENTRYPOINTS.has(e);
    } catch {
      return false;
    }
  }

  /**
   * WHAT IS OPEN HERE, FOR CONTEXT PRIMING (an experiment, 2026-10-19;
   * `recall/prime.ts`): the open threads this session's wake kept, as a gate
   * record of this session, so its first prompts can count them among what
   * primes. Not the nightly run's (its prompts recall nothing). Never throws:
   * a lost record primes nothing.
   */
  private noteWakeThreads(input: SessionInput, threads: readonly string[]): void {
    if (input.nightRun === true || input.sessionId.length === 0 || threads.length === 0) return;
    const store = this.counterpart.store;
    if (store.observer) return;
    try {
      noteWakeOpen(store, input.sessionId, threads, store.livedDay());
    } catch {
      /* priming's input only */
    }
  }

  /**
   * THE WAKE'S LOOKUP LEDGER (#489 C, 2026-10-16): the ids this session's
   * wake listed as a line, as `fit.index.wake` — one meta row, overwritten at
   * each session start — so the recall tool counts the ones a session
   * expanded (`fit/noteLookups`) and doctor's Lookups line reports them. The
   * nightly run's wake is not indexed: its lookups are the dream's. A start
   * that listed no line clears a stale index rather than writing an empty
   * one each time. Never throws: the ledger is evidence.
   */
  private noteWakeIndex(input: SessionInput, lined: readonly string[]): void {
    if (input.nightRun === true) return;
    const store = this.counterpart.store;
    try {
      if (lined.length === 0 && (readIndex(store, "wake")?.offered.line.length ?? 0) === 0) return;
      writeIndex(store, "wake", {
        ref: `wake:${input.sessionId}`,
        at: store.now(),
        offered: { whole: [], excerpt: [], line: [...lined], id: [] },
        looked: [],
      });
    } catch {
      /* evidence only */
    }
  }

  /**
   * WHERE AND WHO, AND WHAT MAY BE NAMED FROM ELSEWHERE — what both elsewhere
   * lines are handed (the wake's "Today, elsewhere", 2026-10-10, and the
   * prompt's "Since you started", 2026-10-11), so the two read the registry
   * and the scope setting the same way. The registry is host state only —
   * which directory, when, live or ended; the core keeps what the scope
   * setting lets it name.
   */
  protected elsewhereHere(input: SessionInput): Pick<WakeHere, "scope" | "session" | "exportsFrom" | "sessions"> {
    const dir = this.counterpart.store.dir;
    return {
      scope: input.scope,
      session: input.sessionId.length === 0 ? null : input.sessionId,
      exportsFrom: this.chapterExports(),
      sessions: () => {
        const now = this.nowFn();
        // The nightly run's write-up runner (`writeup-<run>`) is recorded in
        // the folder that launched it; it is the night's, never a session
        // at work there (review of #543).
        return listSessions(dir).filter((r) => !r.sessionId.startsWith(NIGHT_RUNNER_PREFIX)).map((r) => ({
          session: r.sessionId,
          scope: r.scope,
          startedAt: r.startedAt,
          lastAt: Math.max(r.lastBoundaryAt, r.endedAt ?? 0),
          // Nothing ends another local app's chat, so one there is never said to be open (2026-12-26).
          live: isLive(r, now) && hostOf(r) !== LOCAL_APP_HOST,
          endedAt: r.endedAt,
          model: r.model ?? null,
          headless: r.entrypoint !== undefined && NON_INTERACTIVE_ENTRYPOINTS.has(r.entrypoint),
        }));
      },
    };
  }

  /**
   * `run`, with the folders that are off for this session's reader (`recall/standing.ts#readingWith`): `writeUpFolders`'
   * rule, its own folder never, and another local app reads no other folder. The setting is read only if something asks.
   */
  private readingHere<T>(input: SessionInput, run: () => T): T {
    const store = this.counterpart.store;
    const here = (input.scope ?? "").trim();
    let on: { readonly is: FolderOn | undefined } | undefined;
    return readingWith((id) => {
      on ??= { is: this.host === LOCAL_APP_HOST ? () => false : this.writeUpFolders() };
      const row = store.row(id);
      return on.is !== undefined && (row === undefined || memoryClosedTo(store, row, on.is, here === "" ? undefined : here));
    }, run);
  }

  /**
   * WHAT THE WAKE'S ELSEWHERE WOULD LIST WITH ROOM (the `elsewhere` handle): this
   * session's reader, sessions and all (`elsewhereHere`), asked of `exportsFrom`,
   * the setting the door reads.
   */
  elsewhereListed(input: SessionInput, exportsFrom: ((scope: string) => boolean) | undefined): ElsewhereListed[] {
    const { exportsFrom: _unused, ...here } = this.elsewhereHere(input);
    return this.readingHere(input, () => this.counterpart.elsewhere({ ...here, ...(exportsFrom === undefined ? {} : { exportsFrom }) }));
  }

  /**
   * A SESSION THAT HAS JUST BEEN HANDED ITS WAKE has heard what the other
   * directories did (2026-10-11): its "Since you started" line counts from
   * now, and says nothing at the next prompt. SessionStart's call, after the
   * wake is composed — a compaction's too, which hands it a fresh wake. Not
   * under observer, not for the nightly run, not without an id. Never throws.
   */
  protected noteSinceWoke(input: SessionInput & { nightRun?: boolean }): void {
    if (this.observer || input.nightRun === true || input.sessionId.length === 0) return;
    try {
      markSinceSeen(this.counterpart.store.dir, input.sessionId, { at: this.nowFn(), state: "woke" });
    } catch {
      /* a mark that will not write costs the line, never the wake */
    }
  }

  /**
   * THE "SINCE YOU STARTED" LINE, for a prompt in a session already open
   * (2026-10-11; option C, Mike approved 2026-10-10): one line for the MODEL,
   * naming what changed in the other directories since this session last
   * heard — or the empty string. `room` is the bytes this prompt's envelope
   * has left once everything already in it is counted: the line gives way to
   * all of it, and takes the widest of its forms that fits.
   *
   * At most once an hour, and never at the first prompt after a wake, by the
   * session's own state in the registry (`SessionRecord.sinceSeen`):
   *   - `woke` (or no state, a session older than this build): this prompt
   *     arms it and says nothing — the wake just covered it;
   *   - `armed`: the line goes out when something changed and it fits;
   *   - `shown`: nothing, not even a read, until an hour after the last line.
   * A line that does not fit is not marked: the next prompt tries again and
   * the hour is not spent. The state moves only when it arms or a line goes
   * out, so a quiet prompt writes nothing more than it did.
   *
   * Reads only from the store (the counts, the titles and the chapter walk), the registry
   * and the scope setting: no model, no embedding, no store write. Nothing
   * under observer or for the nightly run; a folder that is off or paused
   * never reaches here (`guard`). Never throws.
   */
  sinceLine(
    input: SessionInput & { nightRun?: boolean },
    room: number,
    /** A RESUMED session's start (2026-10-11): its short wake says what changed
     *  since it last heard, whatever the state and the hour. */
    opts: { readonly resumed?: boolean } = {},
  ): string {
    if (this.observer || input.nightRun === true || input.sessionId.length === 0) return "";
    try {
      const dir = this.counterpart.store.dir;
      const record = readSession(dir, input.sessionId);
      if (record === null) return "";
      const now = this.nowFn();
      const seen = record.sinceSeen ?? { at: record.startedAt, state: "woke" as const };
      if (seen.state === "woke" && opts.resumed !== true) {
        markSinceSeen(dir, input.sessionId, { at: seen.at, state: "armed" });
        return "";
      }
      if (seen.state === "shown" && now - seen.at < TUNABLES.SINCE_LINE_EVERY_MS && opts.resumed !== true) return "";
      const lines = this.readingHere(input, () => this.counterpart.sinceElsewhere(
        { since: seen.at, until: now, started: seen.state !== "shown" },
        this.elsewhereHere(input),
      ));
      if (lines === null) return "";
      const line = [lines.line, ...lines.shorter].find((l) => Buffer.byteLength(`${l}\n`, "utf8") <= room);
      if (line === undefined) {
        this.emit("adapter.since.deferred", { room, need: Buffer.byteLength(`${lines.line}\n`, "utf8") });
        return "";
      }
      if (!markSinceSeen(dir, input.sessionId, { at: now, state: "shown" })) return "";
      this.emit("adapter.since.shown", { bytes: Buffer.byteLength(line, "utf8") });
      return line;
    } catch (err) {
      this.emit("adapter.since.failed", { code: err instanceof Error ? err.name : "unknown" });
      return "";
    }
  }

  /**
   * THE FIRST MEETING'S LINE BESIDE THE WAKE (2026-10-11, `core/onboarding.ts`),
   * for every host: the offer while the meeting is due (at most once a calendar
   * day, never twice in a session, none once done or skipped), else — in the
   * first session after it was finished — one memory from it. A READ, but for
   * moving a stale `offered` to `later`: the caller measures the line against
   * its envelope and calls `commit` only once the envelope certainly carries
   * it, so a line that gave way is offered again next time. Null when nothing
   * is due, under observer, for the nightly run, without an id; never throws.
   * Whether a person can see the reply at all (`claude -p`) is the host's
   * test: the hook asks only for an interactive session.
   */
  onboardingLine(input: SessionInput & { nightRun?: boolean }): { kind: "offer" | "aha"; text: string; commit: () => void } | null {
    if (this.observer || input.nightRun === true || input.sessionId.length === 0) return null;
    const store = this.counterpart.store;
    try {
      const on = input.at ?? store.today();
      // ON CLAUDE.AI, ONE OFFER (DIR3b, ONB1 rolled back there): one day, so never a repeat.
      const web = this.host === CLAUDE_AI_HOST;
      const offer = offerDue(store, { on, session: input.sessionId, days: meetOfferDays(store, web) });
      if (offer.due) {
        return {
          kind: "offer",
          // A store the server made had no plugin installed: claude.ai's "added Counterparts" is what happened.
          text: offerLine(offer.state, { web: web || serverMade(store), repeat: !web && repeatOffer(store, on) }),
          commit: () => {
            noteOffered(store, { on, session: input.sessionId, state: false });
            this.emit("adapter.meet.offered", { state: offer.state });
          },
        };
      }
      const live = (id: string): boolean => {
        const r = store.row(id);
        return r !== undefined && r.archived === 0 && r.superseded_by === null;
      };
      const aha = ahaDue(store, input.sessionId, live);
      if (aha === null) return null;
      return {
        kind: "aha",
        text: ahaLine(store.asShown().readProse(aha.memoryId).body, aha.memoryId),
        commit: () => {
          markAha(store, input.sessionId);
          this.emit("adapter.meet.aha", { step: aha.step });
        },
      };
    } catch (err) {
      this.emit("adapter.meet.failed", { code: err instanceof Error ? err.name : "unknown" });
      return null;
    }
  }

  /**
   * The first meeting's machine marker for a session-start wake
   * (`core/onboarding.ts#onboardingMarker`). Given the session, it says the
   * SETTLED state (review of #419): an `offered` from an earlier day is moved
   * to `later` first, as the line beside the wake would move it, so the two
   * never disagree. Under observer, for the nightly run or without an id it
   * only reads. Never throws.
   */
  onboardingMarker(input?: SessionInput & { nightRun?: boolean }): string {
    const store = this.counterpart.store;
    if (input !== undefined && !this.observer && input.nightRun !== true && input.sessionId.length > 0) {
      try {
        return onboardingMarker(settleOffer(store, input.at ?? store.today()));
      } catch {
        /* the read below says what it can */
      }
    }
    return onboardingMarker(meetState(store));
  }

  /**
   * WHICH STORE THIS SESSION OPENED, for the mod (2026-10-12,
   * `adapters/store-id.ts#storeMarker`): an id, never the path. Rides beside
   * the onboarding marker on every session-start wake. Never throws.
   */
  storeMarker(): string {
    try {
      return storeMarker(this.counterpart.store.dir);
    } catch {
      return "";
    }
  }

  /**
   * Does the first-launch scope question still wait on the first meeting? It
   * does while the meeting's offer is still being made (the meeting asks
   * where); once the offer has stopped (`MEET_OFFER_DAYS`), it gets its turn.
   */
  meetPending(input: { readonly at?: string | undefined }): boolean {
    try {
      const store = this.counterpart.store;
      return meetPending(store, input.at ?? store.today(), meetOfferDays(store, this.host === CLAUDE_AI_HOST));
    } catch {
      return false;
    }
  }

  /**
   * WHICH DIRECTORIES' CHAPTERS MAY BE NAMED IN ANOTHER DIRECTORY'S WAKE
   * (review of #311): those the scope setting has `on` (or unset, which is on).
   * The setting is read once per wake, from beside this lifecycle's
   * configuration; with no configuration named, or a setting that will not
   * read, nothing crosses. A pseudo-scope (`claude-desktop:`) is a place, not
   * a path, and is looked up as written. Never throws. Another local app's
   * wake names no other folder's work (2026-12-26): what the open folder holds
   * is what any extension of that app may read.
   */
  protected chapterExports(): ((scope: string) => boolean) | undefined {
    if (this.host === LOCAL_APP_HOST) return undefined;
    const config = this.configPath;
    if (config === undefined || config.length === 0) return undefined;
    let read: ReturnType<typeof readScopes>;
    try {
      read = readScopes(scopesPath(config));
    } catch {
      return undefined;
    }
    if (read.error !== null) return undefined;
    return (scope) => {
      try {
        return stanceOfMode(lookupScope(read.registry, scope).mode) === "on";
      } catch {
        return false;
      }
    };
  }

  /**
   * THE FOLDER SETTING, as a write-up asks it (2026-10-30): read fresh, from
   * beside this lifecycle's configuration. With no configuration named, every
   * folder is on (`scopes.ts#foldersOn`).
   */
  protected writeUpFolders(): FolderOn | undefined {
    const config = this.configPath;
    return config === undefined || config.length === 0 ? undefined : foldersOn(scopesPath(config));
  }

  /**
   * WRITE DOWN WHAT THE HOST WAS JUST HANDED, so a later process can ask whether
   * it arrived. A second write of the same phase, for the same reason
   * the first-launch question makes one: the first write happens before the
   * delivery verdict and the bundle is composed after it.
   *
   * A wake with NO sentinel — the bootstrap line a store with nothing in it
   * publishes — writes nothing, and the absence is the answer: there was no
   * checkable bundle, so nothing was supposed to arrive.
   */
  protected noteWakeExpectation(input: SessionInput, sentinel: string | null): void {
    if (this.observer) return;
    if (input.sessionId.length === 0) return;
    if (sentinel === null || sentinel.length === 0) return;
    const marked = recordSession(this.counterpart.store.dir, {
      sessionId: input.sessionId,
      scope: input.scope,
      phase: "start",
      at: this.nowFn(),
      wakeSentinel: sentinel,
      ...this.recordStamp(),
    });
    this.emit("adapter.wake.expected", { recorded: marked !== null });
  }

  /** `Now: Fri 25 Sep 2026, 1:40 pm MDT` — this lifecycle's clock, in the store's zone. */
  nowLine(): string {
    return `Now: ${localClock(this.nowFn(), this.counterpart.store.zone())}`;
  }

  /**
   * PLAIN REMINDERS, in words (owner decision 2026-09-25/26): "Today: pay your
   * taxes". Two renderings of each, from the same record —
   *
   *   - `notices`, for the PERSON, bare: Claude Code shows them as the hook's
   *     `systemMessage` in the terminal (`claude-code/bin/hook.ts#hostDelivery`);
   *   - `context`, for the MODEL, one line each ending in a newline, saying it
   *     was asked for and naming the memory, so it can raise it and look it up.
   *
   * A READ (2026-09-26 review): nothing is claimed here. The delivery claims
   * what its envelope will certainly carry (`claimPlain`, from
   * `claude-code/bin/hook.ts#deliverTurn`) and strips the rest, so a beat is
   * never spent on a line the person did not get. No date (`input.at` absent)
   * means no calendar, and so nothing; the headless nightly run is told nothing
   * (`SessionInput.nightRun`). A closed folder's work is held back, whichever road
   * the wake takes (2026-10-30, `Counterpart#plainHeldBack`): not in these lines,
   * not claimed, not spent. So is another folder's work, which is told in its own
   * folder (SO1 step 3, 2026-11-07, `Counterpart#plainAway`). The setting is read only when something is due: with
   * no configuration named every folder is on, and one that won't read closes
   * every folder (`writeUpFolders`). Never throws.
   */
  plainFor(input: SessionInput, opts: { readonly cross?: boolean } = {}): PlainLines {
    return this.readingHere(input, () => this.plainRead(input, opts));
  }

  private plainRead(input: SessionInput, opts: { readonly cross?: boolean }): PlainLines {
    const none = { context: "", notices: [], due: [] };
    if (input.at === undefined || input.nightRun === true) return none;
    try {
      // The setting, read at most once, and only when something is due (the
      // settle's fence asks it first when a done row could settle one).
      const read: { on?: FolderOn | undefined } = {};
      const folders = (): FolderOn | undefined => {
        if (!("on" in read)) read.on = this.writeUpFolders();
        return read.on;
      };
      const today = this.counterpart.plainDueToday({ at: input.at, scope: input.scope, folders });
      // Another folder's work that went unsaid crosses once (SO1 step 3 fix round, `Counterpart#plainCrossing`):
      // only where the caller says a person is starting (a session start, a wake the host says is attended),
      // never per prompt (round 3: its cost), and never into a reader with no folder (rule a).
      const at = input.at;
      const crossing =
        opts.cross === true && isDirectoryScope(input.scope)
          ? this.counterpart.plainCrossing({
              at,
              lived: () => {
                const w = crossingWindow(at, PLAIN_CROSS_LOOKBACK_DAYS);
                return readPresence(this.counterpart.store, w.from, w.to).lived;
              },
            })
          : [];
      if (today.length === 0 && crossing.length === 0) return none;
      const on = folders();
      const closed = on === undefined ? new Set<string>() : this.counterpart.plainHeldBack([...today, ...crossing].map((r) => r.memoryId), on, input.scope);
      // Another folder's work waits for its own folder (SO1 step 3, `Counterpart#plainAway`): the same reader Coming up reads.
      const away = this.counterpart.plainAway(today.map((r) => r.memoryId), input.scope, this.chapterExports());
      const held = new Set([...closed, ...away]);
      const told = today.filter((r) => !held.has(r.memoryId));
      // A late beat told here (its own folder, in its grace) is the telling: no crossing beside it.
      const toldIds = new Set(told.map((r) => r.memoryId));
      const due = [...told, ...crossing.filter((r) => !closed.has(r.memoryId) && !toldIds.has(r.memoryId))];
      return {
        context: due.map((r) => `${plainContextLine(r)}\n`).join(""),
        notices: due.map(plainLine),
        due,
        ...(held.size === 0 ? {} : { held: [...held] }),
      };
    } catch {
      return none;
    }
  }

  /**
   * CLAIM plain reminders the delivery is certainly about to show — the latch
   * (`Counterpart.claimPlainReminder`) decides, so of two processes racing for
   * one beat exactly one gets it back. Returns the ones this call claimed, in
   * order; the caller shows only those. Never throws.
   */
  claimPlain(input: SessionInput, due: readonly PlainReminder[]): PlainReminder[] {
    if (input.at === undefined || due.length === 0) return [];
    const at = input.at;
    const claimed = due.filter((r) => {
      try {
        return this.counterpart.claimPlainReminder(r, { at, session: input.sessionId });
      } catch {
        return false;
      }
    });
    if (claimed.length > 0) this.emit("adapter.plain.told", { count: claimed.length });
    if (claimed.length < due.length) this.emit("adapter.plain.lost", { count: due.length - claimed.length });
    return claimed;
  }

  /**
   * IS THE POINTER RETIRED? True under dreaming `auto`, where the nightly run
   * catches up on everything owed (2026-10-11). A setting that will not read
   * keeps the pointer: the safe direction is a session that may be asked.
   */
  writeUpPointerRetired(): boolean {
    try {
      return this.counterpart.dreams.setting() === "auto";
    } catch {
      return false;
    }
  }

  /**
   * THE NEXT-SESSION WRITE-UP'S POINTER (C2) — find the session in this project
   * that ended owing a write-up and was pointed at least recently (oldest first
   * among equals), and point this session at it. Returns the block, or the empty
   * string.
   *
   * `spent` is the bytes the wake and any other ask already take, separators
   * included. **The whole body is fail-open**: a pointer that cannot be
   * composed costs the pointer and never the wake (§1 G7).
   *
   * The marks come before the words, the page writer's order: the progress
   * entry (so the rotation moves on even if nobody fetches), then this
   * session's `writeUpPointer` — the door's evidence that this session may
   * fetch that session's words — then the day's count and the durable outcome.
   * A mark that will not land hands nothing over.
   */
  /**
   * MIGHT A POINTER BE DUE? (PLG1, 2026-12-03.) The hooks door's wake leaves the pointer out (delivering it is
   * its mark) and must know whether a later `wake` would give one, to word its lead line. The same first
   * checks as `deliverWriteUpAsk`, up to "something is owed", and nothing after: no prune, no claim, no
   * record, no event. It errs toward yes (the room and a claim elsewhere are not weighed), the safe side: a
   * yes only keeps the lead line from telling the model not to call `wake`. Never throws (false).
   */
  writeUpPointerMayBeDue(input: SessionInput): boolean {
    try {
      if (this.observer) return false;
      if (input.sessionId.length === 0 || input.nightRun === true) return false;
      if (this.writeUpPointerRetired()) return false;
      const store = this.counterpart.store;
      const dir = store.dir;
      if (readSession(dir, input.sessionId)?.writeUpPointer !== undefined) return false;
      const today = this.counterpart.self.calendarToday();
      const spentToday =
        store.getMeta(WRITE_UP_ASK_DATE_KEY) === today ? Number(store.getMeta(WRITE_UP_ASK_COUNT_KEY) ?? "0") : 0;
      if (spentToday >= TUNABLES.WRITE_UP_ASKS_PER_DAY) return false;
      const plan = writeUpPlan({ store, spans: this.counterpart.spans });
      const zone = store.zone();
      const folders = this.writeUpFolders();
      const owed = owedWriteUps(plan, dir, input.scope, this.nowFn(), {
        exclude: input.sessionId,
        progress: readWriteUpProgress(store),
        pointedToday: (at) => calendarDate(at, zone) === today,
        ...(folders === undefined ? {} : { folders }),
      });
      return owed.length > 0;
    } catch {
      return false;
    }
  }

  deliverWriteUpAsk(
    input: SessionInput,
    spent: number,
    opts: { limit?: number; cost?: (text: string) => number; beside?: string; label?: string } = {},
  ): string {
    try {
      // Never under observer: an instrument asks nobody to write into a store
      // it may not write, and has no registry mark to remember that it did.
      if (this.observer) return "";
      if (input.sessionId.length === 0 || input.nightRun === true) return "";
      // RETIRED WHERE THE NIGHT CATCHES UP (2026-10-11): under dreaming `auto`
      // the nightly run writes up everything owed, in any directory, and
      // `counterparts catch-up` does it on demand — so a new session no longer
      // spends its start on another session's words, out of order. Under `ask`
      // or `off` no night runs, and the pointer is still the way an ended
      // session in a quiet folder gets written up.
      if (this.writeUpPointerRetired()) {
        this.emit("adapter.writeup.skipped", { reason: "night-catches-up" });
        return "";
      }
      const store = this.counterpart.store;
      const dir = store.dir;
      // ONE PER SESSION. A compaction re-fires SessionStart, and the record
      // carries the mark forward (`sessions.ts#recordSession`).
      const record = readSession(dir, input.sessionId);
      if (record?.writeUpPointer !== undefined) return "";
      // THE DAY'S ALLOWANCE, before anything is read — a spent day costs two
      // meta reads and nothing else.
      const today = this.counterpart.self.calendarToday();
      const spentToday =
        store.getMeta(WRITE_UP_ASK_DATE_KEY) === today ? Number(store.getMeta(WRITE_UP_ASK_COUNT_KEY) ?? "0") : 0;
      if (spentToday >= TUNABLES.WRITE_UP_ASKS_PER_DAY) {
        this.emit("adapter.writeup.skipped", { reason: "asks-spent", today: spentToday });
        return "";
      }
      const now = this.nowFn();
      const plan = writeUpPlan({ store, spans: this.counterpart.spans });
      // Entries whose session stopped owing some other way go first.
      pruneWriteUpProgress(store, plan);
      const inFlight = readWriteUpProgress(store);
      const zone = this.counterpart.store.zone();
      const folders = this.writeUpFolders();
      const owed = owedWriteUps(plan, dir, input.scope, now, {
        exclude: input.sessionId,
        progress: inFlight,
        pointedToday: (at) => calendarDate(at, zone) === today,
        ...(folders === undefined ? {} : { folders }),
      });
      // Full write-ups come first (`owedWriteUps`), so a SMALL one is pointed
      // at only when no full one is waiting: it takes what is left of the
      // day's allowance.
      const first = owed[0];
      if (first === undefined) return "";
      const { held, here, short } = first;
      // THIS PROJECT'S WORDS ONLY (MAJOR 6).
      const entries = writeUpEntries(this.counterpart.spans, { session: held.session, scopes: [here] });
      if (entries.length === 0) return "";
      const key = progressKey(held.session, here);
      const progress = inFlight[key];
      const chunk = progress?.chunk ?? WRITE_UP_PART_BYTES;
      // ONCE THE LAST PART HAS COME BACK (`answer` set, the mark still to
      // land), the count is frozen: the words now read as kept, their marks
      // lengthen the text, and a recount could find a part that was never
      // served (re-review, m-B). The fetch finishes the mark.
      const finished = progress !== undefined && progress.answer !== undefined;
      const cut = finished ? [] : writeUpPartsDated(entries, chunk);
      if (!finished && cut.length === 0) return "";
      const partsCount = finished ? progress.parts : cut.length;
      const done = finished ? progress.parts : Math.min(progress?.done ?? 0, partsCount);
      // THE PART THE DOOR WILL HAND OVER (review of #435): it passes over parts
      // with nothing unwritten (`firstUnwrittenPart`), so the pointer names that
      // part and counts only what a reader will be handed.
      const next = finished ? Math.min(done + 1, partsCount) : firstUnwrittenPart(cut, Math.min(done + 1, partsCount));
      const left = cut.slice(next - 1).filter((p, i, rest) => p.unwritten > 0 || i === rest.length - 1);
      const text = writeUpPointer({
        waiting: owed.length,
        ended: held.session,
        endedOn: calendarDate(held.clockFrom, this.counterpart.store.zone()),
        bytes: left.reduce((n, p) => n + Buffer.byteLength(p.text, "utf8"), 0),
        part: next,
        of: partsCount,
        live: input.sessionId,
        short,
      });
      const bytes = (opts.cost ?? ((t: string): number => Buffer.byteLength(t, "utf8")))(`\n\n${text}`);
      const limit = opts.limit ?? TUNABLES.HOST_OUTPUT_CHARS;
      const room = limit - spent;
      const outcome = (o: "pointed" | "deferred", reason?: string): void => {
        saveWriteUpPointer(store, {
          at: now,
          date: today,
          outcome: o,
          ...(reason === undefined ? {} : { reason }),
          need: bytes,
          room,
          ...(limit === TUNABLES.HOST_OUTPUT_CHARS ? {} : { limit }),
          ...(opts.beside === undefined || opts.beside.length === 0 ? {} : { beside: opts.beside }),
        });
      };
      if (bytes > room) {
        // DEFERRED, never truncated: nothing is claimed, so the next start in
        // this project is pointed instead — and the deferral is DURABLE, so
        // doctor can say the wake is too full and by how much.
        this.emit("adapter.writeup.deferred", { reason: "host-cap", need: bytes, room });
        // WHICH MOMENT gave way is the host's word for it (2026-09-30): Claude
        // Code's SessionStart, or Desktop's `wake` tool result.
        this.noteDeliveryWarning(ENVELOPE_GAVE_WAY_EVENT, { hook: opts.label ?? "session-start", part: "pointer", need: bytes, room }, input);
        outcome("deferred", "host-cap");
        return "";
      }
      // SAVED INSIDE ONE TRANSACTION THAT RE-READS THE MAP (review of #308): a
      // claim the nightly run took since `inFlight` was read — its `claim` and
      // `upTo` — is kept, never overwritten from the stale copy, and a subject
      // another writer now holds is not pointed at: the pointer defers.
      let heldElsewhere = false;
      const saved = updateWriteUpProgress(store, (all) => {
        heldElsewhere = claimedByOther(all, held.session, input.sessionId, now) !== null;
        if (heldElsewhere) return false;
        const cur = all[key];
        all[key] = {
          ...(cur ?? {}),
          chunk: cur?.chunk ?? chunk,
          parts: partsCount,
          done: Math.min(cur?.done ?? done, partsCount),
          handedAt: now,
        };
        return true;
      });
      if (heldElsewhere) {
        this.emit("adapter.writeup.deferred", { reason: "claimed", need: bytes, room });
        return "";
      }
      const marked =
        saved &&
        recordSession(dir, {
          sessionId: input.sessionId,
          scope: input.scope,
          phase: "start",
          at: now,
          writeUpPointer: held.session,
          ...this.recordStamp(),
        }) !== null;
      if (!marked) {
        this.emit("adapter.writeup.deferred", { reason: "mark-unwritten", need: bytes, room });
        outcome("deferred", "mark-unwritten");
        return "";
      }
      try {
        if (store.getMeta(WRITE_UP_ASK_DATE_KEY) !== today) store.setMeta(WRITE_UP_ASK_DATE_KEY, today);
        store.setMeta(WRITE_UP_ASK_COUNT_KEY, String(spentToday + 1));
      } catch {
        /* a lost count is never a lost hook (§5 G2) */
      }
      outcome("pointed");
      this.emit("adapter.writeup.ask", {
        ended: held.session,
        part: next,
        of: partsCount,
        bytes,
        owed: owed.length,
        short,
      });
      return text;
    } catch (err) {
      // DURABLE since 2026-09-30: whether a session was ever offered its
      // write-up is a fact a later reading needs, and this ring dies with the hook.
      this.record(WRITE_UP_FAILED_EVENT, input, { code: codeOf(err) });
      return "";
    }
  }

  // ── the turn ───────────────────────────────────────────────────────────────

  /**
   * RECALL FOR THIS TURN — the composed recall, all three borrowed channels
   * bound by the composition root, with today's date so the temporal channel
   * exists — and its durable row. The budget is the host's to size: what its
   * envelope leaves once everything else it carries is measured (Claude Code:
   * `hooks.ts#recallRoom`); undefined is recall's own default.
   */
  recallTurn(
    input: SessionInput,
    text: string,
    opts: {
      budgetBytes?: number;
      withhold?: ReadonlySet<string>;
      noCues?: boolean;
      /** Who started this turn, as the host reads it (N1, 2026-10-25): `person`
       *  (an attended session, a prompt no host frame opens), `host` (attended,
       *  but a hand-back, a task notice or a peer's message started it) or
       *  `unattended`. Recorded on the row only; absent where the host cannot say. */
      startedBy?: "person" | "host" | "unattended";
    } = {},
  ): ReturnType<Counterpart["recallForTurn"]> {
    const config = this.configPath;
    const result = this.counterpart.recallForTurn(
      {
        sessionId: input.sessionId,
        text,
        ...(opts.budgetBytes === undefined ? {} : { budgetBytes: opts.budgetBytes }),
        // A NAMED TRANSCRIPT THAT WOULD NOT READ (review of #523): whether the
        // conversation compacted is unknown, so the echo skip stands down for
        // the turn (an empty echo set) rather than hiding the whole session's
        // memories — failing open, toward showing.
        ...(input.turnsUnread === true ? { echo: new Set<string>() } : {}),
      },
      {
        ...(input.at === undefined ? {} : { at: input.at }),
        // Said outright this turn, so not ALSO handed over as a quiet cue.
        ...(opts.withhold === undefined ? {} : { withhold: opts.withhold }),
        // The headless nightly run's prompt (2026-10-12): no day's cue is
        // handed to it, so none of the person's fires is spent at 00:19.
        // And a turn the host says no person started (review of #453).
        ...(input.nightRun === true || opts.noCues === true ? { noCues: true } : {}),
        // THE ECHO SKIP'S WINDOW (2026-10-19, feedback-loop part C): what this
        // session wrote since its last compaction is still in its context, so
        // ambient recall does not hand it back. Without a compaction, the
        // whole session; its start (the registry's) only bounds the read.
        ...this.echoWindow(input),
        // Context priming (2026-10-19): this directory's handoffs are part of
        // what is open here.
        ...(typeof input.scope !== "string" || input.scope.length === 0 ? {} : { scope: input.scope }),
        // What a named id may not carry across (FI1, 2026-10-30): the folder
        // setting, read only on a turn with one to ask about.
        ...(config === undefined || config.length === 0 ? {} : { foldersOn: () => foldersOn(scopesPath(config)) }),
        // SO1 step 4's relevance lane: only a turn a person started may raise what
        // waits on them; the folder setting as the wake reads it.
        ...(opts.startedBy === "person" && input.nightRun !== true ? { attended: true, exportsFrom: this.chapterExports() } : {}),
        // Session arms (`core/recall/arms.ts`): only a store whose configuration opted in.
        // Never a night run's turn (review of #886): no person, no session to compare.
        ...(this.config.sessionArms === true && input.nightRun !== true ? { arms: true } : {}),
      },
    );
    const decision = result.decision;
    // The recall block states its own sentinel too, and nothing checks it: the
    // line that used to hold it was the same dead `Map` the wake's expectation
    // lived in. A recall-arrival check would need the same shape as the wake's
    // — a persisted expectation and a turn-scoped read — and is an open ask
    // (claude-code INTERFACE-GAPS §11), not a thing this row can pretend to.
    this.record(RECALL_DELIVERED_EVENT, input, {
      reason: decision.reason,
      surfaced: decision.surfaced.length,
      footnotes: decision.footnotes.length,
      // The beliefs slot's lines (lane E): a turn may hand over these alone.
      beliefs: decision.beliefs?.shown.length ?? 0,
      bytes: decision.bytes,
      budget: decision.budgetBytes,
      observer: decision.observer,
      // A turn that ran past the latency line and was shown anyway (LT1,
      // 2026-10-30). Absent on a turn on time, to keep the row small.
      ...(decision.lateMs > 0 ? { lateMs: decision.lateMs } : {}),
      // WHERE the semantic channel's input came from, on the row a coverage
      // watch can read out of the store tomorrow. `semantic: "none"` on every
      // real turn is exactly the finding this PR closes. Since 2026-10-19 a
      // turn the lag never reached (first prompt, stale row) reads `in-line`
      // (or `in-line-skipped` past the vector-count guard). Since 2026-10-25,
      // with `recall.SEMANTIC_THIS_TURN` on, every turn that can reads
      // `in-line`, and `lagged` means it could not (past the guard, with the
      // worker's fresh row as the fallback). The worker's own health is its
      // `adapter.semantic.lag` rows. With the switch off, `in-line` on a
      // session's later turns is the lag falling behind, by name.
      semantic: decision.semanticSource,
      semanticFrom: decision.semanticFromTurn,
      // Which window the echo skip counted from (part C): `compaction` when
      // the host said this session compacted, `unread` when its transcript
      // would not read (no skip), else `session`. The count is on the
      // decision row (`echoSkipped`).
      echoWindow: input.turnsUnread === true ? "unread" : input.compactedAt === undefined ? "session" : "compaction",
      echoSkipped: decision.echoSkipped,
      projectSkipped: decision.projectSkipped,
      crossProjectLifted: decision.crossProjectLifted,
      // WHAT STOPPED A MEMORY (N1, 2026-10-25, observation only): the decision
      // row's counts, flat, beside the skips above, so a week's read of the
      // turns a person started is one table (`startedBy`). The near miss's
      // margin is on the decision row (`nearMiss.margin`); `turn` joins the two.
      // Absent with `recall.STOP_COUNTS` off, as on the decision row.
      turn: decision.turn,
      ...(decision.nearMiss === undefined
        ? {}
        : {
            habituationCut: decision.habituationCut ?? 0,
            nearMissCount: decision.nearMiss.count,
            capped: decision.capped ?? 0,
            budgetTrimmed: decision.budgetTrimmed ?? 0,
            inhibited: decision.inhibited ?? 0,
          }),
      ...(opts.startedBy === undefined ? {} : { startedBy: opts.startedBy }),
    });
    return result;
  }

  /**
   * WHO THIS PROMPT NAMES (PEOPLE-2; `core/person-cards-show.ts`): their cards,
   * in the room the host has left once everything else on the turn is placed.
   * Only a prompt a person typed: "" for one relayed from another session, an
   * agent or a notification, for a session nobody attends, and with the store's switch off.
   */
  personCardsNamed(input: SessionInput, text: string, recalled: ReturnType<Counterpart["recallForTurn"]>, room: number, startedBy: "person" | "host" | "unattended"): string {
    if (input.nightRun === true || startedBy !== "person" || !(room > 0) || cardsShow(this.counterpart.store) === "off") return "";
    const foldersOn = this.writeUpFolders();
    return namedCards(this.counterpart, {
      text,
      session: input.sessionId,
      room,
      turn: recalled.decision.turn,
      beside: recalled.injection,
      scope: input.scope,
      ...(foldersOn === undefined ? {} : { foldersOn }),
    });
  }

  /**
   * The echo skip's window for this turn (part C): `echoSince` when the host
   * reported a compaction, and the session's registry start as a read bound
   * (`sessionFrom`) — never a filter, because a memory written before the
   * record existed is still this session's. Never throws: an unread registry
   * is no bound, the whole session's rows.
   */
  private echoWindow(input: SessionInput): { echoSince?: number; sessionFrom?: number } {
    let sessionFrom: number | undefined;
    try {
      if (input.sessionId.length > 0) sessionFrom = readSession(this.counterpart.store.dir, input.sessionId)?.startedAt;
    } catch {
      sessionFrom = undefined;
    }
    return {
      ...(input.compactedAt === undefined ? {} : { echoSince: input.compactedAt }),
      ...(sessionFrom === undefined ? {} : { sessionFrom }),
    };
  }

  // ── the boundary ───────────────────────────────────────────────────────────

  /**
   * Capture and record the boundary. ONE function for every session-ending
   * path a host has, so a path added later cannot accidentally get a different
   * shape (claude-code G3). `label` is the host's own name for the event, and
   * is what the rows record as `hook`.
   *
   * THE APPENDER. Microseconds, no model call, no judgment — and it cannot throw
   * into the host, because `SpanBuffer.capture` swallows its own failures and
   * the host adapter's guard catches anything above it (§2 G1/G12).
   */
  captureBoundary(label: string, kind: BoundaryKind, input: SessionInput): BoundaryCapture {
    // THE HEADLESS NIGHTLY RUN CAPTURES NOTHING (2026-09-29): its turns are the
    // launch prompt and the run's own tool calls — sleep, not lived — and a
    // session with no captured text owes no write-up (`remember/owes.ts`).
    const turns = input.nightRun === true ? [] : (input.turns ?? []);
    // THE STRETCH THIS MEMORY WAS TOLD NOT TO HAVE, sealed before anything is
    // captured. After a `sealed` the ordinary capture below reads NOTHING_NEW;
    // after a `failed` it does not run at all, because a cursor that would not
    // move is a boundary with no way to tell what is new from what was lived
    // outside this memory — and an append lands before a cursor write does.
    const seal = this.sealJoinedLate(label, input, turns);
    // A PAUSE HOLDS (PC1, 2026-12-07): every stretch whose prompt was typed
    // while memory was paused or off — no on-marker — is handed to capture as
    // empty placeholders, so the cursor passes it and no byte of it lands.
    const gate = seal === "none" ? this.gatePrompts(input, turns) : { turns, refused: new Set<number>(), refusedPrompts: 0 };
    // The session is over: no ask will carry a pause note now (PC2b).
    if (label === "session-end") this.takePauseNote(input.sessionId);
    // G10/G11 computed side by side: capture takes EVERYTHING conversational
    // including host-injected context; pacing counts only what the user said.
    const captured: CaptureResult =
      seal === "failed" || gate.failed === true
        ? {
            captured: false,
            reason: "IO_FAILED",
            spans: [],
            deduped: 0,
            excluded: turns.length,
            cursorBefore: 0,
            cursorAfter: 0,
          }
        : this.counterpart.captureSpans({
            session: input.sessionId,
            scope: input.scope,
            turns: gate.turns,
          });
    const record = this.counterpart.boundary({
      session: input.sessionId,
      scope: input.scope,
      kind,
    });
    // Reference resolution (recall §9.2) over the SAME slice capture just took:
    // the cursor is the one authority on what is new, for credit as for spans.
    this.creditAtBoundary(
      gate.refused.size === 0
        ? input
        : {
            ...input,
            turns: gate.turns,
            expansions: (input.expansions ?? []).filter((e) => !gate.refused.has(e.atTurn - 1) && !gate.refused.has(e.atTurn)),
          },
      captured.cursorBefore,
      captured.cursorAfter,
    );
    this.record(BOUNDARY_EVENT, input, {
      hook: label,
      kind: record.kind,
      captured: captured.captured,
      reason: captured.reason,
      spans: captured.spans.length,
      deduped: captured.deduped,
      excluded: captured.excluded,
      // What the host's reader held back, beside what capture refused:
      // `type=n` pairs, sorted (`heldField`). Absent when nothing was held.
      ...heldField(input.held),
      cursorBefore: captured.cursorBefore,
      cursorAfter: captured.cursorAfter,
      ask: record.askRaised,
      // The DURABLE half of `adapter.scope.joined-late`: the boundary row is
      // the one durable name a boundary already has, and this is a fact about
      // THIS boundary. A row that says `joinedLate: true, captured: false` is
      // the whole evidence that a stretch was sealed rather than lost.
      joinedLate: seal !== "none",
      // PC1: how many typed prompts this boundary refused for want of an
      // on-marker. Absent when none: a mismatch between what the prompt hook
      // saw and what the host wrote would otherwise stop capture silently.
      ...(gate.refusedPrompts === 0 ? {} : { refusedPrompts: gate.refusedPrompts }),
      // Of those, how many a marker with their words bound but that were sent
      // past `PROMPT_MARK_WINDOW_MS` (PC2): a window refusal, not a pause.
      ...(gate.refusedLate === undefined ? {} : { refusedLate: gate.refusedLate }),
    });
    return { reason: captured.reason, spansAppended: captured.spans.length };
  }

  /**
   * THE ON-MARKER (PC1, 2026-12-07). Called by a host's prompt hook, which
   * only reaches here when the folder is on: a paused or off folder returns
   * before any adapter exists (`bin/hook.ts`), and an observer writes nothing
   * (`SpanBuffer#mutate`). So the marker's existence IS the evidence that
   * memory was on when this prompt was typed.
   *
   * `from` bounds what the marker can vouch for: the first typed prompt at or
   * after it. Usually the host has not yet written this prompt (the turn list
   * ends before it); if it has — the list ends in a typed prompt with these
   * same words — `from` is that prompt's own index.
   *
   * SAME WORDS ARE NOT ENOUGH (2026-12-22): "continue", cut off before any
   * reply, "continue" again also ends the list that way, and the second is the
   * one this marker is for. So the earlier one must also have been
   * sent within `PROMPT_MARK_WINDOW_MS` of now, and not inside this event's
   * latest pause (`scopes.ts#lastPause`). Otherwise the marker is for the prompt still to land, `repeat`.
   * PC1 bound by words and place alone because nobody had measured when the
   * host stamps an entry; PC2 did, and put the window in the matcher only.
   * In doubt nothing new is kept: an earlier one with no time gets no marker,
   * and an absorbed one (its time is not asked here) takes it and vouches for nothing.
   *
   * No marker for an empty prompt or the nightly run (which captures nothing).
   * Never throws into the host.
   */
  notePrompt(input: SessionInput): void {
    if (this.observer || input.nightRun === true || input.sessionId.length === 0) return;
    const text = input.prompt ?? "";
    if (text.trim().length === 0) return;
    try {
      const turns = input.turns ?? [];
      const key = promptKey(text);
      const now = this.counterpart.spans.now();
      const pause = lastPause(this.scope, now);
      let from = turns.length;
      let repeat = false;
      let last = -1;
      // The newest typed OR absorbed prompt: if the host already wrote this one,
      // the marker binds to it, not to a later prompt with the same words.
      for (let i = turns.length - 1; i >= 0; i--) {
        if (turns[i]?.prompt !== undefined || turns[i]?.absorbed !== undefined) {
          last = i;
          break;
        }
      }
      if (last >= 0 && (turns[last]?.prompt?.key ?? turns[last]?.absorbed?.key) === key) {
        const entry = turns[last]?.entry;
        const tailIsIt = turns.slice(last + 1).every((t) => entry !== undefined && t.entry === entry);
        if (tailIsIt) {
          const start = turns[last]?.prompt;
          const sent = start?.sentAt ?? start?.at;
          if (start !== undefined && sent === undefined) return;
          const old = sent !== undefined && (now - sent > PROMPT_MARK_WINDOW_MS || (pause !== undefined && sent >= pause.from && sent < pause.to));
          if (old) repeat = true;
          else from = last;
        }
      }
      this.counterpart.spans.markPrompt({ session: input.sessionId, scope: input.scope, key, from, ...(repeat ? { repeat: true as const } : {}), ...(pause === undefined ? {} : { pause }) });
    } catch {
      /* a marker that could not be written refuses that prompt's stretch later: the safe direction */
    }
  }

  /**
   * WHICH STRETCHES MAY BE CAPTURED (PC1). A stretch runs from a typed prompt
   * (`HostTurn.prompt`) to the next; turns behind the cursor count, because a
   * pre-compaction mid-turn leaves the cursor inside one. A stretch is KEPT when:
   *
   *   - no typed prompt governs it (a host reader that tags none, a legacy
   *     line, what stands before the first prompt): the old Stop-only rule;
   *   - its prompt was written before this store began keeping markers
   *     (`SpanBuffer#promptMarksSince`): pre-marker text, the old rule;
   *   - an on-marker vouches for it: its key matches, and this prompt is the
   *     first typed prompt at or after the marker's `from`.
   *
   * and it does not follow a prompt absorbed into the turn that was typed
   * inside a pause (`pausedRides`).
   *
   * Anything else is REFUSED: replaced by an empty `tool` placeholder (which
   * `enters()` refuses) so the list keeps its length, the cursor passes it,
   * and it is never captured later. A prompt typed while paused is the owner
   * saying "not this", whenever its boundary lands.
   */
  protected gatePrompts(
    input: SessionInput,
    turns: readonly HostTurn[],
  ): { turns: readonly HostTurn[]; refused: Set<number>; refusedPrompts: number; refusedLate?: number; failed?: true } {
    const none = { turns, refused: new Set<number>(), refusedPrompts: 0 };
    if (this.observer || input.sessionId.length === 0 || turns.length === 0) return none;
    if (!turns.some((t) => t.prompt !== undefined || t.absorbed?.sentAt !== undefined)) return none;
    try {
      const spans = this.counterpart.spans;
      const cursor = spans.cursor(input.scope, input.sessionId);
      if (cursor >= turns.length) return none;
      const since = spans.promptMarksSince();
      if (since === null) return none;
      const starts: number[] = [];
      turns.forEach((t, i) => {
        if (t.prompt !== undefined) starts.push(i);
      });
      // Throws on a marker file that will not read: the gate fails closed below.
      const marks = spans.promptMarks(input.scope, input.sessionId);
      const { vouched, late } = matchMarks(turns, marks);
      const rides = pausedRides(turns, marks, pausesIn(this.configPath ? scopesPath(this.configPath) : undefined, spans.now()), input.scope);
      const refused = new Set<number>();
      const refusedStarts = new Set<number>();
      let governing = -1;
      for (const s of starts) {
        if (s > cursor) break;
        governing = s;
      }
      const out: HostTurn[] = [...turns];
      for (let i = Math.max(0, cursor); i < turns.length; i++) {
        if (turns[i]?.prompt !== undefined) governing = i;
        const start = turns[governing]?.prompt;
        const kept = start === undefined || (start.at !== undefined && start.at < since) || vouched.has(governing);
        const by = kept ? rides.get(i) : governing;
        if (by === undefined) continue;
        refused.add(i);
        // Counted once: at the boundary whose slice holds the prompt itself.
        if (by >= cursor) refusedStarts.add(by);
        out[i] = { role: "user", text: "", source: "tool" };
      }
      if (refused.size === 0) return none;
      this.emit(PROMPT_REFUSED_EVENT, { prompts: refusedStarts.size, turns: refused.size });
      // Paused is decided by time against the resume, whatever the matcher said;
      // a refusal both late and paused counts as paused (round 2 of #974).
      const paused = this.notePausedStretch(input.sessionId, [...refusedStarts].map((i) => ({ i, p: turns[i]?.prompt ?? turns[i]?.absorbed })), marks);
      const refusedLate = [...refusedStarts].filter((i) => late.has(i) && !paused.has(i)).length;
      return { turns: out, refused, refusedPrompts: refusedStarts.size, ...(refusedLate === 0 ? {} : { refusedLate }) };
    } catch {
      // A gate that could not decide captures NOTHING at this boundary and
      // leaves the cursor where it is, as a failed seal does: the next boundary
      // decides again. Refusing is the safe direction; losing is not.
      return { ...none, failed: true };
    }
  }

  /**
   * WHAT THE MODEL IS TOLD AFTER A RESUME (PC2b, 2026-12-07). The gate keeps
   * paused text out of capture, but the model can still see it on screen and
   * write it into memory through `session_end` or `remember`. So when this
   * boundary refused prompts sent BEFORE the folder's current on-setting began
   * (the registry entry's `since`: the resume), the session gets one pending
   * note, from the first such prompt to the resume; the next Stop ask carries
   * it once (`takePauseNote`). Only real evidence of a pause counts: a `!` line
   * (`NEVER_VOUCHED`) or a prompt whose words the hook and the file gave
   * differently, sent while on, is no pause. A folder whose on-setting is
   * inherited from a parent set on long before says nothing (it cannot tell).
   * Never throws.
   */
  protected notePausedStretch(
    session: string,
    starts: readonly { readonly i: number; readonly p: PromptStart | undefined }[],
    marks: readonly { readonly at?: number; readonly from: number }[] = [],
  ): Set<number> {
    const out = new Set<number>();
    try {
      if (session.length === 0 || stanceOfMode(this.scope.mode) !== "on") return out;
      const since = onSince(this.scope);
      if (!Number.isFinite(since)) return out;
      // A prompt with a send time and SOME marker beside it was typed while on
      // (its words and the hook's differed): no pause. Then only an explicit
      // `--on` over an on folder can still look like a resume (NOTES, PC2).
      // Its own marker: one that could have been written for it (`from` at or
      // before it) close to when it was sent. A later prompt's has a later `from`.
      const markedNear = (i: number, sent: number): boolean =>
        marks.some((m) => m.from <= i && m.at !== undefined && Math.abs(m.at - sent) <= MARKED_NEAR_MS);
      const hits = starts.filter(
        ({ i, p }) =>
          p !== undefined &&
          p.key !== NEVER_VOUCHED &&
          (p.sentAt ?? p.at) !== undefined &&
          (p.sentAt ?? p.at ?? since) < since &&
          (p.sentAt === undefined || !markedNear(i, p.sentAt)),
      );
      for (const { i } of hits) out.add(i);
      const paused = hits.map(({ p }) => p as PromptStart);
      if (paused.length === 0) return out;
      const from = Math.min(...paused.map((p) => p.sentAt ?? p.at ?? since));
      this.counterpart.store.updateMeta(`${PAUSE_NOTE_PREFIX}${session}`, (raw) => {
        const was = readPauseNote(raw);
        // A note still waiting is widened, never replaced: a second pause and
        // resume before any ask keeps the first range's start and runs to the
        // newest resume (fix round of #974, S3). A told note was deleted.
        // Overlapping or separate pauses make one range: it may cover on turns
        // between them, and asking the model to leave out a little too much is intended.
        const note: PauseNote = was === null ? { from, to: since } : { from: Math.min(was.from, from), to: Math.max(was.to, since) };
        return JSON.stringify(note);
      });
    } catch {
      /* a note that could not be written is a request not made; capture already held */
    }
    return out;
  }

  /**
   * The pending pause note for this session, taken: returned once and deleted
   * (PC2b). Null when there is none. Never throws.
   */
  takePauseNote(session: string): PauseNote | null {
    if (this.observer || session.length === 0) return null;
    try {
      let taken: PauseNote | null = null;
      this.counterpart.store.updateMeta(`${PAUSE_NOTE_PREFIX}${session}`, (raw) => {
        taken = readPauseNote(raw);
        return taken === null ? raw : null;
      });
      return taken;
    } catch {
      return null;
    }
  }

  /**
   * THE RETROACTIVE-CAPTURE GUARD (PR #92 review, F1) — the one place a
   * directory that was `off` can still lose its silence.
   *
   * A session that lived under `off` or `paused` wrote NOTHING: no session
   * record, because the hook process returned before a store was opened, and no
   * span cursor for the same reason. Turn the directory back on mid-session —
   * `counterparts scope . --resume`, or the `scope` tool, which is deliberately
   * the one tool that answers in an off directory — and the next boundary sees
   * a cursor of 0 against a transcript holding the WHOLE off conversation. It
   * would deposit all of it. Measured on this branch before this guard: six
   * marker hits in the buffer after the flip.
   *
   * So a boundary that finds NO SESSION RECORD and a cursor still at 0 treats
   * the stretch as somebody else's: it advances the cursor to the end of what
   * it can see, deposits nothing, and records that it did. What follows the
   * flip is captured normally, because the cursor now starts there.
   *
   * **How the cursor moves without a deposit.** `SpanBuffer.capture` advances
   * to `turns.length` when nothing in the slice is capture-eligible
   * (`remember/spans.ts`, the ALL_EXCLUDED arm: "still advance, or the same
   * tool output is re-scanned forever"). So the seal hands it `turns.length`
   * PLACEHOLDERS whose source is `tool` — `enters()` refuses them — and the
   * real turns are never passed to the core at all. That is the only
   * adapter-reachable way to set a cursor today; a `SpanBuffer.sealCursor` in
   * core would be the honest one, and is named in the PR as a core ask.
   *
   * Three conditions, each load-bearing:
   *   - **not an observer**: an observer captures nothing and writes no session
   *     record anyway, and a cursor it cannot write would make the seal a lie.
   *     An `off → observer → on` session is therefore still sealed at the first
   *     boundary after it reaches `on` — the observer stretch left no record.
   *   - **no session record**: the positive evidence that SessionStart ran
   *     inside this memory. It is what a live session has and an off one does not.
   *   - **cursor still 0**: a record PRUNED out from under a long-lived session
   *     (seven days, `sessions.ts`) leaves a cursor behind; that session has
   *     been captured all along and must not lose the turns since its last
   *     boundary.
   */
  protected sealJoinedLate(
    label: string,
    input: SessionInput,
    turns: readonly HostTurn[],
  ): "none" | "sealed" | "failed" {
    if (this.observer) return "none";
    if (input.sessionId.length === 0) return "none";
    try {
      if (readSession(this.counterpart.store.dir, input.sessionId) !== null) return "none";
      if (this.counterpart.spans.cursor(input.scope, input.sessionId) !== 0) return "none";
    } catch {
      // A registry or a cursor this cannot read is not a reason to fail a hook
      // (§5 G2). The quiet answer here is the ordinary path.
      return "none";
    }
    const placeholders: CapturedTurn[] = turns.map(() => ({
      role: "user",
      text: "",
      source: "tool",
    }));
    const sealed = this.counterpart.captureSpans({
      session: input.sessionId,
      scope: input.scope,
      turns: placeholders,
    });
    const moved = sealed.cursorAfter === turns.length;
    this.emit(SCOPE_JOINED_LATE_EVENT, {
      hook: label,
      mode: this.scope.mode,
      turns: turns.length,
      cursor: sealed.cursorAfter,
      sealed: moved,
      reason: sealed.reason,
    });
    // THE ORDER IS THE SAFETY. The cursor moves first and the session record is
    // written only if it did: a record written beside a cursor that stayed at 0
    // would make the NEXT boundary read this session as an ordinary one and
    // deposit the whole off stretch after all. A seal that could not move the
    // cursor leaves no record either, so the next boundary tries again.
    if (!moved) return "failed";
    // The session becomes bindable HERE, at the first boundary inside the
    // memory — `pre-compact` never calls `noteSession`, and a session with no
    // record is a session the MCP tools refuse.
    this.noteSession("boundary", input);
    return "sealed";
  }

  /**
   * THE CREDIT SEAM — the consumer recall INTERFACE-GAPS §5 said had no home.
   *
   * Assistant `conversation` turns and deliberate-recall calls from the new
   * slice go to `Counterpart.creditReferences`, which decides (`reference.ts`)
   * and credits (`resolveUses`). One durable row per boundary, `recall.credit`,
   * with a `reason` the daily's readers split on: `credited` is the signal the
   * `memory.reinforced` watch turns green on; `failed` and `budget-exceeded`
   * are the ones to alarm on. A boundary that credits nothing still leaves its
   * row (`nothing-to-credit` / `no-candidates`) — silence must never masquerade
   * as health, and a seam that only wrote rows when it worked would be the ring
   * this repo already learned from (I32).
   *
   * Never fails the boundary: telemetry may not fail the host (§1 G7), and a
   * credit that could not be decided is a `failed` row, not a lost capture.
   */
  protected creditAtBoundary(input: SessionInput, from: number, to: number): void {
    const started = this.nowFn();
    // Read before the try: the failed row carries the day too.
    const day = this.counterpart.store.livedDay();
    const turns = input.turns ?? [];
    const slice = turns.slice(Math.max(0, from), Math.max(from, to));
    const assistantTurns = slice
      .filter((t) => t.role === "assistant" && (t.source === undefined || t.source === "conversation"))
      .map((t) => t.text);
    // Half-open on the left: a call positioned AT `from` sat before the first
    // new turn and belonged to the previous slice, which already judged it.
    const raw = (input.expansions ?? [])
      .filter((e) => e.atTurn > from && e.atTurn <= to)
      .flatMap((e) => [...e.ids]);
    // G50: a handle the recall tool RESOLVED becomes the id it resolved to.
    // The transcript still decides WHICH handles and WHEN; what it cannot say is
    // whose answer resolved them, so the translation is filtered to THIS
    // PROJECT's resolutions — the same `sameScope` comparison the MCP server
    // already trusts to bind a session. Without it the log hands this boundary
    // the last answer anyone anywhere got, including a resolution this session
    // was refused (a title gone ambiguous) or never asked for at all.
    // A handle nobody resolved in this scope still counts `unresolvedHandles`.
    //
    // The SECOND filter is this session's own start, out of the same registry
    // (`sessions.ts`): a project is a place, not a conversation, so one
    // directory's table also holds last week's answers, and a resolution
    // recorded before this session existed cannot be an answer to anything this
    // session asked. A session whose first hook event is this very Stop has no
    // record yet — the capture runs before the Stop's `noteSession("boundary")`
    // — and gets no floor; that is under-credit's direction only in the sense
    // that it does not tighten, and it is the residual §9 records.
    //
    // The file is read only when there is something to translate — and the row
    // says which of those two it was. `resolvedHandles: 0` alone cannot tell an
    // idle table from a dead one, which is the exact shape of I32's failure.
    //
    // ALL OF IT INSIDE THE TRY. The first draft translated before the try, which
    // meant any throw on this path cost the boundary its row entirely — and a
    // seam that only writes rows when it works is the ring I32 is named for.
    // Only the `expansionsRead` declaration, which cannot throw, sits outside,
    // so the `failed` row can still say how far the read had got.
    let expansionsRead: ExpansionsRead | "not-read" = "not-read";
    try {
      let resolutions = new Map<string, string | null>();
      // Carried off the read rather than fetched again: the key a handle lands
      // on is the store's salt plus the handle (G58), and the two halves of one
      // lookup must not be able to disagree about which salt that was.
      let salt = "";
      if (raw.length > 0) {
        const dataDir = this.counterpart.store.dir;
        const sessionStartedAt = readSession(dataDir, input.sessionId)?.startedAt;
        const read = readHandleResolutions(dataDir, {
          now: this.nowFn(),
          scope: input.scope,
          ...(sessionStartedAt === undefined ? {} : { since: sessionStartedAt }),
        });
        resolutions = read.map;
        salt = read.salt;
        expansionsRead = read.reason;
      }
      const resolvedHandles = countTranslated(raw, resolutions, salt);
      const expansions = translateExpansions(raw, resolutions, salt);
      const summary = this.counterpart.creditReferences(input.sessionId, {
        assistantTurns,
        expansions,
        deadline: started + TUNABLES.CREDIT_BUDGET_MS,
        now: this.nowFn,
      });
      this.emit(RECALL_CREDIT_EVENT, {
        reason: summary.reason,
        considered: summary.considered,
        expanded: summary.expanded,
        quoted: summary.quoted,
        credited: summary.credited,
        elapsedMs: this.nowFn() - started,
      });
      this.counterpart.noteAdapterEvent(RECALL_CREDIT_EVENT, {
        reason: summary.reason,
        session: input.sessionId,
        date: input.at ?? null,
        day: summary.day,
        turns: assistantTurns.length,
        considered: summary.considered,
        expanded: summary.expanded,
        quoted: summary.quoted,
        credited: summary.credited,
        /** Uses refused strength credit for their day cadence that still joined
         *  the turn's links (2026-09-28). */
        linkedDespite: summary.linkedDespite,
        unresolvedHandles: summary.unresolvedHandles,
        /** G50: expansions the handle-resolution log translated on the way in.
         *  Beside `unresolvedHandles`, it is the pair that says whether a
         *  by-title expansion earned credit or fell through the old gap. */
        resolvedHandles,
        /** WHY the log answered the way it did. `resolvedHandles: 0` on its own
         *  cannot tell an idle table from an absent, unreadable or corrupt one,
         *  and a number that cannot say which is how I32 stayed invisible.
         *  `not-read` means this slice carried no expansion to translate. */
        expansionsRead,
        skippedForBudget: summary.skippedForBudget,
        unreadable: summary.unreadable,
        refused: summary.refused,
        ids: summary.ids.slice(0, 64),
        /** How each of `ids` was earned, aligned with it (2026-10-11):
         *  `expanded` or `quoted` here; `drewOn` on the tools' own rows. */
        how: summary.how.slice(0, 64),
        idsTotal: summary.ids.length,
        expandedIds: summary.expandedIds.slice(0, 64),
        expandedTotal: summary.expandedIds.length,
        /** Of the expanded, how many this session had seen as a QUIET POINTER
         *  (reached only through links, 2026-09-28) — whether pointers are used. */
        pointersExpanded: summary.pointersExpanded,
        /** RECALL'S HIT RATE (2026-10-09, measurement only): what recall showed
         *  this session since the last boundary that judged, by lane, and how
         *  many of those the replies neither expanded nor quoted — with their
         *  ids. Footnotes are the cued ones; a quiet pointer counts as a pointer.
         *  On a `budget-exceeded` row a quote may have gone unchecked. */
        shownLoud: summary.shown.loud,
        shownFootnotes: summary.shown.footnotes,
        shownPointers: summary.shown.pointers,
        unusedLoud: summary.unused.loud,
        unusedFootnotes: summary.unused.footnotes,
        unusedPointers: summary.unused.pointers,
        shownNotUsed: summary.shownNotUsed.slice(0, 64),
        shownNotUsedTotal: summary.shownNotUsed.length,
        judgedThrough: summary.judgedThrough,
        elapsedMs: this.nowFn() - started,
      });
    } catch (err) {
      const code = codeOf(err);
      this.emit(RECALL_CREDIT_EVENT, { reason: "failed", code });
      this.counterpart.noteAdapterEvent(RECALL_CREDIT_EVENT, {
        reason: "failed",
        session: input.sessionId,
        date: input.at ?? null,
        day,
        code,
        turns: assistantTurns.length,
        // The RAW count: the translated list may not exist on this path, and a
        // translation is one-for-one anyway.
        expansions: raw.length,
        expansionsRead,
      });
    }
  }

  /** The orphanable tail: bounded and measured, never pretended away (§13). */
  noteTail(input: SessionInput): void {
    try {
      // The same session state the ask reads (`paceAsk`), for the same reason:
      // a tail line that disagreed with the ask about why is how this bug gets
      // found twice.
      this.counterpart.noteOrphanTail(input.sessionId, substanceOf(input.turns ?? []), undefined, {
        rebase: input.turnsUnread !== true,
      });
    } catch (err) {
      this.emit("adapter.tail.failed", { code: codeOf(err) });
    }
  }

  // ── the ask ────────────────────────────────────────────────────────────────

  /**
   * THE ONE ASK, ON ONE PACER, fail-open: an error in the ritual never costs the
   * collection (§13 G5). Returns the chapter this boundary asks for, or null;
   * the host words the ask (Claude Code: `hooks.ts#stopAsk`) and decides which
   * of its boundaries may ask at all (its Stop's re-fire may not).
   *
   * What changed on 2026-09-04, and why:
   *
   *   - **One pacer.** The authorship ask paced itself on turns-and-bytes since
   *     its own last ask; the episode ask paced itself on the chapter rule. They
   *     fired on different Stops, so the model was asked about a dozen times in
   *     one 13-turn evening. `episodeAsk` is now the only pacer, and its verdict
   *     decides whether this boundary says anything at all.
   *   - **The coverage read stays, as a RECORD and not a gate.** It measures
   *     rather than assumes (§2 G12) and it puts the unaskable tail on the
   *     record as a number instead of a hope; what it must not do is add a
   *     second condition to a single ask.
   *   - **The re-fired Stop asks nothing and advances nothing** — the host's
   *     to refuse, before this is called.
   */
  paceAsk(input: SessionInput, opts: { coveredBy?: string } = {}): number | null {
    try {
      // Typed turns and both roles' text (`substanceOf`). The pacing and the
      // per-session, per-calendar-day cap are `self/episodes.ts#askDue`'s; the
      // history of both is in self NOTES. The date on every `adapter.ask` row
      // below answers "how often was the pen offered today" across sessions.
      const substance = substanceOf(input.turns ?? []);
      // `scope`: what this session has not written up here is the pacer's
      // third arm (`core/coverage/`, 2026-09-30), `due-unwritten` on the row.
      const chapter = this.counterpart.episodeAsk(input.sessionId, substance, undefined, {
        rebase: input.turnsUnread !== true,
        scope: input.scope,
      });
      const outcome = chapter.asked
        ? "asked"
        : chapter.verdict.reason === "session-ask-cap"
          ? "capped"
          : "paced";
      let coverage: { spans: number; covered: number; uncovered: number; unaskableSpans: number; unaskableBytes: number } | null =
        null;
      try {
        coverage = this.counterpart.spans.coverageReport(input.scope);
      } catch (err) {
        this.emit("adapter.coverage.failed", { code: codeOf(err) });
      }
      this.record(ADAPTER_ASK_EVENT, input, {
        asked: chapter.asked,
        outcome,
        reason: chapter.verdict.reason,
        chapter: chapter.chapter,
        turns: substance.turns,
        bytes: substance.bytes,
        // What `turns` counts, so a reader can tell these rows from older ones.
        counting: ASK_ROW_COUNTING,
        sinceTurns: chapter.verdict.sinceTurns,
        sinceBytes: chapter.verdict.sinceBytes,
        spans: coverage?.spans ?? null,
        covered: coverage?.covered ?? null,
        uncovered: coverage?.uncovered ?? null,
        unaskableSpans: coverage?.unaskableSpans ?? null,
        unaskableBytes: coverage?.unaskableBytes ?? null,
        unwritten: chapter.verdict.unwritten?.pieces ?? null,
        unwrittenMinutes: chapter.verdict.unwritten?.minutes ?? null,
        // An ask paced but not said: something else already asked for this
        // write-up in the session (the first meeting's finish step, 2026-10-12).
        ...(opts.coveredBy === undefined ? {} : { coveredBy: opts.coveredBy }),
      });
      // The chapter number is the STORE's, one past what was written; the ask
      // that carries it must also name this session, because the id is what
      // the MCP server binds itself with.
      return chapter.asked ? chapter.chapter : null;
    } catch (err) {
      this.emit("adapter.ask.failed", { code: codeOf(err) });
      return null;
    }
  }

  // ── the registry ───────────────────────────────────────────────────────────

  /**
   * THE LIVE-SESSION REGISTRY (`adapters/sessions.ts`), written here because the
   * host adapter is the only thing that knows the session id.
   *
   * Host state, not memory: an id, a scope, three timestamps, no content. It is
   * what lets the MCP server — which Claude Code launches from a static config
   * that carries no session — bind itself to the session the ask named, and
   * refuse anything else. Ring-only telemetry: this fires at every Stop, and a
   * durable row per turn to say "the file was written" is not evidence anyone
   * needs.
   *
   * Under observer NOTHING is recorded (the tools stand down anyway), and every
   * failure is silent by construction: `recordSession` returns null rather than
   * throwing, because a hook may not fail the host (§5 G2).
   */
  noteSession(phase: SessionPhase, input: SessionInput): void {
    if (this.observer) return;
    if (input.sessionId.length === 0) return;
    // The STORE's dir, not the config's: it is the one that went through
    // `assertSafeDataDir`, and it is the same value the MCP server resolves on
    // its own side. Reading the raw config here could put the registry in a
    // sibling directory the tool never looks in, over a trailing slash.
    const dir = this.counterpart.store.dir;
    const record = recordSession(dir, {
      sessionId: input.sessionId,
      scope: input.scope,
      phase,
      at: this.nowFn(),
      // THE DURABLE ANSWER TO "WHICH CONFIG DID THIS HOOK READ". A hook cannot
      // print it — stdout is the model's context — so it is recorded here, in
      // the one file this process writes that is host state rather than memory,
      // under the store the configuration itself named. A record written by a
      // process that was told nothing carries no field at all. Beside it, the
      // host this lifecycle serves.
      ...this.recordStamp(),
      // Which model answered last. A Stop writes this before its ask goes out,
      // so the chapter that answers the ask finds it on the record.
      ...(input.model === undefined ? {} : { model: input.model }),
      ...(input.entrypoint === undefined ? {} : { entrypoint: input.entrypoint }),
    });
    this.emit("adapter.session.registry", { phase, ok: record !== null });
    // Bounded growth, once per session rather than once per turn — and never on
    // the SessionEnd path, whose hooks share 1.5 s between them.
    if (phase === "start") {
      const pruned = pruneSessions(dir, this.nowFn());
      if (pruned > 0) this.emit("adapter.session.registry.pruned", { removed: pruned });
      // The process log's week (`adapters/log/`), by the dates in its file names.
      const logs = pruneLog(dir, localDate(this.nowFn(), this.counterpart.store.zone()));
      if (logs > 0) this.emit("adapter.log.pruned", { removed: logs });
      this.syncAtStart(input);
    }
  }

  /**
   * SYNC AT A SESSION'S START (2027-01-01): what another computer did since
   * comes in beside the first turn, in a worker that does only that. The hook
   * waits for nothing: it reads a folder's git files and starts a process.
   * With sync off it is two reads.
   */
  private syncAtStart(input: SessionInput): void {
    const store = this.counterpart.store;
    try {
      const on = store.syncRead((t) => t.on()) === true;
      // Before the session's first write: a handoff goes by its project's address.
      if (on && isDirectoryScope(input.scope)) noteFolder(store, input.scope);
      // Or the copy from before sync has reached its day: the same worker removes it.
      if (!(on && syncsHere(store)) && (this.config.observer === true || !wayBackDue(store, this.nowFn()))) return;
      const plan = planSpawn({
        config: this.config,
        command: this.command,
        args: this.args,
        priorFailures: 0,
        scope: input.scope,
        ...(this.configPath === undefined || this.configPath.length === 0 ? {} : { configPath: this.configPath }),
      });
      if (!plan.ok) return;
      spawnDetached({ ...plan, env: { ...plan.env, [SYNC_ONLY_ENV]: "1" } }, {
        ...(this.spawner === undefined ? {} : { spawner: this.spawner }),
        onEvent: (name, data) => this.emit(name, data),
      });
    } catch (err) {
      this.emit("adapter.sync.start", { ok: false, code: err instanceof Error ? err.name : "UNKNOWN" });
    }
  }

  // ── the worker ─────────────────────────────────────────────────────────────

  /**
   * The detached worker. The plan is checked BEFORE anything starts — watchdog
   * against the staleness window, data dir, stance — and a refusal that repeats
   * ESCALATES rather than re-logging (scar E4's widening).
   *
   * **The credential was never a precondition after I32** (2026-09-11), and
   * since 2026-09-24 there is no credential at all; see `spawn.ts`'s §2.18
   * paragraph for why refusing was worse than running.
   *
   * **Every refusal and every failure now leaves a DURABLE row**, one per reason
   * per calendar date, and the per-reason counter that decides escalation lives
   * in box 2's meta rather than in this object. Both halves are the same repair:
   * a hook process lives for one turn, so anything it knows about a repeated
   * failure dies before the next hook could act on it.
   */
  spawnWorker(input?: SessionInput): SpawnOutcome {
    // The child is TOLD whose turn it just followed. Without it the worker can
    // sweep and sleep but cannot leave the next turn a semantic cue, because
    // that cue is per-session state (`recall/session.ts`).
    const bound = {
      ...(input?.sessionId === undefined || input.sessionId.length === 0
        ? {}
        : { session: input.sessionId }),
      ...(input?.scope === undefined || input.scope.length === 0 ? {} : { scope: input.scope }),
      // The child reads the SAME configuration this process read. Without the
      // pin the worker would resolve its own — and a hook driven by `--config`
      // would spawn a worker that went back to the default file, which is the
      // shape scar §2.13 is about: parent and child resolving one value twice.
      ...(this.configPath === undefined || this.configPath.length === 0
        ? {}
        : { configPath: this.configPath }),
    };
    const plan = planSpawn({
      config: this.config,
      command: this.command,
      args: this.args,
      priorFailures: 0,
      ...bound,
    });
    // The PERSISTED count, read before the replan: `escalate` is a claim about
    // how often this has happened on this host, not about this process.
    const prior = plan.ok ? 0 : this.refusalCount(plan.reason);
    const replanned = plan.ok
      ? plan
      : planSpawn({
          config: this.config,
          command: this.command,
          args: this.args,
          priorFailures: prior,
          ...bound,
        });
    const outcome = spawnDetached(replanned, {
      ...(this.spawner === undefined ? {} : { spawner: this.spawner }),
      onEvent: (name, data) => this.emit(name, data),
    });
    if (outcome.started) {
      // A start clears the slate for every reason: whatever was wrong is not
      // wrong now, and a counter that only ever climbed would escalate forever
      // off one bad afternoon.
      this.clearRefusals();
      this.noteSpawnStart(input);
      return outcome;
    }
    const count = this.bumpRefusal(String(outcome.reason));
    this.noteSpawnRefusal(outcome, count, input);
    return outcome;
  }

  /**
   * THE DURABLE ROW for a worker that DID start (2026-09-20, E2).
   *
   * I32 made every refusal durable and left the other half open: a healthy
   * start wrote nothing, so a worker dead all week and a week with nothing to
   * do read exactly alike, and the fired view could only call the mechanism
   * blind (inventory §2 row 23). Scar §2.4 is symmetrical — a door that opened
   * and a door nobody opened must not be the same absence either.
   *
   * ONE ROW PER CALENDAR DATE, latched at the store exactly like the refusals
   * beside it. This runs at every boundary, which is a hot path, and three
   * hundred identical rows a day would drown the log the view reads.
   *
   * **THE ROW CARRIES NO COUNT, on purpose.** The latch means only the FIRST
   * start of a day ever writes, so any tally put here would read `1` forever —
   * a number that looks like a measurement and is an artefact of the latch. The
   * day's real tally lives in box 2's meta beside the refusal counters, where
   * `spawnStarts()` reads it and doctor's Spawn line prints it.
   *
   * Never throws, writes nothing under observer, and is not on the critical
   * path: the worker has already been started by the time this runs.
   */
  private noteSpawnStart(input?: SessionInput): void {
    if (this.observer) return;
    const date = input?.at ?? localDate(this.nowFn(), this.counterpart.store.zone());
    try {
      this.bumpStart(date);
      this.counterpart.noteAdapterEvent(
        SPAWN_STARTED_EVENT,
        { date, session: input?.sessionId ?? null },
        { dedupKey: `${SPAWN_STARTED_EVENT}:${date}` },
      );
    } catch (err) {
      this.emit("adapter.spawn.record.failed", { code: codeOf(err) });
    }
  }

  /** How many times the worker has started TODAY, and the date that tally is
   *  for. The row says it happened; this says how often. A read, never a write. */
  spawnStarts(): { date: string | null; count: number } {
    try {
      const store = this.counterpart.store;
      const date = store.getMeta(SPAWN_START_DATE_KEY) ?? null;
      return { date, count: Number(store.getMeta(SPAWN_START_COUNT_KEY) ?? "0") };
    } catch {
      return { date: null, count: 0 };
    }
  }

  /**
   * The day's start tally, beside the refusal counters in box 2's meta. TWO
   * KEYS, not one per date: a key per day would grow without a sweep to mow it,
   * and the only question this answers is "how many today". The tally resets
   * the moment the date it was stamped with is no longer today.
   */
  private bumpStart(date: string): number {
    try {
      const store = this.counterpart.store;
      const on = store.getMeta(SPAWN_START_DATE_KEY);
      const next = on === date ? Number(store.getMeta(SPAWN_START_COUNT_KEY) ?? "0") + 1 : 1;
      if (on !== date) store.setMeta(SPAWN_START_DATE_KEY, date);
      store.setMeta(SPAWN_START_COUNT_KEY, String(next));
      return next;
    } catch {
      // A lost count is never a lost hook (§5 G2). The row still lands, and it
      // still says the worker started today, which is what it is for.
      return 1;
    }
  }

  /**
   * THE DURABLE ROW for a worker that did not start (I32).
   *
   * One row per reason per CALENDAR DATE — `dedupKey` does the gating at the
   * store, so a refusal repeating at every boundary writes once and not three
   * hundred times. `count` is the persisted counter AT THIS MOMENT, so the day's
   * one row still says how deep the hole was by the time it was written; the
   * live depth is `spawnRefusals()`.
   *
   * Never throws: this is the tail of a hook, and a hook may not fail the host
   * (§5 G2). An observer writes nothing — `noteAdapterEvent` stands down at the
   * core's own seam, and the counter above stayed in memory for the same reason.
   */
  private noteSpawnRefusal(outcome: SpawnOutcome, count: number, input?: SessionInput): void {
    if (this.observer) return;
    const name = outcome.reason === "SPAWN_FAILED" ? SPAWN_FAILED_EVENT : SPAWN_REFUSED_EVENT;
    const date = input?.at ?? null;
    try {
      this.counterpart.noteAdapterEvent(
        name,
        {
          reason: String(outcome.reason),
          code: outcome.code,
          count,
          escalate: outcome.escalate,
          date,
          session: input?.sessionId ?? null,
        },
        // No date is still one row per reason per RUN OF DAYS rather than per
        // boundary: a caller that knows no date is a test or a bare invocation,
        // and neither should be able to flood the log.
        { dedupKey: `${name}:${String(outcome.reason)}:${date ?? "no-date"}` },
      );
    } catch (err) {
      this.emit("adapter.spawn.record.failed", { code: codeOf(err) });
    }
  }

  /**
   * The per-reason refusal counters, as they stand. PR 2's session-start notice
   * reads this — "your background worker has not started in four days" is a
   * sentence somebody has to be able to say — and it is a read, never a write.
   */
  spawnRefusals(): Record<string, number> {
    const out: Record<string, number> = {};
    if (this.observer) {
      for (const [reason, n] of this.volatileRefusals) out[reason] = n;
      return out;
    }
    try {
      for (const [key, value] of this.counterpart.store.metaWithPrefix(SPAWN_REFUSAL_PREFIX)) {
        const n = Number(value);
        if (n > 0) out[key.slice(SPAWN_REFUSAL_PREFIX.length)] = n;
      }
    } catch (err) {
      this.emit("adapter.spawn.refusals.failed", { code: codeOf(err) });
    }
    return out;
  }

  private refusalCount(reason: string): number {
    if (this.observer) return this.volatileRefusals.get(reason) ?? 0;
    try {
      return Number(this.counterpart.store.getMeta(`${SPAWN_REFUSAL_PREFIX}${reason}`) ?? "0");
    } catch {
      return 0;
    }
  }

  /** Returns the count AFTER this refusal. A meta write that loses the lock to
   *  an overlapping runner costs the count, never the hook (§5 G2). */
  private bumpRefusal(reason: string): number {
    const next = this.refusalCount(reason) + 1;
    if (this.observer) {
      this.volatileRefusals.set(reason, next);
      return next;
    }
    try {
      this.counterpart.store.setMeta(`${SPAWN_REFUSAL_PREFIX}${reason}`, String(next));
    } catch (err) {
      this.emit("adapter.spawn.count.failed", { code: codeOf(err) });
    }
    return next;
  }

  private clearRefusals(): void {
    this.volatileRefusals.clear();
    if (this.observer) return;
    try {
      const store = this.counterpart.store;
      for (const [key, value] of store.metaWithPrefix(SPAWN_REFUSAL_PREFIX)) {
        // Zero, not deleted: `meta` has no delete on the write seam's allowlist,
        // and a zero reads identically everywhere the counter is consulted.
        if (value !== "0") store.setMeta(key, "0");
      }
    } catch (err) {
      this.emit("adapter.spawn.count.failed", { code: codeOf(err) });
    }
  }

  // ── telemetry ──────────────────────────────────────────────────────────────

  /**
   * A DELIVERY record: to the ring and to box 2, with the calendar date and the
   * session riding in the payload for the same reason the parallel run's
   * verdict rows put them there — the store's `day` column is the lived day,
   * and the parallel run counts these per calendar day, per session, after the
   * process is gone.
   */
  protected record(
    name: AdapterDurableEventName,
    input: SessionInput,
    data: Record<string, string | number | boolean | null>,
  ): void {
    const row = { ...data, date: input.at ?? null, session: input.sessionId };
    this.emit(name, row);
    this.counterpart.noteAdapterEvent(name, row);
  }

  /**
   * A DELIVERY WARNING, to the ring and, since 2026-10-02, to box 2 — what an
   * envelope could not carry (`counterpart.ts#ENVELOPE_GAVE_WAY_EVENT` and its
   * three siblings). One row per name, hook, part and session per lived day:
   * the count doctor reads is of sessions and days, not of prompts. The
   * session is null where the caller has none. Never throws.
   */
  protected noteDeliveryWarning(
    name: DeliveryWarningName,
    data: Record<string, string | number | boolean | null>,
    input?: SessionInput,
  ): void {
    this.emit(name, data);
    try {
      const store = this.counterpart.store;
      const day = store.livedDay();
      const session = input?.sessionId ?? null;
      const date = input?.at ?? localDate(this.nowFn(), store.zone());
      const key = [name, String(data["hook"] ?? ""), String(data["part"] ?? ""), session ?? "", String(day)].join(":");
      this.counterpart.noteAdapterEvent(name, { ...data, date, session }, { dedupKey: key });
    } catch {
      /* a warning that cannot be recorded is still said on the ring */
    }
  }

  protected emit(name: string, data: Record<string, string | number | boolean | null>): void {
    const event: AdapterEvent = { at: this.nowFn(), name, data };
    this.ring.push(event);
    if (this.ring.length > EVENT_RING) this.ring.shift();
    try {
      this.onEvent?.(event);
    } catch {
      // Even telemetry may not fail the host (§1 G7: "failed telemetry means
      // the bootstrap line or nothing, and a clean exit").
    }
  }
}

/**
 * THE BOUNDARY ROW'S `held` FIELD (2026-11-28): `type=n` pairs, sorted by type
 * and joined by `,` — a payload value is a scalar, so the map travels as one
 * string. Empty or absent: no field at all. Read back by `parseHeldField`.
 */
export function heldField(held: Readonly<Record<string, number>> | undefined): { held?: string } {
  if (held === undefined) return {};
  const pairs = Object.keys(held)
    .sort()
    .filter((k) => (held[k] ?? 0) > 0)
    .map((k) => `${k}=${String(held[k])}`);
  return pairs.length === 0 ? {} : { held: pairs.join(",") };
}

/** The `held` field back as a map; anything unreadable is left out. */
export function parseHeldField(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (typeof value !== "string") return out;
  for (const pair of value.split(",")) {
    const at = pair.lastIndexOf("=");
    if (at <= 0) continue;
    const n = Number(pair.slice(at + 1));
    if (Number.isInteger(n) && n > 0) out[pair.slice(0, at)] = n;
  }
  return out;
}

/**
 * Substance for PACING.
 *
 *   - **turns** — messages the PERSON typed: user-role `conversation` turns,
 *     one per transcript entry however many text blocks it holds. The
 *     assistant's text never counts as a turn, so its own writing cannot pace
 *     the ask turn by turn (measured 2026-09-24: 8 assistant blocks against the
 *     owner's 2 messages fired the first ask after his second message).
 *   - **bytes** — conversation text from BOTH roles, which is how a one-prompt
 *     agentic session still reaches an ask.
 *
 * Host-injected material is user-role but is not the user speaking, so it
 * counts toward neither (§2 G11); tool output, file contents and images are the
 * declared blind spot (§2 G10). The same turn list feeds `captureSpans`, where
 * injected context IS kept — the two rules live one function apart on purpose.
 */
export function substanceOf(turns: readonly HostTurn[]): { turns: number; bytes: number } {
  let count = 0;
  let bytes = 0;
  let lastEntry: number | undefined;
  for (const turn of turns) {
    if ((turn.source ?? "conversation") !== "conversation") continue;
    bytes += Buffer.byteLength(turn.text, "utf8");
    if (turn.role !== "user") continue;
    if (turn.entry !== undefined && turn.entry === lastEntry) continue;
    lastEntry = turn.entry;
    count += 1;
  }
  return { turns: count, bytes };
}

/**
 * ONE PLAIN REMINDER, AS A PERSON READS IT (2026-09-26). The owner's example is
 * the whole spec — "Today: pay your taxes" — so each beat is the shortest
 * sentence that says when:
 *
 *   day        `Today: pay your taxes`
 *   opens      `This month: launch the beta` / `Until Sat 31 Oct 2026: book flights`
 *   last-day   `Last day today: file the extension`
 *   late       `This was for Mon 12 Oct 2026: pay your taxes`
 *
 * A LATE one (2026-10-11) is a day item whose day passed untold, said once
 * inside its grace (`PlainDue.late`), so it says which day it was for.
 *
 * `what` is the memory's title or first line, or the sentence that names its
 * day when that lead names another (`Counterpart.plainReminders`, `plainWhat`).
 * What the memory says of who may be told comes after the cut, whole (2026-12-23), up to `ASKS_BYTES`; past it, the
 * model's copy (`plainContextLine`) is the neutral line, which it opens, and the person reads their own words.
 */
export function plainLine(r: Pick<PlainReminder, "beat" | "precision" | "lastDay" | "what" | "asks" | "late" | "crossFrom">): string {
  return reminderWords(r, false);
}

function reminderWords(r: Pick<PlainReminder, "beat" | "precision" | "lastDay" | "what" | "asks" | "late" | "crossFrom">, forModel: boolean): string {
  const max = TUNABLES.PLAIN_WHAT_MAX_CHARS;
  const words = r.what.length <= max ? r.what : `${r.what.slice(0, max - 1).trimEnd()}…`;
  const asks = (r.asks ?? []).filter((a) => !words.includes(a));
  const said = asks.join(" ");
  const what = asks.length === 0 ? words : Buffer.byteLength(said) <= ASKS_BYTES ? `${words} — ${said}` : forModel ? CONDITION_LINE : words;
  // Crossed from its folder, unsaid there (SO1 step 3 fix round): the folder named, and when it was due.
  if (r.crossFrom !== undefined) return `${r.crossFrom}: ${what}, due ${r.precision === "day" ? readableDate(r.lastDay) : `by ${readableDate(r.lastDay)}`} (not said yet: no session there while it was due)`;
  if (r.late === true) return `This was for ${readableDate(r.lastDay)}: ${what}`;
  if (r.beat === "day") return `Today: ${what}`;
  if (r.beat === "last-day") return `Last day today: ${what}`;
  if (r.precision === "month") return `This month: ${what}`;
  return `Until ${readableDate(r.lastDay)}: ${what}`;
}

/**
 * The MODEL's copy of one plain reminder: says whose it is, and names the
 * memory so it can be looked up. One line, no newline — `what` is folded to
 * single spaces upstream — so `withoutPlain` can take it back out by line.
 *
 * A LABEL, NOT A DUTY (WK2-LEAK, 2026-12-03): it said "Plain reminder (they
 * asked to be told)", and claude.ai said that back in its own voice — "I'm
 * required to tell you about all of them, even the dentist." The label names
 * what the line is and carries no verb about asking, telling or owing; the
 * line's being here is what gets it said.
 */
export function plainContextLine(r: Pick<PlainReminder, "beat" | "precision" | "lastDay" | "what" | "asks" | "memoryId" | "late" | "crossFrom">): string {
  return `Their reminder — ${reminderWords(r, true)} [${r.memoryId}]`;
}

/** An error's code, or its name, or `UNKNOWN` — ids and codes only on a row. */
export function codeOf(err: unknown): string {
  if (err !== null && typeof err === "object") {
    const code = (err as { code?: unknown }).code;
    if (typeof code === "string") return code;
    const name = (err as { name?: unknown }).name;
    if (typeof name === "string") return name;
  }
  return "UNKNOWN";
}
