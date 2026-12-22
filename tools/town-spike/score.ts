/** One life's numbers. Counts only, so arms can be summed, paired and resampled by person. */
import type { LifeResult, Shown } from "./live.js";

export interface Tally { n: number; zero: number; useful: number; sum: number }
export interface Line {
  id: string; turns: number; shown: number;
  /** Turns that needed something, and how many got it. */
  needed: number; got: number;
  /** Shown, by what it truly was. */
  right: number; related: number; noise: number; stale: number; staleLabelled: number; dead: number;
  /** Turns wanting a fact that has changed, and those where the old one came up unlabelled. */
  changedTurns: number; staleTurns: number;
  loud: number; loudRight: number;
  /** Ratings of showings, the way the live reads count them. */
  all: Tally; plain: Tally; train: Tally; trainLifted: Tally; tag: Tally; link: Tally; unprimed: Tally; seeAlso: Tally; holdable: Tally; workHome: Tally; workCrossing: Tally;
  seconds: number; split: LifeResult["split"]; msFirst: number; msLast: number;
  saves: number; declared: number; replaced: number; refused: number; held: number;
  counts: Record<string, number>;
}
const tally = (xs: readonly Shown[]): Tally => ({ n: xs.length, zero: xs.filter((x) => x.score === 0).length, useful: xs.filter((x) => x.score >= 2).length, sum: xs.reduce((a, x) => a + x.score, 0) });

export function summarize(r: LifeResult): Line {
  const all = r.turns.flatMap((t) => t.shown);
  const of = (k: Shown["truth"]): number => all.filter((s) => s.truth === k).length;
  const last = Math.max(...r.turns.map((t) => t.day));
  const mean = (xs: number[]): number => (xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length);
  return {
    id: r.id, turns: r.turns.length, shown: all.length,
    needed: r.turns.reduce((a, t) => a + t.wants, 0), got: r.turns.reduce((a, t) => a + t.got, 0),
    right: of("right"), related: of("related"), noise: of("noise"), stale: of("stale"), staleLabelled: of("stale-labelled"), dead: all.filter((s) => s.dead).length,
    changedTurns: r.turns.filter((t) => t.changed).length, staleTurns: r.turns.filter((t) => t.changed && t.shown.some((s) => s.truth === "stale")).length,
    loud: all.filter((s) => s.loud).length, loudRight: all.filter((s) => s.loud && s.truth === "right").length,
    all: tally(all), plain: tally(all.filter((s) => s.via === null)), train: tally(all.filter((s) => s.primedBy === "train")), trainLifted: tally(all.filter((s) => s.primedBy === "train" && s.lifted)),
    tag: tally(all.filter((s) => s.primedBy === "tag")), link: tally(all.filter((s) => s.primedBy === "link")), unprimed: tally(all.filter((s) => s.primedBy === null && s.via === null)),
    seeAlso: tally(all.filter((s) => s.via === "see-also")), holdable: tally(all.filter((s) => s.holdable)), workHome: tally(all.filter((s) => s.work === "home")), workCrossing: tally(all.filter((s) => s.work === "crossing")),
    seconds: r.seconds, split: r.split,
    msFirst: mean(r.turns.filter((t) => t.day <= last * 0.3).map((t) => t.ms)), msLast: mean(r.turns.filter((t) => t.day >= last * 0.7).map((t) => t.ms)),
    saves: r.saves, declared: r.declared, replaced: r.replacedFacts, refused: Object.values(r.refusedSaves).reduce((a, b) => a + b, 0), held: r.held, counts: r.counts,
  };
}
