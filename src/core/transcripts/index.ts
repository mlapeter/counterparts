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
}

/** Which sessions: any turn in `[since, until)`, UTC ms; either end open when absent. */
export interface TranscriptWindow {
  readonly since?: number;
  readonly until?: number;
}

/** Which turns of one session: after `afterSeq` (the index's resume point), in `[since, until)`, at most `limit`. */
export interface TurnRead extends TranscriptWindow {
  readonly afterSeq?: number;
  readonly limit?: number;
}

export interface TranscriptSource {
  readonly id: TranscriptSourceId;
  /** The sessions with a turn in the window, oldest first by `firstAt`, then by id. */
  sessions(window?: TranscriptWindow): TranscriptSession[];
  /** One session's turns in `seq` order; [] for a session it doesn't hold. */
  turns(session: string, read?: TurnRead): TranscriptTurn[];
}

/** A source that holds nothing: what a store with no source configured reads. */
export const NO_TRANSCRIPTS: TranscriptSource = {
  id: "none",
  sessions: () => [],
  turns: () => [],
};

const inWindow = (at: number, w: TranscriptWindow | undefined): boolean => (w?.since === undefined || at >= w.since) && (w?.until === undefined || at < w.until);

/**
 * A source over turns held in memory, for tests and fixtures. `folders` names
 * each session's folder (absent: null). Turns are copied, ordered by `seq`; a
 * turn whose `src` differs from `id` keeps its own. Pure.
 */
export function memoryTranscripts(id: TranscriptSourceId, turns: readonly Omit<TranscriptTurn, "src">[], folders: Readonly<Record<string, string | null>> = {}): TranscriptSource {
  const bySession = new Map<string, TranscriptTurn[]>();
  for (const t of turns) {
    const list = bySession.get(t.session) ?? [];
    list.push({ ...t, src: id });
    bySession.set(t.session, list);
  }
  for (const list of bySession.values()) list.sort((a, b) => a.seq - b.seq);
  return {
    id,
    sessions(window) {
      const out: TranscriptSession[] = [];
      for (const [session, list] of bySession) {
        if (!list.some((t) => inWindow(t.at, window))) continue;
        const ats = list.map((t) => t.at);
        out.push({ session, src: id, folder: folders[session] ?? null, firstAt: Math.min(...ats), lastAt: Math.max(...ats), turns: list.length });
      }
      return out.sort((a, b) => a.firstAt - b.firstAt || (a.session < b.session ? -1 : a.session > b.session ? 1 : 0));
    },
    turns(session, read) {
      const list = bySession.get(session) ?? [];
      const after = read?.afterSeq;
      const picked = list.filter((t) => (after === undefined || t.seq > after) && inWindow(t.at, read));
      return read?.limit === undefined ? picked : picked.slice(0, Math.max(0, read.limit));
    },
  };
}

/**
 * THE BOUNDARY, FOR EVERY SOURCE (P8 §1): a session whose folder `allow`
 * refuses is neither listed nor read. The caller's `allow` says no for a
 * folder whose setting is off, paused or observer, one whose sessions run in
 * observer stance, and one this store has never captured a session in; this
 * module knows none of those, only the answer. A session with no folder is
 * asked as null.
 */
export function fenced(source: TranscriptSource, allow: (folder: string | null) => boolean): TranscriptSource {
  const folderOf = (session: string): string | null | undefined => source.sessions().find((s) => s.session === session)?.folder;
  return {
    id: source.id,
    sessions: (window) => source.sessions(window).filter((s) => allow(s.folder)),
    turns(session, read) {
      const folder = folderOf(session);
      if (folder === undefined || !allow(folder)) return [];
      return source.turns(session, read);
    },
  };
}
