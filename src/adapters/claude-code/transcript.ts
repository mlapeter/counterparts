/**
 * Reading this host's transcript file — pure host trivia (CONTRACT §5 G9), and
 * the one place that knows what a Claude Code transcript line looks like.
 *
 * Two rules from the spec govern what comes out of here, and both are decided at
 * THIS line rather than downstream:
 *
 *   **§2 G10 — conversational text only.** Tool output, file contents and images
 *   never enter capture. That is a DECLARED blind spot, not an oversight, so a
 *   block this reader cannot classify as conversation is tagged with what it
 *   actually is (`tool`, `file`, `image`) and `remember/`'s `enters()` drops it.
 *   **§2 G11 — injected context is kept in capture and excluded from pacing.**
 *   Host-injected material is user-role but is not the user speaking, so it is
 *   tagged `injected` rather than discarded: `enters()` keeps it, `substanceOf`
 *   does not count it. EXCEPT the host's own lines (2026-10-12, `hostRecord`):
 *   a compaction summary and every `isMeta` line but a peer's message enter
 *   no turn at all.
 *
 * And three more this host's shapes force:
 *
 *   **G8 — foreign injection never enters.** While v2 runs beside v1, v1's own
 *   hooks put text into this same transcript: a wake bundle, a recall block, a
 *   Stop-hook ask. It arrives user-role and reads like conversation, and if it
 *   entered capture v2 would encode v1's briefing as a memory of having thought
 *   it — a feedback loop between two memory systems, which is worse than either
 *   system's ordinary failure. So it is tagged `foreign` and `enters()` refuses
 *   it outright. The recognizers are ONE constant, `FOREIGN_MARKERS`, so the
 *   parallel-run preflight's transcript canary scans for exactly what the
 *   reader excludes rather than for its own copy of the list.
 *
 *   **PEER MESSAGES ARE KEPT, BUT NEVER AS THE OWNER'S WORDS.** This host
 *   delivers messages from the owner's OTHER Claude Code sessions into this
 *   transcript as user-role text wrapped in `<cross-session-message …>`
 *   (documented at code.claude.com/docs/en/cross-session-messaging; attributes
 *   read off the v2.1.260 bundle: `from`, `from-name`, `from-session`,
 *   `from-mode`, `hop-chain`). Measured 2026-09-04: capture read those as the
 *   owner speaking and the fallback sweep minted another instance's findings —
 *   "v2 challenge effect has no live consumer" — as things the owner said. The
 *   content IS real experience and is kept; the WRAPPER is replaced in place
 *   with a short structural label the interpreter can read, and a block that is
 *   nothing but a peer message is tagged `injected` so it never paces a ritual.
 *   The rewrite is in place, one block still one turn, because the per-session
 *   cursor indexes into this turn list: splitting a block into several turns
 *   would re-slice a live session's uncaptured tail.
 *
 *   **CONTRACT §5 G11 — this system's own asks never enter.** (Not the
 *   behavioral spec's §2 G11 three paragraphs up: that one is about injected
 *   context, this one is about our own voice.) The host returns a blocking
 *   Stop hook's stderr to the model as user-role `Stop hook feedback:` text, so
 *   v2's authorship and episode asks arrive back in its own transcript looking
 *   like something the owner said. Earlier this reader left that block
 *   `conversation`, reasoning that excluding the wrapper would "blind this
 *   reader to its own voice." That reasoning is SUPERSEDED: the ask's durable
 *   record is `adapter.authorship.ask`, not the transcript copy, and what the
 *   transcript copy actually buys is v2 encoding its own ritual wording as
 *   lived experience. It is tagged `ritual`, `enters()` refuses it, and the
 *   refusal lands in the boundary record's `excluded` count so the silence is
 *   visible. A `Stop hook feedback:` block carrying a v1 marker is still
 *   `foreign` — foreign is checked first, so the canary's agreement holds.
 *
 *   **PLUMBING NEVER ENTERS** (2026-11-03, WP1). The host's own line after a
 *   declined permission prompt (`[Request interrupted by user for tool use]`)
 *   and a hook's output written as user text are the machinery, not anything
 *   the person or the counterpart said; kept as `injected`, the first reached
 *   the night's write-up beside the person's words. They are tagged `plumbing`
 *   (`PLUMBING_FRAMES`) and `enters()` refuses them, counted. What either of
 *   them SAID about a prompt or a refusal stays conversation.
 *
 *   **B1 — pacing counts what the PERSON typed, decided from the entry's own
 *   metadata first** (2026-09-23; since 2026-09-24 the assistant's replies add
 *   bytes but never turns — `hooks.ts#substanceOf`). A subagent's hand-back
 *   and a task notification arrive user-role and read like conversation; both
 *   paced the Stop ask as if the owner had spoken. The host marks who wrote a
 *   line — `origin.kind`, `isMeta`, `isCompactSummary` — so `entryAuthor` reads that,
 *   and the text markers above only decide for an entry that carries none. The
 *   refusals (`foreign`, `ritual`) still come first, whatever the metadata says.
 *
 *   **Prompts typed mid-turn are the person too** (2026-09-24). The host writes
 *   a prompt typed while the model works as an `attachment` entry
 *   (`queued_command`, `commandMode: "prompt"`, `origin.kind: "human"`), not a
 *   user entry. It is read as a typed turn where it stands; every other
 *   attachment is still skipped. NOTES §"What the host writes user-role".
 *
 * Nothing here throws. A transcript we cannot read yields no turns, which costs
 * a boundary's capture; a transcript that throws would cost the session.
 *
 * The file also holds the WAKE-ARRIVAL READER (bottom of this file), which reads
 * the same transcript for a different question and keeps its own, bounded, pass:
 * capture wants conversation and skips attachments (queued prompts aside),
 * delivery wants exactly the hook's attachment and skips conversation. And,
 * below that, the SPILL READER (2026-10-09): the nightly run asks its own
 * child's transcript whether the host cut any of our tool results to a preview
 * — tool results being exactly what capture refuses to read.
 */
import {
  closeSync,
  constants as FS,
  existsSync,
  fstatSync,
  openSync,
  readFileSync,
  readSync,
  statSync,
} from "node:fs";

import { carriesDreamMark } from "../../core/dream/mark.js";
import type { NightTokens } from "../../core/dream/index.js";
import type { Turn, TurnSource } from "../../core/remember/index.js";
import { NEVER_VOUCHED, promptKey } from "../../core/remember/index.js";

/**
 * The marker the host wraps around context it injected itself.
 *
 * `cross-session-*` is the conservative catch-all: `<cross-session-message>` is
 * the ONE peer shape evidenced (docs + bundle), and it gets the attribution
 * rewrite below, but any other wrapper the host may add under that prefix is at
 * minimum host-delivered rather than owner-spoken, and `injected` is the honest
 * reading of a shape we have not measured — kept in capture, out of pacing.
 */
const INJECTED =
  /<(system-reminder|command-name|command-message|local-command-stdout|cross-session-[a-z-]+)\b/i;

/**
 * HOST FRAMES, for a USER-ROLE entry that carries no metadata to say who wrote
 * it (2026-09-23, B1). Every one is ANCHORED at the start of the block, like
 * `STOP_HOOK_FEEDBACK`: a line that merely mentions `<agent-message>` or a
 * hook mid-sentence is somebody talking about the mechanism, and a person's
 * words are the thing this reader may least afford to misfile (review m1). They
 * are never applied to the assistant's text (review m2) — `classifyBlock`, the
 * rule both roles share, is master's and unchanged. Every one is host-written:
 *
 *   - `<task-notification>`, `<agent-message …>`, `<bash-stdout>`,
 *     `<bash-stderr>`, `<local-command-caveat>` — wrappers the host puts at the
 *     very start of the line;
 *   - `Another Claude session sent a message:` — how 2.1.28x delivers a
 *     subagent's hand-back (the `<agent-message …>` wrapper follows it);
 *   - `[Subagent hand-back]` — the same hand-back's own opening line;
 *   - `[Request interrupted by user…]` — the host's marker for an interrupt
 *     (but not the one after a declined permission prompt: `PLUMBING_FRAMES`);
 *   - `<Event> hook success:` / `… hook additional context:` / `… hook system
 *     message:` written BARE — how the host renders hook output, should a build
 *     write it as user text. Kept as `injected`, not `plumbing`: one bare line
 *     cannot be told from a person on an older build (no metadata) asking about
 *     their hook ("Stop hook success: why does this keep showing?"), and losing
 *     their words is worse than keeping the machinery (review of #731).
 *     `hook error` is deliberately NOT here: it is what a person types when
 *     their own hook breaks.
 *
 * `Stop hook feedback:` is not in this list on purpose: `classifyBlock` checks
 * it earlier, as `ritual`, because what it carries is this adapter's own ask.
 */
const HOST_FRAMES: readonly RegExp[] = [
  /^<(?:task-notification|agent-message|bash-stdout|bash-stderr|local-command-caveat)\b/i,
  /^Another Claude session sent a message:/,
  /^\[Subagent hand-back\]/,
  /^\[Request interrupted by user/,
  /^[A-Z][A-Za-z]+ hook (?:success|additional context|system message):/,
];

/**
 * PLUMBING FRAMES (2026-11-03, WP1): host frames that carry the machinery, not
 * the conversation, and so enter nothing (`plumbing`, refused and counted).
 * Same anchoring and the same reach as `HOST_FRAMES` (user-role, never the
 * person's own typed entry), checked first:
 *
 *   - `[Request interrupted by user for tool use]`, the WHOLE block — what the
 *     host writes, as its own user-role entry with no metadata, after the
 *     person declines a permission prompt (measured 11-03 on the owner's
 *     transcripts: the rejected `tool_result` comes first and is already a
 *     blind spot). Kept as `injected` until then, it reached the night's
 *     write-up as part of what the person said. A plain interrupt is still a
 *     host frame: the person stopping a reply is something they did;
 *   - a system reminder holding ONLY a hook's output (`<Event> hook success:`
 *     / `… additional context:` / `… system message:`), the WHOLE block, one
 *     reminder and nothing after it — how the host hands hook output to the
 *     model (`OWN_ASK`'s shapes). In the file these are `attachment` entries,
 *     which carry no role and never reach this reader; the anchor is here in
 *     case a build ever writes one as user text. Some OTHER hook's output was
 *     `injected`, kept, until then. Anything the person wrote after the
 *     reminder keeps the block out of here (review of #731), and the bare
 *     form stays a `HOST_FRAMES` entry, kept.
 *
 * What the person or the counterpart SAYS about a refusal or a prompt ("why
 * do you keep asking me to allow that?") is conversation; that is the
 * write-up's prompt to weigh (`sessions.ts#WRITE_UP_PLUMBING_RULE`), not this file's.
 */
const PLUMBING_FRAMES: readonly RegExp[] = [
  /^\[Request interrupted by user for tool use\]\s*$/,
  /^<system-reminder>\s*[A-Z][A-Za-z]+ hook (?:success|additional context|system message):(?:(?!<\/system-reminder>)[\s\S])*<\/system-reminder>\s*$/,
];

/**
 * The host's blocking-Stop channel, which returns a hook's own stderr to the
 * model as user-role text. Anchored: a block that merely MENTIONS the phrase
 * mid-sentence is conversation about the mechanism, not the mechanism.
 */
const STOP_HOOK_FEEDBACK = /^Stop hook feedback:/;

/**
 * The peer-message wrapper this host uses for messages from the owner's other
 * Claude Code sessions. Non-greedy body, `[\s\S]` so a multi-line message is one
 * match, and the closing tag is required — a truncated wrapper is left alone and
 * classified like any other text rather than swallowing the rest of the block.
 */
const CROSS_SESSION_MESSAGE = /<cross-session-message\b([^>]*)>([\s\S]*?)<\/cross-session-message>/gi;

/** The host's idle/exit notice, which is plain text rather than a wrapper
 *  (evidenced in the v2.1.260 bundle: `[Cross-session idle notice] "x" is idle
 *  now` / `… has exited`). Host bookkeeping about a peer, never the owner. */
const CROSS_SESSION_NOTICE = /^\[Cross-session idle notice\]/;

/** What a peer-attribution pass did to one block. */
export interface PeerAttribution {
  /** The block with every wrapper replaced by a labelled, unwrapped quotation. */
  readonly text: string;
  /** How many wrappers were rewritten. Zero means the text is untouched. */
  readonly peers: number;
  /** True when the block also carried text of the owner's own outside a wrapper. */
  readonly ownerText: boolean;
}

/** The attribute value, or undefined. Attributes are single- or double-quoted. */
function attr(attrs: string, name: string): string | undefined {
  const found = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(attrs);
  const value = found?.[2] ?? found?.[3];
  return value !== undefined && value.trim().length > 0 ? value.trim() : undefined;
}

/**
 * Replace every peer wrapper with a structural label naming the speaker, IN
 * PLACE. The label is prose the interpreter reads, not a field, because a span
 * is text: several turns are joined into one span, so anything that must survive
 * to interpretation has to be in the words.
 *
 * The name preferred is the host's `from-name` (a session's display name, the
 * thing a human would recognize), then `from-session` — and "unnamed" when the
 * host gave neither, since an unattributed peer message must still not read as
 * the owner. The `from` attribute is DELIBERATELY NOT a fallback: it is a local
 * socket path (`uds:/tmp/cc-socks/30478.sock`), and a machine-local path has no
 * business in memory prose that outlives the socket by years.
 */
export function attributePeers(text: string): PeerAttribution {
  CROSS_SESSION_MESSAGE.lastIndex = 0;
  if (!CROSS_SESSION_MESSAGE.test(text)) {
    return { text, peers: 0, ownerText: text.trim().length > 0 };
  }
  let peers = 0;
  let cursor = 0;
  const outside: string[] = [];
  const parts: string[] = [];
  CROSS_SESSION_MESSAGE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CROSS_SESSION_MESSAGE.exec(text)) !== null) {
    peers += 1;
    const before = text.slice(cursor, match.index);
    outside.push(before);
    parts.push(before);
    const attrs = match[1] ?? "";
    const who = attr(attrs, "from-name") ?? attr(attrs, "from-session") ?? "unnamed";
    parts.push(`[message from another Claude session, ${who}]: ${(match[2] ?? "").trim()}`);
    cursor = match.index + match[0].length;
  }
  const tail = text.slice(cursor);
  outside.push(tail);
  parts.push(tail);
  return { text: parts.join("").trim(), peers, ownerText: outside.join("").trim().length > 0 };
}

/**
 * Every shape v1 (bansai) puts into this host's transcript. ONE list, exported,
 * because the preflight canary and this reader must not be able to disagree
 * about what foreign material looks like.
 *
 * The first entry is the host's blocking-Stop-hook wrapper, which arrives as
 * `Stop hook feedback:` followed by the hook's own line (the host may bullet
 * it). A `Stop hook feedback:` block that does NOT carry a foreign marker is
 * v2's OWN ask coming home through the same channel, and is `ritual` — refused
 * for its own reason rather than being counted against v1. The two must stay
 * distinct: `FOREIGN_MARKERS` is what the preflight canary scans for, and a list
 * that swallowed v2's own asks would report v1 injection that never happened.
 */
export const FOREIGN_MARKERS: readonly RegExp[] = [
  /^Stop hook feedback:\s*(?:[-*]\s*)?\[bansai\]/,
  /^\[bansai\] /,
  /<bansai-memory>/,
  /^The following is your standing self-model \(bansai\)/,
  /^bansai: your persistent memory is initializing/,
];

/**
 * The whole classification rule for one text block, as one pure function.
 *
 * The ORDER is the rule. Foreign first: a v1 wake bundle wrapped in a host
 * reminder is foreign, not injected, and v1's `Stop hook feedback: [bansai] …`
 * is foreign rather than ritual — which is what keeps the preflight canary and
 * this reader agreeing about `FOREIGN_MARKERS`. Ritual second: what is left in
 * that wrapper is v2's own ask coming home. Injected third, conversation last.
 */
export function classifyBlock(text: string): TurnSource {
  const probe = text.trimStart();
  for (const marker of FOREIGN_MARKERS) {
    if (marker.test(probe)) return "foreign";
  }
  if (STOP_HOOK_FEEDBACK.test(probe)) return "ritual";
  if (CROSS_SESSION_NOTICE.test(probe)) return "injected";
  return INJECTED.test(text) ? "injected" : "conversation";
}

/** True when a user-role block with no metadata opens with a host frame. */
function hostFramed(text: string): boolean {
  const probe = text.trimStart();
  return plumbingFramed(text) || HOST_FRAMES.some((frame) => frame.test(probe));
}

/** True when a user-role block opens with a plumbing frame (`PLUMBING_FRAMES`). */
function plumbingFramed(text: string): boolean {
  const probe = text.trimStart();
  return PLUMBING_FRAMES.some((frame) => frame.test(probe));
}

/**
 * A TURN NO PERSON STARTED, read from its prompt text alone (2026-10-12): the
 * reading `pieceOf` gives a user-role block with no metadata — a host frame
 * at its start (a subagent's hand-back, a `<task-notification>`, "Another
 * Claude session sent a message:"), or nothing but peer messages. The prompt
 * hook has the text and no metadata, so this is its one signal. A person who
 * pastes such a frame first is read as the host and loses one turn: what
 * waits for a person is said at their next prompt.
 */
export function startedByHost(text: string): boolean {
  if (hostFramed(text)) return true;
  const attributed = attributePeers(text);
  return attributed.peers > 0 && !attributed.ownerText;
}

/**
 * WHO WROTE A LINE, AS THE TRANSCRIPT ENTRY ITSELF SAYS (2026-09-23, B1).
 *
 * Measured on Claude Code 2.1.28x, across every transcript on the owner's
 * machine (shapes only; `NOTES.md` §"What the host writes user-role"):
 *
 *   - **typed by the person** — `origin: { kind: "human" }`, with `promptSource`
 *     `typed`, `queued`, `suggestion_accepted` (and `sdk` with no origin for a
 *     headless prompt, which is also the person). Pasted text is part of the
 *     typed entry and IS the person;
 *   - **a subagent's hand-back** — `isMeta: true`, `origin: { kind: "peer" }`,
 *     text `Another Claude session sent a message:\n<agent-message …>`;
 *   - **a task notification** — `origin: { kind: "task-notification" }` and NO
 *     `isMeta`, so only the origin catches it;
 *   - **hook feedback, `/context` output, image captions, skill bodies, the
 *     local-command caveat, the idle notice** — `isMeta: true`;
 *   - **the compaction summary** — `isCompactSummary: true`;
 *   - **an API error the host wrote as the assistant** — `isApiErrorMessage`,
 *     `model: "<synthetic>"`.
 *
 * `human` and `host` are the two answers metadata can give; `unknown` is an
 * entry that carries none of it (an older build, a slash-command echo, a
 * `!`-command's output), and there the text markers decide, as they always did.
 */
export type EntryAuthor = "human" | "host" | "unknown";

/**
 * A LINE THE HOST WROTE FOR ITSELF, NOT KEPT (2026-10-12): the compaction
 * summary (`isCompactSummary`) and every other `isMeta` user line — hook
 * feedback, `/context` output, image captions, skill bodies, the
 * local-command caveat, the idle notice. They were kept as `injected` until
 * then. A compaction summary is a conversation summary in the plain sense of
 * the plugin directory's policy, and it repeats turns each Stop already
 * captured; the rest is the host's own bookkeeping, not the conversation. Both
 * now stay in the transcript: their text enters no turn. ONE `isMeta` line is
 * still kept — a message another session SENT here (`origin.kind: "peer"`),
 * which is addressed to this conversation like a task notification (no
 * `isMeta`, kept) and is labelled by `attributePeers`. Refusals (`foreign`,
 * `ritual`, `dream`) are still read from these lines and counted.
 */
export function hostRecord(entry: Record<string, unknown>): boolean {
  if (entry["isCompactSummary"] === true) return true;
  if (entry["isMeta"] !== true) return false;
  const origin = entry["origin"];
  const kind = origin !== null && typeof origin === "object" && !Array.isArray(origin) ? (origin as Record<string, unknown>)["kind"] : undefined;
  return kind !== "peer";
}

export function entryAuthor(entry: Record<string, unknown>, role: "user" | "assistant"): EntryAuthor {
  if (role === "assistant") {
    const message = entry["message"] as Record<string, unknown> | undefined;
    if (entry["isApiErrorMessage"] === true || message?.["model"] === "<synthetic>") return "host";
    return "unknown";
  }
  if (entry["isMeta"] === true || entry["isCompactSummary"] === true) return "host";
  const origin = entry["origin"];
  if (origin !== null && typeof origin === "object" && !Array.isArray(origin)) {
    const kind = (origin as Record<string, unknown>)["kind"];
    if (typeof kind === "string") return kind === "human" ? "human" : "host";
  }
  return "unknown";
}

/**
 * THIS ADAPTER'S OWN STOP ASK, recognised by its first words (2026-09-23, B1).
 *
 * Since 2026-09-24 the ask leaves as `hookSpecificOutput.additionalContext` on
 * Stop (`bin/hook.ts#hostDelivery`). Read off the host's 2.1.281 bundle, NOT
 * measured live: the host files that as an `attachment` entry
 * (`attachment.type: "hook_additional_context"`, `hookEvent: "Stop"`), which
 * carries no role and never reaches this reader — and hands it to the model as
 * an `isMeta` user message `Stop hook additional context: <ask>` inside a
 * system reminder. Older transcripts still carry the two earlier shapes:
 * `Stop hook feedback:\n["<command>"]: <ask>` on an `isMeta` entry (stderr,
 * measured) and whatever the JSON `reason` came back as (never measured).
 *
 * Should any of those ever be written as user TEXT, the metadata rule would
 * call the block `injected` and our own wording would enter capture (CONTRACT
 * §5 G11). So a block the HOST wrote (`entryAuthor` ⇒ `host`) that opens with
 * the ask's own first words — bare, or behind a hook frame, or inside a system
 * reminder (`OWN_ASK`) — is `ritual` too. An entry with no metadata may be the
 * person, and the person quoting the ask back is conversation (review m1) — so
 * there only a FRAMED opener is ritual (`OWN_ASK_FRAMED`): nobody types a
 * `<system-reminder>` or a `Stop hook additional context:` in front of their
 * own words. The assistant's own text is never tested (m2).
 */
export const STOP_ASK_OPENER = "Counterparts, before this session closes:";

/** `<Event> hook <word(s)>:`, an optional bullet, an optional `["<command>"]: `. */
const HOOK_FRAME = "[A-Z][A-Za-z]+ hook [A-Za-z ]+:\\s*(?:-\\s*)?(?:\\[[^\\n]*?\\]:\\s*)?";
const REMINDER_FRAME = "<system-reminder>\\s*";
/**
 * THE NOTICING LINE'S OPENER (2026-11-26, noticing v1, `noticing.ts`): a
 * second own-ask opener, recognised exactly as the Stop ask's is, so the line
 * (alone at a Stop, or appended to the ask) is `ritual` wherever the host
 * writes it back, never conversation.
 */
export const NOTICE_OPENER = "Counterparts, since you last wrote:";

const escapeOpener = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const OPENER = `(?:${escapeOpener(STOP_ASK_OPENER)}|${escapeOpener(NOTICE_OPENER)})`;

/**
 * The opener, bare or behind whatever frame the host puts in front of a hook's
 * message: a system reminder, then `<Event> hook <word>:` (the feedback, error,
 * and additional-context frames alike — the word is left open rather than
 * guessed), an optional bullet, an optional `["<command>"]: `. Anchored at the
 * start, so a hand-back that merely QUOTES the ask stays `injected`.
 */
const OWN_ASK = new RegExp(`^(?:${REMINDER_FRAME})?(?:${HOOK_FRAME})?${OPENER}`);

/** The same, with at least one frame REQUIRED — for an entry with no metadata. */
const OWN_ASK_FRAMED = new RegExp(`^(?:${REMINDER_FRAME}(?:${HOOK_FRAME})?|${HOOK_FRAME})${OPENER}`);

/**
 * One deliberate-recall tool call, as evidence for reference resolution
 * (recall CONTRACT §9.2). `atTurn` is the index of the NEXT conversational
 * turn — the call sits between `turns[atTurn - 1]` and `turns[atTurn]` — so the
 * boundary can slice expansions by the same cursor it slices turns with, and
 * the turn list itself does not grow: a live session's cursor indexes into
 * that list, and a tool call inserted as a turn would re-slice its uncaptured
 * tail. `ids` are the raw `ids` / `handle` values from the call's input, not
 * anything the assistant wrote in prose.
 */
export interface Expansion {
  readonly atTurn: number;
  readonly ids: readonly string[];
}

/**
 * ONE TOOL CALL THE ASSISTANT MADE (2026-11-26, noticing v1): kept beside the
 * turns, as `expansions` are, because tool blocks never enter the turn list.
 * Only what the noticing matcher reads (`noticing.ts#classifyCall`): the
 * call's id, its tool name, and one input field (`toolCallArg`). Never
 * anything from a tool RESULT. `atTurn` is placed as `Expansion.atTurn` is.
 * In file order; a sidechain's calls are not this conversation's and are left
 * out, as is a line the host synthesised.
 */
export interface ToolCall {
  readonly id: string;
  readonly name: string;
  readonly atTurn: number;
  /** Bash's `command`, `Read`'s `file_path`, `Agent`'s `subagent_type`; absent otherwise. */
  readonly arg?: string;
}

/** The longest `ToolCall.arg` kept: a matcher's input, not a record. */
export const TOOL_CALL_ARG_MAX = 4_000;

/** The one input field a call's kind is read from, or undefined. */
export function toolCallArg(name: string, input: unknown): string | undefined {
  if (input === null || typeof input !== "object") return undefined;
  const i = input as Record<string, unknown>;
  const field =
    name === "Bash" ? "command" : name === "Read" ? "file_path" : name === "Agent" || name === "Task" ? "subagent_type" : undefined;
  if (field === undefined) return undefined;
  const v = i[field];
  return typeof v === "string" ? v.slice(0, TOOL_CALL_ARG_MAX) : undefined;
}

/**
 * A turn as this reader emits it. `entry` is the ordinal of the transcript line
 * it came from: one line with several text blocks yields several turns (the
 * cursor indexes blocks), and pacing counts the LINE once (`hooks.ts#substanceOf`).
 */
export interface TranscriptTurn extends Turn {
  entry?: number;
  /** The first turn of a prompt the person typed, or a turn the host started (PC1, PC2; `lifecycle.ts#HostTurn.prompt`). */
  prompt?: { key: string; at?: number; sentAt?: number };
  /** The first turn of a prompt absorbed mid-turn (PC1; `lifecycle.ts#HostTurn.absorbed`). */
  absorbed?: { key: string; sentAt?: number; cwd?: string };
}

/**
 * A TYPED PROMPT'S START (PC1, 2026-12-07): the user-role entry that opens a
 * turn the person started by typing — the one UserPromptSubmit fired for. Its
 * stretch runs to the next one, and is captured only if an on-marker vouches
 * for it.
 *
 *   - `origin.kind: "human"` on a user entry: typed, queued, accepted
 *     suggestion, pasted (measured 2026-09-23 and in the 12-07 census);
 *   - no metadata but a `promptSource` (a headless `sdk` prompt);
 *   - no metadata and a slash-command echo (`<command-name>`): a command the
 *     person typed. Its key is `/name args`, what the prompt hook is handed.
 *
 * NOT a start, so it rides with the stretch it lands in: a prompt absorbed
 * mid-turn (a `queued_command` attachment, which may never fire the prompt
 * hook), tool results, interrupts, and everything the host wrote (`isMeta`,
 * peers, task notifications, the compaction summary). A legacy line with no
 * metadata at all is no start either: it keeps the old rule.
 */
function promptStartKey(entry: Record<string, unknown>, author: EntryAuthor, pieces: readonly Piece[]): string | null {
  if (entry["isSidechain"] === true) return null;
  // PC2: a turn the HOST started (a hand-back, another session's message, a
  // task notification, a scheduled fire) is a start too, decided before the
  // `isMeta` return below because peers and scheduled fires carry `isMeta`.
  const hostStart = hostStartKey(entry);
  if (hostStart !== null) return hostStart;
  if (hostRecord(entry)) return null;
  const raw = pieces.map((p) => p.text).join("\n");
  const opening = raw.trimStart();
  // An ECHO only when the text OPENS with the host's command frame: a typed
  // prompt that mentions `<command-name>` mid-sentence is still typed words.
  const echo = /^<command-(?:message|name)>/.test(opening) ? /<command-name>\s*([^<]*?)\s*<\/command-name>/.exec(raw) : null;
  if (author === "human") {
    if (echo !== null) return promptKey(slashKey(echo[1] ?? "", raw));
    return promptKey(typedText(pieces));
  }
  if (author !== "unknown") return null;
  // A `!` SHELL LINE (2026-12-07, review of #969: UserPromptSubmit does not
  // fire for one, measured on 2.1.337). A start no marker can ever vouch for,
  // so the line, its output and anything riding with it are refused, paused
  // or not. Lightly held: NOTES 2026-12-07.
  if (/^<bash-input>/.test(opening)) return NEVER_VOUCHED;
  // Who sent it, said by the entry: a bare echo (`/compact`, a local command)
  // carries neither and never fired the prompt hook, so it opens nothing.
  const sent = typeof entry["promptSource"] === "string" || typeof entry["turnOrigin"] === "string";
  if (!sent) return null;
  if (echo !== null) return promptKey(slashKey(echo[1] ?? "", raw));
  // A headless prompt's words as the hook was handed them: every block but
  // tool output and pictures, whatever the marker rules called it.
  const words = pieces.filter((p) => p.source !== "tool" && p.source !== "image" && p.source !== "file").map((p) => p.text);
  if (words.length === 0) return null;
  return promptKey(words.join("\n"));
}

/**
 * A TURN THE HOST STARTED ON ITS OWN (PC2, 2026-12-07): a user entry with
 * `promptSource: "system"`, a `turnOrigin` other than `human`, and a mark that
 * the host opened a turn (an `origin.kind`, a `wakeupSource` or a
 * `scheduledTaskId`; never a `turnCompanion` or a tool's line). Measured on
 * 2.1.339 (NOTES 2026-12-07, PC2): UserPromptSubmit FIRES for each kind that
 * opens a turn while the session is idle — a subagent's hand-back and another
 * session's message (`peer`), a task notification (`task_notification`), a
 * cron fire (`scheduled`) — so each gets its own on-marker, and one that
 * arrives while the folder is paused gets none and is refused with what rides
 * with it. Kinds not measured that carry an origin kind (an
 * `auto-continuation`) are starts too: refused unless a marker vouches.
 *
 * NOT a start: such a message absorbed into a running turn (a
 * `queued_command` attachment; its hook fires with the running turn's
 * prompt, so it rides with that turn), and a notification written to the
 * transcript only (`queueTranscriptOnly`, no `turnOrigin`: no turn, no hook).
 * A `/loop` wakeup is a slash-command echo with `turnOrigin: "scheduled"` and
 * no `promptSource`, already a start by the echo rule below.
 *
 * The key is the words the hook is handed: the entry's text, except that a
 * peer's entry wraps the hook's `<agent-message …>`/`<cross-session-message …>`
 * element in a first line ("Another Claude session sent a message:") and a
 * paragraph of host guidance after it, which are cut.
 */
function hostStartKey(entry: Record<string, unknown>): string | null {
  if (entry["promptSource"] !== "system") return null;
  const origin = entry["turnOrigin"];
  if (typeof origin !== "string" || origin === "human") return null;
  // A note the host adds INSIDE a turn (a skill body, a turn companion, a
  // tool's own line) can carry the turn's `promptSource`/`turnOrigin`; as a
  // start it would refuse on text (fix round of #974, S1). So one more mark
  // that the host opened a turn is required: an origin kind, a wakeup or a
  // scheduled task. The owner's census of 12-07 found 11 `turnOrigin: system`
  // turns with none of these: they ride, as before PC2 (NOTES, PC2).
  if (entry["turnCompanion"] === true || "sourceToolUseID" in entry) return null;
  const kind = isEntry(entry["origin"]) ? entry["origin"]["kind"] : undefined;
  if (typeof kind !== "string" && !("wakeupSource" in entry) && !("scheduledTaskId" in entry)) return null;
  const text = entryText(entry);
  if (text.length === 0) return NEVER_VOUCHED;
  return promptKey(peerElement(text) ?? text);
}

/** The hook's form of a peer's message: the element alone, or null when the text is not one. */
function peerElement(text: string): string | null {
  const body = text.replace(/^\s*Another Claude session sent a message:\s*\n/, "");
  const open = /^\s*<([A-Za-z][\w-]*-message)[\s>]/.exec(body);
  if (open === null) return null;
  const close = `</${open[1] ?? ""}>`;
  const end = body.lastIndexOf(close);
  if (end < 0) return null;
  return body.slice(0, end + close.length).trim();
}

/** An entry's text blocks, joined: a string content as it stands. */
function entryText(entry: Record<string, unknown>): string {
  const message = entry["message"] as Record<string, unknown> | undefined;
  const content = message?.["content"] ?? entry["content"];
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((b): b is Record<string, unknown> => isEntry(b) && b["type"] === "text" && typeof b["text"] === "string")
    .map((b) => b["text"] as string)
    .join("\n");
}

/**
 * WHEN A START WAS SENT, for the marker's window (PC2): `sentAtMs` when the
 * host wrote one (a queued prompt's entry is stamped when its turn starts,
 * seconds after its hook fired; `sentAtMs` is when it was typed, measured
 * 12-07), else a typed prompt's own stamp, else nothing.
 */
function sentAtOf(entry: Record<string, unknown>, stamped: number): number | undefined {
  const sent = entry["sentAtMs"];
  if (typeof sent === "number" && Number.isFinite(sent)) return sent;
  // The entry's own stamp is a send time only for a typed prompt, stamped
  // before the prompt hooks run (measured, even beside a 6 s sibling hook). A
  // slash command's echo is stamped AFTER every prompt hook and its own inline
  // shell have finished (measured: +6.0 s behind a 6 s sibling, +125.4 s behind
  // a long shell), a queued prompt when it leaves the queue: neither is, and
  // they get no window. The queue's own `enqueue` line is no substitute: it was
  // written up to 13.8 s after `sentAtMs` (16 prompts), and some carry no words.
  if (entry["promptSource"] !== "typed") return undefined;
  return Number.isFinite(stamped) ? stamped : undefined;
}

/** A start key no marker carries (`core/remember/spans.ts#NEVER_VOUCHED`). */
export { NEVER_VOUCHED };

/** `/name args`, from a slash-command echo. */
function slashKey(name: string, raw: string): string {
  const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(raw)?.[1] ?? "";
  const n = name.startsWith("/") ? name : `/${name}`;
  return `${n} ${args}`;
}

export interface TranscriptRead {
  readonly turns: TranscriptTurn[];
  readonly ok: boolean;
  readonly reason: "read" | "absent" | "unreadable";
  /** Lines that were not a JSON object. Counted, never silently swallowed (scar §2.4). */
  readonly corrupt: number;
  /** Deliberate-recall calls, in order, positioned against `turns`. */
  readonly expansions: Expansion[];
  /** Every tool call the assistant made, in file order (`ToolCall`). */
  readonly toolCalls: ToolCall[];
  /** `message.model` of the last assistant entry the model wrote (not a host
   *  stand-in, not a sidechain). Absent when none carried one. */
  readonly model?: string;
  /**
   * WHEN THIS CONVERSATION LAST COMPACTED (2026-10-19, feedback-loop part C),
   * epoch ms: the `timestamp` of the newest `compact_boundary` system line the
   * host wrote (measured on a 10-16 transcript: `{"type":"system","subtype":
   * "compact_boundary","timestamp":…,"compactMetadata":{…}}`, the summary
   * line just after it). Memories born before it may have left the model's
   * context; ambient recall's echo skip counts only what was born since
   * (`counterpart.ts#recallForTurn`). Absent: never compacted, or no line
   * with a readable time. A sidechain's line is not this conversation's.
   */
  readonly compactedAt?: number;
  /**
   * LINES READ FOR NOTHING, by their own `type` (2026-11-28, `isTurnEntry`):
   * every line that carried a role but is not a kind this reader takes turns
   * from, counted once per line, over the whole file (so each boundary row
   * carries the session's running total). Absent when there were none. Types and
   * counts only, never text.
   */
  readonly held?: Readonly<Record<string, number>>;
  /**
   * WHERE EACH TYPED PROMPT STARTS IN THE FILE (P8 lane S3): the turn its start
   * tags (`TranscriptTurn.prompt`; `absorbed` for one taken into a running
   * turn, which starts none) and the 0-based line of the prompt's own
   * entry, counting every `\n`-separated line, blanks included. Transcript
   * search reads the file by line; capture's markers count turns; this maps
   * one to the other. Absent on a read that parsed nothing.
   */
  readonly promptLines?: readonly { readonly turn: number; readonly line: number }[];
}

/**
 * The recall tool as this host names it: the MCP prefix and server name are
 * the host's, the tool name is ours. Anchored on the suffix so a renamed
 * server still matches and `recall_bench` or `recall.decision` never do.
 */
export const RECALL_TOOL_NAME = /(^|__)recall$/;

/** The `ids` and `handle` fields of a recall call, as strings, in order. */
export function expansionIdsOf(input: unknown): string[] {
  if (input === null || typeof input !== "object") return [];
  const i = input as Record<string, unknown>;
  const out: string[] = [];
  if (typeof i["handle"] === "string") out.push(i["handle"]);
  if (Array.isArray(i["ids"])) {
    for (const id of i["ids"]) if (typeof id === "string") out.push(id);
  }
  return out;
}

export function readTranscript(path: string | undefined): TranscriptRead {
  if (path === undefined || path.trim().length === 0) {
    return { turns: [], ok: false, reason: "absent", corrupt: 0, expansions: [], toolCalls: [] };
  }
  if (!existsSync(path)) return { turns: [], ok: false, reason: "absent", corrupt: 0, expansions: [], toolCalls: [] };
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch {
    return { turns: [], ok: false, reason: "unreadable", corrupt: 0, expansions: [], toolCalls: [] };
  }
  return parseTranscript(raw);
}

/** A parsed line that can be read as an entry: a plain object, nothing else. */
function isEntry(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * The held types known to be safe to hold: a copy of what the model was sent,
 * nothing the person or the model said only there (measured, NOTES
 * 2026-11-28). Any OTHER held type is logged at each capture and named by
 * doctor, because a host that began writing the person's prompts under a new
 * type would otherwise capture nothing and say so nowhere.
 */
export const KNOWN_HELD_TYPES: readonly string[] = ["api-request-blob"];

/** The name a held line is counted under: its `type`, or a stand-in for a non-string one. */
export function heldTypeOf(entry: Record<string, unknown>): string {
  const type = entry["type"];
  // `,` and `=` would break the boundary row's `type=n` pairs (`lifecycle.ts#heldField`).
  return typeof type === "string" ? type.slice(0, 80).replace(/[,=]/g, "_") : "(not a string)";
}

/**
 * THE ENTRY TYPES WHOSE MESSAGE IS A TURN (2026-11-28): `user`, `assistant`,
 * and a line with no `type` at all (older files and hand-made fixtures). An
 * allow-list, not a deny-list of the one type found: a host that adds a new
 * kind of line carrying a `message.role` must not have it read as somebody
 * speaking.
 *
 * The one found: `api-request-blob`, seen from host 2.1.308 (first on the
 * measuring machine 2026-10-27; absent from files last written by 2.1.299 or
 * earlier — 2.1.300–2.1.307 were never seen). Each holds one message of a request the host
 * sent to the model, content-addressed by `hash` and listed by the next
 * `api-request` line's `tail` — so it is a COPY of what the model was shown:
 * the person's and the model's turns again, plus the host's own renderings
 * (system reminders, `Tool loaded.`, image stand-ins) that never stand as a
 * turn of their own. Read as turns they put duplicates and host text into the
 * span buffer and doubled tool calls and recall expansions.
 *
 * Such a line is HELD, not skipped: the cursor a session's capture keeps is an
 * index into this turn list (`spans.ts#capture` slices at it), and every file
 * written since then interleaves these lines with real turns. Dropping their
 * turns would shrink the list under a cursor written by the old reading, and
 * the next turns would be skipped. So each keeps the places it took — empty
 * `plumbing` turns, which enter nothing — and the list's length and every real
 * turn's index are what they were. A cursor migration could retire the places;
 * that is a store change, not taken here.
 */
export function isTurnEntry(entry: Record<string, unknown>): boolean {
  const type = entry["type"];
  return type === undefined || type === "user" || type === "assistant";
}

/** Exported so the parse is testable without a file (and it is the whole rule). */
export function parseTranscript(raw: string): TranscriptRead {
  const turns: TranscriptTurn[] = [];
  const expansions: Expansion[] = [];
  const toolCalls: ToolCall[] = [];
  let corrupt = 0;
  let ordinal = -1;
  // Queued prompts already emitted, by their text. Open until a twin consumes
  // one or the person sends anything else.
  let pending: string[] = [];
  let model: string | undefined;
  let compactedAt: number | undefined;
  // PC1: a typed prompt whose entry emitted no turn hands its start to the
  // next turn emitted, so what follows it is still its stretch.
  let carried: { key: string; at?: number; sentAt?: number } | undefined;
  // P8 lane S3: the file line of each typed prompt's start, by the turn it tags
  // (a carried start tags a later entry's turn; its line is the prompt's own).
  let carriedLine = -1;
  const promptLines: { turn: number; line: number }[] = [];
  const held: Record<string, number> = Object.create(null) as Record<string, number>;
  const lines = raw.split("\n");
  for (let lineNo = 0; lineNo < lines.length; lineNo++) {
    const line = lines[lineNo]!;
    if (line.trim().length === 0) continue;
    let entry: Record<string, unknown>;
    try {
      entry = JSON.parse(line) as Record<string, unknown>;
    } catch {
      corrupt += 1;
      continue;
    }
    // A line that parses to something that is not an object (`null`, a number,
    // an array) is not an entry, and reading a field off it would THROW — the
    // one thing this file promises not to do (review m5; master had the same
    // hole). Counted with the unparseable lines, never silently swallowed.
    if (!isEntry(entry)) {
      corrupt += 1;
      continue;
    }
    // A COMPACTION'S MARK (part C, 2026-10-19): the newest one wins. Not a
    // turn; nothing else is read off it.
    if (entry["type"] === "system" && entry["subtype"] === "compact_boundary" && entry["isSidechain"] !== true) {
      const when = typeof entry["timestamp"] === "string" ? Date.parse(entry["timestamp"]) : Number.NaN;
      if (Number.isFinite(when) && (compactedAt === undefined || when > compactedAt)) compactedAt = when;
      continue;
    }
    // A prompt typed while the model worked: a turn of its own, where it
    // stands in the file. A twin written later is skipped below, so the first
    // appearance is the one kept and the list only grows.
    if (entry["type"] === "attachment") {
      const queued = queuedPromptOf(entry);
      if (queued === undefined) continue;
      ordinal += 1;
      const pieces = blocksOf(queued, "user", "human");
      const said = typedText(pieces);
      if (said.length > 0) pending.push(said);
      // PC1: the prompt hook DOES fire for an absorbed prompt (review of #969,
      // measured). Tagged so the marker it wrote binds HERE and vouches for
      // nothing later: never a start, it rides with its turn.
      // Its line is stamped when it was TYPED, not when the turn took it in
      // (measured, NOTES 2026-12-22): the pause it was typed in is read by that.
      const sentAt = typeof entry["timestamp"] === "string" ? Date.parse(entry["timestamp"]) : Number.NaN;
      let absorbed: TranscriptTurn["absorbed"] = {
        key: promptKey(said),
        ...(Number.isFinite(sentAt) ? { sentAt } : {}),
        ...(typeof entry["cwd"] === "string" ? { cwd: entry["cwd"] } : {}),
      };
      for (const piece of pieces) {
        if (piece.text.trim().length === 0) continue;
        if (absorbed !== undefined) {
          promptLines.push({ turn: turns.length, line: lineNo });
          turns.push({ role: "user", text: piece.text, source: piece.source, entry: ordinal, absorbed });
          absorbed = undefined;
          continue;
        }
        turns.push({ role: "user", text: piece.text, source: piece.source, entry: ordinal });
      }
      continue;
    }
    const message = entry["message"] as Record<string, unknown> | undefined;
    const role = (message?.["role"] ?? entry["role"]) as unknown;
    if (role !== "user" && role !== "assistant") continue;
    // A LINE OF A KIND THIS READER DOES NOT KNOW holds its places and says
    // nothing (`isTurnEntry`, 2026-11-28).
    const isHeld = !isTurnEntry(entry);
    if (isHeld) {
      const kind = heldTypeOf(entry);
      held[kind] = (held[kind] ?? 0) + 1;
    }
    const content = message?.["content"] ?? entry["content"];
    const author = entryAuthor(entry, role);
    // Which model answered: the newest real assistant entry wins, so a
    // mid-session /model switch shows up at the next read.
    if (!isHeld && role === "assistant" && author !== "host" && entry["isSidechain"] !== true) {
      const said = message?.["model"];
      if (typeof said === "string" && said.length > 0) model = said;
    }
    // The host's own lines keep only what is refused (and so counted); their
    // text enters no turn (`hostRecord`).
    const all = blocksOf(content, role, author);
    // Plumbing on such a line enters no turn either (2026-11-03): it was
    // `injected` and dropped here before, and the turn list a live session's
    // cursor indexes must not grow across an upgrade.
    const pieces = role === "user" && hostRecord(entry) ? all.filter((p) => p.source !== "injected" && p.source !== "plumbing") : all;
    // A twin, if the host ever writes one, is the person's NEXT sent entry: the
    // same words, marked queued. Anything else the person sends closes the
    // window. Assistant lines do not: the turn goes on after the attachment.
    if (role === "user" && author === "human" && pending.length > 0) {
      const twin = entry["promptSource"] === "queued" ? pending.indexOf(typedText(pieces)) : -1;
      if (twin !== -1) {
        pending.splice(twin, 1);
        continue;
      }
      pending = [];
    }
    ordinal += 1;
    if (isHeld) {
      // One empty `plumbing` place for each turn the old reading emitted here:
      // same count, same order, so a cursor written before the change still
      // points between the same two real turns. No text, no calls, no recall.
      for (const piece of pieces) {
        if (piece.text.trim().length === 0) continue;
        turns.push({ role, text: "", source: "plumbing", entry: ordinal });
      }
      continue;
    }
    // PC1: a typed prompt's start tags the first turn this entry emits.
    let start: { key: string; at?: number; sentAt?: number } | undefined = carried;
    let startLine = carriedLine;
    carried = undefined;
    if (role === "user") {
      const key = promptStartKey(entry, author, pieces);
      if (key !== null) {
        const when = typeof entry["timestamp"] === "string" ? Date.parse(entry["timestamp"]) : Number.NaN;
        const sent = sentAtOf(entry, when);
        start = {
          key,
          ...(Number.isFinite(when) ? { at: when } : {}),
          ...(sent === undefined ? {} : { sentAt: sent }),
        };
        startLine = lineNo;
      }
    }
    for (const piece of pieces) {
      // A recall call is the assistant's turn, kept as EVIDENCE beside the
      // turn list rather than in it (see `Expansion`). Only the assistant
      // calls tools; a user-role block never carries one.
      if (piece.expansion !== undefined && role === "assistant" && piece.expansion.length > 0) {
        expansions.push({ atTurn: turns.length, ids: piece.expansion });
      }
      // Every call, for noticing (`ToolCall`): the assistant's own, not a
      // sidechain's, not a line the host synthesised.
      if (piece.call !== undefined && role === "assistant" && author !== "host" && entry["isSidechain"] !== true) {
        toolCalls.push({ ...piece.call, atTurn: turns.length });
      }
      if (piece.text.trim().length === 0) continue;
      if (start !== undefined) {
        promptLines.push({ turn: turns.length, line: startLine });
        turns.push({ role, text: piece.text, source: piece.source, entry: ordinal, prompt: start });
        start = undefined;
        continue;
      }
      turns.push({ role, text: piece.text, source: piece.source, entry: ordinal });
    }
    carried = start;
    carriedLine = start === undefined ? -1 : startLine;
  }
  return {
    turns,
    ok: true,
    reason: "read",
    corrupt,
    expansions,
    toolCalls,
    ...(model === undefined ? {} : { model }),
    ...(compactedAt === undefined ? {} : { compactedAt }),
    ...(Object.keys(held).length === 0 ? {} : { held }),
    promptLines,
  };
}

/**
 * The prompt of a `queued_command` attachment the PERSON typed mid-turn, or
 * undefined. Host-queued work (task notifications, hand-backs, anything
 * `isMeta`) and other modes (`bash`, …) are not the person speaking to the
 * model. `prompt` is a string, or content blocks when an image was pasted.
 */
export function queuedPromptOf(entry: Record<string, unknown>): unknown {
  const att = entry["attachment"];
  if (!isEntry(att) || att["type"] !== "queued_command" || att["commandMode"] !== "prompt") return undefined;
  if (att["isMeta"] === true || entry["isMeta"] === true) return undefined;
  const origin = att["origin"];
  if (!isEntry(origin) || origin["kind"] !== "human") return undefined;
  const prompt = att["prompt"];
  return typeof prompt === "string" || Array.isArray(prompt) ? prompt : undefined;
}

/** What the person said in one entry, whitespace collapsed, for matching a queued prompt to its twin. */
function typedText(pieces: readonly Piece[]): string {
  return pieces
    .filter((p) => p.source === "conversation")
    .map((p) => p.text)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

type Piece = { text: string; source: TurnSource; expansion?: string[]; call?: { id: string; name: string; arg?: string } };

/**
 * One text block, classified and — where it carries peer messages — attributed.
 *
 * Peer rewriting applies to user-role text only, because that is the only role
 * the host delivers a peer message in, and it never overrides `foreign` or
 * `ritual`: those two are refusals, and a refused block is not made keepable by
 * containing a quotation. A block that is ONLY a peer message becomes
 * `injected` — kept in capture (it is real experience), out of pacing (nobody
 * in this session spoke). A MIXED block stays `conversation`: the owner did
 * speak in that turn, and the label separates the two voices inside it.
 */
function pieceOf(text: string, role: "user" | "assistant", author: EntryAuthor): Piece {
  // Master's rule, shared by both roles and unchanged: foreign → ritual →
  // injected → conversation, from the text alone.
  const source = classifyBlock(text);
  // THE ORDER IS THE RULE (B1). The two refusals come first whatever the
  // metadata says: an `isMeta` Stop-hook block read as `injected` would ENTER
  // capture, which is G11 broken by a step meant only to keep it out of pacing.
  if (source === "foreign" || source === "ritual") return { text, source };
  // A DREAM'S WORDS (2026-09-26): the bundle a dreamer was shown, or the
  // hand-back its background agent sends home — which this host delivers into
  // the parent's transcript user-role (`isMeta`, origin `peer`) and would read
  // as `injected`, kept. Refused by the mark, whoever wrote the entry and in
  // either role, so a dream never reaches the sweep (`core/dream/mark.ts`).
  if (carriesDreamMark(text)) return { text, source: "dream" };
  // THE ASSISTANT'S TEXT IS NEVER RECLASSIFIED BY A MARKER (review m2): its own
  // replies add pacing bytes and earn recall credit exactly as on master. The one change is
  // an entry the host SYNTHESISED as the assistant (an API error), which the
  // metadata names.
  if (role !== "user") return { text, source: author === "host" ? "injected" : source };
  if (author === "host") {
    if (OWN_ASK.test(text.trimStart())) return { text, source: "ritual" };
    if (plumbingFramed(text)) return { text, source: "plumbing" };
    // Kept in capture — a hand-back or a notification is real experience — and
    // out of pacing, because nobody in this session typed it. The peer rewrite
    // still applies, so a wrapper is labelled rather than read as the owner.
    const attributed = attributePeers(text);
    return { text: attributed.peers > 0 ? attributed.text : text, source: "injected" };
  }
  // The person typed it. Metadata answers, and the text markers — which exist
  // for entries that carry none — do not get a second vote: a pasted
  // `<system-reminder>` is still something the person pasted. A block that is
  // NOTHING but a peer wrapper is still `injected` whatever the entry claims —
  // the peer rule predates the metadata and is kept whole.
  if (author === "human") {
    const attributed = attributePeers(text);
    const peerOnly = attributed.peers > 0 && !attributed.ownerText;
    return { text: attributed.text, source: peerOnly ? "injected" : "conversation" };
  }
  // No metadata: our own ask behind a host frame is still ours (only FRAMED —
  // a bare opener may be the person quoting it), then master's rule, plus the
  // anchored host frames.
  if (OWN_ASK_FRAMED.test(text.trimStart())) return { text, source: "ritual" };
  if (plumbingFramed(text)) return { text, source: "plumbing" };
  if (source === "conversation" && hostFramed(text)) return { text, source: "injected" };
  const attributed = attributePeers(text);
  if (attributed.peers === 0) return { text, source };
  return { text: attributed.text, source: attributed.ownerText ? "conversation" : "injected" };
}

/** One transcript entry's content, flattened into typed pieces. */
function blocksOf(content: unknown, role: "user" | "assistant", author: EntryAuthor): Piece[] {
  if (typeof content === "string") {
    return [pieceOf(content, role, author)];
  }
  if (!Array.isArray(content)) return [];
  const out: Piece[] = [];
  for (const block of content) {
    if (block === null || typeof block !== "object") continue;
    const b = block as Record<string, unknown>;
    const type = b["type"];
    if (type === "text" && typeof b["text"] === "string") {
      out.push(pieceOf(b["text"], role, author));
      continue;
    }
    // Everything below is the DECLARED blind spot, tagged rather than dropped
    // here so the drop happens at `remember/`'s one rule (`enters`).
    if (type === "tool_use") {
      const name = b["name"];
      const expansion =
        typeof name === "string" && RECALL_TOOL_NAME.test(name) ? expansionIdsOf(b["input"]) : undefined;
      const id = b["id"];
      const arg = typeof name === "string" ? toolCallArg(name, b["input"]) : undefined;
      const call =
        typeof name === "string" && typeof id === "string" && id.length > 0
          ? { id, name, ...(arg === undefined ? {} : { arg }) }
          : undefined;
      out.push({
        text: "",
        source: "tool",
        ...(expansion === undefined ? {} : { expansion }),
        ...(call === undefined ? {} : { call }),
      });
    } else if (type === "tool_result") {
      out.push({ text: "", source: "tool" });
    } else if (type === "image") {
      out.push({ text: "", source: "image" });
    } else if (type === "document") {
      out.push({ text: "", source: "file" });
    }
  }
  return out;
}

// ── the wake's arrival ──────────────────────────────────────────────────────
//
// A SECOND, DELIBERATELY SEPARATE PASS over the same file, for the one question
// `parseTranscript` refuses to answer: did the wake this system printed at
// SessionStart actually reach the session's context?
//
// `parseTranscript` skips hook attachments because injected context is not
// conversation (it reads only the person's queued prompts). The check below wants the
// opposite half of the file: the host records a SessionStart hook's output as an
// entry of its own (`type: "attachment"`, `attachment.type: "hook_success"`),
// carrying what the hook PRINTED (`stdout`) beside what the host says it
// INJECTED (`content`). Measured 2026-09-17 on Claude Code 2.1.274: that entry
// is line 3 of a fresh session's file, before the first user message, and both
// wake sentinels stand inside it.
//
// Several hooks run on the same event and each leaves its own attachment, so the
// match is on the command line, not on the event name alone.

/**
 * **CAL.** How much of the file's head this reader will look at, and why the
 * numbers are 256 KiB and 40 lines.
 *
 * The attachment arrives before the first user message — line 3 in the measured
 * case — so the answer is always in the first handful of entries, while the file
 * itself grows to megabytes over a long session. Both bounds are belt and
 * braces: the byte bound caps what is read off disk and parsed no matter how
 * long one line is, the line bound caps the work when the lines are short. A
 * wake is ~9 KB and appears twice in the attachment (printed and injected), so
 * 256 KiB leaves room for that entry plus every other hook's on the same event.
 *
 * A file bigger than the bound is READ SHORT, never wholly; the last line of a
 * short read is dropped, because it is cut mid-JSON by construction.
 */
export const WAKE_HEAD_MAX_BYTES = 256 * 1024;
export const WAKE_HEAD_MAX_LINES = 40;

/**
 * THIS PACKAGE'S HOOK, as it appears in the host's record of the command it ran.
 * Other hooks on the same event leave their own attachments; without this every
 * SessionStart hook on the machine would answer for the wake.
 *
 * Two spellings, because there are two ways this package is wired: the source
 * path (what the owner's host runs, and what the 2026-09-17 measurement read off
 * a live transcript) and the `counterparts-hook` bin `package.json` installs. A
 * THIRD is possible and unmeasured — a compiled binary under some other name —
 * and the cost of missing it is a session that reads `not-found`, which is
 * INTERFACE-GAPS §11's residual.
 */
export const COUNTERPARTS_HOOK_COMMAND = /(adapters[/\\]claude-code[/\\]bin[/\\]hook\.js|claude-code[/\\]bin[/\\]hook\.ts)(?=$|["'\s])|counterparts-hook/;

/**
 * The wake's two sentinels, recognised INSIDE a larger string rather than as a
 * whole line: what the host recorded may be the injected block (the wake plus
 * the first-launch question) or, on a day that carried a notice, the JSON
 * envelope the hook printed. The sentinel survives JSON escaping unchanged — it
 * holds no quote, backslash or newline — so one substring search answers both
 * forms. `[^>]*` cannot run past the comment's own close.
 *
 * They are a SECOND spelling of `self/briefing.ts`'s `OPEN_RE`/`SENTINEL_RE`,
 * which are not exported and live in the core this adapter may not reach into. A
 * core that exported them is the ask INTERFACE-GAPS §11 records; until then the anchors
 * are written so that a match is the sentinel string byte for byte.
 */
const WAKE_HEAD_PREFIX = "<!-- counterparts:wake ";
const WAKE_TAIL_PREFIX = "<!-- counterparts:wake/end ";
const WAKE_HEAD_SENTINEL = /^<!-- counterparts:wake [^>\n]*elements=(\d+) bytes=(\d+) -->/;
const WAKE_TAIL_SENTINEL = /^<!-- counterparts:wake\/end [^>\n]*elements=(\d+) bytes=(\d+) -->/;

/**
 * **CAL.** The longest a sentinel may be. It is one line of `day=`, one `lane=`
 * per lane, `elements=` and `bytes=` — about 120 bytes on this store's widest
 * day, and the cap is what keeps the search LINEAR: the anchored regex above
 * only ever runs against a slice this long, so no amount of poisoned memory text
 * can make it backtrack across the transcript.
 */
const SENTINEL_MAX_BYTES = 400;

/** What one sentinel said, or that it was not there. Numbers and flags only. */
export interface SentinelSighting {
  readonly present: boolean;
  readonly elements: number | null;
  readonly bytes: number | null;
  /**
   * True when the sentinel is the one the session was told to expect, byte for
   * byte. The comparison happens HERE so the matched text never leaves this
   * function: a sentinel is found inside a bundle of memories, and the text
   * around it is the owner's.
   */
  readonly matchesExpected: boolean;
}

const ABSENT: SentinelSighting = {
  present: false,
  elements: null,
  bytes: null,
  matchesExpected: false,
};

/**
 * Find one sentinel and report what it said. Linear in the length of `text`.
 *
 * **The search is `indexOf`, not the regex.** The regexes above used to be run
 * against the whole attachment with a leading `[^>]*`, which backtracks
 * quadratically: an adversarial body holding thousands of "<!-- counterparts:wake"
 * prefixes with no `>` between them measured 680 ms at 200 KB, four times per
 * attachment, inside `UserPromptSubmit`. So the literal prefix is located with
 * `indexOf`, a single line of at most `SENTINEL_MAX_BYTES` is cut from there,
 * and the anchored regex runs on that slice alone. Every prefix is tried, in
 * order — capping the attempts would let a poisoned body hide the real sentinel
 * behind a few hundred fakes.
 *
 * **A match that IS the expectation wins over an earlier one that is not**, for
 * the same reason: a memory whose body opens a sentinel it never closes would
 * otherwise stand in front of the real one and turn a delivered wake into a
 * `mismatch`. The first match is the answer only when nothing matches exactly.
 *
 * **The line is not sought, only the window** (2026-09-20, finding 7). This
 * loop used to cut its slice at `text.indexOf("\n", from)`, and `indexOf` costs
 * the distance it travels: a body of unterminated prefixes puts the next
 * newline at the far end for every one of them, so the search was quadratic
 * after all — 1.4 ms at 1,000 prefixes, 109 ms at 16,000, nearly four times the
 * cost for twice the input. The anchored regexes exclude `\n` themselves, so
 * cutting at `SENTINEL_MAX_BYTES` alone yields the identical match and makes
 * every iteration cost the same bounded amount. The test that claimed this
 * property was asserting a wall clock and never measured the growth.
 */
function sight(prefix: string, re: RegExp, text: string, expected: string | null): SentinelSighting {
  let first: SentinelSighting | null = null;
  let from = text.indexOf(prefix);
  while (from !== -1) {
    const end = Math.min(text.length, from + SENTINEL_MAX_BYTES);
    const m = re.exec(text.slice(from, end));
    if (m !== null) {
      const matchesExpected = expected !== null && m[0] === expected;
      const seen: SentinelSighting = {
        present: true,
        elements: Number(m[1]),
        bytes: Number(m[2]),
        matchesExpected,
      };
      if (matchesExpected) return seen;
      if (first === null) first = seen;
    }
    from = text.indexOf(prefix, from + 1);
  }
  return first ?? ABSENT;
}

/**
 * What the head of one transcript says about the wake's arrival. Counts, flags
 * and the sentinel lines — never a byte of the bundle itself.
 */
export interface WakeArrival {
  /** `not-read` when nobody asked for a read (no expectation to test). */
  readonly reason: "read" | "absent" | "unreadable" | "not-read";
  /** True when THIS package's SessionStart attachment was found in the head. */
  readonly found: boolean;
  /** The sentinels as they stand in what the host says it INJECTED. */
  readonly head: SentinelSighting;
  readonly tail: SentinelSighting;
  /** The same two in what the hook PRINTED — the truncation test needs both. */
  readonly headPrinted: SentinelSighting;
  readonly tailPrinted: SentinelSighting;
  /**
   * TRUE when the attachment carried a `content` string at all.
   *
   * `content` is a field of the host's private transcript format, measured once
   * on Claude Code 2.1.274; it is not a contract. A build that renames it, drops
   * it or sets it null leaves nothing to judge delivery from, and reading that
   * absence as an empty injection would make every session report the one word
   * that means v1's eleven-day silent-loss bug is back. An empty string that is
   * PRESENT is a different fact, and this flag keeps them apart.
   */
  readonly contentRecorded: boolean;
  /** Measured lengths of the two strings, in bytes, for the declared numbers. */
  readonly contentBytes: number;
  readonly stdoutBytes: number;
  readonly linesRead: number;
  readonly bytesRead: number;
  /** Lines in the head that were not JSON. Counted, never silently swallowed. */
  readonly corrupt: number;
}

export const NO_ARRIVAL: WakeArrival = {
  reason: "not-read",
  found: false,
  head: ABSENT,
  tail: ABSENT,
  headPrinted: ABSENT,
  tailPrinted: ABSENT,
  contentRecorded: false,
  contentBytes: 0,
  stdoutBytes: 0,
  linesRead: 0,
  bytesRead: 0,
  corrupt: 0,
};

/**
 * Read at most `WAKE_HEAD_MAX_BYTES` from the front of a file. One open, one
 * read, one close, and null on any failure at all — this runs on the prompt
 * path, where a throw would cost the turn its recall.
 *
 * **Regular files only, checked three ways.** The path arrives in the host's
 * payload, and `openSync` on a FIFO BLOCKS until somebody opens the other end —
 * which would hang `UserPromptSubmit` until the host's own hook timeout. So the
 * path is `stat`ed first (following symlinks, so a link to a FIFO is caught),
 * opened with `O_NONBLOCK` so even a FIFO that appeared in between returns
 * immediately, and `fstat`ed on the descriptor actually opened, which is the one
 * check no rename can race.
 */
function readHead(path: string, maxBytes: number): { text: string; bytes: number } | null {
  let fd: number | undefined;
  try {
    if (!statSync(path).isFile()) return null;
    fd = openSync(path, FS.O_RDONLY | FS.O_NONBLOCK);
    if (!fstatSync(fd).isFile()) return null;
    const buf = Buffer.allocUnsafe(maxBytes);
    const read = readSync(fd, buf, 0, maxBytes, 0);
    // `bytes` is what came off the disk; `text.length` is characters, and the
    // two differ on any file with a multi-byte character in its head.
    return { text: buf.toString("utf8", 0, read), bytes: read };
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        /* a descriptor we cannot close is not a reason to fail a hook */
      }
    }
  }
}

/**
 * Find this package's SessionStart attachment in the head of a transcript and
 * report what its two sentinels say.
 *
 * Nothing here throws, for the same reason nothing else in this file does: the
 * caller is a hook, and a hook may not fail the host (CONTRACT §5 G2).
 */
export function readWakeArrival(
  path: string | undefined,
  opts: {
    readonly maxBytes?: number;
    readonly maxLines?: number;
    /** Overridable so a test can name a different hook's command. */
    readonly command?: RegExp;
    /**
     * The tail sentinel this session was told to expect. It is compared inside
     * `sight()` and the comparison's ANSWER comes back; the matched text does
     * not, so no byte of the bundle can reach a caller (review MINOR 2).
     */
    readonly expect?: string | null;
  } = {},
): WakeArrival {
  if (path === undefined || path.trim().length === 0) return { ...NO_ARRIVAL, reason: "absent" };
  if (!existsSync(path)) return { ...NO_ARRIVAL, reason: "absent" };
  const maxBytes = opts.maxBytes ?? WAKE_HEAD_MAX_BYTES;
  const maxLines = opts.maxLines ?? WAKE_HEAD_MAX_LINES;
  const command = opts.command ?? COUNTERPARTS_HOOK_COMMAND;
  const head = readHead(path, maxBytes);
  if (head === null) return { ...NO_ARRIVAL, reason: "unreadable" };
  // A read that filled the buffer was almost certainly cut mid-line, and half a
  // line is not JSON. Dropping the last one costs nothing: the answer sits in
  // the first few entries or it is not in the head at all.
  const lines = head.text.split("\n");
  if (head.bytes >= maxBytes && lines.length > 1) lines.pop();
  let corrupt = 0;
  let linesRead = 0;
  for (const line of lines) {
    if (linesRead >= maxLines) break;
    if (line.trim().length === 0) continue;
    linesRead += 1;
    let entry: Record<string, unknown>;
    try {
      entry = JSON.parse(line) as Record<string, unknown>;
    } catch {
      corrupt += 1;
      continue;
    }
    if (!isEntry(entry)) {
      corrupt += 1;
      continue;
    }
    if (entry["type"] !== "attachment") continue;
    const att = entry["attachment"];
    if (att === null || typeof att !== "object" || Array.isArray(att)) continue;
    const a = att as Record<string, unknown>;
    if (a["type"] !== "hook_success" || a["hookEvent"] !== "SessionStart") continue;
    if (typeof a["command"] !== "string" || !command.test(a["command"])) continue;
    const contentRecorded = typeof a["content"] === "string";
    const content = contentRecorded ? (a["content"] as string) : "";
    const stdout = typeof a["stdout"] === "string" ? a["stdout"] : "";
    const expect = opts.expect ?? null;
    return {
      reason: "read",
      found: true,
      head: sight(WAKE_HEAD_PREFIX, WAKE_HEAD_SENTINEL, content, null),
      tail: sight(WAKE_TAIL_PREFIX, WAKE_TAIL_SENTINEL, content, expect),
      headPrinted: sight(WAKE_HEAD_PREFIX, WAKE_HEAD_SENTINEL, stdout, null),
      tailPrinted: sight(WAKE_TAIL_PREFIX, WAKE_TAIL_SENTINEL, stdout, expect),
      contentRecorded,
      contentBytes: Buffer.byteLength(content, "utf8"),
      stdoutBytes: Buffer.byteLength(stdout, "utf8"),
      linesRead,
      bytesRead: head.bytes,
      corrupt,
    };
  }
  return { ...NO_ARRIVAL, reason: "read", linesRead, bytesRead: head.bytes, corrupt };
}

// ── the host's cut, on our own tool results ─────────────────────────────────
//
// A THIRD PASS (2026-10-09, U14 item 3), for the nightly run: did the host cut
// any of THIS package's tool results before the model read them?
//
// Claude Code saves a tool result past its line (50,000 characters today, and
// lower whenever a remote flag says so) to a file and hands the model a 2 KB
// preview in its place. The headless run cannot open that file. 0.3.12 keeps
// every result under 40,000 (`fit/TOOL_RESULT_CEILING`), but a lowered line
// would put the night back to reading through a keyhole with every count
// green — the MCP server cannot see what the host did after it answered. The
// host's record of the session can: the transcript holds each tool result as
// the model saw it, preview and all.
//
// THE MARKERS, read from Claude Code 2.1.295's own code (2026-10-09). Each is
// what the host puts IN PLACE of a result, so each is matched where the host
// puts it — at the start of the result (the first three) or at its very end
// (the last) — and only on a `tool_result` block whose call was ours:
//
//   - `persisted`: `<persisted-output>`, then "Output too large (51.5KB). Full
//     output saved to: …" (or "Output exceeded the … persist limit; only the
//     first … were saved to: …"), then "Preview (first 2KB):" and the preview,
//     then `</persisted-output>`. The one the nights of 10-01 to 10-07 met.
//   - `unsaved`: `<truncated-output>`, then "Output too large (…). It could
//     not be saved, so only the first … are shown" — the same line, when the
//     save failed.
//   - `tokens`: "Error: result (51,306 characters) exceeds maximum allowed
//     tokens. Output has been saved to …" (or "Failed to save output to
//     file: …") — an MCP result past `MAX_MCP_OUTPUT_TOKENS`.
//   - `token-cut`: the result cut short, with "[OUTPUT TRUNCATED - exceeded
//     25000 token limit]" and "The tool output was truncated. …" after it —
//     the same line, when the host keeps no files.
//
// A SECOND PLACE THE HOST CUTS (review of #330): besides each result's own
// line, 2.1.295 has a budget for ALL the results answering one assistant turn
// (200,000 characters, behind a remote flag). Past it, the largest are swapped
// for the same `<persisted-output>` preview — but at request time: the
// result's own line in the transcript stays WHOLE, and the swap is written as
// a line of its own, `{"type":"content-replacement","replacements":[{"kind":
// "tool-result","toolUseId":…,"replacement":…}]}`, which resume replays. So
// those lines are read too, the replacement judged by the same anchors, and
// such a cut is shaped `turn-budget`: several results at once, not one too
// long. Each call is counted once, however many lines speak of it.
//
// ANCHORED, NEVER A SUBSTRING (the morning of 2026-10-09): a search of a
// night's transcript for "Output too large" found two hits that were memories
// QUOTING that very check, inside our own result. A memory's words sit inside
// the result's JSON, never at its start or its end; and a quote in the model's
// own text, or in another tool's result, is not one of our results at all.

/** How the host cut a result, by the marker it left (see above). */
export type SpillShape = "persisted" | "unsaved" | "tokens" | "token-cut" | "turn-budget";

/** One of our results the host cut. Names, a shape and a size — never the saved file's path, never a byte of the result. */
export interface Spill {
  /** The tool as the host names it (`mcp__counterparts__dream`). */
  readonly tool: string;
  /** The call's `phase` argument, when it had one (`begin`, `part`). */
  readonly phase: string | null;
  readonly shape: SpillShape;
  /** The size the host said ("51.5KB", "51,306 characters"), when it said one. */
  readonly said: string | null;
  /** The call's `part` argument (phase `part`), when it had one — which later part was cut. */
  readonly part?: number | null;
  /** The call's `dream` argument, when it had one. */
  readonly dream?: string | null;
}

/** One of our results the host delivered WHOLE — named like a spill, so a cut part fetched again can be told from one never seen. */
export interface ToolDelivery {
  readonly tool: string;
  readonly phase: string | null;
  readonly part: number | null;
  readonly dream: string | null;
}

/** What one transcript says about the host's cut. Counts and the spills; nothing else. */
export interface ToolSpills {
  readonly reason: "read" | "absent" | "unreadable";
  /** Our tool results the pass found, cut or not. */
  readonly results: number;
  readonly spills: readonly Spill[];
  /** Our results that came through uncut (Lane 0, 2026-10-10: a spilled dream part fetched again is delivered). */
  readonly whole?: readonly ToolDelivery[];
  /** Lines that were not JSON. Counted, never silently swallowed. */
  readonly corrupt: number;
  /** True when the file was longer than the pass reads: the counts are a floor. */
  readonly short: boolean;
}

/** THIS package's tools, as the host names them. */
export const COUNTERPARTS_TOOL = /^mcp__counterparts__/;

/**
 * **CAL.** How much of a child's output the pass reads (`child.ts`'s
 * `OUTPUT_MAX_BYTES` is the same number). A night's run is a few bundles of
 * under 40,000 characters each, each said more than once — a megabyte or two.
 * 64 MiB is far past any night and still a bound.
 */
export const SPILL_MAX_BYTES = 64 * 1024 * 1024;

const PERSISTED = /^<persisted-output>[ \t]*\r?\n(?:Output too large \(([^)\n]{1,40})\)\. Full output saved to: |Output exceeded the [^\n]{1,40} persist limit; only the first )/;
const UNSAVED = /^<truncated-output>[ \t]*\r?\nOutput too large \(([^)\n]{1,40})\)\. It could not be saved, so only the first /;
/** The count is the host's `toLocaleString()`: "51,306", "51.306" or "51 306" by the machine's locale. */
const TOKENS = /^Error: result \((\d[\d.,'   ]{0,19} characters)[^)\n]{0,80}\) exceeds maximum allowed tokens\. (?:Output has been saved to |Failed to save output to file: )/;
/**
 * The `token-cut` trailer, at the very end, with the REAL line breaks the host
 * writes around its bracket: inside our result's JSON a quoted line break is
 * the two characters `\n`, so no memory quoting the trailer can match it.
 */
const TOKEN_CUT = /\n[ \t]*\[OUTPUT TRUNCATED - exceeded \d{1,9} token limit\][ \t]*\r?\n\s*The tool output was truncated\.[^\n]{0,400}$/;
/** How near the end the `token-cut` trailer must start: it is about 300 characters long. */
const TOKEN_CUT_TAIL = 800;

/**
 * THE HOST'S MARKER on one `tool_result`'s content, or null. The content is a
 * string or a list of blocks; the start-anchored markers are read off the
 * first text, the end-anchored one off the last.
 */
export function spillOf(content: unknown): { shape: SpillShape; said: string | null } | null {
  const texts: string[] =
    typeof content === "string"
      ? [content]
      : Array.isArray(content)
        ? (content as unknown[]).flatMap((b) => (isEntry(b) && b["type"] === "text" && typeof b["text"] === "string" ? [b["text"]] : []))
        : [];
  const first = texts[0];
  const last = texts[texts.length - 1];
  if (first === undefined || last === undefined) return null;
  const head = first.trimStart();
  let m = PERSISTED.exec(head);
  if (m !== null) return { shape: "persisted", said: m[1] ?? null };
  m = UNSAVED.exec(head);
  if (m !== null) return { shape: "unsaved", said: m[1] ?? null };
  m = TOKENS.exec(head);
  if (m !== null) return { shape: "tokens", said: m[1] ?? null };
  if (TOKEN_CUT.test(last.slice(-TOKEN_CUT_TAIL))) return { shape: "token-cut", said: null };
  return null;
}

/**
 * THE PASS, on a transcript's text: every assistant `tool_use` of ours, by id,
 * then every `tool_result` answering one, judged by `spillOf` — and every
 * `content-replacement` line's swap of one (the per-turn budget, above).
 * One result and at most one spill per call id. Exported so the rule is
 * testable without a file. Never throws.
 */
export function parseToolSpills(raw: string, opts: { readonly tool?: RegExp } = {}): { results: number; spills: Spill[]; whole: ToolDelivery[]; corrupt: number } {
  const ours = opts.tool ?? COUNTERPARTS_TOOL;
  const calls = new Map<string, { tool: string; phase: string | null; part: number | null; dream: string | null }>();
  const answered = new Set<string>();
  const cutIds = new Set<string>();
  const spills: Spill[] = [];
  let corrupt = 0;
  const judge = (id: string, content: unknown, budget: boolean): void => {
    const call = calls.get(id);
    if (call === undefined) return;
    answered.add(id);
    if (cutIds.has(id)) return;
    const cut = spillOf(content);
    if (cut === null) return;
    cutIds.add(id);
    spills.push({ tool: call.tool, phase: call.phase, shape: budget ? "turn-budget" : cut.shape, said: cut.said, part: call.part, dream: call.dream });
  };
  for (const line of raw.split("\n")) {
    if (line.trim().length === 0) continue;
    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch {
      corrupt += 1;
      continue;
    }
    if (!isEntry(entry)) {
      corrupt += 1;
      continue;
    }
    // The per-turn budget's swap, on a line of its own (see above).
    if (entry["type"] === "content-replacement") {
      const swaps = entry["replacements"];
      for (const r of Array.isArray(swaps) ? (swaps as unknown[]) : []) {
        if (isEntry(r) && r["kind"] === "tool-result" && typeof r["toolUseId"] === "string") judge(r["toolUseId"], r["replacement"], true);
      }
      continue;
    }
    const message = entry["message"];
    const content = isEntry(message) ? message["content"] : undefined;
    if (!Array.isArray(content)) continue;
    for (const block of content as unknown[]) {
      if (!isEntry(block)) continue;
      const id = block["id"];
      const name = block["name"];
      if (block["type"] === "tool_use" && typeof id === "string" && typeof name === "string" && ours.test(name)) {
        const input = block["input"];
        const arg = (k: string): unknown => (isEntry(input) ? input[k] : undefined);
        const part = arg("part");
        const dream = arg("dream");
        calls.set(id, {
          tool: name,
          phase: typeof arg("phase") === "string" ? (arg("phase") as string) : null,
          part: typeof part === "number" && Number.isInteger(part) ? part : typeof part === "string" && /^\d+$/.test(part) ? Number(part) : null,
          dream: typeof dream === "string" ? dream : null,
        });
        continue;
      }
      const answers = block["tool_use_id"];
      if (block["type"] !== "tool_result" || typeof answers !== "string") continue;
      judge(answers, block["content"], false);
    }
  }
  // Delivered whole: answered, and not cut by the end of the pass (a
  // turn-budget swap can arrive on a later line than the result it swaps).
  const whole: ToolDelivery[] = [];
  for (const id of answered) {
    if (cutIds.has(id)) continue;
    const call = calls.get(id);
    if (call !== undefined) whole.push({ tool: call.tool, phase: call.phase, part: call.part, dream: call.dream });
  }
  return { results: answered.size, spills, whole, corrupt };
}

// The nightly run once found its child's transcript under the host's
// `projects/` directory and read it here (`readToolSpills`,
// `hostTranscriptPath`, 2026-10-09). Removed 2026-10-12: the run reads the
// child's own `stream-json` output instead (`night-run.ts#readNightSpills`),
// so nothing under `~/.claude/projects` is listed or opened by this package.

/**
 * WHAT ONE CHILD SPENT (2026-10-21 in `tools/harness/usage.ts`; here since
 * 2026-10-23, where the night reads its children's `stream-json`): the last
 * `result` line's `usage` and `total_cost_usd`. Null when it said none — no
 * result line (a child stopped mid-stream, one retried without the stream), or
 * one without `usage`. A field it left out counts 0. Pure; never throws.
 */
export function childUsage(output: string | undefined): NightTokens | null {
  const n = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : 0);
  for (const line of (output ?? "").split("\n").reverse()) {
    if (!line.includes('"result"')) continue;
    try {
      const o = JSON.parse(line) as { type?: unknown; usage?: unknown; total_cost_usd?: unknown };
      if (o === null || typeof o !== "object" || o.type !== "result") continue;
      if (o.usage === null || typeof o.usage !== "object" || Array.isArray(o.usage)) continue;
      const u = o.usage as Record<string, unknown>;
      // Usage with no count in it said nothing: null, never "0 tokens" (review of C1).
      const counts = ["input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"];
      if (!counts.some((k) => typeof u[k] === "number" && Number.isFinite(u[k]) && (u[k] as number) >= 0)) continue;
      return {
        input: n(u["input_tokens"]),
        output: n(u["output_tokens"]),
        cacheRead: n(u["cache_read_input_tokens"]),
        cacheCreate: n(u["cache_creation_input_tokens"]),
        costUsd: n(o.total_cost_usd),
      };
    } catch {
      continue;
    }
  }
  return null;
}
