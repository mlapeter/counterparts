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
import { fenced } from "../core/transcripts/index.js";
import type { TranscriptSource } from "../core/transcripts/index.js";
import { spanTranscripts } from "../core/transcripts/spans-source.js";
import { TRANSCRIPT_MAX_DAYS, openTranscriptIndex, transcriptIndexPath } from "../core/transcripts/search.js";
import type { IndexFence, RefreshReport, TranscriptHit, TranscriptIndex } from "../core/transcripts/search.js";
import type { SpanBuffer } from "../core/remember/spans.js";
import type { AdapterConfig } from "./config.js";
import { isPseudoScope } from "./hosts.js";
import { canonicalScopePath, lookupScope, readScopes, stanceOfMode } from "./scopes.js";

// The switch, the keys and the words live in a light leaf of their own, so the
// hook, doctor and the console reach them without the sources (bundle room).
export * from "./transcripts-switch.js";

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
  // A SESSION THIS STORE LIVED, not only a folder it captured (the review's
  // "observer by config" gap): Claude Code's file is read only for a session
  // that left a boundary here. A session run under observer stance, or under a
  // project's own configuration (another store), leaves none; nor does history
  // from before Counterparts was here. Boundary records are not struck by
  // retention, so this holds past the spans.
  if (host !== null) {
    const lived = livedSessions(w.buffer);
    sources.push(fenced(host, (s) => lived.has(s.session) && fence(s)));
  }
  sources.push(fenced(spanTranscripts(w.buffer), fence));
  return { sources, fence };
}

/** Every session id this store recorded a boundary for, in any scope. Never throws. */
export function livedSessions(buffer: SpanBuffer): Set<string> {
  const out = new Set<string>();
  try {
    for (const scope of buffer.scopes()) for (const b of buffer.boundaries(scope)) if (typeof b.session === "string") out.add(b.session);
  } catch {
    /* none read: none lived */
  }
  return out;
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

/**
 * THE SEARCH, WITHOUT A SURFACE (P8 lane S, 2026-12-06; the coordinator's ask
 * from the n=51 replay): when a search fires may matter more than the index,
 * so the trigger stays pluggable. `recall`'s `transcripts` mode is one caller
 * (on demand); the wake, `still open` or `coming up` may call this unasked
 * later, and nothing renders differently today. Everything the mode
 * guarantees holds here: the fence read now, this folder only unless
 * `everywhere`, a refresh bounded by `budgetMs` first, dated hits, reads only.
 * Never throws.
 */
export interface LogSearch {
  readonly wiring: TranscriptWiring;
  readonly dataDir: string;
  /** The asking session's folder; null sees nothing unless `everywhere`. */
  readonly scope: string | null;
  readonly everywhere?: boolean;
  readonly question: string;
  /** Epoch ms, `[from, to)`. */
  readonly from?: number;
  readonly to?: number;
  readonly who?: "owner" | "me";
  readonly limit?: number;
  readonly offset?: number;
  readonly budgetMs: number;
  readonly busyTimeoutMs?: number;
  readonly now: number;
  readonly maxDays?: number;
  readonly fts?: () => boolean;
}

export type LogSearchResult =
  | { readonly ok: true; readonly hits: readonly TranscriptHit[]; readonly more: boolean; readonly pending: number; readonly busy: boolean }
  | { readonly ok: false; readonly reason: "fts5-unavailable" | "unreadable" | "absent"; readonly detail: string };

export function searchLogs(q: LogSearch): LogSearchResult {
  let index: TranscriptIndex | null = null;
  try {
    const { sources, fence } = transcriptSources(q.wiring);
    const refreshed = refreshTranscripts({
      dataDir: q.dataDir,
      sources,
      budgetMs: q.budgetMs,
      now: q.now,
      ...(q.busyTimeoutMs === undefined ? {} : { busyTimeoutMs: q.busyTimeoutMs }),
      ...(q.maxDays === undefined ? {} : { maxDays: q.maxDays }),
      ...(q.fts === undefined ? {} : { fts: q.fts }),
    });
    if (refreshed.index === null) return { ok: false, reason: refreshed.reason, detail: refreshed.detail };
    index = refreshed.index;
    const here = folderRule(q.scope, q.everywhere === true);
    const { hits, more } = index.search(q.question, (s) => fence(s) && here(s.folder), {
      ...(q.from === undefined ? {} : { from: q.from }),
      ...(q.to === undefined ? {} : { to: q.to }),
      ...(q.who === undefined ? {} : { who: q.who }),
      ...(q.limit === undefined ? {} : { limit: q.limit }),
      ...(q.offset === undefined ? {} : { offset: q.offset }),
    });
    return { ok: true, hits, more, pending: refreshed.report.pending, busy: refreshed.report.busy };
  } catch (err) {
    return { ok: false, reason: "unreadable", detail: err instanceof Error ? err.name : "error" };
  } finally {
    index?.close();
  }
}
