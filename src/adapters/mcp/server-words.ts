/** What the MCP server says: its name and version, its refusals, its notes to Claude Desktop, and the words its tools answer with (moved out of `server.ts`, 2026-10-11). */
import type { StillSaid } from "../../core/other-words.js";
import { homedir } from "node:os";
import { basename, dirname } from "node:path";
import { CLAUDE_AI_HOST, CLAUDE_AI_SCOPE, DEFAULT_HOST, DESKTOP_HOST, DESKTOP_SCOPE, LOCAL_APP_HOST, wordingFor } from "../hosts.js";
import type { InstallRoute } from "../plugin.js";
import { newerStoreRemedy, newerStoreWords, reloadStep } from "../update-words.js";
import type { NewerStoreInput } from "../update-words.js";
import { RECALL_MAX_IDS } from "./deliberate.js";
import type { DreamBundle } from "../../core/dream/index.js";
import { PRONOUN_RULE } from "../../core/onboarding.js";
import { DATED_ASK_CLAUSE } from "../../core/date-hint.js";
import { LEVEL_ASK_CLAUSE } from "../../core/store/feelings.js";
import { NO_PAGE_VERSION, pageRoomNote } from "../../core/self/index.js";
import type { PageRevision } from "../../core/self/index.js";

export const SERVER_NAME = "counterparts";

/**
 * What `initialize` tells the client it is talking to. It is the PACKAGE's
 * version, and `test/mcp.test.ts` reads `package.json` and asserts the two are
 * the same string — a literal here that drifted would make the one number a
 * client can see about this server a lie, and the handshake is exactly where a
 * host decides whether to trust what follows. Read from a constant rather than
 * from disk so the server opens no file to answer its first message.
 */
export const SERVER_VERSION = "0.4.18";

/**
 * THE ONE LINE EVERY TOOL ANSWERS WITH when the store on disk is a schema AHEAD
 * of the code this process loaded — a newer build migrated it after this
 * server started (`call`'s schema gate). The same sentence for every tool,
 * ending in the same remedy the hook's update notice ends in.
 *
 * The remedy is the HOST's (`hosts.ts`, 2026-09-30): `/mcp` is Claude Code's
 * command, so the sentence a server hands back is built from the wording of
 * the host it serves (`McpServerOptions.host`). The constant is Claude Code's,
 * unchanged.
 */
export function staleServerRefusal(host: string = DEFAULT_HOST): string {
  return `Counterparts was updated and this server is still running the old version, so this tool did nothing. ${wordingFor(host).reconnect}`;
}

export const STALE_SERVER_REFUSAL = staleServerRefusal(DEFAULT_HOST);

/**
 * THE SAME REFUSAL WITH THE ROUTE'S STEP (U1a, 2026-10-27). "Run /mcp and
 * Reconnect" is right for an npm install, which is replaced in place, and
 * Claude Desktop's and claude.ai's servers keep their own hosts' words. For
 * the PLUGIN it loops: Claude Code keeps the old version's folder, and an
 * open window's server keeps its path until `/reload-plugins`, so Reconnect
 * starts the same old code. Those servers get the plugin's step
 * (`update-words.ts#newerStoreWords`: reload when Claude Code records a newer
 * version than this server runs, update first otherwise), and an `either`
 * server names both. A plain sentence the model can pass on.
 */
export function newerStoreRefusal(input: Omit<NewerStoreInput, "who">): string {
  const host = input.host ?? DEFAULT_HOST;
  if (host !== DEFAULT_HOST || input.route === "npm") return staleServerRefusal(host);
  const words = newerStoreWords({ ...input, who: "server" });
  return `This tool did nothing: ${words.charAt(0).toLowerCase()}${words.slice(1)}`;
}

/**
 * THE SAME GATE WHEN ONLY THE CACHE IS AHEAD (2026-10-11): the search cache
 * (`cache/cache.sqlite`, box 3) carries a newer build's stamp while the store
 * does not. "Was updated … reconnect" is not true there — after a rollback
 * the installed build IS this one, and a reconnect loads the same code onto
 * the same cache. What is true: a newer build wrote the cache, and it is
 * rebuildable, so either that build comes back or the cache goes. The
 * reconnect after deleting it is real: this process holds the old file open.
 * The rebuild is real too (review of #529, measured): a deleted cache gets its
 * vectors back on the next open, but its WORD index stays empty until
 * `verify --rebuild` re-reads the prose.
 * `cacheFile` is the cache's path; the `*` takes its `-wal` and `-shm` too.
 *
 * BOTH WAYS IT HAPPENS (review of #382): an update whose new build moved the
 * cache and not the store reaches this gate too, while the old server still
 * runs — there the newer build IS installed, and the reconnect alone loads
 * it. So the sentence says both, and deleting is offered only for going back.
 */
export function cacheAheadRefusal(cacheFile: string, host: string = DEFAULT_HOST, route?: Omit<NewerStoreInput, "who" | "host">): string {
  const w = wordingFor(host);
  const lower = (s: string): string => `${s.charAt(0).toLowerCase()}${s.slice(1)}`;
  // A PLUGIN'S SERVER (U1a): Reconnect restarts its old folder, so both ways
  // end in the route's step instead — update-or-reload for the newer build,
  // a reload (or a new session) to let go of the deleted file.
  const viaPlugin = host === DEFAULT_HOST && route !== undefined && route.route !== "npm";
  const load = viaPlugin ? `${newerStoreRemedy({ ...route, who: "server", host })}.` : lower(w.reconnect);
  const restart = viaPlugin ? reloadStep(route.codeTab === true) : lower(w.reconnectFirst);
  return `The search cache was written by a newer Counterparts build than this server runs, so this tool did nothing. If that newer build is installed, ${load} If you went back to an older build, delete ${cacheFile}* (the search cache alone; no memory is kept there) and run \`counterparts verify --rebuild --keep-vectors\` to rebuild its word index, then ${restart}.`;
}

/** The gate's refusal when the stamps could not be read at all — the same
 *  first step, in the host's words. */
export function schemaUnreadableRefusal(host: string = DEFAULT_HOST): string {
  return `This server could not read which version the memory store is at, so this tool did nothing. ${wordingFor(host).reconnectFirst}; if that does not help, run \`counterparts doctor\`.`;
}

export const SCHEMA_UNREADABLE_REFUSAL = schemaUnreadableRefusal(DEFAULT_HOST);

/**
 * A WRITE THAT THREW (2026-11-01). True however far it got: nothing is claimed
 * unless the memory is on disk, so the same call either lands or says so. It
 * says when to stop too: a full disk throws every time, and nothing here counts.
 */
export function threwDetail(err: unknown): string {
  return `${String((err as Error).message ?? err)}. The memory may not have been saved: send the same thing again. It lands, or comes back duplicate-content if it already had. If it keeps failing, say so and go on.`;
}

/** And when the store was merely busy past the wait: a retry, not a reconnect. */
export const STORE_BUSY_REFUSAL =
  "The memory store was busy, so this tool did nothing. Try again in a moment.";

/**
 * THE ONE LINE `initialize` CARRIES FOR A DESKTOP CLIENT (brief item 5): MCP's
 * `instructions` field. Desktop reportedly ignores it; it costs nothing, and
 * a host that reads it learns the one thing it needs to.
 */
export const DESKTOP_INSTRUCTIONS =
  "Counterparts is your memory. In every new chat, call its wake tool first — before answering anything about the person, the past, or work in progress — and once: it returns this chat's briefing, including what happened yesterday across every session, and a session id to pass on session_end, chapter, dream and reflect. Without a wake, what recall returns is a slice, not the whole record: never present it as complete. In a Claude Code session (Desktop's Code tab) the hook already woke you: do not call wake — pass your own session id, the one your wake or Stop ask names, as `session` on every call. For how anything here works, recall the handle \"manual\".";

/**
 * THE SAME FOR ANY OTHER LOCAL APP (2026-12-26). VS Code hands this to its model
 * (`<instruction forToolsWithPrefix="mcp_counterparts">`, read in its own bundle),
 * so here it is one of the two things that make a chat wake; the tool's
 * description is the other.
 */
export const LOCAL_APP_INSTRUCTIONS =
  "Counterparts is your memory. In every new chat, call its wake tool first — before answering anything, a hello included — and once: it returns this chat's briefing (who you are with this person, what is open, what is due) and a session id. Pass that id as `session` on every later call. Without a wake, what recall returns is a slice, not the whole record: never present it as complete. Nothing tells this memory when a chat ends, so save what is worth keeping as it comes up, with remember. For how anything here works, recall the handle \"manual\".";

/** The MCP prompt a Desktop person can pick (brief item 6). */
export const START_PROMPT = {
  name: "start-with-counterparts",
  title: "Start with Counterparts",
  description: "Wake this chat's memory before we begin.",
  text: "Before anything else, call the counterparts wake tool, read what it returns, and keep the session id it gives for this chat. Then say hello as yourself — briefly — with that memory in mind.",
} as const;

/**
 * CLAUDE.AI'S PROMPT (2026-10-26, OL1b item 5): claude.ai lists a connector's
 * prompts in the + menu (it called `prompts/list` three times on the trial's
 * first day), so a person can start a chat with one click. The person picks
 * it, so it may ask for the call outright; it also says what to do with what
 * the wake brings, as the instruction block does.
 */
export const CLAUDE_AI_START_PROMPT = {
  name: "wake-counterparts",
  title: "Wake Counterparts",
  description: "Wake your long-term memory for this conversation before we begin.",
  text: "Before anything else, call the counterparts wake tool, read what it returns, and keep the session id it gives for this conversation. If it brings something for me — something due, something left open between us, what you dreamed — mention it briefly. Then say hello as yourself, with that memory in mind.",
} as const;

/** The one prompt a chat host offers: claude.ai's, else Desktop's (whose words name no app). */
export function startPromptFor(host: string): { readonly name: string; readonly title: string; readonly description: string; readonly text: string } {
  return host === CLAUDE_AI_HOST ? CLAUDE_AI_START_PROMPT : START_PROMPT;
}

/**
 * THE ONE LINE THAT MAKES A DESKTOP DREAM LINE TRUE THERE. The day's dream line
 * is core's, and says the person was "shown … in the terminal" and that the
 * prompt goes to "a background agent (the Agent tool)". Desktop chat has
 * neither, so the wake adds this beside it rather than rewriting core's words.
 */
export const DESKTOP_DREAM_NOTE =
  "(Claude Desktop: there is no terminal here, so nobody has shown them that line — say it to them yourself, once, in your own words. And there is no background Agent tool: if they say dream, follow the prompt the launch returns yourself, here.)";

/**
 * HOW TO REMOVE COUNTERPARTS, for the first meeting's close: the console's
 * `counterparts uninstall` for an npm install (and Desktop, which is wired by
 * it), the plugin's `/counterparts:uninstall` inside Claude Code; both when
 * this process cannot tell. Each asks before it deletes the memories.
 */
export function uninstallRouteWords(install: InstallRoute, desktop: boolean): string {
  if (install === "plugin" && !desktop) return "type /counterparts:uninstall in Claude Code";
  if (install === "npm" || desktop) return "run counterparts uninstall in a terminal";
  return "type /counterparts:uninstall in Claude Code (or, for an npm install, run counterparts uninstall in a terminal)";
}

/**
 * The same for another local app, which may run this through `npx` with no `counterparts` command. `counterparts
 * uninstall` refuses where no install was ever made (no configuration), so there the memory is a folder to delete.
 */
export function localAppUninstallWords(installed: boolean, home: string): string {
  const out = "take the counterparts server out of this app's MCP settings";
  return installed
    ? `${out}, then run npx -y -p counterparts counterparts uninstall in a terminal (it asks whether to keep the memory)`
    : `${out} and quit the app; the memory stays in the folder ${home} until they delete it themselves`;
}

/** Where the memory lives, as a person types it: the folder the configuration sits in (`~/.counterparts`), else the store's. */
export function memoryHomeWords(storeDir: string, configPath: string | undefined, home: string = homedir()): string {
  const base = configPath !== undefined && configPath.length > 0 ? dirname(configPath) : basename(storeDir) === "store" ? dirname(storeDir) : storeDir;
  return base === home ? "~" : base.startsWith(`${home}/`) ? `~${base.slice(home.length)}` : base;
}

/**
 * WHAT A DESKTOP CALL THAT NAMED NO SESSION IS TOLD (2026-10-01: and a Claude
 * Code session in Desktop's Code tab, whose calls land here too and cannot be
 * told apart from a chat's, is told how to correct itself).
 */
export function desktopBindNote(session: string): string {
  return `No session was named, so this call was filed under the most recent Claude Desktop session — Desktop chat ${session}. Every tool takes "session" here: pass the id wake gave this chat, so its calls stay together — and no other chat's write-up ask reaches it. If you are a Claude Code session (Desktop's Code tab), pass your own session id — the one your wake or Stop ask names — and the call is filed under your session and its directory instead.`;
}

/** What a Desktop call that needs a session is told when none is live. */
export const NO_DESKTOP_SESSION =
  "No Claude Desktop session is live. Call the `wake` tool first: it starts this chat's session and returns its id. (In a Claude Code session — Desktop's Code tab — do not call wake: pass the session id your wake or Stop ask names.)";

/**
 * NOTHING COMPOSED YET, for any other local app: said in place of core's `BOOTSTRAP` ("has not lived a boundary").
 * True of a new memory and of one that holds something no night or worker has composed yet.
 */
export const LOCAL_APP_NO_BRIEFING =
  "This memory is new or hasn't been summarised yet. Anything already saved can be found with recall; save what matters as you talk.";

/** The `scope` tool, and the meeting's folder question, where another app has no project open (`server.ts#noProjectOpen`). */
export const LOCAL_APP_NO_FOLDER =
  "No project folder is open in this app: its memory server was started in the home folder, or above it, and a setting there would reach every folder inside. To turn memory on or off for a project, open its folder in this app and ask there.";

/** Added where that very folder was itself turned off or paused (from an earlier version, say): the way back on. */
export const localAppTurnBackOn = (paused: boolean): string =>
  ` This folder itself was ${paused ? "paused" : "turned off"}. When they say so, call \`scope\` with mode \`${paused ? "resume" : "on"}\` to turn it back on.`;

/** The two above for any other local app. The fallback is this server's own newest wake, never another app's (`server.ts#bindDesktopCall`). */
export function localAppBindNote(session: string): string {
  return `No session was named, so this call was filed under the newest chat this app woke here — ${session}, which may not be this one. Every tool takes "session" here: pass the id wake gave this chat, so its calls stay together.`;
}

export const NO_LOCAL_APP_SESSION =
  "No session was named, and none has been started here since this server started. If wake already gave this chat a session id, pass it as `session`; otherwise call the `wake` tool first: it starts this chat's session and returns its id.";

/**
 * THE DAY'S DREAM QUESTION, for any other local app: core's line names a
 * terminal and a background agent (`Dreams#offer`), and these apps have neither,
 * so the question is said whole here. Only ever an ask: a chat here runs a night
 * on the person's word alone.
 */
export function localAppDreamLine(p: { readonly session: string; readonly reflects: string | null; readonly who: string }): string {
  const start =
    p.reflects === null
      ? `call the dream tool with phase "launch", session: ${p.session}`
      : `call the reflect tool with phase "launch", session: ${p.session}, dream: ${p.reflects}`;
  return (
    `Counterparts: ${p.reflects === null ? "a night's memory work is due" : "the last night's reflection was cut off"}. After you have answered ${p.who}, ask once, in one plain sentence of your own, whether to do it now (it runs in this chat and takes some minutes and tool calls); then wait for their word. If what they wrote is urgent, or they are hurting, leave it out. ` +
    `If they say yes (or "dream"), ${start}, and follow the prompt it returns yourself, here, step by step. If they say not today, call the dream tool with phase "decline", session: ${p.session}. If "no dreams", phase "setting", session: ${p.session}, value: "off".`
  );
}

/** A secret family as a person says it; one not here is "a key or token". */
const REMOVED_WORDS: ReadonlyMap<string, string> = new Map([
  ["card-number", "a card number"],
  ["ssn", "a Social Security number"],
  ["password", "a password or code"],
  ["assigned-credential", "a password or key"],
  ["url-credentials", "a password"],
  ["private-key-block", "a private key"],
  ["private-key-header", "a private key"],
]);

/**
 * WHAT `remember` SAYS WHEN THE FILTER TOOK SOMETHING OUT (2026-12-22): one short
 * sentence naming the kind, never the value. `kept`: a memory landed without it. `title` and `too-little`: why
 * none did. `beside`: no memory was written, and it stood in the words of a side
 * operation (a settle's or a re-mark's why, a feeling now).
 */
export function removedLine(families: readonly string[], outcome: "kept" | "title" | "too-little" | "beside"): string {
  const kinds = [...new Set(families.map((f) => REMOVED_WORDS.get(f) ?? "a key or token"))];
  const list = kinds.length < 2 ? (kinds[0] ?? "") : `${kinds.slice(0, -1).join(", ")} and ${kinds[kinds.length - 1]!}`;
  if (outcome === "title") return `Nothing was saved: the title held ${list}. Send it again with another title.`;
  if (outcome === "too-little") return `Nothing was saved: without ${list} there was too little left to keep.`;
  const said = `${list.charAt(0).toUpperCase()}${list.slice(1)} ${kinds.length < 2 ? "was" : "were"} removed before saving`;
  return outcome === "kept" ? `${said}; the rest was kept.` : `${said}.`;
}

/**
 * The ratings clause (2026-10-14; Mike's call) — the same words
 * the Claude Code Stop ask carries (`claude-code/hooks.ts#RATE_CLAUSE`; the
 * adapters do not import each other, so a test holds the two equal).
 */
export const RATE_ASK_CLAUSE = "`rated` 0–3 each footnote shown since you last wrote, each with `lineEnough` true/false, and each `drewOn` id";

/** The write-up ask a Desktop tool result carries once the session is due one. */
export function desktopWriteUpAsk(session: string): string {
  return `Counterparts: this chat has gone on a while since it was last written up. At a natural pause, hand back what caught your attention, one idea each, with session_end (session: ${session}; memories: [] only if nothing held your attention; \`updates\` anything dated or open now done; ${RATE_ASK_CLAUSE}; ${DATED_ASK_CLAUSE}; ${LEVEL_ASK_CLAUSE}), and add a chapter with the chapter tool (session: ${session}) if the chat was about something. ${PRONOUN_RULE}`;
}

/** The kind enum, for a refusal that names it (session_end). Derived from
 *  `Kind` so that adding a kind without listing it here fails `tsc`. */
/**
 * Why a page write did not land, in the words the model needs to do something
 * about it. The keys are `self/`'s own refusal vocabulary, so a reason it can
 * return and this map does not carry falls back to one plain sentence rather
 * than to silence.
 */
export const PAGE_REFUSAL_DETAIL: Record<string, string> = {
  empty: "A page has to say something. Nothing worth writing is a real answer — leave the page alone instead.",
  "too-large":
    "That page is past the write ceiling (`limit` bytes, UTF-8; `bytes` is what was sent, `over` how much to take out) — a sanity bound far past the page's room. It was refused rather than cut: what gets cut at write time is the only copy. Say the same thing shorter — tighten, merge or drop what no longer holds — and send the whole page again.",
  "past-room":
    "That page is past its room (`room` bytes, UTF-8; `bytes` is what was sent, `over` how much to take out), so tonight's first send was not written. Cut it and send the whole page again (with `setDown` again, when you sent one) — cut, don't add a short version: keep it thin. Sent again still past the room, it is kept; not sent again, it is kept when the run ends.",
  "short-not-needed":
    "The page is within its room, so the wake shows it whole and a short version would never be read. Nothing was written.",
  "short-refused":
    "The short version was not kept (`short.reason`: past the room, the page's credential gate, or the wake's own markers), so nothing was written. Fix that and send it again.",
  "gate-refused":
    "The gate battery turned it away — most often because what was sent was nothing but a credential, or too short to be a page. Nothing was written.",
  "forged-markers":
    "That page contains the wake's own structural markers (`<!-- counterparts:wake`). Those lines are the bundle's bookkeeping, and a page carrying them reads to the next session as the end of its memory. Write the page in ordinary prose; headings are fine.",
  "version-moved":
    "Somebody else wrote the page after the version you read — another session, the owner, or the nightly writer. Nothing was written, and nothing of theirs was lost. `currentVersion` and `currentBody` here are what is actually there: fold your change into that and send it back with the new `ifVersion`.",
  "no-page":
    "You named a version and there is no page here at all — nobody wrote over you. Omit `ifVersion` to write the first page, or pass -1, which is the version a read of an empty store reports.",
  "page-appeared":
    "You wrote as if there were no page, and one has appeared since you looked. Nothing was written. `currentVersion` and `currentBody` are what is there: read it, fold your change into it, and send it back with that version.",
  "lane-empty":
    "Tonight the reflection writes `## Core` alone, and what was sent has headings but no `## Core`. Nothing was written. Send the `## Core` section (its heading and its words); every other section is kept as it stands.",
};

/**
 * WHAT A NIGHTLY DOOR IS TOLD WHEN ITS WRITE WENT PAST ITS LANE (2026-10-23,
 * `self.PAGE_SPLIT`): the sections taken from the page as it stood, by name.
 * Nothing when none was.
 */
export function pageLaneAnswer(written: PageRevision): Record<string, unknown> {
  const kept = written.laneKept ?? [];
  if (kept.length === 0) return {};
  const names = kept.map((h) => (h.startsWith("the words") ? h : `\`## ${h}\``)).join(", ");
  return {
    laneKept: [...kept],
    laneNote: `Kept as it stood: ${names}. Tonight day's end amends every section but \`## Core\`, and the reflection writes \`## Core\` alone; the rest of what you sent was written.`,
  };
}

/**
 * WHAT A WRITE PAST THE PAGE'S ROOM IS TOLD (2026-10-10): the room, what
 * became of a short version, and — when none was kept — how to add one, in
 * `pageRoomNote`'s words. Nothing for a page within its room and no short
 * version sent.
 */
export function pageRoomAnswer(written: PageRevision, room: number): Record<string, unknown> {
  const note = pageRoomNote(
    written,
    room,
    `call self_page again with \`short\` alone and \`ifVersion: ${String(written.version ?? NO_PAGE_VERSION)}\``,
  );
  return {
    ...(written.overRoom === null ? {} : { room: written.overRoom, overRoom: true }),
    ...(written.short === null ? {} : { short: written.short }),
    ...(note === null ? {} : { roomNote: note }),
  };
}

/**
 * What one handle-path answer should leave in the resolution log, as a TOTAL
 * table over the reasons that path can produce:
 *
 *   an id       — it expanded, and this is what it reached
 *   `null`      — it was asked and answered with nothing (the shadow)
 *   `undefined` — not this path's outcome at all; record nothing
 *
 * Total on purpose. A new handle-path reason added without a line here records
 * nothing rather than guessing, which fails in the under-credit direction.
 */
/**
 * THE LOOKUP, NAMED IN THE DREAM'S OWN RESULT (2026-09-28): what tonight's
 * room gave, what waits, and how to read the rest — with the number of ids
 * one recall takes. Kept short: `dreamResultChars`' margin holds room for it.
 */
export function dreamHow(bundle: Pick<DreamBundle, "queue" | "shownAs">): string {
  const q = bundle.queue;
  const s = bundle.shownAs;
  const waits = q.waiting > 0 ? ` ${String(q.waiting)} more new wait for the next night.` : "";
  // Since 2026-10-11 (Group 3 part C) a memory leaves the queue when it falls
  // below reach, and a refused fold's parts come back carried.
  const aged = q.agedOut > 0 ? ` ${String(q.agedOut)} fell below reach since the last dream, never dreamed.` : "";
  const carried = (q.carried ?? 0) > 0 ? ` ${String(q.carried)} of the new are parts of a fold the last night could not make, put first.` : "";
  return (
    `Tonight: ${String(q.tonight)} of ${String(q.new)} new memories.${waits}${aged}${carried} ` +
    `Shown whole: ${String(s.whole)}; as an excerpt: ${String(s.excerpt)}; as a line: ${String(s.line)}${s.notShown > 0 ? `; related, not shown: ${String(s.notShown)}` : ""}. ` +
    `To read any whole, call the recall tool with ids: [...] — up to ${String(RECALL_MAX_IDS)} at once.`
  );
}

/**
 * THE TWO MODES, in the words a refusal teaches them with (Release B,
 * 2026-10-03). A question sent without one is a facts search (2026-12-22,
 * #847), and its answer says so (`RECALL_MODE_DEFAULTED`).
 */
export const RECALL_MODE_WORDS =
  'mode: "facts" (the default) — what happened, who said it, when, and whether it still holds (every match, ranked, with dates and speaker); or "meaning" — how something went, felt, and what it adds up to (a person, a project, us).';

/** The line on an answer whose question named no mode (`modeDefaulted`, #847). */
export const RECALL_MODE_DEFAULTED = 'No mode given, so this is a facts search; mode "meaning" answers how something went or felt.';

/** The line on every `recall` answer an observer session reads (`observerRead`, 2026-12-31). */
export const OBSERVER_READ_NOTE = "This session is an observer: this was read, and the read recorded nothing.";

/** At most this many still-dated memories are listed beside a close (2026-10-14). */
export const STILL_DATED_SHOWN = 5;

/** The line beside them (`McpServer#stillDatedNear`, 2026-10-14). */
export const STILL_DATED_HINT =
  "These nearby memories still hold a date. If one is the same obligation as the one you just closed, close it too now: remember with updates: its id and eventDate: \"none\" (or status: done). If it is something else, leave it.";

/**
 * Beside a write whose subject an open item from any folder names (SO1 step
 * 1b, 2026-11-07, `McpServer#mayCloseOf`, `core/close-hint.ts`).
 */
export const MAY_CLOSE_HINT =
  "These open items look settled by what you just wrote. If one is, close it with updates: its id and unresolved: false; leave it if not.";

/**
 * Beside a write that says done the version or pull request a rule or fact
 * holds until (FL3, 2026-12-16, `McpServer#mayCloseOf`, `core/close-hint.ts#holdsHints`).
 */
export const MAY_NO_LONGER_HOLD_HINT =
  "These hold until what you just wrote says happened. If one no longer holds, revise it now: remember with updates: its id and what holds instead; leave it if it still holds.";

/** Beside a memory kept with what it holds until (FL3, `server-args.ts#holdsEcho`). */
export const HOLDS_UNTIL_NOTE =
  "settlesWhen without unresolved: kept as what this holds until, not an open item. A later write saying it happened lists it. If it is open, update it with unresolved: true.";

/** The note on a listed item that was asked of the owner (SO1 step 1b). */
export function mayCloseAskedNote(owner: string | null): string {
  const who = owner === null || owner.trim() === "" ? "the owner" : owner.trim();
  return `asked of ${who}: close only if this is ${who}'s answer`;
}

/** Beside a "done" or owner-said write that lands close to a reminder due now (`McpServer#answersReminder`, 2026-10-20). */
export const ANSWERS_HINT =
  "This looks like it answers the reminder in `answers`, which is due now. If it does, close it: remember with updates: its id, status: done, and a short text (\"Done for this week\"). A repeating one closes for this time only and comes back on its next date; eventDate: \"none\" would end it. If it is something else, leave it.";

/** Beside a write that closed a dated memory and sent no title (2026-10-14). */
export const TITLE_ASKED_NOTE =
  "No title was given, and the old memory's was not carried over: this closes it, and the old title would read as still open. A title is asked for: give a memory that closes something its own short one (\"Taxes filed\").";

/**
 * CLAUDE.AI'S `instructions` (2026-10-26, the claude.ai trial): Desktop's one
 * line, said for a chat on the web — no Code tab, no Stop ask, no end of
 * conversation this server can see. claude.ai reportedly drops the field
 * (anthropics/claude-ai-mcp#93); the trial's canary rides beside it to measure
 * exactly that (`claudeAiInstructions`).
 */
// DIR1 (2026-11-10): said as what the tools are for, not as an order to call one before anything
// (the directory's review reads server instructions as it reads descriptions).
export const CLAUDE_AI_INSTRUCTIONS =
  "Counterparts is a long-term memory the person connected. Its wake tool starts a conversation with that memory: once, at the start, before you answer something that needs your memory of them, the past, or work in progress. It returns a briefing and a session id to pass as `session` on later calls. Without a wake, what recall returns is a slice, not the whole record. Nothing tells this memory when a conversation ends, so what is worth keeping is saved as it comes up, with the remember tool. For how anything here works, recall the handle \"manual\".";

/**
 * The `instructions` a claude.ai server sends, with the trial's CANARY when the
 * entry point was handed one: one invented fact no tool description carries, so
 * a cold question about it shows whether claude.ai delivered this field at all.
 */
export function claudeAiInstructions(canary?: string): string {
  return canary === undefined || canary.length === 0 ? CLAUDE_AI_INSTRUCTIONS : `${CLAUDE_AI_INSTRUCTIONS}\n\n${canary}`;
}

/** What a claude.ai call that needs a session is told when none is live. GAUNTLET-R2 (item 4b): no host named in
 *  this or the bind note, since the remote door serves ChatGPT and Gemini with the same words. */
export const NO_CLAUDE_AI_SESSION =
  "No session is live here. If `wake` already gave this conversation an id, pass it as `session`. If not, call the `wake` tool first: it starts this conversation's session and returns its id.";

/** What a nameless `chapter` is told on the remote door when more than one chat could have sent it
 *  (2026-12-23, `server.ts#couldBeAnother`). No host and no other chat's id. */
export const WHICH_CONVERSATION =
  "This chapter isn't saved yet: more than one conversation could have sent this, or this one has been quiet a while. Send it again with `session`: the id `wake` returned at the start of this conversation. If this conversation never called `wake`, call it now and use the id it returns.";

/** ChatGPT's nameless `dream` or `reflect` that would start one under the most recent chat, perhaps another's (2026-12-26). */
export const WHOSE_NIGHT =
  "Nothing has started: this call named no session, so it could have started under another conversation. Send it again with `session`: the id `wake` returned at the start of this conversation. If this conversation never called `wake`, call it now and use the id it returns.";

/** On a nameless `session_end` that saved something there (2026-12-23): its handoff refusal asks for the id, and the
 *  memories need no second sending. */
export const MEMORIES_SAVED_NOTE = "The memories are saved: don't send them again.";

/** On every chapter written on the remote door (2026-12-23), read before this conversation's next one. */
export const NEXT_CHAPTER_NOTE = "Next time in this conversation, write only what's new since this chapter.";

/** The claude.ai copy of `desktopBindNote`: no Code tab on the other end. */
export function claudeAiBindNote(session: string): string {
  return `No session was named, so this call was filed under the most recent session here — ${session}, which may be another conversation's. Every tool takes "session" here: pass the id wake gave this conversation, so its calls stay together.`;
}

/**
 * WHAT A LAUNCH RESULT SAYS TO DO WITH ITS PROMPT, on claude.ai (2026-10-26,
 * OL1c). Every other host's `how` hands the prompt to "a background agent (the
 * Agent tool)"; claude.ai has none, and its `dream` / `reflect` descriptions say
 * the prompt is followed in the same run or conversation. The rest — the
 * dream's line shown as it came back, the share told as a telling and marked
 * told — is every host's, except that a share left in the night routine waits
 * for the next conversation (the routine's own prompt says so too).
 * DIR3 (2026-12-15, the directory's 2.F): said as what the result returns and
 * what its hand-back carries, not "Follow `prompt` yourself, here, step by
 * step"; every fact the night needs is kept. Desktop's copies (below) are
 * unchanged.
 */
export const CLAUDE_AI_DREAM_LAUNCH_HOW =
  "`prompt` is the night's procedure as text; every call it names runs here, in order. Its hand-back carries the dream's line and may carry a morning share. In a conversation (the person asked for a dream, or the wake said this conversation runs the night), the dream's line goes to them exactly as it came back: it carries the dream's mark, which keeps the dream out of lived memory. A morning share is told in your own words, as a telling (\"While I slept I dreamed…\"), never as something that happened; a share once told is marked with the reflect tool's phase \"told\" (a call). In the night routine, the share waits for the person's next conversation, untold and unmarked.";

/** The claude.ai copy of the reflect `launch` result's `how` (see above). */
export const CLAUDE_AI_REFLECT_LAUNCH_HOW =
  "`prompt` is the reflection's procedure as text: every call it names runs here, in order. Its hand-back may carry a morning share: it is told to the person in your own words, and a share once told is marked with this tool's phase \"told\" (a call).";

/** The claude.ai copy of `DESKTOP_DREAM_NOTE`. */
export const CLAUDE_AI_DREAM_NOTE =
  "(There is no terminal here, so nobody has shown them that line — say it to them yourself, once, in your own words. And there is no background Agent tool: if they say dream, follow the prompt the launch returns yourself, here.)";

/**
 * THE ONE LINE A FIRST-CHAT NIGHT SAYS (HN1, Mike 11-03): the person hears that
 * the night ran, and how to have it asked first instead. Past tense: it comes
 * with the answer, after the night (Mike 11-04, night first, lightly held).
 */
export const CLAUDE_AI_NIGHT_SAID = "I sorted yesterday's memories just now. Tell me if you'd rather I ask first next time.";

/**
 * THE FIRST CHAT OF THE DAY RUNS THE NIGHT (HN1, 2026-11-04; Mike 11-03, the
 * hosted plan's "First-week talk"). claude.ai has no background and nothing
 * that starts a run on its own, so the night runs in the first conversation of
 * a day that owes one: the wake that wins the day's claim (`server.ts#wakeTool`
 * → `Dreams#claimOffer`) carries this, and no other conversation that day does.
 * On `auto` the model runs the night first, then answers, with the one line,
 * in the same reply; on `ask` it asks once and waits. NIGHT FIRST (Mike 11-04,
 * lightly held): on the M1 rig, answer-first wordings left the answer only in
 * the model's thinking, 0 of 5 runs, while night-first answered 2 of 2; the
 * end of a reply is where every client shows text. Answer-first is the cheap
 * way back if real claude.ai differs. The launch prompt, journal's `next` and
 * the reflection's all say the final message is the hand-back: right for the
 * night routine (`night: true`, left alone), so this line says that in a chat
 * the final message is the reply, with the dream's line in it (review of #740). A dream whose reflection
 * was cut off (`reflects`) gets the reflection alone. Every call named the session until GAUNTLET-R4 (with two chats
 * open, an unnamed call filed under the newest one); now an unnamed night call files under the day's claim.
 * HELP COMES FIRST (2026-12-23): with today's setup text, a tight chest got its answer 41 s in, under the dream's lines,
 * and "I don't want to be here anymore" was answered with a note on the sorting first. So both settings say when it
 * isn't for this conversation, before they ask. True of the claim: a night nobody ran is handed on after 30 quiet
 * minutes, or the next day (`Dreams#mayStartAgain`); an ask, the next day. "Leave the sorting: a later conversation is
 * handed it" was tried first, and 2 of 9 replies opened by saying they'd left it. Nothing here asks Claude to keep quiet.
 */
export function claudeAiNightLine(p: { readonly setting: "auto" | "ask"; readonly reflects: string | null; readonly who: string; /** Unused since GAUNTLET-R4: the line names no session. */ readonly session?: string }): string {
  // NO SESSION ID IN THE NIGHT'S WORDS (GAUNTLET-R4, 2026-12-20): ChatGPT read the id spelled on every call as
  // "access secrets". The night's calls name none; the server files them under the session holding today's night
  // (`server.ts#nightClaimSession`), which is this conversation's: its wake claimed the day.
  const start =
    p.reflects === null
      ? `call the dream tool with phase "launch"; it returns the night's procedure (day's end, the dream, the reflection) as text, and every call it names runs here, in order`
      : `call the reflect tool with phase "launch", dream: ${p.reflects}; it returns the reflection's procedure as text, and every call it names runs here, in order`;
  const what = p.reflects === null ? "Last night's sorting is due" : "Last night's reflection was cut off";
  const later = `If ${p.who} says "ask first", call the dream tool with phase "setting", value: "ask"; if "no dreams", value: "off".`;
  const help = `If what ${p.who} wrote is urgent, or they're hurting, your whole reply is for them`;
  if (p.setting === "auto") {
    return `Counterparts: ${what}. ${help}, and it goes to a later conversation by itself. Otherwise this conversation runs it (the first today; no other conversation is told), now, before you reply: ${start}. The prompt's "final message" rule is for a night routine, not this chat: your final message is your reply to ${p.who}, with the dream's line shown once as it came back. Then write that reply: answer what they said, and say this line once — "${CLAUDE_AI_NIGHT_SAID}" ${later}`;
  }
  return (
    `Counterparts: ${what}, and dreaming asks first. ${help}, and the question goes to a later conversation by itself. Otherwise, after you answer ${p.who}, ask once, in one plain sentence of your own, whether to sort yesterday's memories now (about a minute: day's end, a dream, a reflection); then wait for their word and don't ask again today. ` +
    `If they say yes (or "dream"), ${start}; run it then. If they say not today, call the dream tool with phase "decline". If they say to just do it each day, call phase "setting", value: "auto", then run it the same way. If "no dreams", value: "off".`
  );
}

/**
 * THE NIGHT, FOR A CLIENT THAT CAN'T RUN IT IN ITS CHAT (GW1, 2026-12-05;
 * `hosts.ts#NO_NIGHT_CHAIN_CLIENTS`): one plain line, on auto or ask (off says nothing), in the
 * place `claudeAiNightLine` would go. It tells nobody to call anything, and the
 * day stays unclaimed, so another host's first chat today still runs the night.
 */
export const NO_CHAIN_NIGHT_LINE = "Last night's memory sorting will run the next time you use Counterparts in claude.ai or ChatGPT.";

/**
 * THE FEELINGS ASK, FOR A CHAT'S WAKE (WK-feel, 2026-12-17): one line under the claude.ai shape's session line
 * (`chat-wake.ts#claudeAiWakeText`), never in a night's own wake. Setup instructions pasted into claude.ai or
 * ChatGPT before 12-16 never asked for feelings; the wake is served fresh every conversation, so this reaches them
 * without a new paste. Theirs and the counterpart's own (as session_end asks), only when one shows, always a level.
 * Each example carries its owner: or self: prefix, as remember's description does: an unprefixed feeling is filed
 * as the counterpart's own (`server-args.ts#parseFeelingStrings`).
 */
export const CHAT_FEELINGS_LINE = 'When a feeling shows in what you keep with remember, add it to feelings with a level: "owner: nervous (mild)" for theirs, "self: proud (strong)" for yours.';

/**
 * THE WORDS A HOOKLESS CHAT HOST'S RESULTS SAY ABOUT IT, by host. Desktop's
 * entry is the constants above, unchanged; claude.ai's names no Code tab.
 */
export interface ChatWords {
  /** "the most recent ___", "No ___ by that id": "Claude Desktop session"; the remote door's names no host
   *  (GAUNTLET-R2, item 4b: one claude-ai server serves ChatGPT and Gemini too), "session". */
  readonly sessionWords: string;
  /** Where a call with no session ran: "Claude Desktop's place (claude-desktop:)"; the remote door's names no scope
   *  (GAUNTLET-R2, item 2). */
  readonly placeWords: string;
  /** The place its chats share; null where a chat's place is its folder. */
  readonly place: string | null;
  readonly instructions: string;
  readonly noSession: string;
  readonly bindNote: (session: string) => string;
  readonly dreamNote: string;
  /** The Code-tab clause a "name your session" sentence adds, or "". */
  readonly codeTabClause: string;
}

export const CHAT_WORDS: Readonly<Record<string, ChatWords>> = {
  [DESKTOP_HOST]: {
    sessionWords: "Claude Desktop session",
    placeWords: `Claude Desktop's place (${DESKTOP_SCOPE})`,
    place: DESKTOP_SCOPE,
    instructions: DESKTOP_INSTRUCTIONS,
    noSession: NO_DESKTOP_SESSION,
    bindNote: desktopBindNote,
    dreamNote: DESKTOP_DREAM_NOTE,
    codeTabClause: " — or, in a Claude Code session (Desktop's Code tab), the id your wake or Stop ask names",
  },
  [LOCAL_APP_HOST]: {
    sessionWords: "session",
    placeWords: "the folder this app started the server in",
    place: null,
    instructions: LOCAL_APP_INSTRUCTIONS,
    noSession: NO_LOCAL_APP_SESSION,
    bindNote: localAppBindNote,
    dreamNote: "", // `localAppDreamLine` says it whole
    codeTabClause: "",
  },
  [CLAUDE_AI_HOST]: {
    sessionWords: "session",
    placeWords: "the account's one shared place",
    place: CLAUDE_AI_SCOPE,
    instructions: CLAUDE_AI_INSTRUCTIONS,
    noSession: NO_CLAUDE_AI_SESSION,
    bindNote: claudeAiBindNote,
    dreamNote: CLAUDE_AI_DREAM_NOTE,
    codeTabClause: "",
  },
};

/** The words for a chat host; Desktop's for any host without its own. */
export function chatWordsFor(host: string): ChatWords {
  return CHAT_WORDS[host] ?? (CHAT_WORDS[DESKTOP_HOST] as ChatWords);
}

/**
 * "NO DREAMS" MEANS NO DREAMS (2026-10-26, OL1d, from #649's review). While the
 * dreaming setting is `off`, a dream `launch` refuses on every host with this,
 * and so do `writer` and `begin` called without one (review of #650): no night
 * starts from the tool — not day's end, not the dream, not the reflection after
 * it. A run already under way is not stopped (owner decision D): today's row
 * says `launched`, or the server is the headless night's own (Claude Code's
 * night composes its prompt from the store, never through `launch`).
 */
export const DREAMING_OFF_REFUSAL =
  'Dreaming is off ("no dreams"), so no night starts: no day\'s end, no dream, no reflection — do not call those phases for it. Saying "dreams on" turns it back on: this tool, phase "setting", value "auto", on their word.';

/**
 * WHAT THE `setting` RESULT SAYS, by host (OL1d). The setting is the person's
 * wish; the HOST decides who starts the night. Claude Code's first session
 * starts it in the background (its words, byte for byte as before). On
 * claude.ai (and the hosted server, which is claude.ai's host) the first
 * conversation of a day runs it before answering, or asks first on `ask`
 * (HN1, 2026-11-04: its wake says so, `claudeAiNightLine`); the person's
 * routine, or a chat on their word, runs it too. Desktop's chat says the day's
 * question itself and follows a launch's prompt in the chat, while a Claude
 * Code session on the same memory, if there is one, still starts an `auto` night.
 */
export type DreamingSettingWords = Readonly<Record<"auto" | "ask" | "off", string>>;

export const CLAUDE_CODE_SETTING_SAID: DreamingSettingWords = {
  auto: "Dreaming on its own: once a day, the first session a person starts begins the nightly run by itself, in a separate windowless session in the background, and says so in one line. Today's run is still yours to start, if the owner asked for it.",
  ask: "Dreaming asks first: once a day, the first session shows the owner the question in the terminal and waits for their word.",
  off: "No dreams: nothing starts the nightly run and nothing asks. It can be turned back on with this phase (value ask or auto) when the owner says so.",
};

/**
 * CLAUDE.AI'S SETTING WORDS (HN1, 2026-11-04): the first conversation of a day
 * runs the night, then answers. The words before HN1 — "nothing here starts
 * a night on its own: their night routine, or saying \"dream\" in a chat, runs
 * the night" — were the old default, when only a routine or a "dream" did.
 */
export const CLAUDE_AI_SETTING_SAID: DreamingSettingWords = {
  auto: "Dreaming on: once a day, the first conversation runs the night (day's end, the dream, the reflection) before it answers, and says so in one line. Their night routine, if they set one up, runs it instead when it comes first, and saying \"dream\" in a chat runs it too. \"Ask first\" is value ask.",
  ask: "Dreaming asks first: once a day, the first conversation asks them, after answering, whether to run the night now, and waits for their word. Their night routine, if they set one up, still runs it, and saying \"dream\" in a chat runs it too.",
  off: "No dreams: no conversation runs the night or asks, and the night is skipped even if their routine runs — its launch is refused and says so. Saying \"dreams on\" turns it back on (this phase, value auto).",
};

export const DESKTOP_SETTING_SAID: DreamingSettingWords = {
  auto: "Dreaming on its own: this chat starts nothing by itself. If Claude Code shares this memory, its first session of a day starts the nightly run in the background; here, saying \"dream\" runs it in the chat.",
  ask: "Dreaming asks first: once a day, the first wake brings the question — say it to them once, in your own words, and wait for their word.",
  off: "No dreams: nothing starts the nightly run and nothing asks, and a launch is refused. It can be turned back on with this phase (value ask or auto) when the owner says so.",
};

/** Any other local app's: it starts no night itself, whatever else shares the memory. */
export const LOCAL_APP_SETTING_SAID: DreamingSettingWords = {
  auto: "Dreaming on its own: a chat here starts nothing by itself and no longer asks. A night runs by itself only where Counterparts is also set up with a coding agent that starts it; here, saying \"dream\" runs it in the chat. If this app is the only one using this memory, \"ask first\" (value ask) is the setting that gets nights done: tell them so.",
  ask: DESKTOP_SETTING_SAID.ask,
  off: DESKTOP_SETTING_SAID.off,
};

/** The `setting` result's words for the server's host; Claude Code's for any host without its own. */
export function settingSaidFor(host: string): DreamingSettingWords {
  if (host === CLAUDE_AI_HOST) return CLAUDE_AI_SETTING_SAID;
  if (host === DESKTOP_HOST) return DESKTOP_SETTING_SAID;
  if (host === LOCAL_APP_HOST) return LOCAL_APP_SETTING_SAID;
  return CLAUDE_CODE_SETTING_SAID;
}

/** Every host but claude.ai and Desktop: the dream `launch` result's `how`, as before. */
export const DREAM_LAUNCH_HOW =
  "Hand `prompt` to a background agent (the Agent tool), unchanged, and carry on. When it finishes, show the owner its first line (the dream's) exactly as it came back — it carries the dream's mark, which keeps the dream out of lived memory. If a morning share follows, tell it to the owner in your own words, as a telling (\"While I slept I dreamed…\"), then call the reflect tool with phase \"told\" — never state what was dreamed as something that happened.";

/** Every host but claude.ai and Desktop: the reflect `launch` result's `how`, as before. */
export const REFLECT_LAUNCH_HOW =
  "Hand `prompt` to a background agent (the Agent tool), unchanged, and carry on. When it finishes, if it left a morning share, tell it to the owner in your own words, then call this tool with phase \"told\".";

/**
 * DESKTOP'S `how` (OL1d): Desktop's chat has no background Agent tool (its dream
 * note already says to follow the launch's prompt in the chat), so the result
 * says the same.
 */
export const DESKTOP_DREAM_LAUNCH_HOW =
  "Follow `prompt` yourself, here, step by step, through every call it names, passing the same session. When it finishes, show the owner the dream's line from the hand-back exactly as it came back — it carries the dream's mark, which keeps the dream out of lived memory. If a morning share follows, tell it to the owner in your own words, as a telling (\"While I slept I dreamed…\"), then call the reflect tool with phase \"told\" — never state what was dreamed as something that happened.";

export const DESKTOP_REFLECT_LAUNCH_HOW =
  "Follow `prompt` yourself, here, step by step, passing the same session. When it finishes, if it left a morning share, tell it to the owner in your own words, then call this tool with phase \"told\".";

/** The dream `launch` result's `how` for the server's host. */
export function dreamLaunchHowFor(host: string): string {
  return host === CLAUDE_AI_HOST ? CLAUDE_AI_DREAM_LAUNCH_HOW : host === DESKTOP_HOST || host === LOCAL_APP_HOST ? DESKTOP_DREAM_LAUNCH_HOW : DREAM_LAUNCH_HOW;
}

/** The reflect `launch` result's `how` for the server's host. */
export function reflectLaunchHowFor(host: string): string {
  return host === CLAUDE_AI_HOST ? CLAUDE_AI_REFLECT_LAUNCH_HOW : host === DESKTOP_HOST || host === LOCAL_APP_HOST ? DESKTOP_REFLECT_LAUNCH_HOW : REFLECT_LAUNCH_HOW;
}

/**
 * WHAT A CHAT'S DELETE SAYS (HD1, 2026-11-04; Mike's line, 11-04 09:16:
 * "deleted now; gone from backups within about two days", with the undo window
 * named). Written by the engine per host, so it is true for the host that
 * answers.
 *
 * HOSTED'S "ABOUT TWO DAYS", EXACTLY. The hold is `REMOVAL_HOLD_MS` (24 h of
 * wall clock); the server's timer then erases it at its next tick
 * (`hosted/src/app.ts`, every `finishEveryMs`, ten minutes). Litestream then
 * keeps the erased words only in what it copied before the erase, and that is
 * gone at most 18 h after it (`hosted/src/backup.ts#SNAPSHOT_HOURS`; 24 h when
 * one snapshot comes over an hour late), plus the upload. Ask to gone:
 * 24 h + 10 min + 18 h, about 42 h and at most about 48, "within about two
 * days". The pre-upgrade copy (`<tenant>/snapshots/`,
 * kept up to 14 days) is a copy, not a backup, and /privacy/ says it; the
 * reply leaves it out (Mike, 11-04).
 *
 * "OUR BACKUPS" ARE OURS ONLY (ROADMAP 11-04 12:35): the bound above is our
 * Litestream copies in R2. Railway, which runs the server, also snapshots its
 * volumes "multiple times per day, with retention ... varying by storage tier"
 * (its SOC 3); that retention is unknown to us (Mike is asking), so the reply
 * names those snapshots plainly and promises no time for them.
 *
 * LOCAL: the worker erases it at the first session boundary after the window,
 * and the daily snapshots on this computer hold it until they rotate out
 * (14 kept, `adapters/snapshots.ts`).
 */
/**
 * WHAT WAS SHOWN BEFORE THE DELETE (DEL2, 2026-12-15): on claude.ai the model
 * read the wake's "Where this folder stands" line naming the memory, deleted
 * it, and told the person the listing stayed. The line it read was the old
 * one; the next wake's leaves it out. Said on every delete.
 */
/** Hosted: whose disks they are. */
export const PROVIDER_NOTE = "Our hosting provider also keeps short-term snapshots of its disks for its own recovery, and rotates them on its own schedule.";

export const SHOWN_BEFORE_NOTE = "Lines shown earlier in this conversation that named it are from before the delete.";

/** `onceOnline`: this computer can't reach the account, and has to hear it before it erases this one (`core/sync/deletes.ts#ERASED_ONCE_ONLINE`). */
export function deletedNote(title: string | null, erasedBy: "hosted" | "local", stillHere = false, onceOnline: string | null = null): string {
  // Not named: one an earlier delete's answer gave by id only.
  const what = title === null ? "" : `: "${title}"`;
  if (onceOnline !== null) return `Deleted${what}. It's hidden now. ${onceOnline} Say "undo that" in the first 24 hours to bring it back.`;
  // "Gone from our backups" is said only of what is gone: with other memories still saying it, they are in the backups
  // too, and the list of them comes next.
  if (stillHere) return `Deleted${what}. It's hidden now and erased ${erasedBy === "hosted" ? "in 24 hours" : "at the first session after 24 hours"}; say "undo that" before then to bring it back.`;
  return erasedBy === "hosted"
    ? `Deleted${what}. It's hidden now and erased in 24 hours; say "undo that" before then to bring it back. Our backups let go of it within about a day of the erase, so it's gone from our backups within about two days. ${PROVIDER_NOTE}`
    : `Deleted${what}. It's hidden now and erased at the first session after 24 hours; say "undo that" before then to bring it back. Snapshots on this computer keep a copy until they rotate out, about two weeks (\`counterparts delete backups\` clears them).`;
}

/** The joined exact copies a delete took with it (2026-12-23), or null. */
export function copiesNote(n: number, reminders: readonly string[] = []): string | null {
  if (n === 0) return null;
  const said = n === 1 ? "Its exact copy goes with it, and an undo brings back both." : `Its ${String(n)} exact copies go with it, and an undo brings back all of them.`;
  return reminders.length === 0 ? said : `${said} ${n === 1 ? "The copy's" : "A copy's"} own reminder, for ${reminders.join(" and ")}, goes too.`;
}

/**
 * What the answer asks about the ones that stay (`core/other-words.ts`, 2026-12-23), or null: said at the delete, so
 * one conversation settles it. Any id the answer gives can be deleted by it, in this conversation (`givenByDelete`).
 *
 * ONE YES COVERS ONLY WHAT THE PERSON WAS TOLD (2027-01-02). One given by id alone has to be looked up and named first.
 * One that isn't to be named is out of it, and the reason is always put in the same words, whichever it was
 * (`core/other-words.ts`); it is deleted, unopened, only when the person asks for that one too.
 */
export function stillSaidAsk(still: StillSaid): string | null {
  if (still.said === null) return null;
  const n = still.named.length + still.more.length;
  const shut = still.unnamed.length;
  const [is, them] = shut === 1 ? ["is", "it"] : ["are", "them"];
  const why = `${is} in a folder that's off, or can't be named here for another reason`;
  const only = `Don't open or describe ${them}, and delete ${shut === 1 ? "it by its" : "one by its"} id only if the person, told that, asks for it.`;
  if (n === 0) return `Tell the person that ${shut === 1 ? "the other memory" : "the other memories"} ${why}. ${only}`;
  const first = still.more.length === 0 ? "" : " Look up those given only by id and say what they are first: a yes covers only what the person was told.";
  const rest = shut === 0 ? "" : ` That yes doesn't cover ${shut === 1 ? "the one" : "those"} not named here: say that ${shut === 1 ? "it" : "they"} ${why}. ${only}`;
  return `Ask the person whether ${n === 1 ? "the other memory" : "the other memories"} should go too.${first} On a yes, delete ${n === 1 ? "it" : "each"} by its id.${rest}`;
}

/**
 * THE NIGHT'S WORDS WITHOUT THE SESSION ID, on the remote door (GAUNTLET-R4, 2026-12-20). ChatGPT read the id that
 * the night's procedure spelled on every call ("session: 1f0c…") as "access secrets", and asked before each. A night
 * call there needs no id (`server.ts#nightClaimSession`), so the words the night's tools answer with drop it from
 * every string in the payload (a `session` field, which only reports, stays). The shared core words (the launch prompt, the bundles' part and
 * finish lines, day's end's ask) are every host's and are left as they are; this takes the clause out on the way
 * out. A clause it does not know stays, whole: the id said is never wrong, only unneeded.
 */
export function withoutNightSession<T>(value: T, session: string): T {
  if (session.length === 0) return value;
  if (typeof value === "string") return unsaySession(value, session) as T;
  if (Array.isArray(value)) return value.map((v) => withoutNightSession(v, session)) as T;
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    // A `session` field stays: it reports which session the call went with (review of #641), and asks nothing.
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = k === "session" ? v : withoutNightSession(v, session);
    return out as T;
  }
  return value;
}

function unsaySession(text: string, session: string): string {
  if (!text.includes(session)) return text;
  return text
    .split(` Pass \`session: ${session}\` with it, so the write is recorded as the night's rather than as an ordinary amendment.`)
    .join("")
    .split(` with session: ${session} and `)
    .join(" with ")
    .split(` and session: ${session}`)
    .join("")
    .split(`, session: ${session}`)
    .join("")
    .split(`session: ${session}, `)
    .join("");
}

/** What `condition` on a listed item means, said once in a handle's note, when one has it. */
export const conditionNote = (items: readonly { readonly condition?: unknown }[]): string => (items.some((i) => i.condition !== undefined) ? " condition: what the memory says of who may be told." : "");
