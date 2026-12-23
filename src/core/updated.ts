/**
 * WHEN AN OPEN ITEM OR A STATE WAS LAST WRITTEN (P8 §4, 2026-12-06; lightly
 * held). A model holding memory trusts an open item that looks complete, and
 * nothing on the line said how old its words were: "(5 days)" read as how long
 * it had been open, not as how long since anyone said anything about it. So
 * Still open, Coming up, the `still open` and `coming up` handles and a facts
 * answer say `updated 12-02` beside an open or state memory.
 *
 * **What it is:** the day the head row's words were said. The row Still open
 * lists is already the live end of its chain (`recall/standing.ts#headOf`), so
 * it is the last write anyone made of it; its day is the EARLIER of its
 * `created_at`'s local day and its `learned_on` (review of #958, as the wake's
 * `factClock` reads it), and for a write-up (`meta.secondHand`) its
 * `happened_on`, the day its stretch was lived: a deposit is written at a
 * boundary, possibly the next morning, and a write-up or a catch-up days later
 * (`mint.ts`); neither must read fresher than its words.
 *
 * A row the night wrote (a dream fold, a reflection: `dream/slices.ts#isNightRow`)
 * is not an authored write: for one, the newest authored row it replaced or
 * settled over within `NIGHT_WALK_STEPS`, else nothing, so an open item the
 * night wrote from scratch shows no label. A dream's fold carries no
 * `unresolved`, so it never shows one either. **Lane S** (the nightly sweep)
 * writes obligations at night: those should be labelled from the quoted turn's
 * time, not from this walk. Meta-only revisions (a touch, a close mark, a
 * reminder carried, a reopen) never move it. In-place body rewrites exist (a
 * chapter's summary, the starter set, a handoff, the self page), none of them
 * on an open or state row.
 *
 * **What it is not:** "last confirmed". Nothing here records that anyone
 * checked the item and found it still true; that waits for evidence-carrying
 * events (a quote, the owner's answer, a settle). The label says "updated".
 *
 * **Which memories carry it** (`carriesUpdated`): an open item (`meta.unresolved`
 * true) and a state memory — a schema element whose `meta.role` is
 * `current-state` (`schemas/`). Nothing writes current-state elements today, so
 * that half waits for them. Nothing else: a fact's learned date already says
 * when it was written.
 *
 * Reads only; never throws. No store-format change.
 */
import { isNightRow } from "./dream/slices.js";
import type { MemoryRow, Store } from "./store/index.js";
import { isDay, localDate, stampDay } from "./time.js";
import { SECOND_HAND_META_KEY, WRITTEN_UP_BY_META_KEY, isResolutionPair } from "./types.js";

/** How far back from a night-written head the walk looks for an authored row. */
const NIGHT_WALK_STEPS = 6;

type UpdatedStore = Pick<Store, "row" | "contradictionsOf" | "supersededPairs">;

/** True for a memory that carries the label: open, or a current state. Pure. */
export function carriesUpdated(meta: Readonly<Record<string, unknown>> | null | undefined): boolean {
  if (meta === null || meta === undefined) return false;
  return meta["unresolved"] === true || meta["role"] === "current-state";
}

/** `meta` as a row stores it (a JSON string), read; {} when it won't parse. */
function metaOf(raw: unknown): Record<string, unknown> {
  if (typeof raw !== "string") return typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  try {
    const m = JSON.parse(raw) as unknown;
    return typeof m === "object" && m !== null ? (m as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const written = (r: MemoryRow): number | null => (r.created_at !== null && r.created_at > 0 ? r.created_at : null);

/**
 * The row whose write is the last authored one for `id`: the row itself, or
 * for a night-written head the newest authored row under it (the walk runs
 * every depth, then takes the newest). Undefined when there is none.
 */
function authoredRow(store: UpdatedStore, id: string): MemoryRow | undefined {
  const head = store.row(id);
  if (head === undefined) return undefined;
  if (!isNightRow(head)) return written(head) === null ? undefined : head;
  let replaced: Map<string, string[]> | null = null;
  const before = (x: string): string[] => {
    if (replaced === null) {
      replaced = new Map();
      for (const p of store.supersededPairs()) replaced.set(p.by, [...(replaced.get(p.by) ?? []), p.id]);
    }
    const over = (store.contradictionsOf([x]).get(x) ?? []).filter((p) => p.state === "settled" && p.holds === x && p.over !== null && (p.how === "changed" || p.how === "corrected") && !isResolutionPair(p)).map((p) => p.over as string);
    return [...(replaced.get(x) ?? []), ...over];
  };
  const seen = new Set<string>([id]);
  let frontier = [id];
  let best: MemoryRow | undefined;
  for (let step = 0; step < NIGHT_WALK_STEPS && frontier.length > 0; step++) {
    const next: string[] = [];
    for (const x of frontier) {
      for (const y of before(x)) {
        if (seen.has(y)) continue;
        seen.add(y);
        const r = store.row(y);
        if (r === undefined) continue;
        if (isNightRow(r)) next.push(y);
        else if (written(r) !== null && (best === undefined || (written(r) ?? 0) > (written(best) ?? 0))) best = r;
      }
    }
    frontier = next;
  }
  return best;
}

/**
 * The ms of the last authored write of `id` (its row's `created_at`), or null
 * when there is none to say (no row, or only the night wrote it). Never throws.
 */
export function updatedAt(store: UpdatedStore, id: string): number | null {
  try {
    const r = authoredRow(store, id);
    return r === undefined ? null : written(r);
  } catch {
    return null;
  }
}

/**
 * The local day (`YYYY-MM-DD`) the label says, only for a memory that carries
 * it (`carriesUpdated`, read off its own row); else null: the earlier of the
 * authored row's write day and its `learned_on`. Never throws.
 */
export function updatedDay(store: UpdatedStore & Pick<Store, "zone">, id: string): string | null {
  try {
    const row = store.row(id);
    if (row === undefined || !carriesUpdated(metaOf(row.meta))) return null;
    const r = authoredRow(store, id);
    const at = r === undefined ? null : written(r);
    if (r === undefined || at === null) return null;
    let day = localDate(at, store.zone());
    if (day === "") return null;
    // Its learned day (a deposit written later), and for a write-up the day its
    // stretch was lived (`happened_on`, set only there: `mint.ts`), when earlier.
    const rm = metaOf(r.meta);
    const writtenUp = rm[SECOND_HAND_META_KEY] === true || typeof rm[WRITTEN_UP_BY_META_KEY] === "string";
    for (const d of [r.learned_on, writtenUp ? r.happened_on : null]) {
      const said = typeof d === "string" ? stampDay(d) : "";
      if (isDay(said) && said < day) day = said;
    }
    return day;
  } catch {
    return null;
  }
}
