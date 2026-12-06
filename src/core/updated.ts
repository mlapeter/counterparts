/**
 * WHEN AN OPEN ITEM OR A STATE WAS LAST WRITTEN (P8 §4, 2026-12-06; lightly
 * held). A model holding memory trusts an open item that looks complete, and
 * nothing on the line said how old its words were: "(5 days)" read as how long
 * it had been open, not as how long since anyone said anything about it. So
 * Still open, Coming up, the `still open` and `coming up` handles and a facts
 * answer say `updated 12-02` beside an open or state memory.
 *
 * **What it is:** the head row's creation time — the row Still open lists is
 * already the live end of its chain (`recall/standing.ts#headOf`), so its
 * `created_at` is the last write anyone made of it. A row the night wrote (a
 * dream fold, a reflection: `dream/slices.ts#isNightRow`) is not an authored
 * write: for one, the newest authored row it replaced or settled over, else
 * nothing, so an open item the night wrote from scratch shows no label. A
 * dream's fold carries no `unresolved`, so it never shows one either. Meta-only
 * revisions (a touch, a close mark, a reminder carried) never move it; they
 * don't change what the item says. The one in-place body rewrite today is a
 * chapter's summary, never an open item, so `created_at` is the last write.
 *
 * **What it is not:** "last confirmed". Nothing here records that anyone
 * checked the item and found it still true; that waits for evidence-carrying
 * events (a quote, the owner's answer, a settle). The label says "updated".
 *
 * **Which memories carry it** (`carriesUpdated`): an open item (`meta.unresolved`
 * true) and a state memory — a schema element whose `meta.role` is
 * `current-state` (`schemas/`). Nothing else: a fact's learned date already
 * says when it was written.
 *
 * Reads only; never throws. No store-format change: `created_at`, the
 * superseded pairs and the contradiction pairs are all there already.
 */
import { isNightRow } from "./dream/slices.js";
import type { Store } from "./store/index.js";
import { localDate } from "./time.js";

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

/**
 * The ms of the last authored write of `id` (see above), or null when there is
 * none to say (no row, or only the night wrote it). Never throws.
 */
export function updatedAt(store: UpdatedStore, id: string): number | null {
  try {
    const head = store.row(id);
    if (head === undefined) return null;
    if (!isNightRow(head)) return head.created_at !== null && head.created_at > 0 ? head.created_at : null;
    // The night wrote the head: what it gathered or replaced, newest authored first.
    let replaced: Map<string, string[]> | null = null;
    const before = (x: string): string[] => {
      if (replaced === null) {
        replaced = new Map();
        for (const p of store.supersededPairs()) replaced.set(p.by, [...(replaced.get(p.by) ?? []), p.id]);
      }
      const over = (store.contradictionsOf([x]).get(x) ?? []).filter((p) => p.state === "settled" && p.holds === x && p.over !== null && (p.how === "changed" || p.how === "corrected")).map((p) => p.over as string);
      return [...(replaced.get(x) ?? []), ...over];
    };
    const seen = new Set<string>([id]);
    let frontier = [id];
    let best: number | null = null;
    for (let step = 0; step < NIGHT_WALK_STEPS && frontier.length > 0; step++) {
      const next: string[] = [];
      for (const x of frontier) {
        for (const y of before(x)) {
          if (seen.has(y)) continue;
          seen.add(y);
          const r = store.row(y);
          if (r === undefined) continue;
          if (isNightRow(r)) next.push(y);
          else if (r.created_at !== null && r.created_at > 0 && (best === null || r.created_at > best)) best = r.created_at;
        }
      }
      // An authored row found at this depth is the newest the night stood on: no deeper look.
      if (best !== null) break;
      frontier = next;
    }
    return best;
  } catch {
    return null;
  }
}

/**
 * The local day (`YYYY-MM-DD`) of `updatedAt`, only for a memory that carries
 * the label (`carriesUpdated`, read off its own row); else null. Never throws.
 */
export function updatedDay(store: UpdatedStore & Pick<Store, "zone">, id: string): string | null {
  try {
    const row = store.row(id);
    if (row === undefined || !carriesUpdated(metaOf(row.meta))) return null;
    const at = updatedAt(store, id);
    if (at === null) return null;
    const day = localDate(at, store.zone());
    return day === "" ? null : day;
  } catch {
    return null;
  }
}
