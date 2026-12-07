/**
 * TRANSCRIPT SEARCH, THE SHARED HALF (P8 lane S, 2026-12-06). A leaf beside
 * `scopes.ts` and `update-check.ts`, because the MCP server, the worker, the
 * hook, doctor and the console all need the same answers and adapters never
 * import each other:
 *
 * - **The boundary** (`transcriptFence`, design note §1): a session is read,
 *   indexed or answered only when its folder is a real directory this store
 *   has captured (the span buffer's legend, which only grows, so it outlives
 *   retention), and the scope registry says that folder is on (or unset). Off,
 *   paused and observer refuse; so does a registry that cannot be read whole,
 *   or a session with no folder. Fail closed, every way.
 * - **The switch for Claude Code's own transcripts** (`hostTranscripts`):
 *   on by default on the npm install (Mike, 12-06 16:39), off in every plugin
 *   build behind ONE constant, `PLUGIN_READS_HOST_TRANSCRIPTS` (the plugin
 *   directory's rule 1F is still open with him). The person turns it off with
 *   `counterparts transcripts --off` (a store meta key every process reads),
 *   `"transcripts": {"claudeCode": false}`, or `COUNTERPARTS_TRANSCRIPTS=off`.
 * - **Cold until told**: nothing reads Claude Code's files until the one-time
 *   notice has been shown to the person (`TRANSCRIPTS_NOTICE_KEY`).
 * - **This folder only, unless the owner said everywhere** (§3, N3): verbatim
 *   log text from another folder never reaches a session unless
 *   `"transcripts": {"everywhere": true}`.
 * - **The refresh**: the sources, fenced, put into the index under a deadline.
 */
import { existsSync } from "node:fs";

import { fenced } from "../core/transcripts/index.js";
import type { TranscriptSource } from "../core/transcripts/index.js";
import { spanTranscripts } from "../core/transcripts/spans-source.js";
import { TRANSCRIPT_MAX_DAYS, openTranscriptIndex, transcriptIndexPath } from "../core/transcripts/search.js";
import type { IndexFence, RefreshReport, TranscriptIndex } from "../core/transcripts/search.js";
import type { SpanBuffer } from "../core/remember/spans.js";
import type { AdapterConfig } from "./config.js";
import { isPseudoScope } from "./hosts.js";
import type { InstallRoute } from "./plugin.js";
import { TRANSPILED } from "./runtime.js";
import { canonicalScopePath, lookupScope, readScopes, stanceOfMode } from "./scopes.js";

/**
 * THE ONE SWITCH for the plugin builds (the directory's transpiled tree, the
 * marketplace's core flavor, the single binary run as the plugin): false, so
 * no plugin copy reads `~/.claude/projects` whatever its configuration says,
 * until rule 1F is settled with Mike. Flip it here and nowhere else.
 */
export const PLUGIN_READS_HOST_TRANSCRIPTS = false;

/** `COUNTERPARTS_TRANSCRIPTS=off` (or 0, false, no) where Counterparts runs: Claude Code's transcripts are not read. */
export const TRANSCRIPTS_ENV = "COUNTERPARTS_TRANSCRIPTS";
/** Store meta: `off` when the person said so (`counterparts transcripts --off`). */
export const TRANSCRIPTS_OFF_KEY = "adapter.transcripts.claude-code";
/** Store meta: the ISO time the one-time notice was shown. Until then nothing reads Claude Code's files. */
export const TRANSCRIPTS_NOTICE_KEY = "adapter.transcripts.notice";

/** The command that turns it off, as the notice and doctor say it. */
export const TRANSCRIPTS_OFF_COMMAND = "counterparts transcripts --off";

/**
 * THE ONE-TIME NOTICE, for the person (the hook's `systemMessage`, at the
 * first prompt a person types after this version). Says what is read, that
 * it stays here, the this-folder rule and its setting, and the way off.
 */
export const TRANSCRIPTS_NOTICE =
  "Counterparts now also searches this computer's Claude Code transcripts (~/.claude/projects) when your Claude looks something up, for folders it already remembers. It reads them here and keeps a search copy beside your memory; nothing leaves this machine. A search sees only the folder it runs in (to search every folder, set \"transcripts\": {\"everywhere\": true} in claude-code.json). To turn it off: " +
  `\`${TRANSCRIPTS_OFF_COMMAND}\`.`;

/** The check-before-advising line (§4) as the wake says it, above Still open, where a source has been read. */
export const CHECK_LOG_WAKE_LINE =
  "Before reporting the state of open work or recommending a step, check the log since it was last updated: recall mode \"transcripts\" searches past sessions' words here.";

/** Why Claude Code's transcripts are, or are not, read here. */
export type HostTranscriptsWhy = "on" | "plugin-build" | "observer" | "env-off" | "config-off" | "asked-off";

/**
 * Whether this copy reads Claude Code's own transcripts. Reads no file: the
 * caller hands what it has (`asked`: the store's `TRANSCRIPTS_OFF_KEY`, when a
 * store is open). Pure.
 */
export function hostTranscripts(input: {
  readonly config: AdapterConfig;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly route?: InstallRoute;
  readonly transpiled?: boolean;
  readonly asked?: string | undefined;
}): { readonly on: boolean; readonly why: HostTranscriptsWhy } {
  const plugin = (input.transpiled ?? TRANSPILED) || input.route === "plugin" || input.route === "either";
  if (plugin && !PLUGIN_READS_HOST_TRANSCRIPTS) return { on: false, why: "plugin-build" };
  if (input.config.observer === true) return { on: false, why: "observer" };
  const env = (input.env[TRANSCRIPTS_ENV] ?? "").trim().toLowerCase();
  if (env === "off" || env === "0" || env === "false" || env === "no") return { on: false, why: "env-off" };
  if (input.config.transcripts?.claudeCode === false) return { on: false, why: "config-off" };
  if (input.asked === "off") return { on: false, why: "asked-off" };
  return { on: true, why: "on" };
}

/**
 * The folders this store has captured, real directories only: each as the
 * legend spells it and canonical (both, deduplicated), because a host names a
 * folder by the path it saw (`/tmp/x` or `/private/tmp/x`). The fence compares
 * canonical forms; the Claude Code reader matches either spelling's slug.
 */
export function capturedFolders(buffer: SpanBuffer): string[] {
  const out = new Set<string>();
  try {
    for (const scope of buffer.scopes()) {
      if (scope.length === 0 || isPseudoScope(scope)) continue;
      out.add(scope);
      out.add(canonicalScopePath(scope));
    }
  } catch {
    /* an unreadable legend captures nothing */
  }
  return [...out].sort();
}

/**
 * THE BOUNDARY (§1), read now: the scope registry at `scopesFile` once, the
 * captured folders as given. A folder that is null, a host's name, not
 * captured, or not on (off, paused, observer) is refused; so is every folder
 * when the registry could not be read whole. Never throws.
 */
export function transcriptFence(input: { readonly scopesFile?: string; readonly captured: readonly string[] }): IndexFence {
  const captured = new Set(input.captured.map((f) => {
    try {
      return canonicalScopePath(f);
    } catch {
      return f;
    }
  }));
  const read = input.scopesFile === undefined ? null : readScopes(input.scopesFile);
  if (read !== null && (read.error !== null || read.refused.length > 0)) return () => false;
  const memo = new Map<string, boolean>();
  return (s) => {
    const folder = s.folder;
    if (folder === null || folder.length === 0 || isPseudoScope(folder)) return false;
    let ok = memo.get(folder);
    if (ok === undefined) {
      try {
        const canonical = canonicalScopePath(folder);
        ok = captured.has(canonical) && stanceOfMode(lookupScope(read?.registry ?? null, canonical).mode) === "on";
      } catch {
        ok = false;
      }
      memo.set(folder, ok);
    }
    return ok;
  };
}

/**
 * A search's folder rule (§3, N3): only `scope`'s own folder (or one under it),
 * unless the owner set `everywhere`. A session with no scope sees nothing.
 */
export function folderRule(scope: string | null, everywhere: boolean): (folder: string | null) => boolean {
  if (everywhere) return () => true;
  if (scope === null || scope.length === 0 || isPseudoScope(scope)) return () => false;
  let here: string;
  try {
    here = canonicalScopePath(scope);
  } catch {
    return () => false;
  }
  return (folder) => {
    if (folder === null) return false;
    try {
      const f = canonicalScopePath(folder);
      return f === here || f.startsWith(here.endsWith("/") ? here : `${here}/`);
    } catch {
      return false;
    }
  };
}

/** What builds the sources: the span buffer always, and Claude Code's files when the caller has them on. */
export interface TranscriptWiring {
  readonly buffer: SpanBuffer;
  readonly scopesFile?: string;
  /** Source (b), given the captured folders; null when it is off or not yet told. */
  readonly host?: (captured: readonly string[]) => TranscriptSource | null;
}

/** The sources, each behind the fence, Claude Code's first (it is fuller); and the fence itself. */
export function transcriptSources(w: TranscriptWiring): { readonly sources: TranscriptSource[]; readonly fence: IndexFence } {
  const captured = capturedFolders(w.buffer);
  const fence = transcriptFence({ ...(w.scopesFile === undefined ? {} : { scopesFile: w.scopesFile }), captured });
  const sources: TranscriptSource[] = [];
  let host: TranscriptSource | null = null;
  try {
    host = w.host?.(captured) ?? null;
  } catch {
    host = null;
  }
  if (host !== null) sources.push(fenced(host, fence));
  sources.push(fenced(spanTranscripts(w.buffer), fence));
  return { sources, fence };
}

/** Days the index keeps a turn, from the configuration (90). */
export function transcriptMaxDays(config: AdapterConfig | undefined): number {
  return config?.transcripts?.maxDays ?? TRANSCRIPT_MAX_DAYS;
}

/**
 * Open the index and bring it up to date within `budgetMs`. The worker passes
 * seconds, a query a few hundred milliseconds. Returns the open index (the
 * caller closes it) or why there is none. Never throws.
 */
export function refreshTranscripts(input: {
  readonly dataDir: string;
  readonly sources: readonly TranscriptSource[];
  readonly budgetMs: number;
  readonly now: number;
  readonly maxDays?: number;
  readonly busyTimeoutMs?: number;
  readonly fts?: () => boolean;
}): { readonly index: TranscriptIndex; readonly report: RefreshReport } | { readonly index: null; readonly reason: "fts5-unavailable" | "unreadable" | "absent"; readonly detail: string } {
  const opened = openTranscriptIndex(transcriptIndexPath(input.dataDir), {
    ...(input.busyTimeoutMs === undefined ? {} : { busyTimeoutMs: input.busyTimeoutMs }),
    ...(input.fts === undefined ? {} : { fts: input.fts }),
  });
  if (!opened.ok) return { index: null, reason: opened.reason, detail: opened.detail };
  const started = Date.now();
  let report: RefreshReport;
  try {
    report = opened.index.refresh(input.sources, {
      now: input.now,
      deadline: started + Math.max(0, input.budgetMs),
      maxAgeMs: (input.maxDays ?? TRANSCRIPT_MAX_DAYS) * 86_400_000,
    });
  } catch (err) {
    opened.index.close();
    return { index: null, reason: "unreadable", detail: err instanceof Error ? err.message : String(err) };
  }
  return { index: opened.index, report };
}

/** Is there an index file at all (a source has been read here)? One stat. */
export function transcriptIndexExists(dataDir: string): boolean {
  try {
    return existsSync(transcriptIndexPath(dataDir));
  } catch {
    return false;
  }
}
