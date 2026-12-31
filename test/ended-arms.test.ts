/**
 * ENDED SESSION ARMS leave rows behind: `recall.decision` rows naming a change
 * whose arm was deleted from `core/recall/arms.ts#ARMS`, its own field, its
 * step's timing, a derived note. A store holding them still opens, recalls,
 * rates, rolls up and reads, and the live arm's (LT3-P's) by-arm table counts
 * the rows it always did.
 *
 * The rows are LITERAL payloads in the shape 0.4.9 wrote (OQ4's header arm,
 * 2026-11-30 to 12-14; LT3-D's `lt3d` and `steps.lt3dHold`, 2026-12-01 to 12-21), never the current writer's.
 *
 * Hermetic: every store is a fresh temp dir, removed after.
 */
import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { recallStepFindings } from "../src/adapters/claude-code/doctor-recall-steps.js";
import { openAdapter } from "../src/adapters/claude-code/index.js";
import { toHookInput } from "../src/adapters/claude-code/bin/hook.js";
import { firedCommand, probeCommand } from "../src/adapters/cli/commands-readings.js";
import { summarizeDay } from "../src/core/event-rollup.js";
import { hashArm } from "../src/core/recall/arms.js";
import { LT3P_ARM } from "../src/core/recall/index.js";
import { findable } from "./store-fixture.js";

const SCOPE = "/work/ended";
const ZONE = "UTC";
const TODAY = "2026-12-16";
const TURN = "the rotary compost tumbler again";

let dir: string;
const closers: { close(): void }[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-ended-arms-"));
  setSystemTime(new Date(`${TODAY}T15:00:00.000Z`));
});

afterEach(() => {
  setSystemTime();
  for (const c of closers.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(dir, { recursive: true, force: true });
});

type Adapter = ReturnType<typeof openAdapter>;

function adapter(): Adapter {
  const a = openAdapter(
    { dataDir: dir, injectionBudgetBytes: 9_000, timeZone: ZONE, sessionArms: true },
    { command: "/bin/true", args: ["runner"], spawner: () => ({ pid: 1 }), embedder: null },
  );
  closers.push(a.counterpart);
  return a;
}

function prompt(a: Adapter, session: string) {
  const input = toHookInput(
    { session_id: session, hook_event_name: "UserPromptSubmit", cwd: SCOPE, prompt: TURN },
    { scope: SCOPE, timeZone: ZONE, env: { CLAUDE_CODE_ENTRYPOINT: "cli", CLAUDE_CODE_SESSION_ATTENDED: "1" }, dataDir: dir },
  );
  return a.userPromptSubmit(input);
}

function decisionRow(a: Adapter, session: string): Record<string, unknown> {
  const r = a.counterpart.store.eventLog({ name: "recall.decision", ref: session, order: "desc", limit: 1 })[0];
  return JSON.parse(r?.payload ?? "{}") as Record<string, unknown>;
}

/** A store with a life in it and one memory a tumbler turn reaches quietly. */
function world(a: Adapter): string {
  const store = findable(a.counterpart.store);
  const topics = ["library Sundays hours", "printer jams paper", "kitchen tap drips", "garage battery opener"];
  for (let i = 0; i < 120; i++) store.put({ type: "memory", kind: "fact", body: `Note ${String(i)}: the ${topics[i % topics.length] as string} again, day ${String(i)}.` });
  for (let i = 0; i < 200; i++) store.put({ type: "memory", kind: "fact", body: `Unrelated record ${String(i)} about item${String(i)} and widget${String(i)}.` });
  return store.put({ type: "memory", kind: "fact", title: "Tumbler note", body: "The rotary compost tumbler needed attention." });
}

/** A decision row as 0.4.9 wrote it, with the fields an ended arm added. */
function oldDecision(session: string, date: string, target: string, extra: Record<string, unknown>): Record<string, unknown> {
  return {
    session, turn: 1, day: 0, date, reason: "rendered", observer: false, budgetBytes: 9000, bytes: 277,
    surfacedCount: 0, footnoteCount: 1, affectFlag: false, affectReason: "no-feeling-in-turn", moodMatched: 0, moodMatchedIds: [],
    sentinelRendered: true, surfaced: [], footnotes: [{ id: target, sal: 0.5, activation: 14.03, cue: 13.96, sem: 0, bar: 4.78 }],
    elapsedMs: 9, lateMs: 0, steps: { cue: 1.54, habituation: 0.17, lt3dHold: 0.24, competing: 0.14, gate: 1.05, render: 0.39 },
    aborted: false, dropped: 2, linksReached: 0, echoSkipped: 0, projectSkipped: 0, crossProjectLifted: 0, habituationCut: 0,
    nearMiss: { margin: 0.1, count: 0 }, capped: 0, budgetTrimmed: 0, inhibited: 0, pairsCompeted: 0, journalAged: 0,
    ...extra,
    build: "0.4.9",
  };
}

/** One old session per shape, and the note LT3-D kept: every ended arm's leavings in one store. */
function leavings(a: Adapter, target: string): void {
  const store = a.counterpart.store;
  const day = store.livedDay();
  const add = (session: string, date: string, extra: Record<string, unknown>): void => {
    store.appendEvent({ name: "recall.decision", day, ref: session, payload: oldDecision(session, date, target, extra) });
  };
  const rate = (session: string, score: number): void => {
    store.appendEvent({ name: "recall.rated", day, ref: session, payload: { session, date: TODAY, ratings: [{ id: target, score, lane: "footnotes", drewOn: false }] } });
  };
  const held = { held: [target], exempt: [] };
  const pick = (full: boolean) => ({ picks: [target], full: full ? [target] : [], degraded: [], capped: [] });
  // Before LT3-P: OQ4's header and LT3-D on one row.
  add("was-1", "2026-12-13", { arms: { "oq4-header": "old", "lt3d-demote": "old" }, armsWould: { "lt3d-demote": 1 }, lt3d: held });
  add("was-2", "2026-12-13", { arms: { "oq4-header": "new", "lt3d-demote": "new" }, armsWould: { "oq4-header": 1 }, lt3d: held });
  // The week LT3-D and LT3-P overlapped, all four cells.
  add("was-3", "2026-12-15", { arms: { "lt3d-demote": "old", [LT3P_ARM]: "old" }, armsWould: { "lt3d-demote": 1, [LT3P_ARM]: 1 }, lt3d: held, lt3p: pick(false) });
  add("was-4", "2026-12-15", { arms: { "lt3d-demote": "new", [LT3P_ARM]: "old" }, armsWould: { [LT3P_ARM]: 1 }, lt3d: held, lt3p: pick(false) });
  add("was-5", "2026-12-15", { arms: { "lt3d-demote": "old", [LT3P_ARM]: "new" }, armsWould: { "lt3d-demote": 1 }, lt3d: held, lt3p: pick(true) });
  add("was-6", "2026-12-15", { arms: { "lt3d-demote": "new", [LT3P_ARM]: "new" }, lt3d: { held: [], exempt: [target] }, lt3p: pick(true) });
  // All three names on one row, and a session after LT3-D's end.
  add("was-7", "2026-12-15", { arms: { "oq4-header": "old", "lt3d-demote": "old", [LT3P_ARM]: "new" }, armsWould: { "oq4-header": 1, "lt3d-demote": 1 }, lt3d: held, lt3p: pick(true) });
  add("was-8", "2026-12-16", { arms: { [LT3P_ARM]: "old" }, armsWould: { [LT3P_ARM]: 1 }, lt3p: pick(false) });
  for (const [s, n] of [["was-1", 1], ["was-2", 0], ["was-3", 1], ["was-4", 0], ["was-5", 1], ["was-6", 3]] as const) rate(s, n);
  store.setCacheNote("lt3d-hold", JSON.stringify({ through: 9, rows: [{ seq: 9, day, session: "was-1", quiet: [target], useful: [] }] }));
}

/** The command's lines over the closed store. */
function lines(a: Adapter, run: (out: (l: string) => void) => number): string[] {
  a.counterpart.close();
  closers.splice(0);
  const out: string[] = [];
  expect(run((l) => out.push(l))).toBe(0);
  return out;
}

describe("a store holding rows ended arms wrote", () => {
  test("reopens, recalls and rates in a session with such rows; no new row names an ended arm", () => {
    const first = adapter();
    const target = world(first);
    leavings(first, target);
    first.counterpart.close();
    closers.splice(0);

    const a = adapter();
    const rows = a.counterpart.store.eventLog({ name: "recall.decision" });
    expect(rows.length).toBe(8);
    expect((JSON.parse(rows[0]?.payload ?? "{}") as { lt3d?: unknown }).lt3d).toEqual({ held: [target], exempt: [] });
    // Rated 0-1 in several earlier sessions, held in some of them, the old note present: shown all the same.
    for (const s of ["was-1", "was-2", "after-1", "after-2", "after-3", "after-4"]) {
      expect(prompt(a, s).injection).toContain(target);
      const row = decisionRow(a, s);
      expect("lt3d" in row).toBe(false);
      expect("lt3dHold" in (row["steps"] as object)).toBe(false);
      expect(Object.keys((row["arms"] ?? {}) as object)).toEqual([LT3P_ARM]);
      expect(a.counterpart.rateShown(s, [{ id: target, score: 1 }]).refused).toEqual([]);
    }
  });

  test("a memory rated only 0-1 in earlier sessions is a footnote in a session LT3-D's hash held it back in", () => {
    const a = adapter();
    const target = world(a);
    const store = a.counterpart.store;
    for (const s of ["low-1", "low-2", "low-3"]) {
      store.appendEvent({ name: "recall.rated", day: store.livedDay(), ref: s, payload: { session: s, ratings: [{ id: target, score: 1, lane: "footnotes", drewOn: false }] } });
    }
    let i = 0;
    while (hashArm("lt3d-demote", `hold-${String(i)}`) !== "new") i++;
    expect(prompt(a, `hold-${String(i)}`).footnotes).toContain(target);
  });

  test("`probe-oq4` prints LT3-P's tables from them, both arms counted whole, and none for an ended arm", () => {
    const a = adapter();
    leavings(a, world(a));
    const out = lines(a, (push) => probeCommand(dir, { out: push, err: () => {} }, true));

    const byArm = out.findIndex((l) => l.startsWith(`by arm — ${LT3P_ARM}`));
    expect(byArm).toBeGreaterThan(-1);
    // sessions, footnotes … ratings 0/1/2/3
    expect(out[byArm + 2]).toMatch(/^old\s+3\s+3\s.*1\/1\/0\/0$/);
    expect(out[byArm + 3]).toMatch(/^new\s+3\s+3\s.*0\/1\/0\/1$/);

    const prefs = out.findIndex((l) => l.startsWith("LT3-P preferences by arm"));
    expect(prefs).toBeGreaterThan(-1);
    // sessions, turns, footnotes/turn, full/turn, bytes/turn, trimmed, picks, in full, degraded, capped, rated (unrated)
    expect(out[prefs + 2]).toMatch(/^old\s+3\s+3\s+1\.00\s+0\.00\s+277\s+0\s+3\s+0\s+0\s+0\s+1\/1\/0\/0 \(1\)/);
    expect(out[prefs + 3]).toMatch(/^new\s+3\s+3\s+1\.00\s+1\.00\s+277\s+0\s+3\s+3\s+0\s+0\s+0\/1\/0\/1 \(1\)/);
    // The ratings above it read every row.
    expect(out.some((l) => l.startsWith("OQ4 probe"))).toBe(true);
    expect(out.join("\n")).not.toContain("LT3-D");
    expect(out.join("\n")).not.toContain("lt3d-demote");
    expect(out.join("\n")).not.toContain("oq4-header");
  });

  test("`mechanisms` keeps LT3-P's line and key, and says nothing of LT3-D", () => {
    const a = adapter();
    leavings(a, world(a));
    const text = lines(a, (push) => firedCommand(dir, { out: push, err: () => {} }, true, () => Date.now()));
    expect(text.find((l) => l.startsWith("LT3-P preferences"))).toContain("old 3 sessions");
    expect(text.join("\n")).not.toContain("LT3-D");
    const json: string[] = [];
    expect(firedCommand(dir, { out: (l) => json.push(l), err: () => {} }, true, () => Date.now(), false, true)).toBe(0);
    const o = JSON.parse(json.join("\n")) as Record<string, unknown>;
    expect("lt3p" in o).toBe(true);
    expect("lt3d" in o).toBe(false);
  });

  test("doctor's step line and the day's roll-up read them", () => {
    const a = adapter();
    leavings(a, world(a));
    const steps = recallStepFindings(a.counterpart.store)[0];
    expect(steps?.data["turns"]).toBe(8);
    expect(steps?.data["p50.lt3dHold"]).toBe(0.24);
    const rows = ["recall.decision", "recall.rated"].flatMap((name) => a.counterpart.store.eventLog({ name }));
    const rolled = summarizeDay(a.counterpart.store.livedDay(), rows);
    expect(rolled.counts).toEqual({ "recall.decision": 8, "recall.rated": 6 });
    expect(rolled.ratings?.totals.footnotes.scores).toEqual([2, 3, 0, 1]);
  });
});
