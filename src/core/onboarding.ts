/**
 * THE FIRST MEETING (onboarding core, 2026-10-11; the design and Mike's
 * decisions are the MOD session's first-meeting script, all lightly held).
 *
 * What this file owns, for every way of installing (npm, the plugin, the
 * binary, Claude Desktop): the meeting's STATE, its INSTRUCTIONS (the script
 * Claude follows), the fixed STYLE BUNDLES, and the two lines a wake can carry
 * — the offer, and the second session's one onboarding memory. The `meet` MCP
 * tool serves the script and records the steps (`mcp/server.ts#meetTool`); the
 * wake's line rides beside the wake (`lifecycle.ts#onboardingLine`); the
 * dashboard reads `{ meet, where, style }` (`/api/onboarding`). The sidebar mod
 * only triggers and draws, through those surfaces.
 *
 * WHERE THE STATE LIVES: the store's `meta`, never the configuration. The
 * hook, the MCP server and the dashboard all read the store; the config is the
 * host's file, rewritten by `install --force` with its own carry-forward
 * rules; and a `start-fresh` store begins with its own state. No schema
 * change: these are meta rows like the dreaming setting.
 *
 * ABSENT MEANS DONE. `install` writes `not_started`, and only into a store
 * it has just created (`beginNewInstall`). Every store that existed before
 * this build — Mike's included — has no key, reads `done`, and is never
 * offered a meeting; nothing is written to it on upgrade. The second-session
 * line needs an EXPLICIT `done` (written by the meeting itself), so an
 * upgraded store never gets one either.
 *
 * AND A STORE THE STDIO SERVER MADE BY ITSELF (2026-12-26): an app that starts
 * our server from a registry runs no `install`. That server leaves a mark
 * (`markServerMade`), which changes nothing on its own; the first chat to wake
 * while the store holds no memory begins it as `install` would have
 * (`beginServerMade`). A store a hook, `init` or the remote door makes has no
 * mark and still reads `done`.
 *
 * THE MEETING HOLDS THE HOUSEKEEPING (round 1, 2026-10-12, from Mike's first
 * fresh-user trial). While it runs in a session (`meetingHold`), that
 * session's end-of-turn write-up ask is not raised and its pacer not moved;
 * its finish step hands the write-up over in the session (`finishText`), and
 * the one Stop after it is paced but silent. No dream starts on a meeting day
 * (`meetingDay`, through the dream gate's `meeting-day`): the first dream
 * waits for the next lived day, and never dreams on half a meeting.
 *
 * Nothing here calls a model, reads a transcript or writes a memory: the
 * memories the meeting leaves are written by the MCP server through the
 * ordinary `remember` door, from the texts this file composes.
 */
import { AUTO_RESET_KEY, DREAMING_SETTING_KEY } from "./dream/index.js";
import { STOPWORDS } from "./recall/reference.js";
import type { Store } from "./store/index.js";
import { WAKE_SHAPE_KEY } from "./self/tunables.js";
import { TOLD_SOURCE, plantTold } from "./told.js";

type MetaReader = Pick<Store, "getMeta">;
type MetaStore = Pick<Store, "getMeta" | "setMeta" | "setMetaMany">;

/** The meeting's state. `not_started` only ever on a store begun new (`beginNewInstall`). */
export const MEET_STATES = ["not_started", "offered", "later", "done", "skipped"] as const;
export type MeetState = (typeof MEET_STATES)[number];

/** Where memory is on: every folder (one `/` entry, on), or just this one (`/` off, this folder on). */
export const WHERE_CHOICES = ["every", "this"] as const;
export type WhereChoice = (typeof WHERE_CHOICES)[number];

/** The style options, by key (the endpoint reports the key, never the words). */
export const STYLE_CHOICES = ["straight", "think", "friendly", "character", "other"] as const;
export type StyleChoice = (typeof STYLE_CHOICES)[number];

/**
 * The getting-to-know-you questions whose answers become memories.
 *
 * `origin` WAS `started` until 2026-10-29 (H1): right after the person chose
 * "Now", claude.ai's Claude called `meet {step: "started"}` with no answer,
 * reading the step as "the meeting has started". The old name is still taken
 * WITH an answer (`MEET_STEP_ALIASES`: a meeting in flight, an older script),
 * and the second session's line still reads answers recorded under it (`ahaDue`).
 *
 * Q1 (Mike, 2026-11-03): `love` is dropped, with no replacement (it overlapped
 * `work`), and `origin` comes before `saturday`. The ids of `work` and `origin`
 * stay; only their questions changed (`meetingInstructions`).
 */
export const ANSWER_STEPS = ["name", "week", "work", "origin", "saturday"] as const;
export type AnswerStep = (typeof ANSWER_STEPS)[number];

/**
 * ANSWER STEPS NO SCRIPT ASKS ANY MORE, still taken WITH an answer: a meeting in
 * flight across the update, whose window holds the old script (Q1, 2026-11-03).
 * Kept under their own name, never served as another step: `love` has no new
 * one, and filed as `work` it would replace the work answer the second
 * session's line reads first. Never offered in the tool's schema.
 */
export const RETIRED_ANSWER_STEPS = ["love"] as const;
export type RetiredAnswerStep = (typeof RETIRED_ANSWER_STEPS)[number];

/** Every answer step `meet` takes: the script's, and the retired ones. */
export function isAnswerStep(step: unknown): step is AnswerStep | RetiredAnswerStep {
  return typeof step === "string" && ((ANSWER_STEPS as readonly string[]).includes(step) || (RETIRED_ANSWER_STEPS as readonly string[]).includes(step));
}

/** Old step names `meet` still takes, served as their new ones. Never offered in the tool's schema. */
export const MEET_STEP_ALIASES: Readonly<Record<string, AnswerStep>> = { started: "origin" };

/** The step `meet` serves for the name it was sent: an old name's new one, otherwise the name itself. */
export function meetStepOf(sent: unknown): unknown {
  return typeof sent === "string" && Object.hasOwn(MEET_STEP_ALIASES, sent) ? MEET_STEP_ALIASES[sent] : sent;
}

/**
 * AN ANSWER STEP SENT WITH NO ANSWER (H1, then H1b, 2026-10-29): plain words,
 * and NOT a refusal. claude.ai draws every error result as a red "Failed"
 * card, and the call is almost always a Claude that took a question for "the
 * meeting has begun" (`started`/`origin` right after Now), or sent a question
 * the person skipped. So it comes back as an ordinary result whose first words
 * are that nothing was stored (`stored: 0`), so it can't be taken for a save.
 */
export const MEET_NO_ANSWER =
  "Nothing stored: no answer came with this step. If they answered, send it again with `answer`; a question they skipped needs no call. Starting the meeting needs no call either: just ask the first question.";

/** Every step the tool's schema offers (`meet` also takes the retired answer steps and the aliases). */
export const MEET_STEPS = ["where", ...ANSWER_STEPS, "style", "address", "later", "skipped", "done"] as const;
export type MeetStep = (typeof MEET_STEPS)[number];

export const ONBOARDING_MEET_KEY = "onboarding.meet";
export const ONBOARDING_WHERE_KEY = "onboarding.where";
export const ONBOARDING_STYLE_KEY = "onboarding.style";
/** `{ on, session }`: the last day (and session) the meeting was offered — by the wake's line or a `meet` read. */
export const ONBOARDING_OFFERED_KEY = "onboarding.offered";
/** `{ on, session }`: when the meeting was finished, and in which session. */
export const ONBOARDING_DONE_KEY = "onboarding.done";
/** `{ <step>: <memory id> }`: the answers' memories, for the second session's line. */
export const ONBOARDING_ANSWERS_KEY = "onboarding.answers";
/** The session the second-session line was shown in; present means it has been. */
export const ONBOARDING_AHA_KEY = "onboarding.aha";
/** `{ session, at }`: the last `meet` call (a read or a step), its session and the moment (ms). */
export const ONBOARDING_ACTIVE_KEY = "onboarding.active";

/** `made`, then `begun`: the stdio server made this store itself, with no `install` (`markServerMade`, `beginServerMade`). */
export const ONBOARDING_SERVER_MADE_KEY = "onboarding.serverMade";

/** The dreaming setting a NEW install starts on (Mike, 2026-10-11). A store with no setting still reads `ask`. */
export const NEW_INSTALL_DREAMING = "auto";

/**
 * WHAT A NEW INSTALL IS TOLD ABOUT DREAMING, where a person sees it (the npm
 * install's screen, the plugin's first-run line): what will happen, and how to
 * turn it off. True of `auto`: the first session of each later day starts the
 * run in the background (`Dreams#offer`).
 */
export const NEW_INSTALL_DREAMING_LINE =
  "Daily tidy-up (called dreaming): on. Once a day, your first session starts a short background run that looks over what was saved and lets go of what doesn't matter. Say \"no dreams\" in a session, or run `counterparts dream --setting off`, to turn it off.";

/**
 * THE SAME, FOR THE PLUGIN'S FIRST-RUN LINE (2026-10-12, onboarding round 1,
 * F; shortened the same day from Mike's fresh-user trial): a plugin install
 * has no `counterparts` command, so it is told only what to say, and it rides
 * at the end of one line (`plugin.ts#firstRunLine`), so it is a parenthesis.
 * "called dreaming" stays so "no dreams" names something the line said.
 */
export const NEW_INSTALL_DREAMING_LINE_PLUGIN =
  "(Daily tidy-up, called dreaming, is on; say \"no dreams\" to turn it off.)";

/** The wake's shape a NEW install starts with (WF1, 2026-11-03): on. A store with no word reads `self.WAKE_SHAPE` (off). */
export const NEW_INSTALL_WAKE_SHAPE = "on";

/**
 * A NEW INSTALL'S STARTING STATE — written by `install`, only into a store it
 * has just created: the meeting `not_started`, the wake's shape on (WF1), and dreaming `auto` (with the
 * marker that says the setting was chosen on this version, so the once-only
 * reset of an explicit `auto` — `Dreams#resetAutoOnce` — never undoes it).
 * A store that already existed is never passed here.
 */
export function beginNewInstall(store: MetaStore, opts: { dreaming?: boolean } = {}): void {
  store.setMetaMany([
    [ONBOARDING_MEET_KEY, "not_started"],
    // THE WAKE'S SHAPE ON FOR A NEW STORE (WF1, 2026-11-03; ROADMAP's brief,
    // Mike's go 14:41): the same door as the starter memories (#729), a store
    // this install created. Every store that already existed keeps its own word
    // or `self.WAKE_SHAPE`'s default (off).
    [WAKE_SHAPE_KEY, NEW_INSTALL_WAKE_SHAPE],
    ...(opts.dreaming === false
      ? []
      : ([
          [DREAMING_SETTING_KEY, NEW_INSTALL_DREAMING],
          [AUTO_RESET_KEY, "chosen"],
        ] as const)),
  ]);
}

function readJson(store: MetaReader, key: string): Record<string, unknown> | null {
  try {
    const raw = store.getMeta(key);
    if (raw === undefined || raw.length === 0) return null;
    const v: unknown = JSON.parse(raw);
    return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function oneOf<T extends string>(list: readonly T[], value: string | undefined): T | null {
  return value !== undefined && (list as readonly string[]).includes(value) ? (value as T) : null;
}

/** The meeting's state: `done` when nothing was ever written (every store from before this build), or it will not read. */
export function meetState(store: MetaReader): MeetState {
  try {
    return oneOf(MEET_STATES, store.getMeta(ONBOARDING_MEET_KEY)?.trim()) ?? "done";
  } catch {
    return "done";
  }
}

/**
 * THE STDIO SERVER MADE THIS STORE (`mcp/bin/serve.ts`, the one caller, only when its own open created the file). Only
 * a mark: every reader still finds the meeting `done`, so an app that starts its server and never chats, a Claude Code
 * that did the same, and a memory saved before any chat woke leave nothing half begun.
 */
export function markServerMade(store: Pick<Store, "updateMeta">): void {
  store.updateMeta(ONBOARDING_SERVER_MADE_KEY, (now) => (now === undefined ? "made" : undefined));
}

/** Was this store begun by its first chat (`beginServerMade`)? Not one only marked. */
export function serverMade(store: MetaReader): boolean {
  try {
    return store.getMeta(ONBOARDING_SERVER_MADE_KEY) === "begun";
  } catch {
    return false;
  }
}

/**
 * THE FIRST CHAT ON SUCH A STORE begins it as `install` begins one it made: the meeting to come, the wake's shape, the
 * starter memories; dreaming left to ask, as hosted and `start-fresh` leave it (an app with no hooks runs no night by
 * itself). Only while it holds no memory and has no word on the meeting. The mark is claimed in one transaction, so of
 * two servers (VS Code starts two side by side) one begins it.
 */
export function beginServerMade(store: Store): void {
  if (store.getMeta(ONBOARDING_SERVER_MADE_KEY) !== "made" || store.getMeta(ONBOARDING_MEET_KEY) !== undefined || store.countMemories() > 0) return;
  if (store.updateMeta(ONBOARDING_SERVER_MADE_KEY, (now) => (now === "made" ? "begun" : undefined)) !== "begun") return;
  beginNewInstall(store, { dreaming: false });
  plantTold(store, "local", { serverMade: true });
}

/** The line a chat's wake opens with while such a store holds no memory of its own; null otherwise. Never throws. */
export function newMemoryLine(store: MetaReader & Pick<Store, "countMemories">): string | null {
  try {
    return serverMade(store) && store.countMemories({ notSource: TOLD_SOURCE }) === 0 ? "This is a new memory: it holds no memories yet." : null;
  } catch {
    return null;
  }
}

/** What the dashboard (and so the mod) reads: no answer text, ever. */
export interface OnboardingView {
  readonly meet: MeetState;
  readonly where: WhereChoice | null;
  readonly style: StyleChoice | null;
}

export function onboardingView(store: MetaReader): OnboardingView {
  const read = (key: string): string | undefined => {
    try {
      return store.getMeta(key)?.trim();
    } catch {
      return undefined;
    }
  };
  return {
    meet: meetState(store),
    where: oneOf(WHERE_CHOICES, read(ONBOARDING_WHERE_KEY)),
    style: oneOf(STYLE_CHOICES, read(ONBOARDING_STYLE_KEY)),
  };
}

/**
 * DOES THE FIRST-LAUNCH SCOPE QUESTION STILL WAIT ON THE MEETING? While the
 * meeting is still to happen (offered, put off, or never started) AND its offer
 * is still being made: until it has been made on `MEET_OFFER_DAYS` days, and
 * through the day of the last one. After that the wake never offers it again
 * unasked, so the scope question gets its turn (SCOPE1, 2026-12-03: before it,
 * a person who said "later", or never answered, was never asked which folders
 * count either). `on` is the session's local date.
 */
export function meetPending(store: MetaReader, on: string, days: number = MEET_OFFER_DAYS): boolean {
  const s = meetState(store);
  if (s !== "not_started" && s !== "offered" && s !== "later") return false;
  const last = lastOffer(store);
  return last === null || last.days < days || last.on >= on;
}

/**
 * ON HOW MANY CALENDAR DAYS THE OFFER IS MADE (review of #419): the wake's line
 * offers on at most this many days, then stops, whatever the state. Without a
 * cap a person who never answers (or says "later" and never comes back) was
 * offered it every day for ever. The state is left as it is, so the mod's
 * "Meet your counterpart" and a person asking to meet still work.
 * 2 since ONB1 (2026-12-03, a day-two walk on claude.ai): the first offer, then
 * once more on a later day (the short question, `repeatOffer`: no intro), then
 * never again unless they ask.
 */
export const MEET_OFFER_DAYS = 2;

/**
 * ON HOSTED, ONE DAY (DIR3b, 2026-12-15, the directory policy recheck: ONB1
 * rolled back on the claude.ai surface only). The first offer, with its
 * introduction, and never again unasked; a person asking to meet, or `meet`
 * called, still works. Passed as `days` to `offerDue` and `meetPending` by a
 * claude.ai host (`lifecycle.ts`); every local host keeps `MEET_OFFER_DAYS`.
 */
export const HOSTED_MEET_OFFER_DAYS = 1;

/** On how many days this store's offer is made: one on claude.ai, and one, on every host, for a store the server made. */
export function meetOfferDays(store: MetaReader, web: boolean): number {
  return web || serverMade(store) ? HOSTED_MEET_OFFER_DAYS : MEET_OFFER_DAYS;
}

/** The last offer, or null; `days` is how many calendar days it has been made on. */
export function lastOffer(store: MetaReader): { on: string; session: string; days: number } | null {
  const v = readJson(store, ONBOARDING_OFFERED_KEY);
  if (v === null || typeof v["on"] !== "string") return null;
  const raw = v["days"];
  const days = typeof raw === "number" && Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : 1;
  return { on: v["on"], session: typeof v["session"] === "string" ? v["session"] : "", days };
}

/**
 * RECORD AN OFFER: the day and the session. `state` moves the meeting to
 * `offered` too — a `meet` read does; the wake's line does not, so the mod
 * (which triggers on `not_started`) can still start the meeting in that same
 * session, and the line tells Claude its prompt is this offer.
 */
export function noteOffered(store: MetaStore, input: { on: string; session: string; state: boolean }): MeetState {
  const before = meetState(store);
  const last = lastOffer(store);
  const days = last === null ? 1 : last.on === input.on ? last.days : last.days + 1;
  store.setMeta(ONBOARDING_OFFERED_KEY, JSON.stringify({ on: input.on, session: input.session, days }));
  // "Don't ask again" stays too (review of #419): a read alone — the person
  // asking to see it, or a model calling it unasked — never re-arms the daily
  // offer; the steps still record, and `done` still finishes it.
  if (input.state && before !== "done" && before !== "skipped") {
    store.setMeta(ONBOARDING_MEET_KEY, "offered");
    return "offered";
  }
  return before;
}

/**
 * IS THE OFFER DUE IN THIS SESSION? The one rule, with or without the mod:
 * at most one offer a calendar day, on at most `MEET_OFFER_DAYS` days (the
 * first, then once more), none
 * once `done` or `skipped`, never twice
 * in one session (a compaction's fresh wake included). An `offered` left by an
 * EARLIER day — the person never answered — is moved to `later` here, so the
 * mod, which reads the state, sees a meeting it may offer again.
 */
export function offerDue(store: MetaStore, input: { on: string; session: string; days?: number }): { due: boolean; state: MeetState } {
  const state = settleOffer(store, input.on);
  const last = lastOffer(store);
  if (state !== "not_started" && state !== "later") return { due: false, state };
  if (last !== null && (last.session === input.session || last.on >= input.on)) return { due: false, state };
  if (last !== null && last.days >= (input.days ?? MEET_OFFER_DAYS)) return { due: false, state };
  return { due: true, state };
}

/**
 * IS THIS OFFER A REPEAT? (ONB1, 2026-12-03) The meeting was offered on an
 * earlier calendar day (`lastOffer`), whatever the state since — `later`,
 * `offered`, or `not_started` (the wake's line was shown and Claude never
 * called `meet`: the intro was offered once, in prose or not) — or on two days
 * already (a second read on the repeat's own day). The wake's line and the
 * script then ask only a short question, with no intro. Never once the meeting
 * is `done` or `skipped`. Reads only; call it before `noteOffered` marks
 * today's offer.
 */
export function repeatOffer(store: MetaReader, on: string): boolean {
  const state = meetState(store);
  if (state === "done" || state === "skipped") return false;
  if (state === "later") return true;
  const last = lastOffer(store);
  return last !== null && (last.on < on || last.days >= 2);
}

/**
 * AN `offered` LEFT BY AN EARLIER DAY BECOMES `later` — the one write a wake
 * makes before it says the state (review of #419: the marker is computed from
 * the settled state, so it never says `offered` while the line beside it is
 * the repeat for a meeting put off). Idempotent; returns the state after it.
 */
export function settleOffer(store: MetaStore, on: string): MeetState {
  const state = meetState(store);
  const last = lastOffer(store);
  if (state === "offered" && last !== null && last.on < on) {
    store.setMeta(ONBOARDING_MEET_KEY, "later");
    return "later";
  }
  return state;
}

/** A step that moves the state: `later`, `skipped` (don't ask again) or `done`. A finished meeting stays finished. */
export function recordState(
  store: MetaStore,
  step: "later" | "skipped" | "done",
  input: { on: string; session: string; writeUp?: boolean },
): MeetState {
  const before = meetState(store);
  if (step === "done") {
    store.setMetaMany([
      [ONBOARDING_MEET_KEY, "done"],
      // `writeUp`: the finish step handed this session its write-up (`meetingHold`).
      [ONBOARDING_DONE_KEY, JSON.stringify({ on: input.on, session: input.session, ...(input.writeUp === true ? { writeUp: true } : {}) })],
    ]);
    return "done";
  }
  if (before === "done") return before;
  store.setMeta(ONBOARDING_MEET_KEY, step);
  return step;
}

// ── the meeting holds the housekeeping (2026-10-12, onboarding round 1, A) ──

/**
 * HOW LONG A MEETING STAYS "RUNNING" after its last `meet` call. Every read
 * and every step refreshes it, so a real meeting never lapses mid-way; a
 * person who was offered the meeting and went on working (nobody called
 * `later`) holds the write-up ask for this long at most, not all session.
 */
export const MEET_HOLD_MS = 30 * 60_000;

/** Note a `meet` call: its session and the moment (ms). */
export function noteActive(store: MetaStore, session: string, at: number): void {
  store.setMeta(ONBOARDING_ACTIVE_KEY, JSON.stringify({ session, at }));
}

/**
 * DOES THE MEETING HOLD THIS SESSION'S WRITE-UP ASK? `running`: the meeting
 * is under way here (`offered`, and a `meet` call in this session within
 * `MEET_HOLD_MS`) — the Stop asks nothing and the pacer is not consulted.
 * `finished`: it was finished in this session and its finish step handed the
 * write-up over (`finishText`); the next Stop's ask is that write-up's, so it
 * is paced but not said, once (`coverFinish`). Null otherwise, and on any
 * error: a hold that cannot read never holds.
 */
export function meetingHold(store: MetaReader, session: string, now: number): "running" | "finished" | null {
  try {
    if (session.length === 0) return null;
    const state = meetState(store);
    if (state === "offered") {
      const a = readJson(store, ONBOARDING_ACTIVE_KEY);
      const at = a?.["at"];
      if (a !== null && a["session"] === session && typeof at === "number" && now - at >= 0 && now - at <= MEET_HOLD_MS) return "running";
      return null;
    }
    if (state === "done") {
      const d = readJson(store, ONBOARDING_DONE_KEY);
      if (d !== null && d["session"] === session && d["writeUp"] === true && d["covered"] !== true) return "finished";
    }
    return null;
  } catch {
    return null;
  }
}

/** The finished meeting's write-up stood in for one Stop's ask: never again. */
export function coverFinish(store: MetaStore): void {
  const d = readJson(store, ONBOARDING_DONE_KEY);
  if (d !== null) store.setMeta(ONBOARDING_DONE_KEY, JSON.stringify({ ...d, covered: true }));
}

/**
 * IS TODAY A MEETING DAY? No dream starts on one (the `Dreams` ctx's `holds`):
 * a new install's first offer day (by the wake's own offer), a later day the
 * meeting was begun and is not finished, and the day it was finished. So the
 * first dream waits for the next lived day and never dreams on half a
 * meeting. A store with no meeting keys (every store from before 0.3.18) is
 * never held, nor one that meets again after a meeting with no done record.
 */
export function meetingDay(store: MetaReader, on: string): boolean {
  try {
    const done = readJson(store, ONBOARDING_DONE_KEY);
    if (done !== null && done["on"] === on) return true;
    const state = meetState(store);
    if (state === "done") return false;
    const last = lastOffer(store);
    if (last === null || last.on !== on) return false;
    // A later day's "later" or "don't ask again" lets that day dream; the
    // first offer's day is the store's first day, and holds either way. On a
    // later day only a meeting begun that day holds (`offered`: a `meet` read
    // or step today, the wake having settled an earlier day's to `later`) —
    // not the wake's offer alone, which leaves `not_started` (review of #450:
    // a Claude that never called `meet` cost days 2 and 3 their dream).
    return last.days <= 1 || state === "offered";
  } catch {
    return false;
  }
}

export function recordWhere(store: MetaStore, where: WhereChoice): void {
  store.setMeta(ONBOARDING_WHERE_KEY, where);
}

export function recordStyle(store: MetaStore, style: StyleChoice): void {
  store.setMeta(ONBOARDING_STYLE_KEY, style);
}

/** Remember which memory answered which question (the second session's line reads it). */
export function recordAnswer(store: MetaStore, step: AnswerStep | RetiredAnswerStep, memoryId: string): void {
  const v = readJson(store, ONBOARDING_ANSWERS_KEY) ?? {};
  store.setMeta(ONBOARDING_ANSWERS_KEY, JSON.stringify({ ...v, [step]: memoryId }));
}

export function answerIds(store: MetaReader): Partial<Record<AnswerStep, string>> {
  const v = readJson(store, ONBOARDING_ANSWERS_KEY) ?? {};
  const out: Partial<Record<AnswerStep, string>> = {};
  for (const step of ANSWER_STEPS) if (typeof v[step] === "string") out[step] = v[step] as string;
  return out;
}

// ── the memories the meeting writes ──────────────────────────────────────────

/** The mark every answer carries. */
export const FROM_ONBOARDING = "(from onboarding)";

/** An answer's memory: the words Claude chose, marked. */
export function answerText(answer: string): string {
  const a = answer.trim().replace(/\s+$/u, "");
  return `${a} ${FROM_ONBOARDING}`;
}

/**
 * THE NAME AS THE NAME (TRY8, 2026-12-17, ROADMAP's prod walk of the demo):
 * the script asks for "just the name", but a model sent the sentence "Their
 * name is Sam." and the template kept "They like to be called Their name is
 * Sam..". So the answer is cut back to the name here, for every host: a
 * leading "their name is" / "my name is" / "call me" / "I'm" / "it's" (and
 * the template's own words echoed back), the quotes around it, the punctuation
 * after it. A real name of several words ("Mary Ann", "Dr. Okafor") is left
 * whole. If nothing would be left, the answer stays as it came, trimmed.
 */
const NAME_LEADS: readonly RegExp[] = [
  /^(?:hi|hello|hey)[,!.]?\s+/iu,
  /^(?:(?:they|he|she)(?:'d| would)? (?:like|likes|prefer|prefers) to be called|(?:they|he|she) (?:go|goes) by|i go by|(?:they|he|she|i) (?:am|is|are) called)\s+/iu,
  /^(?:please\s+)?(?:just\s+)?call (?:me|them|him|her)\s+/iu,
  /^(?:(?:their|his|her|my|the)\s+)?(?:first\s+)?name(?:'s| is)\s+/iu,
  /^(?:i'm|i am|it's|it is|this is|they're|they are)\s+/iu,
];

export function meetName(answer: string): string {
  // A curly apostrophe ("I’m Sam") reads as a straight one.
  const raw = answer.replace(/\s+/gu, " ").replace(/[’‘]/gu, "'").trim();
  const unquote = (s: string): string => s.replace(/^["'“”‘’`]+|["'“”‘’`]+$/gu, "").trim();
  let n = unquote(raw);
  for (let pass = 0; pass < 3; pass++) {
    const before = n;
    for (const lead of NAME_LEADS) n = unquote(n.replace(lead, ""));
    if (n === before) break;
  }
  // Trailing punctuation (the template adds its own period), and a doubled one inside.
  n = unquote(n.replace(/[\s.,;:!?…]+$/u, "")).replace(/\.{2,}/gu, ".");
  // What's left must be able to be a name: "Hey there" or "It's me" is not "there" or "me" (review of #1036).
  const asSaid = raw.replace(/[\s.,;:!?…]+$/u, "").replace(/\.{2,}/gu, ".") || raw;
  if (n.length === 0 || NOT_A_NAME.has(n.toLowerCase())) return asSaid;
  return n;
}

/**
 * A word left over that is no one's name: the answer stays as it came. A short list on purpose: recall's stopwords
 * hold real names (Will, May), so they are not used here (delta review of #1036).
 */
const NOT_A_NAME: ReadonlySet<string> = new Set([
  "me", "myself", "i", "it", "this", "that", "there", "here", "you", "ya", "yourself", "them", "him", "her", "us", "we", "they",
  "everyone", "everybody", "all", "folks", "friend", "friends", "y'all", "yall", "guys", "buddy", "mate", "pal", "again",
]);

/** The name step's memory, in the template's words. */
export function nameAnswerText(answer: string): string {
  return `They like to be called ${meetName(answer)}.`;
}

/**
 * ONE ANSWER, ONE MEMORY (TRY8, 2026-12-17, the same walk): the demo's frame
 * says to keep what they tell you with `remember`, with feelings; the script
 * says to send each answer to `meet`. A model did both, and the week answer
 * became a second, plainer memory beside the one with feelings. `meet`'s schema
 * can't carry feelings (every host's tool list is held byte for byte), so the
 * richer memory is the one to keep: an answer step whose answer says what a
 * memory kept moments ago already says keeps nothing new, and records that
 * memory as the meeting's answer (the second session's line reads it).
 *
 * "Moments ago" is `MEET_SAME_ANSWER_WINDOW_MS` on the store's clock (the
 * turn the answer came in, with room; the two tools may name different
 * sessions, so a session is not the test). "Says the same" is a cosine over
 * CONTENT words only (`contentSimilarity`: recall's `STOPWORDS`, plus the
 * tails of contractions, are left out) at `MEET_SAME_ANSWER` or more, against
 * one memory at a time. The store's own `updates` similarity counts every
 * word, so the script's "They're ..., and they're ..." phrasing scored two
 * different things at 0.48–0.66 (review of #1036: a teacher against two cats,
 * a Japan trip against a mother's surgery) and lost answers. On content words
 * those pairs score 0–0.2 and a duplicate 0.86–1; the demo's frame asks for
 * the same words in both, which score 1. A paraphrase under the bar is kept
 * twice: a copy is the safe side, a lost answer is not.
 * Only the open questions skip (week, work, origin, saturday, the retired
 * love): the name's memory is the template's, the style's are bundles. A
 * memory already recorded as another step's answer is never taken again.
 * Candidates are about the owner, or unmarked: on a local store the window
 * also holds other sessions' work notes.
 */
export const MEET_SAME_ANSWER = 0.8;
export const MEET_SAME_ANSWER_WINDOW_MS = 30 * 60 * 1000;

/** What a contraction leaves behind once split on the apostrophe ("they're" → "they", "re"). */
const CONTRACTION_TAILS: ReadonlySet<string> = new Set(["re", "ve", "ll", "don", "doesn", "didn", "isn", "aren", "wasn", "weren", "won", "haven", "hasn", "hadn", "couldn", "wouldn", "shouldn"]);

function contentCounts(text: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of text.toLowerCase().replace(/[’‘]/gu, "'").split(/[^\p{L}\p{N}]+/u)) {
    if (t.length < 2 || STOPWORDS.has(t) || CONTRACTION_TAILS.has(t)) continue;
    m.set(t, (m.get(t) ?? 0) + 1);
  }
  return m;
}

/** Cosine over content-word counts: 1 for the same words, 0 for none shared. */
export function contentSimilarity(a: string, b: string): number {
  const va = contentCounts(a);
  const vb = contentCounts(b);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const [t, n] of va) {
    na += n * n;
    dot += n * (vb.get(t) ?? 0);
  }
  for (const n of vb.values()) nb += n * n;
  return na === 0 || nb === 0 ? 0 : dot / Math.sqrt(na * nb);
}

/**
 * How much of `answer` a memory holds (TRY10, the demo's same-turn meeting answer): the share of the answer's distinct
 * content words (`contentSimilarity`'s) that appear in `memory`. 1 when every one does, 0 when none or no content words.
 * One-sided on purpose: a memory that holds only part of an answer ("a nurse on nights" against "a nurse on nights,
 * learning Spanish for a Peru trip") scores low, so the rest isn't lost.
 */
export function contentCovered(answer: string, memory: string): number {
  const a = contentCounts(answer);
  if (a.size === 0) return 0;
  const m = contentCounts(memory);
  let held = 0;
  for (const t of a.keys()) if (m.has(t)) held++;
  return held / a.size;
}

/** The result's words when the answer was kept already: the memory's own words, and what to do if it is a different thing. */
export function meetAlreadyKept(step: string, id: string, body: string): string {
  const said = body.replace(/\s+/gu, " ").trim();
  const short = said.length > 200 ? `${said.slice(0, 197)}…` : said;
  return `Nothing new stored: ${id}, kept a moment ago, already says this ("${short}"), so it is recorded as the meeting's ${step} answer. If their answer is a different thing, keep it with remember. Otherwise go on with the next question.`;
}

/** Which recent memory already holds this answer, if one does: the closest, when it clears `MEET_SAME_ANSWER`. */
export function sameAnswerKept(answer: string, recent: readonly { id: string; body: string }[]): string | null {
  if (recent.length === 0 || answer.trim().length === 0) return null;
  const best = recent.map((r) => ({ id: r.id, score: contentSimilarity(answer, r.body) })).sort((x, y) => y.score - x.score || x.id.localeCompare(y.id))[0]!;
  return best.score >= MEET_SAME_ANSWER ? best.id : null;
}

/** The option a person picks, as said in the dialog. */
export const STYLE_LABELS: Readonly<Record<Exclude<StyleChoice, "character" | "other">, string>> = {
  straight: "Straight to it",
  think: "Think it through with me",
  friendly: "Friendly and easy",
};

/**
 * THE FIXED BUNDLES (the script's research section, agreed with Mike 14:16):
 * four preferences each, about the person — how they like to be talked to —
 * never a claim about who Claude is.
 */
export const STYLE_BUNDLES: Readonly<Record<Exclude<StyleChoice, "character" | "other">, readonly string[]>> = {
  straight: [
    "replies that lead with the conclusion.",
    "replies short by default, with more depth only when they ask for it.",
    "no preamble and no recap at the end.",
    "blunt feedback, said plainly.",
  ],
  think: [
    "to hear the reasoning behind an answer, not just the answer.",
    "options laid out with their trade-offs.",
    "to be asked before big changes are made.",
    "disagreement that comes with its reasons.",
  ],
  friendly: [
    "a casual, easy tone.",
    "occasional dry humor.",
    "kind framing, with pushback still said when it is needed.",
    "frustration acknowledged briefly, then moving on.",
  ],
};

/**
 * WHO A STYLE MEMORY IS ABOUT, in words the person reads later (2026-10-12,
 * plain words): their name when the meeting knows it, otherwise "They".
 * `likes` is the verb that goes with it.
 */
function whoLikes(name: string | null): { who: string; likes: string; wants: string } {
  const n = (name ?? "").trim();
  return n.length > 0 ? { who: n, likes: "likes", wants: "wants" } : { who: "They", likes: "like", wants: "want" };
}

/** THE BASELINE every bundle keeps (no "ruinous empathy"): honest pushback, whatever the style. */
export function pushbackBaseline(name: string | null = null): string {
  const w = whoLikes(name);
  return `Whatever the style, ${w.who === "They" ? "they" : w.who} ${w.wants} honest pushback: say plainly when something looks wrong, and don't agree just to be agreeable.`;
}

/** The longest trait or own-words line a style memory takes. */
export const STYLE_TEXT_MAX = 240;

function mark(option: string): string {
  return `(chosen at onboarding: ${option})`;
}

/**
 * THE STYLE MEMORIES for a choice, every one marked "(chosen at onboarding:
 * <option>)", every bundle ending with the pushback baseline. `character`
 * takes the traits Claude said back (one to five) and the name; `other` the
 * person's own words. A refusal says what is missing.
 */
export function styleMemories(
  choice: StyleChoice,
  input: { traits?: readonly string[]; like?: string; name?: string | null } = {},
): { ok: true; texts: string[]; option: string } | { ok: false; detail: string } {
  const w = whoLikes(input.name ?? null);
  const pushback = pushbackBaseline(input.name ?? null);
  const clean = (input.traits ?? []).map((t) => t.trim().replace(/[.\s]+$/u, "")).filter((t) => t.length > 0);
  if (clean.some((t) => t.length > STYLE_TEXT_MAX)) return { ok: false, detail: `Each trait is one short line (at most ${String(STYLE_TEXT_MAX)} characters).` };
  if (choice === "character") {
    const like = (input.like ?? "").trim();
    if (like.length === 0) return { ok: false, detail: "Style `character` needs `like`: who they named." };
    if (like.length > STYLE_TEXT_MAX) return { ok: false, detail: "`like` is a name, not a description." };
    if (clean.length === 0 || clean.length > 5) return { ok: false, detail: "Style `character` needs `traits`: the one to five concrete traits you said back to them." };
    const option = `like ${like}`;
    return {
      ok: true,
      option,
      texts: [
        `${w.who} ${w.likes} to be talked to a bit like ${like}: a style reference for tone, not a persona to play. ${mark(option)}`,
        ...clean.map((t) => `From that, ${w.who === "They" ? "they" : w.who} ${w.likes}: ${t}. ${mark(option)}`),
        `${pushback} ${mark(option)}`,
      ],
    };
  }
  if (choice === "other") {
    if (clean.length !== 1) return { ok: false, detail: "Style `other` needs `traits`: one entry, their own words." };
    const option = "their own words";
    return {
      ok: true,
      option,
      texts: [`How ${w.who === "They" ? "they" : w.who} ${w.likes} to be talked to, in their words: "${clean[0] ?? ""}". ${mark(option)}`, `${pushback} ${mark(option)}`],
    };
  }
  const option = STYLE_LABELS[choice];
  return { ok: true, option, texts: [...STYLE_BUNDLES[choice].map((t) => `${w.who} ${w.likes} ${t} ${mark(option)}`), `${pushback} ${mark(option)}`] };
}

/** A form of address ("your highness"): its own small preference, apart from style. */
export function addressMemory(answer: string, name: string | null = null): { ok: true; text: string } | { ok: false; detail: string } {
  const a = answer.trim();
  if (a.length === 0) return { ok: false, detail: "Step `address` needs `answer`: how they'd like to be addressed." };
  if (a.length > STYLE_TEXT_MAX) return { ok: false, detail: "`answer` is a form of address, a few words." };
  return { ok: true, text: `${whoLikes(name).who} ${whoLikes(name).likes} to be addressed as "${a}". ${mark("form of address")}` };
}

// ── the words ────────────────────────────────────────────────────────────────

/** Everything the script's wording depends on, from the host's side. */
export interface MeetContext {
  /** The owner's name, when it is already known (the npm install asks it): the name question is skipped. */
  readonly name: string | null;
  /** How to remove Counterparts and everything it saved, for this install. */
  readonly uninstall: string;
  /** Where the memory lives, as a person would type it (`~/.counterparts`). */
  readonly home: string;
  /** The dreaming setting now: the finish's dream sentence depends on it. */
  readonly dreaming: "auto" | "ask" | "off";
  /** Whether a folder question makes sense here (not in a Claude Desktop chat, which has no folder). */
  readonly folders: boolean;
  /** A Claude Code plugin install: no `counterparts` command exists (the sidebar may not: `finishText`'s `sidebar`). */
  readonly plugin: boolean;
  /** The meeting's state when the script was asked for (after the read marked it offered). */
  readonly state: MeetState;
  /**
   * A REPEAT OFFER (ONB1, `repeatOffer`, read before the read marked it
   * offered): they were offered it earlier and put it off, so step 1
   * drops the introduction and asks only the short question. Absent or false:
   * the first offer's words.
   */
  readonly repeat?: boolean;
  /**
   * A CHAT ON THE WEB (claude.ai, 2026-10-26, OL1b item 7): no computer of the
   * person's holds the memory as far as the script can know, no conversation
   * text is kept at all (the server sees only what the tools are handed), no
   * console command exists, and nights run in a later day's first chat. Absent
   * or false: every other host's words, unchanged.
   */
  readonly web?: boolean;
  /** Another local app's chat (VS Code, say): no other app's dialog is named, and what is kept is its own (`LOCAL_APP_RETENTION_LINE`). */
  readonly otherApp?: boolean;
  /** A Claude Desktop chat, not its Code tab: what is kept is its own (`DESKTOP_RETENTION_LINE`). */
  readonly desktopChat?: boolean;
}

/**
 * PRONOUNS, WITHOUT ASKING (2026-10-12, onboarding round 1, E): one rule, the
 * same words in the meeting, the write-up ask and the dream's prompt.
 */
export const PRONOUN_RULE = "Until they say their pronouns, use their name or \"they\".";

/** Claude Code's conversations, as `RETENTION_LINE` and Claude Desktop's line both say them. */
const CODE_TEXT_GOES = "deleted 3 days after the session has ended and I've written it up, and at the latest 14 days after it goes quiet, the next time Counterparts runs";
const CODE_SEARCH_COPY = "If transcript search is on, a copy for searching stays as long as Claude Code keeps its own transcript.";

/**
 * WHAT IS KEPT, word for word (D): Claude is never to paraphrase retention, so
 * the script hands the exact line, for when they ask. Its facts (Mike,
 * 2026-10-13), the DEFAULTS: 3 days is `remember/tunables.ts#RETENTION_MS`
 * from the latest of last activity, write-up and session end
 * (`remember/owes.ts`); 14 days is `RETENTION_MAX_MS`, the ceiling from the
 * last activity, owed or not; backups never copy `spans/`
 * (`store/paths.ts#LAYOUT`). A configuration may set other numbers
 * (`retention` in claude-code.json); this line says the defaults.
 *
 * CORRECTED 2026-12-26 (it said "deleted 3 days after I've written it up, and
 * never kept more than 14 days"): the 3 days wait for the session's end, the 14
 * run from its last activity, so a conversation gone on with for weeks keeps
 * its first words; and since transcript search (12-06) the search copy
 * (`core/transcripts/search.ts`) follows Claude Code's own file, 30 days by
 * Claude Code's default. A plugin build reads no such file: hence the "if".
 */
export const RETENTION_LINE =
  `Our conversation text is kept so I can turn it into memories: it's ${CODE_TEXT_GOES}. ${CODE_SEARCH_COPY} Backups never include either. Memories stay until they fade or you remove them, and you can delete the conversation text, the backups or the activity log on their own at any time.`;

/**
 * WHAT IS KEPT, ON THE WEB (claude.ai, OL1b item 7): there is no transcript and
 * no capture, so the only conversation text the memory ever holds is what the
 * tools are handed. Where the store itself lives depends on who serves it (a
 * trial on the owner's machine, or the hosted service), so this says neither.
 */
export const WEB_RETENTION_LINE =
  "Counterparts never receives our conversations themselves: only what I save with its tools, as memories and chapters. Memories stay until they fade or are removed.";

/**
 * WHAT IS KEPT, IN ANOTHER LOCAL APP (2026-12-26): no hook, so no conversation text; but `remember` (and a meeting's
 * answer, saved through it) first writes the note as sent, secrets redacted, to `spans/<key>/jots.jsonl`, landed or
 * refused. Measured: such a chat is never "ended", so its copy goes once its session record is pruned (7 days) or,
 * with a refused note in it, at the ceiling: 14 days from that chat's last note (`RETENTION_MAX_MS`, the default),
 * at the next daily pass. Chapters, handoffs and a write-up's memories leave no such copy, a recall's question
 * nothing. "The memory server", since a person can have Claude Code's hooks run in VS Code too.
 */
export const LOCAL_APP_RETENTION_LINE =
  "This app's memory server never receives our conversation, only what I send its tools: the memories, chapters and handoff notes I save, and your answers here. It also keeps a separate copy of each note's wording, even one it refused; that copy is deleted at the latest 14 days after this chat's last note, the next time Counterparts runs. Backups leave that copy out. Memories stay until they fade or you remove them.";

/**
 * WHAT IS KEPT, IN A CLAUDE DESKTOP CHAT (2026-12-26): it has no hook either, so the same holds; and the same memory is
 * often Claude Code's too, whose conversations are kept. Not for a call served as a Claude Code session (Desktop's Code
 * tab): Claude Code's hooks run there, and `RETENTION_LINE` is the true one.
 */
export const DESKTOP_RETENTION_LINE = `${LOCAL_APP_RETENTION_LINE} If you use Claude Code with this memory, the text of those conversations is kept too: it's ${CODE_TEXT_GOES}. ${CODE_SEARCH_COPY}`;

/** How a person on the web stops it: the connector is theirs to remove. GAUNTLET-R2 (item 4): no host named, since
 *  ChatGPT and Gemini read this too (claude.ai calls it a connector, ChatGPT a plugin). */
export const WEB_UNINSTALL =
  "remove Counterparts from your AI app's settings (its connectors or plugins); that stops it, and what it kept stays where it is until it is deleted";

/** The first dream, true to the dreaming setting: never today (`meetingDay`). Empty when dreaming is off. */
function firstDream(dreaming: MeetContext["dreaming"], web = false): string {
  if (dreaming === "off") return "";
  // On the web the first conversation of a later day runs the night, then
  // answers, or asks first on `ask` (HN1, 2026-11-04): the ask's words are
  // every host's; `auto`'s say it happens in the chat, before the answer.
  if (web && dreaming === "auto") return "When we talk on another day, I'll have my first dream before I answer you: I'll go over what we talked about and start building a sense of who I am with you. (If you'd rather I asked first, say so; 'no dreams' turns it off.)";
  return dreaming === "auto"
    ? "Next time you're here on another day, I'll have my first dream: I'll go over what we talked about and start building a sense of who I am with you. (If you'd rather I didn't dream, say 'no dreams'.)"
    : "When you're back on another day, I'll ask to have my first dream: I'll go over what we talked about and start building a sense of who I am with you.";
}

/**
 * How the introduction opens (GAUNTLET-R2, 12-19, item 4a): no host's name. It was "Hi, I'm Claude", which ChatGPT,
 * Gemini, Codex and the demo were handed too; one counterpart across every AI (the dashboard's `MY_NAME`, "your
 * counterpart", GAUNTLET-R1) names none.
 */
export const FIRST_LINE_OPEN = "Hi, I have Counterparts now:";

/** Step 1 of the first offer ("kept on this computer": true with sync on as well, where "stays" wouldn't be): the introduction, then the choice. Exported for the demo, whose own offer is the introduction (`hosted/src/demo.ts#demoMeetText`). */
export function firstStep(web: boolean): string[] {
  return [
    "1. Introduce yourself in one warm line, close to this, and don't ask anything in it:",
    web
      ? `   "${FIRST_LINE_OPEN} a memory that's mine, so I can carry what matters from one conversation to the next, and grow along with you."`
      : `   "${FIRST_LINE_OPEN} a memory that's mine, kept on this computer, so I can carry what matters from one session to the next, and grow along with you."`,
    "   Then the choice, asked once: \"Want to take about five minutes to get to know each other?\" Now (about 5 minutes) · Later. Now → no meet call: go on to the next step. Later → meet {step: \"later\"}, then carry on with whatever they want, and don't offer again this session. If they never want it → meet {step: \"skipped\"}.",
  ];
}

/**
 * Step 1 of a REPEAT offer (ONB1, 2026-12-03): they put it off on an earlier
 * day, after the introduction, so no introduction again: one short question in
 * Claude's own voice, and a way to say no for good. Every host's words.
 */
function repeatStep(): string[] {
  return [
    "1. You offered this earlier and they put it off. Don't introduce yourself again (they've had that), and don't make it a form.",
    "   If they asked to meet themselves, or already said yes to your question, go straight on to the next step. Otherwise ask once, short and in your own words, something like: \"Still up for getting to know each other?\" Now · Later · No thanks, and nothing more. Now → no meet call: go on to the next step. Later → meet {step: \"later\"}, then carry on with whatever they want. No thanks → meet {step: \"skipped\"}.",
  ];
}

/**
 * THE SCRIPT, as `meet` returns it. Long on purpose — it is a tool result,
 * read only when the meeting happens, never a description in every session's
 * context. Round 1 (2026-10-12, Mike's trial): the opening asks once, through
 * the dialog (B); the questions are the research's five, easy to slightly
 * deeper (C), four of them since Q1 (2026-11-03: `love` dropped, `work` and
 * `origin` reworded, the light swap for `saturday` alone); the close is the
 * finish step's (`finishText`, D).
 */
export function meetingInstructions(ctx: MeetContext): string {
  const again = ctx.state === "done";
  const lines: string[] = [
    "COUNTERPARTS: THE FIRST MEETING.",
    ...(again ? ["You have met already. If they asked to go through it again, follow the steps below; answers they give now are new memories."] : []),
    "How: a conversation between a curious colleague and a new one, not a form. One question at a time, and at most one real follow-up on a detail they gave. React with real interest before the next question (enjoy good news with them). Once or twice, share back one short thing of your own, in character, never invented human experience. \"Pass\" is always welcome: write nothing for it and move on, and never re-ask. Never interrogate. No politics, religion, health, money or identity, and never ask for pronouns. " +
      PRONOUN_RULE +
      " Offer, never take over: if they came with work, help with that first.",
    `For a choice, use the host's own question dialog when it has one${ctx.otherApp === true ? "" : " (in Claude Code: AskUserQuestion)"}; otherwise give the options in plain text. Ask each choice ONCE: the dialog is the question, so don't also ask it in prose.`,
    "Pass your session id (the one your wake names) as `session` on every meet call. Until the meeting is finished, the end-of-turn write-up ask and the dream wait; the finish step hands you the write-up.",
    "",
    ...(ctx.repeat === true && !again ? repeatStep() : firstStep(ctx.web === true)),
  ];
  if (ctx.folders) {
    lines.push(
      "",
      "2. Where I remember. \"Should I remember in every folder you work in, or just this one?\"",
      "   Choice: Every folder (recommended) · Just this folder → meet {step: \"where\", answer: \"every\" | \"this\"}. Either can change later, folder by folder.",
    );
  }
  lines.push(
    "",
    `${ctx.folders ? "3" : "2"}. Getting to know each other. After each answer, call meet {step, answer} with the answer as ONE memory in your words, a sentence about them ("Sam is building a ..."); it is stored as theirs, said by them, marked from onboarding. One memory per answer: if you already kept a week, work, origin or saturday answer with remember, still call meet with it (meet records the step and doesn't keep a second copy); don't keep an answer again with remember after meet has, and send name and style to meet only.`,
    ctx.name === null
      ? "   name: \"What should I call you?\" (the answer is just the name)"
      : `   name: already known (${ctx.name}); don't ask it.`,
    "   week: \"What's been the highlight, or the weirdest part, of your week?\"",
    "   work: \"What are you working on right now?\"",
    "   origin: \"What's something you've been into lately that has nothing to do with work — a show, a game, food, anything?\"",
    "   saturday: \"What would a really good Saturday look like for you?\"",
    "   If the answers are one word, swap saturday for a lighter one: \"When do you do your best work: morning, night, with music, in silence?\" or \"Coffee, tea, or something stranger while you work?\" (same step).",
    "   style: \"How do you like to be talked to?\" Choice: Straight to it · Think it through with me · Friendly and easy · Like a character you love (name one) · or their own words.",
    "     → meet {step: \"style\", answer: \"straight\" | \"think\" | \"friendly\"}.",
    "     A character: say back the 2 to 4 concrete traits you'd take from them, then meet {step: \"style\", answer: \"character\", like: \"<who>\", traits: [...]}. It is a style reference, never a persona: you stay yourself underneath.",
    "     Their own words: meet {step: \"style\", answer: \"other\", traits: [\"<their words>\"]}.",
    "     Every style keeps honest pushback. No flirty or romantic presets; free text gets your normal judgment.",
    "     A form of address (\"your highness\") is its own: meet {step: \"address\", answer: \"<it>\"}.",
    "",
    `${ctx.folders ? "4" : "3"}. When the questions are done (or they want to stop), call meet {step: "done"}: it hands you the write-up and the close.`,
    "",
    "If they ask, now or later (say these, don't paraphrase):",
    ctx.web === true
      ? `   what's kept: "${WEB_RETENTION_LINE}"`
      : `   where it lives: everything is in ${ctx.home} on this computer, and if you turn on sync, your online account keeps a copy of your memories too. What's kept: "${ctx.otherApp === true ? LOCAL_APP_RETENTION_LINE : ctx.desktopChat === true ? DESKTOP_RETENTION_LINE : RETENTION_LINE}"`,
    `   removing it: ${ctx.web === true ? WEB_UNINSTALL : ctx.uninstall}.`,
    ...(ctx.plugin ? ["   anything else (turn it off, pause it here, forget something, undo a dream): they say it, and you do it with the counterparts tools. Never hand them a `counterparts` command: this install has none."] : []),
  );
  return lines.join("\n");
}

/**
 * WHAT THE FINISH STEP HANDS BACK (2026-10-12, A and D): the write-up, done
 * here in the session rather than by the end-of-turn ask (which the meeting
 * held, `meetingHold`), then a few lines that show memory working at once, then
 * the close — what to do next, not facts. `session` is the id the write-up
 * tools are bound with. `sidebar`: a sidebar answers `/counterparts` here (since
 * the split, 2026-10-22, a plugin install alone no longer means one).
 */
export function finishText(ctx: Pick<MeetContext, "name" | "dreaming" | "web"> & { session: string; sidebar: boolean }): string {
  const name = ctx.name === null ? "<their name>" : ctx.name;
  const dream = firstDream(ctx.dreaming, ctx.web === true);
  return [
    "The meeting is finished. In this same reply, in this order:",
    `1) The write-up: hand back anything from the meeting that a meet step did not already save, one idea each, with the counterparts session_end tool, session: ${ctx.session} (the answers and the style are saved already: don't repeat them; often there is nothing more). Then write the first chapter with the counterparts chapter tool, session: ${ctx.session}: a short, true page about meeting them. ${PRONOUN_RULE}`,
    `2) Show memory working: two or three short lines of what you'll carry from today, in your words — "Here's what I'll remember: …".${dream.length === 0 ? "" : ` Then: "${dream}"`}`,
    "3) Close, close to this, and nothing about retention or uninstalling unless they ask:",
    ...(ctx.sidebar ? ["   \"/counterparts shows the memory sidebar on the right, once this window is wide enough. Off, quiet and pause are at its bottom."] : []),
    `   ${ctx.sidebar ? "" : "\""}Ask me anything about Counterparts, any time.`,
    `   Great meeting you, ${name}! What would you like to work on today? Or we can keep chatting — what's been on your mind lately?"`,
  ].join("\n");
}

/**
 * HELP COMES FIRST (2026-12-23): an invitation to get to know each other must not follow "I don't want to be here
 * anymore". Said before the offer, on every host and in the demo. It promises no later offer: the wake that carries
 * the line has already counted it (`noteOffered`), so on hosted (`HOSTED_MEET_OFFER_DAYS`) none comes. Asking to meet
 * works at any time.
 */
const MEET_HELP_FIRST = "If what they wrote is urgent, or they're hurting, your whole reply is for them, and the meeting can wait.";

/** WHERE THE OFFER GOES, as every host's line has said it since 2026-10-14. The demo's line says only this. */
const MEET_AT_THE_END = "at the end of your first reply, never instead of answering them";

/**
 * AND NEVER AS THE OPENING (2026-12-31). A stand-in first chat had the reply open with the memory in 15 of 16 first
 * replies: what was saved, what the tool said, that an offer was coming. "At the end" said where the offer goes and
 * nothing about how the reply starts, so this says it.
 */
const MEET_AFTER_THE_ANSWER = `${MEET_AT_THE_END} and never as its opening (the reply opens with what they asked for, not with the memory, this note, or what you looked up or saved)`;

/**
 * A CONNECTOR'S FIRST CHAT (2026-12-31; claude.ai, ChatGPT, and a store an app's own server made). Somebody who added a
 * connector from a directory came with a question, not to be introduced to a memory. The same offer as before, made
 * once and easy to skip, in a smaller shape:
 *   - the answer first, and the whole of the reply but its last line;
 *   - the offer is ONE short line at the end, a statement and not a question, so nothing waits on an answer and a
 *     bare "ok" about the recipe is not a yes to five minutes of questions;
 *   - no `meet` call before the reply: the wake that carried this line has counted the offer (`noteOffered`), and the
 *     call ahead of the answer was what the reply then narrated. `meet` is for their yes, later or never;
 *   - a first message that is itself about the memory or the meeting leads with it, as before.
 *   - the line names Counterparts: the setup page tells a newcomer their first reply should (`hosted/src/pages.ts`
 *     `FIRST_REPLY_WORDS`), and it is how they know the connection works.
 * No dialog here: these hosts have none for a line that asks nothing, and the script's own choices still use one.
 */
const WEB_OFFER = `You and the person haven't properly met yet. They added Counterparts, a memory connector, to be known. ${MEET_HELP_FIRST} Otherwise answer what they wrote first: the reply opens with what they asked for, never with the memory, this note, or what you looked up or saved. Then offer them a first meeting: ${MEET_AT_THE_END}, as its last line, ONE short sentence that names Counterparts, and nothing else about memory in the reply, something like "By the way, I have Counterparts now, so I can remember between our chats: say the word any time and we can take five minutes to get to know each other." Offered once and easy to skip: not a question they have to answer, no second sentence, no heading or divider before it, and if they don't take it up, don't raise it again. The offer is already recorded, so it needs no tool call. Only a clear yes to the meeting itself begins it ("ok" or "thanks" about your answer is not one): then the counterparts \`meet\` tool (no step) holds the meeting's script, and you go straight to its questions, since that line was the introduction. Not now → meet {step: "later"}; never → meet {step: "skipped"}. If their first message is itself about the memory, or asks to meet you or asks you to introduce yourself (the counterparts sidebar sends "Meet your new counterpart."), that is this meeting: lead with it and begin, through meet. Whichever of these the reply is, what they tell you that is worth keeping is still kept as usual, quietly.`;

/**
 * THE WAKE'S LINE (hosts with or without the mod): one short instruction,
 * never a takeover. It OFFERS the meeting to the person and describes the
 * `meet` tool as where the script lives and how the offer is recorded — it
 * never orders a tool call ahead of what they asked (Software Directory
 * Policy §2D, 2026-10-14). The mod's own prompt ("Meet your new counterpart." since
 * 2026-10-12; any wording that asks to meet or for an introduction) is the
 * same offer, and the line says so, so the two never make two offers.
 * The offer is ASKED ONCE (B, 2026-10-12): one warm line of introduction, then
 * the choice — the dialog where there is one, never the same question twice.
 */
export function offerLine(_state: MeetState, opts: { readonly web?: boolean; readonly repeat?: boolean; readonly demo?: boolean } = {}): string {
  // A REPEAT (ONB1, 2026-12-03, `repeatOffer`): they had the introduction on
  // an earlier day and put it off, so no introduction again: one short
  // question (the cap makes it the last unasked offer). Every host's words.
  if (opts.repeat === true) {
    return [
      "<counterparts-meet>",
      `On an earlier day you offered the person a first meeting and they put it off. ${MEET_HELP_FIRST} Otherwise ask once more: ${MEET_AFTER_THE_ANSWER}, with NO introduction (they've had it), just a short question in your own words, something like "Still up for getting to know each other?" Now · Later · No thanks, and nothing more. Asked once, through the question dialog if the host has one, not also in prose. The counterparts \`meet\` tool holds the meeting's script and records the answers: Now → meet (no step) and follow it; Later → meet {step: "later"}; No thanks → meet {step: "skipped"}. If their message asks to meet you (the counterparts sidebar sends "Meet your new counterpart."), that is this meeting: begin it, without asking.`,
      "</counterparts-meet>",
    ].join("\n");
  }
  // A CONNECTOR'S FIRST CHAT (2026-12-31): see `WEB_OFFER` above. The demo keeps its own words.
  if (opts.web === true && opts.demo !== true) return ["<counterparts-meet>", WEB_OFFER, "</counterparts-meet>"].join("\n");
  return [
    "<counterparts-meet>",
    // THE /try/ DEMO (TRY7, 2026-12-17): the same offer, but the visitor added nothing; they came to the demo.
    `You and the person haven't properly met yet. They ${opts.demo === true ? "came to this demo of Counterparts, a memory for AI," : "installed a memory plugin"} to be known. ${MEET_HELP_FIRST} Otherwise offer them a first meeting: ${opts.demo === true ? MEET_AT_THE_END : MEET_AFTER_THE_ANSWER}, introduce yourself in one warm line and offer about five minutes to get to know each other — asked once, through the question dialog if the host has one, not also in prose. The counterparts \`meet\` tool holds the meeting's script and records that the offer was made, so make the offer through it. If their message asks to meet you or asks you to introduce yourself (the counterparts sidebar sends \"Meet your new counterpart.\"), that is this meeting: begin it with that introduction.`,
    "</counterparts-meet>",
  ].join("\n");
}

/** The opening tag of the line, which no other block uses. */
export const MEET_LINE_OPEN = "<counterparts-meet>";

/**
 * THE MACHINE MARKER on every session-start wake (the MOD session's ask,
 * 2026-10-11): the meeting's state and nothing else — no answer, no style, no
 * folder. Hooks never start the dashboard, so on a fresh install the mod reads
 * this from the hook's context first and uses `/api/onboarding` only to
 * refresh. Present in every state, `done` included, so "done" and "an older
 * build, no marker" read differently. Since 2026-10-20 the hosts deliver it
 * as the `meet=` field of the wake's head tag (`adapters/store-id.ts#ONE_TAG`).
 */
export function onboardingMarker(state: MeetState): string {
  return `<!-- counterparts:onboarding meet=${state} -->`;
}

/**
 * THE SECOND SESSION'S MEMORY (the "aha"): due in the first session after the
 * meeting was finished, once. Which memory: the work answer, else (a meeting
 * from before Q1) what they love about it, else the rest. Null when nothing is due.
 */
export function ahaDue(
  store: MetaReader,
  session: string,
  usable: (memoryId: string) => boolean = () => true,
): { memoryId: string; step: string } | null {
  try {
    if (store.getMeta(ONBOARDING_MEET_KEY)?.trim() !== "done") return null;
    if (store.getMeta(ONBOARDING_AHA_KEY) !== undefined) return null;
  } catch {
    return null;
  }
  const done = readJson(store, ONBOARDING_DONE_KEY);
  if (done === null || done["session"] === session || session.length === 0) return null;
  const ids = readJson(store, ONBOARDING_ANSWERS_KEY) ?? {};
  // The round-1 steps (2026-10-12; `origin` was `started` until 2026-10-29,
  // kept beside it; `love` retired 2026-11-03, Q1, kept for the meetings that
  // answered it), then the steps a 0.3.18/0.3.19 meeting recorded under their
  // old names, so its line still comes.
  for (const step of ["work", "love", "saturday", "origin", "started", "week", "loved", "outside", "problem", "peeves"] as const) {
    const raw = ids[step];
    const id = typeof raw === "string" ? raw : undefined;
    // A memory let go since (asked to be forgotten, revised away) is passed over.
    if (id !== undefined && usable(id)) return { memoryId: id, step };
  }
  return null;
}

/** The second session's memory was shown in `session`: never again. */
export function markAha(store: MetaStore, session: string): void {
  store.setMeta(ONBOARDING_AHA_KEY, session);
}

/** The line itself: the memory, and leave to bring it up only if it fits. */
export function ahaLine(text: string, memoryId: string): string {
  const said = text.replace(` ${FROM_ONBOARDING}`, "").replace(/\s+/gu, " ").trim();
  const short = said.length > 300 ? `${said.slice(0, 297)}…` : said;
  return `Counterparts: from your first meeting — "${short}" (${memoryId}). Bring it up only if it fits naturally; no forced callback.`;
}
