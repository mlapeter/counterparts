/**
 * THE RE-WEIGH, MEASURED (MW1b, 2026-12-16) — on a COPY of a store, never the
 * live one. Prints counts and ids only, never a memory's words.
 *
 *   bun tools/audit/reweigh-measure.ts <copy store dir> [--bands <out.json>] [--reflections rfl_a,rfl_b]
 *
 * What it reads, through the same functions the night uses:
 *   - me/us rows at an intensity of 0.6 or more, and stored feelings at 0.6+;
 *   - fast-lane eligibles: core-eligible, not core, `stronglyFelt` (door as
 *     the store has it) and back at least `CORE_FAST_GAP_DAYS` after birth;
 *   - how many would cross at the next consolidation (`promotionEligibility`
 *     with the lanes' context), against `CORE_MAX_PER_SLEEP`;
 *   - the identity count, bands, archived;
 *   - the re-weigh set as the reflection would build it (offered ever, left);
 *   - with --reflections: what each re-weigh offer got back — levelled
 *     (and the level a strength reads as), sent without a level, passed.
 * --bands writes {id: band|archived} for a before/after diff.
 */
import { realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, sep } from "node:path";

import { inReweighWindow, onlyDefaultFeelings, reweighOf } from "../../src/core/dream/reweigh.js";
import { TUNABLES as PHYSICS, emotionalIntensity, promotionEligibility } from "../../src/core/physics/index.js";
import { acceptsReflectedFeeling, aboutMe, coreContextFor, stronglyFelt } from "../../src/core/sleep/consolidate.js";
import { TUNABLES as SLEEP } from "../../src/core/sleep/tunables.js";
import { Store, defaultStrength, levelStrength, FEELING_LEVELS } from "../../src/core/store/index.js";
import { DEFAULT_DATA_DIR_NAME, FORBIDDEN_ROOT_NAMES } from "../../src/core/store/paths.js";

const args = process.argv.slice(2);
const dirArg = args.find((a) => !a.startsWith("--"));
const flag = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
if (dirArg === undefined) {
  console.error("usage: bun tools/audit/reweigh-measure.ts <copy store dir> [--bands out.json] [--reflections ids]");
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

const store = Store.open({ dir });
try {
  const day = store.livedDay();
  const reflected = acceptsReflectedFeeling(store);
  const denied = new Set(store.deniedIds());
  const offeredEver = new Set(
    store
      .reflections({ limit: 100_000 })
      .filter((r) => r.state === "reflected")
      .flatMap((r) => [...(reweighOf(JSON.parse(r.detail ?? "{}") as Record<string, unknown>)?.offered ?? [])]),
  );
  const out = {
    day,
    acceptsReflectedFeeling: reflected,
    meUsAt06: 0,
    feelingsAt06: 0,
    identity: 0,
    fastEligible: 0,
    wouldCross: 0,
    wouldCrossByLane: {} as Record<string, number>,
    capBinds: false,
    bands: {} as Record<string, number>,
    archived: 0,
    reweighSet: 0,
    reweighSpaced: 0,
    reweighOfferedEver: offeredEver.size,
  };
  const bandsOut: Record<string, string> = {};
  for (const r of store.list({ type: "memory", archived: true })) bandsOut[r] = "archived";
  for (const mid of store.list({ type: "memory", archived: false })) {
    if (denied.has(mid)) continue;
    const row = store.row(mid);
    if (row === undefined) continue;
    bandsOut[mid] = row.band;
    out.bands[row.band] = (out.bands[row.band] ?? 0) + 1;
    if (row.promoted_identity === 1) out.identity += 1;
    const feelings = store.feelingsFor(mid);
    out.feelingsAt06 += feelings.filter((f) => f.strength >= 0.6 - 1e-9).length;
    const about = row.about ?? null;
    const I = emotionalIntensity(store.physicsOf(mid));
    if ((about === "me" || about === "us") && I >= 0.6 - 1e-9) out.meUsAt06 += 1;
    if (row.source === "dreamed" || row.source === "reflection") continue;
    let eligible = false;
    try {
      eligible = aboutMe(store, row) && !store.coreDemoted(mid);
    } catch {
      eligible = false;
    }
    if (!eligible || row.promoted_identity === 1) continue;
    const last = row.last_return_day ?? null;
    const spaced = last !== null && last - row.birth_day >= PHYSICS.CORE_FAST_GAP_DAYS;
    if (spaced && stronglyFelt(store, mid, reflected)) out.fastEligible += 1;
    const v = promotionEligibility(store.physicsOf(mid), coreContextFor(store, row, day, { acceptsReflectedFeeling: reflected }));
    if (v.eligible) {
      out.wouldCross += 1;
      const lane = v.lane ?? "none";
      out.wouldCrossByLane[lane] = (out.wouldCrossByLane[lane] ?? 0) + 1;
    }
    if (inReweighWindow(row.learned_on) && I < PHYSICS.CORE_FAST_FEELING && onlyDefaultFeelings(feelings) && !offeredEver.has(mid)) {
      out.reweighSet += 1;
      if (spaced) out.reweighSpaced += 1;
    }
  }
  out.archived = Object.values(bandsOut).filter((b) => b === "archived").length;
  out.capBinds = out.wouldCross > SLEEP.CORE_MAX_PER_SLEEP;
  const bandsFile = flag("--bands");
  if (bandsFile !== undefined) writeFileSync(bandsFile, JSON.stringify(bandsOut));

  // What each offer got back.
  const rids = (flag("--reflections") ?? "").split(",").filter((x) => x.length > 0);
  const answers: Record<string, unknown>[] = [];
  const levelOf = (f: { strength: number; core: string; emotion: string; other_word: string | null }): string => {
    let best = "ordinary";
    let gap = Infinity;
    for (const l of FEELING_LEVELS) {
      const g = Math.abs(levelStrength(l, f.core, f.emotion, f.other_word) - f.strength);
      if (g < gap) {
        gap = g;
        best = l;
      }
    }
    return best;
  };
  for (const rid of rids) {
    const r = store.reflection(rid);
    if (r === undefined) continue;
    const rw = reweighOf(JSON.parse(r.detail ?? "{}") as Record<string, unknown>);
    const spread: Record<string, number> = {};
    let raised = 0;
    let lowered = 0;
    let same = 0;
    for (const mid of rw?.felt ?? []) {
      const later = store.feelingsFor(mid).filter((f) => f.source === "reflection" && f.recorded_later !== null);
      const f = later[later.length - 1];
      if (f === undefined) continue;
      const lvl = levelOf(f);
      spread[lvl] = (spread[lvl] ?? 0) + 1;
      const prior = store.feelingsFor(mid).filter((x) => x.id !== f.id);
      const was = Math.max(0, ...prior.map((x) => x.strength));
      if (f.strength > was + 1e-6) raised += 1;
      else if (f.strength < was - 1e-6) lowered += 1;
      else same += 1;
      void defaultStrength;
    }
    answers.push({ reflection: rid, state: r.state, offered: rw?.offered.length ?? 0, felt: rw?.felt?.length ?? 0, passed: (rw?.offered.length ?? 0) - (rw?.felt?.length ?? 0), levels: spread, raised, lowered, same });
  }
  console.log(JSON.stringify({ ...out, ...(answers.length > 0 ? { answers } : {}) }, null, 2));
} finally {
  store.close();
}
