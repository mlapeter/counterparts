/**
 * LT3-D: HOLD BACK WHAT KEEPS NOT HELPING — AN EXPERIMENT (2026-12-01, Mike:
 * "yes buld it as experiment"; brief `LT3-loud-tier-replay.md`, 05:39 section).
 *
 * The evidence: a memory with two or more earlier ratings, none of them 2-3,
 * was useful 8% of the time when shown again (n=675; the LT3 second read's
 * concern 10), against about 24% for footnotes overall. Habituation
 * (`habituation.ts`) covers only the ones rated 0 in two sessions; the larger
 * group rated 1 again and again is not covered.
 *
 * THE RULE. On an ambient (per-prompt) turn, a memory is ELIGIBLE when, in
 * the `recall.rated` rows:
 *
 *   - it was rated in the `footnotes` lane in at least `LT3D_MIN_SESSIONS`
 *     distinct sessions OTHER than this one inside the last
 *     `LT3D_WINDOW_DAYS` lived days (footnote ratings only: never `drewOn`,
 *     use credits, opens, or a loud, pointer, asked or opened rating, so
 *     nothing the hold changes can qualify a memory by itself);
 *   - no rating of it inside the last `LT3D_CLEAR_DAYS` lived days (what the
 *     store keeps), in ANY lane and any session, this one included, is 2 or
 *     3 (a later 2-3 clears it at once, the conservative direction);
 *   - the newest of those footnote ratings is less than `LT3D_HOLD_DAYS`
 *     lived days old: the hold LAPSES by itself, and the memory comes back.
 *
 * History is only what the store holds when the turn is built: rows written
 * later are never read, and a row dated after the turn's day is ignored.
 *
 * EXEMPT: an owner ruling or standing preference (`ownerPreference` below),
 * never held. Mike, 12-01 05:42: losing those would be a downside.
 *
 * WHAT A HOLD DOES (the gate, `gate.ts`): in the session arm "new" an eligible
 * memory the quiet tier would have taken is turned away as `held` (its slot
 * goes to the next quiet candidate); in "old" it is shown as today. Both arms
 * LOG the pick (`RecallDecision.lt3d.held`), so the control arm's ratings say
 * what the hold would have cost. The loud tier is not touched; deliberate
 * `recall` (MCP) never reaches this path.
 *
 * WHERE IT IS ON: only on a store whose host configuration says
 * `"sessionArms": true` (Mike's), only while the arm `lt3d-demote` is live in
 * `arms.ts#ARMS`, and only with `LT3D_HOLD` on. A turn with no arm for it runs
 * today's path and writes nothing new — unlike OQ4, where no arm means "new".
 *
 * THE NOTE: like habituation's, the rows are the truth and a box-3 note
 * (`LT3D_NOTE_KEY`) is a derived cache: the window's rows reduced to the ids
 * each rated 0-1 in the footnotes lane and the ids it rated 2-3, and the
 * newest row's `seq` it was built through. A note that is stale or missing is
 * rebuilt from the rows on the spot. The prompt path writes the rebuilt note
 * (a store with no arm never reaches it, so never has one), and
 * `Counterpart#rateShown` refreshes a note that exists.
 *
 * Never throws: an unreadable note or row reads as nothing held.
 */
import type { Store } from "../store/index.js";
import { HABITUATION_ROWS_MAX, RATED_EVENT_NAME } from "./habituation.js";
import type { RecallTunables } from "./tunables.js";

/** The arm's name in `arms.ts#ARMS` and on the decision rows. Never renamed while live. */
export const LT3D_ARM = "lt3d-demote";

/** The box-3 note's key. */
export const LT3D_NOTE_KEY = "lt3d-hold";

/** The one rating lane eligibility counts. */
export const LT3D_LANE = "footnotes";

/** The lowest score that clears (and so never qualifies) a memory: "useful background". */
export const LT3D_CLEAR_SCORE = 2;

/** One rating row, reduced to what the hold reads. */
export interface HoldRow {
  readonly seq: number;
  readonly day: number;
  readonly session: string;
  /** Ids this row rated 0 or 1 in the footnotes lane. */
  readonly quiet: readonly string[];
  /** Ids this row rated 2 or 3, any lane. */
  readonly useful: readonly string[];
}

interface Note {
  readonly through: number;
  readonly rows: readonly HoldRow[];
}

/**
 * AN OWNER RULING OR STANDING PREFERENCE — the exemption, in one place (LT3-P
 * will read the same definition). The store has no ruling or preference
 * marker (no kind, meta key or flag; `protected` is 0 on every memory the hold
 * would reach), so the nearest fields stand in, erring toward exempting:
 *
 *   - `said_by` is `owner` (v12: the owner said it), whatever it is about; or
 *   - `about` is `owner` or `us` (v9: about Mike, or about how we work),
 *     whoever said it — an older preference may predate `said_by`; or
 *   - a tag reads as a ruling or preference (`PREFERENCE_TAG`).
 *
 * What it misses: a ruling the counterpart wrote down as its own work note
 * (`said_by` self, `about` work, no such tag) — no field says what it is.
 *
 * On the 12-01 store copy this exempts every "Mike: …" preference sampled
 * (the no-quote-blocks one is `said_by` owner, `about` us). What it leaves
 * eligible is mostly the counterpart's own work notes and chapters.
 */
export function ownerPreference(
  row: { readonly said_by?: string | null; readonly about?: string | null } | undefined,
  tags: readonly string[] = [],
): boolean {
  if (tags.some((t) => PREFERENCE_TAG.test(t))) return true;
  if (row === undefined) return false;
  return row.said_by === "owner" || row.about === "owner" || row.about === "us";
}

/**
 * A free-text tag that says the memory is a ruling, a preference or how we
 * work (`memory_tags`, the writer's own words: "feedback", "rulings", "mike
 * ruling", "standing preferences", "how we work", "style guide", …). Not a
 * marker anyone keeps on purpose, so it only ever ADDS exemptions. "rules"
 * alone is left out: on the 12-01 copy it named a subreddit's rule and a
 * benchmark's, not Mike's.
 */
export const PREFERENCE_TAG = /\b(feedback|rulings?|preferences?|standing|how (we|i|mike) works?|how-i-work|style guide|house rules)\b/i;

/** The rating rows inside the window ending on `day`, reduced, oldest first. */
export function holdRows(store: Pick<Store, "eventLog">, day: number, t: RecallTunables): Note {
  const since = day - Math.max(t.LT3D_WINDOW_DAYS, t.LT3D_CLEAR_DAYS) + 1;
  const rows: HoldRow[] = [];
  let through = 0;
  for (const row of store.eventLog({ name: RATED_EVENT_NAME, sinceDay: since, order: "desc", limit: HABITUATION_ROWS_MAX }).reverse()) {
    through = Math.max(through, row.seq);
    let p: unknown;
    try {
      p = JSON.parse(row.payload ?? "null");
    } catch {
      continue;
    }
    if (p === null || typeof p !== "object") continue;
    const o = p as { session?: unknown; ratings?: unknown };
    const session = typeof o.session === "string" ? o.session : row.ref ?? "";
    if (!Array.isArray(o.ratings)) continue;
    const quiet: string[] = [];
    const useful: string[] = [];
    for (const r of o.ratings) {
      if (r === null || typeof r !== "object") continue;
      const { id, score, lane } = r as { id?: unknown; score?: unknown; lane?: unknown };
      if (typeof id !== "string" || typeof score !== "number") continue;
      if (score >= LT3D_CLEAR_SCORE) useful.push(id);
      else if (lane === LT3D_LANE) quiet.push(id);
    }
    if (quiet.length > 0 || useful.length > 0) rows.push({ seq: row.seq, day: row.day, session, quiet, useful });
  }
  return { through, rows };
}

/**
 * Who is eligible for the hold on `day`, for a turn of `session`: pure. The
 * rows of `session` itself never count toward the sessions (a session can
 * rate mid-way), but its 2-3 ratings still clear.
 */
export function heldFrom(rows: readonly HoldRow[], day: number, session: string, t: RecallTunables): Set<string> {
  const since = day - t.LT3D_WINDOW_DAYS + 1;
  const clearSince = day - t.LT3D_CLEAR_DAYS + 1;
  const sessions = new Map<string, Set<string>>();
  const newest = new Map<string, number>();
  const cleared = new Set<string>();
  for (const r of rows) {
    if (r.day > day) continue;
    if (r.day >= clearSince) for (const id of r.useful) cleared.add(id);
    if (r.day < since || r.session === session) continue;
    for (const id of r.quiet) {
      const s = sessions.get(id) ?? new Set<string>();
      s.add(r.session);
      sessions.set(id, s);
      newest.set(id, Math.max(newest.get(id) ?? r.day, r.day));
    }
  }
  const out = new Set<string>();
  for (const [id, s] of sessions) {
    if (cleared.has(id) || s.size < t.LT3D_MIN_SESSIONS) continue;
    if (day - (newest.get(id) ?? day) >= t.LT3D_HOLD_DAYS) continue;
    out.add(id);
  }
  return out;
}

/** The newest rating row's `seq`, or 0. */
function newestSeq(store: Pick<Store, "eventLog">): number {
  return store.eventLog({ name: RATED_EVENT_NAME, order: "desc", limit: 1 })[0]?.seq ?? 0;
}

function readNote(store: Pick<Store, "cacheNote">): Note | null {
  const raw = store.cacheNote(LT3D_NOTE_KEY);
  if (raw === null) return null;
  try {
    const n = JSON.parse(raw) as Partial<Note>;
    if (typeof n.through !== "number" || !Array.isArray(n.rows)) return null;
    return { through: n.through, rows: n.rows };
  } catch {
    return null;
  }
}

/**
 * THE PROMPT PATH'S READ: who is eligible on `day` for a turn of `session`.
 * The note when current, else the rows (and the rebuilt note is written, so
 * the next turn reads it). Never throws.
 */
export function heldIds(store: Pick<Store, "eventLog" | "cacheNote" | "setCacheNote">, day: number, session: string, t: RecallTunables): Set<string> {
  try {
    const note = readNote(store);
    let current: Note;
    if (note !== null && note.through === newestSeq(store)) current = note;
    else {
      current = holdRows(store, day, t);
      try {
        store.setCacheNote(LT3D_NOTE_KEY, JSON.stringify(current));
      } catch {
        /* an observer's store, a busy cache: read the rows again next turn */
      }
    }
    return heldFrom(current.rows, day, session, t);
  } catch {
    return new Set();
  }
}

/**
 * After a rating row lands: rebuild the note, only when one exists (a store
 * that never ran the arm has none, and pays nothing). Never throws.
 */
export function refreshHold(store: Pick<Store, "eventLog" | "cacheNote" | "setCacheNote">, day: number, t: RecallTunables): void {
  try {
    if (store.cacheNote(LT3D_NOTE_KEY) === null) return;
    store.setCacheNote(LT3D_NOTE_KEY, JSON.stringify(holdRows(store, day, t)));
  } catch {
    /* the prompt path rebuilds from the rows */
  }
}
