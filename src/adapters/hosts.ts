/**
 * WHICH HOST A SESSION LIVES IN, AND THE FEW SENTENCES THAT DEPEND ON IT.
 *
 * Until 2026-09-30 there was one host, and its UI text sat wherever it was
 * first needed: "Run /mcp and Reconnect" in `sessions.ts`, and inside two MCP
 * refusals that end with it. That sentence is Claude Code's — `/mcp` is its
 * slash command — and a tool result read in Claude Desktop's chat, which has no
 * such command, would tell the model to ask the person for something that does
 * not exist. So the words a result says ABOUT THE HOST are looked up here, by
 * host, and nowhere else.
 *
 * Two things this file keeps:
 *
 *   **A record with no host is Claude Code's.** Every session record written
 *   before this field existed was written by Claude Code's hooks, so
 *   `DEFAULT_HOST` is what an absent `host` reads as (`sessions.ts#hostOf`),
 *   and what a process that was told nothing writes as.
 *
 *   **Claude Code's words do not move.** Its entry is the text those callers
 *   printed before this table existed, byte for byte; the exported constants
 *   that name it (`sessions.ts#RECONNECT_REMEDY`,
 *   `mcp/server.ts#STALE_SERVER_REFUSAL`) are built from it and compare equal.
 *
 * A host name is a short token, checked like a session's entrypoint, so a
 * record written by a newer build naming a host this build has no words for
 * still reads — and speaks with the default host's words. It sits beside
 * `sessions.ts` for the same reason that file does: every adapter needs it, and
 * no adapter may import another.
 */

/** The host every record without one belongs to: the launch host. */
export const DEFAULT_HOST = "claude-code";

/** A host name as a record keeps it: short, one lowercase token. */
export function isHostName(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9][a-z0-9._-]{0,47}$/.test(value);
}

/**
 * CLAUDE DESKTOP'S CHAT (2026-09-30, PR B of the host groundwork). One MCP
 * server per app, shared by every chat; no hooks, no conversation id on the
 * wire, no transcript. The server is its own "hook" there: a `wake` tool mints
 * the session, and a call that names none binds to the most recent live one
 * (`mcp/server.ts`). Cowork (local agent mode) is treated the same for now.
 */
export const DESKTOP_HOST = "claude-desktop";

/**
 * CLAUDE.AI'S CHAT, OVER THE WEB (2026-10-26, the claude.ai trial). A custom
 * connector: claude.ai web and mobile reach this server as remote MCP over
 * HTTPS (`adapters/remote/`), from Anthropic's cloud. Hookless, like Desktop's
 * chat — no SessionStart, no Stop, no transcript — so the server is its own hook
 * here too (`wake`), with its own place, `claude-ai:`. The HOST is decided by the
 * transport that launched the server, never by the client's name: what name the
 * remote client sends is unknown until the trial measures it, and `claude-ai`
 * is already Desktop's chat's name (`hostOfClient`).
 */
export const CLAUDE_AI_HOST = "claude-ai";

/**
 * OPENAI'S CODEX (2026-11-09, CX2: `adapters/codex/`). A host with hooks and
 * directories, like Claude Code — SessionStart, UserPromptSubmit, Stop and
 * SessionEnd drive the same lifecycle — whose model is NOT the counterpart
 * (Mike, 2026-11-09, option 2): it reads the counterpart's shared memory as a
 * record and writes as itself. Its MCP server is told so at launch
 * (`--host codex`), never by the client's name. Codex runs no night.
 */
export const CODEX_HOST = "codex";

/** The host's name as a person reads it, in a frame or a label. */
export const CODEX_HOST_NAME = "Codex";

/**
 * A READER HOST: one whose model reads this memory without being its
 * counterpart (`core/reader-note.ts`). Its writes carry the host in meta, a
 * `me` mark becomes the model's own note about itself, and the self page is
 * not its to write. Codex alone, today.
 */
export const READER_HOSTS: ReadonlySet<string> = new Set([CODEX_HOST]);

/** Is `host` a reader host (`READER_HOSTS`)? */
export function isReaderHost(host: string | undefined | null): boolean {
  return typeof host === "string" && READER_HOSTS.has(host);
}

/** The one place every claude.ai chat shares, as Desktop's chats share theirs. */
export const CLAUDE_AI_SCOPE = "claude-ai:";

/**
 * ANY OTHER APP ON THIS COMPUTER (2026-12-26): a local stdio MCP client that
 * says a name this build has no host for (VS Code and the rest). No hooks, so
 * no session start: `wake` is its start, as Desktop's chat's is. They share one
 * host and NO place: these apps open folders, so a chat files under the folder
 * its server was started in, as such an app's calls always did. Its words name
 * no app.
 */
export const LOCAL_APP_HOST = "local-app";

/**
 * THE HOOKLESS CHAT HOSTS and the place each files under. A server serving one
 * of these mints its sessions with `wake`, binds per call, and carries the
 * write-up ask on a tool result (`mcp/server.ts`, where `desktop` reads "a
 * hookless chat host").
 */
export const CHAT_HOST_SCOPES: Readonly<Record<string, string>> = {
  ["claude-desktop"]: "claude-desktop:",
  [CLAUDE_AI_HOST]: CLAUDE_AI_SCOPE,
};

/** Is `host` a chat host with no hooks (Desktop's chat, claude.ai, another local app)? */
export function isChatHost(host: string): boolean {
  return host === LOCAL_APP_HOST || Object.prototype.hasOwnProperty.call(CHAT_HOST_SCOPES, host);
}

/** The place a chat host files under, or null for a host with directories. */
export function chatScopeOf(host: string): string | null {
  return CHAT_HOST_SCOPES[host] ?? null;
}

/**
 * WHAT THE INSTALL AND QUICKSTART SAY ABOUT DESKTOP'S TOOL PERMISSION
 * (2026-10-02). Measured in a Desktop chat: its tools still asked before each
 * call, the model never called `wake`, answered "what do you remember about
 * yesterday" from `recall` alone, and called that slice the full record.
 * Nothing on disk says which setting Desktop holds, so it is said, not
 * measured; doctor's Claude Desktop line says it too.
 */
export const DESKTOP_ALWAYS_ALLOW =
  "In Claude Desktop, set the counterparts tools to Always allow, or a chat cannot wake on its own: Desktop asks before each tool, and until it may, the model does not call a tool nobody asked for.";

/**
 * THE ONE PLACE EVERY DESKTOP CHAT SHARES (owner, 2026-09-30: one pseudo-scope
 * for now, per-Project only if real use calls for it). Not a directory: it
 * never goes through `resolve` or `realpath` (`isPseudoScope`), so every
 * process spells it the same whatever its working directory.
 */
export const DESKTOP_SCOPE = "claude-desktop:";

/**
 * THE ENTRYPOINT CLAUDE CODE REPORTS IN DESKTOP'S CODE TAB — measured
 * 2026-10-01: a Code-tab session's registry record carried
 * `"entrypoint":"claude-desktop"` (from `CLAUDE_CODE_ENTRYPOINT`). The hooks
 * add the Code-tab wake line for it; Desktop's MCP server serves a named
 * Claude Code session only when its record says it (mcp CONTRACT G21).
 */
export const CODE_TAB_ENTRYPOINT = "claude-desktop";

/**
 * A SCOPE THAT IS A NAME, NOT A PATH — `claude-desktop:`, or a later
 * `claude-desktop:<something>`. A lowercase host-shaped token of two or more
 * characters, then a colon, and no path separator anywhere: no absolute path,
 * relative path or Windows drive (`c:`) reads as one. `sessions.ts#canonicalScope`
 * and `scopes.ts#canonicalScopePath` hand it back unchanged — resolved against a
 * working directory it would be a different string in every process.
 */
export function isPseudoScope(scope: string): boolean {
  return /^[a-z][a-z0-9._-]+:[^/\\]*$/.test(scope);
}

/**
 * WHICH HOST AN MCP CLIENT IS, from the `clientInfo.name` it sends at
 * `initialize` — the one signal a server has about who is talking to it, and
 * the one that holds when Desktop's config entry is ALSO loaded by Desktop's
 * Code tab (there the client is Claude Code, and the answer is null). Measured
 * 2026-09-30 (desktop-chat design §10): `claude-ai` for chat, and
 * `local-agent-mode-<entry name>` for Cowork. Any other name is another local
 * app's (`LOCAL_APP_HOST`, 2026-12-26). Null keeps Claude Code's behaviour: no
 * name at all, and the clients whose own hooks may wake them (`HOOKED_CLIENT`).
 */
/**
 * THE BELT UNDER THE CLIENT'S NAME: what Claude Code exports to every process it
 * starts, stdio MCP servers included (`claude-code/night-run.ts#HOST_SESSION_ENV`
 * strips the same three from a child for the same reason). A server whose
 * environment carries any of them was started BY Claude Code — Desktop's Code
 * tab included — whatever name its client sends, and keeps Claude Code's
 * behaviour: the Code tab's client name was never measured, and a Code-tab
 * server turned into Desktop's would file every call that names no session
 * under the most recent Desktop chat, and serve the session's own id only as
 * Desktop's server does (mcp CONTRACT G21). (Measured 2026-10-01: the Code
 * tab's own server does stay Claude Code's — but the counterparts tools its
 * model calls are Desktop's server, which is why G21 exists.)
 * Returns the variable that said so, or null.
 */
export const CLAUDE_CODE_ENV_MARKERS = ["CLAUDE_PROJECT_DIR", "CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT"] as const;

export function claudeCodeEnvMarker(env: Readonly<Record<string, string | undefined>>): string | null {
  for (const name of CLAUDE_CODE_ENV_MARKERS) {
    const value = env[name];
    if (typeof value === "string" && value.length > 0) return name;
  }
  return null;
}

/**
 * CLIENTS WHOSE HOOKS MAY ALREADY WAKE THEM, by how the name begins: Claude
 * Code; Cursor, which can load Claude Code's hooks from `~/.claude/settings.json`
 * (it sends `cursor-vscode`: read in Cursor 3.19.13's own bundle, 2026-12-26;
 * its command line's name was not measured, hence the prefix); and Codex, which
 * is registered with `--host codex` when its hooks are ours. A `wake` tool there
 * would wake them twice.
 */
const HOOKED_CLIENT = /^(claude-code|cursor|codex)/i;

export function hostOfClient(clientName: unknown): string | null {
  if (typeof clientName !== "string" || clientName.trim().length === 0) return null;
  if (clientName === "claude-ai" || clientName.startsWith("local-agent-mode-")) return DESKTOP_HOST;
  return HOOKED_CLIENT.test(clientName) ? null : LOCAL_APP_HOST;
}

/**
 * VS CODE, WHATEVER ITS ENVIRONMENT SAYS (2026-12-26). `code` typed in a Claude
 * Code terminal hands VS Code that terminal's environment, markers included, and
 * VS Code hands it to its MCP servers. Claude Code never sends these names, so
 * here the name wins over `claudeCodeEnvMarker`. Only names known to be an
 * app's own: a proxy that Claude Code started also sends an unknown name, and
 * the markers are right about it. VS Code 1.149 was seen to send two, from two
 * servers of ours it starts side by side: `Visual Studio Code` (the editor;
 * Insiders adds a suffix) and `vscode-agent-host` (Copilot's agent runtime).
 */
export function neverClaudeCode(clientName: unknown): boolean {
  return typeof clientName === "string" && (clientName.startsWith("Visual Studio Code") || clientName === "vscode-agent-host");
}

/**
 * MCP CLIENTS WHOSE CHAT CAN'T HOLD THE NIGHT'S CHAIN OF CALLS (GW1, 2026-12-05;
 * brief ~/counterparts-notes/2026-12-05-briefs/GW1-gemini-no-night-chain.md).
 * Gemini's web app (`clientInfo.name` "Gemini") follows the first-chat night line
 * literally and hung at "Connecting to Counterparts" for a minute on "hi": its
 * wake never tells the model to run the night, and leaves the day's night for
 * another host (`server.ts#claudeAiNight`). The exact name, one set: another
 * client found to do this is added here.
 */
export const NO_NIGHT_CHAIN_CLIENTS: ReadonlySet<string> = new Set(["Gemini"]);

/**
 * WHICH AI A CALL ON THE REMOTE DOOR CAME FROM, AS WAKE NAMES IT (GAUNTLET-R1, 2026-12-19). The remote door's
 * server is `claude-ai` whoever calls it (`CLAUDE_AI_HOST`: one place, one set of chat sessions, one night for
 * every AI on the account), and that stays. But wake also told the model its `host`, and ChatGPT read
 * "claude-ai" there and told the person it was connected as claude.ai. So wake names the calling AI instead:
 * the door's word when it knows it for sure (hosted: the sign-in's client, `McpCallContext.host`), else this
 * connection's `clientInfo.name` from this table, else `claude-ai`. The names were read from the live call log
 * (12-19: ChatGPT sends "openai-mcp" 1.0.0, claude.ai "Anthropic/ClaudeAI"; Gemini's "Gemini" is GW1's).
 * Only what wake SAYS: the scope, the sessions and the nights still key on `CLAUDE_AI_HOST`.
 */
export const CHATGPT_HOST = "chatgpt";
export const GEMINI_HOST = "gemini";
export const REMOTE_CLIENT_HOSTS: Readonly<Record<string, string>> = { "openai-mcp": CHATGPT_HOST, Gemini: GEMINI_HOST };

/** The AI a remote client's `clientInfo.name` says it is (`REMOTE_CLIENT_HOSTS`), or null. */
export function remoteHostOf(clientName: string | null | undefined): string | null {
  return typeof clientName === "string" && Object.hasOwn(REMOTE_CLIENT_HOSTS, clientName) ? (REMOTE_CLIENT_HOSTS[clientName] as string) : null;
}

/**
 * The AI a call on the remote door came from: the door's word (the sign-in's client) first, then the connection's
 * client name; null when neither says. One rule for what a result says and for the door's log line of it.
 */
export function remoteAiOf(signIn: string | null | undefined, clientName: string | null | undefined): string | null {
  return typeof signIn === "string" && signIn.length > 0 ? signIn : remoteHostOf(clientName);
}

/** The store meta key set once at the first `initialize` from such a client (GW1): it survives a deploy. */
export const NO_NIGHT_CHAIN_SEEN_KEY = "adapter.hosts.noNightChainSeen";

/** Is this the name of a client whose chat must not be told to run the night (`NO_NIGHT_CHAIN_CLIENTS`)? */
export function runsNoNightChain(clientName: string | null | undefined): boolean {
  return typeof clientName === "string" && NO_NIGHT_CHAIN_CLIENTS.has(clientName);
}

/**
 * MCP CLIENTS SHOWN TO HAND THE MODEL A RESULT'S TEXT (DIR3b, 2026-12-15, the
 * directory policy pass's O14 / 5.B). For these alone, on claude.ai, a long
 * field (launch `prompt`, a question's `answer`) is sent once, in the text,
 * and `structuredContent` says where it went (`server.ts#resultOnce`). EMPTY
 * ON PURPOSE: nothing is cut until a probe shows the host reads the text. The
 * probe: a tool whose text and `structuredContent` carry DIFFERENT words, asked
 * about in a real chat on claude.ai, ChatGPT and Gemini (the 11-02 widget-probe
 * server is the template). A host whose model quotes the text's words gets its
 * exact `clientInfo.name` added here. Claude Code reads `structuredContent`
 * alone (the 09-29 finding, `mcp/NOTES.md`), so it never belongs here.
 * Mutable only so a test can add a name and take it out again.
 */
export const TEXT_READING_CLIENTS: Set<string> = new Set();

/** Is this client shown to read the text copy (`TEXT_READING_CLIENTS`)? */
export function readsText(clientName: string | null | undefined): boolean {
  return typeof clientName === "string" && TEXT_READING_CLIENTS.has(clientName);
}

/**
 * A "NO FOLDER" SCRATCH WORKSPACE OF DESKTOP'S CODE TAB (2026-09-30, brief item
 * 10). A Code-tab session started without a folder runs in a directory Desktop
 * makes for it and deletes with the session —
 * `~/Library/Application Support/Claude/scratch-workspaces/<id>/<id>/scratch-<date>-<hex>`,
 * the shape seen in Claude Code's own project list on 2026-09-30 — so asking
 * the first-launch scope question there would leave a `scopes.json` entry for
 * a folder that is about to vanish. The hooks skip the question inside one;
 * everything else runs there as in any directory.
 */
export function isDesktopScratchWorkspace(dir: string): boolean {
  return /\/Library\/Application Support\/Claude\/scratch-workspaces(\/|$)/.test(dir);
}

/** The sentences a tool result or a notice says about the host it is read in. */
export interface HostWording {
  /**
   * How to load a newer build into this host's connection to the MCP server —
   * the whole sentence, ending a line that already said what changed
   * ("Counterparts was updated. <this>").
   */
  readonly reconnect: string;
  /**
   * The same step as the first of two, when doing it may not be enough
   * ("<this>; if that does not help, run `counterparts doctor`.").
   */
  readonly reconnectFirst: string;
  /**
   * What switching this place OFF (or pausing it) does, as the `scope` tool's
   * result says it — the host's machinery named in the host's terms.
   */
  readonly scopeOff: string;
  /** What switching it back ON does, the same way. */
  readonly scopeOn: string;
  /** Every other tool's refusal while this place is OFF, and the way back on. */
  readonly offRefusal: (at: RefusalPlace) => string;
  /** The same while it is PAUSED. */
  readonly pausedRefusal: (at: RefusalPlace) => string;
  /** The `scope` tool's read, when this place (or a parent) has a setting. */
  readonly scopeReadSet: string;
  /** The same when nothing is set, so it is on by default. */
  readonly scopeReadUnset: string;
  /**
   * Does a `scope` result name the registry file's path? Where the person can
   * open that file it helps; claude.ai's is the server's, a path its person
   * can do nothing with.
   */
  readonly scopeShowsRegistry: boolean;
}

/**
 * WHERE A REFUSAL STANDS, as its words name it (`mcp/server.ts#refuseScopeOff`,
 * 2026-10-10). The refusals said `counterparts scope . --on`; `.` is wherever
 * the line is typed — the model's shell after a `cd`, another terminal — and
 * `--resume` refuses a directory that only inherits a parent's pause. So the
 * place is named, the entry that set it is named when it is an ancestor's, and
 * each console line arrives built (`scopes.ts#scopeCommand`: the folder, the
 * plugin's launcher, `--config`), because this module may not import the one
 * that builds it (`scopes.ts` imports this one).
 */
export interface RefusalPlace {
  /** This place, as a person reads it: `~/proj/sub`, or `claude-desktop:`. */
  readonly here: string;
  /** The ancestor whose entry set it, read the same way; null when the entry is this place's own. */
  readonly inherited: string | null;
  /** The console line for the entry that set it, with `flag`. */
  readonly entryCommand: (flag: string) => string;
  /** The console line for this place itself, with `flag`. */
  readonly hereCommand: (flag: string) => string;
}

/**
 * THE TABLE. Claude Code's and Claude Desktop's; a host added later brings its
 * own entry, and `wordingFor` gives any host without one the default host's words.
 */
export const HOST_WORDING: Readonly<Record<string, HostWording>> = {
  [DEFAULT_HOST]: {
    reconnect: "Run /mcp and Reconnect to load it.",
    reconnectFirst: "Run /mcp and Reconnect",
    scopeOff:
      "This directory is no longer recorded or read. The hooks will produce nothing here and every other tool will refuse until it is turned back on — including in a new session, which is the point.",
    // WHAT TURNING IT BACK ON ACTUALLY DOES, said exactly (#92 review, F1). It
    // is not "the next session": the hooks act at their next boundary in THIS
    // one. What they do not do is reach back — a session that started outside
    // the memory has its first boundary move the read cursor past everything
    // already said, recording none of it, so the stretch that ran while this
    // directory was off or paused stays out of the memory for good.
    scopeOn:
      "Recorded. This takes effect for the tools immediately, and for the hooks at their next boundary in this session. Nothing said before now is recorded — the conversation that happened while this directory was off or paused is passed over, not collected — and remembering starts from here.",
    // A PARENT'S SETTING (2026-10-10). The `scope` tool sets only this
    // directory: `on` turns it on here alone, and `resume` refuses a directory
    // with no entry of its own. So an inherited pause names the console line
    // for the parent, and says what the tool can and cannot do here.
    offRefusal: (at) =>
      at.inherited === null
        ? `Counterparts is off for this directory (${at.here}). Nothing is recorded or read here — call \`scope\` with mode \`on\`, or run \`${at.hereCommand("--on")}\`.`
        : `Counterparts is off for ${at.inherited}, which includes this directory (${at.here}). Nothing is recorded or read here — call \`scope\` with mode \`on\`, or run \`${at.hereCommand("--on")}\`, to turn it on here alone; \`${at.entryCommand("--on")}\` turns all of ${at.inherited} back on.`,
    pausedRefusal: (at) =>
      at.inherited === null
        ? `Counterparts is paused for this directory (${at.here}). Nothing is recorded or read here until it is resumed — call \`scope\` with mode \`resume\`, or run \`${at.entryCommand("--resume")}\`.`
        : `Counterparts is paused for ${at.inherited}, which includes this directory (${at.here}). Nothing is recorded or read here until it is resumed — run \`${at.entryCommand("--resume")}\`. The \`scope\` tool sets only this directory: mode \`resume\` refuses here, and mode \`on\` turns this directory on alone while ${at.inherited} stays paused.`,
    scopeReadSet: "This is what the host's scope registry says about this directory.",
    scopeReadUnset: "Nothing is set for this directory or any parent, so it is on by default. Ask the user before setting it.",
    scopeShowsRegistry: true,
  },
  // Desktop has no `/mcp` and no hooks: the one server every chat talks to is
  // started with the app, so a newer build loads when the app does.
  [DESKTOP_HOST]: {
    reconnect: "Quit and reopen Claude Desktop to load it.",
    reconnectFirst: "Quit and reopen Claude Desktop",
    scopeOff:
      "Claude Desktop's chats are no longer recorded or read. Every other tool will refuse until it is turned back on — including in a new chat, which is the point.",
    scopeOn:
      "Recorded. This takes effect immediately, for every tool in every Claude Desktop chat. Nothing is collected from before now: Desktop chat keeps no transcript here, so only what is written through the tools is remembered.",
    // `claude-desktop:` is a name, governed only by its own entry, so nothing
    // here is inherited; the console line still carries `--config` when needed.
    offRefusal: (at) =>
      `Counterparts is off for Claude Desktop's chats. Nothing is recorded or read here — call \`scope\` with mode \`on\`, or run \`${at.hereCommand("--on")}\`.`,
    pausedRefusal: (at) =>
      `Counterparts is paused for Claude Desktop's chats. Nothing is recorded or read here until it is resumed — call \`scope\` with mode \`resume\`, or run \`${at.entryCommand("--resume")}\`.`,
    scopeReadSet: "This is what the host's scope registry says about this directory.",
    scopeReadUnset: "Nothing is set for this directory or any parent, so it is on by default. Ask the user before setting it.",
    scopeShowsRegistry: true,
  },
  // claude.ai has no app to reopen and no `/mcp`: the server behind the
  // connector is a process somebody started, and a newer build loads when it
  // is started again.
  [CLAUDE_AI_HOST]: {
    reconnect: "Restart the Counterparts server behind this connector to load it.",
    reconnectFirst: "Restart the Counterparts server behind this connector",
    scopeOff:
      "claude.ai's chats are no longer recorded or read. Every other tool will refuse until it is turned back on — including in a new chat, which is the point.",
    scopeOn:
      "Recorded. This takes effect immediately, for every tool in every claude.ai chat. Nothing is collected from before now: claude.ai keeps no transcript here, so only what is written through the tools is remembered.",
    // NO TERMINAL HERE (2026-11-03, the 11-03 reviews): a claude.ai person has
    // no `counterparts scope` to run, and on hosted one account is one memory
    // (ROADMAP's words). The `scope` tool is the whole way back.
    offRefusal: () =>
      "Counterparts' memory is off for claude.ai. Nothing is recorded or read until it is turned back on — call `scope` with mode `on` when the person says.",
    pausedRefusal: () =>
      "Counterparts' memory is paused for claude.ai. Nothing is recorded or read until it is resumed — call `scope` with mode `resume` when the person says.",
    scopeReadSet: "One account is one memory: they can pause it or turn it off, and back on. This is what it is set to now.",
    scopeReadUnset: "One account is one memory: they can pause it or turn it off, and back on. Nothing is set, so it is on.",
    scopeShowsRegistry: false,
  },
  // Another app on this computer: how it restarts a server is its own, so the
  // words say what to do and not where. Its place is a real folder. Someone
  // running through `npx` has no `counterparts` command, so the way back is the
  // `scope` tool, for this folder alone; a parent's setting is never offered up.
  [LOCAL_APP_HOST]: {
    reconnect: "Restart the counterparts MCP server in this app, or quit and reopen the app, to load it.",
    reconnectFirst: "Restart the counterparts MCP server in this app, or quit and reopen the app",
    scopeOff:
      "This folder is no longer recorded or read. Every other tool will refuse here until it is turned back on — including in a new chat, which is the point.",
    scopeOn:
      "Recorded. This takes effect immediately, for this folder. Nothing is collected from before now: no transcript is kept here, so only what is written through the tools is remembered.",
    offRefusal: (at) =>
      `Counterparts is off for ${at.inherited === null ? `this folder (${at.here})` : `this folder (${at.here}), because it is off for ${at.inherited}`}. Nothing is recorded or read here. When they say so, call \`scope\` with mode \`on\` to turn it on for this folder${at.inherited === null ? "" : " alone"}.`,
    pausedRefusal: (at) =>
      at.inherited === null
        ? `Counterparts is paused for this folder (${at.here}). Nothing is recorded or read here until it is resumed. When they say so, call \`scope\` with mode \`resume\`.`
        : `Counterparts is paused for this folder (${at.here}), because it is paused for ${at.inherited}. Nothing is recorded or read here. When they say so, call \`scope\` with mode \`on\` to turn it on for this folder alone.`,
    scopeReadSet: "This is what is set for this folder (`setBy` names the folder that set it).",
    scopeReadUnset: "Nothing is set for this folder or any parent, so it is on by default. Ask the user before setting it.",
    scopeShowsRegistry: true,
  },
  // Codex starts its MCP servers with each session (CX2, 2026-11-09): a newer
  // build loads in the next Codex session. Its directories are real ones, so
  // the scope words are Claude Code's, with Codex's machinery named.
  [CODEX_HOST]: {
    reconnect: "Start a new Codex session to load it.",
    reconnectFirst: "Start a new Codex session",
    scopeOff:
      "This directory is no longer recorded or read. The Codex hooks will produce nothing here and every other tool will refuse until it is turned back on — including in a new session, which is the point.",
    scopeOn:
      "Recorded. This takes effect for the tools immediately, and for the Codex hooks at their next boundary in this session. Nothing said before now is recorded — the conversation that happened while this directory was off or paused is passed over, not collected — and remembering starts from here.",
    offRefusal: (at) =>
      at.inherited === null
        ? `Counterparts is off for this directory (${at.here}). Nothing is recorded or read here — call \`scope\` with mode \`on\`, or run \`${at.hereCommand("--on")}\`.`
        : `Counterparts is off for ${at.inherited}, which includes this directory (${at.here}). Nothing is recorded or read here — call \`scope\` with mode \`on\`, or run \`${at.hereCommand("--on")}\`, to turn it on here alone; \`${at.entryCommand("--on")}\` turns all of ${at.inherited} back on.`,
    pausedRefusal: (at) =>
      `Counterparts is paused for ${at.inherited ?? `this directory (${at.here})`}. Nothing is recorded or read here until it is resumed — run \`${at.entryCommand("--resume")}\`.`,
    scopeReadSet: "This is what the host's scope registry says about this directory.",
    scopeReadUnset: "Nothing is set for this directory or any parent, so it is on by default. Ask the user before setting it.",
    scopeShowsRegistry: true,
  },
};

/** The words for `host`, or the default host's when it has none of its own. */
export function wordingFor(host: string = DEFAULT_HOST): HostWording {
  return HOST_WORDING[host] ?? (HOST_WORDING[DEFAULT_HOST] as HostWording);
}

/**
 * WHO UPGRADES A STORE ON AN OLDER SCHEMA, in the words of the hosts that use
 * it (2026-10-01). A read-only door — the console, the dashboard — meets such a
 * store and says the first writer will copy and upgrade it. "The next Claude
 * Code session" is false for a person with only Claude Desktop, where that
 * writer is Desktop's memory server as it starts. `hosts` is the set the
 * store's session registry has seen (`sessions.ts#hostsSeen`); with both, or
 * neither known, the words name both.
 *
 *   - `who` is the subject of "… copies it and upgrades it";
 *   - `open` is what to do for it to happen, lower case, imperative.
 */
export function upgradeWords(hosts: ReadonlySet<string>): { readonly who: string; readonly open: string } {
  const code = hosts.has(DEFAULT_HOST);
  const desk = hosts.has(DESKTOP_HOST);
  if (hosts.has(LOCAL_APP_HOST) && !code && !desk) {
    return { who: "the memory server your app starts", open: "restart the counterparts MCP server in the app you use it from" };
  }
  if (desk && !code) {
    // Not "quit and reopen it" (2026-10-01, random-f2's item 14): with
    // Desktop left running, the background worker its next chat starts runs
    // the installed code and upgrades the store, as the 0.3.10 notes say.
    // Quitting is what a running server needs to LOAD the new code (`reconnect`).
    return { who: "Claude Desktop's memory server", open: "open Claude Desktop, or start a new chat in it if it is already open" };
  }
  if (code && !desk) return { who: "the next Claude Code session", open: "start a Claude Code session" };
  return {
    who: "the next session, in Claude Code or Claude Desktop,",
    open: "start a Claude Code session or open Claude Desktop",
  };
}
