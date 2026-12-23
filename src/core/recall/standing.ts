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
 *   |                                  | holds           | `(earlier: [over])` after                  |
 *   | settled `corrected`              | over (by id)    | `Corrected by [holds]:` in front           |
 *   |                                  | holds           | `(corrects [over])` after                  |
 *   | settled `open`                   | either          | `(disagrees with [other])` after           |
 *   | unsettled, both standing         | the OLDER       | `Unsettled — may be out of date, see [b]:` |
 *   | (by id) superseded row           | —               | `Replaced by [successor]:` in front        |
 *
 * A pair closed through another (`via`) and a withdrawn one say nothing: the
 * pair that closed it speaks for it.
 */
import { cosine } from "../physics/index.js";
import type { ContradictionRow, Store } from "../store/index.js";
import { FOLD_SOURCE, isResolutionPair } from "../types.js";

/** At most this many pointers of one kind on one memory. */
export const STANDING_MAX_POINTERS = 2;

export interface Standing {
  /** Words in front of the memory's text (a qualifier is read before the claim). Empty when none. */
  readonly prefix: string;
  /** A pointer after it. Empty when none. */
  readonly suffix: string;
  /** Both, as one plain sentence, for a result that carries it as a field. */
  readonly note: string;
  /** Of the note, a fix's two: "since then: …" on the problem, "resolves …" on the fix. Absent when neither. */
  readonly fix?: readonly string[];
  /** The "Since then: …" of the prefix, alone. Absent when none. */
  readonly since?: string;
}

type StandingStore = Pick<Store, "row" | "contradictionsOf"> & Partial<Pick<Store, "deniedIds" | "contradictionSettles">>;

function live(store: StandingStore, id: string): boolean {
  const r = store.row(id);
  return r !== undefined && r.archived === 0 && r.superseded_by === null && !(r.body === "" && r.content_hash === "");
}

/** Characters of a resolution's title in the "Since then:" label. */
export const SINCE_TITLE_CHARS = 80;

function sinceTitle(text: string): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length <= SINCE_TITLE_CHARS ? one : `${one.slice(0, SINCE_TITLE_CHARS - 1).trimEnd()}…`;
}

/**
 * A fix as it stands now: the one that later changed it, if one did (a fix that
 * failed must not go on being named as the fix), itself when nothing did or
 * when it was only folded into a summary. Null when it may not be named.
 */
function fixNow(store: StandingStore, fix: string, nameable: (id: string) => boolean): string | null {
  if (!nameable(fix)) return null;
  const seen = new Set<string>([fix]);
  let at = fix;
  for (let steps = 0; steps < HEAD_MAX_STEPS; steps++) {
    const p = newestOver(store, at);
    if (p === undefined || p.holds === null || isFoldPair(p) || seen.has(p.holds) || !liveRow(store, p.holds)) return at;
    // Changed by one that may not be named: the old fix would mislead, so neither is.
    if (!nameable(p.holds)) return null;
    seen.add(p.holds);
    at = p.holds;
  }
  return at;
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
 * `closed`: ids this reader's folder setting closes (off, paused): a fix there
 * is not named, since "Since then:" says its title.
 */
export function standingOf(
  store: StandingStore,
  id: string,
  opts: { byId?: boolean; pairs?: readonly ContradictionRow[]; rank?: (id: string) => number | undefined; led?: boolean; closed?: (id: string) => boolean } = {},
): Standing | null {
  const pairs = (opts.pairs ?? store.contradictionsOf([id]).get(id) ?? []).filter((p) => p.via === null && p.state !== "withdrawn");
  let changedOver = false;
  const earlier: string[] = [];
  const parts: string[] = [];
  const correctedBy: string[] = [];
  const corrects: string[] = [];
  const disagrees: string[] = [];
  const unsettled: string[] = [];
  const since: string[] = [];
  const resolves: string[] = [];
  const denied = deniedBy(store);
  const nameable = (x: string): boolean => live(store, x) && !denied(x) && opts.closed?.(x) !== true;
  for (const p of pairs) {
    const other = p.a === id ? p.b : p.a;
    if (p.state === "settled") {
      if (isResolutionPair(p)) {
        // A RESOLUTION (2026-12-21): this one stays current; what came since is named in front of it.
        if (p.over === id && p.holds !== null) {
          const now = fixNow(store, p.holds, nameable);
          if (now !== null && now !== id && !since.includes(now)) since.push(now);
        } else if (p.holds === id && p.over !== null && nameable(p.over)) resolves.push(p.over);
      } else if (p.how === "changed") {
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
  const fix: string[] = [];
  let sinceSaid: string | null = null;
  if (opts.byId === true) {
    const row = store.row(id);
    if (row !== undefined && row.superseded_by !== null) {
      front.push(`Replaced by [${row.superseded_by}]`);
      said.push(`replaced by ${row.superseded_by}`);
    }
  }
  if (since.length > 0) {
    // A title, unlike the other labels' bare ids: the problem shows, and what
    // fixed it has to be read beside it, not looked up.
    const newest = since[0] as string;
    const r = store.row(newest);
    const title = sinceTitle(r === undefined ? "" : (r.title ?? r.body));
    const more = since.length > 1 ? `, ${ids(since.slice(1))}` : "";
    sinceSaid = `Since then: ${title} [${newest}]${more}`;
    front.push(sinceSaid);
    fix.push(`since then: ${title} (${since.slice(0, STANDING_MAX_POINTERS).join(", ")})`);
    said.push(...fix);
  }
  if (correctedBy.length > 0) {
    front.push(`Corrected by ${ids(correctedBy)}`);
    said.push(`corrected by ${correctedBy.slice(0, STANDING_MAX_POINTERS).join(", ")}`);
  }
  if (now.length > 0) {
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
  if (resolves.length > 0) {
    back.push(`resolves ${ids(resolves)}`);
    const line = `resolves ${resolves.slice(0, STANDING_MAX_POINTERS).join(", ")}`;
    fix.push(line);
    said.push(line);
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
    ...(fix.length === 0 ? {} : { fix }),
    ...(sinceSaid === null ? {} : { since: sinceSaid }),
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
    .filter((p) => p.state === "settled" && p.via === null && p.over === id && p.holds !== null && (p.how === "changed" || p.how === "corrected") && !isResolutionPair(p))
    .sort(pairOrder);
  return mine[mine.length - 1];
}

function newestOver(store: HeadStore, id: string): ContradictionRow | undefined {
  return newestOverIn(store.contradictionsOf([id]).get(id) ?? [], id);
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
 * Anything else that left (removed, undone, a twin) settles the answer there,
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
      if (r === undefined) break;
      if (liveRow(store, next)) {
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
        if (!stopped && forgotten && !denied(next)) gone = next;
      }
      next = over(next)?.holds ?? null;
    }
    const folded = first !== undefined && isFoldPair(first) && first.holds === (end ?? held);
    if (end !== null) return end === id ? null : { id: end, faded: false, folded };
    if (gone !== null) return { id: gone, faded: true, folded: false };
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

/** `id`'s mark, or null when it stands, or when what holds now is held for deletion. Never throws. */
export function earlierMarkOf(store: StandingStore, id: string): string | null {
  const h = labelHead(store, id);
  return h === null || h.held === true ? null : earlierMark(h.id, h.folded, h.faded);
}
