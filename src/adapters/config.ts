/**
 * The adapter's configuration and its CAPABILITY REPORT.
 *
 * This file is where scar §2.18 lives — "a guarantee carried by something you
 * don't own is not a guarantee". v1 encoded one host's 9,000-byte injection
 * cliff as though it were physiology and discovered its socket ceiling by
 * watching calls die. Both are host facts. Here they are named, reported, and
 * CHECKABLE — and the core is told what they are rather than assuming them.
 *
 * The rule the CONTRACT states and this file mechanizes:
 *
 *   §4 G4 — every host-dependent limit is discovered or asserted at runtime and
 *   surfaced as a checkable value. `capabilities()` returns one row per limit
 *   with `reported: false` where the host said nothing, so "we never asked" and
 *   "the host said zero" are different records (scar §2.4).
 *
 * KEYLESS (owner, 2026-09-24). The package reads no API key and calls no model
 * API of its own: the Anthropic write-up of crashed sessions, the Voyage
 * embedder, the credentials file and the model seats that fed them were
 * removed. A configuration that still names one of them is read, not refused —
 * the setting is ignored and named in `retired` (see `loadConfig`).
 *
 * And one from observer-mode G5: an unreadable configuration resolves to
 * OBSERVER, never to "encode anyway". `loadConfig` never throws.
 */
import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { DEFAULT_STORE_SUBDIR } from "../core/store/paths.js";

import { isZone } from "../core/time.js";

import { TUNABLES as REMEMBER_TUNABLES } from "../core/remember/tunables.js";
import { PAGE_HOST_BUDGET_BYTES, PAGE_WRITER_MODES } from "../core/self/index.js";
import type { PageWriterMode } from "../core/self/index.js";
import { DEFAULT_KEEP as SNAPSHOT_DEFAULT_KEEP } from "./snapshots.js";


/** Every host-dependent limit this adapter depends on. One row each. */
export const CAPABILITIES = [
  "injectionBudgetBytes",
  "executionCeilingMs",
  "socketLifetimeMs",
] as const;
export type CapabilityName = (typeof CAPABILITIES)[number];

export interface CapabilityReport {
  readonly name: CapabilityName;
  /** False when the host told us nothing. Never silently defaulted. */
  readonly reported: boolean;
  readonly value: number | boolean | null;
  readonly why: string;
}

/**
 * The adapter's own tunables, in one visible place (the shape every core module
 * uses). Nothing here is a memory property; all of it is host trivia.
 */
export const TUNABLES = {
  /** Detached-worker watchdog, ms. Validated against `remember/`'s staleness
   *  window by `validateWatchdog` before any spawn (scars E4/E5). */
  WATCHDOG_MS: 5 * 60_000,
  /**
   * THE HEADLESS NIGHTLY RUN'S WATCHDOG (2026-09-29), ms: `claude -p` running
   * the page writer, the dream and the reflection in one windowless session.
   * A run measured ~4.5 minutes on 2026-09-29; this is generous on purpose.
   * `dreaming.timeoutMs` in the configuration overrides it.
   */
  NIGHT_RUN_MS: 20 * 60_000,
  /**
   * A headless run that exits non-zero sooner than this "could not start"
   * (not logged in, a bad flag) rather than failed partway: the next prompt
   * falls back to asking, with the reason.
   */
  NIGHT_QUICK_EXIT_MS: 60_000,
  /**
   * The headless run's turn ceiling (`claude -p --max-turns`), beside its
   * watchdog (owner decision B, 2026-09-29). A night is some tens of tool calls;
   * this is generous. `dreaming.maxTurns` overrides it.
   */
  NIGHT_MAX_TURNS: 60,
  /**
   * THE NIGHT'S TAGGING CHILD (2026-10-21, wave 2 lane B): after the
   * reflection, a small child of its own (`core/dream/tags.ts`) on the host's
   * fastest model — its work is short labels, and Mike watches the night's
   * tokens. Two tool calls and a line; the ceilings are generous for that.
   * Whether it runs at all is `schemas.TAGS_NIGHT`.
   */
  NIGHT_TAGS_MODEL: "haiku",
  NIGHT_TAGS_MAX_TURNS: 8,
  NIGHT_TAGS_MS: 5 * 60_000,
  /**
   * THE PERSON CARDS' CHILD (2026-12-23, `core/dream/cards.ts`): last in the
   * night, on the night's own model, only where the store's `dream.cards` is
   * on. One read and one write.
   */
  NIGHT_CARDS_MAX_TURNS: 8,
  NIGHT_CARDS_MS: 10 * 60_000,
  /**
   * ONE PERSON'S CARD READ IN FULL (2026-12-29, `core/dream/cards.ts#askCardFull`): a child for each person, before
   * the one above. A skim and the chosen memories, each in parts, then one write.
   */
  NIGHT_CARD_READ_MAX_TURNS: 20,
  NIGHT_CARD_READ_MS: 15 * 60_000,
  /**
   * THE PAGE WRITER'S OWN CHILD (2026-10-23, `self.PAGE_SPLIT`): first in the
   * night, on the night's model. One read and one write, a resend past the
   * room and a short version at most; the ceilings are generous for that.
   */
  NIGHT_WRITER_MAX_TURNS: 12,
  NIGHT_WRITER_MS: 10 * 60_000,
  /**
   * THE CATCH-UP (2026-10-01, build 3; unbounded 2026-10-11): before the page
   * writer, the nightly run writes up EVERYTHING owed in any directory, and
   * `counterparts catch-up` does the same on demand
   * (`night-catch-up.ts#runCatchUp`). It runs as a series of short `claude -p`
   * children, each a fresh context, until nothing is owed. One child takes at
   * most this many bytes of words (whole ~24 KB parts; the first part is taken
   * whatever its size) — about 50k tokens, so no child's context grows past a
   * 200k-token model's...
   */
  NIGHT_WRITE_UP_BYTES: 192 * 1024,
  /** ...and at most this many parts: two tool calls a part, so the child's
   *  turn ceiling below holds. */
  NIGHT_WRITE_UP_BATCH_PARTS: 16,
  /**
   * THE SANITY CEILINGS, parts a run, against runaway cost — not pacers. A
   * part costs about 7k tokens of new work (its ~5k tokens of words written to
   * the cache, the memories it writes, a share of each child's start) and two
   * tool calls; the nightly run's measured baseline is 246k new work and 20
   * calls (2026-10-10). A typical morning owes 20–40 parts; a heavy day owed
   * in full is about 200 (on 10-11, 30 pieces of one session were 16 parts;
   * 10-10 had 404 pieces).
   *
   * THE NIGHT'S (decided by Mike, 2026-10-11, lightly held; it was 400): 100
   * parts is about 700k tokens and 200 calls, roughly 3× the baseline, so a
   * typical morning clears in one night and a heavy day takes two. What is
   * left stays owed for the next night, and the row says how much.
   */
  NIGHT_WRITE_UP_PARTS: 100,
  /** ...and `counterparts catch-up`'s, which the owner runs on purpose
   *  (decided by Mike, 2026-10-11, lightly held): 400 parts, about 2.8M
   *  tokens and 800 calls, roughly 11× the baseline — about twice a heavy
   *  day. What is left stays owed: run it again, or the nights take it. */
  CATCH_UP_COMMAND_PARTS: 400,
  /** One child's watchdog, ms — inside `WRITE_UP_CLAIM_MS`, so its claims
   *  outlive it. A batch measured 4–8 s a part on 2026-10-11. */
  NIGHT_WRITE_UP_MS: 10 * 60_000,
  /** THE WHOLE RUN'S WATCHDOG, ms, the night's and the command's alike: no
   *  child starts that could end past it. The command's 400 parts at the
   *  measured 4–8 s is 27–53 minutes; the night's 100 is 7–13. The night's
   *  row carries it from the start (`night-run.ts#nightRowTimeoutMs`), so a
   *  long catch-up is never read as a lost run. */
  NIGHT_WRITE_UP_TOTAL_MS: 60 * 60_000,
  /** How often a night's wait looks at the time, ms (2026-11-01, NT1;
   *  `claude-code/awake.ts`). Each of these watchdogs counts time awake. */
  NIGHT_AWAKE_TICK_MS: 1_000,
  /** A tick this late, ms, means the machine slept and the time isn't charged.
   *  A shorter sleep is charged: a busy machine's stall is never read as sleep. */
  NIGHT_ASLEEP_GAP_MS: 30_000,
  /** One child's turn ceiling: two calls a part for the most parts a child
   *  takes (2 × 16), and 16 more — room to look a tool up and for the odd
   *  re-sent answer (one in five parts on 2026-10-11). A child that hits it
   *  ends short, and the run starts no further batch. */
  NIGHT_WRITE_UP_MAX_TURNS: 48,
  /** Reference resolution at a session-ending boundary (recall §9.2), ms. The
   *  resolver stops between candidates past it and the row says so
   *  (`recall.credit` reason `budget-exceeded`); nothing is truncated silently. */
  CREDIT_BUDGET_MS: 150,
  /** Identical consecutive spawn failures before the worker ESCALATES instead
   *  of re-logging the same line forever (scar E4's widening). */
  ESCALATE_AFTER: 3,
  /**
   * THE NEXT-SESSION WRITE-UP (roadmap C2, owner 2026-09-23). How many sessions
   * may be pointed at an ended session's words in one calendar day (local
   * time, `self/calendar.ts`). A sibling of the page writer's
   * `PAGE_WRITER_ASKS_PER_DAY` and the same number: the owner's ruling is that
   * the write-up SHARES the day's allowance rather than growing a pacer of its
   * own — and nothing here is at the Stop, where §13 G3's one pacer lives.
   */
  WRITE_UP_ASKS_PER_DAY: 2,
  /**
   * THE STOP ASK NAMES THIS SESSION'S OWN OPEN ITEMS (2026-10-22, the
   * open-threads brief; a starting point, check 2026-11-05): at most this
   * many, by title and id, the newest touched first, in one line under the
   * ask (`claude-code/hooks.ts#openHereLine`); none, no line. Revert: 0.
   */
  STOP_OPEN_MAX: 5,
  /**
   * NOTICING AT A STOP (2026-11-26, `claude-code/noticing.ts`; an experiment,
   * lightly held): on unless the configuration says `"noticing": {"enabled":
   * false}`. Calibrated before it shipped on (adapter NOTES, 2026-11-26).
   * Revert: false.
   */
  NOTICING_ON: true,
  /** A session's noticing row untouched this many days is deleted (a new session's first row prunes). */
  NOTICING_ROW_DAYS: 30,
  /**
   * A plain reminder's handle — the memory's title or first line — is clipped
   * to this many characters in the line a person reads (2026-09-26). One
   * glance's worth: a longer title is a paragraph, and the memory's id rides
   * beside it in the model's copy.
   */
  PLAIN_WHAT_MAX_CHARS: 120,
  /**
   * HOW OFTEN AN OPEN SESSION MAY BE TOLD WHAT CHANGED ELSEWHERE (2026-10-11,
   * option C of the fresh-wake brief; Mike approved the option 2026-10-10,
   * the number is the brief's): at most one "Since you started" line an hour
   * per session (`lifecycle.ts#sinceLine`). The wake is not a line, so the
   * first can come at the second prompt; a line that did not fit spends none.
   */
  SINCE_LINE_EVERY_MS: 60 * 60 * 1000,
  /**
   * ONE BUDGET PER HOOK ENVELOPE (2026-09-29, audit item 9): the host's cap on
   * a hook's whole output, in characters. The host's own words: "Hook output
   * strings, including `additionalContext`, `systemMessage`, and plain stdout,
   * are capped at 10,000 characters. Output that exceeds this limit is saved to
   * a file and replaced with a preview and file path." Past it, what the
   * session would read is a preview — of the WAKE, or of the turn's recall.
   *
   * Everything one SessionStart or one UserPromptSubmit prints is measured
   * against this one number, in a stated order of what gives way first
   * (`hooks.ts#sessionStart`, `hooks.ts#userPromptSubmit`; adapter NOTES
   * 2026-09-29). Measured in BYTES (bytes ≥ characters), the safe direction.
   * With no owner notice the hook prints PLAIN text; with one, the JSON form,
   * where each field is held to this same number on its own and the escaping
   * costs nothing (`bin/hook.ts#fieldsFit`; it was a 9,500-character bound on
   * the whole envelope, `ENVELOPE_CHARS`, until the measurement below). It is
   * also why the write-up's words travel through the MCP door.
   *
   * MEASURED AGAIN on Claude Code 2.1.296, 2026-10-10 (notes:
   * `~/counterparts-notes/2026-10-10-session-start-limits.md`): the cap is
   * per STRING FIELD (`additionalContext`, `systemMessage`), in CHARACTERS —
   * exactly 10,000 passes, 10,001 is replaced — and per HOOK: two SessionStart
   * hooks of 7,000 each both arrived whole. SessionStart and UserPromptSubmit
   * behave alike. An over-long JSON envelope is no longer fatal (a
   * 10,488-character envelope carrying a 9,910-character wake arrived whole).
   * Bytes stay the safe measure here: bytes ≥ characters.
   */
  HOST_OUTPUT_CHARS: 10_000,
  /**
   * WHAT THE MODEL SEES OF A FIELD PAST `HOST_OUTPUT_CHARS`, in characters —
   * measured on Claude Code 2.1.296, 2026-10-10 (same notes): a "too large,
   * saved to <path>" line, then the field's first ≤ 2,000 characters cut back
   * to a line end, about 2,300 in all. Nothing tells the model to read the
   * file, which holds all of it. So whatever must survive such a cut sits in
   * the field's first 2,000 characters: the wake's preface says to read that
   * file (`self/briefing.ts#WAKE_WHOLE_SENTENCE`), and the self page's top
   * line names its end line and both doors to it (`pageTopLine`). Nothing
   * composes against this number; tests simulate the cut with it.
   */
  HOST_PREVIEW_CHARS: 2_000,
  /**
   * WHAT ONE MCP TOOL RESULT IS MEASURED AGAINST, in characters (2026-09-30):
   * the room Claude Desktop's `wake` has for the wake and what rides beside it
   * (the write-up pointer is measured against this, not `HOST_OUTPUT_CHARS`,
   * which is Claude Code's cap on a HOOK's output). No host documents a cap on
   * a tool result that this package has measured; this is the size the
   * write-up door already hands over in one part (`WRITE_UP_PART_BYTES`, ~24
   * KB), so a wake plus a pointer is never the first thing to find the real one.
   * (2026-10-02: the real one is measured now — `fit/TOOL_RESULT_CEILING`,
   * 40,000 under Claude Code's 50,000 — and this sits under it by choice.)
   */
  TOOL_RESULT_CHARS: 24_000,
  /**
   * CLAUDE DESKTOP'S WRITE-UP ASK (2026-09-30): it rides on a tool result once
   * a Desktop session has made this many tool calls AND `DESKTOP_ASK_AFTER_MS`
   * has passed since the later of its wake, its last `session_end`/`chapter`,
   * and its last ask (`sessions.ts#touchDesktopSession`). Desktop has no Stop
   * and no transcript, so calls and time are the only measure a server has;
   * three calls is `core/coverage/`'s `ASK_PIECES`, and the time is shorter
   * than its 30 minutes because a Desktop chat has no crash fallback — what is
   * not written up during the chat is never written up.
   */
  DESKTOP_ASK_CALLS: 3,
  DESKTOP_ASK_AFTER_MS: 20 * 60_000,
  /**
   * CODEX'S `additionalContextLimit` (CX2, 2026-11-09), in Codex's approximate
   * TOKENS, written onto our SessionStart and UserPromptSubmit hooks in
   * `hooks.json` (`codex/wire.ts`). Codex spills `additionalContext` past
   * ~2,500 tokens to a file with a preview (codex-rs `HookHandlerConfig`,
   * "Unset uses 2,500 tokens; `0` disables spilling"); our envelope is held to
   * `HOST_OUTPUT_CHARS` (about 2,500 tokens), so this sits well above it. It is
   * part of Codex's trust hash: changing it asks the person to approve again.
   */
  CODEX_CONTEXT_LIMIT_TOKENS: 8_000,
  /**
   * The `timeout` (seconds) on our Codex hooks. SessionEnd's is clamped to 3 s
   * by Codex itself (measured 11-09: "clamping SessionEnd hook timeout to
   * 3s"); its heavy work is the detached worker's, as Claude Code's is.
   */
  CODEX_HOOK_TIMEOUT_S: 30,
  /** SessionEnd's `timeout`: Codex's own 3 s clamp, written as it is so Codex prints no clamp warning. */
  CODEX_SESSION_END_TIMEOUT_S: 3,
  /** What `doctor` calls a recent Codex session, for its "a transcript was readable" line. */
  CODEX_RECENT_DAYS: 14,
  // The Stop ask's pacing is NOT here: two pacers on one blocked moment drew
  // about a dozen asks in 13 owner turns (2026-09-04). The one pacer lives in
  // `self/tunables.ts` (FIRST_ASK_* / REASK_*).
} as const;

/**
 * The embedder `embedder.kind` can name — one since 2026-09-24, when the Voyage
 * seat was removed. `"voyage"` in a configuration is read as this, with a note
 * in `retired` (see `loadConfig`).
 */
export type EmbedderKind = "static";
export const EMBEDDER_KINDS: readonly EmbedderKind[] = ["static"];

export interface AdapterConfig {
  /** Where the memory lives. Pinned onto the child's environment LAST. */
  readonly dataDir?: string;
  /** The host's reported injection ceiling, in bytes. The core has no default
   *  (scar §2.18); Claude Code's loaders fill an absent one with that host's
   *  (`withBudgetDefault`, 2026-10-12). */
  readonly injectionBudgetBytes?: number;
  /** Set by `withBudgetDefault` alone, never read from a file: the ceiling above
   *  is Claude Code's default because the file named none. Runtime only. */
  readonly injectionBudgetDefaulted?: true;
  /** How long the host lets a foreground hook run, ms. Reported, not assumed. */
  readonly executionCeilingMs?: number;
  /** How long a socket survives in this host, ms. The reason E3 rescoped here. */
  readonly socketLifetimeMs?: number;
  /** The detached worker's watchdog, ms. */
  readonly watchdogMs?: number;
  /**
   * RECALL BY MEANING — the local potion-base-8M table (`core/embed/static.ts`):
   * no key, no network, nothing leaves the machine. Its weights come from
   * `COUNTERPARTS_STATIC_WEIGHTS_DIR` or the installed `counterparts-model-potion`
   * package.
   *
   * An ABSENT block reads as the table, on (`resolveEmbedder`, roadmap C3);
   * `{ "enabled": false }` is how somebody says no. `kind` has one value,
   * `"static"`, and may be left out. It had a second — `"voyage"`, a paid remote
   * seat — until 2026-09-24; a configuration that still names it gets the local
   * table and a note in `retired`. Any OTHER kind on an enabled block is still
   * unreadable rather than guessed at.
   */
  readonly embedder?: { readonly enabled: boolean; readonly kind?: EmbedderKind };
  /**
   * THE DAILY ROTATING SNAPSHOT (owner ruling 3, 2026-09-18).
   *
   * All three sub-keys are optional and the block as a whole may be absent: the
   * worker then keeps the newest `DEFAULT_KEEP` copies in a `snapshots/`
   * directory beside the store. `dir` names one explicitly — required when the
   * store is not the `store/` subdirectory of a base directory this package
   * created, because in that case there is no base directory to put copies
   * beside and helping ourselves to a sibling of somebody's own directory is not
   * this package's to do (`adapters/snapshots.ts#resolveSnapshotsDir`).
   *
   * `mirror` is a second location that receives the same copy and rotates on its
   * own terms; a mirror failure is reported and never fatal.
   *
   * **THIS ONE BLOCK IS READ LENIENTLY, AND IT IS THE ONLY ONE** (F2 review,
   * MAJOR-2, coordinator's ruling 2026-09-18). Everything else in this file
   * stands the whole configuration down to observer on a value it cannot read,
   * and that is right for a knob whose wrong answer would make the adapter act:
   * an egress switch, a path this package opens. It is wrong here. Measured on
   * the branch: `"keep": 0` — or `"14"` with quotes, which is the likelier typo
   * — returned `{ observer: true }` with `dataDir` GONE, so from the next hook on
   * nothing was captured, nothing recalled, no row written, and the one stderr
   * line a hook produces goes nowhere (I32). A backup preference is not worth
   * memory. Each bad field falls back to its default, `ignored` records which and
   * why, and doctor's Snapshot line says it out loud.
   */
  readonly snapshots?: {
    readonly dir?: string;
    readonly keep?: number;
    readonly mirror?: string;
    /** `false`: no daily copy (`adapters/snapshots.ts#SnapshotsConfig.daily`). Hosted's; no install writes it. */
    readonly daily?: boolean;
    /**
     * What this file could not read inside the block, phrased for a person —
     * "snapshots.keep was 0; using 14". Empty is absent. It is a REPORT, not a
     * stance: nothing here changes what the adapter does beyond the default it
     * fell back to, and doctor is what puts it in front of somebody.
     */
    readonly ignored?: readonly string[];
  };
  /**
   * THE NIGHTLY PAGE WRITER (2026-09-20, S2), and it defaults to `session`.
   *
   * `session` — the page writer runs as the first part of the nightly run
   * (the dream tool's `writer` phase, since 2026-09-28). `off` — nothing runs
   * and nothing is written. (`host` — a windowless `claude -p` the boundary's
   * worker started for the writer alone — was removed on 2026-09-29: the
   * nightly run does that job now. A configuration that still names it loads;
   * the value is ignored and named among the old settings, as is
   * `pageWriter.timeoutMs`, which only that mode read.)
   *
   * **Absent means `session`, not off**: S2 is how a new user's page forms at
   * all (plan §3), and a mechanism that only works for people who found a
   * configuration key is not the product. `"mode": "off"` is one line.
   *
   * **Read LENIENTLY** (S2 review, 2026-09-20): a bad field costs that field,
   * the fallback is `session`, each bad field names itself in `ignored`, and
   * doctor's Page writer line says so.
   */
  readonly pageWriter?: {
    readonly mode: PageWriterMode;
    /** What this file could not read inside the block, phrased for a person.
     *  Empty is absent. A REPORT, not a stance — doctor is what puts it in
     *  front of somebody. */
    readonly ignored?: readonly string[];
  };
  /**
   * THE HEADLESS NIGHTLY RUN (2026-09-29), read leniently like `pageWriter`:
   * `model` pins the model the run uses (`claude -p --model …`; absent, the
   * user's default), `timeoutMs` its watchdog (absent, `TUNABLES.NIGHT_RUN_MS`).
   * Whether the run is headless at all is the dreaming SETTING (`auto`), which
   * lives in the store, not here.
   */
  /**
   * HOW LONG CONVERSATION TEXT IS KEPT (Mike, 2026-10-13). Both optional:
   * `afterWriteUpDays` — days after a session was written up and ended
   * (default 3); `maxDays` — the ceiling, days after its last activity, owed
   * or not (default 14). Whichever comes first. Read leniently, like
   * `snapshots`: a bad field costs that field, falls back to its default, and
   * is named in `ignored`. `retentionClocks` turns it into what
   * `remember/owes.ts` reads.
   */
  readonly retention?: {
    readonly afterWriteUpDays?: number;
    readonly maxDays?: number;
    readonly ignored?: readonly string[];
  };
  readonly dreaming?: {
    readonly model?: string;
    readonly timeoutMs?: number;
    /** The run's turn ceiling; absent, `TUNABLES.NIGHT_MAX_TURNS`. */
    readonly maxTurns?: number;
    /** What this file could not read inside the block, phrased for a person. */
    readonly ignored?: readonly string[];
  };
  /**
   * DEVELOPER SWITCHES (2026-10-23), off by default and documented only in
   * docs/DEVELOPING.md. `nightTranscripts`: each night child's raw
   * `stream-json` output kept beside the store for a week
   * (`night-run.ts#nightDebugDir`). Read leniently and quietly: only `true`
   * switches one on; any other key or value is ignored, never refused, never
   * an old setting.
   */
  readonly debug?: { readonly nightTranscripts?: boolean };
  /**
   * NOTICING (2026-11-26, `claude-code/noticing.ts`): `enabled` turns the
   * Stop's counts-only line on or off (absent: `TUNABLES.NOTICING_ON`);
   * `bashPatterns` are the owner's extra regular expressions for a shell
   * command that READS (counted as pages), `bashOutgoing` for one that SENDS
   * (counted as posts), each tested against the whole command. Read
   * leniently: a bad field or a pattern that does not compile costs itself
   * and is named in `ignored`, never the configuration.
   */
  readonly noticing?: {
    readonly enabled?: boolean;
    readonly bashPatterns?: readonly string[];
    readonly bashOutgoing?: readonly string[];
    readonly ignored?: readonly string[];
  };
  /**
   * THE DAILY UPDATE CHECK (U1b, 2026-10-28): `"updateCheck": false` turns it
   * off — no request to registry.npmjs.org, and no update line in any wake
   * (`adapters/update-check.ts`). The durable switch /privacy names first,
   * because it reaches every process that reads this file (the worker under
   * Claude Code, Desktop's server, doctor in a terminal), where an environment
   * variable does not. Read leniently: only `false` means off; any other value
   * is ignored, never a reason to stand the configuration down.
   * ("off", "no", "0" and 0 are read as false too.)
   */
  readonly updateCheck?: false;
  /**
   * THE MORNING SHARE, as the host wants it (2026-11-13, an experiment,
   * lightly held; `CounterpartOptions.shares` / `sharesPerWeek`): `"shares":
   * "off"` and the night's reflection offers no share; `"sharesPerWeek": n`
   * caps the shares offered over the last 7 calendar days (0 is off). A product on hosted sets
   * them through `createApp`, which writes them here for the worker's night.
   * Read leniently and quietly: only `"off"`/`"on"` and a number of zero or
   * more are read; anything else is ignored. Absent: on, no cap.
   */
  readonly shares?: "on" | "off";
  readonly sharesPerWeek?: number;
  /**
   * "SAME AS" LINKS, as the host wants them (S2, 2026-12-20;
   * `CounterpartOptions.sameLinks`): `"sameLinks": "off"` and the night lays no
   * link and a relay none at birth. Hosted writes it here for the worker's night
   * (off unless `HOSTED_SAME_LINKS=1`). Read leniently: only `"off"`/`"on"`.
   * Absent: on.
   */
  readonly sameLinks?: "on" | "off";
  /**
   * PERSON CARDS OFF ON THIS HOST (2026-12-31; `StoreOptions.personCards`): `"personCards": "off"` and the store's
   * two card switches read as unset to everything this configuration opens, whatever the store holds. Hosted
   * writes it here for its worker; it has no person cards. Only `"off"` is read. Absent: the store decides.
   */
  readonly personCards?: "off";
  /**
   * SESSION ARMS (2026-11-30, `core/recall/arms.ts`): `"sessionArms": true`
   * opts this store into measured recall changes — each armed change runs its
   * old path in about half the sessions, and the `recall.decision` row says
   * which (`counterparts probe-oq4` reads by arm). Absent: every change runs
   * its shipped path and the rows carry nothing new. The owner's store only.
   * Read leniently and quietly: only `true` turns it on.
   */
  readonly sessionArms?: true;
  /**
   * THE LOOK-BACK AND THE STORY RESERVE (A, 2026-12-04; one experiment,
   * Étienne's proposal, ROADMAP's go): `"lookBack": true` and every few nights
   * the reflection is offered a few older moments that never reached the page
   * (`core/dream/look-back.ts`), and day's end is held to the page's room less
   * a small reserve for a story (`core/self/stories.ts#STORY_RESERVE`). The
   * owner's store only, turned on by the owner. Absent: neither — every night
   * exactly as before. Read leniently and quietly: only `true` turns it on.
   */
  readonly lookBack?: true;
  /**
   * THE WRITER TIER (P2, 2026-12-17; board #187, Mike's go #182): which model
   * writes this memory, as the install declares it — `"writer": {"tier":
   * "small"}` for a smaller, cheaper model (Haiku, a mini), and the write
   * tools on Claude Code and Codex carry a short writer's checklist after
   * their usual words (`mcp/writer-tier.ts`). Absent, or `"standard"`: every
   * word exactly as before. DECLARED, never sniffed from a model name: the
   * model is unknown when the tool list is served, and on hosted not known at
   * all; a Claude Code model id read at server start is a later refinement.
   * Read leniently and quietly: only `"small"` is kept; any other value,
   * a typo included, is the standard tier, never a reason to stand the
   * configuration down.
   */
  readonly writer?: { readonly tier: "small" };
  /**
   * TRANSCRIPT SEARCH (P8 lane S, 2026-12-06), read leniently and quietly.
   * `claudeCode: false` stops reading Claude Code's own transcripts (on by
   * default on the npm install; the plugin build never reads them,
   * `transcripts-switch.ts#PLUGIN_READS_HOST_TRANSCRIPTS`). `everywhere: true` lets a
   * search reach every folder that is on, not only the session's own: off by
   * default, because log text is verbatim and a work session should not be
   * handed another folder's words unasked (design note §3, N3). How long a
   * session stays searchable is not set here (lane S2, Mike 12-07): as long as
   * Claude Code keeps its transcript (its own `cleanupPeriodDays`).
   */
  readonly transcripts?: { readonly claudeCode?: boolean; readonly everywhere?: boolean };
  /**
   * SETTINGS THIS BUILD NO LONGER READS, phrased for a person — e.g.
   * `"credentialsFile" is no longer used …`. Present only when the file named
   * one. A REPORT, not a stance: the setting was ignored and nothing else
   * changed. Doctor prints it as a quiet note, never a warning — a key the
   * owner's configuration still carries from an older install is not a fault.
   */
  readonly retired?: readonly string[];
  /**
   * THE PERSON'S ZONE, an IANA name (`"America/Denver"`), when it should not
   * follow the computer — a server set to UTC (docs/time.md rule 2). Absent,
   * every local date follows the machine's current zone. Optional, and not
   * asked at install: install prints the zone it detected in one line.
   */
  readonly timeZone?: string;
  /**
   * A `timeZone` this machine does not know, as written. It is IGNORED — the
   * machine's zone is used — and doctor names it; a misspelt zone must not
   * stand anybody's memory down the way an unreadable setting does.
   */
  readonly timeZoneUnknown?: string;
  /** An instrument stands down. Fail direction: an unreadable config lands here. */
  readonly observer?: boolean;
  /** The identity core's name is the OWNER's; there is no default. */
  readonly identity?: { readonly name: string; readonly aliases?: readonly string[] };
}

export interface LoadedConfig {
  readonly config: AdapterConfig;
  readonly ok: boolean;
  readonly reason: "loaded" | "absent" | "unreadable";
  /**
   * The keys that made it unreadable, where the reader can name them (today:
   * `embedder.enabled`, `embedder.kind`). Absent when it cannot, or when
   * nothing was wrong. A reason that names its key is one a person can fix
   * without reading this file.
   */
  readonly unreadableKeys?: readonly string[];
}

/**
 * Read the host's configuration object. Never throws, and FAILS TOWARD STANDING
 * DOWN: anything unreadable resolves to observer, because "encode anyway" on a
 * configuration we could not read is how an instrument writes to a live store
 * (observer-mode G5, scar E7).
 */
export function loadConfig(raw: unknown): LoadedConfig {
  if (raw === undefined || raw === null) {
    return { config: {}, ok: true, reason: "absent" };
  }
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { config: { observer: true }, ok: false, reason: "unreadable" };
  }
  const rec = raw as Record<string, unknown>;
  const out: {
    dataDir?: string;
    injectionBudgetBytes?: number;
    executionCeilingMs?: number;
    socketLifetimeMs?: number;
    watchdogMs?: number;
    embedder?: { enabled: boolean; kind?: EmbedderKind };
    snapshots?: { dir?: string; keep?: number; mirror?: string; daily?: boolean; ignored?: string[] };
    pageWriter?: { mode: PageWriterMode; ignored?: string[] };
    dreaming?: { model?: string; timeoutMs?: number; maxTurns?: number; ignored?: string[] };
    retention?: { afterWriteUpDays?: number; maxDays?: number; ignored?: string[] };
    debug?: { nightTranscripts?: boolean };
    noticing?: { enabled?: boolean; bashPatterns?: string[]; bashOutgoing?: string[]; ignored?: string[] };
    updateCheck?: false;
    shares?: "on" | "off";
    sharesPerWeek?: number;
    sameLinks?: "on" | "off";
    personCards?: "off";
    sessionArms?: true;
    lookBack?: true;
    writer?: { tier: "small" };
    transcripts?: { claudeCode?: boolean; everywhere?: boolean };
    retired?: string[];
    timeZone?: string;
    timeZoneUnknown?: string;
    observer?: boolean;
    identity?: { name: string; aliases?: readonly string[] };
  } = {};
  let unreadable = false;
  const badKeys: string[] = [];
  // The settings the keyless build dropped (2026-09-24). Each is IGNORED and
  // named — never a reason to stand the configuration down, because the owner's
  // own live configuration carries `credentialsFile` from the install that
  // wrote it, and an old key must not cost anybody their memory.
  const retired: string[] = [];

  const num = (key: string): number | undefined => {
    const value = rec[key];
    if (value === undefined) return undefined;
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
      unreadable = true;
      return undefined;
    }
    return value;
  };

  // A blank one names no folder: as if left out, the way a blank environment
  // variable is read. It used to put a store in whatever folder a hook ran in.
  if (typeof rec["dataDir"] === "string") {
    if (rec["dataDir"].trim().length > 0) out.dataDir = rec["dataDir"];
  }
  else if (rec["dataDir"] !== undefined) unreadable = true;

  if (rec["credentialsFile"] !== undefined) {
    const named = typeof rec["credentialsFile"] === "string" ? ` (${rec["credentialsFile"]})` : "";
    retired.push(
      `"credentialsFile" is no longer used — Counterparts reads no API keys; the file it names${named} can be deleted`,
    );
  }
  if (rec["models"] !== undefined) {
    retired.push(`"models" is no longer used — there is no model seat to configure; it was ignored`);
  }
  if (rec["crashWriteUp"] !== undefined && rec["crashWriteUp"] !== "next-session") {
    retired.push(
      `"crashWriteUp" is no longer used — a session that ended before it was written up is always written up by the next session in its project`,
    );
  }
  // The Stop ask's switch (B1, 2026-09-23), retired the next day when the ask
  // moved to the host's non-error route (`bin/hook.ts#HOST_STOP`). Any value —
  // the owner's own configuration says `"stderr"` — is read, ignored and named.
  if (rec["stopAskShape"] !== undefined) {
    retired.push(`"stopAskShape" is no longer used — the end-of-session ask has one shape now, shown as hook feedback`);
  }

  const injection = num("injectionBudgetBytes");
  if (injection !== undefined) out.injectionBudgetBytes = injection;
  const exec = num("executionCeilingMs");
  if (exec !== undefined) out.executionCeilingMs = exec;
  const socket = num("socketLifetimeMs");
  if (socket !== undefined) out.socketLifetimeMs = socket;
  const watchdog = num("watchdogMs");
  if (watchdog !== undefined) out.watchdogMs = watchdog;

  // THE YOURS/GUEST SPLIT, removed 2026-10-21 (Mike: "for 1, i agree, lets
  // remove it"). Every install wrote `owner: true`; it is read, ignored and
  // named for one release, then the note goes too. Any value, junk included:
  // it decides nothing now, so it can stand nothing down.
  if (rec["owner"] !== undefined) {
    retired.push(`"owner" is no longer used — every session is answered the same way now; it was ignored`);
  }
  if (rec["observer"] !== undefined) {
    if (typeof rec["observer"] !== "boolean") unreadable = true;
    else out.observer = rec["observer"];
  }
  // Read LENIENTLY, unlike the stance keys above: a zone that is not one is
  // ignored and named, never a reason to stand the configuration down.
  if (rec["timeZone"] !== undefined) {
    if (isZone(rec["timeZone"])) out.timeZone = rec["timeZone"];
    else out.timeZoneUnknown = String(rec["timeZone"]).slice(0, 64);
  }
  const embedder = rec["embedder"];
  if (embedder !== undefined) {
    // The egress knob is read STRICTLY. A misspelled or half-written `embedder`
    // block must not resolve to "on" by accident, and the unreadable rule below
    // sends the whole configuration to observer rather than guessing.
    // `kind` is read INSIDE the object check (re-review MINOR A): `"embedder":
    // null` reached `e["kind"]` first and threw, which stood a hook down with a
    // TypeError and crashed doctor. Now it is what every other malformed block
    // is — unreadable, the whole configuration to observer, the key named.
    const e = (typeof embedder === "object" && embedder !== null && !Array.isArray(embedder)
      ? embedder
      : {}) as Record<string, unknown>;
    // `"voyage"` NAMED THE REMOVED SEAT (2026-09-24): read as the local table,
    // and said so, rather than standing the configuration down over a choice
    // this build no longer offers.
    const voyage = e["kind"] === "voyage";
    if (voyage) {
      retired.push(`"embedder.kind" "voyage" is no longer available — recall by meaning uses the local table, where nothing leaves this machine`);
    }
    const kind = voyage ? "static" : e["kind"];
    const kindOk = kind === undefined || (typeof kind === "string" && (EMBEDDER_KINDS as readonly string[]).includes(kind));
    if (typeof embedder !== "object" || embedder === null || Array.isArray(embedder)) {
      unreadable = true;
      badKeys.push("embedder");
    } else if (typeof e["enabled"] !== "boolean") {
      unreadable = true;
      badKeys.push("embedder.enabled");
    } else if (e["enabled"] === false) {
      // OFF MEANS OFF, WHATEVER `kind` SAYS (review of #190, MINOR 5). A typo in
      // a knob that is switched off must not stand every memory down: `kind`
      // chooses an embedder, and with none running there is nothing for it to
      // choose. A valid kind is kept; an invalid one is dropped.
      out.embedder = { enabled: false, ...(kind !== undefined && kindOk ? { kind: kind as EmbedderKind } : {}) };
    } else if (!kindOk) {
      // On, and naming no embedder this build knows: unreadable, never a
      // default.
      unreadable = true;
      badKeys.push("embedder.kind");
    } else {
      out.embedder = { enabled: e["enabled"], ...(kind === undefined ? {} : { kind: kind as EmbedderKind }) };
    }
  }
  // `parallel` — the parallel run's knob — was removed 2026-10-12 (the run
  // ended 2026-09-21). A configuration that still carries it, in any shape, is
  // read as if it did not: never refused, never observer, nothing said. It
  // switched on a stand-down only the run used, so ignoring it changes nothing.
  // THE SECOND LENIENT BLOCK, and it became one under review (S2, 2026-09-20).
  //
  // It was written strict, beside the egress knob, on the argument that `host`
  // STARTS A PROCESS and a half-written block must not resolve to it. The
  // adversarial review took that argument apart on its own terms: `mode` is
  // matched against an exact-string allowlist, so a typo cannot resolve to
  // `host` under a lenient reading either — it can only resolve to the
  // fallback. Strictness bought no protection against the stated risk and cost
  // the owner his memory for one misspelling in an OPTIONAL block:
  // `{"mode": "sesion"}` stood the whole configuration down to observer,
  // `dataDir` went with it, and every session in that directory silently
  // stopped remembering with one doctor line about the file as a whole.
  // That is precisely the failure the F2 ruling moved `snapshots` out of
  // strictness to avoid.
  //
  // So it falls back, to `session`. Each bad field names itself in `ignored`,
  // and doctor's Page writer line prints it. Nothing in here ever sets
  // `unreadable`.
  const pageWriter = rec["pageWriter"];
  if (pageWriter !== undefined) {
    out.pageWriter = readPageWriter(pageWriter);
    // THREE KEYS FROM THE REMOVED HOST MODE, each read as an OLD SETTING —
    // ignored and named, never a reason to refuse the file. `command` went on
    // 2026-09-24 (a "runs a command named by config" finding); `mode: "host"`
    // and `timeoutMs`, its child's watchdog, went with the mode on 2026-09-29.
    const w = pageWriter as Record<string, unknown> | null;
    if (typeof w === "object" && w !== null && !Array.isArray(w)) {
      if (w["command"] !== undefined) {
        retired.push(`"pageWriter.command" is no longer used — day's end runs inside the nightly run`);
      }
      if (w["mode"] === "host") {
        retired.push(`"pageWriter.mode" "host" is no longer used — day's end runs inside the nightly run (mode session)`);
      }
      if (w["timeoutMs"] !== undefined) {
        retired.push(`"pageWriter.timeoutMs" is no longer used — the nightly run's watchdog is "dreaming.timeoutMs"`);
      }
    }
  }
  // THE THIRD LENIENT BLOCK (2026-09-29): the headless nightly run's model pin
  // and watchdog. A bad field costs that field and is named; nothing here
  // ever sets `unreadable`.
  const dreaming = rec["dreaming"];
  if (dreaming !== undefined) {
    out.dreaming = readDreaming(dreaming);
  }
  // THE FIRST LENIENT BLOCK. See the `snapshots` knob above for why: a backup
  // preference that could not be read must cost the backup preference and
  // nothing else. Nothing in here ever sets `unreadable`.
  const snapshots = rec["snapshots"];
  if (snapshots !== undefined) {
    out.snapshots = readSnapshots(snapshots);
  }
  // THE FOURTH LENIENT BLOCK (2026-10-13): how long conversation text is kept.
  const retention = rec["retention"];
  if (retention !== undefined) {
    out.retention = readRetention(retention);
  }
  // THE DEVELOPER BLOCK (2026-10-23): quiet as well as lenient — a switch
  // only a developer sets, so nothing in it is reported, refused or retired.
  const debug = rec["debug"];
  if (typeof debug === "object" && debug !== null && !Array.isArray(debug)) {
    out.debug = (debug as Record<string, unknown>)["nightTranscripts"] === true ? { nightTranscripts: true } : {};
  }
  // NOTICING (2026-11-26): lenient, like `dreaming`. Nothing here ever sets
  // `unreadable`.
  const noticing = rec["noticing"];
  if (noticing !== undefined) out.noticing = readNoticing(noticing);
  // THE UPDATE CHECK'S SWITCH (U1b): lenient. `false`, `0`, and the words
  // `COUNTERPARTS_UPDATE_CHECK` takes ("off", "false", "0", "no", "disable",
  // "disabled") all mean off; anything else is ignored, never refused.
  const updateCheck = rec["updateCheck"];
  if (
    updateCheck === false ||
    updateCheck === 0 ||
    (typeof updateCheck === "string" && ["off", "false", "0", "no", "disable", "disabled"].includes(updateCheck.trim().toLowerCase()))
  ) {
    out.updateCheck = false;
  }
  // THE MORNING SHARE (2026-11-13): lenient and quiet, like the update check.
  const shares = rec["shares"];
  if (shares === "off" || shares === "on") out.shares = shares;
  const sameLinks = rec["sameLinks"];
  if (sameLinks === "off" || sameLinks === "on") out.sameLinks = sameLinks;
  if (rec["personCards"] === "off") out.personCards = "off";
  const sharesPerWeek = rec["sharesPerWeek"];
  if (typeof sharesPerWeek === "number" && Number.isFinite(sharesPerWeek) && sharesPerWeek >= 0) out.sharesPerWeek = Math.floor(sharesPerWeek);
  // SESSION ARMS (2026-11-30): lenient and quiet; only `true` opts in.
  if (rec["sessionArms"] === true) out.sessionArms = true;
  // THE LOOK-BACK (A, 2026-12-04): lenient and quiet; only `true` opts in.
  if (rec["lookBack"] === true) out.lookBack = true;
  // THE WRITER TIER (P2): lenient and quiet; only "small" (any case, spaces trimmed) is kept.
  if (readWriterTier(rec["writer"]) === "small") out.writer = { tier: "small" };
  // TRANSCRIPT SEARCH (P8 lane S): lenient and quiet; a field of another type is not read.
  const transcripts = rec["transcripts"];
  if (transcripts !== null && typeof transcripts === "object" && !Array.isArray(transcripts)) {
    const t = transcripts as Record<string, unknown>;
    const read: { claudeCode?: boolean; everywhere?: boolean } = {};
    if (typeof t["claudeCode"] === "boolean") read.claudeCode = t["claudeCode"];
    if (typeof t["everywhere"] === "boolean") read.everywhere = t["everywhere"];
    out.transcripts = read;
  }
  const identity = rec["identity"];
  if (identity !== undefined) {
    const i = identity as Record<string, unknown>;
    if (typeof i?.["name"] === "string" && i["name"].trim().length > 0) {
      const aliases = i["aliases"];
      out.identity = {
        name: i["name"],
        ...(Array.isArray(aliases)
          ? { aliases: aliases.filter((a): a is string => typeof a === "string") }
          : {}),
      };
    } else {
      unreadable = true;
    }
  }

  if (unreadable) {
    // Everything we did read is discarded along with the stance: a partially
    // understood configuration is not a configuration.
    return {
      config: { observer: true },
      ok: false,
      reason: "unreadable",
      ...(badKeys.length === 0 ? {} : { unreadableKeys: badKeys }),
    };
  }
  // A longer line cap than the lenient blocks': these phrases are this file's
  // own words plus, at most, the one path the owner wrote.
  if (retired.length > 0) out.retired = tidy(retired, RETIRED_LINE_CHARS);
  return { config: out, ok: true, reason: "loaded" };
}

/**
 * WHERE A NIGHT CHILD'S RAW OUTPUT IS KEPT when a developer asks for it
 * (`debug.nightTranscripts`, 2026-10-23): `<base>/debug/<date>/<child>-<run>.jsonl`,
 * beside the store rather than in it, so a snapshot (which copies the store's
 * own backup set) never carries it. Only in the layout `install` creates —
 * the store is `<base>/store` AND the configuration sits in that same `<base>` —
 * so uninstall, which reads the configuration's directory, always finds it,
 * and nothing is written or pruned in a parent nobody chose. Null otherwise.
 * Dev only: these files hold the night's words (the memories it read, what it
 * wrote), which nothing else keeps.
 */
export const NIGHT_DEBUG_DIR = "debug";
/** The only names the switch writes, and so the only ones anything deletes. */
export const NIGHT_TRANSCRIPT_NAME = /^(writer|dream|reflection|tags)-nrn_[A-Za-z0-9_-]+\.jsonl$/;

export function nightDebugDir(dataDir: string | undefined, configPath: string | undefined): string | null {
  if (dataDir === undefined || dataDir.trim().length === 0 || !isAbsolute(dataDir)) return null;
  if (configPath === undefined || configPath.trim().length === 0 || !isAbsolute(configPath)) return null;
  const store = resolve(dataDir);
  if (basename(store) !== DEFAULT_STORE_SUBDIR || dirname(store) !== dirname(resolve(configPath))) return null;
  return join(dirname(store), NIGHT_DEBUG_DIR);
}

/**
 * Is `path` a debug folder holding only what the switch writes — a real
 * directory (not a link) of date folders, each of only regular files with its
 * names? What uninstall may take as ours; anything else in it makes it the
 * owner's. Never throws (an unreadable folder is not ours).
 */
export function onlyNightTranscripts(path: string): boolean {
  try {
    if (!lstatSync(path).isDirectory()) return false;
    for (const day of readdirSync(path, { withFileTypes: true })) {
      if (!day.isDirectory() || !/^\d{4}-\d{2}-\d{2}$/.test(day.name)) return false;
      for (const f of readdirSync(join(path, day.name), { withFileTypes: true })) {
        if (!f.isFile() || !NIGHT_TRANSCRIPT_NAME.test(f.name)) return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * THE FALLBACK MODE: what a block this could not read resolves to. "Fall back
 * to the safe thing" and "fall back to the default" happen to be the same value
 * today; they are written as one constant so they stay the same value if the
 * default moves.
 */
export const PAGE_WRITER_FALLBACK_MODE: PageWriterMode = "session";

/**
 * The `pageWriter` block, read leniently — every rejection names the field,
 * what was in it, and what is being used instead. The removed host mode's keys
 * (`mode: "host"`, `timeoutMs`, `command`) are named by `loadConfig` among the
 * old settings instead, and not twice.
 */
function readPageWriter(raw: unknown): {
  mode: PageWriterMode;
  ignored?: string[];
} {
  const raws: string[] = [];
  const out: { mode: PageWriterMode } = {
    mode: PAGE_WRITER_FALLBACK_MODE,
  };
  const done = (): typeof out & { ignored?: string[] } =>
    raws.length === 0 ? out : { ...out, ignored: tidy(raws) };
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    raws.push(`"pageWriter" was not an object; using mode ${PAGE_WRITER_FALLBACK_MODE}`);
    return done();
  }
  const w = raw as Record<string, unknown>;
  const mode = w["mode"];
  if (typeof mode === "string" && (PAGE_WRITER_MODES as readonly string[]).includes(mode)) {
    out.mode = mode as PageWriterMode;
  } else if (mode !== undefined && mode !== "host") {
    raws.push(
      `"pageWriter.mode" was ${JSON.stringify(mode)}, which is not ${PAGE_WRITER_MODES.join(", ")}; using ${PAGE_WRITER_FALLBACK_MODE}`,
    );
  }
  // A key nobody here knows is named rather than passed over: a person who
  // typed `"modes"` gets told so instead of watching the block do nothing.
  // (`command` and `timeoutMs` are named by `loadConfig`, among the old settings.)
  for (const key of Object.keys(w)) {
    if (key !== "mode" && key !== "command" && key !== "timeoutMs") {
      raws.push(`"pageWriter.${key}" is not a setting this reads; it was ignored`);
    }
  }
  return done();
}

/**
 * The `dreaming` block, read leniently. A model name is one token that does
 * not start with a dash — it goes on a command line (`--model <name>`), and a
 * value that looked like a flag would be read as one.
 */
function readDreaming(raw: unknown): { model?: string; timeoutMs?: number; maxTurns?: number; ignored?: string[] } {
  const raws: string[] = [];
  const out: { model?: string; timeoutMs?: number; maxTurns?: number } = {};
  const done = (): typeof out & { ignored?: string[] } => (raws.length === 0 ? out : { ...out, ignored: tidy(raws) });
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    raws.push(`"dreaming" was not an object; it was ignored`);
    return done();
  }
  const d = raw as Record<string, unknown>;
  const model = d["model"];
  if (typeof model === "string" && /^[A-Za-z0-9][A-Za-z0-9._:[\]/-]*$/.test(model.trim())) {
    out.model = model.trim();
  } else if (model !== undefined) {
    raws.push(`"dreaming.model" was ${JSON.stringify(model)}, which is not a model name; the default model is used`);
  }
  const timeoutMs = d["timeoutMs"];
  if (typeof timeoutMs === "number" && Number.isFinite(timeoutMs) && timeoutMs > 0) {
    out.timeoutMs = timeoutMs;
  } else if (timeoutMs !== undefined) {
    raws.push(`"dreaming.timeoutMs" was ${JSON.stringify(timeoutMs)}; using the default watchdog`);
  }
  const maxTurns = d["maxTurns"];
  if (typeof maxTurns === "number" && Number.isInteger(maxTurns) && maxTurns > 0) {
    out.maxTurns = maxTurns;
  } else if (maxTurns !== undefined) {
    raws.push(`"dreaming.maxTurns" was ${JSON.stringify(maxTurns)}; using the default`);
  }
  for (const key of Object.keys(d)) {
    if (key !== "model" && key !== "timeoutMs" && key !== "maxTurns") raws.push(`"dreaming.${key}" is not a setting this reads; it was ignored`);
  }
  return done();
}

/**
 * The `noticing` block, read leniently (`AdapterConfig.noticing`). A pattern
 * must be a string that compiles as a regular expression; any other is left
 * out and named.
 */
function readNoticing(raw: unknown): { enabled?: boolean; bashPatterns?: string[]; bashOutgoing?: string[]; ignored?: string[] } {
  const raws: string[] = [];
  const out: { enabled?: boolean; bashPatterns?: string[]; bashOutgoing?: string[] } = {};
  const done = (): typeof out & { ignored?: string[] } => (raws.length === 0 ? out : { ...out, ignored: tidy(raws) });
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    raws.push(`"noticing" was not an object; it was ignored`);
    return done();
  }
  const n = raw as Record<string, unknown>;
  const enabled = n["enabled"];
  if (typeof enabled === "boolean") out.enabled = enabled;
  else if (enabled !== undefined) raws.push(`"noticing.enabled" was ${JSON.stringify(enabled)}; using the default`);
  for (const key of ["bashPatterns", "bashOutgoing"] as const) {
    const list = n[key];
    if (list === undefined) continue;
    if (!Array.isArray(list)) {
      raws.push(`"noticing.${key}" was not a list; it was ignored`);
      continue;
    }
    const kept: string[] = [];
    for (const p of list as unknown[]) {
      let ok = typeof p === "string" && p.length > 0;
      if (ok) {
        try {
          new RegExp(p as string);
        } catch {
          ok = false;
        }
      }
      if (ok) kept.push(p as string);
      else raws.push(`a "noticing.${key}" entry was ${JSON.stringify(p)}, which is not a pattern; it was ignored`);
    }
    out[key] = kept;
  }
  for (const key of Object.keys(n)) {
    if (key !== "enabled" && key !== "bashPatterns" && key !== "bashOutgoing") raws.push(`"noticing.${key}" is not a setting this reads; it was ignored`);
  }
  return done();
}

/**
 * The `retention` block, read leniently. Whole days, at least one: a value
 * that is not one is named and its default used, so a typo never means
 * "delete today" and never means "keep forever".
 */
function readRetention(raw: unknown): { afterWriteUpDays?: number; maxDays?: number; ignored?: string[] } {
  const raws: string[] = [];
  const out: { afterWriteUpDays?: number; maxDays?: number } = {};
  const done = (): typeof out & { ignored?: string[] } => (raws.length === 0 ? out : { ...out, ignored: tidy(raws) });
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    raws.push(`"retention" was not an object; the defaults are used`);
    return done();
  }
  const r = raw as Record<string, unknown>;
  const defaults = retentionDefaults();
  for (const key of ["afterWriteUpDays", "maxDays"] as const) {
    const value = r[key];
    if (value === undefined) continue;
    if (typeof value === "number" && Number.isInteger(value) && value > 0) out[key] = value;
    else raws.push(`"retention.${key}" was ${JSON.stringify(value)}; using ${String(defaults[key])}`);
  }
  for (const key of Object.keys(r)) {
    if (key !== "afterWriteUpDays" && key !== "maxDays") raws.push(`"retention.${key}" is not a setting this reads; it was ignored`);
  }
  return done();
}

const DAY_MS = 86_400_000;

/** The two retention defaults, in days — `remember/tunables.ts`'s, never retyped. */
export function retentionDefaults(): { afterWriteUpDays: number; maxDays: number } {
  return {
    afterWriteUpDays: Math.round(REMEMBER_TUNABLES.RETENTION_MS / DAY_MS),
    maxDays: Math.round(REMEMBER_TUNABLES.RETENTION_MAX_MS / DAY_MS),
  };
}

/**
 * THE TWO CLOCKS THIS CONFIGURATION SETS, in days and in the milliseconds
 * `remember/owes.ts#RetentionSources` reads. Absent fields are the defaults.
 */
export function retentionClocks(config: AdapterConfig): {
  afterWriteUpDays: number;
  maxDays: number;
  retentionMs: number;
  maxMs: number;
} {
  const d = retentionDefaults();
  const afterWriteUpDays = config.retention?.afterWriteUpDays ?? d.afterWriteUpDays;
  const maxDays = config.retention?.maxDays ?? d.maxDays;
  return { afterWriteUpDays, maxDays, retentionMs: afterWriteUpDays * DAY_MS, maxMs: maxDays * DAY_MS };
}

/**
 * The `snapshots` block, read leniently — the FIRST place in this file that
 * never stands the configuration down.
 *
 * Every rejection here names the field, what was in it, and what is being used
 * instead, because "ignored silently" is the failure mode this block was moved
 * out of strictness to avoid. `adapters/snapshots.ts#keepOf` owns the numeric
 * fallback and is not restated; the two paths fall back to "no configured path",
 * which means the default location beside the store.
 */
/** How much of one ignored line, and how many lines, ever leave this function. */
const IGNORED_LINE_CHARS = 120;
const IGNORED_LINES = 8;
/** The cap for a `retired` line (see `loadConfig`). */
const RETIRED_LINE_CHARS = 240;

/**
 * The `ignored` phrases, made safe to print.
 *
 * They are built from the owner's own configuration file, and they end up on a
 * doctor line in his terminal. A key carrying ANSI escapes was measured reaching
 * that terminal raw, and a 200,000-character value made a 200,000-character line
 * (second F2 review, MINOR-d). Control characters go, each line is capped, and
 * the list is capped — sanitized HERE, at the one place the phrases are made,
 * rather than at each of the surfaces that print them.
 */
function tidy(lines: readonly string[], lineChars: number = IGNORED_LINE_CHARS): string[] {
  const clean = lines.map((line) => {
    const stripped = line.replace(/[\u0000-\u001f\u007f]/g, "");
    return stripped.length > lineChars ? `${stripped.slice(0, lineChars - 1)}…` : stripped;
  });
  if (clean.length <= IGNORED_LINES) return clean;
  return [
    ...clean.slice(0, IGNORED_LINES),
    `and ${String(clean.length - IGNORED_LINES)} more`,
  ];
}

function readSnapshots(raw: unknown): {
  dir?: string;
  keep?: number;
  mirror?: string;
  ignored?: string[];
} {
  const raws: string[] = [];
  const ignored = (line: string): void => {
    raws.push(line);
  };
  const out: { dir?: string; keep?: number; mirror?: string; daily?: boolean; ignored?: string[] } = {};
  const done = (): typeof out =>
    raws.length === 0 ? out : { ...out, ignored: tidy(raws) };
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    ignored('"snapshots" was not an object; the whole block was ignored');
    return done();
  }
  const sn = raw as Record<string, unknown>;
  const known = new Set(["dir", "keep", "mirror", "daily"]);
  for (const key of Object.keys(sn)) {
    // An unknown sub-key is REPORTED rather than dropped in silence: a typo'd
    // `"mirrors"` that quietly did nothing is how somebody believes they have a
    // second copy and does not.
    if (!known.has(key)) ignored(`"snapshots.${key}" is not a setting this reads`);
  }
  for (const key of ["dir", "mirror"] as const) {
    const value = sn[key];
    if (value === undefined) continue;
    if (typeof value !== "string") {
      ignored(`"snapshots.${key}" was not a path; using the default location`);
      continue;
    }
    if (value.trim().length === 0) {
      // Blank meaning "the default" was measured as a surprise: somebody who
      // blanks the value to switch snapshots OFF gets the default location.
      ignored(`"snapshots.${key}" was blank; using the default location`);
      continue;
    }
    if (!isAbsolute(value)) {
      // A relative path resolves against the WORKER's current directory, which
      // is whatever directory the host session happened to be in — copies would
      // scatter one per project and rotation would run inside each.
      ignored(`"snapshots.${key}" must be an absolute path; using the default location`);
      continue;
    }
    out[key] = value;
  }
  const keep = sn["keep"];
  if (keep !== undefined) {
    if (typeof keep !== "number" || !Number.isInteger(keep) || keep <= 0) {
      ignored(
        `"snapshots.keep" was ${JSON.stringify(keep)}; using ${String(SNAPSHOT_DEFAULT_KEEP)}`,
      );
    } else {
      out.keep = keep;
    }
  }
  const daily = sn["daily"];
  if (daily !== undefined) {
    if (typeof daily !== "boolean") ignored(`"snapshots.daily" was ${JSON.stringify(daily)}; taking the daily copy`);
    else out.daily = daily;
  }
  return done();
}

/**
 * WHICH MODE THE NIGHTLY PAGE WRITER RUNS IN — the one place the default lives.
 *
 * Absent ⇒ `session`: the fallback that needs no background process, so a store
 * a stranger installed grows a page without them configuring anything. An
 * observer is `off` whatever the file says, for the reason every stance check
 * in this package gives: an instrument does not set writers going against a
 * store it may not write.
 */
export function pageWriterMode(config: AdapterConfig): PageWriterMode {
  if (config.observer === true) return "off";
  return config.pageWriter?.mode ?? "session";
}

/** The configuration's morning-share setting (2026-11-13), as `Counterpart.open` and `openServer` take it: only what the file set. */
export function shareOptions(config: AdapterConfig): { shares?: "on" | "off"; sharesPerWeek?: number } {
  return {
    ...(config.shares === undefined ? {} : { shares: config.shares }),
    ...(config.sharesPerWeek === undefined ? {} : { sharesPerWeek: config.sharesPerWeek }),
  };
}

/** The configuration's "same as" links setting (S2), as `Counterpart.open` and `openServer` take it: only what the file set. */
export function sameLinksOption(config: AdapterConfig): { sameLinks?: "on" | "off" } {
  return config.sameLinks === undefined ? {} : { sameLinks: config.sameLinks };
}

/** The configuration's "person cards off on this host", as `Counterpart.open` and `openServer` take it: only what the file set. */
export function personCardsOption(config: AdapterConfig): { personCards?: "off" } {
  return config.personCards === "off" ? { personCards: "off" } : {};
}

/** The configuration's look-back (A, 2026-12-04), as `Counterpart.open` and `openServer` take it: only what the file set. */
export function lookBackOption(config: AdapterConfig): { lookBack?: true } {
  return config.lookBack === true ? { lookBack: true } : {};
}

/** The writer tiers an install may declare (P2): `standard` is today's words; `small` adds the checklist. */
export const WRITER_TIERS = ["standard", "small"] as const;
export type WriterTier = (typeof WRITER_TIERS)[number];

/**
 * A `writer` block's tier, read leniently (P2): `{"tier": "small"}` is small;
 * absent, `"standard"`, an unknown word, another type or a block that is not
 * an object is standard. Never throws.
 */
export function readWriterTier(block: unknown): WriterTier {
  if (block === null || typeof block !== "object" || Array.isArray(block)) return "standard";
  const tier = (block as Record<string, unknown>)["tier"];
  return typeof tier === "string" && tier.trim().toLowerCase() === "small" ? "small" : "standard";
}

/** The configuration's writer tier (P2), as `openServer` takes it: only what the file set. */
export function writerTierOption(config: AdapterConfig): { writerTier?: "small" } {
  return config.writer?.tier === "small" ? { writerTier: "small" } : {};
}

/**
 * The capability report — one row per host-dependent limit, each saying whether
 * the host actually reported it. This is the "surfaced as a checkable value"
 * half of §4 G4; the "exceeding one is an event" half lives at the call sites.
 */
export function capabilities(config: AdapterConfig): CapabilityReport[] {
  return [
    {
      name: "injectionBudgetBytes",
      // A defaulted ceiling is a value with no report behind it (§2.4).
      reported: config.injectionBudgetBytes !== undefined && config.injectionBudgetDefaulted !== true,
      value: config.injectionBudgetBytes ?? null,
      why: "The host's injection cliff. v1 hardcoded 90% of one host's, as though it were physiology.",
    },
    {
      name: "executionCeilingMs",
      reported: config.executionCeilingMs !== undefined,
      value: config.executionCeilingMs ?? null,
      why: "How long a foreground hook may run before the host gives up on it.",
    },
    {
      name: "socketLifetimeMs",
      reported: config.socketLifetimeMs !== undefined,
      value: config.socketLifetimeMs ?? null,
      why: "Why long calls stream (scar E3, rescoped to the adapter that owns the host).",
    },
  ];
}

/** Where an effective embedder block came from (`resolveEmbedder`). */
export type EmbedderSource =
  /** The configuration names one — on or off, either kind. Used as written. */
  | "explicit"
  /** No block: the local table, switched on. */
  | "default-static"
  /** No block, and the configuration is an observer's: nothing is assumed. */
  | "absent-observer";

/** The local table, switched on — the block an absent one reads as. */
export const DEFAULT_EMBEDDER: { readonly enabled: true; readonly kind: "static" } = {
  enabled: true,
  kind: "static",
};

/**
 * THE RUNTIME DEFAULT FOR AN ABSENT `embedder` BLOCK (roadmap C3, coordinator's
 * ruling 2026-09-23).
 *
 * Absent used to mean OFF, for a privacy reason: the only embedder was a paid
 * third party. The local table has no egress, so that reason is gone — and a
 * configuration written before C3 has no block at all. So:
 *
 *   - **A block the file writes is used exactly as written** (`explicit`),
 *     `{ "enabled": false }` included — that is how somebody says no.
 *   - **No block** → `{ enabled: true, kind: "static" }`.
 *   - **An observer** gets nothing assumed — it opens no embedder anyway, and
 *     an unreadable configuration resolves to one.
 *
 * (Until 2026-09-24 a saved Voyage key kept an absent block off; there are no
 * keys any more, so there is no such exception.) `loadConfig` stays strict and
 * pure; every entry point applies this after it.
 */
export function resolveEmbedder(
  config: AdapterConfig,
): { block: { enabled: boolean; kind?: EmbedderKind } | undefined; source: EmbedderSource } {
  if (config.embedder !== undefined) return { block: config.embedder, source: "explicit" };
  if (config.observer === true) return { block: undefined, source: "absent-observer" };
  return { block: { ...DEFAULT_EMBEDDER }, source: "default-static" };
}

/** The configuration with its effective embedder block — `resolveEmbedder`,
 *  applied. What each entry point hands on after reading its configuration. */
export function withEmbedderDefault(config: AdapterConfig): AdapterConfig {
  const { block, source } = resolveEmbedder(config);
  return source === "explicit" || block === undefined ? config : { ...config, embedder: block };
}

/**
 * CLAUDE CODE'S WAKE CEILING WHEN ITS CONFIGURATION NAMES NONE (2026-10-12).
 *
 * Scar §2.18 keeps the CORE free of a ceiling: the renderer still refuses an
 * undefined one. But this file is the Claude Code adapter's, and 9,000 bytes is
 * that host's number, measured — the one the interactive install has always
 * written and the self page's room is sized against (`PAGE_HOST_BUDGET_BYTES`).
 * The plugin's first run and every scripted install wrote no key until 0.3.20,
 * so their stores never had a wake composed at all: every session woke on the
 * bootstrap line. So the hooks, the worker, the night run and the console fill
 * an absent key with this, at load, and say so (`injectionBudgetDefaulted`;
 * doctor's Config line, `capabilities()` still `reported: false`). Nothing is
 * written back to the file. A key in the file always wins. Claude Desktop's MCP
 * server does NOT apply it: that host has no measured ceiling. But the worker
 * its `wake` starts is this adapter's runner, which does, so a keyless store a
 * Desktop chat wakes from is rendered at 9,000 too (well inside a tool result's
 * `TOOL_RESULT_CHARS`); Desktop's install writes the same file by default.
 */
export const CLAUDE_CODE_BUDGET_BYTES = PAGE_HOST_BUDGET_BYTES;

export function withBudgetDefault(config: AdapterConfig): AdapterConfig {
  if (config.injectionBudgetBytes !== undefined) return config;
  return { ...config, injectionBudgetBytes: CLAUDE_CODE_BUDGET_BYTES, injectionBudgetDefaulted: true };
}

/**
 * `timeZone` from the host configuration at `path` (docs/time.md, 2026-09-25):
 * the zone the hooks and the MCP server date the person's days in. Absent,
 * unreadable or unset: undefined, and the caller follows the machine's zone.
 * Never throws — a reader that cannot find the zone shows the machine's day,
 * which is what doctor's line names when they differ.
 */
export function zoneOfConfig(path: string): string | undefined {
  if (!existsSync(path)) return undefined;
  try {
    return loadConfig(JSON.parse(readFileSync(path, "utf8"))).config.timeZone;
  } catch {
    return undefined;
  }
}

/**
 * `timeZone` from the host configuration BESIDE a store (`<dir>/../claude-code.json`,
 * the file `install` writes), for a reader handed only the store's directory —
 * the console's commands and the dashboard (moved here from `cli/commands.ts`
 * on 2026-10-09, so the dashboard reads the zone the hooks use without
 * importing the console).
 */
export function zoneBeside(dir: string): string | undefined {
  return zoneOfConfig(join(dir, "..", "claude-code.json"));
}
