/**
 * `fired` — the what-fired view, against real temp stores.
 *
 * The property this file exists to keep is constitution 11's last sentence: the
 * system itself shows what fired and what did not. So the assertions are about
 * the difference between a silence and a fault — every state reachable from a
 * fixture, the seven-day windows exact at a UTC boundary, a refusal read out of
 * each of the five payload shapes that carry one, and a registry that cannot go
 * stale behind the durable event names.
 *
 * Hermetic by construction (CLAUDE.md): a fresh temp dir per test, removed in
 * `afterEach`, and the store's provenance clock INJECTED so a row's wall clock
 * is the test's and never the machine's.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Counterpart } from "../src/core/counterpart.js";
import { Store } from "../src/core/store/index.js";
import { DURABLE_EVENT_NAMES } from "../src/adapters/dashboard/registries.js";
import {
  FIRED_DAYS,
  MECHANISMS,
  STATE_ORDER,
  daysBefore,
  firedReport,
} from "../src/adapters/fired.js";
import type { FiredReport, FiredRow } from "../src/adapters/fired.js";
import { recordSession } from "../src/adapters/sessions.js";
import { run } from "../src/adapters/cli/index.js";
import type { Io } from "../src/adapters/cli/index.js";

const TODAY = "2026-09-17";

let root: string;
let dir: string;
const stores: Store[] = [];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-fired-"));
  dir = join(root, "store");
  const c = Counterpart.open({ dir });
  c.close();
});

afterEach(() => {
  for (const s of stores.splice(0)) {
    try {
      s.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(root, { recursive: true, force: true });
});

/** Midday UTC on that calendar date — well clear of both boundaries. */
function at(date: string, clock = "T12:00:00Z"): number {
  return Date.parse(`${date}${clock}`);
}

/** A store whose PROVENANCE clock is the one this test names, and whose zone
 *  is pinned — UTC unless a test says otherwise — so the calendar windows read
 *  the same on any machine (the windows are the store's zone since 2026-09-25). */
function store(now: number = at(TODAY), timeZone = "UTC"): Store {
  const s = Store.open({ dir, now: () => now, timeZone });
  stores.push(s);
  return s;
}

/** One durable row of `name`, stamped with a calendar date in its payload. */
function row(
  s: Store,
  name: string,
  date: string,
  payload: Record<string, unknown> = {},
): void {
  s.appendEvent({ name, day: s.livedDay(), payload: { date, ...payload } });
}

function report(s: Store, today = TODAY): FiredReport {
  return firedReport(s, today);
}

function pick(r: FiredReport, id: string): FiredRow {
  const found = r.rows.find((x) => x.id === id);
  if (found === undefined) throw new Error(`no row '${id}' in ${r.rows.map((x) => x.id).join(", ")}`);
  return found;
}

// ── the registry itself ─────────────────────────────────────────────────────

describe("the registry cannot go stale", () => {
  /**
   * TOTALITY, applied to the mechanisms. `registries.ts` already makes a new
   * durable name fail `tsc` before it can go missing from the dashboard; this is
   * the same rule one level up — a name that reaches the log and that no
   * mechanism accounts for is a mechanism nobody named, which is exactly how a
   * merged-and-silent one stayed invisible in September.
   */
  test("every durable event name is accounted for by some mechanism", () => {
    const accounted = new Set<string>();
    for (const m of MECHANISMS) {
      if (m.evidence.kind === "event") for (const n of m.evidence.names) accounted.add(n);
      for (const n of m.covers ?? []) accounted.add(n);
      // A row this mechanism reads its REFUSALS from accounts for that name as
      // surely as its evidence does (E2): the owner sees it, under the
      // mechanism it is about. Requiring it in `covers` as well would be the
      // same list twice, which is the staleness this file exists to prevent.
      for (const n of m.refusals?.names ?? []) accounted.add(n);
    }
    const orphans = DURABLE_EVENT_NAMES.filter((n) => !accounted.has(n));
    expect(
      orphans,
      `these durable event names have no mechanism in src/adapters/fired.ts: ${orphans.join(
        ", ",
      )}. Add a row to MECHANISMS — label it in plain words, name its evidence — or list the name under an existing row's 'covers'. A name nobody accounts for is a mechanism the owner cannot see.`,
    ).toEqual([]);
  });

  test("no mechanism claims an event name the core does not write", () => {
    const known = new Set<string>(DURABLE_EVENT_NAMES);
    const invented: string[] = [];
    for (const m of MECHANISMS) {
      if (m.evidence.kind === "event") {
        for (const n of m.evidence.names) if (!known.has(n)) invented.push(`${m.id}: ${n}`);
      }
      for (const n of m.covers ?? []) if (!known.has(n)) invented.push(`${m.id}: ${n}`);
      for (const n of m.refusals?.names ?? []) if (!known.has(n)) invented.push(`${m.id}: ${n}`);
    }
    expect(invented).toEqual([]);
  });

  test("ids are unique, and every label is plain English rather than a dotted name", () => {
    const ids = MECHANISMS.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const m of MECHANISMS) {
      expect(m.label.length, m.id).toBeGreaterThan(12);
      // The dotted name is EVIDENCE and is printed as such; it is never the
      // sentence a non-engineer is asked to read.
      expect(m.label, m.id).not.toMatch(/^[a-z]+\.[a-z]/);
      expect(m.label, m.id).toBe(m.label.toLowerCase().slice(0, 1) + m.label.slice(1));
    }
  });

  test("a mechanism with no durable evidence always says what would fix it", () => {
    for (const m of MECHANISMS) {
      if (m.evidence.kind !== "none") continue;
      expect(m.evidence.reason.length, m.id).toBeGreaterThan(40);
    }
  });
});

// ── the states ──────────────────────────────────────────────────────────────

describe("every state is reachable from a fixture", () => {
  test("firing, quiet and never, from three names on one store", () => {
    const s = store();
    row(s, "adapter.boundary", TODAY);
    row(s, "sweep.gate", daysBefore(TODAY, 20), { refusals: {} });
    const r = report(s);

    const capture = pick(r, "capture");
    expect(capture.state).toBe("firing");
    expect(capture.lastFired).toBe(TODAY);
    expect(capture.firedInWindow).toBe(1);
    expect(capture.total).toBe(1);

    const sweep = pick(r, "sweep-gate");
    expect(sweep.state).toBe("quiet");
    expect(sweep.firedInWindow).toBe(0);
    expect(sweep.total).toBe(1);

    // A name with a row waiting for it and nothing in it.
    expect(pick(r, "briefing").state).toBe("never");
    expect(pick(r, "briefing").lastFired).toBe(null);
  });

  test("new — never fired, and its evidence is younger than the window", () => {
    const s = store();
    // `sweep.wake` landed 2026-09-17 and has never fired.
    expect(pick(report(s, "2026-09-17"), "sweep-wake").state).toBe("new");
    expect(pick(report(s, "2026-09-17"), "sweep-wake").note).toContain("2026-09-17");
    // A week later the grace is gone and the same silence is a worry.
    expect(pick(report(s, "2026-09-30"), "sweep-wake").state).toBe("never");
  });

  test("blind — no durable evidence, and the row says which row would fix it", () => {
    const s = store();
    const backup = pick(report(s), "backup");
    expect(backup.state).toBe("blind");
    expect(backup.note).toContain("store.backup");
    expect(backup.evidence).toBe("no durable row");
  });

  test("disabled and retired are stated as themselves, never as silence", () => {
    const s = store();
    const r = report(s);
    const emotion = pick(r, "emotion");
    expect(emotion.state).toBe("disabled");
    expect(emotion.note).toContain("precision bar");
    const primacy = pick(r, "primacy");
    expect(primacy.state).toBe("retired");
    expect(primacy.note).toContain("2026-09-04");
    // Mood matching, off since 2026-10-10 (both weights 0): stood down, not
    // "gone quiet" — doctor read it that way on the owner's store, 2026-10-18.
    const mood = pick(r, "mood-match");
    expect(mood.state).toBe("disabled");
    expect(mood.note).toContain("mood weights 0");
  });

  /** A stand-down outranks the counts: a retired mechanism with rows in the
   *  window is still retired, or the view cries wolf every morning. */
  test("a retired mechanism with rows in the window stays retired", () => {
    const s = store();
    row(s, "adapter.primacy.deliver", TODAY);
    const primacy = pick(report(s), "primacy");
    expect(primacy.state).toBe("retired");
    expect(primacy.firedInWindow).toBe(1);
  });

  test("blocked — reached and turned away, which is neither `never` nor `quiet` (E2)", () => {
    // The pattern the 2026-09-17 inventory called the one running through
    // everything: the system records what happened and almost never records
    // what was prevented, so a mechanism stopped at every attempt and one that
    // had nothing to do read exactly alike.
    const s = store();
    // The worker was refused all week and never once started.
    row(s, "adapter.spawn.refused", TODAY, { reason: "NO_CREDENTIAL", count: 12 });
    row(s, "adapter.spawn.refused", daysBefore(TODAY, 1), { reason: "NO_CREDENTIAL", count: 8 });
    row(s, "adapter.spawn.refused", daysBefore(TODAY, 2), { reason: "NO_DATA_DIR", count: 1 });

    const start = pick(report(s), "worker-start");
    expect(start.state).toBe("blocked");
    expect(start.firedInWindow).toBe(0);
    expect(start.total).toBe(0);
    // COUNTED BY DAY, not by attempt: those rows are latched one per reason per
    // date (I32), and the `count` field resets whenever a start succeeds.
    expect(start.refusedInWindow).toBe(3);
    expect(start.topRefusal).toBe("NO_CREDENTIAL ×2");
    expect(start.note).toContain("did not fire this week");
    expect(start.note).toContain("NO_CREDENTIAL");

    // The mechanism whose OWN rows those are is firing, not blocked: the
    // trouble seam working is the trouble seam working.
    expect(pick(report(s), "worker-trouble").state).toBe("firing");

    // And one start inside the window settles it: a mechanism that fired is
    // firing, however much else was refused around it.
    row(s, "adapter.spawn.started", TODAY, { count: 4 });
    const started = pick(report(s), "worker-start");
    expect(started.state).toBe("firing");
    expect(started.refusedInWindow).toBe(3);
  });

  test("physics' 'not yet' reasons NEVER read as blocked, on a store where nothing is wrong (E2)", () => {
    /**
     * THE FALSE ALARM AN ADVERSARIAL REVIEW CAUGHT BY RUNNING IT.
     *
     * Forty ordinary memories, seven clean nights, nothing misconfigured — and
     * the first version of this reported, in the first section printed:
     *
     *   BLOCKED promotion  … most often base-below-identity-threshold ×80
     *   BLOCKED prune      … most often dwell-too-short ×240
     *
     * Those are physics' `blockedBy` vocabularies, and they are mostly "not
     * yet": the ordinary condition of nearly every memory on nearly every
     * healthy night, scaling with store size × nights. This fixture is those
     * exact reasons at those exact shapes, and it asserts silence.
     */
    const s = store();
    row(s, "sleep.cycle", TODAY, {
      phases: [
        {
          phase: "decay",
          status: "ran",
          reason: "ok",
          skipped: { "at-floor": 40, unchanged: 40 },
        },
        {
          phase: "consolidate",
          status: "ran",
          reason: "ok",
          skipped: {
            "below-semantic-floor": 40,
            "promotion:base-below-identity-threshold": 40,
            "promotion:insufficient-distinct-days": 40,
          },
        },
        { phase: "prune", status: "ran", reason: "ok", skipped: { "blocked:dwell-too-short": 40 } },
        { phase: "dedup", status: "ran", reason: "ok", skipped: { "left-alone:below-tau": 12 } },
      ],
    });
    const r = report(s);

    for (const id of ["promotion", "prune", "dedup", "decay"]) {
      const m = pick(r, id);
      expect(m.refusedInWindow, id).toBe(0);
      expect(m.state, id).not.toBe("blocked");
    }
    expect(r.counts.blocked).toBe(0);
    // And doctor's week-over-week list stays empty, so the Fired line cannot go
    // amber because of a phase that is working.
    expect(r.wentBlocked).toEqual([]);

    // Promotion has NO gate in its whole vocabulary, so it carries no refusal
    // column at all rather than an empty one — `already-identity` is "nothing
    // to do" and the other two are thresholds.
    expect(MECHANISMS.find((m) => m.id === "promotion")?.refusals).toBeUndefined();
  });

  test("a REAL gate does read as blocked — the allow-list is not just 'off' (E2)", () => {
    // The other half: `protected` is the owner saying this may never be
    // forgotten, and `declared-revision-never-merged` is a rule refusing a
    // merge the similarity would have made. Both are a named rule turning away
    // a candidate that qualified, which is what `blocked` means.
    const s = store();
    row(s, "sleep.cycle", TODAY, {
      phases: [
        {
          phase: "prune",
          status: "ran",
          reason: "ok",
          // The gates AND the filters in one map, so the split is asserted.
          skipped: {
            "blocked:protected": 3,
            "blocked:in-live-revision-chain": 1,
            "blocked:dwell-too-short": 240,
            "blocked:above-floor": 99,
            journal: 14,
          },
        },
        {
          phase: "dedup",
          status: "ran",
          reason: "ok",
          skipped: {
            "left-alone:declared-revision-never-merged": 2,
            "left-alone:no-similarity-supplied": 500,
          },
        },
      ],
    });
    const r = report(s);

    const prune = pick(r, "prune");
    expect(prune.state).toBe("blocked");
    // FOUR, not 343: the two gates only.
    expect(prune.refusedInWindow).toBe(4);
    expect(prune.topRefusal).toBe("protected ×3");

    const dedup = pick(r, "dedup");
    expect(dedup.state).toBe("blocked");
    // TWO, not 502. `no-similarity-supplied` is the embedder being off, which
    // fires for every pair on the default configuration and has its own amber.
    expect(dedup.refusedInWindow).toBe(2);
    expect(dedup.topRefusal).toBe("declared-revision-never-merged ×2");
  });

  test("the night's refusals come off the cycle row, and no phase claims another's (E2)", () => {
    // `docs/promotion-diagnosis-2026-09-17.md`: one consolidate pass examined a
    // third of the store, promoted nothing, and the store could not say why —
    // the reasons lived in a ring that died with the worker. The phase reports
    // have carried them all along; the durable row threw them away.
    const s = store();
    row(s, "sleep.cycle", TODAY, {
      phases: [
        {
          phase: "prune",
          status: "ran",
          reason: "ok",
          skipped: { "blocked:protected": 5, journal: 14 },
        },
        {
          phase: "dedup",
          status: "ran",
          reason: "ok",
          skipped: { "left-alone:revision-successor-never-merged": 1 },
        },
      ],
    });
    const r = report(s);

    // No phase claims another's, and none of them claims a candidate filter.
    expect(pick(r, "prune").refusedInWindow).toBe(5);
    expect(pick(r, "prune").topRefusal).toBe("protected ×5");
    expect(pick(r, "prune").evidence).toBe("memory.pruned");
    expect(pick(r, "prune").note).toContain("sleep.cycle");
    expect(pick(r, "dedup").refusedInWindow).toBe(1);
    // Decay has no refusal source at all, so a phase report of its own cannot
    // give it one.
    expect(pick(r, "decay").refusedInWindow).toBe(0);

    // And the cycle itself FIRED — a night that ran and refused things is a
    // night that ran. The refusal column is on the mechanisms, not on it.
    expect(pick(r, "sleep-cycle").state).toBe("firing");
  });

  test("a refusal channel younger than the older window makes no week-over-week claim (E2)", () => {
    // MINOR 5: rows written before this PR carry no `skipped` at all, so a
    // phase that pruned last week and is `blocked:protected` this week would
    // land in `wentBlocked` and turn doctor amber — "your prune phase regressed
    // on deploy day" when all that changed is the schema. The STATE is still
    // true of this week; the comparison is what is withheld.
    const s = store();
    row(s, "memory.pruned", daysBefore(TODAY, 9));
    row(s, "sleep.cycle", TODAY, {
      phases: [{ phase: "prune", status: "ran", reason: "ok", skipped: { "blocked:protected": 2 } }],
    });

    const fresh = report(s, TODAY);
    expect(pick(fresh, "prune").state).toBe("blocked");
    expect(pick(fresh, "prune").firedInPreviousWindow).toBe(1);
    expect(fresh.wentBlocked).toEqual([]);

    // Once BOTH windows are old enough to have carried the field, the claim is
    // made — the suppression is about the schema, not about the phase.
    const later = report(s, "2026-10-05");
    expect(later.wentBlocked).toEqual([]);
    const ready = firedReport(s, "2026-09-30");
    expect(ready.rows.find((x) => x.id === "prune")?.state).not.toBe("blocked");
  });

  describe("the entity-card fade rides the cycle row, filtered on its count (2026-09-25)", () => {
    // A date after the row's `since`, so every state asserted below is about
    // the fixture and not about the grace window.
    const DAY = "2026-09-25";
    const FADE_SKIPS = {
      phase: "fade",
      status: "ran",
      reason: "ok",
      // What a real sweep says of the cards that stayed: every blocker of every
      // card, the self card's `identity-core` included.
      skipped: { "blocked:identity-core": 1, "blocked:has-live-attached-elements": 9 },
    };
    const PRUNE_SKIPS = {
      phase: "prune",
      status: "ran",
      reason: "ok",
      skipped: { "blocked:dwell-too-short": 240, "blocked:protected": 2 },
    };

    test("a cycle that faded nothing is not a fade — and is still a cycle", () => {
      const s = store();
      row(s, "sleep.cycle", DAY, { faded: 0, phases: [FADE_SKIPS, PRUNE_SKIPS] });
      // A cycle that died before it could count writes `null`, not 0 (scar
      // §2.4); that is not a firing either.
      row(s, "sleep.cycle", daysBefore(DAY, 1), { faded: null });
      const r = report(s, DAY);

      const fade = pick(r, "fade");
      expect(fade.total).toBe(0);
      expect(fade.firedInWindow).toBe(0);
      expect(fade.lastFired).toBe(null);
      expect(fade.state).toBe("new");
      expect(fade.evidence).toBe("sleep.cycle (faded > 0)");
      // NO refusal column: neither its own phase's blockers nor another phase's
      // on the same row reach it.
      expect(fade.refusedInWindow).toBe(0);
      expect(fade.topRefusal).toBe(null);

      // The unfiltered reading of the same row is untouched.
      const cycle = pick(r, "sleep-cycle");
      expect(cycle.state).toBe("firing");
      expect(cycle.total).toBe(2);
      expect(cycle.firedInWindow).toBe(2);
      expect(cycle.evidence).toBe("sleep.cycle");
      // And prune still reads only its own gates off it.
      expect(pick(r, "prune").topRefusal).toBe("protected ×2");

      // Once the grace is gone, a store whose cycles never faded a card is
      // `never`, which is true: nothing has been quiet for months yet.
      expect(pick(report(s, "2026-10-10"), "fade").state).toBe("never");
    });

    test("a cycle that faded cards counts once, dated by the row", () => {
      const s = store();
      row(s, "sleep.cycle", daysBefore(DAY, 20), { faded: 1 });
      row(s, "sleep.cycle", daysBefore(DAY, 2), { faded: 2, phases: [FADE_SKIPS, PRUNE_SKIPS] });
      row(s, "sleep.cycle", daysBefore(DAY, 1), { faded: 0 });
      const r = report(s, DAY);

      const fade = pick(r, "fade");
      expect(fade.state).toBe("firing");
      // ROWS, like every line on this page: the night that faded two cards is
      // one firing, and the night that faded none is not one.
      expect(fade.total).toBe(2);
      expect(fade.firedInWindow).toBe(1);
      expect(fade.lastFired).toBe(daysBefore(DAY, 2));
      expect(fade.lastFiredIsDate).toBe(true);
      expect(fade.refusedInWindow).toBe(0);

      expect(pick(r, "sleep-cycle").total).toBe(3);
      expect(pick(r, "sleep-cycle").lastFired).toBe(daysBefore(DAY, 1));

      // A month on, the fade is quiet — it has faded before, not lately.
      expect(pick(report(s, "2026-10-25"), "fade").state).toBe("quiet");
    });
  });

  test("a refusal row with no reason still COUNTS — the store knew and the view said no (MINOR 4)", () => {
    // `reasonOnce` used to return nothing for a row whose payload carries no
    // readable `reason`, so a store holding an `adapter.spawn.refused` row with
    // a malformed payload reported the worker as never refused. The store knew;
    // the view said otherwise. That is the exact failure this page is about.
    const s = store();
    row(s, "adapter.spawn.refused", TODAY, {});
    row(s, "adapter.spawn.refused", daysBefore(TODAY, 1), { reason: "" });

    const start = pick(report(s), "worker-start");
    expect(start.state).toBe("blocked");
    expect(start.refusedInWindow).toBe(2);
    expect(start.topRefusal).toBe("(no reason recorded) ×2");
    expect(start.note).toContain("(no reason recorded)");
  });

  test("a brand-new store says it is too new to grade rather than listing 29 failures", () => {
    // Finding 2, 2026-09-18: `fired` opened with 28 `never` lines on a store
    // minutes old, which is what a broken install looks like.
    const s = store();
    const fresh = report(s);
    expect(fresh.young).toBe(true);
    expect(fresh.livedDay).toBe(0);
    expect(fresh.calendarDays).toBe(null);

    // BOTH CLOCKS. A store whose worker died a fortnight ago also reads lived
    // day 0 — and that store gets the full list, because the full list is the
    // diagnosis.
    const stale = store();
    row(stale, "adapter.boundary", daysBefore(TODAY, 12));
    const old = report(stale);
    expect(old.livedDay).toBe(0);
    expect(old.calendarDays).toBe(12);
    expect(old.young).toBe(false);
  });

  test("the report counts the states and lists what went quiet, by label", () => {
    const s = store();
    row(s, "adapter.boundary", daysBefore(TODAY, 8));
    row(s, "sweep.gate", TODAY, { refusals: {} });
    const r = report(s);
    expect(r.counts.quiet).toBeGreaterThan(0);
    expect(r.counts.firing).toBeGreaterThan(0);
    // Quiet AND it fired in the previous window: something changed.
    expect(r.wentQuiet).toContain(pick(r, "capture").label);
    // Quiet with nothing in the previous window either is not news.
    expect(r.wentQuiet).not.toContain(pick(r, "briefing").label);
  });

  test("the rows come back silent first", () => {
    const s = store();
    row(s, "adapter.boundary", TODAY);
    row(s, "sweep.gate", daysBefore(TODAY, 20), { refusals: {} });
    const order = report(s).rows.map((x) => STATE_ORDER.indexOf(x.state));
    for (let i = 1; i < order.length; i += 1) {
      expect(order[i] ?? 0).toBeGreaterThanOrEqual(order[i - 1] ?? 0);
    }
    expect(report(s).rows[0]?.state).toBe("quiet");
  });
});

// ── the windows ─────────────────────────────────────────────────────────────

describe("the seven-day windows are right at a UTC date boundary", () => {
  test("today and the six before it are in; the seventh day back is not", () => {
    const s = store();
    for (let back = 0; back <= 7; back += 1) row(s, "adapter.boundary", daysBefore(TODAY, back));
    const capture = pick(report(s), "capture");
    expect(capture.firedInWindow).toBe(FIRED_DAYS);
    expect(capture.firedInPreviousWindow).toBe(1);
    expect(capture.total).toBe(8);
    expect(report(s).from).toBe("2026-09-11");
    expect(report(s).previousTo).toBe("2026-09-10");
    expect(report(s).previousFrom).toBe("2026-09-04");
  });

  test("the last instant of the first day is in, and the one before it is out", () => {
    const s = store();
    row(s, "adapter.boundary", "2026-09-11");
    row(s, "adapter.boundary", "2026-09-10");
    const capture = pick(report(s), "capture");
    expect(capture.firedInWindow).toBe(1);
    expect(capture.firedInPreviousWindow).toBe(1);
  });

  /**
   * A row with no `date` in its payload falls back to its WALL CLOCK, read in
   * the store's zone (UTC until 2026-09-25; the person's since — docs/time.md).
   * The store here is pinned to UTC, and the two rows below straddle one UTC
   * midnight by a second.
   */
  test("a row with no date of its own is placed by its wall clock, in the store's zone", () => {
    const inside = store(at("2026-09-11", "T00:00:00Z"));
    inside.appendEvent({ name: "adapter.boundary", day: inside.livedDay() });
    expect(pick(report(inside), "capture").firedInWindow).toBe(1);
    inside.close();

    const outside = store(at("2026-09-10", "T23:59:59Z"));
    outside.appendEvent({ name: "self.briefing", day: outside.livedDay() });
    const briefing = pick(report(outside), "briefing");
    expect(briefing.firedInWindow).toBe(0);
    expect(briefing.firedInPreviousWindow).toBe(1);
    expect(briefing.lastFired).toBe("2026-09-10");
  });

  test("the same instant in Denver is still the evening before, and falls outside", () => {
    // 00:00 UTC on the 11th is 18:00 MDT on the 10th: the person's day.
    const s = store(at("2026-09-11", "T00:00:00Z"), "America/Denver");
    s.appendEvent({ name: "self.briefing", day: s.livedDay() });
    const briefing = pick(report(s), "briefing");
    expect(briefing.firedInWindow).toBe(0);
    expect(briefing.lastFired).toBe("2026-09-10");
  });

  test("the payload's own date wins over the wall clock", () => {
    const s = store(at("2026-09-17"));
    row(s, "adapter.boundary", "2026-08-01");
    expect(pick(report(s), "capture").state).toBe("quiet");
    expect(pick(report(s), "capture").lastFired).toBe("2026-08-01");
  });
});

// ── refusals ────────────────────────────────────────────────────────────────

describe("refusals are read from each payload shape that carries one", () => {
  test("the ask's own reason, not its outcome — the day cap and the session cap differ", () => {
    const s = store();
    row(s, "adapter.ask", TODAY, { outcome: "asked", reason: "due" });
    row(s, "adapter.ask", TODAY, { outcome: "capped", reason: "session-ask-cap" });
    row(s, "adapter.ask", TODAY, { outcome: "capped", reason: "session-ask-cap" });
    row(s, "adapter.ask", TODAY, { outcome: "capped", reason: "day-chapter-cap" });
    const ask = pick(report(s), "ask");
    expect(ask.firedInWindow).toBe(4);
    expect(ask.refusedInWindow).toBe(3);
    expect(ask.topRefusal).toBe("session-ask-cap ×2");
  });

  test("the sweep's per-reason map, with SWEPT excluded because it is not a refusal", () => {
    const s = store();
    row(s, "sweep.gate", TODAY, {
      refusals: { NO_CRASHED_SESSION: 5, NOTHING_TO_SWEEP: 2, SWEPT: 9 },
    });
    const sweep = pick(report(s), "sweep-gate");
    expect(sweep.refusedInWindow).toBe(7);
    expect(sweep.topRefusal).toBe("NO_CRASHED_SESSION ×5");
  });

  test("the gate battery's refusalsByReason, on both of its doors", () => {
    const s = store();
    row(s, "gate.deposit", TODAY, { refusalsByReason: { "below-floor": 3 } });
    row(s, "gate.chunk", TODAY, { refusalsByReason: { "duplicate": 1, "below-floor": 1 } });
    expect(pick(report(s), "deposit").topRefusal).toBe("below-floor ×3");
    expect(pick(report(s), "chunk-gate").refusedInWindow).toBe(2);
    expect(pick(report(s), "chunk-gate").topRefusal).toBe("below-floor ×1");
  });

  test("credit's refused map", () => {
    const s = store();
    row(s, "recall.credit", TODAY, {
      reason: "credited",
      refused: { "already-credited-today": 4, "birth-day": 1 },
    });
    const credit = pick(report(s), "credit");
    expect(credit.refusedInWindow).toBe(5);
    expect(credit.topRefusal).toBe("already-credited-today ×4");
  });

  test("the turn's decision reason — rendered is not a refusal, all-gated is", () => {
    const s = store();
    row(s, "recall.decision", TODAY, { reason: "rendered" });
    row(s, "recall.decision", TODAY, { reason: "all-gated" });
    row(s, "recall.decision", TODAY, { reason: "all-gated" });
    const d = pick(report(s), "recall-decision");
    expect(d.firedInWindow).toBe(3);
    expect(d.refusedInWindow).toBe(2);
    expect(d.topRefusal).toBe("all-gated ×2");
  });

  /**
   * THE BACKUP ROW, which until 2026-09-18 did not exist at all: a store that
   * had been copied every night and one that had never been copied once were the
   * same silence, on the one mechanism whose absence costs everything.
   */
  test("the snapshot row fires on a copy, and the failure row is a separate question", () => {
    const s = store();
    row(s, "snapshot.taken", TODAY, { name: "2026-09-17T03-00-00-000Z", kept: 14 });
    const r = report(s);
    const snap = pick(r, "snapshot");
    expect(snap.state).toBe("firing");
    expect(snap.lastFired).toBe(TODAY);
    expect(snap.evidence).toBe("snapshot.taken");
    // A copy that could not be made is NOT a copy: it is its own row, so a store
    // with no backup at all cannot read as covered. Its silence is a failure
    // that has not happened — an occasion not come (2026-10-09).
    expect(pick(r, "snapshot-trouble").state).toBe("waiting");
  });

  test("a snapshot failure names its reason in the refusal column", () => {
    const s = store();
    row(s, "snapshot.failed", TODAY, { step: "copy", reason: "ENOSPC: no space left on device" });
    row(s, "snapshot.failed", TODAY, { step: "copy", reason: "ENOSPC: no space left on device" });
    row(s, "snapshot.failed", TODAY, { step: "resolve", reason: "refusing a filesystem root" });
    const trouble = pick(report(s), "snapshot-trouble");
    expect(trouble.state).toBe("firing");
    expect(trouble.refusedInWindow).toBe(3);
    expect(trouble.topRefusal).toBe("ENOSPC: no space left on device ×2");
    // And the copy itself is still the thing that has never happened.
    expect(pick(report(s), "snapshot").state).toBe("new");
  });

  test("the rotation row is accounted for by the snapshot row rather than given its own state", () => {
    const s = store();
    row(s, "snapshot.rotated", TODAY, { deleted: 1, kept: 14 });
    // A discard is the same mechanism saying what it let go — not evidence that
    // a copy exists, which is what the snapshot row's state is about.
    expect(pick(report(s), "snapshot").state).toBe("new");
    expect(MECHANISMS.find((m) => m.id === "snapshot")?.covers).toContain("snapshot.rotated");
  });

  test("a refusal outside the window is not counted in it", () => {
    const s = store();
    row(s, "adapter.ask", daysBefore(TODAY, 9), { outcome: "capped", reason: "session-ask-cap" });
    const ask = pick(report(s), "ask");
    expect(ask.refusedInWindow).toBe(0);
    expect(ask.topRefusal).toBe(null);
  });

  test("a name with no refusal reader has no refusal column, rather than a zero that means nothing", () => {
    const s = store();
    row(s, "self.briefing", TODAY, { trimmed: 3 });
    expect(pick(report(s), "briefing").topRefusal).toBe(null);
    expect(pick(report(s), "briefing").refusedInWindow).toBe(0);
  });
});

// ── the table probes ────────────────────────────────────────────────────────

describe("the tables that stand in for a mechanism with no event", () => {
  test("the links table answers in LIVED days, and says so", () => {
    const s = store();
    const a = s.put({ type: "memory", kind: "fact", body: "one thing worth keeping" });
    const b = s.put({ type: "memory", kind: "fact", body: "another thing worth keeping" });
    s.link({ src: a, dst: b, weight: 0.4, day: s.livedDay() });
    const edges = pick(report(s), "association");
    expect(edges.state).toBe("firing");
    expect(edges.lastFiredIsDate).toBe(false);
    expect(edges.lastFired).toContain("lived day");
  });

  /**
   * A table whose NEWEST row is inside the window has not put every row it holds
   * inside the window. The first cut of this reported `7d` as the table's whole
   * count, which on the owner's store would have printed "7d 430" for a set of
   * links every one of which was stamped at the import.
   */
  test("a dated table counts PER ROW, not 'the newest one is recent, so all of them are'", () => {
    const s = store();
    // The journal's chapters, each dated by the moment it was written
    // (`meta.chapterAt`, since 2026-10-15; the `episode-chapter` version rows
    // it read before are no longer written): one weeks ago, one today.
    s.put({
      type: "episode",
      kind: "self",
      body: "## chapter 1 — lived day 0\n\nThe first chapter, weeks ago.\n\n## chapter 2 — lived day 1\n\nThe second, today.\n",
      meta: { sessionId: "s1", chapters: 2, chapterAt: { "1": at(daysBefore(TODAY, 20)), "2": at(TODAY) } },
    });
    const chapter = pick(report(s), "journal-chapter");
    expect(chapter.total).toBe(2);
    expect(chapter.firedInWindow).toBe(1);
    expect(chapter.state).toBe("firing");
    expect(chapter.lastFired).toBe(TODAY);
  });

  test("a table with rows and no date of any kind is BLIND, not firing", () => {
    const s = store();
    const id = s.put({ type: "memory", kind: "fact", body: "a memory worth protecting" });
    s.updatePhysics(id, { protected: true });
    const protection = pick(report(s), "protection");
    expect(protection.state).toBe("blind");
    expect(protection.total).toBe(1);
    expect(protection.note).toContain("no history");
  });

  test("an empty table is `never`, and says nothing more than that", () => {
    const s = store();
    expect(pick(report(s), "journal-chapter").state).toBe("never");
    expect(pick(report(s), "journal-chapter").total).toBe(0);
    // The removal record is empty too, and its silence is the owner never
    // having erased anything: an occasion not come, not a fault (2026-10-09).
    expect(pick(report(s), "removal").state).toBe("waiting");
    expect(pick(report(s), "removal").total).toBe(0);
    // `prospective-fired` LEFT this describe block on 2026-09-20: it reads two
    // durable rows now, not `last_fired_day`. Its empty-store state is `new`,
    // and the reason is the point — the evidence is younger than the window.
  });

  test("with the probes off, the probe-backed mechanisms are NAMED as unread rather than guessed at", () => {
    const s = store();
    const r = firedReport(s, TODAY, { probes: false });
    expect(r.probesRead).toBe(false);
    expect(r.notRead).toContain("protection");
    expect(r.notRead).toContain("association");
    expect(r.rows.some((x) => x.id === "protection")).toBe(false);
    // Everything with an event of its own is still read.
    expect(r.rows.some((x) => x.id === "capture")).toBe(true);
  });
});

// ── one-time and occasion-driven mechanisms (2026-10-09) ─────────────────────

/**
 * NOT EVERY SILENCE IS ONE. On the owner's store doctor went amber on two rows
 * that had "gone quiet": a plain reminder that had simply not fallen due, and
 * the v8 census, which runs once. These pin the two honest kinds the registry
 * learned — `done` and `waiting` — and the one occasion the store can SEE, a
 * plain reminder due on a day a session ran, which must stay a finding.
 */
describe("one-time and occasion-driven mechanisms", () => {
  /** A store on a clock this test moves, so "written before" and "a session
   *  after" are real orderings rather than one shared instant. */
  function clocked(start: number): { s: Store; set: (ms: number) => void } {
    let clock = start;
    const s = Store.open({ dir, now: () => clock, timeZone: "UTC" });
    stores.push(s);
    return { s, set: (ms) => (clock = ms) };
  }

  let plainN = 0;
  /** A live memory with a reminder date, marked plain. */
  function plainReminder(s: Store, eventDate: string, meta: Record<string, string> = {}): string {
    plainN += 1;
    return s.put({
      type: "memory",
      kind: "fact",
      body: `Plain reminder number ${String(plainN)}, for ${eventDate}, with words enough to be a memory.`,
      learnedOn: "2026-09-01",
      eventDate,
      meta: { remind: "plain", ...meta },
    });
  }

  /** A session was there: a turn decided what came to mind, on that date. */
  function aTurn(s: Store, date: string): void {
    s.appendEvent({ name: "recall.decision", day: s.livedDay(), payload: { date, reason: "rendered" } });
  }

  /** The latch a told beat leaves (`Prospective#claimPlain`). */
  function told(s: Store, id: string, window: string, beat: string, date: string): void {
    s.appendEvent({
      name: "prospective.plain",
      day: s.livedDay(),
      ref: id,
      payload: { window, beat, date, mode: "plain" },
      dedupKey: `prospective.plain:${id}:${window}:${beat}`,
    });
  }

  test("the owner's store: a census that ran once is DONE and a plain reminder with nothing due is WAITING — neither went quiet", () => {
    const { s, set } = clocked(at("2026-09-05"));
    // Last week: the upgrade's census ran, and a plain reminder was said.
    row(s, "physics.upgrade.census", "2026-09-06", { checked: 120, bandDown: 0 });
    const id = plainReminder(s, "2026-09-07");
    set(at("2026-09-07"));
    told(s, id, "d:2026-09-07", "day", "2026-09-07");
    // This week: sessions every day, and nothing plain falls due.
    set(at(TODAY));
    for (const date of ["2026-09-12", "2026-09-14", "2026-09-16"]) aTurn(s, date);
    const r = report(s);
    const census = pick(r, "upgrade-census");
    expect(census.state).toBe("done");
    expect(census.cadence).toBe("one-time");
    expect(census.note).toContain("one-time job");
    const plain = pick(r, "prospective-plain");
    expect(plain.state).toBe("waiting");
    expect(plain.cadence).toBe("occasion");
    expect(plain.occasionMissed).toBe(0);
    expect(plain.note).toContain("none fell due this week");
    // The two lists doctor grades on say nothing about either.
    expect(r.wentQuiet.join(" ")).not.toContain("plain");
    expect(r.wentQuiet.join(" ")).not.toContain("v8 upgrade");
    expect(r.missedOccasion).toEqual([]);
    expect(r.counts.done).toBe(1);
  });

  test("a one-time job a store never needed is WAITING, not NEVER", () => {
    expect(pick(report(store()), "upgrade-census").state).toBe("waiting");
    expect(pick(report(store()), "upgrade-census").note).toContain("has not needed it");
  });

  test("owner actions and failures that have never happened wait for their occasion instead of reading NEVER", () => {
    const r = report(store());
    for (const id of ["export", "removal", "unmerge", "core-demote", "accommodation", "worker-trouble", "snapshot-trouble", "dedup"]) {
      expect(`${id}: ${pick(r, id).state}`).toBe(`${id}: waiting`);
    }
    // A row with no cadence keeps the old answer: the classification is opt-in.
    expect(pick(r, "journal-chapter").state).toBe("never");
  });

  test("a failure row that fired last week and not this week is good news, not a quiet mechanism", () => {
    const s = store();
    row(s, "snapshot.failed", "2026-09-08", { step: "copy", reason: "ENOSPC" });
    const r = report(s);
    expect(pick(r, "snapshot-trouble").state).toBe("waiting");
    expect(r.wentQuiet).toEqual([]);
  });

  test("a plain reminder DUE on a day a session ran and NOT SAID is a finding, named in its own list", () => {
    const { s, set } = clocked(at("2026-09-10"));
    plainReminder(s, "2026-09-14");
    set(at("2026-09-14", "T15:00:00Z"));
    aTurn(s, "2026-09-14");
    const r = report(s);
    const plain = pick(r, "prospective-plain");
    // Not `new` and not `waiting`: the occasion came and was not answered.
    expect(plain.state).toBe("never");
    expect(plain.occasionMissed).toBe(1);
    expect(plain.note).toContain("1 plain reminder was due where a session could say it, and not said");
    expect(r.missedOccasion).toHaveLength(1);
    expect(r.missedOccasion[0]).toContain("a reminder marked plain was said plainly on its day");
    // With the probes off the check is not made — it reads memories, as they
    // do — and the row claims nothing either way.
    const unread = firedReport(s, TODAY, { probes: false });
    expect(unread.missedOccasion).toEqual([]);
    expect(pick(unread, "prospective-plain").state).toBe("waiting");
  });

  test("a DONE plain one-off due on a day a session ran is not owed: the firing path tells it nothing (UR1)", () => {
    const { s, set } = clocked(at("2026-09-10"));
    // The live shape: a done close-out that carried a plain reminder's date and mode.
    const done = plainReminder(s, "2026-09-14");
    s.revise(done, { status: "done", reason: "test" });
    set(at("2026-09-14", "T15:00:00Z"));
    aTurn(s, "2026-09-14");
    expect(pick(report(s), "prospective-plain").occasionMissed ?? 0).toBe(0);
    expect(report(s).missedOccasion).toEqual([]);
    // Not vacuous: the same reminder planned is a miss.
    s.revise(done, { status: "planned", reason: "test" });
    expect(pick(report(s), "prospective-plain").occasionMissed).toBe(1);
  });

  /** Plain reminders written in a folder the setting closes, due on a day a session ran. */
  function closedDue(abouts: readonly ("work" | "owner")[]): Store {
    const { s, set } = clocked(at("2026-09-10"));
    for (const about of abouts) s.put({ type: "memory", kind: "fact", body: `Closed ${about}.`, title: `Closed ${about}`, eventDate: "2026-09-14", about, meta: { remind: "plain" }, salience: { relevance: 0.7, emotional: 0.3, predictive: 0.5 }, origin: { session: "sess", scope: "/shut/ledger" } });
    set(at("2026-09-14", "T15:00:00Z"));
    aTurn(s, "2026-09-14");
    return s;
  }
  const shutLedger = (scope: string): boolean => scope !== "/shut/ledger";

  test("a plain reminder held back for its closed folder is no miss, and the line says it waits; the setting unknown, it reads as before", () => {
    const s = closedDue(["work"]);
    const held = firedReport(s, TODAY, { folderOn: shutLedger });
    expect(pick(held, "prospective-plain").occasionMissed).toBe(0);
    expect(pick(held, "prospective-plain").note).toContain("1 held back, its folder not on");
    expect(held.missedOccasion).toEqual([]);
    expect(pick(firedReport(s, TODAY), "prospective-plain").occasionMissed).toBe(1);
  });

  test("a personal reminder is told whatever its folder, so one not said is a miss beside the one held back", () => {
    const both = firedReport(closedDue(["work", "owner"]), TODAY, { folderOn: shutLedger });
    expect(pick(both, "prospective-plain").occasionMissed).toBe(1);
    expect(pick(both, "prospective-plain").note).toContain("1 plain reminder was due where a session could say it, and not said; 1 held back");
  });

  test("the same reminder SAID on its day is firing, and nothing is missed", () => {
    const { s, set } = clocked(at("2026-09-10"));
    const id = plainReminder(s, "2026-09-14");
    set(at("2026-09-14", "T15:00:00Z"));
    aTurn(s, "2026-09-14");
    told(s, id, "d:2026-09-14", "day", "2026-09-14");
    const r = report(s);
    expect(pick(r, "prospective-plain").state).toBe("firing");
    expect(r.missedOccasion).toEqual([]);
  });

  test("a day nobody came, a reminder due TODAY, and one written after the day's last turn are not missed", () => {
    const { s, set } = clocked(at("2026-09-10"));
    plainReminder(s, "2026-09-13"); // no session on the 13th
    plainReminder(s, TODAY); // today's sessions may still say it
    set(at("2026-09-15", "T09:00:00Z"));
    aTurn(s, "2026-09-15");
    aTurn(s, TODAY);
    set(at("2026-09-15", "T20:00:00Z"));
    plainReminder(s, "2026-09-15"); // written after the 15th's only turn
    const r = report(s);
    expect(pick(r, "prospective-plain").state).toBe("waiting");
    expect(r.missedOccasion).toEqual([]);
  });

  test("a beat told on the memory the reminder MOVED FROM counts as told (the lineage `plainTold` walks)", () => {
    const { s, set } = clocked(at("2026-09-10"));
    const before = plainReminder(s, "2026-09-14");
    plainReminder(s, "2026-09-14", { reminderFrom: before });
    set(at("2026-09-14", "T15:00:00Z"));
    aTurn(s, "2026-09-14");
    told(s, before, "d:2026-09-14", "day", "2026-09-14");
    expect(report(s).missedOccasion).toEqual([]);
  });

  test("a MONTH reminder seen on several days and never opened is one reminder missed, not one per day", () => {
    const { s, set } = clocked(at("2026-09-10"));
    plainReminder(s, "2026-09");
    set(at(TODAY));
    for (const date of ["2026-09-12", "2026-09-13", "2026-09-15"]) aTurn(s, date);
    const plain = pick(report(s), "prospective-plain");
    expect(plain.occasionMissed).toBe(1);
  });

  test("a day only an UNATTENDED session came — the night run, `claude -p` — is not a day a reminder could have been said (review of #337)", () => {
    const { s, set } = clocked(at("2026-09-10"));
    plainReminder(s, "2026-09-14");
    set(at("2026-09-14", "T15:00:00Z"));
    // The headless run's briefing says nobody attends it, and its turn is the
    // same session's: neither is an occasion.
    s.appendEvent({
      name: "adapter.wake.injected",
      day: s.livedDay(),
      payload: { date: "2026-09-14", session: "night-1", interactive: false },
    });
    s.appendEvent({ name: "recall.decision", day: s.livedDay(), ref: "night-1", payload: { date: "2026-09-14" } });
    // A row written before the flag existed is asked of the session registry:
    // `sdk-cli` is `claude -p`.
    recordSession(dir, { sessionId: "sdk-1", scope: "/tmp/elsewhere", phase: "start", entrypoint: "sdk-cli" });
    s.appendEvent({ name: "adapter.wake.injected", day: s.livedDay(), payload: { date: "2026-09-14", session: "sdk-1" } });
    expect(report(s).missedOccasion).toEqual([]);
    expect(pick(report(s), "prospective-plain").state).toBe("waiting");
    // The same day with a person's session in it is the finding again.
    s.appendEvent({
      name: "adapter.wake.injected",
      day: s.livedDay(),
      payload: { date: "2026-09-14", session: "cli-1", interactive: true },
    });
    expect(pick(report(s), "prospective-plain").occasionMissed).toBe(1);
  });

  test("one unreadable memory does not blind the check to a miss on another", () => {
    const { s, set } = clocked(at("2026-09-10"));
    plainReminder(s, "2026-09-14");
    const broken = plainReminder(s, "2026-09-14");
    set(at("2026-09-14", "T15:00:00Z"));
    aTurn(s, "2026-09-14");
    const patched = new Proxy(s, {
      get(target, prop) {
        if (prop === "read") {
          return (id: string) => {
            if (id === broken) throw new Error("unreadable");
            return target.read(id);
          };
        }
        const v: unknown = Reflect.get(target, prop, target);
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(target) : v;
      },
    });
    expect(pick(firedReport(patched, TODAY), "prospective-plain").occasionMissed).toBe(1);
  });

  test("a quiet reminder due and unsurfaced is not a plain one missed", () => {
    const { s, set } = clocked(at("2026-09-10"));
    s.put({
      type: "memory",
      kind: "fact",
      body: "A quiet reminder, which only ever comes back as a footnote.",
      learnedOn: "2026-09-01",
      eventDate: "2026-09-14",
    });
    set(at("2026-09-14", "T15:00:00Z"));
    aTurn(s, "2026-09-14");
    expect(report(s).missedOccasion).toEqual([]);
  });
});

// ── the console ─────────────────────────────────────────────────────────────

describe("counterparts mechanisms --all (the full fired report)", () => {
  /** A console that collects both streams. */
  function consoleWith(): { io: Io; out: string[]; err: string[] } {
    const out: string[] = [];
    const err: string[] = [];
    return { io: { out: (l) => out.push(l), err: (l) => err.push(l) }, out, err };
  }

  async function fired(): Promise<{ code: number; text: string; err: string }> {
    // The console reads the person's zone from the config beside the store, as
    // the hooks do (`cli/commands.ts#zoneBeside`). Pinned to the UTC the helpers
    // above write in, so the console's today is the fixture's on any machine.
    writeFileSync(join(root, "claude-code.json"), JSON.stringify({ timeZone: "UTC" }));
    const c = consoleWith();
    const code = await run(["mechanisms", "--all", "--dir", dir], { io: c.io, now: () => at(TODAY) });
    return { code, text: c.out.join("\n"), err: c.err.join("\n") };
  }

  test("prints the whole table, grouped by state, silent first", async () => {
    const s = store();
    row(s, "adapter.boundary", TODAY);
    row(s, "sweep.gate", daysBefore(TODAY, 8), { refusals: { NO_CRASHED_SESSION: 3 } });
    row(s, "adapter.ask", TODAY, { outcome: "capped", reason: "session-ask-cap" });
    s.close();
    stores.length = 0;

    const { code, text } = await fired();
    expect(code).toBe(0);
    // The console's today is the person's day in the config's zone, UTC here:
    // the same week at UTC+14 and UTC−12 as in Denver.
    expect(text).toContain("what has fired — 2026-09-11→2026-09-17, against");
    // The group that says something changed leads the page.
    expect(text).toContain("Fired last week and not once this week:");
    expect(text.indexOf("QUIET (")).toBeLessThan(text.indexOf("FIRING ("));
    expect(text.indexOf("QUIET (")).toBeLessThan(text.indexOf("BLIND ("));
    // Each group carries what its state means, so nobody has to know first.
    expect(text).toContain("it has fired before, but not in the last 7 days");
    // One mechanism per line, in words, with its evidence beside it.
    expect(text).toContain("the conversation is captured when a session pauses or ends");
    expect(text).toContain("adapter.boundary");
    expect(text).toContain("last 2026-09-17  ·  7d 1  ·  total 1");
    expect(text).toContain("refused 1 (session-ask-cap ×1)");
    // A blind row says which row would fix it.
    expect(text).toContain("One `store.backup` event would fix it.");
    // And the page states its own bounds.
    expect(text).toContain("what I still have rather than everything that ever happened");
  });

  test("a store that is not there is a usage error with a sentence, not a stack", async () => {
    const c = consoleWith();
    const code = await run(["fired", "--dir", join(root, "nope")], { io: c.io });
    expect(code).toBe(1);
    expect(c.err.join("\n")).toContain("No store at");
    expect(c.out).toEqual([]);
  });

  test("it is a READ: the store's own event count does not move", async () => {
    const s = store();
    row(s, "adapter.boundary", TODAY);
    const before = s.eventLogCensus().rows;
    s.close();
    stores.length = 0;
    await fired();
    const after = store();
    expect(after.eventLogCensus().rows).toBe(before);
  });
});

// ── the rule under all of it ────────────────────────────────────────────────

describe("the reading never writes", () => {
  test("an observer store is not written to by any part of this", () => {
    const writer = store();
    row(writer, "adapter.boundary", TODAY);
    const before = writer.eventLogCensus().rows;
    writer.close();
    stores.length = 0;

    const observer = Store.open({ dir, observer: true, now: () => at(TODAY) });
    stores.push(observer);
    const r = firedReport(observer, TODAY);
    expect(r.rows.length).toBeGreaterThan(0);
    expect(observer.eventLogCensus().rows).toBe(before);
    // And the store still refuses a write, which is what proves the stance held.
    expect(() => observer.appendEvent({ name: "adapter.boundary", day: 0 })).toThrow();
  });
});
