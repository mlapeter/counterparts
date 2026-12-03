/**
 * How long the hosted dashboard's views take on a big store (WARM3b, 2026-12-03). Not a test: run it by hand.
 *
 *   bun hosted/test/bench-dashboard.ts [memories=10000] [runs=5]
 *
 * Seeds a temp store (removed at the end) with `memories` memories: mostly facts, people and places, a few
 * self ones, spread over 120 lived days, a few hundred carrying feelings, a few hundred updated by a newer one
 * (`changed`: the older stays live, faded). Then times each view the way the hosted door serves it: one observer
 * handle opened and closed per request (`hosted/src/dashboard.ts`), the view, its JSON. `/api/overview` is timed
 * for both hosts: hosted's (the warm home's four parts, `views/overview.ts#homeView`) and local's (the whole
 * `overviewView`, which is what hosted served before WARM3b). Medians of `runs`.
 */
import { join } from "node:path";

import { Dashboard } from "../../src/adapters/dashboard/index.js";
import { HOSTED_HOST, LOCAL_HOST, viewReply } from "../../src/adapters/dashboard/web/respond.js";
import type { DashboardHost } from "../../src/adapters/dashboard/web/respond.js";
import { settle } from "../../src/core/reconsolidation.js";
import { Store } from "../../src/core/store/index.js";
import type { Kind } from "../../src/core/types.js";
import { tempRoot } from "./helpers.js";

const n = Number(process.argv[2] ?? 10000);
const runs = Number(process.argv[3] ?? 5);
const tmp = tempRoot("bench-dashboard");
const dir = join(tmp.root, "store");

try {
  const t0 = performance.now();
  const store = Store.open({ dir });
  const KINDS: Kind[] = ["fact", "fact", "fact", "person", "person", "place", "fact", "person", "place", "self"];
  const EMOTIONS = ["happy", "warm", "uneasy", "proud", "sad", "curious"];
  const DAYS = 120;
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const birthDay = Math.floor((i * DAYS) / n);
    const id = store.put({
      type: "memory",
      kind: KINDS[i % KINDS.length]!,
      body: `Memory ${String(i)}: Sam said something about topic ${String(i % 97)} at place ${String(i % 31)}, worth keeping for later.`,
      salience: { relevance: 0.3 + (i % 7) / 10, emotional: (i % 5) / 10, predictive: 0.4 },
      physics: { birthDay, lastUsedDay: Math.min(DAYS, birthDay + (i % 9)) },
    });
    ids.push(id);
    if (i % 25 === 0) store.addFeelings(id, [{ whose: "owner", emotion: EMOTIONS[i % EMOTIONS.length]! }]);
    // Every 30th updates the one before it, as `remember` with `updates` does (changed: the older stays live).
    if (i % 30 === 29) settle(store, { holds: id, over: ids[i - 1]!, how: "changed", actor: "session", actorId: null, day: birthDay });
  }
  store.close();
  console.log(`seeded ${String(n)} memories in ${String(Math.round(performance.now() - t0))} ms`);

  const cases: [string, string, DashboardHost][] = [
    ["/api/meta", "/api/meta", HOSTED_HOST],
    ["/api/activity (the pulse's)", "/api/activity?limit=40&sinceSeq=0", HOSTED_HOST],
    ["/api/overview, hosted (homeView)", "/api/overview", HOSTED_HOST],
    ["/api/overview, local (whole view)", "/api/overview", LOCAL_HOST],
  ];
  const times = new Map<string, number[]>();
  for (let i = 0; i < runs; i++) {
    for (const [name, path, host] of cases) {
      const t = performance.now();
      const look = Dashboard.open({ dir });
      try {
        const reply = viewReply(new URL(path, "http://dashboard.invalid"), look.source, host);
        if (reply === null || reply.status !== 200) throw new Error(`${path}: ${String(reply?.status)}`);
      } finally {
        look.close();
      }
      times.set(name, [...(times.get(name) ?? []), performance.now() - t]);
    }
  }
  for (const [name, ts] of times) {
    const sorted = [...ts].sort((a, b) => a - b);
    console.log(`${name.padEnd(36)} median ${sorted[Math.floor(sorted.length / 2)]!.toFixed(0).padStart(5)} ms   (${ts.map((x) => x.toFixed(0)).join(", ")})`);
  }
} finally {
  tmp.remove();
}
