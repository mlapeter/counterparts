#!/usr/bin/env bun
/**
 * PC1 UPPER BOUND: how many prompt stretches a store may have captured that
 * were typed while memory was paused or off, before PC1 (2026-12-07). COUNTS
 * ONLY, READ-ONLY.
 *
 * Usage:
 *   bun tools/pc1-upper-bound.ts --dir <a COPY of a store> [--projects <dir>]
 *
 * `--dir` is REQUIRED and never defaults: run it on a copy. It refuses the live
 * roots (`~/.counterparts`, `~/.bansai`, `~/.claude-engram`) outright. The
 * store's database is opened READ-ONLY with sqlite directly (no `Store`, which
 * may migrate). `--projects` defaults to `~/.claude/projects`, read only.
 * Nothing is written anywhere; nothing but counts is printed — no text, no
 * paths, no session ids.
 *
 * THE METHOD (the S2 reviewer's):
 *   1. every durable `adapter.boundary` row with `captured: true` names its
 *      session and the slice it took, `[cursorBefore, cursorAfter)`;
 *   2. that session's transcript is re-parsed with the adapter's own reader,
 *      and the typed-prompt stretches in the slice are found;
 *   3. a stretch is COUNTED when no `stop` boundary for its session (in any
 *      scope's `boundaries.jsonl`) falls between its prompt and the next
 *      prompt (or the capturing boundary): its own Stop did not run inside
 *      memory, so it was captured later, by somebody else's boundary;
 *   4. where the process logs reach (about 7 days), counted stretches are
 *      narrowed to those whose most recent `mcp.scope.set` before the prompt
 *      set `paused` or `off`.
 *
 * AN UPPER BOUND: step 3 also counts interrupted turns (no Stop fires), Stops
 * that were lost, and stretches typed in an off subfolder. Step 4 sees only
 * pauses set through the `scope` tool, never through the console.
 */
import { Database, constants } from "bun:sqlite";
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

import { parseTranscript } from "../src/adapters/claude-code/transcript.js";
import { LOG_DIR } from "../src/adapters/log/index.js";
import { SESSIONS_DIR } from "../src/adapters/sessions.js";
import { DATABASE_FILE, DEFAULT_DATA_DIR_NAME, FORBIDDEN_ROOT_NAMES } from "../src/core/store/paths.js";

export interface UpperBound {
  boundaries: number;
  captured: number;
  sessionsSeen: number;
  sessionsWithTranscript: number;
  stretchesInSlices: number;
  stretchesWithoutOwnStop: number;
  sessionsAffected: number;
  logsReach: boolean;
  narrowedByScopeTool: number;
}

/** The owner's default store and the roots no code here may touch. */
const LIVE_ROOTS: readonly string[] = [DEFAULT_DATA_DIR_NAME, ...FORBIDDEN_ROOT_NAMES];

/** The refusal for a `--dir`, or null when it may be read. */
export function refuseDir(dir: string | undefined, home: string = homedir()): string | null {
  if (dir === undefined || dir.trim().length === 0) return "--dir is required: name a COPY of a store (this tool never defaults to one)";
  const abs = resolve(dir);
  let real = abs;
  try {
    real = realpathSync(abs);
  } catch {
    return `--dir does not exist`;
  }
  for (const root of LIVE_ROOTS) {
    const live = join(home, root);
    let liveReal = live;
    try {
      liveReal = realpathSync(live);
    } catch {
      /* not there: compare the plain path */
    }
    if (real === liveReal || real.startsWith(`${liveReal}/`) || abs === live || abs.startsWith(`${live}/`)) {
      return `--dir is a live store (~/${root}); copy it and name the copy`;
    }
  }
  if (!existsSync(join(real, DATABASE_FILE))) return `--dir holds no ${DATABASE_FILE}`;
  return null;
}

/** Every `<projects>/<folder>/<session>.jsonl`, by session id. */
function transcripts(projects: string): Map<string, string> {
  const out = new Map<string, string>();
  if (!existsSync(projects)) return out;
  for (const folder of readdirSync(projects)) {
    const dir = join(projects, folder);
    try {
      if (!statSync(dir).isDirectory()) continue;
      for (const f of readdirSync(dir)) if (f.endsWith(".jsonl")) out.set(f.slice(0, -".jsonl".length), join(dir, f));
    } catch {
      /* unreadable folder: skipped */
    }
  }
  return out;
}

/** Stop boundary times per session, from every scope's `boundaries.jsonl`. */
function stopTimes(dir: string): Map<string, number[]> {
  const out = new Map<string, number[]>();
  const spans = join(dir, "spans");
  if (!existsSync(spans)) return out;
  for (const key of readdirSync(spans)) {
    const file = join(spans, key, "boundaries.jsonl");
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split("\n")) {
      if (line.trim().length === 0) continue;
      try {
        const b = JSON.parse(line) as { session?: unknown; kind?: unknown; at?: unknown };
        if (b.kind !== "stop" || typeof b.session !== "string" || typeof b.at !== "number") continue;
        const list = out.get(b.session) ?? [];
        list.push(b.at);
        out.set(b.session, list);
      } catch {
        /* a torn line */
      }
    }
  }
  return out;
}

/** `mcp.scope.set` rows from the process logs, per session: [at, mode]. */
function scopeSets(dir: string): { reach: boolean; bySession: Map<string, [number, string][]> } {
  const logs = join(dir, SESSIONS_DIR, LOG_DIR);
  const bySession = new Map<string, [number, string][]>();
  if (!existsSync(logs)) return { reach: false, bySession };
  let any = false;
  for (const f of readdirSync(logs)) {
    if (!f.endsWith(".log")) continue;
    any = true;
    for (const line of readFileSync(join(logs, f), "utf8").split("\n")) {
      if (!line.includes("mcp.scope.set")) continue;
      try {
        const e = JSON.parse(line) as { at?: unknown; session?: unknown; name?: unknown; data?: Record<string, unknown> };
        if (e.name !== "mcp.scope.set" || typeof e.session !== "string" || typeof e.at !== "string") continue;
        const mode = typeof e.data?.["mode"] === "string" ? e.data["mode"] : "";
        const list = bySession.get(e.session) ?? [];
        list.push([Date.parse(e.at), mode]);
        bySession.set(e.session, list);
      } catch {
        /* a torn line */
      }
    }
  }
  return { reach: any, bySession };
}

/** The count, over a store copy and a projects root. Reads only. */
export function upperBound(dir: string, projects: string): UpperBound {
  // IMMUTABLE: read-only with no sidecars needed or made, so a WAL-mode copy
  // taken without its -wal/-shm opens (what was committed before the copy).
  // `SQLITE_OPEN_URI` explicitly: macOS's system SQLite reads `file:` names as
  // URIs by default, but the SQLite bun bundles on Linux does not, and there the
  // name is taken as a literal file (CI, review of #969).
  const db = new Database(`file:${encodeURI(join(dir, DATABASE_FILE))}?immutable=1`, constants.SQLITE_OPEN_READONLY | constants.SQLITE_OPEN_URI);
  const rows = (() => {
    try {
      return db.query("SELECT at, payload FROM events WHERE name = 'adapter.boundary' ORDER BY seq").all() as { at: number; payload: string | null }[];
    } finally {
      db.close();
    }
  })();
  const files = transcripts(projects);
  const stops = stopTimes(dir);
  const sets = scopeSets(dir);
  const parsed = new Map<string, ReturnType<typeof parseTranscript> | null>();
  const result: UpperBound = {
    boundaries: rows.length,
    captured: 0,
    sessionsSeen: 0,
    sessionsWithTranscript: 0,
    stretchesInSlices: 0,
    stretchesWithoutOwnStop: 0,
    sessionsAffected: 0,
    logsReach: sets.reach,
    narrowedByScopeTool: 0,
  };
  const affected = new Set<string>();
  for (const row of rows) {
    let p: Record<string, unknown>;
    try {
      p = JSON.parse(row.payload ?? "{}") as Record<string, unknown>;
    } catch {
      continue;
    }
    if (p["captured"] !== true) continue;
    result.captured += 1;
    const session = p["session"];
    const from = p["cursorBefore"];
    const to = p["cursorAfter"];
    if (typeof session !== "string" || typeof from !== "number" || typeof to !== "number" || to <= from) continue;
    if (!parsed.has(session)) {
      const path = files.get(session);
      parsed.set(session, path === undefined ? null : parseTranscript(readFileSync(path, "utf8")));
    }
    const read = parsed.get(session) ?? null;
    if (read === null) continue;
    const starts: number[] = [];
    read.turns.forEach((t, i) => {
      if (t.prompt !== undefined && i >= from && i < to) starts.push(i);
    });
    const mine = stops.get(session) ?? [];
    for (let k = 0; k < starts.length; k++) {
      result.stretchesInSlices += 1;
      const at = read.turns[starts[k] ?? 0]?.prompt?.at;
      const next = k + 1 < starts.length ? read.turns[starts[k + 1] ?? 0]?.prompt?.at : row.at;
      if (at === undefined || next === undefined) continue;
      // Its own Stop: a stop boundary after the prompt and before the next one
      // (for the last, before the boundary that captured it — exclusive).
      const last = k + 1 === starts.length;
      // The last stretch of a slice a Stop captured was closed by that Stop.
      const ownStop = (last && p["hook"] === "stop") || mine.some((s) => s >= at && (last ? s < row.at : s < next));
      if (ownStop) continue;
      result.stretchesWithoutOwnStop += 1;
      affected.add(session);
      const before = (sets.bySession.get(session) ?? []).filter(([t]) => t <= at).sort((a, b) => a[0] - b[0]).at(-1);
      if (before !== undefined && (before[1] === "paused" || before[1] === "off")) result.narrowedByScopeTool += 1;
    }
  }
  result.sessionsSeen = parsed.size;
  result.sessionsWithTranscript = [...parsed.values()].filter((v) => v !== null).length;
  result.sessionsAffected = affected.size;
  return result;
}

function arg(argv: readonly string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i === -1 ? undefined : argv[i + 1];
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const dir = arg(argv, "--dir");
  const refusal = refuseDir(dir);
  if (refusal !== null) {
    process.stderr.write(`pc1-upper-bound: ${refusal}\n`);
    process.exit(2);
  }
  const projects = resolve(arg(argv, "--projects") ?? join(homedir(), ".claude", "projects"));
  let r: UpperBound;
  try {
    r = upperBound(realpathSync(resolve(dir as string)), projects);
  } catch (err) {
    // Said, so a failure shows why (no transcript text can be in an error here).
    process.stderr.write(`pc1-upper-bound: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
  const lines = [
    "PC1 upper bound (counts only; an UPPER bound: also counts interrupted turns, lost Stops and off-subfolder stretches)",
    `boundary rows still held in this copy: ${String(r.boundaries)} (captured: ${String(r.captured)}); older boundaries the log let go are not counted`,
    `sessions named: ${String(r.sessionsSeen)} (transcript found: ${String(r.sessionsWithTranscript)})`,
    `prompt stretches in captured slices: ${String(r.stretchesInSlices)}`,
    `of them with no Stop of their own (upper bound): ${String(r.stretchesWithoutOwnStop)}, in ${String(r.sessionsAffected)} sessions`,
    r.logsReach
      ? `of those, after a pause/off set through the scope tool (process logs, ~7 days): ${String(r.narrowedByScopeTool)}`
      : "process logs: none in this copy, so no narrowing",
  ];
  process.stdout.write(`${lines.join("\n")}\n`);
}
