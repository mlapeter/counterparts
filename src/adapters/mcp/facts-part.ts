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
 *
 * NEVER AN OLD STATE AS THE ONLY WORD: when a newer memory in the same summary
 * matched too, the line names it, dated, after the best match's words. The two
 * go together or not at all. When that newer one was itself changed since, what
 * holds now is named for it; when it is in dispute, or what holds now may not be
 * shown, there is no line.
 */
import { isNightRow } from "../../core/dream/slices.js";
import { flattenKeepingBreaks, leftOut, unbroken } from "../../core/excerpt.js";
import { FORGOTTEN_REASONS, isFoldPair } from "../../core/recall/standing.js";
import { STOPWORDS } from "../../core/recall/reference.js";
import { tokenize } from "../../core/store/index.js";
import type { ContradictionRow, RecallRow, Store } from "../../core/store/index.js";
import { addDays, parseCalendarDate } from "../../core/time.js";
import { isResolutionPair } from "../../core/types.js";
import { focusWithRequest } from "./deliberate.js";

/** A folded memory's words are whole up to this. */
export const FACTS_PART_CHARS = 1_200;
/** The room a longer one is cut to: the excerpt code runs on to a sentence end, to `FACTS_PART_CHARS` at most (`mostShown`). */
const PART_CUT_CHARS = 800;
/** The newer one beside it: its opening, in about this many characters, where its title says little. */
const LATER_CHARS = 90;
/** A title with fewer content words than this says little ("Robin's new job"). */
const TITLE_SAYS = 4;
/** One about a time more than this many days before the first was learned isn't later than it (an old job, told afterwards). */
const LATER_SLACK_DAYS = 30;
/** The page's own bound on a chain of folds (`facts.ts`, "current first"). */
const CHAIN_STEPS = 8;

/** Whose word it is and when, as any result's own lines say it. */
export interface PartFacts {
  readonly id: string;
  readonly saidBy: string | null;
  readonly status: string | null;
  readonly learned: string | null;
  readonly occurredOn: string | null;
  /** Whose own note it is, when a reader host wrote it (`FactItem.reader`). */
  readonly reader?: string;
  /** A `part:` line above already gives its id. */
  readonly named: boolean;
}

/** Words shown of one: how many characters they leave out, and a request among those (`deliberate.ts#focusWithRequest`). */
interface PartWords {
  readonly words: string;
  /** 0 when whole. */
  readonly cut: number;
  readonly mid?: true;
  readonly asked?: string;
}

/** What the line under a summary says (`facts.ts#partLine`). Never a result: in no count, and not in the answer's `ids`. */
export interface FoldPart extends PartFacts, PartWords {
  /** Its title, when neither its words nor a `part:` line above say it. */
  readonly title?: string;
  /** The best match of the others from after this one: its title, or its opening; and how many more there are. */
  readonly later?: PartFacts & PartWords & { readonly more: number };
}

export interface PartInput {
  readonly store: Store;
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

/** For a memory not among the matches of the summary it went into. */
export interface Reached {
  /** Its own score for the question, when that passes the page's bar; else null. */
  readonly score: (id: string) => number | null;
  /** May it stand where this summary stands: inside the window, or on its block's side of it? */
  readonly within: (id: string) => boolean;
}

/** Letters and digits only, one space between: for "does it already say this?". */
const plain = (s: string): string => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

/**
 * For a summary on the page and the folded memories that matched (id to score),
 * the one to show under it, or null. `named`: ids a `part:` line already titles.
 * `at`: what the page knows of a memory it put elsewhere.
 * Never throws.
 */
export function partFinder(input: PartInput): (summary: string, matched: ReadonlyMap<string, number>, named: ReadonlySet<string>, at: Reached) => FoldPart | null {
  const { store, rows, denied } = input;
  /** What was settled over it last, other than by a fold. */
  const replaced = new Map<string, string>();
  const settledAt = new Map<string, number>();
  /** It is the older of an unsettled pair, or disagrees with another: a label this one line has no room for. */
  const doubted = new Set<string>();
  /** Either side of a pair nobody has settled, or settled as open. */
  const disputes = new Map<string, ContradictionRow[]>();
  const folds = new Map<string, ContradictionRow[]>();
  /** What went into each summary, by any fold. */
  const inside = new Map<string, string[]>();
  for (const p of input.pairs) {
    if (p.state === "unsettled" || (p.state === "settled" && p.how === "open")) for (const x of [p.a, p.b]) disputes.set(x, [...(disputes.get(x) ?? []), p]);
    if (p.state === "unsettled") doubted.add(p.a);
    if (p.state !== "settled") continue;
    if (p.how === "open") {
      doubted.add(p.a);
      doubted.add(p.b);
    }
    if (p.over === null || p.holds === null) continue;
    // A problem fixed since, its fix still there: this one line has no room to say so.
    if (isResolutionPair(p)) {
      if (store.row(p.holds)?.archived === 0) doubted.add(p.over);
      continue;
    }
    if (!isFoldPair(p)) {
      // A settled pair's `updated_at` is when it was settled.
      if (p.updated_at < (settledAt.get(p.over) ?? 0)) continue;
      settledAt.set(p.over, p.updated_at);
      replaced.set(p.over, p.holds);
    }
    else {
      folds.set(p.over, [...(folds.get(p.over) ?? []), p]);
      inside.set(p.holds, [...(inside.get(p.holds) ?? []), p.over]);
    }
  }

  /** The folds from `id` up to `summary`, first to last, by the page's own steps; null when anything else is on the way. */
  const chain = (id: string, summary: string): ContradictionRow[] | null => {
    const out: ContradictionRow[] = [];
    let at = id;
    for (let i = 0; i < CHAIN_STEPS && at !== summary; i += 1) {
      const next = input.nowOf.get(at);
      const p = folds.get(at)?.find((f) => f.holds === next);
      if (next === undefined || p === undefined) return null;
      out.push(p);
      at = next;
    }
    return at === summary ? out : null;
  };

  /** Every summary it ever went into, by any fold, still says what it said: live, or only forgotten. */
  const nothingSince = (id: string): boolean => {
    const seen = new Set<string>([id]);
    for (const x of seen) {
      if (replaced.has(x)) return false;
      if (!rows.has(x)) {
        if (!FORGOTTEN_REASONS.has(store.row(x)?.archived_reason ?? "")) return false;
      }
      for (const p of folds.get(x) ?? []) seen.add(p.holds as string);
    }
    return true;
  };

  /** Nothing it was made from, however far back, was since removed or held for deletion: it may still say that one's words. */
  const sourcesStand = (id: string): boolean => {
    const from = new Set<string>([id]);
    for (const x of from) {
      const row = denied.has(x) ? undefined : store.row(x);
      if (row === undefined) return false;
      if (row.origin_ref !== null && row.origin_ref.startsWith("epi_")) from.add(row.origin_ref);
      const meta = JSON.parse(row.meta) as Record<string, unknown>;
      for (const key of ["mergedFrom", "sources", "cites"]) {
        const v = meta[key];
        // A chapter is cited as `epi_…#N`.
        if (Array.isArray(v)) for (const y of v) from.add(String(y).split("#")[0] as string);
      }
    }
    return true;
  };

  /** Is there a newer word on it than the summary's: something settled over it or a summary it went into, or its own text rewritten since? */
  const movedOn = (id: string): boolean => {
    const seen = new Set<string>([id]);
    for (const x of seen) {
      if (replaced.has(x)) return true;
      for (const p of folds.get(x) ?? []) seen.add(p.holds as string);
    }
    return rewritten(id, folds.get(id)?.[0]);
  };
  const rewritten = (id: string, fold: ContradictionRow | undefined): boolean => fold !== undefined && store.versions(id).some((v) => v.archived_at > fold.created_at);

  /** This asker may see it, and nothing it was made from is gone. */
  const opens = new Map<string, boolean>();
  const open = (id: string): boolean => {
    const known = opens.get(id) ?? (sourcesStand(id) && (input.mayShow === undefined || input.mayShow(id)));
    opens.set(id, known);
    return known;
  };

  /**
   * Saved after `than`, and not about a time well before `than` was learned.
   * Never by `than`'s event date: a trip still to come is cancelled before it.
   */
  const isLater = (x: RecallRow, than: RecallRow): boolean => {
    if ((x.created_at ?? 0) <= (than.created_at ?? 0)) return false;
    const at = parseCalendarDate(x.occurred_on);
    const learned = input.learnedOf(than);
    return at === null || learned === null || at.last >= addDays(learned, -LATER_SLACK_DAYS);
  };

  /**
   * What holds now for one that has moved on: its last replacement, itself, even
   * if folded since (that summary can be about something else); its own text when
   * rewritten in place. Null when neither, or when replacements go round.
   */
  const holder = (id: string): string | null => {
    let x = id;
    for (let i = 0; i < CHAIN_STEPS; i += 1) {
      const next = replaced.get(x);
      if (next === undefined) return x !== id || rewritten(x, folds.get(x)?.[0]) ? x : null;
      x = next;
    }
    return null;
  };

  /** A chapter's own text, or a night's: not a memory that can hold in place of another. */
  const isEntry = (row: RecallRow): boolean =>
    row.type !== "memory" || row.source === "episode" || isNightRow(row) || typeof (JSON.parse(store.row(row.id)?.meta ?? "{}") as Record<string, unknown>)["episodeId"] === "string";

  /**
   * Those to name after `id`, and their scores: each later one that matched, or
   * what holds now for it, at the score of the match. Null when one is in
   * dispute, or what holds now may not be named: no line then. One this asker
   * may not see gives no sign.
   */
  const laterThan = (id: string, than: RecallRow, summary: string, matched: ReadonlyMap<string, number>, at: Reached): Map<string, number> | null => {
    const out = new Map<string, number>();
    const add = (x: string, score: number): unknown => out.set(x, Math.max(score, out.get(x) ?? 0));
    const seen = new Set<string>([summary]);
    for (const s of seen) for (const x of inside.get(s) ?? []) seen.add(x);
    seen.delete(summary);
    for (const x of seen) {
      const row = rows.get(x) ?? (denied.has(x) ? undefined : store.row(x));
      if (row === undefined || !isLater(row, than)) continue;
      const score = matched.get(x) ?? at.score(x);
      if (score === null || !open(x)) continue;
      if (disputes.has(x)) return null;
      if (!movedOn(x)) {
        if (matched.has(x) && passes(x, summary) !== null && input.read(x) !== null) add(x, score);
        continue;
      }
      const now = holder(x);
      if (now === summary || now === id) continue;
      const held = now === null ? undefined : rows.get(now);
      // A correction also flags the summary its part went into: that says the summary is behind, not this one.
      if (held === undefined || isEntry(held) || (disputes.get(held.id) ?? []).some((p) => p.state !== "unsettled" || p.a !== summary) || !isLater(held, than) || !at.within(held.id) || !open(held.id) || input.read(held.id) === null) return null;
      add(held.id, score);
    }
    return out;
  };

  /** Its folds up to `summary`, when it may be shown under it; else null. */
  const passes = (id: string, summary: string): ContradictionRow[] | null => {
    if (doubted.has(id)) return null;
    const steps = chain(id, summary);
    const first = steps?.[0];
    if (steps === null || first === undefined || !nothingSince(id)) return null;
    // Rewritten in place after it was folded: the summary above is not the later word then.
    return !rewritten(id, first) && open(id) ? steps : null;
  };

  const flatOf = (body: string): string => flattenKeepingBreaks(body.replace(/^[ \t]*#{1,6}[ \t]+/gm, ""));
  const wordsOf = (flat: string, weights: ReadonlyMap<string, number>, limit: number, title: string | null): PartWords => {
    const e = focusWithRequest(flat, weights, limit, title);
    return {
      words: unbroken(e.text),
      cut: e.text.length === flat.length ? 0 : Math.max(1, flat.length - e.text.length),
      ...(e.mid === true ? { mid: true as const } : {}),
      ...(e.asked === undefined ? {} : { asked: unbroken(e.asked) }),
    };
  };
  const factsOf = (row: RecallRow, named: ReadonlySet<string>): PartFacts => ({
    id: row.id,
    saidBy: row.said_by,
    status: row.status,
    learned: input.learnedOf(row),
    occurredOn: row.occurred_on,
    ...input.readerOf(row.id),
    named: named.has(row.id),
  });

  return (summary, matched, named, at) => {
    try {
      const over = input.read(summary);
      const born = (id: string): number => rows.get(id)?.created_at ?? 0;
      const newest = (a: string, b: string): number => born(b) - born(a) || (a < b ? -1 : 1);
      const best = [...matched].sort(([a, x], [b, y]) => y - x || newest(a, b));
      for (const [id] of best) {
        const row = rows.get(id);
        const steps = passes(id, summary);
        const doc = steps === null ? null : input.read(id);
        if (row === undefined || steps === null || doc === null || over === null) continue;
        const flat = flatOf(doc.body);
        // The best match is on the page already, in the summary's own words: nothing to add.
        if (plain(`${over.title ?? ""}\n${over.body}`).includes(plain(flat))) return null;
        const title = row.title ?? doc.title;
        const titled = title !== null && title.trim().length > 0 && !named.has(id) && !plain(flat).includes(plain(title));
        const after = laterThan(id, row, summary, matched, at);
        if (after === null) return null;
        // The highest score, the newest on ties.
        const later = [...after].sort(([a, x], [b, y]) => y - x || newest(a, b)).map(([x]) => x);
        return {
          ...factsOf(row, named),
          ...(titled ? { title: title.replace(/\s+/g, " ").trim() } : {}),
          ...wordsOf(flat, input.weights, flat.length <= FACTS_PART_CHARS ? FACTS_PART_CHARS : PART_CUT_CHARS, title),
          ...(later[0] === undefined ? {} : { later: { ...laterOf(later[0], named), more: later.length - 1 } }),
        };
      }
      return null;
    } catch {
      return null;
    }
  };

  /** The later one, short: its title when that says something, else its opening. */
  function laterOf(id: string, named: ReadonlySet<string>): PartFacts & PartWords {
    const row = rows.get(id) as RecallRow;
    const doc = input.read(id) as { readonly title: string | null; readonly body: string };
    const title = (row.title ?? doc.title ?? "").replace(/\s+/g, " ").trim();
    const says = new Set(tokenize(title).filter((t) => !STOPWORDS.has(t))).size >= TITLE_SAYS;
    return { ...factsOf(row, named), ...(says ? { words: title, cut: 0 } : wordsOf(flatOf(doc.body), new Map(), LATER_CHARS, null)) };
  }
}

/** After its words: what a cut one leaves out, with the id to open it by; and the id of any that no line above gives. */
export function partTail(p: PartFacts & PartWords): string {
  const asked = p.asked === undefined ? "" : ` ${p.asked}`;
  return p.cut > 0 ? ` ${leftOut(p.cut, p.mid === true, p.id)}${asked}` : p.named ? "" : ` · ${p.id}`;
}
