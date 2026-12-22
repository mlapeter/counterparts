/**
 * LT3-P (2026-12-01, an experiment, `core/recall/prefs.ts`): an owner
 * preference the turn cues into the quiet tier is shown IN FULL, with its id,
 * in the sessions the `lt3p-prefs` arm puts on "new", on a store with
 * `"sessionArms": true`; the control arm shows it as a title and logs the pick.
 *
 * Through the real doors: turns through the UserPromptSubmit hook, the
 * decision row as the read finds it, a rating through `rateShown`. The render's
 * byte rule on the render itself.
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
import { ARMS, hashArm } from "../src/core/recall/arms.js";
import { FRAMING, LT3D_ARM, LT3P_ARM, ownerPreference, pickPreferences, render } from "../src/core/recall/index.js";
import { aboutOwnerPreference, ownerPreference as shared } from "../src/core/recall/owner-preference.js";
import { loadTurnCues, turnCueRef } from "../src/core/recall/session.js";
import { findable } from "./store-fixture.js";

const SCOPE = "/work/lt3p";
const ZONE = "UTC";
const TODAY = "2026-12-16";

let dir: string;
const closers: { close(): void }[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-lt3p-"));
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

describe("the pick, pure", () => {
  test("cued preferences only, in the gate's order, at most max; the rest capped", () => {
    const pref = (id: string): boolean => id.startsWith("p");
    const r = pickPreferences(
      [
        { id: "p1", uncued: false },
        { id: "x1", uncued: false },
        { id: "p2", uncued: true },
        { id: "p3", uncued: false },
        { id: "p4", uncued: false },
      ],
      pref,
      2,
    );
    expect(r).toEqual({ picks: ["p1", "p3"], capped: ["p4"] });
  });

  test("LT3-D's exemption stays wide; LT3-P's pick is about him or us, in his words or from before said_by", () => {
    expect(ownerPreference).toBe(shared);
    expect(aboutOwnerPreference({ said_by: "owner", about: "us" })).toBe(true);
    expect(aboutOwnerPreference({ said_by: null, about: "owner" })).toBe(true);
    // An inferred guess or the counterpart's own note about him is never shown in full as his preference.
    expect(aboutOwnerPreference({ said_by: "inferred", about: "owner" })).toBe(false);
    expect(aboutOwnerPreference({ said_by: "self", about: "us" })).toBe(false);
    expect(ownerPreference({ said_by: "inferred", about: "owner" })).toBe(true);
    // Wide for LT3-D's exemption, not picked for LT3-P: an owner-said work fact, a missing row.
    expect(ownerPreference({ said_by: "owner", about: "work" })).toBe(true);
    expect(aboutOwnerPreference({ said_by: "owner", about: "work" })).toBe(false);
    expect(aboutOwnerPreference(undefined)).toBe(false);
  });

  test("narrowed 12-18: a standing ruling's shape, by the store's fields", () => {
    const ruling = { said_by: "owner", about: "us", kind: "fact", status: null, event_date: null, occurred_on: "2026-11-04", title: "Mike: set an effort level" };
    expect(aboutOwnerPreference(ruling)).toBe(true);
    // A ruling marked as said (`done`), and an owner's ruling about the counterpart (kind self, his words), stay.
    expect(aboutOwnerPreference({ ...ruling, status: "done" })).toBe(true);
    expect(aboutOwnerPreference({ ...ruling, kind: "self" })).toBe(true);
    // A row learned before said_by existed (none of the v12 marks) still passes; the same row learned since does not.
    const old = { said_by: null, about: "owner", kind: "person", status: null, occurred_on: null, event_date: null, learned_on: "2026-09-30" };
    expect(aboutOwnerPreference(old)).toBe(true);
    expect(aboutOwnerPreference({ ...old, learned_on: "2026-12-17" })).toBe(false);
    // Out: a reminder date, a plan / idea / question, an unattributed v12-era row, the counterpart's own self note, a thanks.
    expect(aboutOwnerPreference({ ...ruling, event_date: "2027-03-03" })).toBe(false);
    expect(aboutOwnerPreference({ ...ruling, status: "proposed" })).toBe(false);
    for (const status of ["planned", "asked", "done"]) expect(aboutOwnerPreference({ ...ruling, status })).toBe(true);
    expect(aboutOwnerPreference({ ...ruling, said_by: null, status: "done" })).toBe(false);
    expect(aboutOwnerPreference({ ...ruling, said_by: null })).toBe(false);
    expect(aboutOwnerPreference({ ...ruling, said_by: null, occurred_on: null, kind: "self" })).toBe(false);
    expect(aboutOwnerPreference({ ...ruling, title: "Mike signed off with thanks" })).toBe(false);
    expect(aboutOwnerPreference({ ...ruling, title: "Mike thanked me for the day" })).toBe(false);
  });

  test("the arm starts 12-15, after OQ4's last day, and ends 2027-01-12", () => {
    const a = ARMS.find((x) => x.name === LT3P_ARM);
    expect(a?.start).toBe("2026-12-15");
    expect(a?.end).toBe("2027-01-12");
    const oq4 = ARMS.find((x) => x.name === "oq4-header");
    expect(oq4 === undefined || oq4.end < (a?.start ?? "")).toBe(true);
  });

  test("the arm is live and splits independently of OQ4's and LT3-D's", () => {
    const a = ARMS.find((x) => x.name === LT3P_ARM);
    expect(a !== undefined && a.start <= TODAY && TODAY <= a.end).toBe(true);
    const cells = new Map<string, number>();
    const n = 8000;
    for (let i = 0; i < n; i++) {
      const s = `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
      const k = `${hashArm("oq4-header", s)}${hashArm(LT3D_ARM, s)}${hashArm(LT3P_ARM, s)}`;
      cells.set(k, (cells.get(k) ?? 0) + 1);
    }
    expect(cells.size).toBe(8);
    for (const c of cells.values()) expect(c / n).toBeGreaterThan(0.1);
  });
});

describe("the render's bytes", () => {
  const resolve = (id: string) => ({ title: `Title ${id}`, gist: `Gist ${id}`, body: `Body of ${id}: ${"word ".repeat(60)}` });
  const base = { turn: 1, affectFlag: false, surfaced: [], gistBytes: 240, titleBytes: 80, pressureRatio: 0.9, preferenceBytes: 1000 };

  test("in full, with its id, in its own block before the footnotes", () => {
    const r = render({ ...base, footnotes: ["mem_f1"], preferences: ["mem_p1"], budgetBytes: 9000 }, resolve);
    expect(r.text).toContain(FRAMING.preferencesHeader);
    expect(r.text).toContain("Body of mem_p1");
    expect(r.text).toContain("[mem_p1]");
    expect(r.preferences).toEqual(["mem_p1"]);
    expect(r.sentinel).toContain("preferences=1");
  });

  test("under pressure a full preference becomes a title before any footnote is cut, and the trim says so", () => {
    const full = render({ ...base, footnotes: ["mem_f1", "mem_f2"], preferences: ["mem_p1"], budgetBytes: 9000 }, resolve);
    const tight = render({ ...base, footnotes: ["mem_f1", "mem_f2"], preferences: ["mem_p1"], budgetBytes: full.bytes - 50 }, resolve);
    expect(tight.preferences).toEqual([]);
    expect(tight.footnotes).toEqual(["mem_p1", "mem_f1", "mem_f2"]);
    expect(tight.trimmed).toEqual([{ lane: "preference", id: "mem_p1" }]);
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

function decisionRow(a: Adapter, session: string): Record<string, unknown> {
  const r = a.counterpart.store.eventLog({ name: "recall.decision", ref: session, order: "desc", limit: 1 })[0];
  return JSON.parse(r?.payload ?? "{}") as Record<string, unknown>;
}

function sessionOn(want: "old" | "new", prefix: string): string {
  for (let i = 0; ; i++) {
    const id = `${prefix}-${String(i)}`;
    if (hashArm(LT3P_ARM, id) === want) return id;
  }
}

const TURN = "the rotary compost tumbler again";
const BODY = "Mike: when we write up the rotary compost tumbler, paste-ready text goes out plain, never in a quote block, because quote blocks break his formatting.";

function world(a: Adapter): { note: string; preference: string } {
  const store = findable(a.counterpart.store);
  const topics = ["library Sundays hours", "printer jams paper", "kitchen tap drips", "garage battery opener", "bus route minutes", "dentist cleaning booked"];
  for (let i = 0; i < 120; i++) store.put({ type: "memory", kind: "fact", body: `Note ${String(i)}: the ${topics[i % topics.length] as string} again, day ${String(i)}.` });
  for (let i = 0; i < 200; i++) store.put({ type: "memory", kind: "fact", body: `Unrelated record ${String(i)} about item${String(i)} and widget${String(i)}.` });
  const note = store.put({ type: "memory", kind: "fact", title: "Tumbler note 0", body: "The rotary compost tumbler needed attention, entry 0." });
  const preference = store.put({ type: "memory", kind: "fact", title: "Mike: tumbler write-ups go out plain", body: BODY, saidBy: "owner", about: "us" });
  return { note, preference };
}

describe("through the UserPromptSubmit hook", () => {
  test("treatment: the owner's preference shows in full with its id; the ordinary note stays a title; once per session", () => {
    const a = adapter({ sessionArms: true });
    const { note, preference } = world(a);
    const s = sessionOn("new", "treat");
    const t = prompt(a, s, TURN);
    expect(t.injection).toContain(FRAMING.preferencesHeader);
    expect(t.injection).toContain(`${BODY} [${preference}]`);
    expect(t.footnotes).toContain(note);
    expect(t.footnotes).not.toContain(preference);
    const r = decisionRow(a, s);
    expect(r["lt3p"]).toEqual({ picks: [preference], full: [preference], degraded: [], capped: [] });
    // `surfaced` stays loud only (review of #887); the full showing is `lt3p.full`.
    expect((r["surfaced"] as { id: string }[]).map((x) => x.id)).not.toContain(preference);
    expect(r["armsWould"]).toBeUndefined();
    // Unrated, it counts against the boundary's coverage: 1 footnote + 1 full showing shown, 0 rated.
    expect(a.counterpart.rateShown(s, [{ id: note, score: 1 }]).coverage).toEqual({ shown: 2, rated: 1 });
    // A session rates it: it was shown, so the rating is kept (the loud lane: shown in full).
    const rated = a.counterpart.rateShown(s, [{ id: preference, score: 2 }]);
    expect(rated.refused).toEqual([]);
    expect(rated.rated[0]?.lane).toBe("loud");
    // Once per session: the next turn neither shows nor re-picks it.
    const again = prompt(a, s, TURN);
    expect(again.injection).not.toContain(BODY);
    expect(((decisionRow(a, s)["lt3p"] as { picks?: string[] } | undefined)?.picks ?? []).includes(preference)).toBe(false);
  });

  test("a turn that shows only a preference in full still records its cue words (R3), like any turn that showed a memory", () => {
    const a = adapter({ sessionArms: true });
    const { preference } = world(a);
    const s = sessionOn("new", "cues");
    const t = prompt(a, s, "paste-ready write-ups, quote blocks and formatting");
    expect(t.footnotes).toEqual([]);
    const r = decisionRow(a, s);
    expect((r["lt3p"] as { full: string[] }).full).toEqual([preference]);
    expect(loadTurnCues(a.counterpart.store, s, turnCueRef(r["turn"] as number))).not.toBeNull();
  });

  test("control: shown as a title, the pick logged, with the would-have tally", () => {
    const a = adapter({ sessionArms: true });
    const { preference } = world(a);
    const s = sessionOn("old", "ctrl");
    const t = prompt(a, s, TURN);
    expect(t.footnotes).toContain(preference);
    expect(t.injection).not.toContain(BODY);
    expect(t.injection).not.toContain(FRAMING.preferencesHeader);
    const r = decisionRow(a, s);
    expect(r["lt3p"]).toEqual({ picks: [preference], full: [], degraded: [], capped: [] });
    expect((r["armsWould"] as Record<string, number>)[LT3P_ARM]).toBe(1);
  });

  test("an INFERRED memory about him stays a title: never shown in full as his preference", () => {
    const a = adapter({ sessionArms: true });
    world(a);
    const guess = a.counterpart.store.put({
      type: "memory",
      kind: "fact",
      title: "Mike seems tired of tumbler test runs",
      body: "Mike seems tired of the rotary compost tumbler test runs, so maybe always skip them.",
      saidBy: "inferred",
      about: "owner",
    });
    const s = sessionOn("new", "inferred");
    const t = prompt(a, s, TURN);
    expect(t.footnotes).toContain(guess);
    expect(t.injection).not.toContain("maybe always skip them");
    expect(((decisionRow(a, s)["lt3p"] as { picks?: string[] } | undefined)?.picks ?? []).includes(guess)).toBe(false);
  });

  test("at most 3 a turn in full; a fourth stays a title, logged capped", () => {
    const a = adapter({ sessionArms: true });
    world(a);
    const rules = [
      "Mike: the rotary compost tumbler again: skip jargon, name each hinge plainly.",
      "Mike: rotary compost tumbler again means photos first, measurements after.",
      "Mike: for the rotary compost tumbler again, one recommendation with a reason.",
      "Mike: rotary compost tumbler again, keep any checklist under five lines.",
      "Mike: the rotary compost tumbler again gets a plain answer before the background.",
    ];
    for (const [i, body] of rules.entries()) {
      a.counterpart.store.put({ type: "memory", kind: "fact", title: `Mike: tumbler rule ${String(i)}`, body, saidBy: "owner", about: "us" });
    }
    const s = sessionOn("new", "cap");
    prompt(a, s, TURN);
    const l = decisionRow(a, s)["lt3p"] as { picks: string[]; full: string[]; capped: string[] };
    // More than three cued: three in full, the rest titles, logged.
    expect(l.picks.length + l.capped.length).toBeGreaterThan(3);
    expect(l.picks.length).toBe(3);
    expect(l.full.length).toBe(3);
    for (const id of l.capped) expect(decisionRow(a, s)["footnotes"] as { id: string }[]).toContainEqual(expect.objectContaining({ id }));
  });

  test("a tight budget turns the full preference back into a title before any footnote is cut, and the row says so", () => {
    const a = adapter({ sessionArms: true, injectionBudgetBytes: 450 });
    const { note, preference } = world(a);
    const s = sessionOn("new", "tight");
    const t = prompt(a, s, TURN);
    expect(t.injection).not.toContain(BODY);
    expect(t.footnotes).toContain(preference);
    expect(t.footnotes).toContain(note);
    const l = decisionRow(a, s)["lt3p"] as { picks: string[]; full: string[]; degraded: string[] };
    expect(l.picks).toEqual([preference]);
    expect(l.full).toEqual([]);
    expect(l.degraded).toEqual([preference]);
  });

  test("an owner-said WORK fact the turn cues stays a title: the pick is about him or us only", () => {
    const a = adapter({ sessionArms: true });
    world(a);
    const work = a.counterpart.store.put({
      type: "memory",
      kind: "fact",
      title: "Mike: the tumbler order goes through the garden supplier",
      body: "Mike said the rotary compost tumbler order goes through the garden supplier on Main Street, not online.",
      saidBy: "owner",
      about: "work",
    });
    const s = sessionOn("new", "work");
    const t = prompt(a, s, TURN);
    expect(t.footnotes).toContain(work);
    expect(((decisionRow(a, s)["lt3p"] as { picks?: string[] } | undefined)?.picks ?? []).includes(work)).toBe(false);
  });

  test("narrowed 12-18: a dated event, a plan, an unattributed event, the counterpart's own chapter and a thanks stay titles beside a ruling shown in full", () => {
    // A modern ruling: his words, the day he said it, marked as said. Kept.
    const RULING = "Mike: the rotary compost tumbler again: lead with one decision, then the reasons.";
    const cases: [string, string, Record<string, unknown>][] = [
      ["Tumbler delivery due", "The rotary compost tumbler again: delivery is due that Friday.", { saidBy: "owner", about: "owner", eventDate: "2026-12-30" }],
      ["Idea: a tumbler test run", "An idea: run the rotary compost tumbler test again this weekend.", { saidBy: "owner", status: "proposed", occurredOn: "2026-12-14" }],
      ["Posted: the tumbler photos", "Posted the rotary compost tumbler photos again on the forum.", { status: "done", occurredOn: "2026-12-15" }],
      ["Our tumbler afternoon, chapter 3", "The rotary compost tumbler again, and how the afternoon went.", { kind: "self" }],
      ["Mike signed off with thanks", "Mike signed off after the rotary compost tumbler again, with thanks.", { saidBy: "owner", occurredOn: "2026-12-15" }],
    ];
    for (const [i, [title, body, extra]] of cases.entries()) {
      const a = adapter({ sessionArms: true, dataDir: join(dir, `narrow-${String(i)}`) });
      world(a);
      const put = (t: string, b: string, x: Record<string, unknown>) =>
        a.counterpart.store.put({ type: "memory", kind: "fact", title: t, body: b, about: "us", ...x } as Parameters<typeof a.counterpart.store.put>[0]);
      const ruling = put("Mike: tumbler answers lead with one decision", RULING, { saidBy: "owner", status: "done", occurredOn: "2026-12-10" });
      const junk = put(title, body, extra);
      const s = sessionOn("new", `narrow-${String(i)}`);
      const t = prompt(a, s, TURN);
      const l = decisionRow(a, s)["lt3p"] as { picks: string[]; full: string[]; capped: string[] };
      expect(l.full).toContain(ruling);
      expect(t.injection).toContain(RULING);
      // Cued (it reached the footnotes), and a title: never picked, shown in full or capped.
      expect(t.footnotes).toContain(junk);
      expect(t.injection).not.toContain(body);
      expect(l.picks).not.toContain(junk);
      expect(l.capped).not.toContain(junk);
    }
  });

  test("before 12-15 the arm isn't live: today's path, nothing written", () => {
    setSystemTime(new Date("2026-12-14T15:00:00.000Z"));
    const a = adapter({ sessionArms: true });
    const { preference } = world(a);
    const s = sessionOn("new", "early");
    const t = prompt(a, s, TURN);
    expect(t.footnotes).toContain(preference);
    expect(t.injection).not.toContain(BODY);
    expect("lt3p" in decisionRow(a, s)).toBe(false);
  });

  test("a store not opted in, or LT3P_PROMOTE off: today's path, nothing written", () => {
    const plain = adapter();
    const { preference } = world(plain);
    const s = sessionOn("new", "plain");
    expect(prompt(plain, s, TURN).footnotes).toContain(preference);
    expect("lt3p" in decisionRow(plain, s)).toBe(false);
  });

  test("LT3P_PROMOTE off on an opted-in store: no full showing, no lt3p", () => {
    const a = adapter({ sessionArms: true });
    const { preference } = world(a);
    (a.counterpart.recall.tunables as { LT3P_PROMOTE: boolean }).LT3P_PROMOTE = false;
    const s = sessionOn("new", "off");
    const t = prompt(a, s, TURN);
    expect(t.footnotes).toContain(preference);
    expect(t.injection).not.toContain(BODY);
    expect("lt3p" in decisionRow(a, s)).toBe(false);
  });

  test("the read: probe-oq4 and mechanisms count both arms' picks", () => {
    const a = adapter({ sessionArms: true });
    const { preference } = world(a);
    const ctrl = sessionOn("old", "read-ctrl");
    const treat = sessionOn("new", "read-treat");
    prompt(a, ctrl, TURN);
    prompt(a, treat, TURN);
    a.counterpart.rateShown(ctrl, [{ id: preference, score: 1 }]);
    a.counterpart.rateShown(treat, [{ id: preference, score: 3 }]);
    a.counterpart.close();
    closers.splice(0);
    const out: string[] = [];
    expect(firedCommand(dir, { out: (l) => out.push(l), err: () => {} }, true, () => Date.now())).toBe(0);
    const line = out.find((l) => l.startsWith("LT3-P"));
    expect(line).toContain("old 1 sessions");
    expect(line).toContain("1 picked, shown as titles, rated 0/1/2/3 0/1/0/0");
    expect(line).toContain("new 1 sessions");
    expect(line).toContain("1 in full, rated 0/1/2/3 0/0/0/1");
    const probe: string[] = [];
    expect(probeCommand(dir, { out: (l) => probe.push(l), err: () => {} }, true)).toBe(0);
    const at = probe.findIndex((l) => l.startsWith("LT3-P preferences by arm"));
    expect(at).toBeGreaterThan(-1);
    expect(probe[at + 2]).toMatch(/^old\s+1\s+1\s/);
    expect(probe[at + 3]).toMatch(/^new\s+1\s+1\s/);
  });
});
