/**
 * The shared seam between core modules. Deliberately minimal: fields the physics
 * contract names as inputs (physics/CONTRACT.md §5) plus the kind/band vocabulary.
 * Modules may extend with their own types; nothing here may be broken without a
 * cross-module conversation.
 */

export type Kind = "self" | "person" | "entity" | "skill" | "place" | "fact";

export type Band = "episodic" | "semantic" | "identity";

/**
 * Who minted a memory — ENGINE-SET at the mint seam, never claimable by an
 * author or an interpreter (the authorship doctrine, owner ruling 2026-08-29).
 * The first four are `mint.ts`'s `ClaimChannel` vocabulary, persisted;
 * "migrated" is the v1 importer's. An absent value (a pre-v4 row) reads as
 * "unrecorded" — a default here would fabricate provenance.
 *
 * The ARRAY is the totality anchor: a member added here without a live writer
 * fails the member-to-writer test (PR-2 review — "accommodation" shipped
 * writerless once).
 */
export const MEMORY_SOURCES = [
  "authored",
  "fallback",
  "episode",
  "accommodation",
  "migrated",
  // A dream's own words (2026-09-26, `core/dream/`): a gist or pattern the
  // dreamer wrote while replaying, citing its sources. Engine-set by the dream
  // seam alone, and it starts lower than lived testimony (physics
  // `DREAMED_CLAIM_CEILING`): it rises only if it proves true awake.
  "dreamed",
  // The waking self's words (2026-09-27, `core/dream/reflect.ts`): a
  // reflection's entry, when it cited the memories it rests on. Lived — the
  // reflection is an awake act — and labelled so recall can say where it came
  // from (its title opens "Reflected:"), the way a dream's gist opens "Dreamed:".
  "reflection",
  // A starter memory (S1, 2026-11-03, `core/told.ts`): told, not lived —
  // planted once, when a new store is created, and never by anything else.
  // Weaker than anything lived in recall, and kept out of the night, the wake,
  // the core, beliefs and cards.
  "told",
] as const;
export type MemorySource = (typeof MEMORY_SOURCES)[number];

/**
 * HOW A CONTRADICTION IS SETTLED (2026-09-29, `core/reconsolidation.ts`) — the
 * three kinds, each with its own outcome, working defaults:
 *
 *   - `changed`: both were true at their time ("used React, now Vue"). The
 *     older memory takes one strength cut and stays recallable, labelled
 *     `earlier`. The default when the kind is unclear.
 *   - `corrected`: I was wrong ("thought Google, actually Meta"). The wrong
 *     one is archived — out of recall, readable by its own id, never deleted.
 *   - `open`: a real disagreement. Both stay live, and recall shows each with
 *     the other ("disagrees with").
 *
 * Here, beside the kind and band vocabulary, because two modules read it —
 * `remember/` validates the `how` field on a draft, and the contradictions
 * mechanism acts on it — and neither should import the other for a word list.
 */
export const SETTLE_HOWS = ["changed", "corrected", "open"] as const;
export type SettleHow = (typeof SETTLE_HOWS)[number];

/**
 * The `source` of the pairs a dream FOLD writes, one per source it fades
 * (2026-10-11, Group 3 part B; item 15): the fold holds over each part,
 * `changed`, through the one door — never a new path or a fourth relation.
 * Here, not in `reconsolidation.ts`, so recall's labels can read it without
 * an import cycle (2026-11-14: a fold's part is labelled folded, not changed).
 */
export const FOLD_SOURCE = "fold";

/**
 * THE SESSION ID OF A MEMORY SERVER THAT DOES NOT KNOW ITS SESSION YET. In
 * Claude Code the server learns its session at the first `chapter` or
 * `session_end` (the MCP server's lazy bind); a `note` before
 * that is filed under this one shared id (remember NOTES §16, n2), and so is a
 * recall's reader. It names NO session: every server that has not bound
 * shares it. A reader of `origin_session` that says who wrote a row, or
 * gathers a session's rows, treats it as unknown (2026-09-30, the 0.3.10
 * release check: 46 of ~430 authored memories on the live store carry it).
 */
export const UNBOUND_SESSION = "mcp";

/** The id `counterparts note` files under, and `counterparts ask` reads as. */
export const CONSOLE_SESSION = "console";

/**
 * THE IDS MANY UNRELATED NOTES SHARE, which retention judges line by line
 * (`remember/owes.ts#planUnboundLines`). Retention's list only: `isKnownSession`
 * still calls `"console"` a session, and its readers are not changed by this.
 */
export const SHARED_SESSIONS: readonly string[] = [UNBOUND_SESSION, CONSOLE_SESSION];

/** The meta mark on a memory written up by a session that did not live it
 *  (2026-10-01, `mint.ts#MintOptions.writeUp`). */
export const SECOND_HAND_META_KEY = "secondHand";
/** Beside it: the session that wrote it up (an id). */
export const WRITTEN_UP_BY_META_KEY = "writtenUpBy";

/**
 * THE DATE A LATER UPDATE LEFT BEHIND (2026-12-26, `counterpart-deposit.ts#carryFacts`): on a memory with no
 * `occurredOn` that updates one with a date, the id of the one that holds it. Kept along a chain of updates until one
 * sends a date, so recall can still say when it happened (`facts.ts`, the `earlier:` lines). An id, not the date: a
 * deleted memory's date must not live on here.
 */
export const DATE_LEFT_ON_META_KEY = "dateLeftOn";
/** Beside it, `true`: this memory's `done` was carried too, not sent, so it says nothing of a later occasion
 *  (`counterpart-wake-news.ts#happenedAlready`). */
export const DONE_CARRIED_META_KEY = "doneCarried";

/**
 * RELAYS POINT HOME (S2, 2026-12-20): a memory written from what another
 * session passed on carries the original's id, and the session that relayed
 * it, in meta (no store-format change). The two are linked "same as" at birth
 * (`Store#linkSame`). Who SAID it stays the writer's `saidBy`, as sent.
 */
export const RELAYED_FROM_META_KEY = "relayedFrom";
export const RELAYED_BY_META_KEY = "relayedBy";

/**
 * WHAT WOULD SETTLE AN OPEN ITEM (2026-10-27, S1; Ames's idea, lightly held):
 * a short phrase beside `unresolved: true` ("the landlord replies"), written by `mint.ts`. "Still open" shows it; the nightly reflection
 * is handed it, so it can close an item whose trigger plainly happened.
 * Absent: no trigger named.
 */
export const SETTLES_WHEN_META_KEY = "settlesWhen";

/**
 * WHAT A RULE OR FACT HOLDS UNTIL (FL3, 2026-12-16, lightly held): the same
 * phrase as `settlesWhen`, sent on a memory that is NOT open, so it names when
 * this memory stops being true rather than what would close it. Its own key:
 * readers treat any `settlesWhen` as an open item (`prospective/index.ts`).
 * Written by `mint.ts` only while `remember/tunables.ts#HOLDS_UNTIL` is on.
 */
export const HOLDS_UNTIL_META_KEY = "holdsUntil";

/** A memory's holds-until, read off its meta: the phrase, or null. */
export function holdsUntilOf(meta: Readonly<Record<string, unknown>>): string | null {
  const v = meta[HOLDS_UNTIL_META_KEY];
  return typeof v === "string" && v.trim().length > 0 ? v.trim() : null;
}

/**
 * A phrase kept to `max` CODE POINTS (review of #665: an emoji is never split),
 * cut at a word when one ends past half way, with "…". Whitespace is folded to
 * single spaces and trimmed first. Shorter: as it is.
 */
export function cutPhrase(text: string, max: number): string {
  const one = text.replace(/\s+/g, " ").trim();
  const points = [...one];
  if (points.length <= max) return one;
  const cut = points.slice(0, max - 1).join("");
  const at = cut.lastIndexOf(" ");
  return `${(at > cut.length / 2 ? cut.slice(0, at) : cut).trimEnd()}…`;
}

/** An open item's settles-when, read off its meta: the phrase, or null. */
export function settlesWhenOf(meta: Readonly<Record<string, unknown>>): string | null {
  const v = meta[SETTLES_WHEN_META_KEY];
  return typeof v === "string" && v.trim().length > 0 ? v.trim() : null;
}

/** The memory that holds the date this one left behind (`DATE_LEFT_ON_META_KEY`), or null. */
export function dateLeftOnOf(row: { meta: string | null }): string | null {
  const v = metaOf(row)[DATE_LEFT_ON_META_KEY];
  return typeof v === "string" && v.length > 0 ? v : null;
}

/** Was this memory's `done` carried by a later update that left the date behind (`DONE_CARRIED_META_KEY`)? */
export function doneCarried(row: { meta: string | null }): boolean {
  return metaOf(row)[DONE_CARRIED_META_KEY] === true;
}

function metaOf(row: { meta: string | null }): Record<string, unknown> {
  try {
    return (JSON.parse(row.meta ?? "{}") ?? {}) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/**
 * THE DAY A MEMORY WAS LIVED (2026-10-01): its `happened_on` when it was
 * written up second-hand, else the day it was learned. What the page writer's
 * day reads (`self/writer.ts#isOfDay`).
 */
export function livedOn(row: { learned_on: string; happened_on?: string | null; meta: string }): string {
  if (typeof row.happened_on !== "string" || row.happened_on.length === 0) return row.learned_on;
  try {
    const meta = JSON.parse(row.meta) as Record<string, unknown>;
    return meta[SECOND_HAND_META_KEY] === true ? row.happened_on : row.learned_on;
  } catch {
    return row.learned_on;
  }
}

/** Is this a real session id — not absent, empty, or the unbound server's? */
export function isKnownSession(session: string | null | undefined): session is string {
  return typeof session === "string" && session.length > 0 && session !== UNBOUND_SESSION;
}

/**
 * **CAL.** How many memory ids an event row names (2026-10-11): `mcp.recall`'s
 * delivered ids and `associate.flush`'s endpoints. A row is telemetry, not an
 * index; the true number rides beside the list as `idCount`.
 */
export const ROW_IDS_MAX = 20;

/** Distinct ids in first-seen order, cut at `ROW_IDS_MAX`, with the distinct count. */
export function boundedIds(ids: Iterable<string>): { ids: string[]; idCount: number } {
  const seen = new Set<string>();
  for (const id of ids) if (id.length > 0) seen.add(id);
  return { ids: [...seen].slice(0, ROW_IDS_MAX), idCount: seen.size };
}

/**
 * A model id as the host reports it (`claude-opus-5-5`, `claude-opus-5-5[1m]`),
 * and nothing else: it is printed into a chapter heading and stored on a row
 * (`memories.model`, schema v7), so no spaces, no `·`, no `<synthetic>`.
 * Anything that fails this is treated as unknown.
 *
 * Moved here from `self/episodes.ts` on 2026-09-25 so `store/` can screen the
 * column with the same test the chapter heading uses; `self/` re-exports it.
 */
export function isModelId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._:\[\]-]{0,63}$/.test(value);
}

/** Four dimensions, 0-1, fixed at encoding. novelty is null for a blind write
 *  (no schema context existed) — recorded, never defaulted (scar §2.9). */
export interface Salience {
  novelty: number | null;
  relevance: number;
  emotional: number;
  predictive: number;
  /** The author's claimed aggregate salience, if any — a FLOOR, not a value
   *  (physics §5.1). Stored on the row so `sal(m)` stays reproducible from state
   *  alone; the dimensions above are never rewritten to satisfy it, and a null
   *  novelty is never defaulted to satisfy it. Clamped at the proposal->memory
   *  seam by `clampSalienceAtSeam()`, which emits an event on any lift. */
  claimed?: number | null;
}

/** The physics-relevant state of one memory. Days are lived-day integers
 *  (active-day clock, scar E8) — never calendar timestamps. */
/** A dated memory's hold (`MemoryPhysics.hold`). */
export type DatedHold = { readonly state: "pending" };

export interface MemoryPhysics {
  kind: Kind;
  salience: Salience;
  birthDay: number;
  uses: number;
  lastUsedDay: number;
  /** How many DISTINCT lived days credited a use. `uses` is a weighted sum
   *  (§5.5's tiers) and cannot reconstruct this, and identity promotion is gated
   *  on >= N = 3 distinct lived days (§5.3). Incremented only by `creditUse()`.
   *  Optional so this stays an extension, not a break; absent reads as 0, which
   *  is the promotion-blocking direction. */
  reinforcedDays?: number;
  /**
   * The strongest RECORDED feeling on this memory (the `feelings` table's
   * `MAX(strength)`, owner's or self's), or absent/null when it carries none.
   * Read beside the row by `store.row()`; physics folds it into the emotional
   * intensity (`physics.emotionalIntensity`, CONTRACT §5.10). As recorded, never
   * softened: the height and slope a feeling gives a memory are set by how it
   * felt, the way affect stamps a trace at encoding.
   */
  feelingPeak?: number | null;
  /**
   * v9 (2026-09-27): the strongest feeling recorded AT THE TIME — every
   * feeling but the ones a reflection recorded later (`feelings.source`). The
   * core's fast lane reads this one unless `CORE_FAST_ACCEPTS_REFLECTED_FEELING`
   * is set (physics §5.3); height and decay still read `feelingPeak`. Absent
   * (a physics object built without it) falls back to `feelingPeak`.
   */
  feelingPeakLived?: number | null;
  /**
   * MW1 (2026-12-15): a feeling was recorded LATER on this memory (a
   * feeling-now, a dream's, a reflection's), so `feelingPeak` is that latest
   * recording's and stands alone as its intensity — the numeric `emotional`
   * no longer holds it up (`physics.emotionalIntensity`). Absent: false.
   */
  feelingLater?: boolean;
  consolidated: boolean;
  /**
   * v10 (2026-09-29, physics §5.12): a multiplier on strength, 1 until a
   * settle marks the memory `changed` (then `CHANGED_FADE`, stacking), and
   * back when that settle is undone. A use never moves it. Absent reads 1.
   */
  fade?: number;
  /**
   * Born before schema v8 (the dreaming + consolidation redesign, 2026-09-26):
   * the one-time `+CONS_BONUS` consolidation path stays open for it, exactly as
   * it was, so the upgrade moves no memory down (physics §5.2). Absent reads
   * false — every memory made since the upgrade earns durability from RETURNS
   * instead.
   */
  legacy?: boolean;
  /**
   * RETURNS (physics §5.11): the weighted count of spaced returns — a credited
   * organic use on a lived day after the previous counted return, or a dream
   * replay at a fraction of that. Each one slows fading (stability), with
   * diminishing returns; close-together returns count less, never against.
   * Absent reads 0, which is exactly today's arithmetic.
   */
  returns?: number;
  /** Distinct lived days with a counted AWAKE return — awake use or, since
   *  v9, a reflection that cited it (the core lanes read it). */
  returnDays?: number;
  /** The first and last lived day of a counted AWAKE return (use or
   *  reflection); null when none. */
  firstReturnDay?: number | null;
  lastReturnDay?: number | null;
  /** The last lived day a dream replayed it; null when never. */
  lastDreamDay?: number | null;
  /**
   * THE DATED HOLD (2026-10-10, physics §5.4, review 07 C1/C2) — NOT a column:
   * computed at the read seam (`store/operational.ts#datedHold`) from
   * `event_date`, `learned_on`, the row's repeat rule and the store's calendar
   * today. `pending` while the memory's date (and its grace) is still ahead, or
   * inside a repeating date's window: decay reads t = 0. Absent or null: an
   * ordinary memory — which a one-off date is again once its window has closed:
   * on its own curve from its own anchor, as if it had never been held
   * (2026-10-11; the steeper "spent" slope is gone).
   */
  hold?: DatedHold | null;
  /**
   * THE OLD-CLAIMS ERA (2026-10-10, physics §5.1) — NOT a column: computed at
   * the read seam (`store/operational.ts#eraClaimOf`). For a memory written
   * before the store's `claims.era.cutoff`, the claim the CURVE reads
   * (`physics#curveSal`) in place of `salience.claimed`: today's default for
   * what it is about — for a default, either way (2026-10-11); for an explicit
   * claim, only when that is lower. The stored claim is
   * never rewritten — `updatePhysics` does not know this field, so a physics
   * object written back cannot carry it into the `claimed` column. Absent or
   * null: the curve reads the stored claim.
   */
  eraClaim?: number | null;
  /**
   * The row is one of the era's exempt (2026-10-14; `store/operational.ts#eraExemptRow`):
   * an `eraClaim` on it (a default's) is floored by its dimensions as before
   * (`physics#curveSal`), never read alone. Computed at the read seam, never stored.
   */
  eraExempt?: boolean;
  /**
   * A BELIEF (wave 2 lane C, 2026-10-21; physics §5.13) — NOT a column:
   * computed at the read seam from `memories.birth_route`, which only a belief
   * carries — one born under lane C's rules, not a `migrated` one, which keeps
   * the strength and the kind's inertia it lived in v1. Its height, its
   * steepness and its resistance come from its SUPPORT (`physics#supportArm`,
   * `#beliefResistance`). Absent or false: any other memory.
   */
  belief?: boolean;
  /**
   * A BELIEF'S SUPPORT (§5.13) — NOT a column: the sum of its support's
   * weights and the lived days it comes from, as the store last counted them
   * (`store/wave2.ts#recountSupport`), read beside the row. Its own fields, so
   * a use credited by any door is never support. Absent: 0.
   */
  support?: number;
  supportDays?: number;
  /** Set only by the explicit promotion crossing or revision inheritance (§5.3). */
  promotedIdentity: boolean;
  protected: boolean;
  /** Challenge pressure — a field on the memory, never a second object (§5.6). */
  pressure: number;
  lastChallengedDay: number | null;
}
