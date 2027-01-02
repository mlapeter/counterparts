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
import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";

import { fenced } from "../core/transcripts/index.js";
import type { Exclusion, HeadCache, TranscriptSource } from "../core/transcripts/index.js";
import { spanTranscripts } from "../core/transcripts/spans-source.js";
import { openTranscriptIndex, transcriptIndexPath } from "../core/transcripts/search.js";
import type { IndexFence, RefreshReport, TranscriptHit, TranscriptIndex } from "../core/transcripts/search.js";
import type { PromptMark, SpanBuffer } from "../core/remember/spans.js";
import type { AdapterConfig } from "./config.js";
import { isPseudoScope } from "./hosts.js";
import { type Pause, canonicalScopePath, lookupScope, pausesIn, readScopes, stanceOfMode } from "./scopes.js";
import { TRANSCRIPTS_DELETED_KEY } from "./transcripts-switch.js";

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
 * A search's folder rule (§3, N3; lane S2): only `scope`'s own PROJECT unless
 * the owner set `everywhere`. A project is a git repository, found by plain
 * file reads (`projectKey`): its root, every subfolder and every worktree of
 * it (a sibling checkout or `.claude/worktrees/<name>`) see each other's
 * sessions. A folder in no repository is its own project, exactly: not its
 * subfolders. THE HOME FOLDER IS ONLY HOME: a session started there sees
 * sessions started there, never the projects under it, even when home is
 * itself a repository (dotfiles). A session with no scope sees nothing. Only
 * this rule widens; the fence and the per-turn folder check still apply to
 * every session it lets through.
 */
export function folderRule(scope: string | null, everywhere: boolean, opts: { readonly home?: string } = {}): (folder: string | null) => boolean {
  if (everywhere) return () => true;
  if (scope === null || scope.length === 0 || isPseudoScope(scope)) return () => false;
  let home: string;
  let here: string;
  try {
    home = canonicalScopePath(opts.home ?? homedir());
    here = projectKey(scope, home);
  } catch {
    return () => false;
  }
  const memo = new Map<string, boolean>();
  return (folder) => {
    if (folder === null || isPseudoScope(folder)) return false;
    let ok = memo.get(folder);
    if (ok === undefined) {
      try {
        ok = projectKey(folder, home) === here;
      } catch {
        ok = false;
      }
      memo.set(folder, ok);
    }
    return ok;
  };
}

/** Folder → repository key, remembered for the process (no git process, a few stats per new folder). */
const PROJECT_KEYS = new Map<string, string>();
const PROJECT_KEYS_MAX = 4096;

/**
 * WHICH PROJECT A FOLDER IS IN (lane S2), by plain file reads, never a git
 * process: the nearest ancestor (the folder itself first) holding `.git`.
 * A `.git` directory is a repository's own: its key is that directory. A
 * `.git` file is a worktree's (`gitdir: <path>`): its key is the repository's
 * common directory (`<gitdir>/commondir`, else the gitdir's `…/.git` ancestor).
 * A worktree already removed leaves no `.git` file, so the `.claude/worktrees/`
 * layout is read from the path as the fallback. No repository, or one whose
 * root is the home folder: the folder itself, exactly. Keys are canonical
 * paths prefixed by their kind, so a repo key never equals a folder key.
 */
export function projectKey(folder: string, home: string): string {
  const canonical = canonicalScopePath(folder);
  const memoKey = `${home}\u0000${canonical}`;
  const known = PROJECT_KEYS.get(memoKey);
  if (known !== undefined) return known;
  const key = resolveProject(canonical, home);
  // Only a repository is remembered: a plain folder may become a checkout later
  // in a long-lived server's life (a worktree made at a reused path).
  if (key.startsWith("git:")) {
    if (PROJECT_KEYS.size >= PROJECT_KEYS_MAX) PROJECT_KEYS.clear();
    PROJECT_KEYS.set(memoKey, key);
  }
  return key;
}

const WORKTREES_LAYOUT = /^(.*?)\/\.claude\/worktrees\/[^/]+(?:\/|$)/;

function resolveProject(folder: string, home: string): string {
  const exact = `dir:${folder}`;
  if (folder === home) return exact;
  let at = folder;
  for (;;) {
    if (at === home) break; // home's own repository never gathers the folders under it
    const dotGit = join(at, ".git");
    let st: ReturnType<typeof statSync> | null = null;
    try {
      st = statSync(dotGit);
    } catch {
      st = null;
    }
    if (st !== null && st.isDirectory()) return `git:${canonicalScopePath(dotGit)}`;
    if (st !== null && st.isFile()) {
      const common = worktreeCommonDir(dotGit, at);
      if (common !== null) return `git:${common}`;
    }
    const parent = dirname(at);
    if (parent === at) break;
    at = parent;
  }
  // A worktree under `.claude/worktrees/` whose checkout is gone: the path says whose it was.
  const layout = WORKTREES_LAYOUT.exec(folder);
  if (layout !== null && layout[1] !== undefined && layout[1].length > 0 && layout[1] !== home) return `git:${canonicalScopePath(join(layout[1], ".git"))}`;
  return exact;
}

/** A worktree's `.git` file → its repository's common git directory, canonical; null when it will not read. */
function worktreeCommonDir(dotGitFile: string, at: string): string | null {
  try {
    const m = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(dotGitFile, "utf8"));
    if (m === null || m[1] === undefined) return null;
    const gitdir = isAbsolute(m[1]) ? m[1] : join(at, m[1]);
    try {
      const raw = readFileSync(join(gitdir, "commondir"), "utf8").trim();
      if (raw.length > 0) return canonicalScopePath(isAbsolute(raw) ? raw : join(gitdir, raw));
    } catch {
      /* no commondir: read the layout `<common>/worktrees/<name>` */
    }
    const parent = dirname(gitdir);
    if (basename(parent) === "worktrees") return canonicalScopePath(dirname(parent));
    return canonicalScopePath(gitdir);
  } catch {
    return null;
  }
}

/** What builds the sources: the span buffer always, and Claude Code's files when the caller has them on. */
export interface TranscriptWiring {
  readonly buffer: SpanBuffer;
  readonly scopesFile?: string;
  /**
   * Source (b), given the captured folders and the aids the index offers: the
   * fence per turn by its own working directory, and remembered file heads.
   * Null when it is off or the person was not told yet.
   */
  readonly host?: (captured: readonly string[], aid: HostAid) => TranscriptSource | null;
  /** The store's meta, for the owner's delete-all moment (`TRANSCRIPTS_DELETED_KEY`). Absent: none. */
  readonly meta?: { getMeta(key: string): string | undefined };
  /**
   * A host's OWN sources (RES1e, 2026-12-17: a hosted resident's transcripts, kept in its store's database): sessions
   * the host itself vouches for, so each session's folder counts as captured, and every one is read behind the same
   * folder fence as the rest (the scopes file). Absent: none, and every answer is as before.
   */
  readonly extra?: readonly TranscriptSource[];
}

/** What a host source is handed beside the captured folders. */
export interface HostAid {
  /** A working directory whose scope is on (or unset), read now; anything else refuses. */
  readonly allowCwd: (cwd: string) => boolean;
  /** Reads the registry now, once, and answers each folder's latest pause from it (`scopes.ts#pausesIn`). */
  readonly readPauses: () => (folder: string) => Pause | undefined;
  readonly heads?: HeadCache;
  /**
   * The on-markers this store wrote for a session, in every scope (P8 lane
   * S3; PC1's `SpanBuffer#promptMarks`): UserPromptSubmit writes one only
   * while the folder is on. A host source keeps a prompt's stretch of its file
   * only when one vouches for that prompt (`lifecycle.ts#vouchedStarts`, the
   * matcher capture uses), so what was typed while paused, off or observer is
   * never indexed, whenever its Stop lands. Null: the markers would not read,
   * and nothing is read this time (fail closed, the cursor stays).
   */
  readonly promptMarks: (session: string) => readonly PromptMark[] | null;
}

/** A directory's scope is on (or unset), by the registry read now; an unreadable registry refuses all. */
export function cwdRule(scopesFile: string | undefined): (cwd: string) => boolean {
  const read = scopesFile === undefined ? null : readScopes(scopesFile);
  if (read !== null && (read.error !== null || read.refused.length > 0)) return () => false;
  const memo = new Map<string, boolean>();
  return (cwd) => {
    let ok = memo.get(cwd);
    if (ok === undefined) {
      try {
        ok = !isPseudoScope(cwd) && stanceOfMode(lookupScope(read?.registry ?? null, cwd).mode) === "on";
      } catch {
        ok = false;
      }
      memo.set(cwd, ok);
    }
    return ok;
  };
}

/** The sources, each behind the fence, Claude Code's first (it is fuller); the fence; and the per-turn folder rule. */
export function transcriptSources(w: TranscriptWiring, heads?: HeadCache): { readonly sources: TranscriptSource[]; readonly fence: IndexFence; readonly allowCwd: (cwd: string) => boolean; readonly hostOn: boolean } {
  const extra = w.extra ?? [];
  // A host's own source vouches for its sessions' folders (`TranscriptWiring.extra`); the fence still reads the registry.
  const vouched = extra.flatMap((src) => {
    try {
      return src.sessions().flatMap((x) => (x.folder === null || x.folder.length === 0 ? [] : [x.folder]));
    } catch {
      return [];
    }
  });
  const captured = vouched.length === 0 ? capturedFolders(w.buffer) : [...capturedFolders(w.buffer), ...vouched];
  const fence = transcriptFence({ ...(w.scopesFile === undefined ? {} : { scopesFile: w.scopesFile }), captured });
  const allowCwd = cwdRule(w.scopesFile);
  const sources: TranscriptSource[] = [];
  const ends = turnEnds(w.buffer);
  const marks = promptMarksBySession(w.buffer);
  let host: TranscriptSource | null = null;
  try {
    host = w.host?.(captured, { allowCwd, readPauses: () => pausesIn(w.scopesFile, Date.now()), promptMarks: (session) => (marks === null ? null : (marks.get(session) ?? [])), ...(heads === undefined ? {} : { heads }) }) ?? null;
  } catch {
    host = null;
  }
  // A SESSION THIS STORE LIVED, not only a folder it captured (the review's
  // "observer by config" gap): Claude Code's file is read only for a session
  // that left a boundary here. A session run under observer stance, or under a
  // project's own configuration (another store), leaves none; nor does history
  // from before Counterparts was here. Boundary records are not struck by
  // retention, so this holds past the spans. Per prompt, PC1's on-markers
  // decide (`HostAid.promptMarks`, lane S3).
  // PRE-CUT SESSIONS FROM THEIR SPANS (ROADMAP 12-07, Q2b; lane S3 fix round):
  // Claude Code's file is read only for a session with an on-marker. One with
  // none (from before the store's marker cut) is answered from its spans, under
  // the Stop-only rule capture kept them by, which age out in three days.
  const marked = (session: string): boolean => marks !== null && (marks.get(session)?.length ?? 0) > 0;
  if (host !== null) sources.push(fenced(host, (s) => ends.has(s.session) && marked(s.session) && fence(s)));
  // A MARKED SESSION CLAUDE CODE'S FILE HOLDS IS ANSWERED FROM THAT FILE ALONE
  // (the review of #965, B3; since lane S3 only a marked one): its spans may
  // hold text the marker rule refuses, so the file decides alone. An unmarked
  // session falls back to its spans (above).
  const hostSees = host;
  sources.push(fenced(spanTranscripts(w.buffer), (s) => fence(s) && (hostSees === null || !marked(s.session) || hostSees.session(s.session) === undefined)));
  for (const src of extra) sources.push(fenced(src, fence));
  return { sources, fence, allowCwd, hostOn: host !== null };
}

/**
 * Every session's on-markers, in any scope (P8 lane S3): a marker says memory
 * was on in the folder the prompt hook ran in, and its `from` counts turns of
 * the session's one file, so a session that moved between captured folders
 * has its markers read together (capture reads only the Stop's scope: a
 * marker written in another on folder is still "on when typed"). Null when a
 * markers file would not read.
 */
export function promptMarksBySession(buffer: SpanBuffer): Map<string, PromptMark[]> | null {
  const out = new Map<string, PromptMark[]>();
  try {
    for (const scope of buffer.scopes()) {
      for (const [session, list] of buffer.allPromptMarks(scope)) out.set(session, [...(out.get(session) ?? []), ...list]);
    }
  } catch {
    return null;
  }
  return out;
}

/**
 * Every session's turn-ends this store recorded, in any scope, sorted: the
 * `stop` boundaries a hook wrote while the folder was on (an observer's, should one
 * ever be written, says `askRaised: false` and is not counted). Never throws.
 */
export function turnEnds(buffer: SpanBuffer): Map<string, number[]> {
  const out = new Map<string, number[]>();
  try {
    for (const scope of buffer.scopes()) {
      for (const b of buffer.boundaries(scope)) {
        // A Stop only: the one boundary that ends an answered prompt. A session's
        // end or a compaction may land after a stretch typed while paused.
        if (typeof b.session !== "string" || typeof b.at !== "number" || b.askRaised === false || b.kind !== "stop") continue;
        const list = out.get(b.session) ?? [];
        list.push(b.at);
        out.set(b.session, list);
      }
    }
  } catch {
    /* none read: none lived */
  }
  for (const list of out.values()) list.sort((a, b) => a - b);
  return out;
}

/**
 * WHAT THE OWNER DELETED (lane S review, blocking A), for every source: the
 * stretches the owner's strikes named (`SpanBuffer#struckWindows`, in every
 * scope) and the moment of `counterparts delete conversation-text`
 * (`TRANSCRIPTS_DELETED_KEY`). Retention's strikes are not here: Claude Code's
 * own copies go when Claude Code's cleanup period passes. Never throws.
 */
export function transcriptExclusion(w: TranscriptWiring): Exclusion {
  const windows: { session: string; from: number; to: number }[] = [];
  try {
    for (const scope of w.buffer.scopes()) windows.push(...w.buffer.struckWindows(scope));
  } catch {
    /* none read */
  }
  let before: number | undefined;
  try {
    const raw = w.meta?.getMeta(TRANSCRIPTS_DELETED_KEY);
    const n = raw === undefined ? NaN : Number(raw);
    if (Number.isFinite(n) && n > 0) before = n;
  } catch {
    /* none */
  }
  return { windows, ...(before === undefined ? {} : { before }) };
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


/**
 * Open the index, build the sources over it (its remembered heads), and bring
 * it up to date within `budgetMs`, the owner's deletes applied first. The
 * worker passes seconds, a query a few hundred milliseconds. Returns the open
 * index (the caller closes it), the fence and the exclusion to read it with,
 * or why there is none. Never throws.
 */
export function refreshTranscripts(input: {
  readonly dataDir: string;
  readonly wiring: TranscriptWiring;
  readonly budgetMs: number;
  readonly now: number;
  readonly busyTimeoutMs?: number;
  readonly fts?: () => boolean;
}):
  | { readonly index: TranscriptIndex; readonly report: RefreshReport; readonly fence: IndexFence; readonly excluded: Exclusion; readonly allowCwd: (cwd: string) => boolean }
  | { readonly index: null; readonly reason: "fts5-unavailable" | "unreadable" | "absent"; readonly detail: string } {
  const opened = openTranscriptIndex(transcriptIndexPath(input.dataDir), {
    ...(input.busyTimeoutMs === undefined ? {} : { busyTimeoutMs: input.busyTimeoutMs }),
    ...(input.fts === undefined ? {} : { fts: input.fts }),
  });
  if (!opened.ok) return { index: null, reason: opened.reason, detail: opened.detail };
  const started = Date.now();
  try {
    const { sources, fence, allowCwd } = transcriptSources(input.wiring, opened.index.headCache());
    const excluded = transcriptExclusion(input.wiring);
    const report = opened.index.refresh(sources, {
      now: input.now,
      deadline: started + Math.max(0, input.budgetMs),
      excluded,
    });
    return { index: opened.index, report, fence, excluded, allowCwd };
  } catch (err) {
    opened.index.close();
    return { index: null, reason: "unreadable", detail: err instanceof Error ? err.message : String(err) };
  }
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
  readonly fts?: () => boolean;
  /** The home folder for the project rule; absent: this machine's. */
  readonly home?: string;
  /**
   * The asking session, when known (lane S3 fix round): its turns after its
   * last recorded Stop (the stretch it is in now, its own question included)
   * are not a hit. Its earlier stretches are.
   */
  readonly asker?: string | null;
}

/**
 * THE ASKER'S OWN RUNNING STRETCH, LEFT OUT (lane S3 fix round): every turn of
 * `asker` after its last Stop this store recorded, or all of it before its
 * first. A marked turn is indexed while it runs, so without this a person's
 * question would come back as the first hit of its own search. By the Stop and
 * not by the prompt's line: both sources and the spans-only install have the
 * Stops, no file is read at the answer, and the person types after a Stop
 * lands. Cost: an earlier stretch of this session with no Stop (an
 * interrupted turn) is hidden until the running turn's Stop lands.
 */
export function askerExclusion(buffer: SpanBuffer, base: Exclusion, asker: string | null | undefined): Exclusion {
  if (asker === null || asker === undefined || asker.length === 0) return base;
  const ends = turnEnds(buffer).get(asker) ?? [];
  const from = ends.length === 0 ? Number.NEGATIVE_INFINITY : ends[ends.length - 1]!;
  return { ...base, windows: [...base.windows, { session: asker, from, to: Number.POSITIVE_INFINITY }] };
}

export type LogSearchResult =
  | { readonly ok: true; readonly hits: readonly TranscriptHit[]; readonly more: boolean; readonly pending: number; readonly busy: boolean }
  | { readonly ok: false; readonly reason: "fts5-unavailable" | "unreadable" | "absent"; readonly detail: string };

export function searchLogs(q: LogSearch): LogSearchResult {
  let index: TranscriptIndex | null = null;
  try {
    const refreshed = refreshTranscripts({
      dataDir: q.dataDir,
      wiring: q.wiring,
      budgetMs: q.budgetMs,
      now: q.now,
      ...(q.busyTimeoutMs === undefined ? {} : { busyTimeoutMs: q.busyTimeoutMs }),
      ...(q.fts === undefined ? {} : { fts: q.fts }),
    });
    if (refreshed.index === null) return { ok: false, reason: refreshed.reason, detail: refreshed.detail };
    index = refreshed.index;
    const here = folderRule(q.scope, q.everywhere === true, q.home === undefined ? {} : { home: q.home });
    const fence = refreshed.fence;
    const { hits, more } = index.search(q.question, (s) => fence(s) && here(s.folder), {
      ...(q.from === undefined ? {} : { from: q.from }),
      ...(q.to === undefined ? {} : { to: q.to }),
      ...(q.who === undefined ? {} : { who: q.who }),
      ...(q.limit === undefined ? {} : { limit: q.limit }),
      ...(q.offset === undefined ? {} : { offset: q.offset }),
      excluded: askerExclusion(q.wiring.buffer, refreshed.excluded, q.asker),
      allowCwd: refreshed.allowCwd,
    });
    return { ok: true, hits, more, pending: refreshed.report.pending, busy: refreshed.report.busy };
  } catch (err) {
    return { ok: false, reason: "unreadable", detail: err instanceof Error ? err.name : "error" };
  } finally {
    index?.close();
  }
}
