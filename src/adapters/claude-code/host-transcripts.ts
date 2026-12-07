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
import type { HeadCache, ResumedRead, TranscriptSession, TranscriptSource, TranscriptTurn } from "../../core/transcripts/index.js";
import { entryAuthor } from "./transcript.js";

/** This source's id, on every turn and in the index. */
export const CLAUDE_CODE_SOURCE = "claude-code";

/** Where Claude Code keeps its transcripts: `$CLAUDE_CONFIG_DIR/projects`, else `~/.claude/projects`. Entry points only. */
export function claudeCodeProjectsDir(env: Readonly<Record<string, string | undefined>>, home: string): string {
  const configured = (env["CLAUDE_CONFIG_DIR"] ?? "").trim();
  return join(configured.length > 0 ? configured : join(home, ".claude"), "projects");
}

/** Claude Code's directory name for a folder: every character but a letter or digit becomes `-`. Pure. */
export function projectSlug(folder: string): string {
  return folder.replace(/[^a-zA-Z0-9]/g, "-");
}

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

/**
 * One line of a transcript as a turn, or null when it is not one the index
 * keeps. `session` and `seq` are the file's. Pure; never throws.
 */
export function entryTurn(line: string, session: string, seq: number, allowCwd?: (cwd: string) => boolean): TranscriptTurn | null {
  if (!line.includes('"user"') && !line.includes('"assistant"')) return null;
  // A tool result can be megabytes: known for what it is without parsing it.
  if (line.length > 256 * 1024 && line.includes('"tool_result"') && line.includes('"type":"user"')) return null;
  let d: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(line);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    d = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  const type = d["type"];
  if (type !== "user" && type !== "assistant") return null;
  if (d["isSidechain"] === true) return null;
  // THE FENCE PER TURN where the line says where it ran (lane S review C): a
  // turn typed after moving into an off or observer folder is not read.
  const cwd = d["cwd"];
  if (allowCwd !== undefined && typeof cwd === "string" && cwd.length > 0 && !allowCwd(cwd)) return null;
  const ts = typeof d["timestamp"] === "string" ? Date.parse(d["timestamp"]) : NaN;
  if (!Number.isFinite(ts)) return null;
  const msg = d["message"];
  const content = msg !== null && typeof msg === "object" ? (msg as { content?: unknown }).content : undefined;
  let raw: string;
  // Whose words (lane S review): the host's metadata says a person typed it, or
  // another program wrote it (dropped), or nothing says (kept, `unverified`).
  const author = type === "user" ? entryAuthor(d, "user") : "unknown";
  if (type === "user") {
    if (d["isMeta"] === true || author === "host") return null;
    if (Array.isArray(content) && content.some((b) => b !== null && typeof b === "object" && (b as { type?: unknown }).type === "tool_result")) return null;
    raw = textOf(content);
  } else {
    if (!Array.isArray(content) || !content.some((b) => b !== null && typeof b === "object" && (b as { type?: unknown }).type === "text")) return null;
    raw = textOf(content);
  }
  const text = logText(raw);
  if (text === null) return null;
  if (type === "user" && USER_DROP_PREFIX.some((p) => text.startsWith(p))) return null;
  if (type === "assistant" && text === "No response requested.") return null;
  const uuid = d["uuid"];
  return {
    session,
    seq,
    at: ts,
    who: type === "assistant" ? "me" : "owner",
    ...(type === "assistant" ? {} : { said: pasteShaped(text) ? ("pasted" as const) : author === "human" ? ("typed" as const) : ("unverified" as const) }),
    text,
    src: CLAUDE_CODE_SOURCE,
    ...(typeof uuid === "string" && uuid.length > 0 ? { key: uuid } : {}),
  };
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
      mark: `${String(f.size)}:${String(f.mtimeMs)}`,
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
      let line = c?.l ?? 0;
      const slice = readSlice(f.path, from, read?.maxBytes ?? Number.MAX_SAFE_INTEGER);
      const turns: TranscriptTurn[] = [];
      const lines = slice.text.split("\n");
      lines.pop(); // the piece after the last newline is empty: `slice.text` ends at one
      for (const l of lines) {
        const t = entryTurn(l, session, line, opts.allowCwd);
        if (t !== null) turns.push(t);
        line += 1;
      }
      const next: Cursor = { o: slice.end, l: line, i: slice.ino };
      return { turns, cursor: JSON.stringify(next), restart: restart || c === null, done: slice.end >= f.size };
    } catch {
      return { turns: [], cursor: cursor ?? "", restart: false, done: true };
    }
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
