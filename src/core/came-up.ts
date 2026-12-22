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
import type { Store } from "./store/index.js";
import { headOf } from "./recall/standing.js";
import { UNRESOLVED_META_KEY } from "./mint.js";

/** Working defaults, held lightly. */
export const CAME_UP_TUNABLES = {
  /** Most items the ask names. */
  MAX: 3,
  /** A subject cues only when this many memories or fewer name it (and at least two). CAL. */
  SUBJECT_MAX: 60,
  /** Statuses that are still to happen or still waiting. */
  PENDING: ["planned", "proposed", "asked"] as readonly string[],
};

/** The open plans and proposals from earlier sessions that this session's subjects cue, best first. */
export function cameUpAgain(store: Store, session: string, opts: { exclude?: ReadonlySet<string>; max?: number } = {}): { id: string; title: string }[] {
  const T = CAME_UP_TUNABLES;
  const max = opts.max ?? T.MAX;
  if (session.length === 0 || !(max > 0)) return [];
  try {
    const mine = store.memoriesOfSession(session).map((m) => m.id);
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
    for (const s of subjects) {
      const ms = named.get(s) ?? store.memoriesNaming(s);
      named.set(s, ms);
      if (ms.length < 2 || ms.length > T.SUBJECT_MAX) continue;
      const idf = Math.log(Math.max(total, ms.length + 1) / ms.length);
      for (const m of ms) if (!own.has(m) && opts.exclude?.has(m) !== true) score.set(m, (score.get(m) ?? 0) + idf);
    }
    const out: { id: string; title: string; score: number; at: number }[] = [];
    for (const [id, sc] of score) {
      const row = store.row(id);
      if (row === undefined || row.type !== "memory" || row.archived !== 0 || row.superseded_by !== null) continue;
      if (row.origin_session === session) continue;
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
