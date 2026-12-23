/**
 * WHAT IS AHEAD, FOR THE RECALL HANDLES (2026-12-22, an experiment, lightly held; `CounterpartOptions.comingUpAhead`,
 * hosted only). `recall "coming up"` answered "Nothing dated is coming up here." while someone's sister was to visit in
 * three weeks: it looked as far as the horizon, three days. Now `coming up` lists what is within `COMING_UP_AHEAD.DAYS`
 * and counts what is after, with the nearest one's date; `still open` lists both.
 *
 * BOUNDED (review of #1129): the server's stores share one process, so at most `READ` of what is ahead is read in full,
 * nearest first off the date index, and past that a count says "at least"; at most `LISTED` are listed. What is due
 * today or overdue comes from the horizon, whole, and never falls to either.
 *
 * READS ONLY: no fire, no plain beat, no use credited, no ledger row. The same fences as before (`readCues`): a closed
 * folder's are neither listed nor counted.
 */
import type { Cue } from "./counterpart-wake-shape.js";
import { COMING_UP_AHEAD } from "./self/tunables.js";
import { addDays, aheadKey } from "./time.js";

/** What is ahead, soonest first; a month already under way by its last day. */
export const bySoonest =
  (at: string) =>
  (a: Cue, b: Cue): number =>
    aheadKey(a.due ?? "", at).localeCompare(aheadKey(b.due ?? "", at)) || (a.id < b.id ? -1 : 1);

/** Neither due today nor past: what the look-ahead and the handles' cap are about. */
export const isAhead = (c: Cue): boolean => !c.today && !c.past;

/** Words that make no difference to which plan a title names. Few: his, her, to and from all can. */
const LITTLE = new Set(["the", "is", "are", "on"]);

/** A title's words in order, for `samePlan`: every script, any length, punctuation off their ends, without `LITTLE`. */
const planWords = (title: string): string =>
  title
    .normalize("NFC")
    .toLowerCase()
    .split(/[\s\u2013\u2014]+/u)
    .map((w) => w.replace(/^[.,;:!?"'()\u2018-\u201d\u2026]+|[.,;:!?"'()\u2018-\u201d\u2026]+$/gu, ""))
    .filter((w) => w.length > 0 && !LITTLE.has(w))
    .join(" ");

/**
 * One plan saved twice, by its titles: for the same date and as often, the same words in the same order (`planWords`). A
 * word more or another order can be another plan ("for Mia", "for Mia's brother"; "Boston to Denver", "Denver to
 * Boston"), and a title cut short can hide one: then both are named.
 */
function samePlan(a: Cue, b: Cue): boolean {
  if (a.due !== b.due || a.every !== b.every || a.title.endsWith("\u2026") || b.title.endsWith("\u2026")) return false;
  const words = planWords(a.title);
  return words.length > 0 && words === planWords(b.title);
}

/**
 * THE FEW THE WAKE NAMES, of what is ahead within the look-ahead (soonest first): this reader's next `NAMED`. A plan saved
 * twice takes one place; `again` is the other saying, still counted and listed by the handles.
 */
export function namedAhead(within: readonly Cue[]): { named: Cue[]; again: Cue[] } {
  const named: Cue[] = [];
  const again: Cue[] = [];
  for (const c of within) {
    if (!c.mine) continue;
    if (named.some((n) => samePlan(n, c))) again.push(c);
    else if (named.length < COMING_UP_AHEAD.NAMED) named.push(c);
    else break;
  }
  return { named, again };
}

/** What a recall handle says of what is ahead (`comingUpAhead`): the cues it lists, and the truth about the rest. */
export interface AheadListed {
  /** Every one read within the look-ahead that isn't due today or past, listed or not. */
  readonly within: number;
  /** Those past the look-ahead, and the nearest one's date. */
  readonly far: number;
  readonly nearest: string | null;
  /** How many of them the handle lists. */
  readonly listed: number;
  /** Later ones exist that weren't read (`COMING_UP_AHEAD.READ`): the last count is "at least". */
  readonly rest: boolean;
}

/**
 * THE CUES A HANDLE LISTS: due today and past, whole; of what is ahead the nearest `COMING_UP_AHEAD.LISTED`, the few the
 * wake names always among them (another folder's nearer work can't push one out). `far`: those past the look-ahead too
 * (`still open`), or counted only (`coming up`). In the order read, what is ahead soonest first.
 */
export function listedCues(read: { readonly cues: readonly Cue[]; readonly rest: boolean }, at: string, opts: { readonly far: boolean }): { cues: Cue[]; ahead: AheadListed } {
  const until = addDays(at, COMING_UP_AHEAD.DAYS);
  const ahead = read.cues.filter(isAhead).sort(bySoonest(at));
  const far = ahead.filter((c) => (c.due ?? "") > until);
  const within = ahead.filter((c) => (c.due ?? "") <= until);
  const from = opts.far ? ahead : within;
  const pick = new Set(namedAhead(within).named);
  for (const c of from) {
    if (pick.size >= COMING_UP_AHEAD.LISTED) break;
    pick.add(c);
  }
  return {
    cues: [...read.cues.filter((c) => !isAhead(c)), ...from.filter((c) => pick.has(c))],
    ahead: { within: within.length, far: far.length, nearest: far[0]?.due ?? null, listed: pick.size, rest: read.rest },
  };
}

/** What a handle's reply says beside its list: `further` past the look-ahead, and the counts in words, each "at least" when later ones weren't read. */
export function aheadSaid(a: AheadListed, stillOpen: boolean): { atLeast: boolean; further?: { count: number; nearest: string | null; atLeast?: true }; words: string } {
  const days = `the next ${String(COMING_UP_AHEAD.DAYS)} days`;
  const n = (count: number): string => `${a.rest ? "at least " : ""}${String(count)}`;
  const all = a.within + a.far;
  const later = a.rest && all === 0 ? " There may be more later." : "";
  if (stillOpen) return { atLeast: a.rest, words: a.listed < all || (a.rest && all > 0) ? ` Of what is ahead, the nearest ${String(a.listed)} of ${n(all)}.` : later };
  const least = a.rest && a.far === 0;
  const words = [
    a.listed < a.within || (least && a.within > 0) ? ` Of what is ahead, the nearest ${String(a.listed)} of ${least ? n(a.within) : String(a.within)} in ${days}.` : "",
    a.far === 0 ? later : ` further: ${n(a.far)} after ${days}, the nearest ${a.nearest ?? "undated"}${!a.rest && all <= COMING_UP_AHEAD.LISTED ? `; recall "still open" lists ${a.far === 1 ? "it" : "them"} under comingUp` : ""}.`,
  ];
  return { atLeast: least, ...(a.far === 0 ? {} : { further: { count: a.far, nearest: a.nearest, ...(a.rest ? { atLeast: true as const } : {}) } }), words: words.join("") };
}
