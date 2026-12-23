/**
 * THE FOLDED MEMORY THAT MATCHED, UNDER THE SUMMARY THAT GATHERED IT
 * (2026-12-22, lightly held; `NOTES.md`, same date). In facts mode a night's
 * summary stands in the place of a folded memory the question reached, and its
 * own words are rarely the ones asked about. So under each summary shown, one
 * line more: the folded memory that matched best, whole, dated, and marked as
 * the earlier word. The page is otherwise as it was: nothing is reordered,
 * replaced or dropped for it, and no count includes it.
 *
 * WHEN UNSURE, NO LINE. Only a memory that nothing but folds was ever settled
 * over, nor over any summary it went into; that this asker may be shown; and
 * whose own sources all stand. Asked only of what the page's summaries hold,
 * best match first, up to the first that passes: never of every match.
 */
import { flattenKeepingBreaks, leftOut, unbroken } from "../../core/excerpt.js";
import { FORGOTTEN_REASONS, isFoldPair } from "../../core/recall/standing.js";
import type { ContradictionRow, RecallRow, Store } from "../../core/store/index.js";
import { localDate } from "../../core/time.js";
import { focusWithRequest } from "./deliberate.js";

/** A folded memory's words are whole up to this. */
export const FACTS_PART_CHARS = 1_200;
/** The room a longer one is cut to: the excerpt code runs on to a sentence end, to `FACTS_PART_CHARS` at most (`mostShown`). */
const PART_CUT_CHARS = 800;

/** How deep a summary's own sources are followed; deeper is not known, so not shown. */
const SOURCE_DEPTH = 8;

/** What the line under a summary says (`facts.ts#partLine`). Never a result: in no count, and not in the answer's `ids`. */
export interface FoldPart {
  readonly id: string;
  /** Its title, when neither its words nor a `part:` line above say it. */
  readonly title?: string;
  readonly words: string;
  /** Characters `words` leaves out; 0 when whole. */
  readonly cut: number;
  readonly mid?: true;
  /** A request to keep it to oneself, from what is left out (`deliberate.ts#focusWithRequest`). */
  readonly asked?: string;
  readonly learned: string | null;
  readonly occurredOn: string | null;
  readonly status: string | null;
  /** Whose own note it is, when a reader host wrote it (`FactItem.reader`). */
  readonly reader?: string;
  /** When it, or the summary it is in, went into the one above. */
  readonly foldedOn: string;
}

export interface PartInput {
  readonly store: Store;
  readonly zone: string;
  /** Every pair, those closed through another included. */
  readonly pairs: readonly ContradictionRow[];
  /** The step the page itself folds by: an earlier memory to the one that holds now. */
  readonly nowOf: ReadonlyMap<string, string>;
  /** The live rows this asker may see: none removed, held for deletion or closed to it. */
  readonly rows: ReadonlyMap<string, RecallRow>;
  readonly denied: ReadonlySet<string>;
  readonly read: (id: string) => { readonly title: string | null; readonly body: string } | null;
  readonly learnedOf: (row: RecallRow) => string | null;
  readonly readerOf: (id: string) => { readonly reader?: string };
  readonly weights: ReadonlyMap<string, number>;
  /** The folder setting and the project rule, for this asker; none at the console. */
  readonly mayShow?: (id: string) => boolean;
}

/** Letters and digits only, one space between: for "does it already say this?". */
const plain = (s: string): string => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

/**
 * For a summary on the page and the folded memories that matched (id to score),
 * the one to show under it, or null. `named`: ids a `part:` line already titles.
 * Never throws.
 */
export function partFinder(input: PartInput): (summary: string, matched: ReadonlyMap<string, number>, named: ReadonlySet<string>) => FoldPart | null {
  const { store, rows, denied } = input;
  /** Something other than a fold was settled over it. */
  const replaced = new Set<string>();
  /** It is the older of an unsettled pair, or disagrees with another: a label this one line has no room for. */
  const doubted = new Set<string>();
  const folds = new Map<string, ContradictionRow[]>();
  for (const p of input.pairs) {
    if (p.state === "unsettled") doubted.add(p.a);
    if (p.state !== "settled") continue;
    if (p.how === "open") {
      doubted.add(p.a);
      doubted.add(p.b);
    }
    if (p.over === null || p.holds === null || (p.how !== "changed" && p.how !== "corrected")) continue;
    if (!isFoldPair(p)) replaced.add(p.over);
    else if (p.via === null) folds.set(p.over, [...(folds.get(p.over) ?? []), p]);
  }

  /** The folds from `id` up to `summary`, first to last, by the page's own steps; null when anything else is on the way. */
  const chain = (id: string, summary: string): ContradictionRow[] | null => {
    const out: ContradictionRow[] = [];
    const seen = new Set<string>();
    for (let at = id; at !== summary; ) {
      if (seen.has(at)) return null;
      seen.add(at);
      const next = input.nowOf.get(at);
      const p = folds.get(at)?.find((f) => f.holds === next);
      if (next === undefined || p === undefined) return null;
      out.push(p);
      at = next;
    }
    return out.length === 0 ? null : out;
  };

  /** Every summary it ever went into, by any fold, still says what it said: live, or only forgotten. */
  const nothingSince = (id: string): boolean => {
    const seen = new Set<string>([id]);
    for (const x of seen) {
      if (replaced.has(x)) return false;
      if (!rows.has(x)) {
        const r = denied.has(x) ? undefined : store.row(x);
        if (r === undefined || !FORGOTTEN_REASONS.has(r.archived_reason ?? "")) return false;
      }
      for (const p of folds.get(x) ?? []) seen.add(p.holds as string);
    }
    return true;
  };

  /** Made from a memory since removed or held for deletion, itself or through what it was made from: it may still say that one's words. */
  const sourcesStand = (id: string, depth = 0): boolean => {
    if (depth > SOURCE_DEPTH || denied.has(id)) return false;
    const row = store.row(id);
    if (row === undefined) return false;
    const from: string[] = [];
    if (row.origin_ref !== null && row.origin_ref.startsWith("epi_")) from.push(row.origin_ref);
    const meta = JSON.parse(row.meta) as Record<string, unknown>;
    for (const key of ["mergedFrom", "sources", "cites"]) {
      const v = meta[key];
      if (Array.isArray(v)) for (const x of v) if (typeof x === "string" && x.length > 0) from.push(x.split("#")[0] as string);
    }
    return from.every((x) => sourcesStand(x, depth + 1));
  };

  return (summary, matched, named) => {
    try {
      const born = (id: string): number => rows.get(id)?.created_at ?? 0;
      const best = [...matched].sort(([a, x], [b, y]) => y - x || born(b) - born(a) || (a < b ? -1 : 1));
      for (const [id] of best) {
        const row = rows.get(id);
        if (row === undefined || row.type !== "memory" || doubted.has(id)) continue;
        const steps = chain(id, summary);
        if (steps === null || !nothingSince(id) || !sourcesStand(id)) continue;
        // Rewritten in place after it was folded: the summary above is not the later word then.
        const first = steps[0] as ContradictionRow;
        if (store.versions(id).some((v) => v.archived_at > first.created_at)) continue;
        if (input.mayShow !== undefined && !input.mayShow(id)) continue;
        const doc = input.read(id);
        const over = input.read(summary);
        if (doc === null || over === null) continue;
        const flat = flattenKeepingBreaks(doc.body.replace(/^[ \t]*#{1,6}[ \t]+/gm, ""));
        if (flat.length === 0) continue;
        // The best match is on the page already, in the summary's own words: nothing to add.
        if (plain(`${over.title ?? ""}\n${over.body}`).includes(plain(flat))) return null;
        const title = row.title ?? doc.title;
        const e = focusWithRequest(flat, input.weights, flat.length <= FACTS_PART_CHARS ? FACTS_PART_CHARS : PART_CUT_CHARS, title);
        const titled = title !== null && title.trim().length > 0 && !named.has(id) && !plain(flat).includes(plain(title));
        const cut = e.text.length === flat.length ? 0 : Math.max(1, flat.length - e.text.length);
        return {
          id,
          ...(titled ? { title: title.replace(/\s+/g, " ").trim() } : {}),
          words: unbroken(e.text),
          cut,
          ...(e.mid === true ? { mid: true as const } : {}),
          ...(e.asked === undefined ? {} : { asked: unbroken(e.asked) }),
          learned: input.learnedOf(row),
          occurredOn: row.occurred_on,
          status: row.status,
          ...input.readerOf(id),
          foldedOn: localDate((steps[steps.length - 1] as ContradictionRow).updated_at, input.zone),
        };
      }
      return null;
    } catch {
      return null;
    }
  };
}

/** What a cut one says after its words, with the id to open it by. */
export function partLeftOut(p: FoldPart): string {
  return p.cut === 0 ? "" : ` ${leftOut(p.cut, p.mid === true, p.id)}`;
}
