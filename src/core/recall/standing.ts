/**
 * A MEMORY'S STANDING, as recall shows it (2026-09-29, contradictions) — the
 * label that says, before the words are read, that a memory is not simply
 * current: it was true once and has changed, it was corrected, it disagrees
 * with another, or it is in an unsettled pair and may be out of date. And, by
 * id only, that it was replaced.
 *
 * Read off the pair rows (`contradictions`, schema v10) and the row's own
 * forwarding address; ids only, so the label names where to look rather than
 * repeating anyone's words. A LABEL, never a filter: nothing about what is
 * recallable, ranked or gated moves here — the same rule as `FRAMING.journal`.
 * (Since 2026-10-11, Group 2, ambient recall hides a settled-over memory
 * behind its head: `recall/index.ts#headsWin` and the gate, reading `headOf`
 * below. The label is what it carries wherever it still shows.)
 * (Since 2026-10-24, E3, the older of an unsettled pair COMPETES with the
 * newer when both are a turn's candidates: `unsettledCompetition` below hands
 * the gate a weight on its activation. A weight, never a filter: it still
 * shows, with this label, whenever it clears its bar, and alone it is
 * untouched.)
 *
 *   | the pair                       | this memory is… | shown as                                   |
 *   |----------------------------------|-----------------|--------------------------------------------|
 *   | settled `changed`                | over            | `Earlier (now [head]):` in front (headOf)  |
 *   |   …its replacement forgotten     | over            | `Earlier (its replacement [id] has faded):` |
 *   |   …its replacement erased        | over            | `Earlier (its replacement was erased):`     |
 *   |                                  | holds           | `(earlier: [over])` after                  |
 *   | settled `corrected`              | over (by id)    | `Corrected by [holds]:` in front           |
 *   |   …the correction erased         | over (by id)    | `Corrected (the correction was erased):`   |
 *   |                                  | holds           | `(corrects [over])` after                  |
 *   | settled `open`                   | either          | `(disagrees with [other])` after           |
 *   | unsettled, both standing         | the OLDER       | `Unsettled — may be out of date, see [b]:` |
 *   | (by id) superseded row           | —               | `Replaced by [successor]:` in front        |
 *
 * A pair closed through another (`via`) and a withdrawn one say nothing: the
 * pair that closed it speaks for it.
 */
import { cosine } from "../physics/index.js";
import type { ContradictionRow, MemoryRow, Store } from "../store/index.js";
import { sharingAsks } from "../said-line.js";
import type { SaidSource } from "../said-line.js";
import { FOLD_SOURCE } from "../types.js";

/** At most this many pointers of one kind on one memory. */
export const STANDING_MAX_POINTERS = 2;

export interface Standing {
  /** Words in front of the memory's text (a qualifier is read before the claim). Empty when none. */
  readonly prefix: string;
  /** A pointer after it. Empty when none. */
  readonly suffix: string;
  /** Both, as one plain sentence, for a result that carries it as a field. */
  readonly note: string;
}

type StandingStore = Pick<Store, "row" | "contradictionsOf"> & Partial<Pick<Store, "deniedIds" | "contradictionSettles">>;

function live(store: StandingStore, id: string): boolean {
  const r = store.row(id);
  return r !== undefined && r.archived === 0 && r.superseded_by === null && !(r.body === "" && r.content_hash === "");
}

function ids(list: readonly string[]): string {
  return list.slice(0, STANDING_MAX_POINTERS).map((x) => `[${x}]`).join(", ");
}

/** `id` is the OLDER of a standing unsettled pair (`Unsettled — may be out of date`). */
function unsettledIn(store: StandingStore, id: string, pairs: readonly ContradictionRow[]): boolean {
  return pairs.some((p) => p.via === null && p.state === "unsettled" && p.a === id && live(store, p.a) && live(store, p.b));
}

/**
 * THE ONES AMONG `ids` THAT A LANE WOULD SHOW AS "Unsettled — may be out of
 * date" (2026-10-18, the wake-polish builder): one read of their pairs, for a
 * ranking that puts them after the rest ("Still open", `self/identity.ts`).
 * The same rule `standingOf` labels by. Empty when none, or unreadable.
 */
export function unsettledAmong(store: StandingStore, ids: readonly string[]): Set<string> {
  const out = new Set<string>();
  if (ids.length === 0) return out;
  try {
    const all = store.contradictionsOf(ids);
    for (const id of ids) {
      if (unsettledIn(store, id, all.get(id) ?? [])) out.add(id);
    }
  } catch {
    return new Set();
  }
  return out;
}

/** What the newer of an unsettled pair does to the older in one turn (`unsettledCompetition`). */
export interface Competition {
  /** The newer, the one it competes with. */
  readonly with: string;
  /** Its activation counts at this share in the gate: `1 − k · sim · fresh`, in (0, 1). */
  readonly factor: number;
  /** The pair's closeness above the floor, 0..1. */
  readonly sim: number;
  /** How recent the newer is, 0..1. */
  readonly fresh: number;
}

/** The knobs `unsettledCompetition` reads (`RecallTunables`' `UNSETTLED_COMPETE_*`). */
export interface CompetitionTuning {
  readonly k: number;
  readonly simFloor: number;
  readonly windowDays: number;
}

type CompetitionStore = Pick<Store, "row" | "contradictionsOf" | "vectorOf">;

/**
 * THE UNSETTLED PAIRS THAT COMPETE THIS TURN (2026-10-24, E3: retroactive
 * interference). Of `candidates`, the ones the turn's words or meaning
 * reached (`cue + semantic > 0`, not a link-only pointer): each that is the
 * OLDER of a standing unsettled pair — the rule the label uses
 * (`unsettledIn`), so what competes is exactly what reads "Unsettled — may be
 * out of date" — whose NEWER is reached too, mapped to the weight its
 * activation counts at: `1 − k · sim · fresh`. `sim`: the two stored vectors'
 * cosine above `simFloor`, over what is left to 1; `fresh`: 1 − the newer's
 * age in lived days over `windowDays`. An older in several such pairs takes
 * the strongest press (the smallest factor), never the product. Nothing
 * pressing (no vectors, an old pair, a factor of 1) is left out. One read of
 * the pairs, two vectors per pair; never throws (a store that will not answer
 * competes nothing).
 */
export function unsettledCompetition(
  store: CompetitionStore,
  candidates: readonly { readonly id: string; readonly cue: number; readonly semantic: number; readonly linkOnly?: true }[],
  day: number,
  tune: CompetitionTuning,
): Map<string, Competition> {
  const out = new Map<string, Competition>();
  const reached = new Set(candidates.filter((c) => c.linkOnly !== true && c.cue + c.semantic > 0).map((c) => c.id));
  if (reached.size < 2 || !(tune.k > 0)) return out;
  try {
    const all = store.contradictionsOf([...reached]);
    const vectors = new Map<string, number[] | null>();
    const vec = (id: string): number[] | null => {
      if (!vectors.has(id)) vectors.set(id, store.vectorOf(id));
      return vectors.get(id) ?? null;
    };
    const room = 1 - tune.simFloor;
    for (const id of reached) {
      for (const p of all.get(id) ?? []) {
        if (!reached.has(p.b) || !unsettledIn(store, id, [p])) continue;
        const va = vec(p.a);
        const vb = vec(p.b);
        if (va === null || vb === null || va.length !== vb.length) continue;
        const sim = room > 0 ? Math.min(1, Math.max(0, (cosine(va, vb) - tune.simFloor) / room)) : 0;
        const born = store.row(p.b)?.birth_day;
        const age = typeof born === "number" ? Math.max(0, day - born) : Number.POSITIVE_INFINITY;
        const fresh = tune.windowDays > 0 ? Math.max(0, 1 - age / tune.windowDays) : 0;
        const factor = 1 - Math.min(1, tune.k) * sim * fresh;
        if (!(factor < 1)) continue;
        const prev = out.get(id);
        if (prev === undefined || factor < prev.factor) out.set(id, { with: p.b, factor, sim, fresh });
      }
    }
  } catch {
    return new Map();
  }
  return out;
}

/**
 * The standing of one memory, or null when it has none. `byId`: the caller
 * asked for this memory by its address, so a replaced row says so too.
 * `pairs`, when the caller already read them (a render reads its rows once).
 * `rank`, when the caller has a score for what this turn reached: the
 * `(earlier: …)` pointers name the best-reached first (2026-11-14, as the
 * facts answer's `earlier:` lines do); unranked ones follow in pair order,
 * newest pair first (`contradictionsOf` reads `created_at DESC, rowid DESC`).
 * `led`: the caller's line already names the part that matched in front
 * (`fold-lead.ts`), so the bare `folds in [ids]` is left off; the parts are
 * still named when the fold is opened.
 */
export function standingOf(
  store: StandingStore,
  id: string,
  opts: { byId?: boolean; pairs?: readonly ContradictionRow[]; rank?: (id: string) => number | undefined; led?: boolean } = {},
): Standing | null {
  const pairs = (opts.pairs ?? store.contradictionsOf([id]).get(id) ?? []).filter((p) => p.via === null && p.state !== "withdrawn");
  let changedOver = false;
  const earlier: string[] = [];
  const parts: string[] = [];
  const correctedBy: string[] = [];
  const corrects: string[] = [];
  const disagrees: string[] = [];
  const unsettled: string[] = [];
  for (const p of pairs) {
    const other = p.a === id ? p.b : p.a;
    if (p.state === "settled") {
      if (p.how === "changed") {
        if (p.over === id && p.holds !== null) changedOver = true;
        else if (p.holds === id && p.over !== null) (isFoldPair(p) ? parts : earlier).push(p.over);
      } else if (p.how === "corrected") {
        if (p.over === id && p.holds !== null) correctedBy.push(p.holds);
        else if (p.holds === id && p.over !== null) corrects.push(p.over);
      } else if (p.how === "open") {
        disagrees.push(other);
      }
    } else if (unsettledIn(store, id, [p])) {
      unsettled.push(p.b);
    }
  }
  const rank = opts.rank;
  for (const list of [earlier, parts]) {
    if (rank === undefined || list.length < 2) continue;
    const at = new Map(list.map((x) => [x, rank(x)]));
    // Stable: equal or unranked keep their pair order.
    list.sort((x, y) => {
      const a = at.get(x);
      const b = at.get(y);
      if (a === undefined || b === undefined) return a === undefined && b === undefined ? 0 : a === undefined ? 1 : -1;
      return b - a;
    });
  }
  // "Earlier (now …)" names the END of the chain, the one memory a write's
  // neighbours and the dream's bundles name too (review of #408): on A→B→C, A
  // reads "now [C]", not "now [B]". `labelHead` finds it, past a forgotten or
  // corrected one in the middle, and decides whether it is earlier at all. One
  // held for deletion is not named (`held`).
  const after = changedOver ? labelHead(store, id) : null;
  const now: string[] = after === null || after.held === true ? [] : [after.id];
  const front: string[] = [];
  const back: string[] = [];
  const said: string[] = [];
  if (opts.byId === true) {
    const row = store.row(id);
    if (row !== undefined && row.superseded_by !== null) {
      front.push(`Replaced by [${row.superseded_by}]`);
      said.push(`replaced by ${row.superseded_by}`);
    }
  }
  const correctors = correctedBy.filter((x) => !erasedRow(store, x));
  if (correctors.length > 0) {
    front.push(`Corrected by ${ids(correctors)}`);
    said.push(`corrected by ${correctors.slice(0, STANDING_MAX_POINTERS).join(", ")}`);
  } else if (correctedBy.length > 0) {
    front.push("Corrected (the correction was erased)");
    said.push("corrected; the correction was erased");
  }
  if (after?.erased === true) {
    front.push("Earlier (its replacement was erased)");
    said.push("earlier; its replacement was erased");
  } else if (after?.held === true && !SAME_SAID_SOURCES.has(newestOverIn(pairs, id)?.source ?? "")) {
    // Deleted in chat, and still on its hold: no id, and still not current. Nothing said of a fold or a merge.
    front.push("Earlier (its replacement was deleted)");
    said.push("earlier; its replacement was deleted");
  } else if (now.length > 0) {
    // A dream fold's part is part of the fold, not replaced by it (`foldedOver`).
    if (after?.folded === true) {
      front.push(`Folded into ${ids(now)}`);
      said.push(`folded into ${now.slice(0, STANDING_MAX_POINTERS).join(", ")}`);
    } else if (after?.faded === true) {
      front.push(`Earlier (its replacement ${ids(now)} has faded)`);
      said.push(`earlier — its replacement ${now.join(", ")} has faded`);
    } else {
      front.push(`Earlier (now ${ids(now)})`);
      said.push(`earlier — now ${now.slice(0, STANDING_MAX_POINTERS).join(", ")}`);
    }
  }
  if (unsettled.length > 0) {
    front.push(`Unsettled — may be out of date, see ${ids(unsettled)}`);
    said.push(`unsettled — may be out of date, see ${unsettled.slice(0, STANDING_MAX_POINTERS).join(", ")}`);
  }
  if (earlier.length > 0) {
    back.push(`earlier: ${ids(earlier)}`);
    said.push(`earlier: ${earlier.slice(0, STANDING_MAX_POINTERS).join(", ")}`);
  }
  if (parts.length > 0 && opts.led !== true) {
    back.push(`folds in ${ids(parts)}`);
    said.push(`folds in ${parts.slice(0, STANDING_MAX_POINTERS).join(", ")}`);
  }
  if (corrects.length > 0) {
    back.push(`corrects ${ids(corrects)}`);
    said.push(`corrects ${corrects.slice(0, STANDING_MAX_POINTERS).join(", ")}`);
  }
  if (disagrees.length > 0) {
    back.push(`disagrees with ${ids(disagrees)}`);
    said.push(`disagrees with ${disagrees.slice(0, STANDING_MAX_POINTERS).join(", ")}`);
  }
  if (said.length === 0) return null;
  return {
    prefix: front.length === 0 ? "" : `${front.join("; ")}: `,
    suffix: back.length === 0 ? "" : ` (${back.join("; ")})`,
    note: said.join("; "),
  };
}

// ── settled over: the head, and the one mark (2026-10-11) ──────────────────

/**
 * THE MEMORY THAT NOW HOLDS IN PLACE OF THIS ONE, or null when this one
 * still stands (2026-10-11). On 10-11 a write's neighbour list showed a
 * memory a later one had settled `changed` over by its bare title, and the
 * session repeated the rule it had replaced. So every surface that shows a
 * memory's title by its own path — not through `standingOf`'s label — asks
 * this first and marks what it shows (`earlierMark`); `standingOf`'s
 * "Earlier (now …)" names the same memory (review of #408).
 *
 * The rule is `self/index.ts#settledOver`'s, for one id: of the STANDING
 * settled pairs in which it is the `over` (a `changed` or `corrected` closed
 * through another speaks through that one), the newest — and that pair's
 * `holds` leads to a live memory, followed through its own settles and
 * through `superseded_by` to the live end. A settle speaks only about the
 * pair it names (2026-10-11, Group 3 part B; random-06, lightly held): a
 * later "B over A" says nothing about "C over B", so B stays earlier under C.
 * To make B current again, settle B over C: the settle door reorders the pair
 * it names (`reconsolidation.ts#settle`, review of #432). Until then a pair in
 * which it HOLDS re-affirmed it (#408's rule). A
 * `holds` with no live end hides nothing. A replaced row (`superseded_by`)
 * answers its live successor.
 * Bounded (a chain is walked at most `HEAD_MAX_STEPS` links, a cycle is
 * none) and never throws: a store that will not answer has settled nothing.
 */
export const HEAD_MAX_STEPS = 50;

type HeadStore = Pick<Store, "row" | "contradictionsOf">;
type NewerStore = HeadStore & Partial<Pick<Store, "deniedIds">>;

function liveRow(store: HeadStore, id: string): boolean {
  const r = store.row(id);
  return r !== undefined && r.archived === 0 && r.superseded_by === null && !(r.body === "" && r.content_hash === "");
}

/**
 * NEWEST BY WHEN IT WAS RAISED, not when it was answered (2026-10-11, Group
 * 2b; review of #420): a pair's `flagged_day`, then the moment it was made.
 * A late answer to an old question — a slot proposal confirmed days after a
 * newer settle over its newer memory — must not re-affirm what that newer
 * settle covered. A direct settle is raised the day it is made.
 */
export function pairOrder(a: Pick<ContradictionRow, "flagged_day" | "created_at">, b: Pick<ContradictionRow, "flagged_day" | "created_at">): number {
  return a.flagged_day - b.flagged_day || a.created_at - b.created_at;
}

/**
 * The newest standing direct changed/corrected settle in which `id` is the
 * `over`, of `pairs` as the store reads them (newest first); else undefined.
 */
function newestOverIn(pairs: readonly ContradictionRow[], id: string): ContradictionRow | undefined {
  const mine = [...pairs]
    .reverse()
    .filter((p) => p.state === "settled" && p.via === null && p.over === id && p.holds !== null && (p.how === "changed" || p.how === "corrected"))
    .sort(pairOrder);
  return mine[mine.length - 1];
}

export function newestOver(store: HeadStore, id: string): ContradictionRow | undefined {
  return newestOverIn(store.contradictionsOf([id]).get(id) ?? [], id);
}

/**
 * Erased by the person (`store/owner-op-seam.ts`): the address is left, and none of its words. On a computer that joined
 * sync after that there is no such row at all, and only what was settled names it.
 */
function erasedRow(store: HeadStore, id: string): boolean {
  const r = store.row(id);
  return r === undefined || (r.archived === 1 && r.body === "" && r.content_hash === "");
}

/**
 * CHANGED OR CORRECTED BY A MEMORY ERASED SINCE (2026-12-23, lightly held): the erase keeps that settle, so this one
 * is still not current, and there is no id to point to. Not for one that something else now holds over. Never throws.
 */
export function changedByErased(store: HeadStore, id: string): boolean {
  try {
    const holder = newestHolder(store, id);
    return holder !== null && erasedRow(store, holder);
  } catch {
    return false;
  }
}

/** Does this memory no longer stand as current: another holds in its place (`headOf`), or one erased since did? */
export function notCurrent(store: HeadStore, id: string): boolean {
  return headOf(store, id) !== null || changedByErased(store, id);
}

/**
 * Its replacement was deleted: on its hold, or erased since. The wake's lines that quote a title with no label
 * pass it over: the replacement can't be quoted in its place, and it would read as today's.
 */
export function replacementGone(store: HeadStore, id: string): boolean {
  try {
    const after = labelHead(store, id);
    return after?.erased === true || after?.held === true;
  } catch {
    return false;
  }
}

/** The `holds` of the newest standing direct changed/corrected settle in which `id` is the `over`; else null. */
function newestHolder(store: HeadStore, id: string): string | null {
  return newestOver(store, id)?.holds ?? null;
}

/** A pair a dream FOLD wrote over one of its parts (`changed`, source `fold`). */
export function isFoldPair(p: Pick<ContradictionRow, "how" | "source">): boolean {
  return p.how === "changed" && p.source === FOLD_SOURCE;
}

/**
 * FOLDED, NOT REPLACED (2026-11-14, lightly held; we check its effect later):
 * true when the pair that makes `id` earlier — the newest standing direct
 * settle over it, the one `headOf` starts from — is a dream fold's, AND its
 * fold is `head`, the id the label prints (`headOf(id)`). A fold later
 * changed itself (F over the part, then G over F) leaves the part earlier
 * under G: G never gathered it, so it does not read "folded into G". A fold's
 * part is not out of date: a standing rule folded into a dated snapshot
 * ("no shellfish on the menu, ever" under "the eve of its first night") still
 * holds, and "earlier"/"changed" told the reader it was replaced. Words only:
 * the part still fades and still reads as not current everywhere it did; a
 * part settled over again later by a real change reads earlier as before.
 * Never throws.
 */
export function foldedOver(store: HeadStore, id: string, head: string | null): boolean {
  if (head === null) return false;
  try {
    const p = newestOver(store, id);
    return p !== undefined && isFoldPair(p) && p.holds === head;
  } catch {
    return false;
  }
}

/** `foldedOver` over pairs the caller already read (every pair naming `id`, or more): no store read. */
export function foldedOverIn(pairs: readonly ContradictionRow[], id: string, head: string | null): boolean {
  if (head === null) return false;
  const p = newestOverIn(pairs, id);
  return p !== undefined && isFoldPair(p) && p.holds === head;
}

export function headOf(store: HeadStore, id: string): string | null {
  try {
    const seen = new Set<string>([id]);
    // Where `id` points first: its successor when replaced, else the memory that holds over it.
    const start = store.row(id);
    if (start === undefined) return null;
    let next: string | null = start.superseded_by ?? newestHolder(store, id);
    let end: string | null = null;
    for (let steps = 0; next !== null && steps < HEAD_MAX_STEPS; steps++) {
      if (seen.has(next)) break;
      seen.add(next);
      const r = store.row(next);
      if (r === undefined) break;
      if (!liveRow(store, next)) {
        next = r.superseded_by;
        continue;
      }
      // Live: the end so far, and further when it was itself settled over.
      end = next;
      next = newestHolder(store, next);
    }
    return end === id ? null : end;
  } catch {
    return null;
  }
}

/** How many newer versions of one memory are read. */
const NEWER_MAX = 20;

/**
 * THE LIVE MEMORIES WRITTEN OVER THIS ONE, or beside it with both standing
 * (`updates` with `open`), each step followed: what they say of who may be told
 * holds for this one's words too (2026-12-23). "Rosa's farewell", updated with
 * "Please don't mention this to Mark.", stays live and was still listed by its
 * own title. So are the parts of a dream's fold, whose summary may have dropped
 * the request. A `corrected` one is archived and never listed. Never throws.
 *
 * ONE PLACE DECIDES WHICH OF THEM A READER IS TOLD OF (2027-01-02), for recall, a save and the wake. One being deleted is
 * left out until an undo. One in a folder that is off for this reader (`closed`) is `away`: its words are never said, only
 * that it asks for care (`said-line.ts#AWAY_LINE`), since a request dropped in silence protects nobody. What is newer than
 * either is still read. Neither is asked of a fold's parts: the fold shows their words, so what they ask stands with them.
 */
function versionsOver(store: NewerStore, id: string, closed: (id: string) => boolean): { readonly newer: MemoryRow[]; readonly away: MemoryRow[] } {
  const out: MemoryRow[] = [];
  const away: MemoryRow[] = [];
  const deleted = deniedBy(store);
  const parts: (string | null)[] = [];
  try {
    const seen = new Set<string>([id]);
    const next = [id];
    for (let at = next.shift(); at !== undefined && seen.size <= NEWER_MAX; at = next.shift()) {
      const to = [store.row(at)?.superseded_by ?? null];
      for (const p of store.contradictionsOf([at]).get(at) ?? []) {
        if (p.state === "withdrawn") continue;
        to.push(p.over === at ? p.holds : p.over === null && p.a === at ? p.b : null);
        // Words a dream put together of several: what one of them asks holds for the whole.
        if (at === id && isFoldPair(p) && p.holds === id) parts.push(p.over);
      }
      for (const t of to) {
        if (t === null || seen.has(t)) continue;
        seen.add(t);
        next.push(t);
        const r = liveRow(store, t) ? store.row(t) : undefined;
        if (r !== undefined && !deleted(t)) (closed(t) ? away : out).push(r);
      }
    }
    for (const t of parts) {
      const r = t !== null && !seen.has(t) && liveRow(store, t) ? store.row(t) : undefined;
      if (r !== undefined) out.push(r);
    }
  } catch {
    /* a store that will not answer has nothing newer */
  }
  return { newer: out, away };
}

/** Those whose words this reader may be told. */
export function newerThan(store: NewerStore, id: string): MemoryRow[] {
  return versionsOver(store, id, closedNow).newer;
}

/** Which memories are in a folder that is off, for whoever is being answered now (`readingWith`). */
let closedNow: (id: string) => boolean = () => false;

/**
 * `run`, WITH THE FOLDERS THAT ARE OFF FOR ITS READER: every list the wake makes asks `withNewer`, from some fifteen
 * places that know nothing of folders, so the door says it once (`lifecycle.ts`). `run` must not wait for anything: it is
 * over when it returns.
 */
export function readingWith<T>(closed: (id: string) => boolean, run: () => T): T {
  const was = closedNow;
  closedNow = closed;
  try {
    return run();
  } finally {
    closedNow = was;
  }
}

/** `src`, the words of memory `id`, with the newer versions of it beside them (`said-line.ts#SaidSource`). */
export function withNewer<T extends SaidSource>(store: NewerStore, id: string, src: T): T {
  const { newer, away } = versionsOver(store, id, closedNow);
  return newer.length + away.length === 0 ? src : { ...src, ...(newer.length === 0 ? {} : { newer }), ...(away.length === 0 ? {} : { away }) };
}

/** How many memories' requests are kept for one store (`requestsOf`). */
const REQUESTS_KEPT = 2_000;
const REQUESTS = new WeakMap<object, Map<string, { readonly of: string; readonly asks: readonly string[] }>>();

/**
 * WHAT A LISTED MEMORY ASKS OF WHO MAY BE TOLD, its newer versions included:
 * worked out once, and again only when one of them was written since. Recall's
 * lists read dozens a call, and one of 58 KB takes some 15 ms to search. `shown`: a row's words as a reader is shown them
 * (`self/mentions.ts#shownBody`; given, as importing it here would cycle), less the sentences about a memory just deleted.
 * `closed`: `versionsOver`'s. The memory's own request is always said.
 */
export function requestsOf(store: NewerStore & Pick<Store, "removalSeq">, id: string, shown: (id: string, body: string) => string = (_id, body) => body, closed: (id: string) => boolean = closedNow): readonly string[] {
  const stored = store.row(id);
  if (stored === undefined) return [];
  const over = versionsOver(store, id, closed);
  const [row, ...rest] = [stored, ...over.newer, ...over.away].map((r) => ({ ...r, body: shown(r.id, r.body) })) as [MemoryRow, ...MemoryRow[]];
  const [newer, away] = [rest.slice(0, over.newer.length), rest.slice(over.newer.length)];
  const of = `${String(away.length)} ` + [row, ...rest].map((r) => `${r.id}:${String(r.revision)}:${r.content_hash}:${String(r.body.length)}`).join(" ") + ` ${String(store.removalSeq())}`; // a shown night changes with a delete (`store/shown.ts`)
  let kept = REQUESTS.get(store);
  if (kept === undefined) REQUESTS.set(store, (kept = new Map()));
  const had = kept.get(id);
  if (had?.of === of) return had.asks;
  const asks = sharingAsks({ title: row.title, body: row.body, newer, away });
  if (kept.size >= REQUESTS_KEPT) kept.clear();
  kept.set(id, { of, asks });
  return asks;
}

/**
 * ARCHIVED BECAUSE IT WAS FORGOTTEN: `sleep/tunables.ts#PRUNE_ARCHIVE_REASON`
 * and `schemas/tunables.ts#FADE_REASON` (the `let-go` rows of `leaving.ts`),
 * spelled here because recall importing them would cycle; a test holds them equal.
 */
export const FORGOTTEN_REASONS: ReadonlySet<string> = new Set(["pruned", "faded-by-decay"]);

/** `reconsolidation.ts#CORRECTED_REASON`, spelled here for the same reason and held equal by the same test. */
export const CORRECTED_ARCHIVE_REASON = "corrected";

/**
 * Settles whose newer memory says what the older still says: a dream fold over
 * its part, a near-copy merged or retold (`reconsolidation.ts#DREAM_MERGE_SOURCE`,
 * `#RETELL_SOURCE`; the same test). That one forgotten, the older is not out of date.
 */
export const SAME_SAID_SOURCES: ReadonlySet<string> = new Set([FOLD_SOURCE, "dream-merge", "retell"]);

/** What a settled-over memory's label names: the memory that holds now, or its forgotten replacement. */
export interface LabelHead {
  readonly id: string;
  /** Nothing live holds now: `id` is the last replacement forgotten. It still opens by id. */
  readonly faded: boolean;
  /** `id` is a dream fold and this memory one of its parts: said `folded into` (`foldedOver`'s rule). */
  readonly folded: boolean;
  /** The one that replaced it was erased (`changedByErased`): `id` names nothing to open. */
  readonly erased?: true;
  /** Every newer one is held for removal: say no more than "a later version", never `id`. */
  readonly held?: true;
}

/** Is an id removed, or held for removal? One read, when first asked; unreadable means yes. */
function deniedBy(store: Partial<Pick<Store, "deniedIds">>): (id: string) => boolean {
  let denied: ReadonlySet<string> | null | undefined;
  return (id) => {
    if (denied === undefined) {
      try {
        denied = new Set(store.deniedIds?.() ?? []);
      } catch {
        denied = null;
      }
    }
    return denied === null || denied.has(id);
  };
}

/**
 * Was the last of these pairs settled after all the others? By the settle
 * trail's sequence, not `pairOrder`, which reads when a pair was first RAISED:
 * one flagged early and settled last is the last word. Sequence numbers never
 * tie; a pair with no standing settle on the trail is not taken as the last.
 */
function lastSettled(store: StandingStore, pairs: readonly ContradictionRow[]): boolean {
  const seqs = pairs.map((p) => {
    const trail = store.contradictionSettles?.({ pairId: p.id }) ?? [];
    return trail.reduce((n, s) => (s.action === "settle" && s.undone === 0 ? Math.max(n, s.seq) : n), -1);
  });
  const last = seqs.pop() ?? -1;
  return last >= 0 && seqs.every((n) => n < last);
}

/**
 * THE MEMORY A LABEL NAMES (2026-12-22, lightly held; `NOTES.md`, same date).
 * `headOf` stops at an archived holder, so once sleep forgot the memory that
 * replaced this one, "Earlier" vanished and the old fact read as true today.
 * This walk goes on through:
 *   - a holder that was FORGOTTEN (`FORGOTTEN_REASONS`), by its own settles;
 *   - a holder that was itself CORRECTED: it was wrong, so the label names what
 *     corrected it and never the wrong one;
 *   - a holder HELD for removal: never named, so the one before or after it is.
 * It answers the live end; else the last forgotten one, `faded`; else null.
 * One ERASED since is said to be, with no id. Anything else that left (undone, a twin) settles the answer there,
 * as it ends `headOf`'s walk. Two things leave the memory standing, with no label:
 *   - only a fold or a near-copy (`SAME_SAID_SOURCES`) stood over it, and that
 *     one is gone: it said the same thing;
 *   - the chain comes back to it, by the last settle made (`lastSettled`).
 * And past a fold or a near-copy the walk stops at the first one gone, with the
 * answer it had: a correction or a change of the fold may be about another part.
 *
 * LABELS ONLY. What recall swaps, folds, skips or closes still asks `headOf`:
 * nothing is hidden behind a memory found past a forgotten one. Bounded as
 * `headOf` is; never throws.
 */
export function labelHead(store: StandingStore, id: string): LabelHead | null {
  try {
    const denied = deniedBy(store);
    const seen = new Set<string>([id]);
    const start = store.row(id);
    if (start === undefined) return null;
    let end: string | null = null;
    let gone: string | null = null;
    let held: string | null = null;
    let erased: string | null = null;
    // Past a fold or a near-copy, only live memories are followed, as `headOf` does.
    let sameSaid = start.superseded_by !== null;
    const crossed: ContradictionRow[] = [];
    // The answer is settled; the walk goes on only to see whether it comes back.
    let stopped = false;
    // The newest settle over `x`, by a memory that may be named when there is one.
    const over = (x: string): ContradictionRow | undefined => {
      const pairs = store.contradictionsOf([x]).get(x) ?? [];
      const p = newestOverIn(pairs.filter((q) => q.holds === null || !denied(q.holds)), x) ?? newestOverIn(pairs, x);
      if (p !== undefined && SAME_SAID_SOURCES.has(p.source)) sameSaid = true;
      if (p !== undefined) crossed.push(p);
      return p;
    };
    const first = start.superseded_by === null ? over(id) : undefined;
    let next: string | null = start.superseded_by ?? first?.holds ?? null;
    for (let steps = 0; next !== null && steps < HEAD_MAX_STEPS; steps++) {
      // Back to itself: current, when that settle is the last made of the chain's.
      if (next === id && lastSettled(store, crossed)) return null;
      if (seen.has(next)) break;
      seen.add(next);
      const r = store.row(next);
      if (r === undefined) {
        if (!sameSaid && gone === null) erased = next;
      } else if (liveRow(store, next)) {
        if (stopped) {
          /* past the answer */
        } else if (denied(next)) held = next;
        else end = next;
      } else if (r.superseded_by !== null) {
        next = r.superseded_by;
        continue;
      } else {
        const forgotten = FORGOTTEN_REASONS.has(r.archived_reason ?? "");
        if (sameSaid || (!forgotten && r.archived_reason !== CORRECTED_ARCHIVE_REASON)) stopped = true;
        if (!sameSaid && gone === null && erasedRow(store, next)) erased = next;
        if (!stopped && forgotten && !denied(next)) gone = next;
      }
      next = over(next)?.holds ?? null;
    }
    const folded = first !== undefined && isFoldPair(first) && first.holds === (end ?? held);
    if (end !== null) return end === id ? null : { id: end, faded: false, folded };
    if (gone !== null) return { id: gone, faded: true, folded: false };
    if (erased !== null && held === null) return { id: erased, faded: false, folded: false, erased: true };
    return held === null ? null : { id: held, faded: false, folded, held: true };
  } catch {
    return null;
  }
}

/**
 * THE ONE MARK a settled-over memory carries wherever it is shown by its own
 * title or words: `earlier (now mem_…)`, read before the words. ~30 bytes.
 * A dream fold's part (`foldedOver`) reads `folded into mem_…` instead, and one
 * whose replacement was forgotten (`labelHead`) names that one as faded.
 */
export function earlierMark(head: string, folded = false, faded = false): string {
  if (faded) return `earlier (its replacement ${head} has faded)`;
  return folded ? `folded into ${head}` : `earlier (now ${head})`;
}

/** The mark of one whose replacement was erased. */
export const EARLIER_ERASED = "earlier (its replacement was erased)";

/** `id`'s mark, or null when it stands, or when what holds now is held for deletion. Never throws. */
export function earlierMarkOf(store: StandingStore, id: string): string | null {
  const h = labelHead(store, id);
  if (h?.erased === true) return EARLIER_ERASED;
  return h === null || h.held === true ? null : earlierMark(h.id, h.folded, h.faded);
}
