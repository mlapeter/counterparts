/** The five picks of PICKS.md, each arm against its other side, same people. Plus the baseline twice, for the town's own jitter. */
import { writeFileSync } from "node:fs";
import type { Line } from "./score.js";
import { STATS, diff, mean, runTown } from "./town.js";

const args = process.argv.slice(2);
const opt = (k: string, d: string): string => { const i = args.indexOf(`--${k}`); return i < 0 ? d : (args[i + 1] as string); };
const work = opt("work", ""), gen = Number(opt("gen", "1")) as 1 | 2, from = 0, to = Number(opt("to", "50"));
const run = async (name: string, sets: string[] = [], hold = false): Promise<Line[]> => { const t = Date.now(); const l = await runTown(work, { gen, from, to, sets, hold }); console.log(`# ${name} ran in ${((Date.now() - t) / 1000).toFixed(0)}s`); return l; };
const pc = (x: { d: number; lo: number; hi: number }): string => `${(100 * x.d).toFixed(2)} [${(100 * x.lo).toFixed(2)}, ${(100 * x.hi).toFixed(2)}]`;
const show = (title: string, a: Line[], b: Line[]): void => {
  console.log(`\n${title}`);
  for (const k of ["ratedZero", "ratedUseful", "hit", "shownPerTurn", "noiseShare", "staleShare"]) { const f = STATS[k]!; console.log(`  ${k.padEnd(13)} ${(100 * f(a)).toFixed(1)} -> ${(100 * f(b)).toFixed(1)}   diff ${pc(diff(a, b, f))}`); }
  const s = diff(a, b, STATS["score"]!); console.log(`  score         ${STATS["score"]!(a).toFixed(2)} -> ${STATS["score"]!(b).toFixed(2)}   diff ${s.d.toFixed(2)} [${s.lo.toFixed(2)}, ${s.hi.toFixed(2)}]`);
};
type K = Parameters<typeof mean>[0];
const lanes = (l: Line[], a: K, b: K): void => {
  for (const k of [a, b]) { const m = mean(k)(l); console.log(`  ${k.padEnd(13)} n ${String(m.n)}  zero ${(100 * m.zero).toFixed(1)}%  useful ${(100 * m.useful).toFixed(1)}%  mean ${m.mean.toFixed(2)}`); }
  // Same lines in, a different lane read out of each.
  const z = (what: "useful" | "mean") => { const as = l.map((x) => ({ ...x, all: x[a] })), bs = l.map((x) => ({ ...x, all: x[b] })); return diff(as, bs, (q) => mean("all")(q)[what]); };
  const u = z("useful"), m = z("mean"); console.log(`  ${b} minus ${a}: useful ${pc(u)}  mean ${m.d.toFixed(2)} [${m.lo.toFixed(2)}, ${m.hi.toFixed(2)}]`);
};
const base = await run("baseline"), again = args.includes("--once") ? base : await run("baseline again");
show("JITTER: baseline against itself", base, again);
const train = await run("train 0.5", ["recall.PRIME_TRAIN_SHARE=0.5"]);
show("1. train-of-thought 0.5 -> 0", train, base); lanes(train, "unprimed", "trainLifted"); lanes(train, "unprimed", "train");
const h7 = await run("habituation 7", ["recall.HABITUATION_WINDOW_DAYS=7"]);
show("2. hold noise 7 -> 14 days", h7, base);
const see = await run("see-also on", ["recall.SEE_ALSO_NAMED_IDS=true"]);
show("3. see-also off -> on", base, see); lanes(see, "plain", "seeAlso");
const hold = await run("LT3-D hold", [], true);
show("4. shown as today -> held back", base, hold); lanes(base, "all", "holdable"); console.log("  held", hold.reduce((a, l) => a + l.held, 0));
const cross = await run("cross-project lift 1", ["recall.CROSS_PROJECT_BAR_LIFT=1"]);
show("5. extra bar for other projects' work 1 -> 1.25", cross, base); lanes(cross, "workHome", "workCrossing");
writeFileSync(opt("out", `${work}/picks-gen${String(gen)}.json`), JSON.stringify({ base, again, train, h7, see, hold, cross }));
