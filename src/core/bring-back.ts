/**
 * A FORGOTTEN MEMORY, USED AGAIN, COMES BACK (2027-01-02, decided by the
 * coordinator, lightly held; it reverses the line of 2026-12-16 that a memory
 * which only faded still counts as already kept).
 *
 * Forgetting here means nobody needed it. Somebody saying it again is the
 * plainest sign that somebody does, and no search reaches a pruned row, so
 * "duplicate" told the writer a memory was there that could not be found.
 *
 * THIS IS NOT AN UNARCHIVE. `Store` has none and must not grow one
 * (`store/CONTRACT.md` §5 G2): a correction, a replacement, a merge and a
 * removal each archive for a reason that new use does not undo. This step
 * opens for the reasons in `FORGOTTEN_REASONS` alone, and only for a caller
 * with a new use in hand: today the same words in an awake write
 * (`counterpart-deposit.ts`); a use on another computer is the same step.
 *
 * THE OLD ROW, not a new one: its history, links and dates are about this
 * memory, and another computer's use names it by this id.
 */
import { FORGOTTEN_REASONS, HEAD_MAX_STEPS, SAME_SAID_SOURCES, labelHead, newestOver } from "./recall/standing.js";
import type { LabelHead } from "./recall/standing.js";
import type { ReadOnlyStore, Store } from "./store/index.js";
import { localDate } from "./time.js";
import type { Salience } from "./types.js";

/** One row per return, kept at any age: ids, a day and who, never text. */
export const BROUGHT_BACK_EVENT = "memory.brought-back";
/** `sleep/prune.ts`' event, by name (physics' `PruneRecord.event`). */
const LET_GO_EVENT = "memory.pruned";

export type NotBroughtBack =
  | "observer"
  | "unknown"
  /** Deleted, or held for deletion: asked before anything else. */
  | "deleted"
  /** In recall already. */
  | "live"
  /** Archived, and not because it was forgotten. */
  | "not-forgotten"
  /** A newer memory was put in its place. */
  | "replaced"
  /** A card, a belief, a handoff: each has its own way back (a card is born again, `schemas/` NOTES §6). */
  | "not-a-memory";

/** Why this memory may not be brought back, or null when it may. Reads only. */
export function whyNotBroughtBack(store: Store, id: string): NotBroughtBack | null {
  if (store.observer) return "observer";
  if (store.deniedIds().includes(id)) return "deleted";
  const row = store.row(id);
  if (row === undefined) return "unknown";
  if (row.type !== "memory") return "not-a-memory";
  if (row.superseded_by !== null) return "replaced";
  if (row.archived === 0) return "live";
  if (!FORGOTTEN_REASONS.has(row.archived_reason ?? "")) return "not-forgotten";
  // Even when that newer one was forgotten or deleted since: this one was out of date by then.
  return inItsPlace(store, id) === null ? null : "replaced";
}

/** What holds in a memory's place. `same`: it only says the same again (a fold, a merge, a retelling), and nothing changed. */
export type InItsPlace = LabelHead & { readonly same?: true };

/**
 * WHAT TOOK THIS MEMORY'S PLACE, for its words said again: `labelHead`, and on through two things a label stops at.
 *   - Folds and copies: folded into F, and F changed to N, it was replaced by N, whether F is still there or not.
 *   - One let go and now held for deletion: said as `held`, or this one would read as standing until that delete is done.
 * Null when it stands. One that is live with no label reads as current already, whatever became of its fold.
 * Each memory is followed once, `HEAD_MAX_STEPS` at most.
 */
export function inItsPlace(store: Store, id: string, seen: Set<string> = new Set()): InItsPlace | null {
  const own = labelHead(store, id);
  let at = id;
  for (; seen.size < HEAD_MAX_STEPS && !seen.has(at); ) {
    seen.add(at);
    const p = newestOver(store, at);
    if (p === undefined || p.holds === null || !SAME_SAID_SOURCES.has(p.source) || seen.has(p.holds)) break;
    at = p.holds;
  }
  if (at !== id && own === null && store.row(id)?.archived === 0) return null;
  const newer = at === id ? own : labelHead(store, at);
  if (newer === null) {
    const over = newestOver(store, at);
    if (over !== undefined && over.holds !== null && !SAME_SAID_SOURCES.has(over.source) && store.deniedIds().includes(over.holds)) return { id: over.holds, faded: false, folded: false, held: true };
    return own === null ? null : { ...own, same: true };
  }
  // Let go: a fold or a copy of it may have been changed in turn, or may still hold.
  const after = newer.faded && !seen.has(newer.id) ? inItsPlace(store, newer.id, seen) : null;
  if (after === null) return newer;
  const { same: _same, ...holds } = after;
  void _same;
  return holds;
}

/** The higher of the two, dimension by dimension: words said again are never weaker than the same words said for the first time. */
export function higherSalience(had: Salience, said: Partial<Salience> | undefined): Salience {
  const more = (a: number | null | undefined, b: number | null | undefined): number | null => (a == null ? (b ?? null) : b == null ? a : Math.max(a, b));
  return {
    novelty: more(had.novelty, said?.novelty),
    relevance: more(had.relevance, said?.relevance) ?? 0,
    emotional: more(had.emotional, said?.emotional) ?? 0,
    predictive: more(had.predictive, said?.predictive) ?? 0,
    claimed: more(had.claimed, said?.claimed),
  };
}

/** The calendar day a forgotten memory was last let go, off its event; null when none says. Never throws. */
export function letGoOn(store: ReadOnlyStore, id: string): string | null {
  return lastDay(store, LET_GO_EVENT, id);
}

/** The calendar day a memory was last brought back by being said again; null for one that never was. Never throws. */
export function saidAgainOn(store: ReadOnlyStore, id: string): string | null {
  return lastDay(store, BROUGHT_BACK_EVENT, id);
}

function lastDay(store: ReadOnlyStore, name: string, ref: string): string | null {
  try {
    const at = store.eventLog({ name, ref, order: "desc", limit: 1 })[0]?.at;
    return at === undefined ? null : localDate(at, store.zone());
  } catch {
    return null;
  }
}

/**
 * Bring one forgotten memory back into recall, as strong as one written today:
 * its curve starts again from this lived day, with no settle's cut left on it.
 * `uses`, returns, links, feelings and dates are its own and stay. No use is
 * credited: as on a birth day, saying it is not yet using it.
 *
 * The row turns live LAST, so a stop part-way leaves it forgotten and the next
 * use brings it back whole.
 */
export function bringBackForgotten(
  store: Store,
  id: string,
  by: { readonly via: string; readonly session?: string | null },
): { readonly ok: true; readonly letGoOn: string | null } | { readonly ok: false; readonly why: NotBroughtBack } {
  const why = whyNotBroughtBack(store, id);
  if (why !== null) return { ok: false, why };
  const reason = store.row(id)?.archived_reason ?? "";
  const went = letGoOn(store, id);
  const day = store.livedDay();
  store.updatePhysics(id, { lastUsedDay: day, fade: 1 });
  store.appendEvent({
    name: BROUGHT_BACK_EVENT,
    day,
    ref: id,
    dedupKey: `${BROUGHT_BACK_EVENT}:${id}:${String(day)}`,
    payload: { via: by.via, session: by.session ?? null, reason, letGoOn: went },
  });
  // Another process may have brought it back since the look above: it is back either way.
  if (!store.restoreSuperseded(id, reason) && store.row(id)?.archived !== 0) return { ok: false, why: "not-forgotten" };
  return { ok: true, letGoOn: went };
}
