/**
 * LT3-D (2026-12-01, an experiment, `core/recall/demote.ts`): a memory rated
 * 0-1 as a footnote in two or more earlier sessions, and never 2-3, is held
 * back from the quiet tier for up to `LT3D_HOLD_DAYS` lived days — in the
 * sessions the `lt3d-demote` arm puts on "new", on a store with
 * `"sessionArms": true`. The control arm shows it as ever and logs it.
 *
 * The rule is pinned on the pure function (`heldFrom`): footnote ratings
 * only, earlier sessions only, before the turn only, a 2-3 clears, it lapses.
 * Then through the real doors: turns through the UserPromptSubmit hook
 * (`Adapter#userPromptSubmit`), the decision row as the read will find it,
 * deliberate recall through the MCP server's `recall` tool.
 *
 * Hermetic: every store is a fresh temp dir, removed after.
 */
import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openAdapter } from "../src/adapters/claude-code/index.js";
import { toHookInput } from "../src/adapters/claude-code/bin/hook.js";
import type { AdapterConfig } from "../src/adapters/config.js";
import { firedCommand, probeCommand } from "../src/adapters/cli/commands-readings.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import { ARMS, hashArm } from "../src/core/recall/arms.js";
import { tagMemory } from "../src/core/store/wave2.js";
import {
  LT3D_ARM,
  LT3D_NOTE_KEY,
  RATED_EVENT_NAME,
  TUNABLES as RECALL,
  heldFrom,
  heldIds,
  holdRows,
  ownerPreference,
  refreshHold,
} from "../src/core/recall/index.js";
import type { HoldRow } from "../src/core/recall/index.js";
import { findable } from "./store-fixture.js";

const SCOPE = "/work/lt3d";
const ZONE = "UTC";
const TODAY = "2026-12-02";

let dir: string;
const closers: { close(): void }[] = [];
const SEE_ALSO_DEFAULT = RECALL.SEE_ALSO_NAMED_IDS;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-lt3d-"));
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

// ── the rule, pure ─────────────────────────────────────────────────────────

let seq = 0;
function row(day: number, session: string, quiet: string[], useful: string[] = []): HoldRow {
  seq += 1;
  return { seq, day, session, quiet, useful };
}

describe("heldFrom: who the hold reaches", () => {
  const t = RECALL;

  test("rated 0-1 in two distinct earlier sessions, never 2-3: eligible", () => {
    expect([...heldFrom([row(10, "a", ["m"]), row(11, "b", ["m"])], 12, "now", t)]).toEqual(["m"]);
  });

  test("one session twice is one session: not eligible", () => {
    expect(heldFrom([row(10, "a", ["m"]), row(11, "a", ["m"])], 12, "now", t).size).toBe(0);
  });

  test("the turn's own session never counts toward the sessions", () => {
    expect(heldFrom([row(10, "a", ["m"]), row(11, "now", ["m"])], 12, "now", t).size).toBe(0);
    expect(heldFrom([row(10, "a", ["m"]), row(11, "now", ["m"]), row(11, "b", ["m"])], 12, "now", t).has("m")).toBe(true);
  });

  test("history strictly before the turn: a row dated after the turn's day is not read", () => {
    expect(heldFrom([row(10, "a", ["m"]), row(13, "b", ["m"])], 12, "now", t).size).toBe(0);
  });

  test("a 2-3 rating in any lane or session, this one included, clears it — before or after the 0-1s", () => {
    expect(heldFrom([row(10, "a", ["m"]), row(11, "b", ["m"]), row(11, "c", [], ["m"])], 12, "now", t).size).toBe(0);
    expect(heldFrom([row(9, "c", [], ["m"]), row(10, "a", ["m"]), row(11, "b", ["m"])], 12, "now", t).size).toBe(0);
    expect(heldFrom([row(10, "a", ["m"]), row(11, "b", ["m"]), row(12, "now", [], ["m"])], 12, "now", t).size).toBe(0);
  });

  test("it lapses: held while its newest rating is under LT3D_HOLD_DAYS lived days old, then back", () => {
    const rows = [row(10, "a", ["m"]), row(11, "b", ["m"])];
    expect(heldFrom(rows, 11 + t.LT3D_HOLD_DAYS - 1, "now", t).has("m")).toBe(true);
    expect(heldFrom(rows, 11 + t.LT3D_HOLD_DAYS, "now", t).has("m")).toBe(false);
    // A fresh 0-1 after it came back holds it again.
    const again = [...rows, row(11 + t.LT3D_HOLD_DAYS, "c", ["m"])];
    expect(heldFrom(again, 11 + t.LT3D_HOLD_DAYS + 1, "now", t).has("m")).toBe(true);
  });

  test("a 2-3 up to LT3D_CLEAR_DAYS back still clears, past the sessions' 14-day window", () => {
    const day = 40;
    const rows = [row(day - 20, "c", [], ["m"]), row(day - 2, "a", ["m"]), row(day - 1, "b", ["m"])];
    expect(heldFrom(rows, day, "now", t).size).toBe(0);
    const older = [row(day - t.LT3D_CLEAR_DAYS, "c", [], ["m"]), row(day - 2, "a", ["m"]), row(day - 1, "b", ["m"])];
    expect(heldFrom(older, day, "now", t).has("m")).toBe(true);
  });

  test("ratings older than the window are not read", () => {
    const rows = [row(1, "a", ["m"]), row(20, "b", ["m"])];
    expect(heldFrom(rows, 21, "now", t).size).toBe(0);
  });
});

describe("holdRows: footnote ratings only", () => {
  test("loud, pointer, asked, opened and beliefs ratings never qualify; their 2-3s still clear", () => {
    const a = adapter();
    const store = a.counterpart.store;
    const day = store.livedDay();
    const lanes = ["loud", "pointers", "asked", "opened", "beliefs"];
    lanes.forEach((lane, i) => rate(a, `s-${lane}`, day, [{ id: "mem_lanes", score: 1, lane }]));
    rate(a, "s-f1", day, [{ id: "mem_one", score: 1, lane: "footnotes" }]);
    rate(a, "s-f2", day, [{ id: "mem_one", score: 0, lane: "footnotes" }, { id: "mem_two", score: 0, lane: "footnotes" }]);
    rate(a, "s-f3", day, [{ id: "mem_two", score: 1, lane: "footnotes" }, { id: "mem_two", score: 3, lane: "opened" }]);
    const note = holdRows(store, day, RECALL);
    const held = heldFrom(note.rows, day, "now", RECALL);
    expect(held.has("mem_lanes")).toBe(false);
    expect(held.has("mem_one")).toBe(true);
    expect(held.has("mem_two")).toBe(false);
  });

  test("the note: never written on the prompt path; a rating writes it only for an armed session, with the arm live and LT3D_HOLD on", () => {
    const a = adapter();
    const store = a.counterpart.store;
    const day = store.livedDay();
    rate(a, "s1", day, [{ id: "mem_x", score: 1, lane: "footnotes" }]);
    // No decision row with the arm: nothing written.
    refreshHold(store, "s1", day, TODAY, RECALL);
    expect(store.cacheNote(LT3D_NOTE_KEY)).toBeNull();
    // The prompt path reads the rows and writes nothing.
    expect(heldIds(store, day, "now", RECALL).size).toBe(0);
    expect(store.cacheNote(LT3D_NOTE_KEY)).toBeNull();
    rate(a, "s2", day, [{ id: "mem_x", score: 0, lane: "footnotes" }]);
    expect(heldIds(store, day, "now", RECALL).has("mem_x")).toBe(true);
    // An armed session's rating writes it — not with LT3D_HOLD off, not past the arm's end.
    store.appendEvent({ name: "recall.decision", day, ref: "s2", payload: { session: "s2", arms: { [LT3D_ARM]: "old" } } });
    refreshHold(store, "s2", day, TODAY, { ...RECALL, LT3D_HOLD: false });
    expect(store.cacheNote(LT3D_NOTE_KEY)).toBeNull();
    refreshHold(store, "s2", day, "2027-01-30", RECALL);
    expect(store.cacheNote(LT3D_NOTE_KEY)).toBeNull();
    refreshHold(store, "s2", day, TODAY, RECALL);
    expect(store.cacheNote(LT3D_NOTE_KEY)).not.toBeNull();
    rate(a, "s3", day, [{ id: "mem_x", score: 2, lane: "footnotes" }]);
    // Stale note: read from the rows.
    expect(heldIds(store, day, "now", RECALL).has("mem_x")).toBe(false);
    // A rating from an UNARMED session (a night run, another host) still refreshes a note that exists, while the arm is live.
    const before = store.cacheNote(LT3D_NOTE_KEY);
    refreshHold(store, "s3", day, TODAY, RECALL);
    const after = store.cacheNote(LT3D_NOTE_KEY);
    expect(after).not.toBe(before);
    expect(JSON.parse(after ?? "{}").through).toBe(store.eventLog({ name: RATED_EVENT_NAME, order: "desc", limit: 1 })[0]?.seq);
    // ... but not past the arm's end, nor with LT3D_HOLD off.
    rate(a, "s4", day, [{ id: "mem_y", score: 1, lane: "footnotes" }]);
    refreshHold(store, "s4", day, "2027-01-30", RECALL);
    refreshHold(store, "s4", day, TODAY, { ...RECALL, LT3D_HOLD: false });
    expect(store.cacheNote(LT3D_NOTE_KEY)).toBe(after);
  });
});

describe("ownerPreference: the exemption", () => {
  test("said by the owner, or about the owner or us: exempt; anything else is not", () => {
    expect(ownerPreference({ said_by: "owner", about: "work" })).toBe(true);
    expect(ownerPreference({ said_by: "owner", about: null })).toBe(true);
    expect(ownerPreference({ said_by: null, about: "us" })).toBe(true);
    expect(ownerPreference({ said_by: "self", about: "owner" })).toBe(true);
    expect(ownerPreference({ said_by: "self", about: "work" })).toBe(false);
    expect(ownerPreference({ said_by: null, about: null })).toBe(false);
    expect(ownerPreference({ said_by: "inferred", about: "me" })).toBe(false);
    // No row to read: counted as one (the safe side for a hold).
    expect(ownerPreference(undefined)).toBe(true);
    // In the core, or protected: the era's exempt rule, shared (`store#ownerKeptRow`).
    expect(ownerPreference({ said_by: "self", about: "work", promoted_identity: 1 })).toBe(true);
    expect(ownerPreference({ said_by: "self", about: "work", protected: 1 })).toBe(true);
  });

  test("a tag that reads as a ruling or preference exempts it too, whoever said it", () => {
    const work = { said_by: "self", about: "work" };
    for (const tag of [
      "feedback",
      "rulings",
      "mike ruling",
      "mike_ruling",
      "standing preferences",
      "standing_preferences",
      "preference",
      "pref",
      "how we work",
      "how-we-work",
      "how-i-work",
      "style guide",
      "style-guide",
      "house rules",
      "house-rules",
      "working-with-mike",
    ]) {
      expect(ownerPreference(work, ["counterparts", tag])).toBe(true);
    }
    for (const tag of ["rules", "rule 10", "benchmark rules", "release", "mike"]) expect(ownerPreference(work, [tag])).toBe(false);
  });
});

describe("the arm", () => {
  test("is in the registry, live on the day the rows say, and splits independently of OQ4's", () => {
    const a = ARMS.find((x) => x.name === LT3D_ARM);
    expect(a).toBeDefined();
    expect(a!.start <= TODAY && TODAY <= a!.end).toBe(true);
    const quad = { oo: 0, on: 0, no: 0, nn: 0 };
    for (let i = 0; i < 4000; i++) {
      const s = `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
      const k = `${hashArm("oq4-header", s)[0]}${hashArm(LT3D_ARM, s)[0]}` as keyof typeof quad;
      quad[k] += 1;
    }
    for (const n of Object.values(quad)) expect(n / 4000).toBeGreaterThan(0.22);
  });
});

// ── through the real doors ─────────────────────────────────────────────────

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

/** A rating row as `session_end`'s `rated` writes it (the fields the hold reads). */
function rate(a: Adapter, session: string, day: number, ratings: { id: string; score: number; lane: string }[]): void {
  a.counterpart.store.appendEvent({ name: RATED_EVENT_NAME, day, ref: session, payload: { session, ratings: ratings.map((r) => ({ ...r, drewOn: false })) } });
}

function decisionRow(a: Adapter, session: string): Record<string, unknown> {
  const r = a.counterpart.store.eventLog({ name: "recall.decision", ref: session, order: "desc", limit: 1 })[0];
  return JSON.parse(r?.payload ?? "{}") as Record<string, unknown>;
}

/** The first session id (by a counter) that hashes to `want` for the hold's arm. */
function sessionOn(want: "old" | "new", prefix: string): string {
  for (let i = 0; ; i++) {
    const id = `${prefix}-${String(i)}`;
    if (hashArm(LT3D_ARM, id) === want) return id;
  }
}

const TURN = "the rotary compost tumbler again";

/** A store with a life in it, a few memories a tumbler turn reaches quietly, one of them Mike's preference. */
function world(a: Adapter): { target: string; preference: string } {
  const store = findable(a.counterpart.store);
  const topics = ["library Sundays hours", "printer jams paper", "kitchen tap drips", "garage battery opener", "bus route minutes", "dentist cleaning booked"];
  for (let i = 0; i < 120; i++) store.put({ type: "memory", kind: "fact", body: `Note ${String(i)}: the ${topics[i % topics.length] as string} again, day ${String(i)}.` });
  for (let i = 0; i < 200; i++) store.put({ type: "memory", kind: "fact", body: `Unrelated record ${String(i)} about item${String(i)} and widget${String(i)}.` });
  const ids: string[] = [];
  for (let i = 0; i < 1; i++) {
    ids.push(store.put({ type: "memory", kind: "fact", title: `Tumbler note ${String(i)}`, body: `The rotary compost tumbler needed attention, entry ${String(i)}.` }));
  }
  const preference = store.put({
    type: "memory",
    kind: "fact",
    title: "Mike: compost tumbler notes go out plain",
    body: "Mike: when we write up the rotary compost tumbler, paste-ready text goes out plain, never in a quote block.",
    saidBy: "owner",
    about: "us",
  });
  return { target: ids[0] as string, preference };
}

/** Two earlier sessions rated both 1 (footnotes), and a third rated the preference 1 too. */
function ratedTwice(a: Adapter, ids: readonly string[]): void {
  const day = a.counterpart.store.livedDay();
  for (const s of ["earlier-1", "earlier-2", "earlier-3"]) rate(a, s, day, ids.map((id) => ({ id, score: 1, lane: "footnotes" })));
}

describe("through the UserPromptSubmit hook", () => {
  test("before any rating both arms show the memories, and no row carries lt3d", () => {
    const a = adapter({ sessionArms: true });
    const { target, preference } = world(a);
    for (const want of ["old", "new"] as const) {
      const s = sessionOn(want, `plain-${want}`);
      const t = prompt(a, s, TURN);
      expect(t.footnotes).toContain(target);
      expect(t.injection).toContain(preference);
      const r = decisionRow(a, s);
      expect((r["arms"] as Record<string, string>)[LT3D_ARM]).toBe(want);
      expect("lt3d" in r).toBe(false);
    }
  });

  test("treatment: the held memory is absent from the footnotes and logged; the owner's preference still shows", () => {
    const a = adapter({ sessionArms: true });
    const { target, preference } = world(a);
    ratedTwice(a, [target, preference]);
    const s = sessionOn("new", "treat");
    const t = prompt(a, s, TURN);
    expect(t.footnotes).not.toContain(target);
    expect(t.injection).not.toContain(target);
    // Mike's 05:42 guard: a standing preference rated 1 again and again is never held.
    // Shown: as a title, or in full when LT3-P's arm puts this session on "new".
    expect(t.injection).toContain(preference);
    const r = decisionRow(a, s);
    expect(r["lt3d"]).toEqual({ held: [target], exempt: [preference] });
    expect(r["armsWould"]).toBeUndefined();
    // The gate's own verdict, as the in-memory decision carries it.
    const d = a.counterpart.recallForTurn({ sessionId: sessionOn("new", "treat-v"), text: TURN }, { arms: true }).decision;
    expect(d.verdicts.find((v) => v.id === target)?.verdict).toBe("held");
    expect(d.verdicts.find((v) => v.id === preference)?.verdict).toBe("footnoted");
  });

  test("control: the same memory is shown as ever, and logged the same way, with the would-have tally", () => {
    const a = adapter({ sessionArms: true });
    const { target, preference } = world(a);
    ratedTwice(a, [target, preference]);
    const s = sessionOn("old", "ctrl");
    const t = prompt(a, s, TURN);
    expect(t.footnotes).toContain(target);
    expect(t.injection).toContain(preference);
    const r = decisionRow(a, s);
    expect(r["lt3d"]).toEqual({ held: [target], exempt: [preference] });
    expect((r["armsWould"] as Record<string, number>)[LT3D_ARM]).toBe(1);
    // Shown once, then the session's dedup: the next turn neither shows nor re-logs it.
    prompt(a, s, TURN);
    const next = decisionRow(a, s);
    expect(((next["lt3d"] as { held?: string[] } | undefined)?.held ?? []).includes(target)).toBe(false);
  });

  test("a work note the counterpart wrote, tagged as feedback, is exempt too", () => {
    const a = adapter({ sessionArms: true });
    const { target } = world(a);
    tagMemory(a.counterpart.store, target, ["feedback"], "writer", Date.now());
    ratedTwice(a, [target]);
    const s = sessionOn("new", "tagged");
    expect(prompt(a, s, TURN).injection).toContain(target);
    expect(decisionRow(a, s)["lt3d"]).toEqual({ held: [], exempt: [target] });
  });

  test("a store not opted in: no hold, no lt3d, the row as before", () => {
    const a = adapter();
    const { target } = world(a);
    ratedTwice(a, [target]);
    const s = sessionOn("new", "plain");
    const t = prompt(a, s, TURN);
    expect(t.footnotes).toContain(target);
    const r = decisionRow(a, s);
    expect("lt3d" in r).toBe(false);
    expect("arms" in r).toBe(false);
  });

  test("LT3D_HOLD off: no hold and nothing logged, on an opted-in store", () => {
    const a = adapter({ sessionArms: true });
    const { target } = world(a);
    ratedTwice(a, [target]);
    (a.counterpart.recall.tunables as { LT3D_HOLD: boolean }).LT3D_HOLD = false;
    const s = sessionOn("new", "off");
    const t = prompt(a, s, TURN);
    expect(t.footnotes).toContain(target);
    expect("lt3d" in decisionRow(a, s)).toBe(false);
  });

  test("a later 2 clears it: the next treatment session shows it again", () => {
    const a = adapter({ sessionArms: true });
    const { target } = world(a);
    ratedTwice(a, [target]);
    rate(a, "earlier-4", a.counterpart.store.livedDay(), [{ id: target, score: 2, lane: "footnotes" }]);
    const s = sessionOn("new", "cleared");
    expect(prompt(a, s, TURN).footnotes).toContain(target);
  });

  test("deliberate recall is unaffected: the MCP recall tool finds the held memory, by question and by id", async () => {
    const a = adapter({ sessionArms: true });
    const { target } = world(a);
    ratedTwice(a, [target]);
    const s = sessionOn("new", "deliberate");
    expect(prompt(a, s, TURN).footnotes).not.toContain(target);
    const server = new McpServer({ counterpart: a.counterpart, session: s, scope: SCOPE, registryDir: join(dir, "registry"), now: () => Date.now() });
    const asked = (await server.call("recall", { question: "rotary compost tumbler", mode: "facts" })).structuredContent;
    expect(asked["ids"] as string[]).toContain(target);
    const byId = (await server.call("recall", { ids: [target] })).structuredContent;
    expect(JSON.stringify(byId)).toContain(target);
  });
});

describe("the review of #886: see-also, night runs, observer", () => {
  /** A held memory no turn word reaches, named by id in a tumbler note the turn does reach. */
  function named(a: Adapter): { far: string } {
    world(a);
    const store = a.counterpart.store;
    const far = store.put({ type: "memory", kind: "fact", title: "Gazebo paint", body: "The gazebo trim takes the sage green paint, two coats." });
    store.put({ type: "memory", kind: "fact", title: "Tumbler note 9", body: `The rotary compost tumbler again needs the hinge oiled; see ${far}.` });
    ratedTwice(a, [far]);
    return { far };
  }

  test("an eligible memory see-also brings along is logged in control, and its refusal logged in treatment", () => {
    // See-also is off by default since the PP1 revert (2026-12-15); this case is about it, so it is on here.
    (RECALL as { SEE_ALSO_NAMED_IDS: boolean }).SEE_ALSO_NAMED_IDS = true;
    try {
      const a = adapter({ sessionArms: true });
      const { far } = named(a);
      const ctrl = sessionOn("old", "sa-ctrl");
      expect(prompt(a, ctrl, TURN).footnotes).toContain(far);
      expect((decisionRow(a, ctrl)["lt3d"] as { held: string[] }).held).toContain(far);
      const treat = sessionOn("new", "sa-treat");
      expect(prompt(a, treat, TURN).footnotes).not.toContain(far);
      expect((decisionRow(a, treat)["lt3d"] as { held: string[] }).held).toContain(far);
    } finally {
      (RECALL as { SEE_ALSO_NAMED_IDS: boolean }).SEE_ALSO_NAMED_IDS = SEE_ALSO_DEFAULT;
    }
  });

  test("a night run's turn carries no arms, so nothing is held or logged", () => {
    const a = adapter({ sessionArms: true });
    const { target } = world(a);
    ratedTwice(a, [target]);
    const s = sessionOn("new", "night");
    const input = toHookInput(
      { session_id: s, hook_event_name: "UserPromptSubmit", cwd: SCOPE, prompt: TURN },
      { scope: SCOPE, timeZone: ZONE, env: { CLAUDE_CODE_ENTRYPOINT: "cli", COUNTERPARTS_NIGHT_RUN: "1" }, dataDir: dir },
    );
    a.userPromptSubmit(input);
    const r = decisionRow(a, s);
    expect("arms" in r).toBe(false);
    expect("lt3d" in r).toBe(false);
  });

  test("under observer no turn holds, whatever arms it carries", () => {
    const a = adapter({ sessionArms: true });
    const { target } = world(a);
    ratedTwice(a, [target]);
    a.counterpart.close();
    closers.splice(0);
    const watcher = Counterpart.open({ dir, observer: true });
    closers.push(watcher);
    const d = watcher.recall.build({ sessionId: sessionOn("new", "obs"), text: TURN, arms: { arms: { [LT3D_ARM]: "new" }, would: {} } }).decision;
    expect(d.footnotes).toContain(target);
    expect(d.lt3d).toBeUndefined();
  });
});

describe("the read: `counterparts mechanisms` and `probe-oq4`", () => {
  test("both arms' held picks are counted, and the control arm's are joined to their ratings", () => {
    const a = adapter({ sessionArms: true });
    const { target } = world(a);
    ratedTwice(a, [target]);
    const ctrl = sessionOn("old", "read-ctrl");
    const treat = sessionOn("new", "read-treat");
    expect(prompt(a, ctrl, TURN).footnotes).toContain(target);
    expect(prompt(a, treat, TURN).footnotes).not.toContain(target);
    // The control session rates what it was shown: the would-be-held memory a 1.
    rate(a, ctrl, a.counterpart.store.livedDay(), [{ id: target, score: 1, lane: "footnotes" }]);
    a.counterpart.close();
    closers.splice(0);

    const out: string[] = [];
    expect(firedCommand(dir, { out: (l) => out.push(l), err: () => {} }, true, () => Date.now())).toBe(0);
    const line = out.find((l) => l.startsWith("LT3-D hold"));
    expect(line).toBeDefined();
    expect(line).toContain("old 1 sessions");
    expect(line).toContain("1 would-be-held (1 shown), rated 0/1/2/3 0/1/0/0 (0 unrated)");
    expect(line).toContain("new 1 sessions");
    expect(line).toContain("1 held back");

    const probe: string[] = [];
    expect(probeCommand(dir, { out: (l) => probe.push(l), err: () => {} }, true)).toBe(0);
    const at = probe.findIndex((l) => l.startsWith("LT3-D hold by arm"));
    expect(at).toBeGreaterThan(-1);
    expect(probe[at + 2]).toMatch(/^old\s+1\s+1\s/);
    expect(probe[at + 3]).toMatch(/^new\s+1\s+1\s/);
  });
});
