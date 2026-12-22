/**
 * CAME UP AGAIN (2026-12-21, the story bench's reversals; ROADMAP's design B) —
 * prospective memory's cue, at the write-up ask. A person checks a plan when
 * something about it shows up: hearing a name brings back what was pending
 * with that person. Here: the open plans and proposals from EARLIER sessions
 * (status planned, proposed or asked, or an open item) that share a person,
 * place or thing with what this session wrote, so the writer is asked whether
 * any of them changed or got settled. A plan called off in one line of a busy
 * day is the change a session most often never writes (both bench runs).
 *
 * Small on purpose: at most `CAME_UP_MAX` items, a subject only when it is
 * named by few memories (`CAME_UP_SUBJECT_MAX`, so "the owner" or a project
 * every memory names cues nothing), ranked by how rare the shared subjects
 * are, then newest. Reads only; never throws (none on any error).
 */
import type { MemoryRow, Store } from "./store/index.js";
import { headOf } from "./recall/standing.js";
import { UNRESOLVED_META_KEY } from "./mint.js";

/** Working defaults, held lightly. */
export const CAME_UP_TUNABLES = {
  /**
   * The switch, OFF for now (ROADMAP's review of #1074, 2026-12-21): on a
   * replay it fired on 52 of 60 real sessions, mostly through generic
   * subjects, and the bench's gate 2 stayed 0/8. Off: no Stop line, no
   * `changesHint`. Turning it on is a CHECK-AFTER row. Read at use.
   */
  ON: false as boolean,
  /** Most items the ask names. */
  MAX: 3,
  /** A subject cues only when this many memories or fewer name it (and at least two). CAL. */
  SUBJECT_MAX: 60,
  /** …and no more than this share of the store's memories (a very common subject cues nothing), never under `SUBJECT_MIN_CAP`. CAL. */
  SUBJECT_MAX_SHARE: 0.05,
  SUBJECT_MIN_CAP: 10,
  /** A candidate must share at least this many such rare subjects with what cued it. CAL. */
  MIN_SHARED: 2,
  /** Statuses that are still to happen or still waiting. */
  PENDING: ["planned", "proposed", "asked"] as readonly string[],
};

/** The open plans and proposals from earlier sessions that this session's subjects cue, best first. */
export function cameUpAgain(
  store: Store,
  session: string,
  opts: {
    exclude?: ReadonlySet<string>;
    max?: number;
    from?: readonly string[];
    /**
     * The folder setting's fence (`dream/slices.ts#memoryClosedTo`, as
     * `close-hint.ts` takes it): true for a memory whose folder is off,
     * paused or observer, or whose folder may not export here. Its title never
     * reaches this result. Absent: a host with no folder setting.
     */
    closed?: (row: MemoryRow) => boolean;
  } = {},
): { id: string; title: string }[] {
  const T = CAME_UP_TUNABLES;
  const max = opts.max ?? T.MAX;
  if (!T.ON || session.length === 0 || !(max > 0)) return [];
  try {
    // `from`: the memories whose subjects cue (a write's own, at `remember`); else all this session wrote.
    const mine = opts.from !== undefined ? [...opts.from] : store.memoriesOfSession(session).map((m) => m.id);
    if (mine.length === 0) return [];
    const own = new Set(mine);
    const named = new Map<string, string[]>();
    const subjects = new Set<string>();
    for (const id of mine) for (const s of store.subjectsOf(id)) subjects.add(s);
    let total = 0;
    try {
      total = store.countMemories({ type: "memory" });
    } catch {
      total = 0;
    }
    const score = new Map<string, number>();
    const shared = new Map<string, number>();
    const cap = Math.min(T.SUBJECT_MAX, Math.max(T.SUBJECT_MIN_CAP, Math.floor(T.SUBJECT_MAX_SHARE * total)));
    for (const s of subjects) {
      // The owner (and me) are named everywhere: sharing them says nothing.
      const card = store.row(s);
      if (card === undefined || card.kind === "self" || card.subject_kind === "self") continue;
      const ms = named.get(s) ?? store.memoriesNaming(s);
      named.set(s, ms);
      if (ms.length < 2 || ms.length > cap) continue;
      const idf = Math.log(Math.max(total, ms.length + 1) / ms.length);
      for (const m of ms) {
        if (own.has(m) || opts.exclude?.has(m) === true) continue;
        score.set(m, (score.get(m) ?? 0) + idf);
        shared.set(m, (shared.get(m) ?? 0) + 1);
      }
    }
    const out: { id: string; title: string; score: number; at: number }[] = [];
    for (const [id, sc] of score) {
      if ((shared.get(id) ?? 0) < T.MIN_SHARED) continue;
      const row = store.row(id);
      if (row === undefined || row.type !== "memory" || row.archived !== 0 || row.superseded_by !== null) continue;
      if (row.origin_session === session) continue;
      if (opts.closed !== undefined && opts.closed(row)) continue;
      const pendingStatus = row.status !== null && T.PENDING.includes(row.status);
      let open = false;
      if (!pendingStatus) {
        try {
          open = store.readProse(id).meta[UNRESOLVED_META_KEY] === true;
        } catch {
          open = false;
        }
      }
      if (!pendingStatus && !open) continue;
      if (headOf(store, id) !== null) continue;
      const title = (row.title ?? "").trim() || (row.body.split("\n").find((l) => l.trim().length > 0) ?? "").trim();
      out.push({ id, title, score: sc, at: row.created_at ?? 0 });
    }
    return out
      .sort((a, b) => b.score - a.score || b.at - a.at || (a.id < b.id ? -1 : 1))
      .slice(0, max)
      .map(({ id, title }) => ({ id, title }));
  } catch {
    return [];
  }
}

/** A write this long holds several things (a day's digest); its answer asks for a change in it to be its own memory. CAL. */
export const CHANGES_HINT_CHARS = 400;

/**
 * THE ANSWER TO A LONG WRITE (2026-12-21, the story bench): a day's digest is
 * where a one-line change gets buried (both bench re-lives put "decided
 * against" inside one, or nowhere). Said in the answer, not the tool's words,
 * so it costs nothing on a turn that writes nothing long; with the earlier
 * open plans its subjects cue (`cameUpAgain`, at most two).
 */
export function changesHint(
  store: Store,
  session: string,
  id: string,
  text: string,
  updatesSent: boolean,
  closed?: (row: MemoryRow) => boolean,
): { changesHint: string; cued?: { id: string; title: string }[] } | null {
  if (!CAME_UP_TUNABLES.ON || updatesSent || text.length < CHANGES_HINT_CHARS) return null;
  const cued = cameUpAgain(store, session.length === 0 ? "-" : session, { from: [id], max: 2, exclude: new Set([id]), ...(closed === undefined ? {} : { closed }) });
  const words =
    "This holds several things. If one of them changes something you knew before (a plan called off, news taken back, a problem fixed), write that change as its own memory too, with updates: the earlier one's id" +
    (cued.length > 0 ? " — perhaps one of these, from before and still open." : " if you know it.");
  return { changesHint: words, ...(cued.length > 0 ? { cued } : {}) };
}
