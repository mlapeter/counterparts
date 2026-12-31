/**
 * RECALL'S `transcripts` MODE (P8 lane S, 2026-12-06; design note §3, Appendix B).
 * Past sessions' own words, searched on purpose: the lowest-fidelity tier,
 * reached only when asked (constitution 9). Three asks:
 *
 * - `mode: "transcripts"` with a question: ranked, dated snippets (20, at most
 *   50 across pages), each with its address `log:<session>#<seq>`, and "memory
 *   is newer: <date>" when a memory on the subject was written after it;
 * - `handle: "transcripts"`: the sessions it holds here, newest first;
 * - `handle: "log:<session>#a-b"`: turns a..b of one session (at most 40, 24 KB).
 *
 * Every answer is labelled log text, and says the newer statement wins. It
 * reads only: no memory, no credit, no seen set, no row with the question's
 * words. The fence (`adapters/transcripts.ts`) is read at every call, and a
 * search sees only the session's own folder unless the owner set
 * `transcripts.everywhere`. A short refresh runs first (150 ms, a 100 ms
 * busy wait), and what it could not reach is counted ("N sessions not yet
 * indexed"). Offered only to a Claude Code client, or another local app in a
 * folder, whose entry point handed the server a wiring; Desktop, claude.ai, Codex and hosted never see it.
 */
import { clipWire, wireChars } from "../../core/fit/index.js";
import { localDate, localStamp, startOfLocalDay, addDays, isDay } from "../../core/time.js";
import { TRANSCRIPT_HITS, TRANSCRIPT_HITS_MAX, TRANSCRIPT_WINDOW_TURNS, searchTerms } from "../../core/transcripts/search.js";
import type { IndexedSession, TranscriptHit, TranscriptIndex } from "../../core/transcripts/search.js";
import type { Exclusion, TranscriptSaid, TranscriptSource } from "../../core/transcripts/index.js";
import type { SpanBuffer } from "../../core/remember/spans.js";
import type { Store } from "../../core/store/index.js";
import { updatedAt } from "../../core/updated.js";
import { folderRule, refreshTranscripts, searchLogs } from "../transcripts.js";
import type { HostAid, TranscriptWiring } from "../transcripts.js";
import type { Privilege, ToolSpec } from "./tools.js";

/** The mode's name, and the listing handle's. */
export const TRANSCRIPTS_MODE = "transcripts";
export const TRANSCRIPTS_HANDLE = "transcripts";
/** `log:<session or a unique prefix>#<from>[-<to>]`. */
export const LOG_HANDLE = /^log:([A-Za-z0-9._-]{4,})#(\d{1,9})(?:-(\d{1,9}))?$/;

/** The query-time refresh's budget, and how long it waits on another writer (Appendix B). */
export const QUERY_REFRESH_MS = 150;
export const QUERY_BUSY_MS = 100;
/** A search answer's room, and a window's, in wire characters (escaped JSON, `fit#wireChars`; Appendix B's 12 KB and 24 KB). */
export const SEARCH_ANSWER_CHARS = 12 * 1024;
export const WINDOW_ANSWER_CHARS = 24 * 1024;
/** A listing shows this many sessions. */
export const LIST_SESSIONS = 20;

/** The label every answer carries. */
export const LOG_TEXT_NOTE =
  "Log text: what was said in past sessions, word for word, not memory. Dated; when it disagrees with a memory, the newer statement wins, whichever side holds it.";
/** After a search with no match (2026-12-22): the log is one of two doors, and an empty one was read as "it was never said". */
export const MEMORY_MAY_LINE = "That doesn't mean it was never said: a memory may still have it (recall mode \"facts\").";
/** The check-before-advising line (§4), where a source exists. */
export const CHECK_LOG_LINE = "Before reporting the state of open work or recommending a step, check the log since it was last updated (recall mode \"transcripts\").";

/** What the entry point hands the server (Claude Code launches only). */
export interface TranscriptsOption {
  /** Source (b) for the captured folders, or null (off, not yet told). Absent: spans only. */
  readonly host?: (captured: readonly string[], aid: HostAid) => TranscriptSource | null;
  /** The owner's setting: search every folder that is on (default: this project only, `transcripts.ts#folderRule`). */
  readonly everywhere?: boolean;
  /** A test's seam for FTS5's absence. */
  readonly fts?: () => boolean;
  /** The home folder the project rule reads (`transcripts.ts#folderRule`); absent: this machine's. A test's seam. */
  readonly home?: string;
  /** A host's own sources (`transcripts.ts#TranscriptWiring.extra`; RES1e: a hosted resident's), built at each ask. Absent: none. */
  readonly extra?: () => readonly TranscriptSource[];
}

/** What one call needs from the server. */
export interface TranscriptsContext {
  readonly option: TranscriptsOption;
  readonly dataDir: string;
  readonly buffer: SpanBuffer;
  readonly store: Store;
  readonly scopesFile?: string;
  readonly scope: string | null;
  readonly zone: string;
  readonly now: number;
  /** The asking session, when known: its running stretch is not a hit of its own search (lane S3). */
  readonly session?: string | null;
}

// ── the description ─────────────────────────────────────────────────────────

/** The one claim the transcripts variant adds (≤ 250 characters; the cut is 4,096). */
export const TRANSCRIPTS_CLAIM: Privilege = {
  claim:
    "Mode \"transcripts\": past sessions' words in this project, dated, as log text (from/to, who). Handle \"transcripts\" lists them; \"log:<id>#a-b\" reads turns a-b. The newer statement wins. Check the log before advising on open work.",
  mechanizedBy: "src/adapters/mcp/transcripts.ts#transcriptsRecall + src/adapters/transcripts.ts#transcriptFence + src/adapters/transcripts.ts#folderRule",
};

/**
 * `recall` as a server with a transcript source offers it: the claim, the
 * mode, the two handles and three fields. Every other host's copy is the
 * spec unchanged. Pure.
 */
export function withTranscripts(spec: ToolSpec): ToolSpec {
  if (spec.name !== "recall") return spec;
  const schema = spec.inputSchema as { type: string; properties: Record<string, Record<string, unknown>>; required?: unknown };
  const props = schema.properties;
  const mode = props["mode"] ?? {};
  const handle = props["handle"] ?? {};
  return {
    ...spec,
    privileges: [...spec.privileges, TRANSCRIPTS_CLAIM],
    inputSchema: {
      ...schema,
      properties: {
        ...props,
        mode: {
          ...mode,
          enum: [...((mode["enum"] as string[] | undefined) ?? []), TRANSCRIPTS_MODE],
          description: `${String(mode["description"] ?? "")} transcripts: what past sessions in this project said, word for word, searched (log text, dated).`,
        },
        handle: {
          ...handle,
          description: `${String(handle["description"] ?? "")} Or "${TRANSCRIPTS_HANDLE}": this project's past sessions, newest first, by id; "log:<session>#<from>-<to>" reads those turns of one (at most ${String(TRANSCRIPT_WINDOW_TURNS)}).`,
        },
        from: { type: "string", description: "With mode or handle \"transcripts\": the first local day, YYYY-MM-DD." },
        to: { type: "string", description: "With mode or handle \"transcripts\": the last local day, YYYY-MM-DD, inclusive." },
        who: { type: "string", enum: ["owner", "me"], description: "With mode \"transcripts\": only the person's words (owner) or only mine (me)." },
      },
    },
  };
}

// ── the answers ─────────────────────────────────────────────────────────────

/** Is this recall call a transcripts ask? Which one. Pure. */
export function transcriptsAsk(args: Record<string, unknown>): "search" | "list" | "log" | null {
  if (args["mode"] === TRANSCRIPTS_MODE && args["ids"] === undefined && args["handle"] === undefined) return "search";
  const handle = args["handle"];
  if (typeof handle !== "string" || args["question"] !== undefined || args["ids"] !== undefined) return null;
  const h = handle.trim();
  if (h.toLowerCase() === TRANSCRIPTS_HANDLE) return "list";
  if (LOG_HANDLE.test(h)) return "log";
  return null;
}

/** `from`/`to` as epoch ms `[from, to)` in the store's zone; a refusal when either is not a day. */
function dayWindow(args: Record<string, unknown>, zone: string): { from?: number; to?: number } | { refused: string } {
  const out: { from?: number; to?: number } = {};
  for (const k of ["from", "to"] as const) {
    const v = args[k];
    if (v === undefined) continue;
    if (typeof v !== "string" || !isDay(v.trim())) return { refused: `${k}-not-a-day` };
    const day = v.trim();
    if (k === "from") out.from = startOfLocalDay(day, zone);
    else out.to = startOfLocalDay(addDays(day, 1), zone);
  }
  return out;
}

/** When a moment was, as an answer says it: `2026-12-03 14:02`. */
function when(at: number, zone: string): string {
  return `${localDate(at, zone)} ${localStamp(at, zone).slice("MM-DD ".length)}`;
}

/** A crude stem, for "is this memory on the hit's subject": enough to meet porter halfway. Pure. */
function crude(t: string): string {
  return t.length > 4 ? t.replace(/(?:ings?|ed|es|s)$/, "") : t;
}

interface MemoryCandidate {
  readonly id: string;
  readonly at: number;
  readonly terms: Set<string>;
}

/** The live memories the question's words reach, with when each was last written. Never throws. */
function memoriesOn(store: Store, question: string): MemoryCandidate[] {
  try {
    const out: MemoryCandidate[] = [];
    for (const hit of store.search(question, 12, undefined, { without: store.cardFactIds() })) {
      const row = store.row(hit.id);
      if (row === undefined || row.archived !== 0 || row.source === "told") continue;
      const at = updatedAt(store, hit.id) ?? (typeof row.created_at === "number" ? row.created_at : null);
      if (at === null) continue;
      out.push({ id: hit.id, at, terms: new Set(searchTerms(`${row.title ?? ""} ${row.body}`).map(crude)) });
    }
    return out;
  } catch {
    return [];
  }
}

/** The newest memory on this hit's subject written after it, or null. Pure over its inputs. */
function newerMemory(hit: TranscriptHit, asked: readonly string[], memories: readonly MemoryCandidate[]): MemoryCandidate | null {
  const hitTerms = new Set(searchTerms(hit.text).map(crude));
  const shared = asked.filter((t) => hitTerms.has(t));
  if (shared.length === 0) return null;
  const need = Math.min(2, shared.length);
  let best: MemoryCandidate | null = null;
  for (const m of memories) {
    if (m.at <= hit.at) continue;
    if (shared.filter((t) => m.terms.has(t)).length < need) continue;
    if (best === null || m.at > best.at) best = m;
  }
  return best;
}

/** What a refresh left, as a sentence; empty when nothing waits. */
function waitingLine(pending: number, busy: boolean): string {
  if (busy) return "The index was busy (another process is updating it); this answer is from what it already held.";
  if (pending <= 0) return "";
  return `${String(pending)} session${pending === 1 ? " is" : "s are"} not yet indexed; this answer is from what is, and the rest is indexed in the background.`;
}

/**
 * One transcripts ask, answered. Returns the payload and whether it is a
 * refusal. Reads only. Never throws (an unexpected failure is a refusal that
 * says the search is unavailable).
 */
export function transcriptsRecall(ctx: TranscriptsContext, args: Record<string, unknown>): { payload: Record<string, unknown>; bad: boolean } {
  const ask = transcriptsAsk(args);
  if (ask === null) return { payload: { path: "transcripts", reason: "not-a-transcripts-ask" }, bad: true };
  const window = dayWindow(args, ctx.zone);
  if ("refused" in window) return { payload: { path: "transcripts", reason: window.refused, detail: "from and to are local days, YYYY-MM-DD." }, bad: true };
  const who = args["who"];
  if (who !== undefined && who !== "owner" && who !== "me") return { payload: { path: "transcripts", reason: "who-unknown", detail: "who is owner or me." }, bad: true };
  const scopeNote = ctx.option.everywhere === true ? "every folder that is on" : "this project only";
  const wiring: TranscriptWiring = {
    buffer: ctx.buffer,
    meta: ctx.store,
    ...(ctx.scopesFile === undefined ? {} : { scopesFile: ctx.scopesFile }),
    ...(ctx.option.host === undefined ? {} : { host: ctx.option.host }),
    ...(ctx.option.extra === undefined ? {} : { extra: ctx.option.extra() }),
  };
  if (ask === "search") {
    // The one search path (`transcripts.ts#searchLogs`), which an unasked caller may use later.
    const question = typeof args["question"] === "string" ? args["question"] : typeof args["query"] === "string" ? args["query"] : "";
    if (question.trim().length === 0) return { payload: { path: "transcripts", reason: "question-required", detail: "Mode transcripts searches for a question's words." }, bad: true };
    const pageArg = args["page"];
    const page = typeof pageArg === "number" && Number.isInteger(pageArg) && pageArg >= 1 ? pageArg : 1;
    const offset = (page - 1) * TRANSCRIPT_HITS;
    const limit = Math.max(0, Math.min(TRANSCRIPT_HITS, TRANSCRIPT_HITS_MAX - offset));
    const found = searchLogs({
      wiring,
      dataDir: ctx.dataDir,
      scope: ctx.scope,
      everywhere: ctx.option.everywhere === true,
      question,
      ...window,
      ...(who === undefined ? {} : { who: who as "owner" | "me" }),
      limit: Math.max(1, limit),
      offset,
      budgetMs: QUERY_REFRESH_MS,
      busyTimeoutMs: QUERY_BUSY_MS,
      now: ctx.now,
      ...(ctx.option.fts === undefined ? {} : { fts: ctx.option.fts }),
      ...(ctx.option.home === undefined ? {} : { home: ctx.option.home }),
      asker: ctx.session ?? null,
    });
    if (!found.ok) return { payload: unavailable(found.reason), bad: false };
    const hits = limit === 0 ? [] : found.hits;
    return { payload: searchAnswer(hits, found.more, question, page, offset, limit, ctx, waitingLine(found.pending, found.busy), scopeNote), bad: false };
  }
  let index: TranscriptIndex | null = null;
  try {
    const refreshed = refreshTranscripts({
      dataDir: ctx.dataDir,
      wiring,
      budgetMs: QUERY_REFRESH_MS,
      busyTimeoutMs: QUERY_BUSY_MS,
      now: ctx.now,
      ...(ctx.option.fts === undefined ? {} : { fts: ctx.option.fts }),
    });
    if (refreshed.index === null) return { payload: unavailable(refreshed.reason), bad: false };
    index = refreshed.index;
    const waiting = waitingLine(refreshed.report.pending, refreshed.report.busy);
    const here = folderRule(ctx.scope, ctx.option.everywhere === true, ctx.option.home === undefined ? {} : { home: ctx.option.home });
    const fence = refreshed.fence;
    const allowed = (s: { src: string; session: string; folder: string | null }): boolean => fence(s) && here(s.folder);
    if (ask === "list") return { payload: listAnswer(index, allowed, window, ctx, waiting, scopeNote, refreshed.allowCwd), bad: false };
    return logAnswer(index, allowed, String(args["handle"]).trim(), ctx, waiting, refreshed.excluded, refreshed.allowCwd);
  } catch (err) {
    return { payload: { path: "transcripts", reason: "search-unavailable", detail: `Search unavailable: ${err instanceof Error ? err.name : "an error"}.` }, bad: false };
  } finally {
    index?.close();
  }
}

/** What a text costs on the wire inside a JSON answer: escaped, and multi-byte characters counted as the ceiling counts them (`fit#wireChars`). */
function wire(text: string): number {
  return wireChars(JSON.stringify(text)) - 2;
}

/**
 * WHO SAID IT, as honestly as the log says (lane S review): mine; the person's,
 * typed; a user turn nothing marks as typed (it may be another program's
 * words); or a paste (a letter, a page, a log), which is not the person's own
 * words even when they pasted it.
 */
export function whoSaid(t: { readonly who: "owner" | "me"; readonly said?: TranscriptSaid }): string {
  if (t.who === "me") return "I said";
  if (t.said === "agent") return "another session's or agent's message (not the person)";
  if (t.said === "pasted") return "pasted, or long enough to be (a user turn)";
  if (t.said === "unverified") return "user turn (unverified)";
  // "From you", never "you typed this" (census of 12-07): a paste is mostly
  // plain text inside the person's own turn, and nothing marks it.
  return "from you";
}

/** "Search unavailable", as an answer says it. */
function unavailable(reason: "fts5-unavailable" | "unreadable" | "absent"): Record<string, unknown> {
  return {
    path: "transcripts",
    reason: "search-unavailable",
    detail: reason === "fts5-unavailable" ? "Search unavailable: this runtime's SQLite has no full-text search (FTS5)." : "Search unavailable: the transcript index could not be opened.",
  };
}

/**
 * For each hit, the newest live memory on its subject written after it, or
 * null ("a newer memory mentions this": a word-overlap guess, not a ruling). No rendering: the mode's answer says it, and an
 * unasked caller (the wake, `still open`) may later. Never throws.
 */
export function memoryNewer(store: Store, question: string, hits: readonly TranscriptHit[]): ({ id: string; at: number } | null)[] {
  const asked = searchTerms(question).map(crude);
  const memories = hits.length === 0 ? [] : memoriesOn(store, question);
  return hits.map((h) => {
    const m = newerMemory(h, asked, memories);
    return m === null ? null : { id: m.id, at: m.at };
  });
}

function searchAnswer(
  hits: readonly TranscriptHit[],
  more: boolean,
  question: string,
  page: number,
  offset: number,
  limit: number,
  ctx: TranscriptsContext,
  waiting: string,
  scopeNote: string,
): Record<string, unknown> {
  const newers = memoryNewer(ctx.store, question, hits);
  const lines: string[] = [];
  let chars = 0;
  let cut = 0;
  for (const [i, h] of hits.entries()) {
    const newer = newers[i] ?? null;
    const line = `- ${when(h.at, ctx.zone)} · ${whoSaid(h)} · log:${h.session}#${String(h.seq)} · "${h.snippet}"${newer === null ? "" : ` · a newer memory mentions this: ${localDate(newer.at, ctx.zone)} (${newer.id})`}`;
    const cost = wire(line) + 2;
    if (chars + cost > SEARCH_ANSWER_CHARS) {
      cut += 1;
      continue;
    }
    lines.push(line);
    chars += cost;
  }
  const head =
    hits.length === 0
      ? `No match in the log (${scopeNote}).${page === 1 ? ` ${MEMORY_MAY_LINE}` : ""}`
      : `${String(lines.length)} match${lines.length === 1 ? "" : "es"} in the log (${scopeNote}), best first${page > 1 ? `, page ${String(page)}` : ""}${more && offset + limit < TRANSCRIPT_HITS_MAX ? `; more → page ${String(page + 1)}` : ""}${cut > 0 ? `; ${String(cut)} left out for room` : ""}. Read around one with handle "log:<session>#<from>-<to>".`;
  return {
    path: "transcripts",
    reason: hits.length === 0 ? "no-match" : "found",
    note: LOG_TEXT_NOTE,
    answer: [head, ...lines, ...(waiting.length > 0 ? [waiting] : [])].join("\n"),
  };
}

function listAnswer(
  index: TranscriptIndex,
  allowed: (s: { src: string; session: string; folder: string | null }) => boolean,
  window: { from?: number; to?: number },
  ctx: TranscriptsContext,
  waiting: string,
  scopeNote: string,
  allowCwd?: (cwd: string) => boolean,
): Record<string, unknown> {
  const sessions: IndexedSession[] = index.sessions(allowed, { ...(window.from === undefined ? {} : { since: window.from }), ...(window.to === undefined ? {} : { until: window.to }) });
  const shown = sessions.slice(0, LIST_SESSIONS);
  const lines = shown.map((s) => {
    const first = index.firstWords(s.src, s.session, "owner", allowCwd);
    const opening = first === null ? "" : ` · "${first.replace(/\s+/g, " ").slice(0, 100)}${first.length > 100 ? "…" : ""}"`;
    return `- ${s.session} · ${when(s.firstAt, ctx.zone)} to ${when(s.lastAt, ctx.zone)} · ${String(s.turns)} turns${opening}`;
  });
  const head =
    sessions.length === 0
      ? `No past sessions in the log (${scopeNote}).`
      : `${String(sessions.length)} past session${sessions.length === 1 ? "" : "s"} in the log (${scopeNote}), newest first${sessions.length > shown.length ? `; the newest ${String(shown.length)} shown (narrow with from/to)` : ""}. Read one with handle "log:<session>#<from>-<to>" (turn numbers from 0).`;
  return { path: "transcripts", reason: "listed", note: LOG_TEXT_NOTE, answer: [head, ...lines, ...(waiting.length > 0 ? [waiting] : [])].join("\n") };
}

function logAnswer(
  index: TranscriptIndex,
  allowed: (s: { src: string; session: string; folder: string | null }) => boolean,
  handle: string,
  ctx: TranscriptsContext,
  waiting: string,
  excluded?: Exclusion,
  allowCwd?: (cwd: string) => boolean,
): { payload: Record<string, unknown>; bad: boolean } {
  const m = LOG_HANDLE.exec(handle);
  if (m === null) return { payload: { path: "transcripts", reason: "log-handle-unreadable" }, bad: true };
  const from = Number(m[2]);
  const to = m[3] === undefined ? from + TRANSCRIPT_WINDOW_TURNS - 1 : Number(m[3]);
  if (to < from) return { payload: { path: "transcripts", reason: "log-range-backwards", detail: "log:<session>#<from>-<to> with from ≤ to." }, bad: true };
  const found = index.findSession(m[1] ?? "", allowed);
  if (found.found === null) {
    return {
      payload: {
        path: "transcripts",
        reason: found.reason === "ambiguous" ? "log-session-ambiguous" : "log-session-unknown",
        detail: found.reason === "ambiguous" ? "More than one session starts that way; give more of its id." : "No session by that id in this project's log.",
      },
      bad: true,
    };
  }
  const s = found.found;
  const turns = index.window(s.src, s.session, from, Math.min(to, from + 10_000), TRANSCRIPT_WINDOW_TURNS, excluded, allowCwd);
  const parts: string[] = [];
  let chars = 0;
  let last = from - 1;
  for (const t of turns) {
    const block = `--- #${String(t.seq)} ${when(t.at, ctx.zone)} ${whoSaid(t)}\n${t.text}`;
    const cost = wire(block) + 2;
    if (chars + cost > WINDOW_ANSWER_CHARS) {
      if (parts.length === 0) {
        parts.push(`${clipWire(block, WINDOW_ANSWER_CHARS / 2)}\n…[cut for room]`);
        last = t.seq;
      }
      break;
    }
    parts.push(block);
    chars += cost;
    last = t.seq;
  }
  const rest = turns.length > 0 && last < to ? ` More from turn ${String(last + 1)}: handle "log:${s.session}#${String(last + 1)}-${String(to)}".` : "";
  const head =
    turns.length === 0
      ? `Session ${s.session} has no turns ${String(from)}-${String(to)} in the log.`
      : `Session ${s.session}, turns ${String(turns[0]!.seq)}-${String(last)} (numbers have gaps where tool output and host text were left out).${rest}`;
  return { payload: { path: "transcripts", reason: "window", note: LOG_TEXT_NOTE, answer: [head, ...parts, ...(waiting.length > 0 ? [waiting] : [])].join("\n") }, bad: false };
}
