/**
 * The OQ4 probe (recall CONTRACT §7, open question 4): footnotes delivered vs.
 * later expanded, from `recall.decision` and `recall.credit` rows. Pure
 * function, then the console command over a real store.
 *
 * Hermetic: a fresh temp data dir per test, removed in `afterEach`.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { EXIT, run } from "../src/adapters/cli/commands.js";
import type { Io } from "../src/adapters/cli/index.js";
import { RECALL_CREDIT_EVENT, RECALL_DECISION_EVENT } from "../src/core/counterpart.js";
import { probeMemoryHits, probeOQ4, renderProbe } from "../src/core/recall/probe.js";
import { FOOTNOTE_HEADER_STEP_0, FOOTNOTE_HEADER_STEP_1, FOOTNOTE_HEADER_STEP_2, FRAMING, clip } from "../src/core/recall/render.js";
import { TUNABLES as RECALL } from "../src/core/recall/tunables.js";
import { Store } from "../src/core/store/index.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-probe-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function capture(): { io: Io; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (l) => out.push(l), err: (l) => err.push(l) }, out, err };
}

const decision = (session: string, date: string, footnotes: string[], surfaced: string[] = [], turn = 1) => ({
  name: RECALL_DECISION_EVENT,
  day: 1,
  payload: JSON.stringify({
    session,
    turn,
    date,
    footnotes: footnotes.map((id) => ({ id, sal: 0.5, activation: 1 })),
    surfaced: surfaced.map((id) => ({ id, sal: 0.9, activation: 9 })),
  }),
});
const credit = (session: string, date: string, expandedIds: string[]) => ({
  name: RECALL_CREDIT_EVENT,
  day: 1,
  payload: JSON.stringify({ session, date, reason: "credited", expandedIds }),
});

describe("probeOQ4 (pure)", () => {
  test("counts, per session and per day, the footnotes delivered and the ones later expanded", () => {
    const r = probeOQ4([
      decision("s1", "2026-09-14", ["mem_a", "mem_b", "mem_c"]),
      decision("s1", "2026-09-14", ["mem_b", "mem_d"], ["mem_z"]),
      credit("s1", "2026-09-14", ["mem_b", "mem_q"]),
      decision("s2", "2026-09-15", ["mem_e"]),
      credit("s2", "2026-09-15", []),
      // Not the probe's rows: ignored, not counted as unparseable.
      { name: "adapter.boundary", day: 1, payload: "{}" },
      // A row that will not parse is COUNTED.
      { name: RECALL_CREDIT_EVENT, day: 1, payload: "not json" },
    ]);
    expect(r.decisions).toBe(3);
    expect(r.credits).toBe(2);
    expect(r.unparseable).toBe(1);
    const s1 = r.sessions.find((s) => s.session === "s1");
    expect(s1).toEqual({
      session: "s1",
      date: "2026-09-14",
      turns: 2,
      footnotesDelivered: 4,
      loudDelivered: 1,
      expanded: 2,
      footnotesExpanded: 1,
      credits: 1,
    });
    expect(r.days.map((d) => [d.date, d.footnotesDelivered, d.footnotesExpanded, d.credits, d.ratio])).toEqual([
      ["2026-09-14", 4, 1, 1, 0.25],
      ["2026-09-15", 1, 0, 1, 0],
    ]);
    expect(r.totals).toEqual({ footnotesDelivered: 5, footnotesExpanded: 1, ratio: 0.2 });
    expect(r.unmeasured).toEqual({ days: 0, footnotesDelivered: 0 });
  });

  test("a day with decision rows and NO credit row is unmeasured: '-', not 0.000, and out of the totals", () => {
    // Review of #104, M1: before the credit seam nothing recorded expansions,
    // so a day without a credit row says nothing about the behaviour.
    const r = probeOQ4([
      decision("s0", "2026-09-10", ["mem_a", "mem_b"]),
      decision("s1", "2026-09-14", ["mem_c"]),
      credit("s1", "2026-09-14", []),
    ]);
    expect(r.days.map((d) => [d.date, d.credits, d.ratio])).toEqual([
      ["2026-09-10", 0, null],
      ["2026-09-14", 1, 0],
    ]);
    expect(r.totals).toEqual({ footnotesDelivered: 1, footnotesExpanded: 0, ratio: 0 });
    expect(r.unmeasured).toEqual({ days: 1, footnotesDelivered: 2 });
    const text = renderProbe(r).join("\n");
    expect(text).toMatch(/2026-09-10 .*   -$/m);
    expect(text).toMatch(/2026-09-14 .*0\.000$/m);
    expect(text).toContain("unmeasured: 1 day(s) with no recall.credit row, 2 footnotes delivered");
    expect(text).toContain("measured: 1 footnotes delivered, 0 expanded in the same session (0.0%)");
  });

  test("an id expanded that was never footnoted does not count as a footnote expanded", () => {
    const r = probeOQ4([decision("s1", "2026-09-14", ["mem_a"]), credit("s1", "2026-09-14", ["mem_b"])]);
    expect(r.totals.footnotesExpanded).toBe(0);
    expect(r.sessions[0]?.expanded).toBe(1);
  });

  test("a day with nothing delivered has no ratio, not a zero", () => {
    const r = probeOQ4([decision("s1", "2026-09-14", []), credit("s1", "2026-09-14", ["mem_b"])]);
    expect(r.days[0]?.ratio).toBe(null);
    expect(r.totals.ratio).toBe(null);
    expect(renderProbe(r).join("\n")).toContain("   -");
  });
});

describe("the probe's one string, and the title cap", () => {
  test("the footnote header is at step 2 and steps 0 and 1 are kept beside it, so a step reverses by one line", () => {
    expect(FRAMING.footnoteHeader).toBe(FOOTNOTE_HEADER_STEP_2);
    expect(FOOTNOTE_HEADER_STEP_2).toBe(
      "Quietly available (may be relevant; expand an id with recall before citing one):",
    );
    expect(FOOTNOTE_HEADER_STEP_0).toBe("Quietly available (ignorable):");
    expect(FOOTNOTE_HEADER_STEP_1).toBe(
      "Quietly available (ignorable; expand an id with recall before citing one):",
    );
    // The expand-before-citing clause is carried whole from step 1 to step 2.
    const clause = "expand an id with recall before citing one):";
    expect(FOOTNOTE_HEADER_STEP_1.endsWith(clause) && FOOTNOTE_HEADER_STEP_2.endsWith(clause)).toBe(true);
    // Every step shares the prefix the block's readers (the sidebar's feed) match on.
    for (const h of [FOOTNOTE_HEADER_STEP_0, FOOTNOTE_HEADER_STEP_1, FOOTNOTE_HEADER_STEP_2]) {
      expect(h.startsWith("Quietly available")).toBe(true);
    }
  });

  test("a footnote title renders whole up to 150 bytes, where 80 clipped it mid-clause", () => {
    expect(RECALL.FOOTNOTE_TITLE_BYTES).toBe(150);
    const title =
      "When Mike asks 'what do you remember?' or 'what context do you see at startup?', he is testing whether deferred tools feel primary";
    expect(title.length).toBeGreaterThan(80);
    expect(title.length).toBeLessThanOrEqual(150);
    expect(clip(title, RECALL.FOOTNOTE_TITLE_BYTES)).toBe(title);
    expect(clip(title, 80).endsWith("… (more)")).toBe(true);
    // An 80-character title with one em-dash lost its tail at 80 BYTES.
    const dashed = "I asked Mike in return: 'Now that you know what arrived and how it landed — what";
    expect(dashed.length).toBe(80);
    expect(clip(dashed, 80).endsWith("… (more)")).toBe(true);
    expect(clip(dashed, RECALL.FOOTNOTE_TITLE_BYTES)).toBe(dashed);
  });
});

describe("counterparts probe-oq4", () => {
  test("prints the table from a real store's rows, read-only", async () => {
    const s = Store.open({ dir });
    try {
      for (const row of [
        decision("s1", "2026-09-14", ["mem_a", "mem_b"]),
        credit("s1", "2026-09-14", ["mem_a"]),
      ]) {
        s.appendEvent({ name: row.name, day: row.day, payload: JSON.parse(row.payload) as Record<string, unknown> });
      }
    } finally {
      s.close();
    }
    const c = capture();
    expect(await run(["probe-oq4", "--dir", dir], { io: c.io, env: {} })).toBe(EXIT.ok);
    const text = c.out.join("\n");
    expect(text).toContain("OQ4 probe");
    expect(text).toContain("2026-09-14");
    expect(text).toContain("measured: 2 footnotes delivered, 1 expanded in the same session (50.0%)");
    expect(c.err).toEqual([]);
  });

  test("reads past the event log's 500-row default: the NEWEST date is on the table", async () => {
    // Review of #104, H1: `eventLog` defaults to 500 rows oldest-first, so an
    // unbounded read would have dropped exactly the step-1 side of the table.
    const s = Store.open({ dir });
    try {
      for (let i = 0; i < 600; i++) {
        const row = decision(`old-${i % 7}`, "2026-09-01", [`mem_${i}`]);
        s.appendEvent({ name: row.name, day: 1, payload: JSON.parse(row.payload) as Record<string, unknown> });
      }
      for (let i = 0; i < 50; i++) {
        const d = decision("new", "2026-09-20", ["mem_new"]);
        const c = credit("new", "2026-09-20", ["mem_new"]);
        s.appendEvent({ name: d.name, day: 20, payload: JSON.parse(d.payload) as Record<string, unknown> });
        s.appendEvent({ name: c.name, day: 20, payload: JSON.parse(c.payload) as Record<string, unknown> });
      }
    } finally {
      s.close();
    }
    const c = capture();
    expect(await run(["probe-oq4", "--dir", dir], { io: c.io, env: {} })).toBe(EXIT.ok);
    const text = c.out.join("\n");
    expect(text).toContain("rows: 650 recall.decision, 50 recall.credit");
    expect(text).toMatch(/2026-09-20 .*1\.000$/m);
    expect(text).toContain("measured: 1 footnotes delivered, 1 expanded in the same session (100.0%)");
    expect(text).toContain("unmeasured: 1 day(s) with no recall.credit row, 600 footnotes delivered");
    expect(c.err).toEqual([]);
  });

  test("no store: usage exit, sentence on stderr, like status", async () => {
    const c = capture();
    const empty = join(dir, "nothing-here");
    expect(await run(["probe-oq4", "--dir", empty], { io: c.io, env: {} })).toBe(EXIT.usage);
    expect(c.err.join("\n")).toContain("No store at");
    expect(c.out).toEqual([]);
  });
});

describe("probeMemoryHits (pure, Hawkins 2a)", () => {
  const scoredCredit = (session: string, shownNotUsed: string[], judgedThrough = 1) => ({
    name: RECALL_CREDIT_EVENT,
    day: 1,
    payload: JSON.stringify({
      session,
      reason: "credited",
      expandedIds: [],
      shownNotUsed,
      shownNotUsedTotal: shownNotUsed.length,
      judgedThrough,
    }),
  });

  test("a hit rate per memory across sessions, by the lane each was shown through", () => {
    const r = probeMemoryHits([
      decision("s1", "2026-10-10", ["mem_a", "mem_b"], ["mem_c"]),
      scoredCredit("s1", ["mem_a"]),
      decision("s2", "2026-10-10", ["mem_a"]),
      scoredCredit("s2", []),
    ]);
    expect(r.sessions).toEqual({ scored: 2, unscored: 0, truncated: 0 });
    const by = new Map(r.memories.map((m) => [m.id, m]));
    expect(by.get("mem_a")).toMatchObject({ sessions: 2, ignored: 1 });
    expect(by.get("mem_b")).toMatchObject({ sessions: 1, ignored: 0 });
    expect(by.get("mem_c")?.byLane.loud).toEqual({ sessions: 1, ignored: 0 });
    expect(r.memories[0]?.id).toBe("mem_a");
    expect(r.byLane.footnotes).toEqual({ sessions: 3, ignored: 1 });
  });

  test("a session no credit row scored is unknown, not a hit; an old credit row without the list scores nothing", () => {
    const r = probeMemoryHits([
      decision("s1", "2026-10-10", ["mem_a"]),
      credit("s1", "2026-10-10", []),
      decision("s2", "2026-10-10", ["mem_b"]),
    ]);
    expect(r.sessions).toEqual({ scored: 0, unscored: 2, truncated: 0 });
    expect(r.memories).toEqual([]);
  });

  test("ignored at any boundary of the session counts as ignored there, even if opened later", () => {
    const r = probeMemoryHits([
      decision("s1", "2026-10-10", ["mem_a"]),
      scoredCredit("s1", ["mem_a"]),
      scoredCredit("s1", []),
    ]);
    expect(r.memories).toEqual([
      {
        id: "mem_a",
        sessions: 1,
        ignored: 1,
        byLane: {
          loud: { sessions: 0, ignored: 0 },
          footnotes: { sessions: 1, ignored: 1 },
          pointers: { sessions: 0, ignored: 0 },
        },
      },
    ]);
  });

  test("a showing no boundary has judged yet is left out and counted, not a hit (review of #373)", () => {
    const r = probeMemoryHits([
      decision("s1", "2026-10-10", ["mem_a"], [], 1),
      scoredCredit("s1", ["mem_a"], 1),
      decision("s1", "2026-10-10", ["mem_b"], [], 2),
      // A boundary that read no reply: an empty list, and the mark where it was.
      scoredCredit("s1", [], 1),
      // A session whose only boundary judged nothing.
      decision("s2", "2026-10-10", ["mem_c"], [], 1),
      scoredCredit("s2", [], 0),
    ]);
    expect(r.sessions).toEqual({ scored: 1, unscored: 1, truncated: 0 });
    expect(r.unjudgedShowings).toBe(1);
    expect(r.memories.map((m) => [m.id, m.sessions, m.ignored])).toEqual([["mem_a", 1, 1]]);
    expect(r.byLane.footnotes).toEqual({ sessions: 1, ignored: 1 });
  });
});
