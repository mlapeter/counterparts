/**
 * SOURCE (b): CLAUDE CODE'S OWN `.jsonl` TRANSCRIPTS, READ-ONLY (P8 §1, lane S,
 * 2026-12-06). Mike decided 12-06 16:39: Counterparts reads them on the npm
 * install, by default, with a notice to the person; the plugin build leaves
 * them off (`transcripts-switch.ts`). This file opens files for reading and
 * nothing else: it never writes, renames, locks or deletes anything under the
 * projects directory, and it is handed that directory by its caller (entry
 * points only resolve it; a test hands a temp one).
 *
 * **What it reads.** Only the top-level `<projects>/<folder slug>/<session>.jsonl`
 * files, and only in folder directories `wantDir` accepts (the caller passes
 * the slugs of folders this store has captured, so a folder it never captured
 * is not even opened). Subagent files (`<session>/subagents/*.jsonl`) are
 * never listed, and an entry marked `isSidechain` is skipped.
 *
 * **What it keeps**, exactly what the raw-vs-memory harness's
 * `build_corpus.py` keeps (proven on a month of real logs): `user` entries a
 * person typed and `assistant` entries with text. Dropped: tool calls and
 * their results, thinking-only entries, every other entry type (attachments,
 * hook context, summaries, file snapshots), `isMeta`, machine-written user
 * text (`USER_DROP_PREFIX`), `<system-reminder>` blocks, footnote lines, and
 * any turn carrying one of our markers (`core/transcripts/strip.ts`), and an
 * assistant's "No response requested.". Secrets are redacted by the index.
 *
 * **seq** is the entry's line number in its file (0-based): stable as the host
 * appends, with gaps where lines were dropped. **key** is the host's `uuid`, so
 * an entry copied into a second file (a resume) is indexed once.
 *
 * **Incremental.** `readFrom` resumes at a byte offset and line number (its
 * cursor), never past a partial last line, and starts over when the file
 * shrank or was replaced. `mark` is the file's size and mtime.
 */
import { closeSync, fstatSync, openSync, readSync, readdirSync, statSync } from "node:fs";
import { basename, join } from "node:path";

import { pasteShaped } from "../../core/transcripts/index.js";
import { logText } from "../../core/transcripts/strip.js";
import type { HeadCache, ResumedRead, TranscriptSaid, TranscriptSession, TranscriptSource, TranscriptTurn } from "../../core/transcripts/index.js";
import { carriesDreamMark } from "../../core/dream/mark.js";
import { attributePeers, classifyBlock, entryAuthor, parseTranscript, queuedPromptOf } from "./transcript.js";
import { pausedRides, vouchedStarts } from "../lifecycle.js";
import type { Pause } from "../scopes.js";

/** This source's id, on every turn and in the index. */
export const CLAUDE_CODE_SOURCE = "claude-code";

// Where the transcripts live and a folder's directory name sit in the light
// leaf (lane S2: the hook and the console reach them without this reader,
// which keeps the plugin bundle's doctor chunk under its split line).
export { claudeCodeProjectsDir, projectSlug } from "../transcripts-switch.js";

/** User text the host wrote, not the person (build_corpus.py's list): the whole turn goes. */
export const USER_DROP_PREFIX: readonly string[] = [
  "<task-notification>",
  "<command-name>",
  "<command-message>",
  "<command-args>",
  "<local-command-",
  "<artifact-content-authored-by-",
  "This session is being continued",
  "[Request interrupted by user",
  "Caveat:",
  "<bash-input>",
  "<bash-stdout>",
  "<bash-stderr>",
  "<user-memory-input>",
];

/** How much of a file's head is read to find its folder (`cwd`). */
const HEAD_BYTES = 64 * 1024;
const HEAD_MAX_BYTES = 1024 * 1024;

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((b): b is { type: string; text: string } => b !== null && typeof b === "object" && (b as { type?: unknown }).type === "text" && typeof (b as { text?: unknown }).text === "string")
    .map((b) => b.text)
    .join("\n");
}

/** `origin.kind` values that mean another Claude session or agent wrote the entry. */
const AGENT_ORIGINS: ReadonlySet<string> = new Set(["peer", "coordinator"]);

/** The opener a subagent's hand-back arrives with (`transcript.ts#HOST_FRAMES`). */
const HANDBACK_OPENER = /^Another Claude session sent a message:\s*/;
const AGENT_TAG = /<\/?agent-message\b[^>]*>/gi;

function originKind(d: Record<string, unknown>): string | undefined {
  const origin = d["origin"];
  if (origin === null || typeof origin !== "object" || Array.isArray(origin)) return undefined;
  const kind = (origin as Record<string, unknown>)["kind"];
  return typeof kind === "string" ? kind : undefined;
}

/** One line parsed as an entry the reader may look at, or null. Never throws. */
function entryOf(line: string): Record<string, unknown> | null {
  if (!line.includes('"user"') && !line.includes('"assistant"') && !line.includes('"queued_command"')) return null;
  // A tool result can be megabytes: known for what it is without parsing it.
  if (line.length > 256 * 1024 && line.includes('"tool_result"') && line.includes('"type":"user"')) return null;
  try {
    const parsed: unknown = JSON.parse(line);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const d = parsed as Record<string, unknown>;
    return d["type"] === "user" || d["type"] === "assistant" || d["type"] === "attachment" ? d : null;
  } catch {
    return null;
  }
}

function contentOf(d: Record<string, unknown>): unknown {
  const msg = d["message"];
  return msg !== null && typeof msg === "object" ? (msg as { content?: unknown }).content : undefined;
}

function hasToolResult(content: unknown): boolean {
  return Array.isArray(content) && content.some((b) => b !== null && typeof b === "object" && (b as { type?: unknown }).type === "tool_result");
}

/**
 * One parsed entry as a turn, or null when it is not one the index keeps.
 * Pure; never throws.
 */
function turnOf(d: Record<string, unknown>, session: string, seq: number, allowCwd?: (cwd: string) => boolean): TranscriptTurn[] {
  // A PROMPT THE PERSON TYPED WHILE THE MODEL WORKED (census 12-07: 28 exist
  // only as this attachment): read through capture's own reader
  // (`transcript.ts#queuedPromptOf`, human-origin prompts only) as the person's
  // turn, inside the running stretch, so it is kept only when that turn's prompt is (lane S3).
  let queued: unknown;
  if (d["type"] === "attachment") {
    queued = queuedPromptOf(d);
    if (queued === undefined) return [];
  }
  const type = queued === undefined ? d["type"] : "user";
  if (type !== "user" && type !== "assistant") return [];
  if (d["isSidechain"] === true) return [];
  // THE FENCE PER TURN where the line says where it ran (lane S review C): a
  // turn typed after moving into an off or observer folder is not read.
  const cwd = d["cwd"];
  if (allowCwd !== undefined && typeof cwd === "string" && cwd.length > 0 && !allowCwd(cwd)) return [];
  const ts = typeof d["timestamp"] === "string" ? Date.parse(d["timestamp"]) : NaN;
  if (!Number.isFinite(ts)) return [];
  const content = queued ?? contentOf(d);
  let raw: string;
  // WHOSE WORDS (lane S review, lane S2; the census of 12-07): "from you" only
  // where the host says a person sent it (`origin.kind: "human"`); another
  // session or agent (kept, labelled `agent`); the host's own (dropped);
  // anything else, a `promptSource` with no origin included (kept, `unverified`).
  const author = queued !== undefined ? "human" : type === "user" ? entryAuthor(d, "user") : "unknown";
  const kind = originKind(d);
  const agent = queued === undefined && type === "user" && kind !== undefined && AGENT_ORIGINS.has(kind);
  const typed = type === "user" && !agent && author === "human";
  if (queued !== undefined) {
    raw = textOf(content);
  } else if (type === "user") {
    if (d["isCompactSummary"] === true) return [];
    if (!agent && (d["isMeta"] === true || author === "host")) return [];
    if (hasToolResult(content)) return [];
    raw = textOf(content);
  } else {
    if (!Array.isArray(content) || !content.some((b) => b !== null && typeof b === "object" && (b as { type?: unknown }).type === "text")) return [];
    raw = textOf(content);
  }
  // The capture side's refusals hold here too (`transcript.ts#classifyBlock`):
  // another memory system's injection (foreign), this adapter's own ask coming
  // home (ritual), and a dream's bundle or hand-back. Never on the person's own
  // typed words, where a quoted marker is something they said.
  if (type === "user" && !typed && (carriesDreamMark(raw) || ["foreign", "ritual"].includes(classifyBlock(raw)))) return [];
  const text = logText(raw, { typed });
  if (text === null) return [];
  // The host's own user text, by its opener: never on an entry the metadata
  // says a person typed (a person may start a sentence with "Caveat:").
  if (type === "user" && !typed && !agent && USER_DROP_PREFIX.some((p) => text.startsWith(p))) return [];
  if (type === "assistant" && text === "No response requested.") return [];
  const uuid = d["uuid"];
  const base = {
    session,
    seq,
    at: ts,
    src: CLAUDE_CODE_SOURCE,
    ...(typeof cwd === "string" && cwd.length > 0 ? { cwd } : {}),
  };
  const withKey = (i: number): { key?: string } => (i === 0 && typeof uuid === "string" && uuid.length > 0 ? { key: uuid } : {});
  if (type === "assistant") return [{ ...base, who: "me", text, ...withKey(0) }];
  if (agent) {
    const body = text.replace(HANDBACK_OPENER, "").replace(AGENT_TAG, "").trim();
    return body.length === 0 ? [] : [{ ...base, who: "owner", said: "agent", text: body, ...withKey(0) }];
  }
  // WHOSE WORDS, PIECE BY PIECE (the review of #965, L1): another session's
  // message or a host paste inside the person's turn is its own part, labelled
  // as what it is (`agent`, `pasted`), so a hit inside it never reads "you
  // said" and `who: owner` leaves it out. The person's own words around them
  // keep the turn's label.
  const own: TranscriptSaid = typed ? "typed" : "unverified";
  const pieces: { said: TranscriptSaid; text: string }[] = [];
  const ownPiece = (t: string): void => {
    const trimmed = t.trim();
    if (trimmed.length > 0) pieces.push({ said: pasteShaped(trimmed) ? "pasted" : own, text: trimmed });
  };
  let at = 0;
  WRAPPED.lastIndex = 0;
  for (let m = WRAPPED.exec(text); m !== null; m = WRAPPED.exec(text)) {
    ownPiece(text.slice(at, m.index));
    if (m[3] !== undefined) {
      const body = m[3].trim();
      if (body.length > 0) pieces.push({ said: "pasted", text: `[pasted] ${body}` });
    } else {
      const labelled = attributePeers(m[0]).text.trim();
      if (labelled.length > 0) pieces.push({ said: "agent", text: labelled });
    }
    at = m.index + m[0].length;
  }
  ownPiece(text.slice(at));
  return pieces.map((p, i) => ({ ...base, who: "owner" as const, said: p.said, text: p.text, ...(i === 0 ? {} : { part: i }), ...withKey(i) }));
}

/**
 * A peer message or a host paste wrapper, in order (group 3 is a paste's
 * body). The census of 12-07 found the paste tag twice in 504,669 lines, with
 * an `id` attribute and NO closing tag: an unclosed tag runs to the end of the
 * turn. Most pastes are inline plain text no reader can tell apart.
 */
const WRAPPED = /<cross-session-message\b([^>]*)>([\s\S]*?)<\/cross-session-message>|<pasted[_-]content\b[^>]*>([\s\S]*?)(?:<\/pasted[_-]content>|$)/gi;

/**
 * One line of a transcript as a turn, or null when it is not one the index
 * keeps. `session` and `seq` are the file's. Pure; never throws.
 */
export function entryTurn(line: string, session: string, seq: number, allowCwd?: (cwd: string) => boolean): TranscriptTurn | null {
  return entryTurns(line, session, seq, allowCwd)[0] ?? null;
}

/** One line as the index keeps it: its parts in order (L1), or none. Pure; never throws. */
export function entryTurns(line: string, session: string, seq: number, allowCwd?: (cwd: string) => boolean): TranscriptTurn[] {
  const d = entryOf(line);
  return d === null ? [] : turnOf(d, session, seq, allowCwd);
}

/** What one read of a slice keeps, and where the next read starts. */
interface Lived {
  readonly turns: TranscriptTurn[];
  readonly cursorByte: number;
  readonly cursorLine: number;
  /** The last stretch was kept back (the cursor stops at its start). */
  readonly held: boolean;
}

interface FileInfo {
  readonly path: string;
  readonly session: string;
  readonly size: number;
  readonly mtimeMs: number;
  readonly ino: number;
}

interface Head {
  readonly folder: string | null;
  readonly firstAt: number | null;
}

interface Cursor {
  readonly o: number;
  readonly l: number;
  readonly i: number;
}

function parseCursor(raw: string | null): Cursor | null {
  if (raw === null || raw.length === 0) return null;
  try {
    const c = JSON.parse(raw) as Partial<Cursor>;
    if (typeof c.o === "number" && typeof c.l === "number" && typeof c.i === "number" && c.o >= 0 && c.l >= 0) return { o: c.o, l: c.l, i: c.i };
  } catch {
    /* an unreadable cursor reads from the start */
  }
  return null;
}

/** Read `[from, from + max)` of a file, extended to the next newline when none is inside. */
function readSlice(path: string, from: number, max: number): { text: string; end: number; size: number; ino: number } {
  const fd = openSync(path, "r");
  try {
    const st = fstatSync(fd);
    const size = st.size;
    const chunks: Buffer[] = [];
    let at = from;
    let want = Math.max(1, max);
    for (;;) {
      if (at >= size) break;
      const buf = Buffer.alloc(Math.min(want, size - at));
      const n = readSync(fd, buf, 0, buf.length, at);
      if (n <= 0) break;
      chunks.push(buf.subarray(0, n));
      at += n;
      if (buf.subarray(0, n).includes(10)) break;
      want = HEAD_BYTES;
    }
    const all = Buffer.concat(chunks);
    const nl = all.lastIndexOf(10);
    // Never past a partial last line: the host may still be writing it.
    const whole = nl < 0 ? Buffer.alloc(0) : all.subarray(0, nl + 1);
    return { text: whole.toString("utf8"), end: from + whole.length, size, ino: Number(st.ino) };
  } finally {
    closeSync(fd);
  }
}

/**
 * Claude Code's transcripts under `projectsDir` as a transcript source,
 * limited to folder directories `wantDir` accepts (by directory name, the
 * folder's slug). Reads only; never throws to a caller (a file that will not
 * read is not listed).
 */
export function claudeCodeTranscripts(opts: {
  readonly projectsDir: string;
  readonly wantDir: (dirName: string) => boolean;
  /** The fence per turn, by the line's own `cwd` (absent: none). */
  readonly allowCwd?: (cwd: string) => boolean;
  /** Heads remembered across refreshes (the index's), so a thousand files aren't read again. */
  readonly heads?: HeadCache;
  /**
   * The on-markers this store wrote for a session (P8 lane S3, PC1): a prompt's
   * stretch of the file is kept only when one vouches for it. Null: they would
   * not read, so nothing is read (fail closed). Absent: every turn is kept (a
   * caller with no store).
   */
  readonly promptMarks?: (session: string) => readonly { readonly key: string; readonly from: number; readonly at?: number; readonly repeat?: true; readonly pause?: Pause }[] | null;
  /** Each folder's latest pause (`scopes.ts#lastPause`), beside the ones the markers carry: read once per read of a session, after its file. */
  readonly readPauses?: () => (folder: string) => Pause | undefined;
}): TranscriptSource {
  let files: Map<string, FileInfo> | null = null;
  const heads = new Map<string, Head>();
  const list = (): Map<string, FileInfo> => {
    if (files !== null) return files;
    const out = new Map<string, FileInfo>();
    let dirs: string[] = [];
    try {
      dirs = readdirSync(opts.projectsDir);
    } catch {
      dirs = [];
    }
    for (const dir of dirs.sort()) {
      if (!opts.wantDir(dir)) continue;
      const full = join(opts.projectsDir, dir);
      let names: string[] = [];
      try {
        names = readdirSync(full).filter((n) => n.endsWith(".jsonl"));
      } catch {
        continue;
      }
      for (const name of names.sort()) {
        const path = join(full, name);
        try {
          const st = statSync(path);
          if (!st.isFile()) continue;
          const session = basename(name, ".jsonl");
          if (!out.has(session)) out.set(session, { path, session, size: st.size, mtimeMs: Math.floor(st.mtimeMs), ino: Number(st.ino) });
        } catch {
          continue;
        }
      }
    }
    files = out;
    return out;
  };
  const head = (f: FileInfo): Head => {
    const known = heads.get(f.path);
    if (known !== undefined) return known;
    const kept = opts.heads?.get(f.path);
    if (kept !== undefined && kept.ino === f.ino && kept.size <= f.size && kept.folder !== null && kept.firstAt !== null) {
      const h = { folder: kept.folder, firstAt: kept.firstAt };
      heads.set(f.path, h);
      return h;
    }
    let folder: string | null = null;
    let firstAt: number | null = null;
    try {
      for (let span = HEAD_BYTES; span <= HEAD_MAX_BYTES && (folder === null || firstAt === null); span *= 4) {
        const { text, end, size } = readSlice(f.path, 0, span);
        for (const line of text.split("\n")) {
          if (line.length === 0) continue;
          try {
            const d = JSON.parse(line) as Record<string, unknown>;
            if (folder === null && typeof d["cwd"] === "string" && d["cwd"].length > 0) folder = d["cwd"];
            if (firstAt === null && (d["type"] === "user" || d["type"] === "assistant") && typeof d["timestamp"] === "string") {
              const t = Date.parse(d["timestamp"]);
              if (Number.isFinite(t)) firstAt = t;
            }
          } catch {
            /* a line that will not parse says nothing */
          }
          if (folder !== null && firstAt !== null) break;
        }
        if (end >= size) break;
      }
    } catch {
      /* unreadable: no folder, so the fence refuses it */
    }
    const h = { folder, firstAt };
    heads.set(f.path, h);
    if (folder !== null && firstAt !== null) opts.heads?.set(f.path, { ino: f.ino, size: f.size, folder, firstAt });
    return h;
  };
  const info = (f: FileInfo): TranscriptSession => {
    const h = head(f);
    return {
      session: f.session,
      src: CLAUDE_CODE_SOURCE,
      folder: h.folder,
      firstAt: h.firstAt ?? f.mtimeMs,
      lastAt: f.mtimeMs,
      // Not counted without reading the file; the index counts what it holds.
      turns: 0,
      // The session's on-markers join the mark (lane S3): a stretch held for
      // its marker is read again when one lands, not every refresh.
      mark: `${String(f.size)}:${String(f.mtimeMs)}${opts.promptMarks === undefined ? "" : `:${String(opts.promptMarks(f.session)?.length ?? "x")}`}`,
    };
  };
  const readFrom = (session: string, cursor: string | null, read?: { readonly maxBytes?: number }): ResumedRead => {
    const f = list().get(session);
    if (f === undefined) return { turns: [], cursor: cursor ?? "", restart: false, done: true };
    let c = parseCursor(cursor);
    let restart = false;
    try {
      const st = statSync(f.path);
      if (c !== null && (Number(st.ino) !== c.i || st.size < c.o)) {
        c = null;
        restart = true;
      }
      const from = c?.o ?? 0;
      const marks = opts.promptMarks?.(session);
      // NO MARKER, NOTHING KEPT (lane S3): a session with none (from before the
      // cut, or typed only while paused) or markers that would not read. The
      // cursor stays, so a marker landing later (the mark changes) reads it.
      if (marks === null || (marks !== undefined && marks.length === 0)) {
        return { turns: [], cursor: cursor ?? "", restart: false, done: true, held: true };
      }
      let max = read?.maxBytes ?? Number.MAX_SAFE_INTEGER;
      for (;;) {
        const slice = readSlice(f.path, from, max);
        const atEnd = slice.end >= slice.size;
        const r = marks === undefined ? readAll(slice.text, session, c?.l ?? 0, from) : readMarked(f.path, slice, head(f).folder, session, c?.l ?? 0, from, marks);
        // A held stretch that is the whole slice, with more file after it: read
        // further, or one long turn would hold the session still for good.
        if (r.held && r.cursorByte === from && !atEnd && max < slice.size - from) {
          max = Math.min(Number.MAX_SAFE_INTEGER, max * 2);
          continue;
        }
        const next: Cursor = { o: r.cursorByte, l: r.cursorLine, i: slice.ino };
        return {
          turns: r.turns,
          cursor: JSON.stringify(next),
          restart: restart || c === null,
          done: atEnd || r.cursorByte >= f.size,
          ...(r.held && atEnd ? { held: true } : {}),
        };
      }
    } catch {
      return { turns: [], cursor: cursor ?? "", restart: false, done: true };
    }
  };
  /** Every turn in the slice: a source with no markers to check (a test's, a direct caller's). */
  const readAll = (text: string, session: string, line0: number, from: number): Lived => {
    const turns: TranscriptTurn[] = [];
    let line = line0;
    let bytes = from;
    const lines = text.split("\n");
    lines.pop(); // the piece after the last newline is empty: `text` ends at one
    for (const l of lines) {
      turns.push(...entryTurns(l, session, line, opts.allowCwd));
      line += 1;
      bytes += Buffer.byteLength(l, "utf8") + 1;
    }
    return { turns, cursorByte: bytes, cursorLine: line, held: false };
  };
  /**
   * MEMORY WAS ON WHEN IT WAS TYPED (lane S3, PC1's rule). The file cut into
   * prompt stretches exactly as capture cuts it (`transcript.ts#parseTranscript`
   * tags each typed prompt's start; `promptLines` places it in the file), and a
   * stretch kept only when an on-marker vouches for its prompt, by capture's
   * own matcher (`lifecycle.ts#vouchedStarts`). UserPromptSubmit writes a
   * marker only while the folder is on, so a prompt typed while paused, off or
   * observer is refused whenever its Stop lands (the straddle), a `!` line is a
   * start no marker vouches for (`NEVER_VOUCHED`), a turn the host started
   * while idle needs its own marker (PC2, as in capture), and what no prompt
   * governs (before the first) is refused. Text from before
   * the store's first marker has none: refused.
   *
   * The verdicts come from the file's bytes up to the slice's end, the same
   * bytes the slice was cut from. The slice's last stretch, refused, is HELD
   * (the cursor stops at its start) when it starts in this slice: the host may
   * write a prompt's line before its hook writes the marker, and a refusal
   * passed by the cursor is for good.
   */
  const readMarked = (
    path: string,
    slice: { readonly text: string; readonly end: number },
    folder: string | null,
    session: string,
    line0: number,
    from: number,
    marks: readonly { readonly key: string; readonly from: number; readonly at?: number; readonly pause?: { readonly from: number; readonly to: number } }[],
  ): Lived => {
    const parsed = parseTranscript(from === 0 ? slice.text : readSlice(path, 0, slice.end).text);
    const vouched = vouchedStarts(parsed.turns, marks);
    // A prompt absorbed into a kept stretch cuts it the way capture does
    // (`lifecycle.ts#pausedRides`). The pauses are read here, after the file.
    const rides = pausedRides(parsed.turns, marks, opts.readPauses?.() ?? (() => undefined), folder);
    const starts: { line: number; ok: boolean }[] = [];
    let kept = false;
    for (const p of [...(parsed.promptLines ?? [])].sort((a, b) => a.line - b.line)) {
      const start = parsed.turns[p.turn]?.prompt !== undefined;
      if (start) kept = vouched.has(p.turn);
      if (start || kept) starts.push({ line: p.line, ok: kept && !rides.has(p.turn) });
    }
    let k = -1;
    // The start governing `line`: the last at or before it.
    const governing = (line: number): { line: number; ok: boolean } | null => {
      while (k + 1 < starts.length && starts[k + 1]!.line <= line) k += 1;
      return k >= 0 ? starts[k]! : null;
    };
    const turns: TranscriptTurn[] = [];
    let line = line0;
    let bytes = from;
    let tail: { line: number; byte: number } | null = null;
    let tailOk = true;
    const lines = slice.text.split("\n");
    lines.pop();
    for (const l of lines) {
      const g = governing(line);
      if (g !== null && g.line === line) {
        tail = { line, byte: bytes };
        tailOk = g.ok;
      } else if (g === null) {
        tailOk = false;
      }
      if (g !== null && g.ok) {
        const d = entryOf(l);
        if (d !== null) turns.push(...turnOf(d, session, line, opts.allowCwd));
      }
      line += 1;
      bytes += Buffer.byteLength(l, "utf8") + 1;
    }
    if (!tailOk && tail !== null) return { turns, cursorByte: tail.byte, cursorLine: tail.line, held: true };
    return { turns, cursorByte: bytes, cursorLine: line, held: false };
  };
  return {
    id: CLAUDE_CODE_SOURCE,
    sessions(window) {
      const out: TranscriptSession[] = [];
      for (const f of list().values()) {
        if (window?.since !== undefined && f.mtimeMs < window.since) continue;
        const s = info(f);
        if (window?.until !== undefined && s.firstAt >= window.until) continue;
        out.push(s);
      }
      return out.sort((a, b) => a.firstAt - b.firstAt || (a.session < b.session ? -1 : a.session > b.session ? 1 : 0));
    },
    session(session) {
      const f = list().get(session);
      return f === undefined ? undefined : info(f);
    },
    turns(session, read) {
      const all = readFrom(session, null).turns;
      const picked = all.filter(
        (t) =>
          (read?.fromSeq === undefined || t.seq >= read.fromSeq) &&
          (read?.toSeq === undefined || t.seq <= read.toSeq) &&
          (read?.since === undefined || t.at >= read.since) &&
          (read?.until === undefined || t.at < read.until),
      );
      return read?.limit === undefined ? picked : picked.slice(0, Math.max(0, read.limit));
    },
    readFrom,
  };
}
