/** Run a town under one set of settings (three workers at most), and read arms against each other by person. */
import { existsSync, mkdirSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { rng } from "./rng.js";
import type { Line, Tally } from "./score.js";

export interface Arm { gen: 1 | 2; from: number; to: number; weeks?: number; sets?: readonly string[]; hold?: boolean }
export async function runTown(work: string, arm: Arm): Promise<Line[]> {
  mkdirSync(work, { recursive: true });
  const tag = `run-${String(process.pid)}-${String(Date.now())}`;
  const shards = [0, 1, 2].map((s) => {
    const out = join(work, `${tag}-${String(s)}.jsonl`);
    const cmd = [process.execPath, join(import.meta.dir, "worker.ts"), "--gen", String(arm.gen), "--from", String(arm.from), "--to", String(arm.to), "--weeks", String(arm.weeks ?? 13), "--shard", `${String(s)}/3`, "--work", work, "--out", out, ...(arm.sets ?? []).flatMap((x) => ["--set", x]), ...(arm.hold === true ? ["--hold"] : [])];
    return { out, p: Bun.spawn(cmd, { stdout: "ignore", stderr: "pipe" }) };
  });
  const lines: Line[] = [];
  for (const { out, p } of shards) {
    const err = await new Response(p.stderr).text();
    if ((await p.exited) !== 0) throw new Error(err.slice(0, 2000));
    if (existsSync(out)) { for (const l of readFileSync(out, "utf8").split("\n")) if (l !== "") lines.push(JSON.parse(l) as Line); unlinkSync(out); }
  }
  return lines.sort((a, b) => (a.id < b.id ? -1 : 1));
}

export const sum = (ls: readonly Line[], f: (l: Line) => number): number => ls.reduce((a, l) => a + f(l), 0);
export const ratio = (num: (l: Line) => number, den: (l: Line) => number) => (ls: readonly Line[]): number => sum(ls, num) / Math.max(1, sum(ls, den));
export type Stat = (ls: readonly Line[]) => number;
export const STATS: Record<string, Stat> = {
  hit: ratio((l) => l.got, (l) => l.needed),
  shownPerTurn: ratio((l) => l.shown, (l) => l.turns),
  noiseShare: ratio((l) => l.noise, (l) => l.shown),
  noisePerTurn: ratio((l) => l.noise, (l) => l.turns),
  deadShare: ratio((l) => l.dead, (l) => l.shown),
  staleRate: ratio((l) => l.staleTurns, (l) => l.changedTurns),
  staleShare: ratio((l) => l.stale, (l) => l.shown),
  ratedZero: ratio((l) => l.all.zero, (l) => l.all.n),
  ratedUseful: ratio((l) => l.all.useful, (l) => l.all.n),
  score,
};
/** One number, fixed before any tuning: per 100 turns, +1 a needed fact in view, -0.25 a noise item, -1 an outdated fact shown as current. */
export function score(ls: readonly Line[]): number { return (100 * (sum(ls, (l) => l.got) - 0.25 * sum(ls, (l) => l.noise) - sum(ls, (l) => l.stale))) / Math.max(1, sum(ls, (l) => l.turns)); }
export const mean = (k: "all" | "plain" | "tag" | "train" | "trainLifted" | "link" | "unprimed" | "seeAlso" | "holdable" | "workHome" | "workCrossing") => (ls: readonly Line[]): { n: number; zero: number; useful: number; mean: number } => {
  const t = (f: keyof Tally): number => sum(ls, (l) => l[k][f]);
  const n = t("n");
  return { n, zero: t("zero") / Math.max(1, n), useful: t("useful") / Math.max(1, n), mean: t("sum") / Math.max(1, n) };
};

/** b minus a for one stat, same people in both, with a 95% interval from resampling people. */
export function diff(a: readonly Line[], b: readonly Line[], f: Stat, reps = 2000): { d: number; lo: number; hi: number } {
  const r = rng("boot"); const n = a.length; const ds: number[] = [];
  for (let i = 0; i < reps; i++) { const ix = Array.from({ length: n }, () => r.int(0, n - 1)); ds.push(f(ix.map((j) => b[j] as Line)) - f(ix.map((j) => a[j] as Line))); }
  ds.sort((x, y) => x - y);
  return { d: f(b) - f(a), lo: ds[Math.floor(reps * 0.025)] as number, hi: ds[Math.floor(reps * 0.975)] as number };
}
if (import.meta.main) {
  const args = process.argv.slice(2);
  const opt = (k: string, d: string): string => { const i = args.indexOf(`--${k}`); return i < 0 ? d : (args[i + 1] as string); };
  const t0 = Date.now();
  const ls = await runTown(opt("work", ""), { gen: Number(opt("gen", "1")) as 1 | 2, from: Number(opt("from", "0")), to: Number(opt("to", "50")), weeks: Number(opt("weeks", "13")), sets: args.flatMap((a, i) => (a === "--set" ? [args[i + 1] as string] : [])), hold: args.includes("--hold") });
  console.log(`people ${String(ls.length)}  wall ${((Date.now() - t0) / 1000).toFixed(0)}s  cpu-s per person ${(sum(ls, (l) => l.seconds) / ls.length).toFixed(2)} (max ${Math.max(...ls.map((l) => l.seconds)).toFixed(1)})  turns/person ${(sum(ls, (l) => l.turns) / ls.length).toFixed(0)}  saves/person ${(sum(ls, (l) => l.saves) / ls.length).toFixed(0)}`);
  for (const [k, f] of Object.entries(STATS)) console.log(k.padEnd(14), f(ls).toFixed(3));
  for (const k of ["all", "unprimed", "tag", "link", "train", "trainLifted", "seeAlso"] as const) { const m = mean(k)(ls); console.log(k.padEnd(12), `n ${String(m.n)} zero ${(100 * m.zero).toFixed(1)}% useful ${(100 * m.useful).toFixed(1)}% mean ${m.mean.toFixed(2)}`); }
  console.log("ms/turn first 30% of days", (sum(ls, (l) => l.msFirst) / ls.length).toFixed(1), "last 30%", (sum(ls, (l) => l.msLast) / ls.length).toFixed(1));
  console.log("split s", Object.fromEntries((["recall", "save", "rate", "night"] as const).map((k) => [k, (sum(ls, (l) => l.split[k]) / 1000).toFixed(0)])));
  console.log("counts", Object.fromEntries(Object.keys((ls[0] as Line).counts).map((k) => [k, sum(ls, (l) => l.counts[k] as number)])), "declared", sum(ls, (l) => l.declared), "replaced", sum(ls, (l) => l.replaced), "refused", sum(ls, (l) => l.refused), "wants", sum(ls, (l) => l.needed), "changedTurns", sum(ls, (l) => l.changedTurns), "loud", sum(ls, (l) => l.loud), "loudRight", sum(ls, (l) => l.loudRight));
}
