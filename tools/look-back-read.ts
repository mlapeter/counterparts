#!/usr/bin/env bun
/**
 * THE LOOK-BACK, READ (A, 2026-12-04; dev-only, never shipped): what the
 * experiment did night by night, on a COPY of a store, for the 2–4 week
 * comparison against Étienne's 12-04 lineage baseline
 * (`~/random/free-time/self-review-2026-12-04/`, `lineage.py`).
 *
 *   bun tools/look-back-read.ts --dir <copy of a store dir> [--since 2026-12-05] [--export <out dir>]
 *
 * Prints, per reflection since `--since`: whether it was a look-back night,
 * how many were offered, taken onto the page (cited there) and felt now; the
 * room day's end was held to and what was still held for a story
 * (`self.page.reserve` rows); and the page's bytes after each nightly door.
 * Then the totals. Ids and counts, except the reserve's `entered` lines: Core
 * sentences, word for word, printed and exported to reserve-lines.tsv for the
 * kind read. Run it on a copy and keep its output private.
 *
 * `--export`: the page's versions in `lineage.py`'s layout — `vNNN.md` for
 * archived version NNN (the page as it stood BEFORE revision NNN), and
 * `current.md` — so `python3 lineage.py` run in that directory traces the
 * sentences as the 12-04 baseline did. Its kind labels (warm, relationship,
 * identity, correction, rule, work, discovery) were a separate classifier
 * pass by hand and a Sonnet agent, not this tool.
 *
 * Never on a live store: `--dir` is required, and a path under
 * ~/.counterparts or the older stores beside it is refused. Copy first:
 *
 *   cp -R ~/.counterparts /tmp/cp-copy && bun tools/look-back-read.ts --dir /tmp/cp-copy/store
 *
 * Opening the copy may migrate it; the copy is yours.
 */
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, sep } from "node:path";

import { Counterpart } from "../src/core/counterpart.js";
import { lookBackOf } from "../src/core/dream/look-back.js";
import { STORY_RESERVE_EVENT } from "../src/core/self/index.js";
import { calendarDate } from "../src/core/self/calendar.js";
import { DEFAULT_DATA_DIR_NAME, FORBIDDEN_ROOT_NAMES } from "../src/core/store/paths.js";

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};
const dir = flag("--dir");
const since = flag("--since") ?? "0000-00-00";
const exportDir = flag("--export");
if (dir === undefined) {
  console.error("usage: bun tools/look-back-read.ts --dir <copy of a store dir> [--since YYYY-MM-DD] [--export <out dir>]");
  process.exit(2);
}
const real = realpathSync(dir);
for (const live of [DEFAULT_DATA_DIR_NAME, ...FORBIDDEN_ROOT_NAMES].map((n) => join(homedir(), n))) {
  let liveReal = live;
  try {
    liveReal = realpathSync(live);
  } catch {
    /* absent */
  }
  if (real === liveReal || real.startsWith(liveReal + sep)) {
    console.error(`refusing ${real}: it is under ${liveReal}. Copy the store somewhere else first.`);
    process.exit(2);
  }
}

const c = Counterpart.open({ dir: real });
try {
  const payload = (p: string | null): Record<string, unknown> => {
    try {
      return JSON.parse(p ?? "{}") as Record<string, unknown>;
    } catch {
      return {};
    }
  };
  // Day's end's held room, by calendar date (the last write of the date wins).
  const reserve = new Map<string, { room: number; held: number; entered: string[] }>();
  for (const e of c.store.eventLog({ name: STORY_RESERVE_EVENT, order: "asc", limit: 100_000 })) {
    const p = payload(e.payload);
    const entered = Array.isArray(p["entered"]) ? p["entered"].filter((x): x is string => typeof x === "string") : [];
    if (typeof p["date"] === "string" && typeof p["room"] === "number" && typeof p["held"] === "number") reserve.set(p["date"], { room: p["room"], held: p["held"], entered });
  }
  // The page's bytes after each nightly door, by the date it was written.
  const bytesBy = new Map<string, { writer?: number; reflection?: number }>();
  for (const e of c.store.eventLog({ name: "self.page.revised", order: "asc", limit: 100_000 })) {
    const p = payload(e.payload);
    const by = p["by"];
    if ((by !== "writer" && by !== "reflection") || typeof p["bytes"] !== "number") continue;
    // The store's own calendar day, as the rows' `date` is (an evening run is not the next UTC day).
    const date = calendarDate(e.at, c.store.zone());
    bytesBy.set(date, { ...(bytesBy.get(date) ?? {}), [by]: p["bytes"] });
  }

  const rows = c.store
    .reflections({ limit: c.store.reflectionCount() + 1 })
    .filter((r) => (r.date ?? "") >= since)
    .reverse();
  let nights = 0;
  let offered = 0;
  let taken = 0;
  let felt = 0;
  console.log("date        look-back  offered taken felt  writer-room held  page(writer) page(reflection)");
  for (const r of rows) {
    const d = payload(r.detail);
    const lb = lookBackOf(d);
    const date = r.date ?? "?";
    const res = reserve.get(date);
    const b = bytesBy.get(date) ?? {};
    if (lb !== null) {
      nights += 1;
      offered += lb.offered.length;
      taken += lb.taken?.length ?? 0;
      felt += lb.felt?.length ?? 0;
    }
    console.log(
      [
        date.padEnd(11),
        (lb === null ? "-" : "yes").padEnd(10),
        String(lb?.offered.length ?? "").padEnd(7),
        String(lb?.taken?.length ?? "").padEnd(5),
        String(lb?.felt?.length ?? "").padEnd(5),
        String(res?.room ?? "-").padEnd(11),
        String(res?.held ?? "-").padEnd(5),
        String(b.writer ?? "-").padEnd(12),
        String(b.reflection ?? "-"),
      ].join(" "),
    );
  }
  // THE LINES THAT FILLED THE RESERVE (A): Core's sentences past its base, as the newest row names them,
  // and the date each was first named — the read classifies them by kind (CHECK-AFTER's success test).
  const firstNamed = new Map<string, string>();
  for (const [date, r] of [...reserve.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) for (const t of r.entered) if (!firstNamed.has(t)) firstNamed.set(t, date);
  const latest = [...reserve.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1))[0]?.[1].entered ?? [];
  console.log(`\nlines in the reserve now (Core past its base): ${String(latest.length)}`);
  for (const t of latest) console.log(`  ${firstNamed.get(t) ?? "?"} · ${t}`);
  console.log(`\nlook-back nights ${String(nights)} · offered ${String(offered)} · taken onto the page ${String(taken)}${offered > 0 ? ` (${((100 * taken) / offered).toFixed(0)}%)` : ""} · felt now ${String(felt)}`);

  if (exportDir !== undefined) {
    mkdirSync(exportDir, { recursive: true });
    let n = 0;
    for (const v of c.selfPageVersions()) {
      if (v.body === null) continue;
      writeFileSync(join(exportDir, `v${String(v.seq).padStart(3, "0")}.md`), v.body);
      n += 1;
    }
    const page = c.self.page();
    if (page !== null) writeFileSync(join(exportDir, "current.md"), page.body);
    // The reserve's lines, for classifying beside lineage.py's: date first named, then the sentence.
    writeFileSync(join(exportDir, "reserve-lines.tsv"), ["first_named\tline", ...[...firstNamed.entries()].map(([t, d]) => `${d}\t${t.replace(/\t/g, " ")}`)].join("\n") + "\n");
    console.log(`exported ${String(n)} versions${page === null ? "" : " and current.md"}, and reserve-lines.tsv, to ${exportDir} (lineage.py's layout: vNNN is the page before revision NNN)`);
  }
} finally {
  c.close();
}
