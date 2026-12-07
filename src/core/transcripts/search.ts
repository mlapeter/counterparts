/**
 * THE TRANSCRIPT INDEX (P8 lane S, 2026-12-06; design note §3, §5, Appendix B).
 * A rebuildable search copy of what the transcript sources hold, in its own
 * SQLite file under the cache (`<dataDir>/cache/transcripts.sqlite`): SQLite
 * FTS5 with porter, refreshed incrementally, read on purpose by `recall`'s
 * `transcripts` mode. Host-free: it reads only `TranscriptSource`s the caller
 * has already put through `fenced`, and it is handed the same fence again at
 * every refresh and every read, so a folder switched off after it was indexed
 * is neither answered nor kept.
 *
 * **It never outlives its source** (§5, review B4). Each refresh lists what the
 * sources hold now; a session they no longer list (a span retention struck, a
 * file the host deleted, a folder fenced out) loses its rows in that refresh.
 * A span-backed session whose spans changed is read again whole, so a struck
 * span's words go with it. A session whose last turn is older than `maxAgeMs`
 * (the caller's: Claude Code's own cleanup period, lane S2) goes whatever
 * the source holds. The whole file is capped (200 MB), oldest sessions first.
 *
 * **One engine.** A runtime whose SQLite has no FTS5 gets `fts5-unavailable`
 * and the surface says "search unavailable"; there is no second engine.
 *
 * **Bounded.** A refresh stops at its deadline between sessions (and a long
 * host file is read in slices), and reports how many sessions it left; a cold
 * index answers with what it has and says that count.
 *
 * Secrets: every text is put through `redactSecrets` before it is written.
 * Pattern matching; a key pasted in an odd shape can get through, and
 * deleting the file is the remedy (it is rebuilt).
 */
import { existsSync, mkdirSync, statSync } from "node:fs";
import { dirname } from "node:path";

import { redactSecrets } from "../encode/secrets.js";
import { isLocked, openDb } from "../store/db.js";
import type { Db } from "../store/db.js";
import { excludedBy } from "./index.js";
import { redactLogExtras } from "./strip.js";
import type { Exclusion, HeadCache, TranscriptSaid, TranscriptSession, TranscriptSource, TranscriptTurn, TranscriptWho } from "./index.js";

import { TRANSCRIPT_INDEX_FILE, ftsAvailable, transcriptIndexPath } from "./index.js";

export { TRANSCRIPT_INDEX_FILE, ftsAvailable, transcriptIndexPath };

/** The whole file's cap; the oldest sessions go first (Appendix B). */
export const TRANSCRIPT_MAX_BYTES = 200 * 1024 * 1024;
/** One read of a long host file takes at most this much of it, so one session cannot hold a refresh. */
export const TRANSCRIPT_SLICE_BYTES = 8 * 1024 * 1024;
/** A search returns this many hits by default, and never more than `TRANSCRIPT_HITS_MAX` (Appendix B). */
export const TRANSCRIPT_HITS = 20;
export const TRANSCRIPT_HITS_MAX = 50;
/** A `log:` window: at most this many turns (Appendix B). */
export const TRANSCRIPT_WINDOW_TURNS = 40;

/**
 * v2 (lane S review): `said` on a turn, and remembered file heads. v3 (lane
 * S2): `cwd` on a turn, read against the folder rule at every answer, and the
 * rules of S2 (turns kept per turn-end, labels, redactions) applied to what
 * is already there by rebuilding it. v4 (fix round of #965): `part`, a person's
 * turn kept as labelled parts. v5 (lane S3): Claude Code's rows kept per
 * PC1's on-marker, not per turn-end, so rows an older rule kept (a straddle, a
 * session from before the marker cut) go by rebuilding. An older file is rebuilt.
 */
const SCHEMA_VERSION = "5";
const DAY_MS = 86_400_000;

const DDL: readonly string[] = [
  "CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
  `CREATE TABLE IF NOT EXISTS sessions (
     src TEXT NOT NULL, session TEXT NOT NULL, folder TEXT,
     first_at INTEGER, last_at INTEGER, mark TEXT, cursor TEXT,
     PRIMARY KEY (src, session))`,
  `CREATE TABLE IF NOT EXISTS turns (
     id INTEGER PRIMARY KEY, src TEXT NOT NULL, session TEXT NOT NULL, seq INTEGER NOT NULL,
     part INTEGER NOT NULL DEFAULT 0,
     at INTEGER NOT NULL, who TEXT NOT NULL, said TEXT, span_hash TEXT, key TEXT, cwd TEXT, text TEXT NOT NULL,
     UNIQUE (src, session, seq, part))`,
  "CREATE INDEX IF NOT EXISTS turns_at ON turns (at)",
  "CREATE INDEX IF NOT EXISTS turns_session ON turns (session, at)",
  "CREATE TABLE IF NOT EXISTS heads (path TEXT PRIMARY KEY, ino INTEGER, size INTEGER, folder TEXT, first_at INTEGER)",
  "CREATE UNIQUE INDEX IF NOT EXISTS turns_key ON turns (key) WHERE key IS NOT NULL",
  "CREATE VIRTUAL TABLE IF NOT EXISTS turns_fts USING fts5(text, content='turns', content_rowid='id', tokenize='porter unicode61')",
  "CREATE TRIGGER IF NOT EXISTS turns_ai AFTER INSERT ON turns BEGIN INSERT INTO turns_fts (rowid, text) VALUES (new.id, new.text); END",
  "CREATE TRIGGER IF NOT EXISTS turns_ad AFTER DELETE ON turns BEGIN INSERT INTO turns_fts (turns_fts, rowid, text) VALUES ('delete', old.id, old.text); END",
];

/** What a session looks like to the fence at read time. */
export interface IndexedSession {
  readonly src: string;
  readonly session: string;
  readonly folder: string | null;
  readonly firstAt: number;
  readonly lastAt: number;
  readonly turns: number;
}

/** The fence, as the index applies it again at every refresh and read. */
export type IndexFence = (s: { readonly src: string; readonly session: string; readonly folder: string | null }) => boolean;

export interface RefreshReport {
  /** Sessions read (whole or in part) this refresh. */
  readonly read: number;
  /** Turns written. */
  readonly added: number;
  /** Sessions whose rows went (struck, deleted, fenced out, aged out, held by an earlier source). */
  readonly dropped: number;
  /** Sessions the sources hold that this refresh did not bring up to date. */
  readonly pending: number;
  /** Rows aged out with their session, its last turn past `maxAgeMs`. */
  readonly aged: number;
  /** Older sessions left unread because the file is at its size cap (newest are kept). */
  readonly capped: number;
  /** Sessions the size cap dropped this refresh, oldest first. */
  readonly trimmed: number;
  readonly ms: number;
  /** Another process held the file and this refresh gave up. */
  readonly busy: boolean;
}

export interface TranscriptHit {
  readonly src: string;
  readonly session: string;
  readonly seq: number;
  readonly at: number;
  readonly who: TranscriptWho;
  readonly said?: TranscriptSaid;
  readonly folder: string | null;
  readonly snippet: string;
  /** The turn's text, for the subject check ("a newer memory mentions this"); not for the wire. */
  readonly text: string;
}

export interface TranscriptTurnRow {
  readonly src: string;
  readonly session: string;
  readonly seq: number;
  readonly at: number;
  readonly who: TranscriptWho;
  readonly said?: TranscriptSaid;
  readonly text: string;
}

export type IndexOpen = { readonly ok: true; readonly index: TranscriptIndex } | { readonly ok: false; readonly reason: "fts5-unavailable" | "unreadable" | "absent"; readonly detail: string };

/**
 * Open (creating when absent) the index at `path`. `fts5-unavailable` when
 * this runtime's SQLite has none; `unreadable` when the file will not open
 * (a corrupt cache file is deleted by the person and rebuilt). Never throws.
 * `busyTimeoutMs`: how long a write waits on another process (a query-time
 * refresh passes a short one and answers with what is there).
 */
export function openTranscriptIndex(path: string, opts: { readonly busyTimeoutMs?: number; readonly fts?: () => boolean; readonly look?: boolean } = {}): IndexOpen {
  if (!(opts.fts ?? ftsAvailable)()) return { ok: false, reason: "fts5-unavailable", detail: "this runtime's SQLite has no FTS5" };
  // A LOOK (doctor, the console's counts): never makes the file or its schema.
  if (opts.look === true && !existsSync(path)) return { ok: false, reason: "absent", detail: "no index yet" };
  try {
    if (opts.look !== true) mkdirSync(dirname(path), { recursive: true });
    const db = openDb(path, { wal: opts.look !== true, ...(opts.busyTimeoutMs === undefined ? {} : { busyTimeoutMs: opts.busyTimeoutMs }) });
    try {
      const hasMeta = db.get<{ one: number }>("SELECT 1 AS one FROM sqlite_master WHERE type = 'table' AND name = 'meta'") !== undefined;
      const v = hasMeta ? db.get<{ value: string }>("SELECT value FROM meta WHERE key = 'schemaVersion'") : undefined;
      if (v?.value !== SCHEMA_VERSION && opts.look !== true) {
        db.transaction(() => {
          // A file from an older build is a copy: it is rebuilt from the sources.
          if (hasMeta) for (const t of ["turns_fts", "turns", "sessions", "heads"]) db.exec(`DROP TABLE IF EXISTS ${t}`);
          for (const sql of DDL) db.exec(sql);
          db.run("INSERT OR REPLACE INTO meta (key, value) VALUES ('schemaVersion', ?)", SCHEMA_VERSION);
        });
      }
    } catch (err) {
      // A schema write another process holds: this one reads what is there.
      if (!isLocked(err)) throw err;
    }
    return { ok: true, index: new TranscriptIndex(db) };
  } catch (err) {
    return { ok: false, reason: "unreadable", detail: err instanceof Error ? err.message : String(err) };
  }
}

/** Words too common to search on when a question is written as words. */
const STOP = new Set(
  "a an and are as at be but by did do does for from had has have he her his how i if in into is it its me my no not of on or our she so than that the their them then there these they this to us was we were what when where which who why will with would you your about after again all also am any been before can could get got just let like more most much now only other out over some such still too up very want".split(" "),
);

/** Does the text read as FTS5 syntax (quotes, an operator, a prefix star)? */
function looksLikeFts(q: string): boolean {
  return /["*]|\b(AND|OR|NOT|NEAR)\b/.test(q);
}

/** The question's search words, lower-cased, stop words out, unique, in order. Pure. */
export function searchTerms(q: string): string[] {
  const out: string[] = [];
  for (const w of q.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}._-]*/gu) ?? []) {
    const t = w.replace(/[._-]+$/, "");
    if (t.length < 2 || STOP.has(t) || out.includes(t)) continue;
    out.push(t);
  }
  return out;
}

/** A stored `said`, read back; anything unknown is unverified. */
function saidOf(v: string | null): TranscriptSaid {
  return v === "typed" || v === "pasted" || v === "agent" ? v : "unverified";
}

/**
 * THE FOLDER RULE PER TURN, AT READ TIME (lane S2): the working directories
 * the allowed sessions' turns were said in, and which of them `allowCwd`
 * refuses now, so a subfolder set to off or observer after its turns were
 * indexed is not answered. Into `temp.blocked`, which every read joins.
 */
function blockCwds(db: Db, allowCwd: ((cwd: string) => boolean) | undefined): void {
  db.exec("CREATE TEMP TABLE IF NOT EXISTS blocked (cwd TEXT PRIMARY KEY)");
  db.run("DELETE FROM temp.blocked");
  if (allowCwd === undefined) return;
  // Every directory the index holds (a refused one outside the allowed sessions
  // is harmless in the list).
  const cwds = db.all<{ cwd: string }>("SELECT DISTINCT cwd FROM turns WHERE cwd IS NOT NULL").map((r) => r.cwd);
  for (const cwd of cwds) {
    let ok = false;
    try {
      ok = allowCwd(cwd);
    } catch {
      ok = false;
    }
    if (!ok) db.run("INSERT OR IGNORE INTO temp.blocked (cwd) VALUES (?)", cwd);
  }
}

/** A row's working directory against the folder rule now: none said is allowed (the session's fence decides). */
function cwdTest(allowCwd: ((cwd: string) => boolean) | undefined): (cwd: string | null) => boolean {
  if (allowCwd === undefined) return () => true;
  const memo = new Map<string, boolean>();
  return (cwd) => {
    if (cwd === null) return true;
    let ok = memo.get(cwd);
    if (ok === undefined) {
      try {
        ok = allowCwd(cwd);
      } catch {
        ok = false;
      }
      memo.set(cwd, ok);
    }
    return ok;
  };
}

/** "Only the person's words" (`who: owner`): a turn they typed, or one nothing labels; never a paste or another agent's message. */
const OWNER_SAID = "(t.said IS NULL OR t.said IN ('typed', 'unverified'))";

/** Words as an FTS5 OR of quoted terms (ranked by bm25, so more matched words rank higher). Pure. */
function orQuery(terms: readonly string[]): string {
  return terms.map((t) => `"${t.replace(/"/g, '""')}"`).join(" OR ");
}

export class TranscriptIndex {
  private readonly db: Db;
  constructor(db: Db) {
    this.db = db;
  }

  close(): void {
    try {
      this.db.close();
    } catch {
      /* closing a cache never fails a caller */
    }
  }

  /**
   * Bring the index up to what `sources` hold now. A session several sources
   * hold is answered from the first of them (Claude Code's own file is fuller
   * than its spans) once that source has it up to date; until then the later
   * source's rows stand in, so a session is never missing while the first
   * catches up.
   *
   * Order of work, so a deadline never leaves words that are gone: first every
   * removal (a session no longer listed, held by an earlier source, or a
   * cursorless session whose mark changed, i.e. a struck span), whatever the
   * clock; then the cursorless (small, span-backed) sources are read, then the
   * rest, newest sessions first, stopping between sessions at `deadline`
   * (epoch ms) and counting what was left. Never throws: a busy file is `busy`.
   */
  refresh(sources: readonly TranscriptSource[], opts: { readonly now: number; readonly deadline: number; readonly maxAgeMs?: number; readonly maxBytes?: number; readonly clock?: () => number; readonly excluded?: Exclusion }): RefreshReport {
    const out = excludedBy(opts.excluded);
    const clock = opts.clock ?? Date.now;
    const started = clock();
    // No age of the index's own (lane S2): the caller says how long its source
    // keeps a session (Claude Code's cleanup period); absent, rows go only when
    // their source drops them.
    const cutoff = opts.maxAgeMs === undefined ? Number.NEGATIVE_INFINITY : opts.now - opts.maxAgeMs;
    let read = 0;
    let added = 0;
    let dropped = 0;
    let pending = 0;
    let aged = 0;
    let capped = 0;
    try {
      // A source not handed in at all (Claude Code's files turned off, or not
      // yet told) keeps nothing here.
      const ids = sources.map((x) => x.id);
      for (const row of this.db.all<{ src: string; session: string }>(`SELECT src, session FROM sessions WHERE src NOT IN (${ids.map(() => "?").join(", ") || "''"})`, ...ids)) {
        this.dropSession(row.src, row.session);
        dropped += 1;
      }
      const listed = sources.map((source) => ({ source, all: source.sessions(Number.isFinite(cutoff) ? { since: cutoff } : {}) }));
      const marks = (id: string): Map<string, { mark: string | null; cursor: string | null }> =>
        new Map(this.db.all<{ session: string; mark: string | null; cursor: string | null }>("SELECT session, mark, cursor FROM sessions WHERE src = ?", id).map((r) => [r.session, { mark: r.mark, cursor: r.cursor }]));
      const current = (had: { mark: string | null } | undefined, s: TranscriptSession): boolean => had !== undefined && s.mark !== undefined && had.mark === s.mark;
      // Which source answers each session: the first that holds it up to date
      // now; otherwise the first later one that holds it, while it catches up.
      const answeredBy = (upToDate: (i: number, session: string) => boolean): Map<string, number> => {
        const out = new Map<string, number>();
        listed.forEach(({ all }, i) => {
          for (const s of all) {
            const prior = out.get(s.session);
            if (prior === undefined || (!upToDate(prior, s.session) && upToDate(i, s.session))) out.set(s.session, i);
          }
        });
        return out;
      };
      const state = listed.map(({ source, all }) => {
        const known = marks(source.id);
        return { known, ok: new Set(all.filter((s) => current(known.get(s.session), s)).map((s) => s.session)) };
      });
      // A session's rows in every source but the one that answers it, kept
      // also in an earlier source still catching up, so nothing goes missing.
      const keep = (i: number, session: string, owner: Map<string, number>): boolean => {
        const o = owner.get(session);
        if (o === undefined) return false;
        if (o === i) return true;
        return o > i; // an earlier source still reading it keeps what it has
      };
      let owner = answeredBy((i, session) => state[i]!.ok.has(session));
      // 1. REMOVALS, whatever the clock.
      listed.forEach(({ source, all }, i) => {
        const byId = new Map(all.map((s) => [s.session, s]));
        for (const [session, had] of state[i]!.known) {
          const s = byId.get(session);
          const gone = s === undefined || !keep(i, session, owner);
          // A cursorless source reads a changed session again whole: its old rows go now.
          const changed = s !== undefined && source.readFrom === undefined && !current(had, s);
          if (gone || changed) {
            this.dropSession(source.id, session);
            if (gone) dropped += 1;
          }
        }
      });
      // 2. READS: cursorless sources first (cheap), then the rest, newest first.
      const order = listed.map((_, i) => i).sort((a, b) => Number(listed[a]!.source.readFrom !== undefined) - Number(listed[b]!.source.readFrom !== undefined) || a - b);
      const maxBytes = opts.maxBytes ?? TRANSCRIPT_MAX_BYTES;
      // Hysteresis: older sessions stop being read at 90% of the cap, and the
      // cap, once passed, trims to 80%, so a full index doesn't read and drop
      // the same sessions every refresh.
      const fullAt = maxBytes * 0.9;
      let full = this.liveBytes() > fullAt;
      for (const i of order) {
        const { source, all } = listed[i]!;
        const known = marks(source.id);
        for (const s of [...all].sort((a, b) => b.lastAt - a.lastAt)) {
          if (!keep(i, s.session, owner)) continue;
          const had = known.get(s.session);
          if (current(had, s)) continue;
          // AT THE CAP: a session not yet held and older than everything held is
          // not read (the cap would only drop it again), nor counted as waiting.
          // A newer one is read, and the cap drops the oldest instead.
          if (full && had === undefined && s.lastAt <= this.oldestHeld()) {
            capped += 1;
            continue;
          }
          if (clock() >= opts.deadline) {
            pending += 1;
            continue;
          }
          read += 1;
          const r = this.readSession(source, s, had?.cursor ?? null, had !== undefined, out);
          added += r.added;
          full = this.liveBytes() > fullAt;
          if (r.done) state[i]!.ok.add(s.session);
          else pending += 1;
        }
      }
      // 3. A session an earlier source brought up to date this run: the later rows go.
      owner = answeredBy((i, session) => state[i]!.ok.has(session));
      listed.forEach(({ source }, i) => {
        for (const session of marks(source.id).keys()) {
          const o = owner.get(session);
          if (o !== undefined && o < i && state[o]!.ok.has(session)) this.dropSession(source.id, session);
        }
      });
      // 4. WHAT THE OWNER DELETED, from every source, whatever the clock.
      this.applyExclusion(opts.excluded);
      aged = this.ageOut(cutoff);
      const trimmed = this.cap(opts.maxBytes ?? TRANSCRIPT_MAX_BYTES);
      return { read, added, dropped, pending, aged, capped, trimmed, ms: clock() - started, busy: false };
    } catch (err) {
      if (!isLocked(err)) throw err;
      return { read, added, dropped, pending: pending + 1, aged, capped, trimmed: 0, ms: clock() - started, busy: true };
    }
  }

  /** How many sessions `sources` hold that this index has not brought up to date. Reads only. */
  pending(sources: readonly TranscriptSource[], now: number, maxAgeMs?: number): number {
    let n = 0;
    const claimed = new Set<string>();
    for (const source of sources) {
      const known = new Map(this.db.all<{ session: string; mark: string | null }>("SELECT session, mark FROM sessions WHERE src = ?", source.id).map((r) => [r.session, r.mark]));
      for (const s of source.sessions(maxAgeMs === undefined ? {} : { since: now - maxAgeMs })) {
        if (claimed.has(s.session)) continue;
        claimed.add(s.session);
        const mark = known.get(s.session);
        if (mark === undefined || s.mark === undefined || mark !== s.mark) n += 1;
      }
    }
    return n;
  }

  /** Rows the owner deleted go: before the delete-all moment, and in each struck stretch. */
  private applyExclusion(ex: Exclusion | undefined): void {
    if (ex === undefined) return;
    this.db.transaction(() => {
      if (ex.before !== undefined) this.db.run("DELETE FROM turns WHERE at <= ?", ex.before);
      for (const w of ex.windows) {
        if (ex.before !== undefined && w.to <= ex.before) continue;
        this.db.run("DELETE FROM turns WHERE session = ? AND at > ? AND at <= ?", w.session, w.from, w.to);
      }
    });
  }

  /** The heads a source read, remembered in this file (`HeadCache`). */
  headCache(): HeadCache {
    return {
      get: (path) => {
        const r = this.db.get<{ ino: number; size: number; folder: string | null; first_at: number | null }>("SELECT ino, size, folder, first_at FROM heads WHERE path = ?", path);
        return r === undefined ? undefined : { ino: r.ino, size: r.size, folder: r.folder, firstAt: r.first_at };
      },
      set: (path, h) => {
        try {
          this.db.run("INSERT OR REPLACE INTO heads (path, ino, size, folder, first_at) VALUES (?, ?, ?, ?, ?)", path, h.ino, h.size, h.folder, h.firstAt);
        } catch {
          /* a busy file remembers nothing this time */
        }
      },
    };
  }

  private readSession(source: TranscriptSource, s: TranscriptSession, cursor: string | null, had: boolean, excluded: (session: string, at: number) => boolean = () => false): { added: number; done: boolean } {
    let added = 0;
    let done = true;
    this.db.transaction(() => {
      let turns: TranscriptTurn[];
      let next: string | null = null;
      if (source.readFrom !== undefined) {
        const r = source.readFrom(s.session, cursor, { maxBytes: TRANSCRIPT_SLICE_BYTES });
        if (r.restart) this.db.run("DELETE FROM turns WHERE src = ? AND session = ?", source.id, s.session);
        turns = r.turns;
        next = r.cursor;
        done = r.done;
      } else {
        // No cursor: the session is read again whole (a span-backed session is
        // small, and a struck span's words must go with it).
        if (had) this.db.run("DELETE FROM turns WHERE src = ? AND session = ?", source.id, s.session);
        turns = source.turns(s.session);
      }
      for (const t of turns) {
        if (excluded(s.session, t.at)) continue;
        const text = redactLogExtras(redactSecrets(t.text)).trim();
        if (text.length === 0) continue;
        this.db.run(
          "INSERT OR IGNORE INTO turns (src, session, seq, part, at, who, said, span_hash, key, cwd, text) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          source.id,
          s.session,
          t.seq,
          t.part ?? 0,
          t.at,
          t.who,
          t.who === "owner" ? (t.said ?? "unverified") : null,
          t.spanHash ?? null,
          t.key ?? null,
          t.cwd ?? null,
          text,
        );
        added += 1;
      }
      this.db.run(
        "INSERT OR REPLACE INTO sessions (src, session, folder, first_at, last_at, mark, cursor) VALUES (?, ?, ?, ?, ?, ?, ?)",
        source.id,
        s.session,
        s.folder,
        s.firstAt,
        s.lastAt,
        done ? (s.mark ?? null) : null,
        next,
      );
    });
    return { added, done };
  }

  private dropSession(src: string, session: string): void {
    this.db.transaction(() => {
      this.db.run("DELETE FROM turns WHERE src = ? AND session = ?", src, session);
      this.db.run("DELETE FROM sessions WHERE src = ? AND session = ?", src, session);
    });
  }

  /**
   * A session past the age limit goes whole, as its source would let it go
   * (Claude Code deletes a transcript file, not the turns in it): its last
   * turn older than `cutoff`. Returns the turns that went.
   */
  private ageOut(cutoff: number): number {
    if (!Number.isFinite(cutoff)) return 0;
    const old = this.db.all<{ src: string; session: string }>("SELECT src, session FROM sessions WHERE last_at < ?", cutoff);
    if (old.length === 0) return 0;
    let n = 0;
    for (const s of old) {
      n += this.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM turns WHERE src = ? AND session = ?", s.src, s.session)?.n ?? 0;
      this.dropSession(s.src, s.session);
    }
    return n;
  }

  /** The last moment of the oldest session held (0 with none). */
  private oldestHeld(): number {
    return this.db.get<{ n: number | null }>("SELECT MIN(last_at) AS n FROM sessions")?.n ?? 0;
  }

  /** The bytes the file's live pages hold. */
  liveBytes(): number {
    const pages = this.db.get<{ n: number }>("SELECT page_count AS n FROM pragma_page_count()")?.n ?? 0;
    const free = this.db.get<{ n: number }>("SELECT freelist_count AS n FROM pragma_freelist_count()")?.n ?? 0;
    const size = this.db.get<{ n: number }>("SELECT page_size AS n FROM pragma_page_size()")?.n ?? 4096;
    return (pages - free) * size;
  }

  /** Over the cap: the oldest sessions go, a tenth at a time, until it is under 80% of it. */
  private cap(maxBytes: number): number {
    if (this.liveBytes() <= maxBytes) return 0;
    let n = 0;
    for (let i = 0; i < 20 && this.liveBytes() > maxBytes * 0.8; i++) {
      const all = this.db.all<{ src: string; session: string }>("SELECT src, session FROM sessions ORDER BY last_at ASC");
      if (all.length === 0) return n;
      for (const s of all.slice(0, Math.max(1, Math.ceil(all.length / 10)))) {
        this.dropSession(s.src, s.session);
        n += 1;
      }
    }
    return n;
  }

  /** Every indexed session the fence allows, newest first; within `[since, until)` when given. */
  sessions(fence: IndexFence, window: { readonly since?: number; readonly until?: number } = {}): IndexedSession[] {
    const rows = this.db.all<{ src: string; session: string; folder: string | null; first_at: number; last_at: number; n: number }>(
      `SELECT s.src, s.session, s.folder, s.first_at, s.last_at, (SELECT COUNT(*) FROM turns t WHERE t.src = s.src AND t.session = s.session) AS n
         FROM sessions s WHERE s.last_at >= ? AND s.first_at < ? ORDER BY s.last_at DESC`,
      window.since ?? 0,
      window.until ?? Number.MAX_SAFE_INTEGER,
    );
    return rows
      .filter((r) => r.n > 0 && fence({ src: r.src, session: r.session, folder: r.folder }))
      .map((r) => ({ src: r.src, session: r.session, folder: r.folder, firstAt: r.first_at, lastAt: r.last_at, turns: r.n }));
  }

  /** The first turn of a session by `who`, for a listing's line. */
  firstWords(src: string, session: string, who: TranscriptWho, allowCwd?: (cwd: string) => boolean): string | null {
    const here = cwdTest(allowCwd);
    const owner = who === "owner" ? ` AND ${OWNER_SAID.replace(/t\./g, "")}` : "";
    for (const r of this.db.all<{ text: string; cwd: string | null }>(`SELECT text, cwd FROM turns WHERE src = ? AND session = ? AND who = ?${owner} ORDER BY seq, part LIMIT 50`, src, session, who)) {
      if (here(r.cwd)) return r.text;
    }
    return null;
  }

  /**
   * Ranked hits for `query`, at most `limit` past `offset`. Words are searched
   * as an OR of their terms (more matched words rank higher); text written as
   * FTS5 syntax is tried as written first. `from`/`to` are epoch ms, `[from, to)`.
   * The fence is applied to every hit. Never throws on a query: `[]`.
   */
  search(
    query: string,
    fence: IndexFence,
    opts: { readonly from?: number; readonly to?: number; readonly who?: TranscriptWho; readonly limit?: number; readonly offset?: number; readonly excluded?: Exclusion; readonly allowCwd?: (cwd: string) => boolean } = {},
  ): { hits: TranscriptHit[]; more: boolean } {
    const limit = Math.min(Math.max(1, opts.limit ?? TRANSCRIPT_HITS), TRANSCRIPT_HITS_MAX);
    const offset = Math.max(0, opts.offset ?? 0);
    const terms = searchTerms(query);
    const tries = looksLikeFts(query) ? [query, orQuery(terms)] : [orQuery(terms)];
    const out = excludedBy(opts.excluded);
    // THE FENCE IN THE QUERY (lane S review, blocking B): the sessions it allows
    // go into a temporary table the search joins, so a busier folder's better
    // matches can't crowd this folder's out of a capped fetch. The fence is
    // applied again to each row as a backstop.
    const allowed = this.db
      .all<{ src: string; session: string; folder: string | null }>("SELECT src, session, folder FROM sessions")
      .filter((r) => fence({ src: r.src, session: r.session, folder: r.folder }));
    this.db.exec("CREATE TEMP TABLE IF NOT EXISTS allowed (src TEXT NOT NULL, session TEXT NOT NULL, PRIMARY KEY (src, session))");
    this.db.transaction(() => {
      this.db.run("DELETE FROM temp.allowed");
      for (const a of allowed) this.db.run("INSERT OR IGNORE INTO temp.allowed (src, session) VALUES (?, ?)", a.src, a.session);
      blockCwds(this.db, opts.allowCwd);
    });
    const folderOf = new Map(allowed.map((a) => [`${a.src}\u0000${a.session}`, a.folder]));
    for (const q of tries) {
      if (q.trim().length === 0) continue;
      let rows: { src: string; session: string; seq: number; at: number; who: string; said: string | null; snip: string; text: string }[];
      try {
        rows = this.db.all(
          `SELECT t.src, t.session, t.seq, t.at, t.who, t.said, snippet(turns_fts, 0, '[', ']', '…', 24) AS snip, t.text
             FROM turns_fts JOIN turns t ON t.id = turns_fts.rowid
             JOIN temp.allowed a ON a.src = t.src AND a.session = t.session
            WHERE turns_fts MATCH ? AND t.at >= ? AND t.at < ?
              AND (t.cwd IS NULL OR t.cwd NOT IN (SELECT cwd FROM temp.blocked))${opts.who === undefined ? "" : ` AND t.who = ?${opts.who === "owner" ? ` AND ${OWNER_SAID}` : ""}`}
            ORDER BY rank LIMIT ?`,
          q,
          opts.from ?? 0,
          opts.to ?? Number.MAX_SAFE_INTEGER,
          ...(opts.who === undefined ? [] : [opts.who]),
          offset + limit + 1 + 50,
        );
      } catch {
        continue;
      }
      const kept = rows.filter((r) => folderOf.has(`${r.src}\u0000${r.session}`) && !out(r.session, r.at));
      // Written as FTS5 and found nothing: the words are tried as an OR next.
      if (kept.length === 0 && q !== tries[tries.length - 1]) continue;
      const page = kept.slice(offset, offset + limit);
      return {
        hits: page.map((r) => ({
          src: r.src,
          session: r.session,
          seq: r.seq,
          at: r.at,
          who: r.who === "me" ? "me" : "owner",
          ...(r.who === "me" ? {} : { said: saidOf(r.said) }),
          folder: folderOf.get(`${r.src}\u0000${r.session}`) ?? null,
          snippet: r.snip.replace(/\s+/g, " ").trim(),
          text: r.text,
        })),
        more: kept.length > offset + limit,
      };
    }
    return { hits: [], more: false };
  }

  /** The session with this id or unique prefix that the fence allows, or what went wrong. */
  findSession(idOrPrefix: string, fence: IndexFence): { found: IndexedSession } | { found: null; reason: "none" | "ambiguous" } {
    const like = idOrPrefix.replace(/[%_\\]/g, (c) => `\\${c}`);
    const rows = this.db.all<{ src: string; session: string; folder: string | null; first_at: number; last_at: number }>(
      "SELECT src, session, folder, first_at, last_at FROM sessions WHERE session = ? OR session LIKE ? ESCAPE '\\' LIMIT 20",
      idOrPrefix,
      `${like}%`,
    ).filter((r) => fence({ src: r.src, session: r.session, folder: r.folder }));
    const exact = rows.filter((r) => r.session === idOrPrefix);
    const pick = exact.length > 0 ? exact : rows;
    if (pick.length === 0) return { found: null, reason: "none" };
    if (new Set(pick.map((r) => r.session)).size > 1) return { found: null, reason: "ambiguous" };
    const r = pick[0]!;
    const n = this.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM turns WHERE src = ? AND session = ?", r.src, r.session)?.n ?? 0;
    return { found: { src: r.src, session: r.session, folder: r.folder, firstAt: r.first_at, lastAt: r.last_at, turns: n } };
  }

  /** A session's turns with `seq` in `[fromSeq, toSeq]`, at most `limit`, in order. */
  window(src: string, session: string, fromSeq: number, toSeq: number, limit = TRANSCRIPT_WINDOW_TURNS, excluded?: Exclusion, allowCwd?: (cwd: string) => boolean): TranscriptTurnRow[] {
    const out = excludedBy(excluded);
    const here = cwdTest(allowCwd);
    return this.db
      .all<{ src: string; session: string; seq: number; at: number; who: string; said: string | null; cwd: string | null; text: string }>(
        "SELECT src, session, seq, at, who, said, cwd, text FROM turns WHERE src = ? AND session = ? AND seq >= ? AND seq <= ? ORDER BY seq, part",
        src,
        session,
        fromSeq,
        toSeq,
      )
      .filter((r) => !out(r.session, r.at) && here(r.cwd))
      .slice(0, limit)
      .map((r) => ({ src: r.src, session: r.session, seq: r.seq, at: r.at, text: r.text, who: r.who === "me" ? "me" : "owner", ...(r.who === "me" ? {} : { said: saidOf(r.said) }) }));
  }

  /** Counts for doctor: sessions, turns, and the file's bytes. */
  stats(): { sessions: number; turns: number; bytes: number; bySource: Record<string, number> } {
    const sessions = this.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sessions")?.n ?? 0;
    const turns = this.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM turns")?.n ?? 0;
    const bySource: Record<string, number> = {};
    for (const r of this.db.all<{ src: string; n: number }>("SELECT src, COUNT(*) AS n FROM sessions GROUP BY src")) bySource[r.src] = r.n;
    let bytes = 0;
    try {
      bytes = statSync(this.db.path).size;
    } catch {
      bytes = this.liveBytes();
    }
    return { sessions, turns, bytes, bySource };
  }
}
