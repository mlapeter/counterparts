/**
 * `adapters/mcp/` — the deliberate tools, over the wire.
 *
 * The dependency direction is one-way and asserted by a test: the core imports
 * NOTHING from this directory (CONTRACT §5 G9, constitution line 5). Everything
 * exported here is host-shaped; everything imported from `../../core/` is
 * host-agnostic.
 */
export {
  ERROR_CODES,
  FrameReader,
  JSONRPC_VERSION,
  LATEST_PROTOCOL_VERSION,
  PROTOCOL_VERSIONS,
  encodeMessage,
  failure,
  isNotification,
  negotiateVersion,
  parseLine,
  success,
} from "./protocol.js";
export type { ErrorResponse, Id, ParsedLine, Request, Response, SuccessResponse } from "./protocol.js";

export { CLAUDE_AI_TOOLS, CLAUDE_AI_WAKE, DESKTOP_TOOLS, TOOLS, TOOL_ALIASES, TOOL_NAMES, WAKE, canonicalToolName, renderDescription, toolDefinitions, toolListFor, toolSpec } from "./tools.js";
export type { Privilege, ToolName, ToolSpec } from "./tools.js";

export {
  RECALL_BODY_CHARS,
  RECALL_EXCERPT_CHARS,
  RECALL_ID_RESULT_CHARS,
  RECALL_MAX_IDS,
  RECALL_RESULT_CHARS,
  boundById,
  hasFaded,
  deliberateRecall,
  embedQuestion,
  expandHandle,
  expandIds,
  provenanceOf,
  provenanceParts,
} from "./deliberate.js";
export type {
  BoundedMemory,
  BoundedResult,
  DeliberateInput,
  DeliberateOptions,
  DeliberateReason,
  DeliberateResult,
  Recalled,
} from "./deliberate.js";

export {
  FACTS_EARLIER_SHOWN,
  FACTS_MEANING_CAP,
  FACTS_PAGE_SIZE,
  FACTS_WEAK_FRACTION,
  factsRecall,
  renderFacts,
} from "./facts.js";
export type { FactItem, FactsContext, FactsResult, FactsTime, FactWay } from "./facts.js";
export { meaningRecall, renderMeaning } from "./meaning.js";
export type { MeaningContext, MeaningResult } from "./meaning.js";

export {
  DESKTOP_DREAM_NOTE,
  DESKTOP_INSTRUCTIONS,
  McpServer,
  NO_DESKTOP_SESSION,
  SEEN_SESSIONS,
  SERVER_NAME,
  SERVER_VERSION,
  START_PROMPT,
  desktopBindNote,
  desktopWriteUpAsk,
  hostScope,
  resolveScope,
} from "./server.js";
export type {
  McpEvent,
  McpServerOptions,
  QuestionEmbedder,
  ScopeSource,
  ToolResult,
} from "./server.js";

export { serveStdio } from "./stdio.js";
export type { StdioOptions } from "./stdio.js";

import { Counterpart } from "../../core/counterpart.js";
import type { CounterpartEvent } from "../../core/counterpart.js";
import { chosenDir } from "../../core/store/index.js";
import type { Embedder } from "../../core/store/index.js";
import type { ToldSurface } from "../../core/told.js";
import { McpServer } from "./server.js";
import type { McpServerOptions } from "./server.js";

export interface OpenServerOptions extends Omit<McpServerOptions, "counterpart"> {
  /** Where the memory lives. Defaults to the store's own resolution. */
  dir?: string;
  observer?: boolean;
  /**
   * The STORE's sync embedder — the same `Embedder` the hooks hand their store,
   * carrying its identity. Absent, it is taken from `embedder` when that is a
   * full live embedder (the entry point's `openEmbedder` result is one), so the
   * entry point needs no second argument.
   *
   * Why the server's store needs it (review of #190, MAJOR 1; INTERFACE-GAPS
   * §7): a store opened with no identity never reconciles box 3's tag, and this
   * server ranks its `recall` question against box 3. With the identity it
   * reconciles like every hook does — a held or mismatched table answers
   * nothing instead of a cosine across two models — and, under the static
   * table, a memory noted through `note` gets its vector at write time. The
   * paid seat's sync face is a cache, so passing it costs no call.
   */
  embed?: Embedder;
  /** Where the store's pre-migration copy goes — the host config's
   *  `snapshots.dir`, so it lands where rotation and doctor look. */
  snapshotsDir?: string;
  /** The host config's `timeZone` (docs/time.md); absent, the machine's zone. */
  timeZone?: string;
  /** The host config's `pageWriter.mode` — `off` stops the reflection's page
   *  write too (owner ruling D3 on #256). Absent: `session`. */
  pageWriterMode?: "session" | "off";
  /** The host's morning-share setting (`CounterpartOptions.shares` and
   *  `sharesPerWeek`, 2026-11-13, an experiment). Absent: on, no cap. */
  shares?: "on" | "off";
  sharesPerWeek?: number;
  /** The host's "same as" links setting (`CounterpartOptions.sameLinks`, S2). Absent: on. */
  sameLinks?: "on" | "off";
  /** Person cards off on this host, whatever the store says (`StoreOptions.personCards`). Absent: the store decides. */
  personCards?: "off";
  /** `OpenDbOptions.walPages` for the store's database: a host whose backups are streamed from its `-wal`. Absent: SQLite's own. */
  walPages?: number;
  /** "Coming up" names what is ahead (`CounterpartOptions.comingUpAhead`, 2026-12-22, an experiment). Absent: off. */
  comingUpAhead?: boolean;
  /** The host's look-back and story reserve (`CounterpartOptions.lookBack`, A, 2026-12-04). Absent: off. */
  lookBack?: boolean;
  /** Which surface this server serves, for the starter memories' words
   *  (`Counterpart.open`'s `toldSurface`, EX1): the stdio entry point says
   *  `local`, hosted's tenant open says `hosted`. Absent: never switched. */
  toldSurface?: ToldSurface;
  /** The brain's own events, for the process log (`adapters/log/`). */
  onCounterpartEvent?: (e: CounterpartEvent) => void;
  /** The store's clock (tests that move time); the system clock when absent. `now` is the server's own. */
  storeNow?: () => number;
}

/** The sync face of a live embedder, when `embedder` is one. Duck-typed on purpose: this file must not import the claude-code adapter. */
function embedOf(embedder: OpenServerOptions["embedder"]): Embedder | undefined {
  const candidate = (embedder as { embed?: unknown } | null | undefined)?.embed;
  return typeof candidate === "function" ? (candidate as Embedder) : undefined;
}

/**
 * Open a brain and wrap it in the tools. The host facts — the data dir, whose
 * session this is, which session id the deposits belong to — travel as
 * ARGUMENTS, never as ambient state this file reads for itself (scar §2.13).
 */
export function openServer(opts: OpenServerOptions = {}): McpServer {
  // The caller's own options, so a mistake in them is refused and not dropped.
  const dir = chosenDir(opts);
  const embed = opts.embed ?? embedOf(opts.embedder);
  let server: McpServer | undefined;
  const counterpart = Counterpart.open({
    ...(embed === undefined ? {} : { embed }),
    dir,
    ...(opts.snapshotsDir === undefined ? {} : { snapshotsDir: opts.snapshotsDir }),
    ...(opts.timeZone === undefined ? {} : { timeZone: opts.timeZone }),
    ...(opts.pageWriterMode === undefined ? {} : { pageWriterMode: opts.pageWriterMode }),
    ...(opts.shares === undefined ? {} : { shares: opts.shares }),
    ...(opts.sharesPerWeek === undefined ? {} : { sharesPerWeek: opts.sharesPerWeek }),
    ...(opts.sameLinks === undefined ? {} : { sameLinks: opts.sameLinks }),
    ...(opts.personCards === "off" ? { personCards: "off" as const } : {}),
    ...(opts.walPages === undefined ? {} : { walPages: opts.walPages }),
    ...(opts.comingUpAhead === true ? { comingUpAhead: true } : {}),
    ...(opts.lookBack === true ? { lookBack: true } : {}),
    ...(opts.toldSurface === undefined ? {} : { toldSurface: opts.toldSurface }),
    ...(opts.observer === undefined ? {} : { observer: opts.observer }),
    onEvent: (e) => {
      server?.sawEvent(e);
      opts.onCounterpartEvent?.(e);
    },
    ...(opts.storeNow === undefined ? {} : { now: opts.storeNow }),
  });
  server = new McpServer({
    counterpart,
    ...(opts.session === undefined ? {} : { session: opts.session }),
    ...(opts.scope === undefined ? {} : { scope: opts.scope }),
    // The embedder is the ENTRY POINT's to open: this file composes, it does
    // not read a configuration (server.ts's header).
    ...(opts.embedder === undefined ? {} : { embedder: opts.embedder }),
    ...(opts.registryDir === undefined ? {} : { registryDir: opts.registryDir }),
    ...(opts.scopesFile === undefined ? {} : { scopesFile: opts.scopesFile }),
    ...(opts.scopeCommand === undefined ? {} : { scopeCommand: opts.scopeCommand }),
    ...(opts.install === undefined ? {} : { install: opts.install }),
    ...(opts.sessionTtlMs === undefined ? {} : { sessionTtlMs: opts.sessionTtlMs }),
    ...(opts.keepsWakeFresh === undefined ? {} : { keepsWakeFresh: opts.keepsWakeFresh }),
    ...(opts.resultCeilingChars === undefined ? {} : { resultCeilingChars: opts.resultCeilingChars }),
    // Which host, and what Claude Desktop's `wake` needs (2026-09-30) — carried
    // through unchanged; the server decides what to do with them.
    ...(opts.host === undefined ? {} : { host: opts.host }),
    ...(opts.canary === undefined ? {} : { canary: opts.canary }),
    ...(opts.lifecycle === undefined ? {} : { lifecycle: opts.lifecycle }),
    ...(opts.wakeNotice === undefined ? {} : { wakeNotice: opts.wakeNotice }),
    ...(opts.removal === undefined ? {} : { removal: opts.removal }),
    ...(opts.nights === undefined ? {} : { nights: opts.nights }),
    ...(opts.syncLog === undefined ? {} : { syncLog: opts.syncLog }),
    ...(opts.manifestVersion === undefined ? {} : { manifestVersion: opts.manifestVersion }),
    ...(opts.pluginVersion === undefined ? {} : { pluginVersion: opts.pluginVersion }),
    ...(opts.env === undefined ? {} : { env: opts.env }),
    ...(opts.launchObserver === undefined ? {} : { launchObserver: opts.launchObserver }),
    ...(opts.transcripts === undefined ? {} : { transcripts: opts.transcripts }),
    ...(opts.writerTier === undefined ? {} : { writerTier: opts.writerTier }),
    ...(opts.onEvent === undefined ? {} : { onEvent: opts.onEvent }),
    ...(opts.afterCall === undefined ? {} : { afterCall: opts.afterCall }),
    ...(opts.now === undefined ? {} : { now: opts.now }),
  });
  return server;
}
