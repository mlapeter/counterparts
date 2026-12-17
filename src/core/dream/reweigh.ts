/**
 * THE RE-WEIGH (MW1b, 2026-12-16; COORDINATOR's brief, after MW1a #1008):
 * a one-time, capped offer in the nightly reflection.
 *
 * From 0.3.10 (2026-09-30, wheel v2) a feeling's strength could be left out,
 * and writers left it out: a feeling with no number is stored at its word's
 * default, capped at 0.55 (`store/feelings.ts#defaultStrength`), which sits
 * under the core's fast lane (0.6) by design. From 0.4.0 the published form
 * could not carry a strength at all. MW1a (0.4.9) made a level sayable
 * ("moved (strong)") and made the latest recording set the weight — but it
 * invents no strengths, so the rows written in between keep "there was a
 * feeling" and lost "how much" (MW1 investigation §1, §3: 2% of session
 * feelings reached 0.6 on days 10-52, against 28% on days 0-9).
 *
 * So the reflection is offered, a few a night, the memories that could be
 * core (about me or us, a core kind, not a plan, not core already) written in
 * that window whose every feeling sits at its word's default, and asked how
 * each feels NOW, with a level. A feeling it records goes through the
 * reflection's own door (`Reflections#laterFeeling`), so MW1a's latest-wins
 * reads it: higher or lower. Nothing is invented: passing one by changes
 * nothing, and each is offered once (`detail.reweigh.offered` on the
 * reflection's row, read across every finished reflection). When the set is
 * exhausted the offer stops.
 *
 * How people do it: a memory's emotional weight is set by arousal strength,
 * not by its mere presence (McGaugh), and a memory retrieved later can be
 * re-weighed by what is known now (reconsolidation, Nader). A static
 * backfill would guess the strength; this asks, on retrieval.
 *
 * Pure: the caller hands the rows. `tools/audit/reweigh-measure.ts` reads a
 * store copy through the same functions.
 */
import { defaultStrength } from "../store/feelings.js";

/**
 * THE WINDOW, as calendar dates a memory was learned on (`learned_on`): from
 * 0.3.10's day, when strength became optional, up to MW1a's merge, after
 * which a writer is asked for a level and a default is a choice. Calendar
 * dates, not lived days: lived days are each store's own (the owner's days
 * 10-85 are these dates; a hosted store's are not). `UNTIL` is exclusive.
 */
export const REWEIGH_WINDOW = { FROM: "2026-10-01", UNTIL: "2026-12-16" } as const;

/** One stored feeling, as the default check reads it. */
export interface ReweighFeeling {
  readonly strength: number;
  readonly core: string;
  readonly emotion: string;
  readonly other_word?: string | null;
}

/**
 * EVERY FEELING AT ITS WORD'S DEFAULT (and at least one): what a writer who
 * gave no number left. False for a memory with no feeling — nothing was lost
 * there — and for one where any feeling carries a strength of its own.
 */
export function onlyDefaultFeelings(feelings: readonly ReweighFeeling[]): boolean {
  if (feelings.length === 0) return false;
  return feelings.every((f) => Math.abs(f.strength - defaultStrength(f.core, f.emotion, f.other_word ?? null)) < 1e-6);
}

/** Learned inside the window (`REWEIGH_WINDOW`). */
export function inReweighWindow(learnedOn: string | null | undefined): boolean {
  if (typeof learnedOn !== "string" || learnedOn.length < 10) return false;
  const d = learnedOn.slice(0, 10);
  return d >= REWEIGH_WINDOW.FROM && d < REWEIGH_WINDOW.UNTIL;
}

/** What the order reads off one candidate. */
export interface ReweighCandidate {
  readonly id: string;
  /** Came back awake at least `gap` lived days after it was made (the fast lane's spacing). */
  readonly spaced: boolean;
  readonly uses: number;
  readonly createdAt: number;
  /** The lived day it was made (`birth_day`); read by `on-return` only. */
  readonly birthDay?: number;
  /** The lived day of its last ordinary use (an `awake` return, not a reflection's citation), or null; read by `on-return` only. */
  readonly awakeReturnDay?: number | null;
}

/**
 * THE TAPER (MW1b follow-up, 2026-12-17; decided by Mike at the MW1a read,
 * built here as options, `flat` the default): how many a night, and which.
 *
 *   - `flat`: as built — `cap` a night, the spaced first, until the set is
 *     exhausted.
 *   - `spaced-first`: `cap` while any spaced one is left (a strong answer
 *     on one crosses at the next consolidation), then `taperCap` a night
 *     until the set is exhausted. A memory that comes back later is spaced
 *     again, goes first and restores the full cap that night.
 *   - `on-return`: only what came back in ordinary use (an `awake` return,
 *     spaced from its making) since the last finished reflection — asked
 *     when it was just retrieved, the reconsolidation analogue. Ends when the
 *     set is exhausted or `returnDays` lived days after the offer first ran.
 *   - `could-cross`: only what is spaced now (any return the fast lane counts,
 *     a reflection's citation included), so every strong answer can cross at
 *     the next consolidation; the rest join as they come back. Ends like
 *     `on-return`.
 *
 * Every rule ends: `flat` and `spaced-first` when the set is exhausted (one a
 * night at least, so a set of n ends within n nights); the two that wait for a
 * return also after `returnDays`, since a memory that never comes back would
 * otherwise keep the scan alive for ever.
 */
export const REWEIGH_TAPERS = ["flat", "spaced-first", "on-return", "could-cross"] as const;
export type ReweighTaper = (typeof REWEIGH_TAPERS)[number];

/** What one night's offer is, by the taper (`planReweigh`). */
export interface ReweighPlan {
  /** The ids offered tonight, in order. */
  readonly ids: readonly string[];
  /** The set ran out (or the rule's time did): mark it done, scan no more. */
  readonly done: boolean;
  /**
   * Write the offer on the reflection's row even when empty: the rules that
   * end by time read their first night off the rows (`began`), and a quiet
   * night must still count.
   */
  readonly markEmpty: boolean;
}

/** One night's plan input. Lived days throughout. */
export interface ReweighPlanInput {
  readonly taper: ReweighTaper;
  readonly cap: number;
  readonly taperCap: number;
  readonly returnDays: number;
  /** The fast lane's spacing (`physics.CORE_FAST_GAP_DAYS`). */
  readonly gapDays: number;
  /** Never offered, eligible tonight. */
  readonly pool: readonly ReweighCandidate[];
  /** Still in the set but held back tonight (tonight's look-back's): the set is not exhausted. */
  readonly heldBack: number;
  readonly today: number;
  /** The lived day of the first finished reflection that carried an offer (an empty one included), or null. */
  readonly began: number | null;
  /** The lived day of the last finished reflection, or null. */
  readonly since: number | null;
}

/** THE NIGHT'S OFFER, by the taper. Pure: `reflect.ts#reweighOffer` and the measuring tools call it. */
export function planReweigh(input: ReweighPlanInput): ReweighPlan {
  const cap = Math.max(0, input.cap);
  if (input.pool.length === 0) return { ids: [], done: input.heldBack === 0, markEmpty: false };
  switch (input.taper) {
    case "flat":
      return { ids: orderReweigh(input.pool, cap), done: false, markEmpty: false };
    case "spaced-first": {
      const n = input.pool.some((c) => c.spaced) ? cap : Math.max(1, Math.min(cap, input.taperCap));
      return { ids: orderReweigh(input.pool, n), done: false, markEmpty: false };
    }
    case "on-return":
    case "could-cross": {
      if (input.began !== null && input.today - input.began >= input.returnDays) return { ids: [], done: true, markEmpty: false };
      const since = input.since ?? input.today - 1;
      const take =
        input.taper === "could-cross"
          ? input.pool.filter((c) => c.spaced)
          : input.pool.filter((c) => {
              const back = c.awakeReturnDay ?? null;
              return back !== null && back >= since && back - (c.birthDay ?? back) >= input.gapDays;
            });
      return { ids: orderReweigh(take, cap), done: false, markEmpty: true };
    }
  }
}

/**
 * THE ORDER: the ones that came back spaced first — a strong feeling-now is
 * all the fast lane still asks of them, so the edge they lost is the one the
 * offer gives back — then the most used, then the oldest, then the id. At
 * most `cap`.
 */
export function orderReweigh(candidates: readonly ReweighCandidate[], cap: number): string[] {
  return [...candidates]
    .sort((a, b) => Number(b.spaced) - Number(a.spaced) || b.uses - a.uses || a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))
    .slice(0, Math.max(0, cap))
    .map((c) => c.id);
}

/** What the row keeps (`detail.reweigh`): offered at begin; felt at finish. */
export interface ReweighDetail {
  readonly offered: readonly string[];
  readonly felt?: readonly string[];
  /** Answered "ordinary": a pass in words, nothing written (MW1b review). */
  readonly ordinary?: readonly string[];
}

/** The re-weigh a reflection row's detail records, or null. Pure. */
export function reweighOf(detail: Record<string, unknown>): ReweighDetail | null {
  const raw = detail["reweigh"];
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  return { offered: ids(rec["offered"]), ...(rec["felt"] === undefined ? {} : { felt: ids(rec["felt"]) }), ...(rec["ordinary"] === undefined ? {} : { ordinary: ids(rec["ordinary"]) }) };
}

/** One offered memory as the bundle shows it. */
export interface ReweighItem {
  readonly id: string;
  /** Its line. */
  readonly text: string;
  /** The calendar date it was learned on. */
  readonly learned: string;
  /** Its feelings as recorded: the words, whose. */
  readonly feelings: string;
}

/** What the reflection is told when some are offered (said only then). */
export function reweighAsk(n: number): string {
  return `- reweigh (once each, a few a night until none are left): ${String(n)} ${n === 1 ? "memory" : "memories"} about you or the two of you, from a stretch when feelings were written without how strong they were, so each sits at its word's ordinary strength. For each you can tell, record how it feels to you now in feelings, with a level — level: faint, mild, strong or overwhelming (or a strength 0-1). A feeling recorded now sets how strongly it is held, lower as well as higher: strong only for what really is, and before you lower one, read it whole (recall by id), not from its line here. "ordinary", or leaving one out, is a pass: it stays as it is and nothing is written. None is offered again. These do not count toward the feelings limit.`;
}

/** The characters of one offered memory's line, and of its feelings' words. CAL. */
export const REWEIGH_LINE_CHARS = 300;
export const REWEIGH_FEELINGS_CHARS = 120;

/**
 * THE SET RAN OUT (MW1b review): a store meta key, written the first time the
 * offer comes back empty, after which the reflection no longer scans for it.
 * The window is closed (`REWEIGH_WINDOW.UNTIL` is past), so a set that ran
 * out does not grow back. Set to "1" by hand, it also stops one store's
 * offer (hosted: one tenant).
 */
export const REWEIGH_DONE_KEY = "dream.reweigh.done";
