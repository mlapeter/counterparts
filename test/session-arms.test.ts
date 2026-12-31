/**
 * SESSION ARMS (2026-11-30, `core/recall/arms.ts`): a measured recall change
 * runs its old path in about half the sessions of a store that opted in
 * (`"sessionArms": true`), the `recall.decision` row says which, and
 * `probe-oq4` reads by arm. The hash, the dates and the by-arm report are
 * tested on made-up changes; the doors on the live arm (LT3-P).
 *
 * Through the real doors: the configuration through `loadConfig`, turns
 * through the UserPromptSubmit hook (`Adapter#userPromptSubmit`), the row as a
 * CHECK-AFTER read finds it, the probe's by-arm report over the store's rows.
 *
 * Hermetic: every store is a fresh temp dir, removed after.
 */
import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openAdapter } from "../src/adapters/claude-code/index.js";
import { toHookInput } from "../src/adapters/claude-code/bin/hook.js";
import { probeCommand } from "../src/adapters/cli/commands-readings.js";
import { loadConfig } from "../src/adapters/config.js";
import type { AdapterConfig } from "../src/adapters/config.js";
import { ARMS, ARM_GRACE_DAYS, arm, armedChoice, armsFor, hashArm, overdueArms } from "../src/core/recall/arms.js";
import type { TurnArms } from "../src/core/recall/arms.js";
import { FOOTNOTE_HEADER_STEP_1, FOOTNOTE_HEADER_STEP_2, FRAMING, LT3P_ARM } from "../src/core/recall/index.js";
import { probeByArm, renderByArm } from "../src/core/recall/probe.js";
import { recallDecisionRecord } from "../src/core/counterpart-events.js";
import type { RecallDecision } from "../src/core/recall/index.js";
import { addDays, utcDate } from "../src/core/time.js";
import { findable } from "./store-fixture.js";

const SCOPE = "/work/arms";
const ZONE = "UTC";
const TODAY = "2026-12-01";

/** The live arm's own dates, so a moved end date moves these tests with it. */
const LIVE = ARMS.find((a) => a.name === LT3P_ARM) as (typeof ARMS)[number];
const at = (date: string): Date => new Date(`${date}T15:00:00.000Z`);

let dir: string;
const closers: { close(): void }[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-arms-"));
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

function adapter(extra: Partial<AdapterConfig> = {}): Adapter {
  const a = openAdapter(
    { dataDir: dir, injectionBudgetBytes: 9_000, timeZone: ZONE, ...extra },
    { command: "/bin/true", args: ["runner"], spawner: () => ({ pid: 1 }), embedder: null },
  );
  closers.push(a.counterpart);
  return a;
}

function prompt(a: Adapter, session: string, text: string) {
  const input = toHookInput(
    { session_id: session, hook_event_name: "UserPromptSubmit", cwd: SCOPE, prompt: text },
    { scope: SCOPE, timeZone: ZONE, env: { CLAUDE_CODE_ENTRYPOINT: "cli", CLAUDE_CODE_SESSION_ATTENDED: "1" }, dataDir: dir },
  );
  return a.userPromptSubmit(input);
}

function decisionRow(a: Adapter, session: string): Record<string, unknown> {
  const row = a.counterpart.store.eventLog({ name: "recall.decision", ref: session, order: "desc", limit: 1 })[0];
  return JSON.parse(row?.payload ?? "{}") as Record<string, unknown>;
}

/** A store with a life in it and a handful of memories a "tumbler" turn reaches, quietly. */
function world(a: Adapter): void {
  const store = findable(a.counterpart.store);
  const topics = ["library Sundays hours", "printer jams paper", "kitchen tap drips", "garage battery opener", "bus route minutes", "dentist cleaning booked"];
  for (let i = 0; i < 120; i++) store.put({ type: "memory", kind: "fact", body: `Note ${String(i)}: the ${topics[i % topics.length] as string} again, day ${String(i)}.` });
  for (let i = 0; i < 200; i++) store.put({ type: "memory", kind: "fact", body: `Unrelated record ${String(i)} about item${String(i)} and widget${String(i)}.` });
  for (let i = 0; i < 6; i++) {
    store.put({
      type: "memory",
      kind: "fact",
      title: `Tumbler note ${String(i)}`,
      body: `The rotary compost tumbler needed attention, entry ${String(i)}.`,
    });
  }
}

/** The first session id (by a counter) that hashes to `want` for `change`. */
function sessionOn(change: string, want: "old" | "new", prefix: string): string {
  for (let i = 0; ; i++) {
    const id = `${prefix}-${String(i)}`;
    if (hashArm(change, id) === want) return id;
  }
}

describe("arm(): the hash", () => {
  test("is stable: pinned values a refactor must not reshuffle mid-experiment", () => {
    // Golden values: if these move, every live session changes arm. The name is
    // the first arm's, long ended: here it is only the hash's input.
    const pinned = ["s-0", "s-1", "s-2", "s-3", "s-4", "s-5", "s-6", "s-7"].map((s) => hashArm("oq4-header", s));
    expect(pinned).toEqual(GOLDEN);
    // The same inputs, the same arm, every time.
    for (let i = 0; i < 50; i++) expect(hashArm("oq4-header", "abc")).toBe(hashArm("oq4-header", "abc"));
  });

  test("splits about 50/50 over many ids, and two changes split independently (~25% a quadrant)", () => {
    const n = 4000;
    let old = 0;
    const quad = { oo: 0, on: 0, no: 0, nn: 0 };
    for (let i = 0; i < n; i++) {
      const s = `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
      const a = hashArm("change-a", s);
      const b = hashArm("change-b", s);
      if (a === "old") old += 1;
      quad[`${a[0]}${b[0]}` as keyof typeof quad] += 1;
    }
    expect(old / n).toBeGreaterThan(0.46);
    expect(old / n).toBeLessThan(0.54);
    for (const k of Object.keys(quad) as (keyof typeof quad)[]) {
      expect(quad[k] / n).toBeGreaterThan(0.21);
      expect(quad[k] / n).toBeLessThan(0.29);
    }
  });

  test("the change name and the session id do not run together", () => {
    // "ab"+"c" and "a"+"bc" hash different inputs (the NUL between them).
    const differs = ["x", "y", "z", "q", "r", "s", "t", "u"].some((t) => hashArm(`ab`, `c${t}`) !== hashArm(`a`, `bc${t}`));
    expect(differs).toBe(true);
  });

  test("an expired arm, one not started, and an unknown change resolve to new", () => {
    const registry = [{ name: "c", start: "2026-11-01", end: "2026-11-10", description: "" }];
    const oldSession = sessionOn("c", "old", "exp");
    expect(arm("c", oldSession, { today: "2026-11-05", registry })).toBe("old");
    expect(arm("c", oldSession, { today: "2026-11-10", registry })).toBe("old");
    expect(arm("c", oldSession, { today: "2026-11-11", registry })).toBe("new");
    expect(arm("c", oldSession, { today: "2026-10-31", registry })).toBe("new");
    expect(arm("nope", oldSession, { today: "2026-11-05", registry })).toBe("new");
    // An expired arm is not recorded at all, so it does not pad the "new" group.
    expect(armsFor(oldSession, "2026-11-11", registry)).toBeNull();
    expect(armsFor(oldSession, "2026-11-05", registry)?.arms).toEqual({ c: "old" });
  });

  test(`THE END-DATE RULE: an arm more than ${String(ARM_GRACE_DAYS)} days past its end is overdue`, () => {
    const registry = [{ name: "c", start: "2026-11-01", end: "2026-11-10", description: "" }];
    expect(overdueArms("2026-11-24", registry)).toEqual([]);
    expect(overdueArms("2026-11-25", registry).map((a) => a.name)).toEqual(["c"]);
  });

  test("THE END-DATE RULE, live: no arm in the registry is overdue today — read it, rule, then delete the losing path", () => {
    setSystemTime(); // the real date, not the suite's frozen one
    const today = utcDate(Date.now());
    // `oq4-header`: read 12-15 (kept "new") and removed on master in f88ee8d75. The hosted line, where no arm is ever
    // switched on, gets that with its next merge of master; drop this exception then.
    expect(overdueArms(today).map((a) => a.name).filter((name) => name !== "oq4-header")).toEqual([]);
    for (const a of ARMS) expect(a.start <= a.end).toBe(true);
    expect(new Set(ARMS.map((a) => a.name)).size).toBe(ARMS.length);
  });

  test("the 'would have' pattern: the new arm takes the change, the old keeps the old and counts a would", () => {
    const on: TurnArms = { arms: { c: "old" }, would: {} };
    expect(armedChoice(on, "c", 1, 2)).toBe(1);
    expect(armedChoice(on, "c", 3, 3)).toBe(3);
    expect(on.would).toEqual({ c: 1 });
    const nu: TurnArms = { arms: { c: "new" }, would: {} };
    expect(armedChoice(nu, "c", 1, 2)).toBe(2);
    expect(nu.would).toEqual({});
    expect(armedChoice(undefined, "c", 1, 2)).toBe(2);
  });
});

describe("the opt-in", () => {
  test("loadConfig reads only `true`, quietly; anything else is no opt-in and never unreadable", () => {
    expect(loadConfig({ sessionArms: true }).config.sessionArms).toBe(true);
    for (const v of [false, "true", 1, "yes", null, {}]) {
      const l = loadConfig({ sessionArms: v });
      expect(l.ok).toBe(true);
      expect(l.config.sessionArms).toBeUndefined();
      expect(l.config.observer).toBeUndefined();
    }
  });
});

describe("a session's arms, through the UserPromptSubmit hook", () => {
  const TURN = "the rotary compost tumbler again";
  const ASK = "tumbler write-ups: paste-ready text and quote blocks";

  /** The world, and one owner preference the turn cues: the live arm shows it in full on "new" only. */
  function withPreference(a: Adapter): string {
    world(a);
    return a.counterpart.store.put({
      type: "memory",
      kind: "fact",
      title: "Tumbler write-ups go out plain",
      body: "When we write up the rotary compost tumbler, paste-ready text goes out plain, never in a quote block.",
      saidBy: "owner",
      about: "us",
    });
  }

  for (const [when, date] of [["first", LIVE.start], ["last", LIVE.end]] as const) {
    test(`an opted-in store, on the arm's ${when} day: old keeps the old path, new takes the change, and each row carries its \`arms\``, () => {
      setSystemTime(at(date));
      const a = adapter({ sessionArms: true });
      const preference = withPreference(a);
      const oldS = sessionOn(LT3P_ARM, "old", "sess-arm");
      const newS = sessionOn(LT3P_ARM, "new", "sess-arm");

      const t1 = prompt(a, oldS, ASK);
      expect(t1.footnotes).toContain(preference);
      expect(t1.injection).not.toContain(FRAMING.preferencesHeader);
      const row = decisionRow(a, oldS);
      // The row's date is the calendar date the arm compared.
      expect(row["date"]).toBe(date);
      // Exactly the session's live arms, this one's on "old".
      expect(row["arms"]).toEqual({ ...armsFor(oldS, date)?.arms, [LT3P_ARM]: "old" });
      expect(Object.keys(row["arms"] as object).sort()).toEqual(ARMS.filter((x) => x.start <= date && date <= x.end).map((x) => x.name).sort());
      expect(row["armsWould"]).toEqual({ [LT3P_ARM]: 1 });

      const t2 = prompt(a, newS, ASK);
      expect(t2.footnotes).not.toContain(preference);
      expect(t2.injection).toContain(FRAMING.preferencesHeader);
      expect(decisionRow(a, newS)["arms"]).toEqual({ ...armsFor(newS, date)?.arms, [LT3P_ARM]: "new" });
      expect(decisionRow(a, newS)["armsWould"]).toBeUndefined();
    });
  }

  test("a store that did not opt in: the old path in every session, and no `arms` on any row", () => {
    setSystemTime(at(LIVE.start));
    const a = adapter();
    const preference = withPreference(a);
    for (const side of ["old", "new"] as const) {
      const s = sessionOn(LT3P_ARM, side, "sess-plain");
      const t = prompt(a, s, ASK);
      expect(t.footnotes).toContain(preference);
      expect(t.injection).not.toContain(FRAMING.preferencesHeader);
      const row = decisionRow(a, s);
      expect("arms" in row).toBe(false);
      expect("armsWould" in row).toBe(false);
    }
  });

  test("the day after the arm's end, and the day before its start: the old path, the arm on no row", () => {
    for (const [i, date] of [addDays(LIVE.start, -1), addDays(LIVE.end, 1)].entries()) {
      setSystemTime(at(date));
      const a = adapter({ sessionArms: true, dataDir: join(dir, `off-${String(i)}`) });
      const preference = withPreference(a);
      const s = sessionOn(LT3P_ARM, "new", "sess-off");
      const t = prompt(a, s, ASK);
      expect(t.footnotes).toContain(preference);
      expect(t.injection).not.toContain(FRAMING.preferencesHeader);
      // Another arm may be live that day: exactly those.
      expect(decisionRow(a, s)["arms"]).toEqual(armsFor(s, date)?.arms);
      expect(LT3P_ARM in ((decisionRow(a, s)["arms"] ?? {}) as object)).toBe(false);
    }
  });

  test("OQ4 ended (2026-12-14): step 2's footnote header in every session, opted in or not, on either side of its old split", () => {
    // A day its arm still split, and a day the live arm does.
    for (const [i, date] of ["2026-12-14", LIVE.start].entries()) {
      setSystemTime(at(date));
      for (const opted of [true, false]) {
        const a = adapter({ ...(opted ? { sessionArms: true as const } : {}), dataDir: join(dir, `header-${String(i)}-${String(opted)}`) });
        world(a);
        for (const side of ["old", "new"] as const) {
          const s = sessionOn("oq4-header", side, "sess-header");
          const t = prompt(a, s, TURN);
          expect(t.footnotes.length).toBeGreaterThan(0);
          expect(t.injection).toContain(FOOTNOTE_HEADER_STEP_2);
          expect(t.injection).not.toContain(FOOTNOTE_HEADER_STEP_1);
          expect("oq4-header" in ((decisionRow(a, s)["arms"] ?? {}) as object)).toBe(false);
          // The sentinel states the true total with the header in it.
          const block = t.injection.slice(t.injection.indexOf("<!-- counterparts:recall t="));
          expect(block.split("\n").at(-1)).toContain(`bytes=${String(new TextEncoder().encode(block).length)}`);
        }
      }
    }
  });

  test("past every arm's end (2027-01-12): an opted-in store's row carries no `arms` at all", () => {
    setSystemTime(new Date("2027-01-13T15:00:00.000Z"));
    const a = adapter({ sessionArms: true });
    world(a);
    const s = sessionOn(LT3P_ARM, "old", "sess-after");
    expect(prompt(a, s, "the rotary compost tumbler again").footnotes.length).toBeGreaterThan(0);
    const row = decisionRow(a, s);
    expect("arms" in row).toBe(false);
    expect("armsWould" in row).toBe(false);
  });
});

describe("the decision row's would-have tally", () => {
  test("`armsWould` is written beside `arms` only when an old arm counted one", () => {
    const d = { sessionId: "s", turn: 1, day: 1, surfaced: [], footnotes: [], verdicts: [] } as unknown as RecallDecision;
    const quiet = recallDecisionRecord(d, { date: TODAY, arms: { arms: { c: "old" }, would: {} } });
    expect(quiet["arms"]).toEqual({ c: "old" });
    expect(quiet["armsWould"]).toBeUndefined();
    const counted = recallDecisionRecord(d, { date: TODAY, arms: { arms: { c: "old" }, would: { c: 2 } } });
    expect(counted["armsWould"]).toEqual({ c: 2 });
    const plain = recallDecisionRecord(d, { date: TODAY });
    expect(plain["arms"]).toBeUndefined();
  });
});

describe("probe-oq4 by arm", () => {
  /** Any change's name: the report reads it off the rows. */
  const CHANGE = "some-change";
  const row = (name: string, p: Record<string, unknown>) => ({ name, day: 1, payload: JSON.stringify(p) });

  test("per arm: footnotes delivered, expanded %, hit rate, the 0-3 rating mix and n; sessions with no arms left out and counted", () => {
    const rows = [
      // old arm: two sessions, 4 footnotes, 1 expanded
      row("recall.decision", { session: "o1", date: TODAY, turn: 1, footnotes: [{ id: "m1" }, { id: "m2" }], surfaced: [], arms: { [CHANGE]: "old" } }),
      row("recall.decision", { session: "o2", date: TODAY, turn: 1, footnotes: [{ id: "m3" }, { id: "m4" }], surfaced: [], arms: { [CHANGE]: "old" } }),
      row("recall.credit", { session: "o1", date: TODAY, expandedIds: ["m1"], shownLoud: 0, unusedLoud: 0, shownFootnotes: 2, unusedFootnotes: 1, shownPointers: 0, unusedPointers: 0 }),
      row("recall.rated", { session: "o1", date: TODAY, ratings: [{ id: "m1", score: 3, lane: "footnotes" }, { id: "m2", score: 0, lane: "footnotes" }] }),
      // new arm: one session, 2 footnotes, both expanded
      row("recall.decision", { session: "n1", date: TODAY, turn: 1, footnotes: [{ id: "m5" }, { id: "m6" }], surfaced: [], arms: { [CHANGE]: "new" } }),
      row("recall.credit", { session: "n1", date: TODAY, expandedIds: ["m5", "m6"], shownLoud: 0, unusedLoud: 0, shownFootnotes: 2, unusedFootnotes: 0, shownPointers: 0, unusedPointers: 0 }),
      row("recall.rated", { session: "n1", date: TODAY, ratings: [{ id: "m5", score: 2, lane: "footnotes" }] }),
      // o2 had a turn before the opt-in: partial, counted on its arm
      row("recall.decision", { session: "o2", date: TODAY, turn: 0, footnotes: [], surfaced: [] }),
      // a session from before the arms (or a store not opted in)
      row("recall.decision", { session: "x1", date: TODAY, turn: 1, footnotes: [{ id: "m7" }], surfaced: [] }),
    ];
    const r = probeByArm(rows, CHANGE);
    expect(r.unarmed).toBe(1);
    const old = r.arms.find((x) => x.arm === "old");
    const nu = r.arms.find((x) => x.arm === "new");
    expect(old?.sessions).toBe(2);
    expect(old?.footnotesDelivered).toBe(4);
    expect(old?.footnotesExpanded).toBe(1);
    expect(old?.hit).toEqual({ shown: 2, used: 1 });
    expect(old?.ratings).toEqual([1, 0, 0, 1]);
    expect(nu?.sessions).toBe(1);
    expect(nu?.footnotesDelivered).toBe(2);
    expect(nu?.footnotesExpanded).toBe(2);
    expect(nu?.ratings).toEqual([0, 0, 1, 0]);
    const text = renderByArm(r).join("\n");
    expect(text).toContain(CHANGE);
    expect(text).toMatch(/old\s+2\s+4\s+1\s+25\.0%/);
    expect(text).toContain("1 session(s) carry no arm");
    expect(r.partial).toBe(1);
    expect(text).toContain("1 session(s) have turns on both sides");
  });

  test("`counterparts probe-oq4` on an opted-in store prints the by-arm table from the hook's own rows", () => {
    setSystemTime(at(LIVE.start));
    const a = adapter({ sessionArms: true });
    world(a);
    prompt(a, sessionOn(LT3P_ARM, "old", "sess-cli"), "the rotary compost tumbler again");
    prompt(a, sessionOn(LT3P_ARM, "new", "sess-cli"), "the rotary compost tumbler again");
    a.counterpart.close();
    closers.splice(0);
    const out: string[] = [];
    expect(probeCommand(dir, { out: (l) => out.push(l), err: () => {} }, true)).toBe(0);
    const top = out.findIndex((l) => l.startsWith(`by arm — ${LT3P_ARM}`));
    expect(top).toBeGreaterThan(-1);
    expect(out[top + 2]).toMatch(/^old\s+1\s+[1-9]/);
    expect(out[top + 3]).toMatch(/^new\s+1\s+[1-9]/);
  });

  test("no row carries arms: the view says nothing at all", () => {
    expect(renderByArm(probeByArm([row("recall.decision", { session: "x", footnotes: [] })], CHANGE))).toEqual([]);
  });
});

// Pinned from the first run of this build (2026-11-30). Do not regenerate while an arm is live.
const GOLDEN: ("old" | "new")[] = ["old", "new", "old", "old", "old", "new", "new", "new"];
