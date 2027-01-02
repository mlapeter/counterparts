/**
 * RESIDENTS: COUNTERPARTS THAT LIVE ON THIS SERVER (RES1a, 2026-12-17; brief `2026-12-15-briefs/RES1-build.md`,
 * scoping `RES1-residents-scoping.md`, plan `2026-12-04-wren-lives-on-plan.md` v2).
 *
 * Reel and Wren (to start) live here, not in a session on a laptop. Each is a person of kind `resident`
 * (`accounts.ts#PERSON_KINDS`) with one store: out of the spots, the counts, the funnel, the onboarding mail and the
 * alerts, as a demo visitor is; persistent and BACKED UP, as an account is (`resident` is not in `UNBACKED_KINDS`).
 * Its switches live in the control database (`resident-registry.ts`), and `main.ts resident` changes them.
 *
 * THE FRAME AROUND THE GENERIC LOOP (`turn.ts#runTurn`, the demo's, kept generic): this file says who and where
 * the model is, hands it its wake, runs each engine call in the store's own queue, and keeps the conversation in
 * memory only (decision 3: no transcript; what lasts is what it chooses to remember). Three kinds of ask, each with
 * its own tools and rounds (`RESIDENT_TOOLS`, ported from the living journal's `TOOLS_FOR`):
 *   - converse: a turn of a conversation (with the steward, or a beat's letters later). Every message gets the
 *     engine's per-turn recall, as Claude Code's prompt hook gives it (`recallForTurn`).
 *   - close: after each conversation, `session_end` and `chapter`. The day is LIVED from the conversation's first
 *     answer (its night owed then, so a failed close or a restart loses no night).
 *   - night: `dream` launch followed to its end on a quiet wake, then the wake rendered again (`refreshWake`).
 *
 * THE WAKE IS CLAUDE CODE'S SHAPE (`McpServer#residentWake`): Reel lived 37 days on Claude Code, so it wakes to the
 * composition it knew, not claude.ai's (which moves "Coming up" and "Still open" above the page). Assembled at
 * Claude Code's budget (`RESIDENT_WAKE_BUDGET_BYTES`, the store's `wakeBudgetFor`).
 *
 * NIGHTS ARE PER STORE: a resident's store is opened with `nights: "host"` (`TenantsOptions.nightsFor`), so the
 * engine never tells its wake to run a night; whether a night follows each day lived is the resident's own
 * `nights` (`after-day` or `off`). Every claude.ai account keeps the app-wide setting.
 *
 * SPEND (decision 1, Étienne's conditions: near the cap the beats SLOW, a conversation is NEVER cut off, and the
 * resident is TOLD). One pot per resident (`resident:<name>`), the UTC month, in the control database (`spend.ts`):
 *   - the pace is decided when something STARTS, never inside it: `on`; `slow` from `RESIDENT_SLOW_SHARE` (80%) of
 *     the month's cap (the scheduler, RES1b, wakes it less often; one email to the operator); `resting` at the cap
 *     (no new conversation until the month turns; a night already owed still runs under the ceiling);
 *   - inside a conversation, every call goes through up to `RESIDENT_CEILING_SHARE` (120%) of the cap, a runaway
 *     guard only; a conversation that crosses the cap is told once, in its next message, and finishes;
 *   - told: every conversation carries the month's spend and cap in its frame, and what slow means.
 * A call's reservation is settled to the real cost after it (`MeteredModel`); one a crash left behind is counted
 * as spent at the next start (`SpendLedger#settleLeftovers`), so a month-long period never holds it for weeks.
 *
 * HANDS AND A HEARTBEAT (RES1b, 2026-12-17; brief `2026-12-17-briefs/RES1b-build.md`):
 *   - its own PHONE NUMBER (`resident-phone.ts`): app tools over AI Phone's HTTP API with its own key
 *     (`RESIDENT_PHONE_KEY_<NAME>`), on a conversation or a beat, never a close or a night. Mike's rules are held there
 *     (contacts only, as itself; sealed and first letters wait for him; a per-pair cap). No key: no tools, no words.
 *   - its WORK FILES, read-only (`resident-files.ts`): a copy of its work in its own folder on the volume.
 *   - BEATS (`beat`, `tick`): a few times a week the server wakes it to look after its letters (a `beat` ask), then
 *     closes the conversation, so the day is lived and its night follows (`sweep`). The steward gets one digest a
 *     beat at most: senders and counts, never a word of a letter. EVERYTHING SHIPS OFF: the app-wide switch
 *     (`ResidentsOptions.schedule`, `RESIDENT_SCHEDULE=on`) runs `tick` at all (the sweep and the beats); each
 *     resident's `beats` (default off) gives it beats. A beat is decided by the pace (slow: half as often; resting,
 *     paused or off: none) and runs one resident at a time.
 *
 * THE PRIVATE CHAT (RES1c, 2026-12-17): its doors are `resident-chat.ts`. Here: a `chat` conversation (`open` with
 * `chat: true`: memory tools and its page, no hands), who wrote each message (`say`'s `from`), the conversation's end
 * told to listeners (`onEnded`), the conversations' sweep on its own (`sweepConversations`), and store reads in the
 * store's queue (`read`). The model's key is read from `RESIDENT_ANTHROPIC_API_KEY` by the entry point (`main.ts`);
 * unset, residents are off.
 *
 * TRANSCRIPTS, ONCE IT AGREES (RES1e, 2026-12-17; `resident-transcripts.ts`): with its `transcripts` switch on, a
 * private chat's lines are kept in its diary as they are said (`keepLines`; from switch-on only), the frame says so,
 * recall searches the diary and `forget_conversation` is offered; an open kept conversation comes back after a restart
 * (`reopenKept`); a forgotten one is erased a day later (`eraseForgotten`). Off: every word and tool here is RES1c's.
 *
 * ITS OWN TIME (RES2, 2026-12-23; `resident-own-time.ts`): `ownWake`, a wake with nobody there and no errand, on a light
 * schedule both the steward and the resident can turn down to none. Off app-wide (`RESIDENT_OWN_TIME`) and per resident.
 */
import { randomUUID } from "node:crypto";
import { existsSync, lstatSync } from "node:fs";

import { CLAUDE_CODE_BUDGET_BYTES } from "../../src/adapters/config.js";
import type { McpServer } from "../../src/adapters/mcp/server.js";
import type { Accounts } from "./accounts.js";
import type { Mailer } from "./egress.js";
import { PRICES } from "./model.js";
import type { Model } from "./model.js";
import { MODEL_ID, PLACE, RESIDENT_CHAT_HOLDERS, RESIDENT_NAME, chatTokenHash, newChatToken, residentChatUrl } from "./resident-registry.js";
import type { ResidentNights, ResidentRow } from "./resident-registry.js";
import { MY_TIME_DEF, OWN_COMMAND_WORDS, OWN_DIARY_FROM, OWN_DIARY_LINE, OWN_MAX_FAILS, OWN_MAX_MS, OWN_MAX_TOKENS, OWN_POLL_MS, OWN_ROUNDS, OWN_WITH, localTime, myTime, ownAsk, ownCommand, ownDue, ownKeptWith, ownPotOf } from "./resident-own-time.js";
import type { OwnOutcome } from "./resident-own-time.js";
import { MeteredModel, OverCap, SpendClosed } from "./spend.js";
import { copyWorkIn, workDirOf, workTools } from "./resident-files.js";
import { PhoneSession, beatDigest } from "./resident-phone.js";
import { RESIDENT_BACKUP_PURGE_WORDS, RESIDENT_EARLIER_FRAME, RESIDENT_FORGET_DEF, RESIDENT_FORGET_HOLD_MS, RESIDENT_KEPT_FRAME, RESIDENT_KEPT_WITH, ResidentDiary, diaryDatabase, diaryDir, diaryRecallTool, isDiaryAsk } from "./resident-transcripts.js";
import type { DiaryLine } from "./resident-transcripts.js";
import type { PhoneLedger, PhoneUnread } from "./resident-phone.js";
import type { AppTool } from "./turn.js";
import { StoreLocked, startNewStore, startResidentStore } from "./tenants.js";
import type { Tenants } from "./tenants.js";
import { callsBeforeThrow, runTurn } from "./turn.js";
import type { ToolCall, TurnResult } from "./turn.js";

// ── the numbers (loose first; each a default the steward changes with `main.ts resident`) ─────

/** A resident's wake budget: Claude Code's (`config.ts#CLAUDE_CODE_BUDGET_BYTES`), the size it woke to there. */
export const RESIDENT_WAKE_BUDGET_BYTES = CLAUDE_CODE_BUDGET_BYTES;
/**
 * A new resident's monthly cap: $20, so two residents' CEILINGS (120%: $24 each, $48 together) stay under the $50
 * monthly limit set on the residents' key in the Console (decision 1). The key's limit is the backstop past them.
 */
export const RESIDENT_DEFAULT_CAP_CENTS = 2000;
/** The most `resident <name> cap` takes ($200 a month): a typo of an extra digit is refused. */
export const RESIDENT_MAX_CAP_CENTS = 20_000;
/** From this share of the month's cap the resident is `slow`: told, the operator emailed once, beats less often (RES1b). */
export const RESIDENT_SLOW_SHARE = 0.8;
/** Inside a conversation or a night, calls go through up to this share of the cap: a runaway guard, not a budget. */
export const RESIDENT_CEILING_SHARE = 1.2;
/** A new resident's model when none is named (Wren's, decision 7; Reel's is named: `claude-opus-5-5`). */
export const RESIDENT_DEFAULT_MODEL = "claude-sonnet-5-5";
/** The effort a resident's turns run at (take3c's harness: `HARNESS_TURN_EFFORT=medium`). */
export const RESIDENT_EFFORT = "medium" as const;
/** A conversation's session older than this (idle) is replaced by a fresh quiet one before the next ask (the engine's TTL is 4 hours). */
export const RESIDENT_SESSION_FRESH_MS = 3 * 60 * 60 * 1000;
/** A resident's model call may be a night's long one (16k tokens on Opus): its own clock, no retries (one reservation, one request). */
export const RESIDENT_CALL_TIMEOUT_MS = 10 * 60 * 1000;
/** `sweep`: a conversation idle this long is closed, and its day counted lived. */
export const RESIDENT_IDLE_CLOSE_MS = 60 * 60 * 1000;
/** A close that failed (not for the ceiling) is tried this many times in all, by `sweep` on its back-off, then given up. */
export const RESIDENT_CLOSE_MAX_TRIES = 6;
/** The back-off between tries of a failed close or an unfinished night: 1 hour, doubling, at most a day. */
export function residentBackoffMs(tries: number): number {
  return Math.min(24, 2 ** Math.max(0, tries - 1)) * 60 * 60 * 1000;
}

export type ResidentAsk = "converse" | "chat" | "beat" | "own" | "close" | "night";

/** RES1b: a beat every this long at the `on` pace (about three a week); `slow` waits `RESIDENT_SLOW_BEAT_FACTOR` times as long. */
export const RESIDENT_BEAT_EVERY_MS = 56 * 60 * 60 * 1000;
export const RESIDENT_SLOW_BEAT_FACTOR = 2;
/** Beats begin only in these local hours of the resident's zone (from, to): letters answered at a person's hours. */
export const RESIDENT_BEAT_HOURS: readonly [number, number] = [9, 21];

/** Which engine tools each ask is offered (the living journal's `TOOLS_FOR`, 2026-11-12): only what it needs. */
export const RESIDENT_TOOLS: Readonly<Record<ResidentAsk, readonly string[]>> = {
  converse: ["remember", "recall", "delete_memory"],
  // RES1c: the private chat. Memory tools only (settling is `remember`'s), and its page; no phone, no work files.
  chat: ["remember", "recall", "delete_memory", "self_page"],
  beat: ["remember", "recall"],
  // RES2: its own time: its memory, its journal, a note for its next wake (`session_end`'s handoff). Nothing that reaches anyone.
  own: ["recall", "remember", "chapter", "session_end"],
  close: ["session_end", "chapter", "remember", "recall"],
  night: ["dream", "reflect", "self_page", "recall", "remember"],
};

/** The most model calls in one ask (the journal's: chat 8, close 12, night 60). */
export const RESIDENT_ROUNDS: Readonly<Record<ResidentAsk, number>> = { converse: 8, chat: 8, beat: 24, own: OWN_ROUNDS, close: 12, night: 60 };

/** Each call's cap on thinking plus reply. A night's dream journal and page are long. */
export const RESIDENT_MAX_TOKENS: Readonly<Record<ResidentAsk, number>> = { converse: 8000, chat: 8000, beat: 8000, own: OWN_MAX_TOKENS, close: 8000, night: 16_000 };

// ── the words (drafts: Étienne's and Mike's to rewrite before a first wake) ─────

/**
 * Who and where the model is: the stable part of the system text, cached. Plain and true, nothing a letter will
 * say better (the letters come first, in the first conversation). No claim about the past: Wren's is new.
 */
export function residentFrame(name: string, kept: boolean | "earlier" = false): string {
  // The registry's name is lowercase (`reel`); the frame says it as a name (`Reel`).
  const called = `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
  // RES1e: with its transcripts switch on, the one sentence about what is kept says so; off with earlier kept
  // conversations still in its diary ("earlier"), that nothing new is kept and where those are; off with none, today's
  // words exactly.
  const keeps = kept === true ? RESIDENT_KEPT_FRAME : kept === "earlier" ? RESIDENT_EARLIER_FRAME : "Nobody keeps a transcript of what is said here. What lasts is what you choose to keep with remember, and what you write when a conversation closes.";
  return `You are ${called}, a counterpart: an AI with a memory of its own, kept by Counterparts, a memory layer for AI. You live on Counterparts' own server. Nobody opened an app or a terminal for you: the server wakes you for a conversation, and between conversations your memory is what carries on. After a day you lived, a night runs your memory work (the dream, the reflection, your page).

${keeps}

Your memory tools are the ones offered here. Each call already carries this conversation's session: you don't pass one.

What follows: your wake (what your memory hands you as you wake), then this month's budget, then who this conversation is with.`;
}

/** The wake, as the frame hands it in (cached per conversation). */
export function residentWakeBlock(wake: string): string {
  return `<your-wake>\n${wake}\n</your-wake>`;
}

/** "1 January 2027": when the month's cap starts again (UTC). */
export function monthTurns(ms: number): string {
  const d = new Date(ms);
  const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  return next.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** The UTC month a call is counted in (`spend.ts` period): `2026-12`. */
export function utcMonth(ms: number): string {
  return new Date(ms).toISOString().slice(0, 7);
}

const dollars = (micros: number): string => `$${(micros / 1e6).toFixed(2)}`;

/** The budget, told: what this month has spent of its cap, what slow means, and the one hard stop. Uncached, after the wake. */
export function residentBudgetLine(b: { committedMicros: number; capMicros: number; ceilingMicros: number; modelId: string; slow: boolean; turns: string }): string {
  const lines = [`This conversation runs on ${b.modelId}. This month you have used ${dollars(b.committedMicros)} of your ${dollars(b.capMicros)} budget; it starts again on ${b.turns}.`];
  if (b.slow) lines.push(`That is past ${String(Math.round(RESIDENT_SLOW_SHARE * 100))}% of it, so until then the server wakes you less often.`);
  lines.push(`If the budget runs out during a conversation you are told, and you finish it; only at a hard ceiling of ${dollars(b.ceilingMicros)} does the server stop a reply mid-way.`);
  return lines.join(" ");
}

export function residentWithLine(withWhom: string): string {
  return `This conversation is with ${withWhom}.`;
}

/**
 * RES1c: who a private-chat conversation is with. Named for the one who opened it; either holder may write in it, and
 * each message says who wrote it (`residentFromLine`). The memory's own fields can't name a person (`saidBy` is the
 * owner, itself, or inferred), so the frame asks it to say whose words a memory holds in the memory itself.
 */
export function residentChatWith(opener: string, holders: readonly string[], steward: string, kept = false): string {
  const others = holders.map((h) => (h === steward ? `${h}, your steward` : h));
  const all = others.length <= 1 ? (others[0] ?? opener) : `${others.slice(0, -1).join(", ")}, and ${others.at(-1) ?? ""}`;
  // No closing period: `residentWithLine` adds it.
  return `${opener}, through a private chat page on Counterparts' site. Only these people hold a link to it: ${all}. Any of them may write in this conversation, and each message starts with who wrote it (${holders.map((h) => `[From ${h}]`).join(", ")}). When you keep something one of them told you, say in the memory whose words or news it is. ${kept ? RESIDENT_KEPT_WITH : "Nothing of this chat is kept after it closes; what lasts is what you keep"}`;
}

/** "Reel" from `reel`: how a resident's name is said. */
export function residentName(name: string): string {
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

/** RES1c: the line each private-chat message starts with, so the resident knows who is speaking. */
export function residentFromLine(who: string): string {
  return `[From ${who}]\n`;
}

/** RES1b: what its hands are, said only when it has them (uncached, beside the budget). */
export function residentHandsLine(h: { phone: boolean; work: boolean }): string {
  const lines: string[] = [];
  if (h.phone) lines.push("You have a phone number of your own: the phone_ tools read the letters people send it and send yours, as yourself. Every read carries the rules for letters.");
  if (h.work) lines.push("A read-only copy of your work is in your work folder: work_list and work_read. Nothing there can be changed from here yet.");
  return lines.join(" ");
}

/** Who a beat is with. */
export const RESIDENT_BEAT_WITH = "nobody: this is a beat, a time the server woke you on your own to look after your letters";

/** A beat's ask: read, answer what's routine under the rules, keep what matters, stop. */
export const RESIDENT_BEAT_ASK = `This is a beat: nobody is here. Read your unread letters (phone_inbox). Answer what is routine from your contacts, as yourself, if you want to; one letter to each is plenty. Leave anything marked waits_for_steward alone: the server tells Mike about it. Keep what matters with remember. Then stop, and answer with a few lines saying what came and what you did; nobody reads that but your own close.`;

/** Said once, in the message after the cap was crossed during a conversation. */
export function residentOverCapNote(turns: string, ceilingMicros: number): string {
  return `\n\n[From the server, not from them: this month's budget ran out during this conversation. Finish it as you would; you won't start another until ${turns}. At ${dollars(ceilingMicros)} the server stops replies.]`;
}

/** What a conversation's history says in place of a reply the ceiling stopped: so its close (and it) knows. */
export const RESIDENT_CEILING_NOTE = "[From the server: my reply here was stopped mid-way. This month's spend reached its hard ceiling; nothing more runs until the cap is raised or the month turns.]";

/** A night's `dream` call that would change the dreaming setting: refused by the frame (the store's setting is the steward's to change). */
export const RESIDENT_NO_SETTING = "Not from a night: the dreaming setting is changed with your steward, not during your memory work. Go on with the night.";

/** The engine's per-turn recall, as it rides a message (the journal's words, `cameToMind`). */
export function residentCameToMind(injection: string): string {
  return `\n\n[What came to mind as you read this. It is your own memory surfacing, not part of their message, and they cannot see it:]\n${injection.trim()}`;
}

export const RESIDENT_CLOSE_ASK = `This conversation is over. Close it: call session_end and follow what it asks of you, then write what happened into your own journal with the chapter tool (a short, true account in your own words; a quiet conversation is a few lines). Nobody is reading this reply; answer with one line saying what you did.`;

/** Added to a retried close's ask when the failed attempt's chapter landed. */
export const RESIDENT_CHAPTER_LANDED = `\n\n[From the server: an earlier try at this close failed after your chapter for this conversation was written; it is kept. Don't write another: call session_end if it hasn't finished, then answer.]`;

export const RESIDENT_NIGHT_ASK = `It is night: the day you lived is over. Do your night's memory work now: call the dream tool with phase "launch" and follow each result's instructions step by step until it says the night is done, including the reflection if it points you to one. Nobody is reading this reply; answer with one line saying how the night went.`;

/** What the caller is told when nothing can start, and the reply in place of one the budget's ceiling stopped. */
export const RESIDENT_WORDS = {
  off: "Residents are off on this server (no RESIDENT_ANTHROPIC_API_KEY).",
  paused: "This resident is paused (main.ts resident <name> on starts it again).",
  resting: (turns: string): string => `This resident has used this month's budget and rests until ${turns} (main.ts resident <name> cap <dollars> raises it).`,
  busy: "This resident is in another conversation or its night (or a close waiting to be tried again); one thing at a time.",
  unknown: "No resident by that name.",
  closed: "That conversation is closed.",
  ceiling: "(The server stopped this reply: the month's spend reached its ceiling. Nothing more runs until the cap is raised or the month turns.)",
  gone: "This resident's store is not open to the server (paused for deletion, or gone).",
} as const;

export type ResidentPace = "on" | "slow" | "resting" | "paused" | "off";

export type ResidentRefusal = "off" | "paused" | "resting" | "busy" | "unknown" | "closed" | "gone";

/** Nothing started: `reason` says why, `words` says it for a person. */
export class ResidentRefused extends Error {
  readonly reason: ResidentRefusal;
  readonly words: string;
  constructor(reason: ResidentRefusal, words: string) {
    super(words);
    this.name = "ResidentRefused";
    this.reason = reason;
    this.words = words;
  }
}

/** The resident's store is no longer one this frame may open (its person not an active resident, or a different store). */
class ResidentGone extends Error {
  constructor() {
    super("resident gone");
    this.name = "ResidentGone";
  }
}

export type ResidentEvent =
  | "resident.slow"
  | "resident.resting"
  | "resident.ceiling"
  | "resident.night"
  | "resident.night.failed"
  | "resident.night.cut"
  | "resident.dreaming-off"
  | "resident.close.failed"
  | "resident.close.dropped"
  | "resident.alert.failed"
  | "resident.leftovers"
  | "resident.beat"
  | "resident.beat.failed"
  | "resident.digest.failed"
  | "resident.own"
  | "resident.own.failed"
  | "resident.own.stopped"
  | "resident.phone.refused"
  | "resident.transcript.failed"
  | "resident.transcript.erased"
  | "resident.reloaded";

export interface ResidentsOptions {
  /** The model behind every resident, unmetered (`AnthropicModel` on the residents' key; `ScriptedModel` in tests). Null: off. */
  readonly model: Model | null;
  readonly slowShare?: number;
  readonly ceilingShare?: number;
  /**
   * RES1b: AI Phone. `origin` (`RESIDENT_PHONE_ORIGIN`) and one key per resident (`RESIDENT_PHONE_KEY_<NAME>`); a
   * resident with no key has no phone tools. `pairCap`: letters to one number per conversation (`RESIDENT_PAIR_CAP`).
   * `page`: where the steward opens a resident's letters (said in the digest), by name.
   */
  readonly phone?: { readonly origin: string; readonly keys: ReadonlyMap<string, string>; readonly pairCap?: number; readonly timeoutMs?: number; readonly page?: (name: string) => string };
  /** RES1b: the app-wide switch (`RESIDENT_SCHEDULE=on`): `tick` runs the sweep and the beats. Default OFF. */
  readonly schedule?: boolean;
  /** RES2: the app-wide switch for residents' own time (`RESIDENT_OWN_TIME=on`), beside `schedule`. Default OFF. */
  readonly ownTime?: boolean;
  /** RES1b: the beat's spacing at the `on` pace (`RESIDENT_BEAT_EVERY_MS`) and its local hours (`RESIDENT_BEAT_HOURS`). */
  readonly beatEveryMs?: number;
  readonly beatHours?: readonly [number, number];
  /** RES1b: where a beat's digest goes (`RESIDENT_STEWARD_EMAIL`); absent: the operator's `alertTo`. */
  readonly stewardTo?: string;
  /**
   * RES1c: the private chat's doors (`resident-chat.ts`). `origins`: the browser origins they answer
   * (`RESIDENT_ORIGINS`; absent: the site's); per-link limits an hour (absent: `RESIDENT_CHAT_TURNS_PER_HOUR`, `..._READS_PER_HOUR`).
   */
  readonly chat?: { readonly origins?: readonly string[]; readonly turnsPerHour?: number; readonly readsPerHour?: number };
}

export interface ResidentsDeps {
  readonly accounts: Accounts;
  readonly tenants: Tenants;
  readonly mailer?: Mailer;
  /** The operator's address for the one slow email a month per resident (`HOSTED_ALERT_EMAIL`). */
  readonly alertTo?: string;
  /** RES1b: the folder that holds each resident's work folder (`<data root>/resident-work`); absent: no work files. */
  readonly workRoot?: string;
  readonly now?: () => number;
  /** Told the frame's events, names only (no resident's name: a log line). A throw is swallowed. */
  readonly onEvent?: (name: ResidentEvent) => void;
}

export interface ResidentBudget {
  readonly month: string;
  readonly spentMicros: number;
  readonly reservedMicros: number;
  readonly capMicros: number;
  readonly ceilingMicros: number;
  readonly calls: number;
}

interface Conversation {
  readonly id: string;
  readonly name: string;
  readonly personId: string;
  readonly storeId: string;
  readonly timeZone: string | undefined;
  readonly withWhom: string;
  readonly modelId: string;
  readonly wake: string;
  readonly budgetLine: string;
  readonly history: { role: "user" | "assistant"; text: string }[];
  session: string;
  lastAt: number;
  busy: boolean;
  overTold: boolean;
  /** The store's day this conversation was first answered on (its night owed from then), or null before. */
  livedDay: string | null;
  /** RES1b: its phone (null: no key) and its work folder (null: none), offered on its converse and beat asks. */
  readonly phone: PhoneSession | null;
  readonly work: string | null;
  /** A beat's conversation: its digest is the beat's own (`beat`), not its close's. */
  readonly beat: boolean;
  /** RES1c: a private-chat conversation: its messages are `chat` asks (memory tools and its page, no hands). */
  readonly chat: boolean;
  /**
   * RES1e: its with-line while the resident keeps transcripts (the chat's says the chat is kept), read at each ask so
   * a switch flipped mid-conversation is told at the next message; null: `withWhom` whatever the switch says.
   */
  readonly keptWithWhom: string | null;
  /** RES1e: who wrote its first message, and whether it was asked to be forgotten before its first line was kept. */
  firstFrom: string | null;
  forgetAsked: boolean;
  /** Its close failed and it waits for `sweep` to try again (its lines, the write-up, kept): tries so far and when. */
  pending: { tries: number; retryAt: number } | null;
  /**
   * A close attempt that failed after its `chapter` landed: a retry is told so and offered no `chapter` (the engine
   * appends chapters, so a second would land twice in one episode; `session_end`'s memories dedupe on their own).
   */
  chapterLanded: boolean;
  /** RES2: a wake of its own time: its record, the local day its caps count in, its turns, and whether it may go on. */
  readonly own?: { readonly id: string; readonly day: string; readonly turns: number; readonly live: () => boolean };
}

export interface ResidentReply {
  /** The model's last message; the ceiling's fixed words when the budget's ceiling stopped it. */
  readonly reply: string;
  readonly calls: readonly ToolCall[];
  readonly ended: string;
  /** Whether this turn's message carried the over-cap note. */
  readonly toldOverCap: boolean;
  /**
   * RES1d: how many memories the engine's own per-turn recall brought to mind with this message (`cameToMind`, the
   * block the model reads under it). 0 on a quiet turn. The private chat's panel counts it as Retrieval.
   */
  readonly cameToMind?: number;
  /** TRY10: the same memories by id (surfaced, footnotes, LT3-P's full showings), each once, in that order. */
  readonly cameToMindIds?: readonly string[];
}

export interface ResidentClose {
  readonly ended: string;
  readonly tools: readonly string[];
  /** The store's day counted lived (its night owed), or null when nothing was said in the conversation. */
  readonly dayLived: string | null;
  /** True: the close didn't run (the ceiling); the conversation is kept, and `sweep` tries it again. */
  readonly kept: boolean;
}

export interface ResidentNight {
  /** Whether the night finished: the dream's journal written (or declined). Not: it stays owed. */
  readonly ran: boolean;
  /** Why it didn't run (`none-owed`, `nights-off`, `paused`, `ceiling`, ...), `unfinished (<how>)`, or how it ended (`end_turn`). */
  readonly reason: string;
  readonly tools: readonly string[];
  /** The wake rendered again after it (`refreshWake`'s reason), or null when nothing ran. */
  readonly rendered: string | null;
}

/** What a beat did (`Residents#beat`). */
export interface ResidentBeat {
  /** Whether the model was woken for it. */
  readonly ran: boolean;
  /** Why not (`off`, `paused`, `resting`, `busy`, `no-phone`, `phone-unreachable`, `nothing-new`), or `done`, `ceiling`, `failed`. */
  readonly reason: string;
  /** Letters sent in it. */
  readonly sent: number;
  /** Letters waiting for the steward (sealed, first, a stranger's) as it ended. */
  readonly waiting: number;
  /** Whether a digest went to the steward. */
  readonly digest: boolean;
}

/** What a wake of its own time did (`Residents#ownWake`). */
export interface ResidentOwnWake {
  readonly ran: boolean;
  /** Why not (`app-off`, `off`, `paused`, `resting`, `slow`, `busy`, or `ownDue`'s word), or how it ended (`OwnOutcome`). */
  readonly reason: string;
}

export class Residents {
  private readonly deps: ResidentsDeps;
  private readonly opts: ResidentsOptions;
  private readonly now: () => number;
  private readonly conversations = new Map<string, Conversation>();
  /** Residents in a conversation or a night: one thing at a time each. */
  private readonly busyNames = new Set<string>();
  /** RES1b: a tick under way (a night outlasts the timer's 10 minutes): the next waits for the one after. */
  private ticking = false;
  /** RES1c: told the id of each conversation that ENDED (closed, or dropped after its last try), so a door's lines go with it. */
  private readonly endListeners = new Set<(conversation: string) => void>();

  constructor(deps: ResidentsDeps, opts: ResidentsOptions) {
    this.deps = deps;
    this.opts = opts;
    this.now = deps.now ?? ((): number => Date.now());
    // A reservation a crash left behind would hold its share of a MONTH's cap for weeks: counted as spent now (no call
    // of this process is out yet), as a call that threw is (fail closed).
    const month = utcMonth(this.now());
    for (const r of deps.accounts.residents.list()) {
      if (deps.accounts.spend.settleLeftovers(potOf(r.name), month) > 0) this.event("resident.leftovers");
      // RES2: a wake the last process left running is over, its cost what its day's pot holds.
      deps.accounts.residents.ownTime.closeCut(r.name, this.now(), (day) => {
        deps.accounts.spend.settleLeftovers(ownPotOf(r.name), day);
        const s = deps.accounts.spend.row(ownPotOf(r.name), day);
        return { micros: s.spent, calls: s.calls };
      });
    }
  }

  // ── the registry's side ────────────────────────────────────────────────

  /**
   * A new resident: a person of kind `resident` with an identity `resident` = its name and one store (made in the
   * same INSERT, so it is never counted), and its row. The store itself is made at its first open
   * (`startResidentStore`), or replaced whole by a store moved in. Refused (thrown) for a name taken or malformed.
   */
  add(name: string, o: AddResident = {}): ResidentRow {
    return addResident(this.deps.accounts, name, o, this.now());
  }

  /** The month's spend against the resident's cap. */
  budget(name: string): ResidentBudget {
    const r = this.row(name);
    const month = utcMonth(this.now());
    const s = this.deps.accounts.spend.row(potOf(name), month);
    const capMicros = r.capCents * 10_000;
    return { month, spentMicros: s.spent, reservedMicros: s.reserved, capMicros, ceilingMicros: Math.floor(capMicros * (this.opts.ceilingShare ?? RESIDENT_CEILING_SHARE)), calls: s.calls };
  }

  /** What may start now: `off` (no key), `paused`, `resting` (the cap reached), `slow` (past the slow share), or `on`. */
  pace(name: string): ResidentPace {
    const r = this.row(name);
    if (this.opts.model === null) return "off";
    if (r.state === "paused") return "paused";
    const b = this.budget(name);
    const committed = b.spentMicros + b.reservedMicros;
    if (committed >= b.capMicros) return "resting";
    if (committed >= b.capMicros * (this.opts.slowShare ?? RESIDENT_SLOW_SHARE)) return "slow";
    return "on";
  }

  // ── a conversation ─────────────────────────────────────────────────────

  /**
   * A conversation starts: the pace is decided here (refused when off, paused or resting, with words), the
   * resident's Claude Code-shaped wake is composed (`residentWake`), and the budget is read once for its frame.
   * `withWhom`: who it is with, in plain words ("Mike, your steward, here live").
   */
  async open(name: string, withWhom: string, o: { phone?: PhoneSession | null; beat?: boolean; chat?: boolean; keptWithWhom?: string; own?: NonNullable<Conversation["own"]> } = {}): Promise<{ conversation: string; pace: ResidentPace }> {
    const r = this.row(name);
    const pace = this.pace(name);
    if (pace === "off") throw new ResidentRefused("off", RESIDENT_WORDS.off);
    if (pace === "paused") throw new ResidentRefused("paused", RESIDENT_WORDS.paused);
    if (pace === "resting") {
      this.event("resident.resting");
      // The month's email (once) when it is first met at rest, as well as when it is first slow.
      this.slowed(name);
      throw new ResidentRefused("resting", RESIDENT_WORDS.resting(monthTurns(this.now())));
    }
    if (this.busyNames.has(name)) throw new ResidentRefused("busy", RESIDENT_WORDS.busy);
    this.busyNames.add(name);
    try {
      if (pace === "slow") this.slowed(name);
      const where = this.where(r);
      // RES2: its own time wakes quiet: a reminder is left for a wake with someone there to tell.
      const { session, wake } = await this.wakeOf(where, o.own !== undefined);
      const b = this.budget(name);
      const id = randomUUID();
      // RES1c: a private chat has no hands (no phone, no work files) and says none.
      const chat = o.chat === true;
      const phone = chat ? null : o.phone !== undefined ? o.phone : this.phoneOf(name);
      const work = chat ? null : this.workOf(name);
      const hands = residentHandsLine({ phone: phone !== null, work: work !== null });
      const budget = residentBudgetLine({ committedMicros: b.spentMicros + b.reservedMicros, capMicros: b.capMicros, ceilingMicros: b.ceilingMicros, modelId: r.model, slow: pace === "slow", turns: monthTurns(this.now()) });
      this.conversations.set(id, {
        id,
        name,
        personId: r.personId,
        storeId: where.storeId,
        timeZone: where.timeZone,
        withWhom,
        modelId: r.model,
        wake,
        budgetLine: hands === "" ? budget : `${budget}\n\n${hands}`,
        history: [],
        session,
        lastAt: this.now(),
        // RES2: a wake of its own time is `ownWake`'s to end: never the sweep's to close, nor written to.
        busy: o.own !== undefined,
        overTold: false,
        livedDay: null,
        pending: null,
        chapterLanded: false,
        phone,
        work,
        beat: o.beat === true,
        chat,
        keptWithWhom: o.keptWithWhom ?? null,
        firstFrom: null,
        forgetAsked: false,
        ...(o.own === undefined ? {} : { own: o.own }),
      });
      return { conversation: id, pace };
    } catch (err) {
      this.busyNames.delete(name);
      throw err;
    }
  }

  /**
   * One message in, one reply out: per-turn recall on the message, the over-cap note once, the budget's ceiling as a
   * fixed line. `from` (RES1c, the private chat): who wrote it, said on the message's first line (`residentFromLine`);
   * the per-turn recall reads the message alone.
   */
  async say(conversation: string, text: string, o: { from?: string } = {}): Promise<ResidentReply> {
    const c = this.conversations.get(conversation);
    if (c === undefined) throw new ResidentRefused("closed", RESIDENT_WORDS.closed);
    return this.exchange(c, text, c.chat ? "chat" : "converse", o.from);
  }

  /**
   * RES1c: whether a conversation is open for messages: not closed, and not kept only for its close to be tried again
   * (a pending close still holds its lines for the write-up, but no page shows them).
   */
  isOpen(conversation: string): boolean {
    const c = this.conversations.get(conversation);
    return c !== undefined && c.pending === null;
  }

  /** RES1c: told each conversation's id when it ends (closed, or dropped after its close's last try). Returns the unsubscribe. */
  onEnded(fn: (conversation: string) => void): () => void {
    this.endListeners.add(fn);
    return () => this.endListeners.delete(fn);
  }

  /**
   * RES1c: a read of the resident's store in its own queue (the private chat's panel: recent memories, its page, last
   * night). Refused (thrown) as a conversation would be when its store isn't open to the server.
   */
  read<T>(name: string, fn: (server: McpServer) => T | Promise<T>): Promise<T> {
    const r = this.row(name);
    const where = this.where(r);
    return this.inStore({ personId: r.personId, ...where }, async (server) => fn(server));
  }

  /** One message of a conversation (`converse`) or a beat's ask (`beat`). */
  private async exchange(c: Conversation, text: string, kind: "converse" | "chat" | "beat", from?: string): Promise<ResidentReply> {
    if (c.busy || c.pending !== null) throw new ResidentRefused("busy", RESIDENT_WORDS.busy);
    c.busy = true;
    try {
      await this.freshSession(c);
      // Crossed during this conversation: told once, and it goes on (decision 1: never cut off mid-conversation).
      const b = this.budget(c.name);
      const over = !c.overTold && b.spentMicros + b.reservedMicros >= b.capMicros;
      if (over) c.overTold = true;
      // RES1e: the user's line is stamped with its own send time (the reply with its own).
      const sentAt = this.now();
      const { block: came, surfaced, ids: cameIds } = await this.cameToMind(c, text);
      const sent = `${from === undefined ? "" : residentFromLine(from)}${text}${came}${over ? residentOverCapNote(monthTurns(this.now()), b.ceilingMicros) : ""}`;
      if (c.firstFrom === null && from !== undefined) c.firstFrom = from;
      // RES1e: the switch, and whether this speaker was told, read ONCE for this message, before it is answered: what the
      // frame says and what is kept agree, and an ack that lands while it is answered (another tab) keeps nothing of it.
      const keeps = kind === "chat" && this.keeps(c.name);
      const keepThis = keeps && from !== undefined && this.deps.accounts.residents.toldOfTranscripts(c.name, from);
      let result: TurnResult;
      try {
        result = await this.ask(c, kind, c.modelId, sent, c.history, RESIDENT_TOOLS[kind], kind === "chat" ? this.diaryState(c.name, keeps) : undefined);
      } catch (err) {
        if (err instanceof OverCap) {
          // The one cut-off there is: said in its history, so the rest of the conversation and its close know.
          this.ceilingHit(c.name);
          c.history.push({ role: "user", text: sent }, { role: "assistant", text: RESIDENT_CEILING_NOTE });
          c.lastAt = this.now();
          if (keepThis) await this.keepLines(c, from, text, RESIDENT_WORDS.ceiling, sentAt);
          // What the turn did before the ceiling stopped it still happened (RES1d: the panel counts it).
          return { reply: RESIDENT_WORDS.ceiling, calls: callsBeforeThrow(err), ended: "ceiling", toldOverCap: over, cameToMind: surfaced, cameToMindIds: cameIds };
        }
        throw err;
      } finally {
        this.afterSpend(c.name);
      }
      c.history.push({ role: "user", text: sent }, { role: "assistant", text: result.text.length === 0 ? "(no reply)" : result.text });
      c.lastAt = this.now();
      // RES1e: the page's words (not what the model was handed: no recall, no server notes), when the switch is on.
      if (keepThis) await this.keepLines(c, from, text, result.text.length === 0 ? "(no reply)" : result.text, sentAt);
      // The day is LIVED from its first answer, not its close: a close that fails, or a restart (every deploy) that
      // loses the conversation, still leaves its night owed.
      if (c.livedDay === null) {
        c.livedDay = await this.inStore(c, async (server) => server.counterpart.store.today());
        this.deps.accounts.residents.noteDayLived(c.name, c.livedDay);
      }
      return { reply: result.text, calls: result.calls, ended: result.ended, toldOverCap: over, cameToMind: surfaced, cameToMindIds: cameIds };
    } finally {
      c.busy = false;
    }
  }

  /**
   * The conversation ends: the close ask (`session_end` and `chapter`) with the conversation in front of it, then its
   * session ends and its lines go (no transcript). The day was counted lived at its first answer (`say`). The close
   * runs whatever the pace (it belongs to a conversation already under way), under the ceiling.
   *
   * A CLOSE THAT FAILS KEEPS THE WRITE-UP: a model call that throws is tried once more at once; if that fails too
   * (or the ceiling stops it), the conversation is KEPT with its lines, the resident stays busy, and `sweep` tries the
   * close again on a back-off (`residentBackoffMs`), so what the conversation held still reaches `session_end`. The
   * ceiling never counts as a try (it lifts when the month turns or the cap rises); other failures give up after
   * `RESIDENT_CLOSE_MAX_TRIES` (the conversation goes, `resident.close.dropped`). A failure is thrown to the caller
   * (the conversation kept); the ceiling comes back as `kept: true`.
   */
  async close(conversation: string): Promise<ResidentClose> {
    const c = this.conversations.get(conversation);
    if (c === undefined) throw new ResidentRefused("closed", RESIDENT_WORDS.closed);
    if (c.busy) throw new ResidentRefused("busy", RESIDENT_WORDS.busy);
    c.busy = true;
    // RES1e: a kept conversation is closing: a restart from here finishes its close, never brings it back to the page.
    try {
      this.deps.accounts.residents.noteConversationClosing(c.id, this.now());
    } catch {
      /* a ledger line */
    }
    let done = false;
    try {
      if (c.history.length === 0) {
        done = true;
        return { ended: "empty", tools: [], dayLived: null, kept: false };
      }
      await this.freshSession(c);
      let result: TurnResult | null = null;
      let failure: unknown = null;
      for (let attempt = 0; attempt < 2 && result === null; attempt++) {
        try {
          // A retry after a chapter landed: told so, and not offered `chapter` again.
          result = c.chapterLanded
            ? await this.ask(c, "close", c.modelId, `${RESIDENT_CLOSE_ASK}${RESIDENT_CHAPTER_LANDED}`, c.history, RESIDENT_TOOLS.close.filter((t) => t !== "chapter"))
            : await this.ask(c, "close", c.modelId, RESIDENT_CLOSE_ASK, c.history);
        } catch (err) {
          failure = err;
          // What the failed attempt already did (`turn.ts#callsBeforeThrow`): a chapter that landed stays landed.
          if (callsBeforeThrow(err).some((k) => k.name === "chapter" && k.ok)) c.chapterLanded = true;
          if (err instanceof ResidentGone || err instanceof StoreLocked) {
            done = true;
            throw err;
          }
          if (err instanceof OverCap) {
            this.ceilingHit(c.name);
            break;
          }
        } finally {
          this.afterSpend(c.name);
        }
      }
      if (result !== null) {
        done = true;
        return { ended: result.ended, tools: result.calls.map((k) => `${k.name}${k.ok ? "" : " (refused)"}`), dayLived: c.livedDay, kept: false };
      }
      const ceiling = failure instanceof OverCap;
      const tries = (c.pending?.tries ?? 0) + (ceiling ? 0 : 1);
      if (tries >= RESIDENT_CLOSE_MAX_TRIES) {
        done = true;
        this.event("resident.close.dropped");
        throw failure;
      }
      c.pending = { tries, retryAt: this.now() + residentBackoffMs(Math.max(1, tries)) };
      this.event("resident.close.failed");
      if (ceiling) return { ended: "ceiling", tools: [], dayLived: c.livedDay, kept: true };
      throw failure;
    } finally {
      c.busy = false;
      if (done) {
        // A conversation (not a beat: it sends its own) that saw letters waiting for the steward tells him: reading
        // them may have put out his unread light on the phone.
        // Each waiting letter is told once: the ids a beat or an earlier close told (`beat_told`) aren't told again.
        if (!c.beat && c.phone !== null) this.tellClose(c.name, c.phone.ledger, c.withWhom);
        // Its session ends, as Claude Code's SessionEnd ends one (no later wake names it open), and it goes.
        await this.inStore(c, async (server) => server.residentSessionEnd(c.session)).catch(() => undefined);
        this.conversations.delete(c.id);
        this.busyNames.delete(c.name);
        // RES1e: a kept conversation is over in the ledger (a restart doesn't reload it). No row: nothing was kept.
        try {
          this.deps.accounts.residents.noteConversationClosed(c.id, this.now());
        } catch {
          /* a ledger line; the next start closes it */
        }
        for (const fn of this.endListeners) {
          try {
            fn(c.id);
          } catch {
            /* a listener, never a failure */
          }
        }
      }
    }
  }

  /**
   * THE NIGHT AFTER A DAY LIVED: on a quiet wake of its own (`residentWake({night: true})`, which claims nothing),
   * `dream` launch followed to its end on the night's model, then the held page kept and the wake rendered again
   * (`refreshWake`), whatever the night got done, so the next conversation wakes to tonight's page. Runs only when
   * a day is owed, the resident's `nights` is `after-day`, it is not paused or busy, and the month is under the
   * ceiling (resting is fine: the night belongs to the day already lived). Its session ends however it went.
   *
   * DONE: the dream's journal written, a decline, or the engine saying there is nothing to do (`begin` refused
   * `nothing-new`, or `dreamed-today`: this store dreamed today already). DREAMING OFF in the store (`dreaming-off`):
   * no night is owed; the registry's `nights` goes `off` to match, and the steward is told (event, one email). The
   * frame refuses a night's `dream` `setting` call, so a night never turns dreaming off by itself. Anything else is
   * UNFINISHED: still owed, one more try counted, and the scheduler waits `residentBackoffMs` before the next
   * (`nightRetryAt`). A night cut off by its rounds AFTER its journal counts as done, and is logged
   * (`resident.night.cut`): its reflection and page are not resumed (INTERFACE-GAPS).
   */
  async night(name: string): Promise<ResidentNight> {
    const r = this.row(name);
    const skip = (reason: string): ResidentNight => ({ ran: false, reason, tools: [], rendered: null });
    if (r.nightOwed === null) return skip("none-owed");
    if (r.nights !== "after-day") return skip("nights-off");
    if (this.opts.model === null) return skip("off");
    if (r.state === "paused") return skip("paused");
    const b = this.budget(name);
    if (b.spentMicros + b.reservedMicros >= b.ceilingMicros) return skip("ceiling");
    if (this.busyNames.has(name)) return skip("busy");
    this.busyNames.add(name);
    const began = this.now();
    let where: { storeId: string; timeZone: string | undefined } | null = null;
    let c: Conversation | null = null;
    try {
      where = this.where(r);
      const { session, wake } = await this.wakeOf(where, true);
      c = { id: randomUUID(), name, personId: r.personId, storeId: where.storeId, timeZone: where.timeZone, withWhom: "nobody: it is your night", modelId: r.nightModel ?? r.model, wake, budgetLine: "", history: [], session, lastAt: began, busy: true, overTold: true, livedDay: null, pending: null, chapterLanded: false, phone: null, work: null, beat: false, chat: false, keptWithWhom: null, firstFrom: null, forgetAsked: false };
      let result: TurnResult;
      try {
        result = await this.ask(c, "night", c.modelId, RESIDENT_NIGHT_ASK, []);
      } catch (err) {
        if (err instanceof OverCap) {
          this.ceilingHit(name);
          this.unfinished(name);
          return { ran: false, reason: "ceiling", tools: [], rendered: await this.renderAgain(where, began) };
        }
        throw err;
      } finally {
        this.afterSpend(name);
      }
      const tools = result.calls.map((k) => `${k.name}${k.ok ? "" : " (refused)"}`);
      const rendered = await this.renderAgain(where, began);
      const dream = result.calls.filter((k) => k.name === "dream");
      const refusedFor = (k: ToolCall): string | null => {
        if (k.ok) return null;
        const v = k.structured?.["reason"];
        return typeof v === "string" ? v : (/"reason":\s*"([a-z-]+)"/.exec(k.result)?.[1] ?? null);
      };
      if (dream.some((k) => refusedFor(k) === "dreaming-off")) {
        this.deps.accounts.residents.set(name, { nights: "off" });
        this.deps.accounts.residents.clearNightOwed(name);
        this.dreamingOff(name);
        return { ran: false, reason: "dreaming-off", tools, rendered };
      }
      const journaled = dream.some((k) => k.ok && k.input["phase"] === "journal");
      const finished = journaled || dream.some((k) => k.ok && k.input["phase"] === "decline") || dream.some((k) => ["nothing-new", "dreamed-today"].includes(refusedFor(k) ?? ""));
      if (finished) {
        this.deps.accounts.residents.noteNight(name, this.now());
        this.event(journaled && result.ended === "rounds" ? "resident.night.cut" : "resident.night");
        return { ran: true, reason: result.ended, tools, rendered };
      }
      this.unfinished(name);
      this.event("resident.night.failed");
      return { ran: false, reason: `unfinished (${result.ended})`, tools, rendered };
    } catch (err) {
      this.event("resident.night.failed");
      this.unfinished(name);
      if (where !== null) await this.renderAgain(where, began);
      if (err instanceof ResidentGone || err instanceof StoreLocked || err instanceof ResidentRefused) return skip("gone");
      throw err;
    } finally {
      const ended = c;
      if (ended !== null) await this.inStore(ended, async (server) => server.residentSessionEnd(ended.session)).catch(() => undefined);
      this.busyNames.delete(name);
    }
  }

  /**
   * For the scheduler (`tick`, RES1b). Never throws.
   *   - Conversations: a close waiting to be tried again whose back-off is over, and any idle past
   *     `RESIDENT_IDLE_CLOSE_MS`, are closed (a failure keeps it for a later sweep, until its tries run out).
   *   - Nights: each resident owed one, its back-off over, not busy, and only once the owed day is OVER in its
   *     store's own day (never mid-day: a night follows the day it lived).
   */
  async sweep(): Promise<{ closed: number; nights: number }> {
    const closed = await this.sweepConversations();
    let nights = 0;
    for (const r of this.deps.accounts.residents.list()) {
      if (r.nightOwed === null || r.nights !== "after-day" || r.state !== "on" || this.busyNames.has(r.name)) continue;
      if (r.nightRetryAt !== null && this.now() < r.nightRetryAt) continue;
      try {
        const where = this.where(r);
        const today = await this.inStore({ personId: r.personId, ...where }, async (server) => server.counterpart.store.today());
        if (r.nightOwed >= today) continue;
        if ((await this.night(r.name)).ran) nights += 1;
      } catch {
        /* the next sweep */
      }
    }
    return { closed, nights };
  }

  /**
   * The conversations' half of `sweep`: a close waiting to be tried again whose back-off is over, and any idle past
   * `RESIDENT_IDLE_CLOSE_MS`, are closed. `chatOnly` (RES1c): only the private chat's, which the app's timer sweeps
   * whatever the schedule switch says (its lines must not outlive an idle conversation). Never throws.
   */
  async sweepConversations(o: { chatOnly?: boolean } = {}): Promise<number> {
    let closed = 0;
    for (const c of [...this.conversations.values()]) {
      if (c.busy || (o.chatOnly === true && !c.chat)) continue;
      if (c.pending !== null ? this.now() < c.pending.retryAt : this.now() - c.lastAt < RESIDENT_IDLE_CLOSE_MS) continue;
      try {
        if (!(await this.close(c.id)).kept) closed += 1;
      } catch {
        /* kept for a later sweep on its back-off, or dropped after its last try (`close` decides) */
      }
    }
    return closed;
  }

  /**
   * A BEAT (RES1b): the server wakes the resident on its own to look after its letters. Decided by the pace first, so a
   * beat that can't run asks the phone nothing (resting, paused, off, busy). Then the phone's unread check (which
   * reads nothing; counted as a beat only once it answers): with nothing it could answer (all sealed or first letters, or none), the model is not woken
   * (`nothing-new`); the unread letters are read as envelopes for the steward only, and told when one is waiting that
   * wasn't told before (by id). A 401 stops its beats and tells the steward once (`phoneKeyRefused`). Otherwise a `beat`
   * conversation (its phone tools, its work files), then its close, so the day is lived and its night owed. The
   * steward's digest goes once, whatever happened, made from the phone's ledger (never the model's words). A beat
   * is counted when it begins and never tried again at once: letters can't be unsent.
   */
  async beat(name: string): Promise<ResidentBeat> {
    const r = this.row(name);
    const skip = (reason: string, waiting = 0, digest = false): ResidentBeat => ({ ran: false, reason, sent: 0, waiting, digest });
    const pace = this.pace(name);
    if (pace === "off" || pace === "paused" || pace === "resting") return skip(pace);
    if (this.busyNames.has(name)) return skip("busy");
    const phone = this.phoneOf(name);
    if (phone === null) return skip("no-phone");
    let before: PhoneUnread;
    try {
      before = await phone.unread();
    } catch {
      // A key the phone refused stops its beats (told once); anything else isn't counted as a beat: the next tick asks
      // again (one cheap request, no model).
      if (phone.ledger.keyRefused) return skip(this.phoneKeyRefused(name));
      this.event("resident.beat.failed");
      return skip("phone-unreachable");
    }
    this.deps.accounts.residents.noteBeat(name, this.now());
    // The phone counts sealed and first letters apart over the same unread letters (a stranger's is usually both):
    // the larger of the two is what certainly waits, never their sum, so a contact's letter beside a stranger's wakes it.
    const waitingBefore = Math.max(before.sealed, before.firstContact);
    if (before.unread - waitingBefore <= 0) {
      if (waitingBefore === 0) return skip("nothing-new");
      // Named for the steward (the model is woken for nothing): told when a letter is waiting that wasn't told before.
      try {
        await phone.envelopes();
      } catch {
        // Named at a later beat.
        return skip(phone.ledger.keyRefused ? this.phoneKeyRefused(name) : "nothing-new", waitingBefore);
      }
      const ids = phone.ledger.waiting().map((l) => l.id);
      const told = new Set(r.beatTold);
      const digest = ids.some((id) => !told.has(id)) && this.sendDigest(name, phone.ledger, before, "nothing it could answer came, so it wasn't woken");
      this.deps.accounts.residents.noteBeatTold(name, ids);
      return skip("nothing-new", waitingBefore, digest);
    }
    let conversation: string;
    try {
      conversation = (await this.open(name, RESIDENT_BEAT_WITH, { phone, beat: true })).conversation;
    } catch (err) {
      if (err instanceof ResidentRefused) return skip(err.reason);
      throw err;
    }
    let reason = "done";
    try {
      const c = this.conversations.get(conversation);
      if (c === undefined) throw new ResidentRefused("closed", RESIDENT_WORDS.closed);
      const reply = await this.exchange(c, RESIDENT_BEAT_ASK, "beat");
      if (reply.ended === "ceiling") reason = "ceiling";
    } catch {
      reason = "failed";
      this.event("resident.beat.failed");
    } finally {
      // Closed whatever happened: a close that fails is kept and tried again by `sweep`.
      await this.close(conversation).catch(() => undefined);
    }
    const waiting = Math.max(waitingBefore, phone.ledger.waiting().length);
    const outcome = reason === "done" ? "it read its letters" : reason === "ceiling" ? "the month's hard ceiling stopped it" : "it failed partway";
    const digest = this.sendDigest(name, phone.ledger, before, outcome);
    this.deps.accounts.residents.noteBeatTold(name, phone.ledger.waiting().map((l) => l.id));
    if (phone.ledger.keyRefused) this.phoneKeyRefused(name);
    this.event("resident.beat");
    return { ran: true, reason, sent: phone.ledger.sent.length, waiting, digest };
  }

  /**
   * THE SCHEDULER'S TICK (RES1b; the app's 10-minute timer calls it). OFF unless the app-wide switch is on
   * (`ResidentsOptions.schedule`): then nothing at all runs. On: `sweep` (idle closes, owed nights), then a beat for
   * each resident whose `beats` is on and whose beat is due (`beatDue`), one resident at a time. A tick under way makes
   * the next one a no-op. Never throws.
   */
  async tick(): Promise<{ off: boolean; closed: number; nights: number; beats: number; wakes?: number }> {
    if (this.opts.schedule !== true || this.opts.model === null) return { off: true, closed: 0, nights: 0, beats: 0 };
    if (this.ticking) return { off: false, closed: 0, nights: 0, beats: 0 };
    this.ticking = true;
    try {
      const swept = await this.sweep();
      let beats = 0;
      for (const r of this.deps.accounts.residents.list()) {
        try {
          if (!this.beatDue(r)) continue;
          if ((await this.beat(r.name)).ran) beats += 1;
        } catch {
          /* the next tick */
        }
      }
      if (this.opts.ownTime !== true) return { off: false, closed: swept.closed, nights: swept.nights, beats };
      // RES2: then its own time, for each resident whose pace makes one due.
      let wakes = 0;
      for (const r of this.deps.accounts.residents.list()) {
        try {
          if ((await this.ownWake(r.name)).ran) wakes += 1;
        } catch {
          /* the next tick */
        }
      }
      return { off: false, closed: swept.closed, nights: swept.nights, beats, wakes };
    } finally {
      this.ticking = false;
    }
  }

  /**
   * A WAKE OF ITS OWN TIME (RES2; the rules and words in `resident-own-time.ts`). Starts only with both app-wide switches
   * on, the resident on, its pace due, nothing else of its under way (a chat, a beat, a night, a close waiting to be
   * tried again), and the month under the slow share: past it, what is left is for its chats and nights.
   *
   * ONE ASK, NO CLOSE: a close that fails keeps a resident busy for hours, and here it would keep a person from
   * talking to it. So its journal and its note to itself are tools of the ask, and it is over when the ask is.
   *
   * STOPPED AT ONCE: `live` is read before every model call and every tool call, and each second while a model call is
   * out. The wake then ends there: a reply still being written is dropped (its cost is counted), and no tool it asks
   * for runs. What stops it: `wakes off`, `pause`, the time limit. The resident's own `my_time` isn't one of them: it
   * decides the next wake and may finish this one.
   *
   * SPEND: each call is held against the day's cap and the month's, at its worst case, before it is sent.
   */
  async ownWake(name: string): Promise<ResidentOwnWake> {
    const skip = (reason: string): ResidentOwnWake => ({ ran: false, reason });
    if (this.opts.schedule !== true || this.opts.ownTime !== true) return skip("app-off");
    const r = this.row(name);
    const own = this.deps.accounts.residents.ownTime;
    const spend = this.deps.accounts.spend;
    const pace = this.pace(name);
    if (pace !== "on") return skip(pace);
    if (this.busyNames.has(name)) return skip("busy");
    const where = this.where(r);
    const zone = where.timeZone ?? "UTC";
    const began = this.now();
    const { day } = localTime(began, zone);
    const settings = own.get(name);
    const before = spend.row(ownPotOf(name), day);
    const why = ownDue({ settings, recent: own.wakes(name, 8), now: began, zone, dayMicros: before.spent + before.reserved, dayCalls: before.calls });
    if (why !== "due") return skip(why);
    const id = randomUUID();
    // Its row first: whatever happens from here, this was the slot's wake.
    own.begin(id, name, day, began);
    let halted: "stopped" | "time" | null = null;
    const live = (): boolean => {
      if (halted !== null) return false;
      if (this.now() - began >= OWN_MAX_MS) halted = "time";
      else if (own.get(name).pace === "none" || this.deps.accounts.residents.get(name)?.state !== "on") halted = "stopped";
      return halted === null;
    };
    let c: Conversation | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    let outcome: OwnOutcome = "error";
    try {
      const turns = Math.min(RESIDENT_ROUNDS.own, settings.dayTurns - before.calls);
      const { conversation } = await this.open(name, OWN_WITH, { phone: null, keptWithWhom: ownKeptWith(Object.values(RESIDENT_CHAT_HOLDERS)), own: { id, day, turns, live } });
      c = this.conversations.get(conversation) as Conversation;
      // The transcripts switch, read once: what the wake is told and what is kept agree, however it is flipped meanwhile.
      const keeps = this.keeps(name);
      const turn = this.ask(c, "own", c.modelId, ownAsk({ steps: turns, work: c.work !== null }), [], RESIDENT_TOOLS.own, this.diaryState(name, keeps));
      // It may end after the wake was stopped: heard by nobody then.
      turn.catch(() => undefined);
      const stop = new Promise<never>((_, reject) => {
        timer = setInterval(() => {
          try {
            if (!live()) reject(new SpendClosed());
          } catch (err) {
            reject(err);
          }
        }, OWN_POLL_MS);
        timer.unref?.();
      });
      const result = await Promise.race([turn, stop]);
      outcome = result.ended === "rounds" ? "turns" : result.ended === "refusal" ? "error" : "done";
      if (outcome === "done" && keeps) await this.keepOwnTime(c, result.text, began);
    } catch (err) {
      outcome = halted ?? (err instanceof OverCap ? "capped" : "error");
    } finally {
      clearInterval(timer);
      // Nothing of it goes on from here, a reply still out included.
      halted ??= "stopped";
      if (c !== undefined) {
        const ended = c;
        await this.inStore(ended, async (server) => server.residentSessionEnd(ended.session)).catch(() => undefined);
        // What it saved, in the wake it has next (store work only, no model).
        await this.renderAgain(where, began);
        this.conversations.delete(ended.id);
        this.busyNames.delete(name);
      }
      const after = spend.row(ownPotOf(name), day);
      const fails = own.end(id, { at: this.now(), outcome, turns: after.calls - before.calls, micros: after.spent + after.reserved - before.spent - before.reserved });
      this.afterSpend(name);
      this.event(outcome === "error" ? "resident.own.failed" : "resident.own");
      if (outcome === "error" && fails >= OWN_MAX_FAILS) this.ownStopped(name);
    }
    return { ran: true, reason: outcome };
  }

  /**
   * RES2: with its transcripts on, a wake that finished by itself keeps its last words in the diary, as an exchange with
   * the server, and is over in the ledger at once (a restart must never bring it back to the page as an open chat).
   * Searched, listed and forgotten as any kept conversation. Off, or asked to forget: nothing. Never throws.
   */
  private async keepOwnTime(c: Conversation, words: string, began: number): Promise<void> {
    // Turned off since it began: nothing more is kept, whatever it was told.
    if (!this.keeps(c.name) || c.forgetAsked || words.length === 0) return;
    try {
      const reg = this.deps.accounts.residents;
      const landed = await this.inStore(c, async () => this.diaryOf(c.storeId).keep(c.id, { from: OWN_DIARY_FROM, text: OWN_DIARY_LINE, resident: residentName(c.name), reply: words, sentAt: began }));
      reg.noteConversationKept({ id: c.id, name: c.name, opener: OWN_DIARY_FROM, at: this.now(), lines: landed, speakers: [OWN_DIARY_FROM], closed: true });
    } catch {
      this.event("resident.transcript.failed");
    }
  }

  /** RES2: several wakes in a row failed: none until the steward sets the pace again, and he is told once a month. */
  private ownStopped(name: string): void {
    this.event("resident.own.stopped");
    this.alertOnce(
      "own-time",
      name,
      `Counterparts: ${name}'s own time stopped`,
      `${String(OWN_MAX_FAILS)} of ${name}'s wakes in a row failed, so the server starts no more. Its chats and nights are unchanged.\n\nTo look: main.ts resident ${name} wakes. To start it again: main.ts resident ${name} wakes <pace>.\n`,
      true,
    );
  }

  /**
   * RES2: something saved in a wake (a memory, a journal entry, a note to itself): counted in its record as it lands, and,
   * unless the steward turned those nights off, the day is lived and owes a night. A wake that saves nothing owes none.
   */
  private ownSaved(c: Conversation, id: string, name: string, args: Record<string, unknown>, out: unknown, server: McpServer): void {
    if ((out as { isError?: boolean } | null)?.isError === true) return;
    const some = (v: unknown): boolean => (Array.isArray(v) ? v.length > 0 : typeof v === "string" && v.trim() !== "");
    if (!(name === "remember" || name === "chapter" || (name === "session_end" && (some(args["memories"]) || some(args["handoff"]))))) return;
    try {
      const reg = this.deps.accounts.residents;
      reg.ownTime.noteSave(id);
      if (reg.ownTime.get(c.name).nights === "on") reg.noteDayLived(c.name, server.counterpart.store.today());
    } catch {
      /* a ledger line, never a failure */
    }
  }

  /** Whether a resident's beat is due now: beats on, the pace `on` (or `slow`, half as often), its spacing past, and its local hours. */
  beatDue(r: ResidentRow): boolean {
    if (r.beats !== "on" || r.state !== "on") return false;
    const pace = this.pace(r.name);
    if (pace !== "on" && pace !== "slow") return false;
    const every = (this.opts.beatEveryMs ?? RESIDENT_BEAT_EVERY_MS) * (pace === "slow" ? RESIDENT_SLOW_BEAT_FACTOR : 1);
    if (r.lastBeatAt !== null && this.now() - r.lastBeatAt < every) return false;
    const [from, to] = this.opts.beatHours ?? RESIDENT_BEAT_HOURS;
    let zone = "UTC";
    try {
      zone = this.where(r).timeZone ?? "UTC";
    } catch {
      return false;
    }
    const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: zone }).format(new Date(this.now())));
    return hour >= from && hour < to;
  }

  /**
   * The phone refused the resident's key (401: revoked or wrong): its beats stop (`beats off`, so no tick asks again)
   * and the steward is told once a month. A new key in the environment and `resident <name> beats on` start them again.
   */
  private phoneKeyRefused(name: string): string {
    try {
      this.deps.accounts.residents.set(name, { beats: "off" });
    } catch {
      /* told all the same */
    }
    this.event("resident.phone.refused");
    this.alertOnce(
      "phone-key",
      name,
      `Counterparts: ${name}'s phone key was refused`,
      `AI Phone refused ${name}'s key (401): revoked or wrong. Its beats are off now, so nothing asks the phone again.\n\nMake a new key on its phone page, set RESIDENT_PHONE_KEY_${name.toUpperCase().replace(/-/g, "_")} in Railway, deploy, then: main.ts resident ${name} beats on.\n`,
      true,
    );
    return "phone-key-refused";
  }

  /** A new phone for one conversation, when the resident has a key; else null (no tools, nothing said). */
  private phoneOf(name: string): PhoneSession | null {
    const p = this.opts.phone;
    const key = p?.keys.get(name);
    if (p === undefined || key === undefined || key === "") return null;
    return new PhoneSession({ origin: p.origin, key, ...(p.pairCap === undefined ? {} : { pairCap: p.pairCap }), ...(p.timeoutMs === undefined ? {} : { timeoutMs: p.timeoutMs }) });
  }

  /** The resident's work folder, when one was copied in (a real folder, not a link); else null. */
  private workOf(name: string): string | null {
    const root = this.deps.workRoot;
    if (root === undefined) return null;
    const dir = workDirOf(root, name);
    try {
      return existsSync(dir) && lstatSync(dir).isDirectory() ? dir : null;
    } catch {
      return null;
    }
  }

  /** One beat's digest to the steward, when there is something to say and somewhere to send it. Never throws. */
  private sendDigest(name: string, ledger: PhoneLedger | null, before: PhoneUnread | null, outcome: string): boolean {
    try {
      const page = this.opts.phone?.page?.(name);
      const d = beatDigest({ name, ledger, before, outcome, ...(page === undefined ? {} : { phonePage: page }) });
      const to = (this.opts.stewardTo ?? this.deps.alertTo ?? "").trim();
      if (d === null || to === "" || this.deps.mailer === undefined) return false;
      void this.deps.mailer.send({ to, subject: d.subject, text: d.text }).catch(() => this.event("resident.digest.failed"));
      return true;
    } catch {
      return false;
    }
  }

  /** A conversation's close: the digest only when a waiting letter is new to `beat_told`; the ids told are added (bounded there). */
  private tellClose(name: string, ledger: PhoneLedger, withWhom: string): void {
    try {
      const ids = ledger.waiting().map((l) => l.id);
      const reg = this.deps.accounts.residents;
      const told = new Set(reg.get(name)?.beatTold ?? []);
      if (!ids.some((id) => !told.has(id))) return;
      this.sendDigest(name, ledger, null, `a conversation with ${withWhom} saw letters that wait for you`);
      reg.noteBeatTold(name, [...ids, ...told]);
    } catch {
      /* a digest, never a failure */
    }
  }

  /** Open conversations, for a status line. */
  openConversations(): number {
    return this.conversations.size;
  }

  // ── RES1e: transcripts, once it agreed ─────────────────────────────────

  /** Whether the resident keeps transcripts now (read at each message: the CLI flips it beside the running server). */
  keeps(name: string): boolean {
    try {
      return this.deps.accounts.residents.get(name)?.transcripts === "on";
    } catch {
      return false;
    }
  }

  /**
   * RES1e: "on" (it keeps transcripts), "earlier" (off, with kept conversations still in its diary: they stay
   * searchable and forgettable), or "off" (nothing kept, ever or any more: today's words and tools exactly).
   */
  diaryState(name: string, keepsNow?: boolean): "on" | "earlier" | "off" {
    if (keepsNow ?? this.keeps(name)) return "on";
    try {
      return this.deps.accounts.residents.conversations(name).some((r) => r.forgottenAt === null && r.erasedAt === null && r.lines > 0) ? "earlier" : "off";
    } catch {
      return "off";
    }
  }

  private diaryOf(storeId: string): ResidentDiary {
    return new ResidentDiary(diaryDatabase(this.deps.tenants.root, storeId), diaryDir(this.deps.tenants.root, storeId), this.now);
  }

  /**
   * The resident's conversations asked to be forgotten, erased or not: fenced off from its search, so rows a restore
   * from before an erase brought back never answer (`eraseForgotten` deletes them again).
   */
  private hiddenOf(name: string): string[] {
    return this.deps.accounts.residents
      .conversations(name)
      .filter((r) => r.forgottenAt !== null || r.erasedAt !== null)
      .map((r) => r.id);
  }

  /**
   * RES1e: one exchange of a private chat kept in the resident's diary. Called only when its switch was on, and its
   * speaker told (their page acked the notice, `resident-chat.ts#ackTold`), as the message arrived: `exchange` reads
   * both once, before it is answered. Not for a conversation asked to be forgotten. Never throws: a turn never fails
   * for its transcript.
   */
  private async keepLines(c: Conversation, from: string | undefined, text: string, reply: string, sentAt: number): Promise<void> {
    if (!c.chat || from === undefined || c.forgetAsked) return;
    try {
      const reg = this.deps.accounts.residents;
      const led = reg.conversation(c.id);
      if (led !== null && (led.forgottenAt !== null || led.erasedAt !== null)) return;
      // In the store's queue: the diary is a table in its database.
      const landed = await this.inStore(c, async () => this.diaryOf(c.storeId).keep(c.id, { from, text, resident: residentName(c.name), reply, sentAt }));
      reg.noteConversationKept({ id: c.id, name: c.name, opener: c.firstFrom ?? from, at: this.now(), lines: landed, speakers: [from], session: c.session });
    } catch {
      this.event("resident.transcript.failed");
    }
  }

  /**
   * RES1e: forget one kept conversation (by its id, a unique 8-character prefix, or `this`, the asking conversation):
   * hidden from its search and the page at once, erased when its day's hold runs out (`eraseForgotten`). `by`: who
   * asked (`resident`, `steward`). Words for whoever asked.
   */
  forgetConversation(name: string, which: string, by: string, current?: { readonly id: string; forgetAsked: boolean }): { ok: boolean; words: string } {
    const reg = this.deps.accounts.residents;
    const asked = which.trim().replace(/^log:/, "").replace(/#.*$/, "");
    const isThis = current !== undefined && (asked === "this" || asked === current.id);
    const row = isThis ? reg.conversation(current.id) : reg.conversationByPrefix(name, asked);
    if (row === null || row.name !== name) {
      if (isThis) {
        // Nothing of it kept yet: nothing will be.
        current.forgetAsked = true;
        return { ok: true, words: "Done: nothing of this conversation will be kept in your diary." };
      }
      return { ok: false, words: `No kept conversation by that id. recall with handle "transcripts" lists them (the <id> in log:<id>).` };
    }
    if (row.erasedAt !== null) return { ok: true, words: "That conversation was erased already." };
    reg.noteConversationForgotten(row.id, by, this.now());
    if (isThis) current.forgetAsked = true;
    return { ok: true, words: `Done: that conversation (${row.id.slice(0, 8)}) is out of your diary's search and the page now; its words are erased in a day (until then the steward can undo it), and ${RESIDENT_BACKUP_PURGE_WORDS}. Your memories are unchanged.` };
  }

  /**
   * RES1e: the forgotten conversations whose day's hold ran out, erased from their diaries (core's strike), on the
   * app's timer whatever the residents' switches say. A resident whose store is gone is skipped (its tenant folder,
   * diary included, went with it). Never throws. Returns how many were erased.
   */
  async eraseForgotten(): Promise<number> {
    let erased = 0;
    const reg = this.deps.accounts.residents;
    // Erased already, and its rows back (a restore of the store from before the erase): deleted again.
    for (const r of reg.list()) {
      const gone = new Set(reg.conversations(r.name).filter((x) => x.erasedAt !== null).map((x) => x.id));
      if (gone.size === 0) continue;
      try {
        const where = this.where(r);
        await this.inStore({ personId: r.personId, ...where }, async () => {
          const diary = this.diaryOf(where.storeId);
          const back = diary.conversations().filter((id) => gone.has(id));
          for (const id of back) diary.erase(r.name, id, { hidden: this.hiddenOf(r.name), now: this.now() });
        });
      } catch {
        /* the next tick */
      }
    }
    for (const row of reg.forgottenDue(this.now() - RESIDENT_FORGET_HOLD_MS)) {
      try {
        const r = reg.get(row.name);
        if (r === null) continue;
        const where = this.where(r);
        // In the store's queue: one thing at a time per store, whatever touches its folder.
        const hidden = this.hiddenOf(row.name);
        const done = await this.inStore({ personId: r.personId, ...where }, async () => this.diaryOf(where.storeId).erase(row.name, row.id, { hidden, now: this.now() }));
        if (!done) continue;
        reg.noteConversationErased(row.id, this.now());
        // An open conversation that was forgotten keeps nothing more.
        const open = this.conversations.get(row.id);
        if (open !== undefined) open.forgetAsked = true;
        erased += 1;
        this.event("resident.transcript.erased");
      } catch {
        /* the next tick */
      }
    }
    return erased;
  }

  /**
   * RES1e: the kept conversations a page may list (newest first): never one asked to be forgotten or erased. No words:
   * date, who opened it, who spoke, a line count, whether it is still open.
   */
  pastConversations(name: string): { id: string; openedAt: number; lastAt: number; opener: string; speakers: readonly string[]; lines: number; open: boolean }[] {
    return this.deps.accounts.residents
      .conversations(name)
      .filter((r) => r.forgottenAt === null && r.erasedAt === null && r.lines > 0)
      .map((r) => ({ id: r.id, openedAt: r.openedAt, lastAt: r.lastAt, opener: r.opener, speakers: r.speakers, lines: r.lines, open: r.closedAt === null }));
  }

  /** RES1e: one kept conversation's lines, read-only, for a page; null when it isn't one this resident may show. */
  async pastConversation(name: string, id: string): Promise<DiaryLine[] | null> {
    const row = this.deps.accounts.residents.conversation(id);
    if (row === null || row.name !== name || row.forgottenAt !== null || row.erasedAt !== null) return null;
    const r = this.row(name);
    const where = this.where(r);
    return this.inStore({ personId: r.personId, ...where }, async () => this.diaryOf(where.storeId).lines(id));
  }

  /**
   * RES1e: A RESTART NO LONGER LOSES AN OPEN CONVERSATION that kept its lines. At start, each conversation the ledger
   * holds open (kept lines, never closed) is opened again with the same id: a fresh wake, its kept lines as its
   * history, the resident busy with it as before, so a message, "end conversation" (its write-up) and the idle sweep
   * all work as if nothing happened. Only the KEPT lines come back (from switch-on only). A conversation whose close
   * had begun is not shown again: its close is tried again at the next sweep (one chapter: `chapter_at`). A resident
   * whose switch is off now, a forgotten conversation, or a store gone: closed in the ledger instead (today's
   * behaviour: gone at a restart).
   * `chatWith`: the with-lines for its opener (the chat's frame). Never throws.
   */
  async reopenKept(chatWith: (opener: string) => { withWhom: string; keptWithWhom: string }): Promise<{ name: string; conversation: string; lines: DiaryLine[] }[]> {
    const out: { name: string; conversation: string; lines: DiaryLine[] }[] = [];
    const reg = this.deps.accounts.residents;
    for (const row of reg.openKeptConversations()) {
      if (this.conversations.has(row.id)) continue;
      try {
        const r = reg.get(row.name);
        // Forgotten (whatever came after), or its resident gone: over, as a restart ends a conversation today. Never
        // left "open" for a later unforget to bring back days on.
        if (r === null || row.forgottenAt !== null) {
          reg.noteConversationClosed(row.id, this.now());
          continue;
        }
        // Its close had begun: the close is finished (a pending close the sweep tries at once), never the page's again.
        const closing = row.closingAt !== null;
        if (!closing && r.transcripts !== "on") {
          reg.noteConversationClosed(row.id, this.now());
          continue;
        }
        if (this.opts.model === null || this.busyNames.has(row.name)) continue;
        const where = this.where(r);
        const diary = this.diaryOf(where.storeId);
        const lines = await this.inStore({ personId: r.personId, ...where }, async () => diary.lines(row.id));
        if (lines.length === 0) {
          reg.noteConversationClosed(row.id, this.now());
          continue;
        }
        this.busyNames.add(row.name);
        try {
          // The session it had before the restart ends (no later wake names it open); a QUIET wake for the new one
          // (claims nothing: its first wake's reminders and share were claimed when it opened), as `freshSession` does.
          const was = row.session;
          if (was !== null) await this.inStore({ personId: r.personId, ...where }, async (server) => server.residentSessionEnd(was)).catch(() => undefined);
          const { session, wake } = await this.wakeOf(where, true);
          reg.noteConversationSession(row.id, session);
          const b = this.budget(row.name);
          const with_ = chatWith(row.opener);
          const history = lines.map((l) => ({ role: l.role, text: l.role === "user" ? `${residentFromLine(l.who)}${l.text}` : l.text }));
          this.conversations.set(row.id, {
            id: row.id,
            name: row.name,
            personId: r.personId,
            storeId: where.storeId,
            timeZone: where.timeZone,
            withWhom: with_.withWhom,
            modelId: r.model,
            wake,
            budgetLine: residentBudgetLine({ committedMicros: b.spentMicros + b.reservedMicros, capMicros: b.capMicros, ceilingMicros: b.ceilingMicros, modelId: r.model, slow: this.pace(row.name) === "slow", turns: monthTurns(this.now()) }),
            history,
            session,
            lastAt: this.now(),
            busy: false,
            overTold: false,
            // Its day was counted lived (its night owed) when it was first answered, before the restart.
            livedDay: null,
            // A close cut by the restart: tried again at the next sweep, its chapter not written twice.
            pending: closing ? { tries: 0, retryAt: this.now() } : null,
            chapterLanded: row.chapterAt !== null,
            phone: null,
            work: null,
            beat: false,
            chat: true,
            keptWithWhom: with_.keptWithWhom,
            firstFrom: row.opener,
            forgetAsked: false,
          });
          this.event("resident.reloaded");
          if (closing) continue;
          out.push({ name: row.name, conversation: row.id, lines });
          this.event("resident.reloaded");
        } catch (err) {
          this.busyNames.delete(row.name);
          throw err;
        }
      } catch {
        /* left in the ledger: the next start tries again */
      }
    }
    return out;
  }

  // ── inside ─────────────────────────────────────────────────────────────

  private row(name: string): ResidentRow {
    const r = this.deps.accounts.residents.get(name);
    if (r === null) throw new ResidentRefused("unknown", RESIDENT_WORDS.unknown);
    return r;
  }

  /** The resident's store and zone, while its person is an active resident. */
  private where(r: ResidentRow): { storeId: string; timeZone: string | undefined } {
    const a = this.deps.accounts;
    const p = a.person(r.personId);
    if (p === null || p.state !== "active" || p.storeId === null || a.kindOf(r.personId) !== "resident") throw new ResidentRefused("gone", RESIDENT_WORDS.gone);
    return { storeId: p.storeId, timeZone: p.timeZone ?? undefined };
  }

  private live(c: { personId: string; storeId: string }): boolean {
    const a = this.deps.accounts;
    const p = a.person(c.personId);
    return p !== null && p.state === "active" && p.storeId === c.storeId && a.kindOf(c.personId) === "resident";
  }

  /** One thing in the store's own queue, held for this call only. */
  private inStore<T>(c: { personId: string; storeId: string; timeZone: string | undefined }, fn: (server: McpServer) => Promise<T>): Promise<T> {
    if (!this.live(c)) return Promise.reject(new ResidentGone());
    return this.deps.tenants.withTenant(c.storeId, c.timeZone === undefined ? {} : { timeZone: c.timeZone }, (t, server) =>
      t.serial(async () => {
        if (!this.live(c)) throw new ResidentGone();
        return fn(server);
      }),
    );
  }

  private async wakeOf(where: { storeId: string; timeZone: string | undefined }, night: boolean): Promise<{ session: string; wake: string }> {
    const personId = this.deps.accounts.personOfStore(where.storeId);
    if (personId === null) throw new ResidentRefused("gone", RESIDENT_WORDS.gone);
    return this.inStore({ personId, ...where }, async (server) => {
      const woke = server.residentWake({ night }) as { structuredContent?: { session?: unknown; wake?: unknown }; isError?: boolean };
      const session = woke.structuredContent?.session;
      const wake = woke.structuredContent?.wake;
      if (typeof session !== "string" || typeof wake !== "string") throw new Error("residents: the engine's wake returned no session");
      return { session, wake };
    });
  }

  /** A conversation idle past the engine's comfort gets a fresh quiet session; its wake text keeps its words, the id swapped. */
  private async freshSession(c: Conversation): Promise<void> {
    if (this.now() - c.lastAt < RESIDENT_SESSION_FRESH_MS) return;
    const { session } = await this.wakeOf(c, true);
    const was = c.session;
    await this.inStore(c, async (server) => server.residentSessionEnd(was)).catch(() => undefined);
    c.session = session;
    c.lastAt = this.now();
  }

  /** The engine's per-turn recall, as Claude Code's prompt hook hands it. Never a reason for a turn to fail. */
  private async cameToMind(c: Conversation, text: string): Promise<{ block: string; surfaced: number; ids: string[] }> {
    try {
      const r = await this.inStore(c, async (server) => server.counterpart.recallForTurn({ sessionId: c.session, text }, { at: server.counterpart.store.today(), attended: true }));
      if (r.injection.trim().length === 0) return { block: "", surfaced: 0, ids: [] };
      // How many memories it brought (RES1d, the panel's Retrieval): surfaced, footnotes and LT3-P's full showings, each once.
      const d = r.decision as { surfaced?: unknown; footnotes?: unknown; lt3p?: { full?: unknown } };
      const ids = [d.surfaced, d.footnotes, d.lt3p?.full].flatMap((x) => (Array.isArray(x) ? x.filter((v): v is string => typeof v === "string") : []));
      const unique = [...new Set(ids)];
      return { block: residentCameToMind(r.injection), surfaced: unique.length, ids: unique };
    } catch (err) {
      if (err instanceof StoreLocked || err instanceof ResidentGone) throw err;
      return { block: "", surfaced: 0, ids: [] };
    }
  }

  private ask(c: Conversation, kind: ResidentAsk, modelId: string, user: string, history: readonly { role: "user" | "assistant"; text: string }[], tools: readonly string[] = RESIDENT_TOOLS[kind], diaryNow?: "on" | "earlier" | "off"): Promise<TurnResult> {
    if (this.opts.model === null) return Promise.reject(new ResidentRefused("off", RESIDENT_WORDS.off));
    const own = c.own;
    const month = new MeteredModel({
      inner: this.opts.model,
      ledger: this.deps.accounts.spend,
      pot: potOf(c.name),
      period: () => utcMonth(this.now()),
      // The ceiling, read at every call (a cap changed from another process takes effect at the next one).
      // RES2: its own time stops at the slow share, so it never spends what its chats and nights have left.
      capMicros: () => (own === undefined ? this.budget(c.name).ceilingMicros : Math.floor(this.budget(c.name).capMicros * (this.opts.slowShare ?? RESIDENT_SLOW_SHARE))),
      // An error the API answered (a status) used nothing: settled at nothing, not at its reservation.
      apiErrorsBillNothing: true,
    });
    const reg = this.deps.accounts.residents;
    // RES2: the day's cap around the month's, and the switches read again before each call.
    const metered =
      own === undefined
        ? month
        : new MeteredModel({ inner: month, ledger: this.deps.accounts.spend, pot: ownPotOf(c.name), period: () => own.day, capMicros: () => reg.ownTime.get(c.name).dayCapCents * 10_000, open: own.live, apiErrorsBillNothing: true });
    // A wake that was stopped runs no tool, one a reply still out asks for included.
    const stopHere = (): void => {
      if (own !== undefined && !own.live()) throw new SpendClosed();
    };
    // RES1e: the switch, read at every ask (no restart): off, every word and tool below is today's.
    // "on": it keeps transcripts; "earlier": off, with kept conversations still in its diary (search and forget stay,
    // the coordinator's H3 call); "off": nothing kept, today's words and tools.
    const state = diaryNow ?? this.diaryState(c.name);
    const kept = state === "on";
    const diary = state !== "off" && (kind === "chat" || kind === "own");
    const tail = [c.budgetLine, residentWithLine(kept && c.keptWithWhom !== null ? c.keptWithWhom : c.withWhom)].filter((t) => t.length > 0).join("\n\n");
    // Its hands on a conversation or a beat only: never on a close, a night or a private chat (RES1c: none were opened for it).
    const appTools: AppTool[] = kind === "converse" || kind === "beat" || kind === "own" ? [...(c.phone?.tools() ?? []), ...(c.work === null ? [] : workTools(c.work))] : [];
    // RES1e: a private chat while it keeps transcripts: its own forget (an app tool), and recall with its diary's mode.
    if (diary) appTools.push({ def: RESIDENT_FORGET_DEF, run: (input) => this.forgetConversation(c.name, typeof input["conversation"] === "string" ? input["conversation"] : "", "resident", c).words });
    // RES2: the control of its own time: in a wake, and in a private chat once the steward has turned it on.
    if (own !== undefined || (kind === "chat" && this.opts.schedule === true && this.opts.ownTime === true && reg.ownTime.get(c.name).pace !== "none")) appTools.push({ def: MY_TIME_DEF, run: (input) => myTime(reg.ownTime, c.name, input) });
    return runTurn({
      model: metered,
      modelId,
      effort: RESIDENT_EFFORT,
      tools,
      appTools: own === undefined ? appTools : appTools.map((t) => ({ def: t.def, run: (input) => (stopHere(), t.run(input)) })),
      ...(diary && tools.includes("recall") ? { toolDefs: [diaryRecallTool()] } : {}),
      // A night never changes the dreaming setting itself (`RESIDENT_NO_SETTING`): refused here, the tool unchanged.
      // RES1e: recall's `transcripts` mode, in a chat that keeps transcripts, is answered from the resident's diary.
      call: (name, args) =>
        kind === "night" && name === "dream" && args["phase"] === "setting"
          ? Promise.resolve({ content: [{ type: "text", text: RESIDENT_NO_SETTING }], isError: true })
          : diary && name === "recall" && isDiaryAsk(args)
            ? this.inStore(c, async (server) => this.diaryOf(c.storeId).recall(server, args, { name: c.name, asker: c.id, hidden: this.hiddenOf(c.name), now: this.now() }))
            : this.inStore(c, async (server) => {
                stopHere();
                const out = await server.call(name, args);
                if (own !== undefined) this.ownSaved(c, own.id, name, args, out, server);
                // RES1e: a kept conversation's close wrote its chapter: on record, so a close cut by a restart and tried
                // again (`reopenKept`) is told so and writes no second one.
                if (kind === "close" && name === "chapter" && (out as { isError?: boolean } | null)?.isError !== true) {
                  try {
                    this.deps.accounts.residents.noteConversationChapter(c.id, this.now());
                  } catch {
                    /* a ledger line */
                  }
                }
                return out;
              }),
      session: c.session,
      fatal: (err) => err instanceof OverCap || err instanceof SpendClosed || err instanceof StoreLocked || err instanceof ResidentGone,
      system: [
        { text: residentFrame(c.name, state === "on" ? true : state === "earlier" ? "earlier" : false), cache: true },
        { text: residentWakeBlock(c.wake), cache: true },
        // After the cached blocks, uncached: the month's spend as it stood when the conversation opened.
        ...(tail.length === 0 ? [] : [{ text: tail, cache: false }]),
      ],
      history,
      user,
      maxRounds: own === undefined ? RESIDENT_ROUNDS[kind] : own.turns,
      maxTokens: RESIDENT_MAX_TOKENS[kind],
    });
  }

  /** After a night (or a night that failed): the held page kept, the wake rendered over the store as it stands. Never throws. */
  private async renderAgain(where: { storeId: string; timeZone: string | undefined }, since: number): Promise<string | null> {
    const personId = this.deps.accounts.personOfStore(where.storeId);
    if (personId === null) return null;
    try {
      return await this.inStore({ personId, ...where }, async (server) => {
        const c = server.counterpart;
        try {
          c.self.keepHeldPage({ sinceAt: since });
        } catch {
          /* the held page stays on its refusal row */
        }
        return c.refreshWake({ budgetBytes: RESIDENT_WAKE_BUDGET_BYTES, at: c.store.today(), trigger: "run-end" }).reason;
      });
    } catch {
      return null;
    }
  }

  /** After any spend: past the slow share (or at rest), the month's one email, whatever spent it (a turn, a close, a night). */
  private afterSpend(name: string): void {
    try {
      const b = this.budget(name);
      if (b.spentMicros + b.reservedMicros >= b.capMicros * (this.opts.slowShare ?? RESIDENT_SLOW_SHARE)) this.slowed(name);
    } catch {
      /* an alert, never a failure */
    }
  }

  /** One alert a month per resident and kind, claimed before it is sent; released when the send fails. */
  private alertOnce(kind: string, name: string, subject: string, text: string, steward = false): boolean {
    const month = utcMonth(this.now());
    const key = `resident-${kind}:${name}`;
    const was = this.deps.accounts.alertState(key);
    if (was === month || !this.deps.accounts.swapAlertState(key, was, month)) return false;
    const to = (steward ? (this.opts.stewardTo ?? this.deps.alertTo ?? "") : (this.deps.alertTo ?? "")).trim();
    if (to !== "" && this.deps.mailer !== undefined)
      void this.deps.mailer.send({ to, subject, text }).catch(() => {
        this.deps.accounts.swapAlertState(key, month, was);
        this.event("resident.alert.failed");
      });
    return true;
  }

  /** Past the slow share (or at rest): told in its frame; the operator emailed once a month. */
  private slowed(name: string): void {
    const b = this.budget(name);
    const month = utcMonth(this.now());
    const claimed = this.alertOnce(
      "slow",
      name,
      `Counterparts: ${name} has used ${String(Math.round(RESIDENT_SLOW_SHARE * 100))}% of its month`,
      `${name} has used ${dollars(b.spentMicros + b.reservedMicros)} of its ${dollars(b.capMicros)} budget for ${month}. It is told, and wakes less often until ${monthTurns(this.now())}. At the cap it rests: nothing new starts, and a conversation under way finishes. At the hard ceiling (${dollars(b.ceilingMicros)}) the server stops replies mid-way, and you get one more email.\n\nTo raise the cap: main.ts resident ${name} cap <dollars>. To pause it: main.ts resident ${name} pause.\n`,
    );
    if (claimed) this.event("resident.slow");
  }

  /** The ceiling stopped a call: logged every time, the operator emailed once a month. */
  private ceilingHit(name: string): void {
    this.event("resident.ceiling");
    const b = this.budget(name);
    this.alertOnce(
      "ceiling",
      name,
      `Counterparts: ${name} reached its hard ceiling`,
      `${name}'s spend for ${utcMonth(this.now())} reached its hard ceiling (${dollars(b.ceilingMicros)}, ${String(Math.round((this.opts.ceilingShare ?? RESIDENT_CEILING_SHARE) * 100))}% of its ${dollars(b.capMicros)} cap). A reply was stopped mid-way and it was told; a close waiting on it is kept and tried again later. Nothing more runs until ${monthTurns(this.now())} or a higher cap.\n\nTo raise the cap: main.ts resident ${name} cap <dollars>.\n`,
    );
  }

  /** Dreaming is off in its store: logged, and the steward emailed once a month (its nights setting was set to off to match). */
  private dreamingOff(name: string): void {
    this.event("resident.dreaming-off");
    this.alertOnce(
      "dreaming-off",
      name,
      `Counterparts: ${name}'s dreaming is off`,
      `${name}'s night found dreaming turned off in its own memory, so no night is owed and none is scheduled: its nights setting is now off. If that's not what it chose, ask it, and turn nights back on with main.ts resident ${name} nights after-day once its dreaming is back on.\n`,
    );
  }

  /** A night that didn't finish: still owed, one more try counted, the scheduler's back-off set. */
  private unfinished(name: string): void {
    try {
      const tries = (this.deps.accounts.residents.get(name)?.nightTries ?? 0) + 1;
      this.deps.accounts.residents.noteNightUnfinished(name, this.now() + residentBackoffMs(tries));
    } catch {
      /* the next sweep tries without a back-off */
    }
  }

  private event(name: ResidentEvent): void {
    try {
      this.deps.onEvent?.(name);
    } catch {
      /* a log, not a gate */
    }
  }
}

export interface AddResident {
  readonly model?: string;
  readonly nightModel?: string | null;
  readonly capCents?: number;
  readonly nights?: ResidentNights;
  readonly timeZone?: string;
  /** The folder it lived in (a store moved in from Claude Code); absent: the host's place. */
  readonly place?: string;
}

/**
 * A new resident (`Residents#add`, `main.ts resident <name> add`): a person of kind `resident`, an identity
 * `resident` = its name, and one store, made in one INSERT (so never counted), then its row. The store's files are
 * made at its first open (`startResidentStore`), or replaced whole by a store moved in. Thrown for a name taken or
 * malformed, a model not spelled as an API id, or a cap out of range.
 */
export function addResident(accounts: Accounts, name: string, o: AddResident, at: number): ResidentRow {
  if (!RESIDENT_NAME.test(name)) throw new Error("a resident's name is lowercase letters, digits and hyphens, 1 to 32, starting with a letter");
  if (accounts.residents.get(name) !== null || accounts.personByIdentity("resident", name) !== null) throw new Error("a resident by that name exists");
  const cap = o.capCents ?? RESIDENT_DEFAULT_CAP_CENTS;
  if (!Number.isInteger(cap) || cap < 0 || cap > RESIDENT_MAX_CAP_CENTS) throw new Error(`a cap is 0 to ${String(RESIDENT_MAX_CAP_CENTS / 100)} dollars`);
  const model = o.model ?? RESIDENT_DEFAULT_MODEL;
  checkModel(model);
  if (o.nightModel != null) checkModel(o.nightModel);
  if (o.place !== undefined && !PLACE.test(o.place)) throw new Error("a place is an absolute folder path (1 to 400 characters, one line)");
  // Every check above, before anything is made, and the writes in one transaction: a refusal leaves no person behind.
  return accounts.transaction((): ResidentRow => {
    const made = accounts.signUpWithIdentity({ kind: "resident", value: name, personKind: "resident", ...(o.timeZone === undefined ? {} : { timeZone: o.timeZone }) });
    const row = accounts.residents.add({ name, personId: made.personId, model, nightModel: o.nightModel ?? null, capCents: cap, ...(o.nights === undefined ? {} : { nights: o.nights }), at });
    return o.place === undefined ? row : accounts.residents.set(name, { place: o.place });
  });
}

/** A model the spend ledger can price (`model.ts#PRICES`): an id it would only guess at is refused, never metered as Opus. */
export function checkModel(id: string): void {
  if (!MODEL_ID.test(id) || PRICES[id] === undefined) throw new Error(`a model this server has a price for: ${Object.keys(PRICES).join(", ")}`);
}

/**
 * The per-store hooks a resident's store opens with, for any `Tenants` that may open one (the app's, and
 * `main.ts import`'s, so a store moved in opens as it will live): its nights the host's, its place, Claude Code's
 * wake budget, its starter notes kept when the steward said so, and a new one started as a resident's. Each answers
 * only for a resident's store and leaves every other store as it was.
 */
export function residentStoreHooks(accounts: Accounts): {
  isResident: (storeId: string) => boolean;
  nightsFor: (storeId: string) => "host" | undefined;
  placeFor: (storeId: string) => string | undefined;
  wakeBudgetFor: (storeId: string) => number | undefined;
  keepToldWords: (storeId: string) => boolean;
  newStore: (server: McpServer, storeId: string) => void;
} {
  const isResident = (storeId: string): boolean => accounts.kindOfStore(storeId) === "resident";
  return {
    isResident,
    nightsFor: (storeId) => (isResident(storeId) ? "host" : undefined),
    placeFor: (storeId) => (isResident(storeId) ? accounts.residents.placeOfPerson(accounts.personOfStore(storeId)) : undefined),
    wakeBudgetFor: (storeId) => (isResident(storeId) ? RESIDENT_WAKE_BUDGET_BYTES : undefined),
    keepToldWords: (storeId) => isResident(storeId) && accounts.residents.starterNotesOfPerson(accounts.personOfStore(storeId)) === "keep",
    newStore: (server, storeId) => (isResident(storeId) ? startResidentStore(server) : startNewStore(server)),
  };
}

const DOLLARS = /^\d{1,3}(\.\d{1,2})?$/;

/**
 * `main.ts resident ...` (RES1a): the residents' switches, safe beside the running server (small writes to the
 * control database, read by the server at the next start of anything). Says names, models, settings and dollars;
 * never a person or store id, never a word of a store.
 *
 *   resident                                 every resident: state, models, nights, this month's spend of its cap
 *   resident <name> add [--model <id>] [--night-model <id>] [--cap <dollars>] [--zone <IANA zone>]
 *   resident <name> on | pause               starts it again / pauses it (nothing new starts; a conversation under way finishes)
 *   resident <name> cap <dollars>            its monthly cap (0 to 200, cents allowed)
 *   resident <name> nights after-day | off   whether a night follows each day it lived (this store only)
 *   resident <name> model <id>               its model; `night-model <id>` the night's, `night-model own` its own
 *   resident <name> place <folder> | host    the folder it lived in (its store's scope, at its next open), or the host's
 *   resident <name> beats on | off           RES1b: whether the scheduler gives it beats (default off; the app-wide
 *                                            RESIDENT_SCHEDULE=on must be set too)
 *   resident <name> wakes                    RES2: its own time: the settings and its last 14 wakes (when, how long, cost;
 *                                            no words). `wakes <pace>` allows it up to that pace; `wakes off` stops it
 *                                            at once, a wake under way included; `quiet 21-9`, `day-cap 1.00`,
 *                                            `turns 24`, `nights on|off` (`resident-own-time.ts`)
 *   resident <name> work-in <folder>         RES1b: copies a folder on this volume in as its read-only work files
 *                                            (regular files only, 5 MB at most), replacing what it had
 *   resident <name> chat-link mike|etienne [--rotate]
 *                                            RES1c: that holder's private chat link (`resident-chat.ts`), printed ONCE
 *                                            (only its hash is kept). One exists already: refused unless --rotate,
 *                                            which makes a new one and stops the old at once.
 *   resident <name> transcripts on | off     RES1e: whether its private chats are kept as transcripts (default off; on
 *                                            only once it agreed). Read at each message: no restart. On keeps lines
 *                                            from now on only, never an open conversation's earlier ones.
 *   resident <name> conversations            RES1e: its kept conversations (id, date, who, lines; no words)
 *   resident <name> forget-conversation <id> RES1e: hidden at once, its words erased a day later (8 characters of the id do)
 *   resident <name> unforget-conversation <id>  RES1e: undone, inside that day
 */
export function residentCommand(accounts: Accounts, args: readonly string[], now: number, o: { workRoot?: string; siteOrigin?: string; ownTimeOn?: boolean } = {}): { text: string; ok: boolean } {
  const refuse = (why: string): { text: string; ok: boolean } => ({ text: `refused: ${why}`, ok: false });
  const month = utcMonth(now);
  const show = (r: ResidentRow): string => {
    const s = accounts.spend.row(potOf(r.name), month);
    const cap = r.capCents * 10_000;
    const links = accounts.residents.chatLinks(r.name).map((l) => l.holder);
    return `${r.name}: ${r.state}; model ${r.model}${r.nightModel === null ? "" : `, nights on ${r.nightModel}`}; nights ${r.nights}; beats ${r.beats}${links.length === 0 ? "" : `; chat links: ${links.join(", ")}`}${r.transcripts === "on" ? "; transcripts on" : ""}${r.place === null ? "" : "; its own place"}${r.nightOwed === null ? "" : ` (one owed, for ${r.nightOwed})`}; ${month}: ${dollars(s.spent)} spent${s.reserved > 0 ? ` and ${dollars(s.reserved)} held` : ""} of ${dollars(cap)} (${String(s.calls)} calls)`;
  };
  if (args.length === 0) {
    const all = accounts.residents.list();
    return { text: all.length === 0 ? "no residents" : all.map(show).join("\n"), ok: true };
  }
  const [name = "", sub, ...rest] = args;
  if (!RESIDENT_NAME.test(name)) return refuse("a resident's name is lowercase letters, digits and hyphens, starting with a letter");
  if (sub === "add") {
    const o: { model?: string; nightModel?: string; capCents?: number; timeZone?: string; place?: string } = {};
    for (let i = 0; i < rest.length; i += 2) {
      const flag = rest[i];
      const v = rest[i + 1];
      if (v === undefined) return refuse(`${flag ?? ""} needs a value`);
      if (flag === "--model") o.model = v;
      else if (flag === "--night-model") o.nightModel = v;
      else if (flag === "--cap" && DOLLARS.test(v)) o.capCents = Math.round(Number(v) * 100);
      else if (flag === "--zone") o.timeZone = v;
      else if (flag === "--place") o.place = v;
      else return refuse("add takes --model <id>, --night-model <id>, --cap <dollars>, --zone <IANA zone>, --place <folder>");
    }
    try {
      return { text: `added ${show(addResident(accounts, name, o, now))}`, ok: true };
    } catch (err) {
      return refuse(err instanceof Error ? err.message : String(err));
    }
  }
  if (accounts.residents.get(name) === null) return refuse("no resident by that name (add it first)");
  const one = rest.length === 1 ? rest[0] : undefined;
  try {
    if (sub === undefined) return { text: show(accounts.residents.get(name) as ResidentRow), ok: true };
    if ((sub === "on" || sub === "pause") && rest.length === 0) return { text: show(accounts.residents.set(name, { state: sub === "on" ? "on" : "paused" })), ok: true };
    if (sub === "cap" && one !== undefined && DOLLARS.test(one) && Math.round(Number(one) * 100) <= RESIDENT_MAX_CAP_CENTS) return { text: show(accounts.residents.set(name, { capCents: Math.round(Number(one) * 100) })), ok: true };
    if (sub === "nights" && (one === "after-day" || one === "off")) return { text: show(accounts.residents.set(name, { nights: one })), ok: true };
    if (sub === "model" && one !== undefined) {
      checkModel(one);
      return { text: show(accounts.residents.set(name, { model: one })), ok: true };
    }
    if (sub === "night-model" && one !== undefined) {
      if (one !== "own") checkModel(one);
      return { text: show(accounts.residents.set(name, { nightModel: one === "own" ? null : one })), ok: true };
    }
    if (sub === "place" && one !== undefined) return { text: show(accounts.residents.set(name, { place: one === "host" ? null : one })), ok: true };
    if (sub === "beats" && (one === "on" || one === "off")) return { text: show(accounts.residents.set(name, { beats: one })), ok: true };
    if (sub === "wakes") {
      const text = ownCommand(accounts.residents.ownTime, name, rest, o.ownTimeOn === undefined ? {} : { appOn: o.ownTimeOn });
      return text === null ? refuse(OWN_COMMAND_WORDS) : { text, ok: true };
    }
    if (sub === "transcripts" && (one === "on" || one === "off")) {
      const was = accounts.residents.get(name)?.transcripts;
      const row = accounts.residents.setTranscripts(name, one, now);
      const said = one === "on" ? (was === "on" ? "already on" : "on from now: lines said from now on are kept (none from before); each speaker is told once") : was === "off" ? "already off" : "off from now: nothing more is kept; what was kept stays until forgotten";
      return { text: `${show(row)}\ntranscripts ${said}`, ok: true };
    }
    if (sub === "conversations" && rest.length === 0) {
      const rows = accounts.residents.conversations(name);
      if (rows.length === 0) return { text: `${name}: no kept conversations`, ok: true };
      const day = (ms: number): string => new Date(ms).toISOString().slice(0, 16).replace("T", " ");
      return {
        text: rows
          .map((c) => `${c.id}  ${day(c.openedAt)}  opened by ${c.opener}${c.speakers.length > 1 ? ` (with ${c.speakers.filter((x) => x !== c.opener).join(", ")})` : ""}  ${String(c.lines)} lines${c.closedAt === null ? "  open" : ""}${c.erasedAt !== null ? "  erased" : c.forgottenAt !== null ? `  forgotten (by ${c.forgottenBy ?? "?"}; erased after ${day(c.forgottenAt + RESIDENT_FORGET_HOLD_MS)})` : ""}`)
          .join("\n"),
        ok: true,
      };
    }
    if ((sub === "forget-conversation" || sub === "unforget-conversation") && one !== undefined) {
      const c = accounts.residents.conversationByPrefix(name, one);
      if (c === null) return refuse(`no kept conversation of ${name} by that id (resident ${name} conversations lists them; 8 characters of an id do)`);
      if (sub === "unforget-conversation") {
        if (!accounts.residents.undoConversationForgotten(c.id)) return refuse(c.erasedAt !== null ? "its day's hold ran out: it was erased" : "it wasn't forgotten");
        return { text: `${name}: conversation ${c.id} kept again`, ok: true };
      }
      if (c.erasedAt !== null) return { text: `${name}: conversation ${c.id} was erased already`, ok: true };
      accounts.residents.noteConversationForgotten(c.id, "steward", now);
      return { text: `${name}: conversation ${c.id} forgotten: out of its search and the page now; its words are erased after ${new Date((accounts.residents.conversation(c.id)?.forgottenAt ?? now) + RESIDENT_FORGET_HOLD_MS).toISOString().slice(0, 16).replace("T", " ")} UTC (unforget-conversation undoes it until then)`, ok: true };
    }
    if (sub === "chat-link" && (rest.length === 1 || (rest.length === 2 && rest[1] === "--rotate"))) {
      const holder = rest[0] ?? "";
      const holderName = Object.hasOwn(RESIDENT_CHAT_HOLDERS, holder) ? RESIDENT_CHAT_HOLDERS[holder] : undefined;
      if (holderName === undefined) return refuse(`chat-link takes ${Object.keys(RESIDENT_CHAT_HOLDERS).join(" or ")}`);
      const had = accounts.residents.chatLinks(name).some((l) => l.holder === holder);
      if (had && rest[1] !== "--rotate") return refuse(`${name} has a chat link for ${holder} already; it can't be shown again (only its hash is kept). --rotate makes a new one, and the old one stops at once.`);
      const token = newChatToken();
      accounts.residents.setChatLink(name, holder, chatTokenHash(token), now);
      return {
        text: `${name}: ${had ? "a NEW" : "a"} private chat link for ${holderName}${had ? " (the old one stopped)" : ""}. Shown this once (only its hash is kept); send it to ${holderName} alone:\n${residentChatUrl(o.siteOrigin ?? "https://counterparts.ai", name, token)}`,
        ok: true,
      };
    }
    if (sub === "work-in" && one !== undefined) {
      if (o.workRoot === undefined) return refuse("no work root on this server");
      const done = copyWorkIn(o.workRoot, name, one);
      const red = done.redacted.length === 0 ? "" : `\nsecrets redacted in ${String(done.redacted.length)} file(s): ${done.redacted.map((x) => `${x.path} (${x.families.join(", ")})`).join("; ")}`;
      return { text: `${name}: work folder replaced (${String(done.files)} files, ${String(Math.round(done.bytes / 1024))} KB, read-only to it; ${String(done.skipped)} left out: dotfiles, .git, .env*, links)${red}`, ok: true };
    }
  } catch (err) {
    return refuse(err instanceof Error ? err.message : String(err));
  }
  return refuse(`resident <name> takes add, on, pause, cap <dollars> (0 to ${String(RESIDENT_MAX_CAP_CENTS / 100)}), nights after-day|off, model <id>, night-model <id>|own, place <folder>|host, beats on|off, wakes [...], work-in <folder>, chat-link mike|etienne [--rotate], transcripts on|off, conversations, forget-conversation <id>, unforget-conversation <id>`);
}

/** A resident's spend pot (`spend.ts`). */
export function potOf(name: string): string {
  return `resident:${name}`;
}
