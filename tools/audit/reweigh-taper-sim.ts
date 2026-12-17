/**
 * THE RE-WEIGH'S TAPER, SIMULATED (MW1b follow-up, 2026-12-17) — on a COPY of
 * a store, never the live one (it opens the store as any reader does, so it may
 * write the open's own bookkeeping; it changes no memory). No model: the writer's answers
 * are noise, so this plays only the offer schedule each rule would make, night
 * by night, through the night's own planner (`dream/reweigh.ts#planReweigh`).
 * Prints counts only, never a memory's words or ids.
 *
 *   bun tools/audit/reweigh-taper-sim.ts <copy store dir> [--nights 60] [--history 28]
 *
 * The set is the one `reflect.ts#reweighOffer` builds (showable, about me or
 * us, a core kind, not core, not demoted, learned in the window, every feeling
 * at its word's default, under the fast lane's 0.6, never offered by a
 * finished reflection), less the night-scope filter the night alone knows.
 *
 * Future returns are unknown, so two projections, both from the last
 * `--history` lived days of the set's returns that came at least the fast
 * lane's gap after the making (a real "came back", not a new memory's
 * next-day use):
 *   - `same`: those very returns replayed `--history` days later (the same
 *     memories come back);
 *   - `rate` (the headline): any memory in the set comes back on a day with
 *     the observed per-memory daily rate, by source; the mean of `--runs`
 *     seeded runs.
 * Both sources make a memory spaced (the lane counts a reflection's
 * citation); `on-return` reads the `awake` ones only. One night a lived day.
 */
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, sep } from "node:path";

import { REWEIGH_TAPERS, inReweighWindow, onlyDefaultFeelings, planReweigh, reweighOf } from "../../src/core/dream/reweigh.js";
import type { ReweighCandidate, ReweighTaper } from "../../src/core/dream/reweigh.js";
import { DREAM_TUNABLES } from "../../src/core/dream/tunables.js";
import { TUNABLES as PHYSICS, emotionalIntensity } from "../../src/core/physics/index.js";
import { aboutMe } from "../../src/core/sleep/consolidate.js";
import { Store } from "../../src/core/store/index.js";
import { DEFAULT_DATA_DIR_NAME, FORBIDDEN_ROOT_NAMES } from "../../src/core/store/paths.js";

const args = process.argv.slice(2);
const dirArg = args.find((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1]!.startsWith("--")));
const flag = (name: string, d: number): number => {
  const i = args.indexOf(name);
  return i >= 0 ? Number(args[i + 1]) : d;
};
if (dirArg === undefined) {
  console.error("usage: bun tools/audit/reweigh-taper-sim.ts <copy store dir> [--nights 60] [--history 28]");
  process.exit(2);
}
const dir = realpathSync(dirArg);
for (const live of [DEFAULT_DATA_DIR_NAME, ...FORBIDDEN_ROOT_NAMES].map((n) => join(homedir(), n))) {
  let liveReal = live;
  try {
    liveReal = realpathSync(live);
  } catch {
    /* absent */
  }
  if (dir === liveReal || dir.startsWith(liveReal + sep)) {
    console.error(`refusing ${dir}: it is under ${liveReal}. Copy the store somewhere else first.`);
    process.exit(2);
  }
}
const NIGHTS = flag("--nights", 60);
const HISTORY = flag("--history", 28);
const RUNS = flag("--runs", 200);
const GAP = PHYSICS.CORE_FAST_GAP_DAYS;

interface Row {
  readonly c: ReweighCandidate;
  readonly birth: number;
  /** Projected returns: lived day → sources. */
  readonly future: ReadonlyMap<number, ReadonlySet<string>>;
}

/** A small seeded generator (mulberry32), so a run repeats. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const store = Store.open({ dir });
let rows: Row[] = [];
let today = 0;
/** The lived day of the newest finished reflection: night one's "since". */
let lastReflected: number | null = null;
let historyReturns = { awake: 0, reflection: 0, memories: 0 };
try {
  today = store.livedDay();
  const denied = new Set(store.deniedIds());
  const finished = store.reflections({ limit: 100_000 }).filter((r) => r.state === "reflected");
  for (const r of finished) lastReflected = lastReflected === null || r.day > lastReflected ? r.day : lastReflected;
  const offered = new Set(finished.flatMap((r) => [...(reweighOf(JSON.parse(r.detail ?? "{}") as Record<string, unknown>)?.offered ?? [])]));
  const backIn = new Set<string>();
  for (const mid of store.list({ type: "memory", archived: false })) {
    if (offered.has(mid) || denied.has(mid)) continue;
    const row = store.row(mid);
    if (row === undefined || row.promoted_identity === 1 || row.source === "dreamed" || row.source === "reflection" || row.source === "told") continue;
    if (row.archived === 1 || row.superseded_by !== null || row.protected === 1 || row.body === "" || !inReweighWindow(row.learned_on)) continue;
    if (emotionalIntensity(store.physicsOf(mid)) >= PHYSICS.CORE_FAST_FEELING) continue;
    if (!aboutMe(store, row) || store.coreDemoted(mid)) continue;
    if (!onlyDefaultFeelings(store.feelingsFor(mid))) continue;
    const returns = store.returnsOf(mid);
    const awake = returns.reduce<number | null>((d, x) => (x.source === "awake" && (d === null || x.day > d) ? x.day : d), null);
    const future = new Map<number, Set<string>>();
    for (const x of returns) {
      if (x.source !== "awake" && x.source !== "reflection") continue;
      if (x.day <= today - HISTORY || x.day - row.birth_day < GAP) continue;
      const at = x.day + HISTORY;
      future.set(at, new Set([...(future.get(at) ?? []), x.source]));
      historyReturns = { ...historyReturns, [x.source]: historyReturns[x.source as "awake" | "reflection"] + 1 };
      backIn.add(mid);
    }
    const last = row.last_return_day ?? null;
    rows.push({
      c: { id: mid, spaced: last !== null && last - row.birth_day >= GAP, uses: row.uses, createdAt: row.created_at ?? 0, birthDay: row.birth_day, awakeReturnDay: awake },
      birth: row.birth_day,
      future,
    });
  }
  historyReturns.memories = backIn.size;
} finally {
  store.close();
}

interface NightLine {
  readonly night: number;
  readonly offered: number;
  readonly couldCross: number;
}

type Returns = (r: Row, day: number) => ReadonlySet<string> | undefined;

function simulate(taper: ReweighTaper, returnsOn: Returns): { nights: NightLine[]; endedOn: number | null; offered: number; couldCross: number; left: number } {
  const state = new Map(rows.map((r) => [r.c.id, { ...r.c }]));
  const done = new Set<string>();
  const nights: NightLine[] = [];
  let began: number | null = null;
  let since: number | null = lastReflected;
  let endedOn: number | null = null;
  for (let n = 1; n <= NIGHTS; n++) {
    // A night opens the next lived day (the store's day is today's until it runs).
    const day = today + n;
    // The day's projected returns, before its night (today's are on the rows already).
    if (n > 1) {
      for (const r of rows) {
        const src = returnsOn(r, day);
        if (src === undefined) continue;
        const s = state.get(r.c.id)!;
        state.set(r.c.id, { ...s, spaced: s.spaced || day - r.birth >= GAP, awakeReturnDay: src.has("awake") ? day : s.awakeReturnDay ?? null });
      }
    }
    const pool = [...state.values()].filter((c) => !done.has(c.id));
    const plan = planReweigh({
      taper,
      cap: DREAM_TUNABLES.REWEIGH_PER_NIGHT,
      taperCap: DREAM_TUNABLES.REWEIGH_TAPER_CAP,
      returnDays: DREAM_TUNABLES.REWEIGH_RETURN_DAYS,
      gapDays: GAP,
      pool,
      heldBack: 0,
      today: day,
      began,
      since,
    });
    if (plan.done) {
      endedOn = n;
      break;
    }
    if (plan.ids.length > 0 || plan.markEmpty) began = began ?? day;
    since = day;
    for (const id of plan.ids) done.add(id);
    nights.push({ night: n, offered: plan.ids.length, couldCross: plan.ids.filter((id) => state.get(id)!.spaced).length });
  }
  return {
    nights,
    endedOn,
    offered: done.size,
    couldCross: nights.reduce((a, x) => a + x.couldCross, 0),
    left: rows.length - done.size,
  };
}

/** The per-night offers, run-length: "12/12, 12/5, 4/0x23" (offered/could cross). */
function runs(nights: readonly NightLine[]): string {
  const out: string[] = [];
  let prev = "";
  let count = 0;
  for (const x of nights) {
    const k = `${String(x.offered)}/${String(x.couldCross)}`;
    if (k === prev) count += 1;
    else {
      if (prev !== "") out.push(count > 1 ? `${prev}x${String(count)}` : prev);
      prev = k;
      count = 1;
    }
  }
  if (prev !== "") out.push(count > 1 ? `${prev}x${String(count)}` : prev);
  return out.join(", ");
}

const same: Returns = (r, day) => r.future.get(day);
const perDay = (n: number): number => (rows.length === 0 ? 0 : n / (rows.length * HISTORY));
const pAwake = perDay(historyReturns.awake);
const pReflection = perDay(historyReturns.reflection);
const mean = (xs: readonly number[]): number => Math.round((xs.reduce((a, x) => a + x, 0) / Math.max(1, xs.length)) * 10) / 10;

const out: Record<string, unknown> = {
  day: today,
  set: rows.length,
  spacedNow: rows.filter((r) => r.c.spaced).length,
  history: { days: HISTORY, ...historyReturns, perMemoryDaily: { awake: Math.round(pAwake * 1e4) / 1e4, reflection: Math.round(pReflection * 1e4) / 1e4 } },
  rules: Object.fromEntries(
    REWEIGH_TAPERS.map((t) => {
      const s = simulate(t, same);
      const many = Array.from({ length: RUNS }, (_, k) => {
        const g = rng(1000 + k);
        const drawn = new Map<string, Set<string>>();
        return simulate(t, (r, day) => {
          const key = `${r.c.id}@${String(day)}`;
          let got = drawn.get(key);
          if (got === undefined) {
            got = new Set<string>();
            if (g() < pAwake) got.add("awake");
            if (g() < pReflection) got.add("reflection");
            drawn.set(key, got);
          }
          return got.size === 0 ? undefined : got;
        });
      });
      const ended = many.map((x) => x.endedOn ?? NIGHTS + 1);
      return [
        t,
        {
          rate: {
            endedOnNight: mean(ended),
            offered: mean(many.map((x) => x.offered)),
            couldCrossWhenOffered: mean(many.map((x) => x.couldCross)),
            neverOffered: mean(many.map((x) => x.left)),
            nightsWithOffer: mean(many.map((x) => x.nights.filter((y) => y.offered > 0).length)),
            firstRun: runs(many[0]?.nights ?? []),
          },
          same: { endedOnNight: s.endedOn, offered: s.offered, couldCrossWhenOffered: s.couldCross, neverOffered: s.left, perNight: runs(s.nights) },
        },
      ];
    }),
  ),
};
console.log(JSON.stringify(out, null, 2));
