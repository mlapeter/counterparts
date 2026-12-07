/**
 * TRANSCRIPT SOURCES (P8 §1, 2026-12-06; lane A, the interface only). A
 * `TranscriptSource` hands over a host's raw conversation, turn by turn, to the
 * three readers P8 plans: the nightly sweep (a day's turns, §2), the search
 * index (incremental reads, Appendix B) and the `log:` window (a stretch of one
 * session, §3). This module knows no host: Counterparts' own spans (source a)
 * and Claude Code's `.jsonl` files (source b) are each an implementation of it,
 * written later, elsewhere. Here: the types, an empty source, an in-memory
 * source for tests, and the folder fence every source is read through.
 *
 * Sync on purpose: the store and the worker read synchronously, and a source
 * reads local files or rows.
 *
 * See `CONTRACT.md` beside this file.
 */
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";

import { openDb } from "../store/db.js";

/** The search index's file name, under `<dataDir>/cache/` (lane S; here, import-free, so a reader of the path needn't load the index). */
export const TRANSCRIPT_INDEX_FILE = "transcripts.sqlite";

/** Where a store's transcript index lives. Pure. */
export function transcriptIndexPath(dataDir: string): string {
  return join(dataDir, "cache", TRANSCRIPT_INDEX_FILE);
}

/** The FTS5 probe, once per process: does this runtime's SQLite have FTS5 with porter? */
let probed: boolean | null = null;

/** Whether this runtime's SQLite has FTS5 with the porter tokenizer. Cached; never throws. */
export function ftsAvailable(): boolean {
  if (probed !== null) return probed;
  try {
    const db = openDb(":memory:");
    try {
      db.exec("CREATE VIRTUAL TABLE p USING fts5(x, tokenize='porter unicode61')");
      db.run("INSERT INTO p(x) VALUES (?)", "probing");
      probed = db.get<{ n: number }>("SELECT COUNT(*) AS n FROM p WHERE p MATCH 'probe'")?.n === 1;
    } finally {
      db.close();
    }
  } catch {
    probed = false;
  }
  return probed;
}

/**
 * THE INDEX'S COUNTS, LOOKED AT (doctor, the console): sessions by source,
 * turns and the file's bytes, from plain tables, never making the file or its
 * schema; null when there is none or it will not read. Here, beside the path,
 * so a reader of counts doesn't load the index itself (lane S, bundle room).
 */
export function transcriptIndexCounts(path: string): { sessions: number; turns: number; bytes: number; bySource: Record<string, number> } | null {
  if (!existsSync(path)) return null;
  try {
    const db = openDb(path, { busyTimeoutMs: 200 });
    try {
      const sessions = db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sessions")?.n ?? 0;
      const turns = db.get<{ n: number }>("SELECT COUNT(*) AS n FROM turns")?.n ?? 0;
      const bySource: Record<string, number> = {};
      for (const r of db.all<{ src: string; n: number }>("SELECT src, COUNT(*) AS n FROM sessions GROUP BY src")) bySource[r.src] = r.n;
      return { sessions, turns, bytes: statSync(path).size, bySource };
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

/** Which source a turn came from: `spans` (a), `claude-code` (b), or another later. */
export type TranscriptSourceId = string;

/** Whose words: the owner's, or mine (the model's). Host text is not a turn. */
export type TranscriptWho = "owner" | "me";

/** One turn of one session, its host text already stripped by the source. */
export interface TranscriptTurn {
  readonly session: string;
  /** Its place in the session, from 0, stable across reads: the index's resume point. */
  readonly seq: number;
  /** When it was said, UTC ms. */
  readonly at: number;
  readonly who: TranscriptWho;
  readonly text: string;
  readonly src: TranscriptSourceId;
  /** For a span-backed turn (a): the span it came from, so the index drops it when retention strikes the span. */
  readonly spanHash?: string;
  /**
   * The host's own id for this entry, when it has one (Claude Code's `uuid`,
   * lane S): a host that copies entries into a second file on resume repeats
   * the id, and the index keeps the first copy only.
   */
  readonly key?: string;
  /**
   * For the person's turns (lane S review): `typed` when the host's metadata
   * says a person typed it, `unverified` when nothing says (it may be another
   * program's words), `pasted` when it reads as a paste (long, or many lines).
   * Absent on my turns.
   */
  readonly said?: TranscriptSaid;
  /**
   * The working directory the host says this turn was said in (lane S2), when
   * it says one. The index keeps it so a folder set to off or observer later
   * is refused per turn at every read, not only at index time.
   */
  readonly cwd?: string;
  /**
   * The part of one host entry this is (L1): a person's turn holding another
   * session's message or a paste is kept as parts, in order, each with its own
   * `said`. Absent: 0, the whole entry. A window reads by `seq`, then `part`.
   */
  readonly part?: number;
}

/**
 * How sure a person's turn is theirs (`TranscriptTurn.said`): `typed` (the
 * host's metadata says a person typed it), `unverified` (nothing says), `pasted`
 * (a paste: long, many lines, or nothing but a host's paste wrapper), `agent`
 * (another Claude session's or agent's message the host delivered as a user
 * turn: never the person's words).
 */
export type TranscriptSaid = "typed" | "unverified" | "pasted" | "agent";

/** A person's turn longer than this, or with more lines, reads as pasted. */
export const PASTE_CHARS = 2_000;
export const PASTE_LINES = 30;

/** Does a person's turn read as a paste (a letter, a page, a log)? Pure. */
export function pasteShaped(text: string): boolean {
  if (text.length > PASTE_CHARS) return true;
  let lines = 1;
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10 && ++lines > PASTE_LINES) return true;
  return false;
}

/**
 * WHAT THE OWNER DELETED, FOR EVERY SOURCE (lane S review, blocking A): a span
 * the owner struck names its session and the stretch of time it held (`from`
 * exclusive, `to` inclusive, epoch ms), and `counterparts delete
 * conversation-text` names a moment before which nothing is searched. A turn
 * in either is neither indexed nor answered, from any source: Claude Code's
 * own file holds the same words, and they must not come back from it.
 */
export interface Exclusion {
  readonly before?: number;
  readonly windows: readonly { readonly session: string; readonly from: number; readonly to: number }[];
}

/** A test over an exclusion: is this turn (session, moment) excluded? Pure. */
export function excludedBy(ex: Exclusion | undefined): (session: string, at: number) => boolean {
  if (ex === undefined || (ex.before === undefined && ex.windows.length === 0)) return () => false;
  const bySession = new Map<string, { from: number; to: number }[]>();
  for (const w of ex.windows) bySession.set(w.session, [...(bySession.get(w.session) ?? []), w]);
  return (session, at) => (ex.before !== undefined && at <= ex.before) || (bySession.get(session) ?? []).some((w) => at > w.from && at <= w.to);
}

/**
 * A FILE'S HEAD, REMEMBERED (lane S review: cold start): the folder and first
 * moment a source read from a file's first lines, kept by the index so a
 * refresh doesn't read a thousand heads again. Keyed by path; a source drops
 * an entry whose file shrank or was replaced.
 */
export interface HeadCache {
  get(path: string): { readonly ino: number; readonly size: number; readonly folder: string | null; readonly firstAt: number | null } | undefined;
  set(path: string, head: { readonly ino: number; readonly size: number; readonly folder: string | null; readonly firstAt: number | null }): void;
}

/** A session a source holds turns for. */
export interface TranscriptSession {
  readonly session: string;
  readonly src: TranscriptSourceId;
  /** The folder it ran in, as the store names folders; null when the host said none. */
  readonly folder: string | null;
  /** Its first and last turn's `at`. */
  readonly firstAt: number;
  readonly lastAt: number;
  /** How many turns it holds now. */
  readonly turns: number;
  /**
   * A cheap change token (lane S): when it is the same as at the last read,
   * nothing in the session changed and a reader may skip it. Absent: unknown,
   * read it.
   */
  readonly mark?: string;
}

/**
 * What a resumable read hands back (lane S, the per-session cursor the review
 * of #958 named): the turns past `cursor`, the cursor to pass next time, and
 * whether the reader has to start the session over (the host rewrote it), in
 * which case `turns` are the session from its start. `done`: the read reached
 * what the session held when it was listed; false when a byte cap stopped it.
 */
export interface ResumedRead {
  readonly turns: TranscriptTurn[];
  readonly cursor: string;
  readonly restart: boolean;
  readonly done: boolean;
  /**
   * Lane S2: the read reached the end of what the session holds but kept back
   * its last stretch (an exchange whose turn-end this store has not yet seen),
   * so `cursor` stops before it. Not waiting (`done` is true), but a reader
   * reads the session again next time even when nothing in it changed.
   */
  readonly held?: boolean;
}

/** Which sessions: any turn in `[since, until)`, UTC ms; either end open when absent. */
export interface TranscriptWindow {
  readonly since?: number;
  readonly until?: number;
}

/**
 * Which turns of one session: those whose `seq` is in `[fromSeq, toSeq]` (a
 * `log:` window, or the index resuming at its last seq + 1), and whose `at` is
 * in `[since, until)`; at most `limit`, a cap, not the window. Seqs may have
 * gaps, so a window is a seq range, never a count.
 */
export interface TurnRead extends TranscriptWindow {
  readonly fromSeq?: number;
  readonly toSeq?: number;
  readonly limit?: number;
}

export interface TranscriptSource {
  readonly id: TranscriptSourceId;
  /** The sessions with a turn in the window, oldest first by `firstAt`, then by id. */
  sessions(window?: TranscriptWindow): TranscriptSession[];
  /** One session by id, or undefined when this source doesn't hold it. Cheap: no listing. */
  session(id: string): TranscriptSession | undefined;
  /** One session's turns in `seq` order; [] for a session it doesn't hold. */
  turns(session: string, read?: TurnRead): TranscriptTurn[];
  /**
   * Optional (lane S): the turns after an opaque `cursor` this source handed
   * back before (null: from the start), at most about `maxBytes` of the host's
   * file, so an index need not re-read a long session to add its last turns.
   * Absent: the reader re-reads by `seq`.
   */
  readFrom?(session: string, cursor: string | null, opts?: { readonly maxBytes?: number }): ResumedRead;
}

/** A source that holds nothing: what a store with no source configured reads. */
export const NO_TRANSCRIPTS: TranscriptSource = {
  id: "none",
  sessions: () => [],
  session: () => undefined,
  turns: () => [],
};

const inWindow = (at: number, w: TranscriptWindow | undefined): boolean => (w?.since === undefined || at >= w.since) && (w?.until === undefined || at < w.until);

/**
 * A source over turns held in memory, for tests and fixtures. `folders` names
 * each session's folder (absent: null). Turns are copied, ordered by `seq`,
 * and each is stamped with `id` as its `src`. Pure.
 */
export function memoryTranscripts(id: TranscriptSourceId, turns: readonly Omit<TranscriptTurn, "src">[], folders: Readonly<Record<string, string | null>> = {}): TranscriptSource {
  const bySession = new Map<string, TranscriptTurn[]>();
  for (const t of turns) {
    const list = bySession.get(t.session) ?? [];
    list.push({ ...t, src: id });
    bySession.set(t.session, list);
  }
  for (const list of bySession.values()) list.sort((a, b) => a.seq - b.seq);
  const info = (session: string, list: readonly TranscriptTurn[]): TranscriptSession => {
    const ats = list.map((t) => t.at);
    return { session, src: id, folder: folders[session] ?? null, firstAt: Math.min(...ats), lastAt: Math.max(...ats), turns: list.length };
  };
  return {
    id,
    sessions(window) {
      const out: TranscriptSession[] = [];
      for (const [session, list] of bySession) if (list.some((t) => inWindow(t.at, window))) out.push(info(session, list));
      return out.sort((a, b) => a.firstAt - b.firstAt || (a.session < b.session ? -1 : a.session > b.session ? 1 : 0));
    },
    session(session) {
      const list = bySession.get(session);
      return list === undefined ? undefined : info(session, list);
    },
    turns(session, read) {
      const list = bySession.get(session) ?? [];
      const from = read?.fromSeq;
      const to = read?.toSeq;
      const picked = list.filter((t) => (from === undefined || t.seq >= from) && (to === undefined || t.seq <= to) && inWindow(t.at, read));
      return read?.limit === undefined ? picked : picked.slice(0, Math.max(0, read.limit));
    },
  };
}

/**
 * THE BOUNDARY, FOR EVERY SOURCE (P8 §1): a session `allow` refuses is
 * neither listed, found nor read. `allow` sees the whole session (its id, its
 * source and its folder, null when none), so the caller can say no for a
 * folder whose setting is off, paused or observer, one whose sessions run in
 * observer stance, and a session or folder this store never captured; this
 * module knows none of those, only the answer. One `session(id)` lookup per
 * read, never a listing.
 */
export function fenced(source: TranscriptSource, allow: (session: TranscriptSession) => boolean): TranscriptSource {
  const found = (id: string): TranscriptSession | undefined => {
    const s = source.session(id);
    return s !== undefined && allow(s) ? s : undefined;
  };
  const readFrom = source.readFrom;
  return {
    id: source.id,
    sessions: (window) => source.sessions(window).filter((s) => allow(s)),
    session: found,
    turns: (session, read) => (found(session) === undefined ? [] : source.turns(session, read)),
    ...(readFrom === undefined
      ? {}
      : {
          readFrom: (session: string, cursor: string | null, opts?: { readonly maxBytes?: number }): ResumedRead =>
            found(session) === undefined ? { turns: [], cursor: cursor ?? "", restart: false, done: true } : readFrom.call(source, session, cursor, opts),
        }),
  };
}
