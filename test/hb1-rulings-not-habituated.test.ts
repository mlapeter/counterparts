/**
 * HB1 (2026-12-15, Mike's ruling, board #183 item 2 option a): an owner ruling
 * is never habituated (`HABITUATION_EXEMPT_RULINGS`, LT3-P's marker
 * `aboutOwnerPreference`).
 *
 * Through the real doors: a turn is `Counterpart#recallForTurn` (the prompt
 * hook's path, its footnotes), a rating is `session_end`'s `rated` on a real
 * McpServer. What it pins: a memory the owner said, about him or us, rated 0 in
 * many sessions is shown with no habituation lift; the same words said by the
 * counterpart or inferred are still held; the switch off restores the old
 * behaviour; a row with no attribution (nothing says it is a ruling) is held.
 *
 * Hermetic: every store is a fresh temp dir, removed after.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { McpServer } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import { habituatedFrom, habituatedIds, habituationExempted, habituationRows } from "../src/core/recall/index.js";
import type { CandidateVerdict, RecallDecision } from "../src/core/recall/index.js";
import { feedbackLoopFindings } from "../src/adapters/claude-code/doctor-feedback.js";
import { findable } from "./store-fixture.js";

const ENV = "COUNTERPARTS_DATA_DIR";
const EXPLICIT = "COUNTERPARTS_REQUIRE_EXPLICIT_DIR";
let dir: string;
let priorEnv: string | undefined;
let priorExplicit: string | undefined;
const open: { close(): void }[] = [];

beforeEach(() => {
  priorEnv = process.env[ENV];
  priorExplicit = process.env[EXPLICIT];
  dir = mkdtempSync(join(tmpdir(), "counterparts-hb1-"));
  process.env[ENV] = dir;
  process.env[EXPLICIT] = "1";
});

afterEach(() => {
  for (const c of open.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  if (priorEnv === undefined) delete process.env[ENV];
  else process.env[ENV] = priorEnv;
  if (priorExplicit === undefined) delete process.env[EXPLICIT];
  else process.env[EXPLICIT] = priorExplicit;
  rmSync(dir, { recursive: true, force: true });
});

const FILLER = [
  "The garage door opener needs a new battery soon.",
  "Rebasing keeps the history readable for reviewers.",
  "The library closes early on Sundays now.",
  "The kitchen tap drips when the pressure is high.",
  "The bus route changed and adds ten minutes.",
  "Fixed the wobbling chair leg with a shim.",
  "The printer jams on heavy paper stock.",
  "Set up a standing desk in the spare bedroom.",
  "Wrote a short letter to an old teacher.",
  "Bought hiking boots that finally fit properly.",
  "The neighbour's cat sits on the fence every evening.",
  "Replaced the smoke alarm batteries in the hall.",
  "Booked the dentist for a routine cleaning.",
  "The heating engineer comes on Thursday morning.",
  "The parcel was left with the neighbour across the road.",
  "Renewed the passport two months before the trip.",
];
const NOISE = "Mrs Okafor lent me her wicker proving basket and its drying rack.";
const OTHER = "The sourdough starter lives in the cold pantry and gets fed with rye.";
/** Reaches the memory so strongly it shows through the raised bar: how a session gets to rate it. */
const STRONG = "the wicker proving basket and drying rack Mrs Okafor lent me";
/** Reaches it well enough to clear its plain bar, not the raised one: the other memory sets the bar. */
const PROBE = "sourdough starter cold pantry rye and the rack";

/** The simulated day, as a calendar date the store and the MCP server's clock agree on. */
let calendar = 0;
function date(): string {
  return new Date(Date.UTC(2026, 7, 1 + calendar)).toISOString().slice(0, 10);
}

function brain(window?: number): Counterpart {
  const c = Counterpart.open({ dir, ...(window === undefined ? {} : { recallTunables: { HABITUATION_WINDOW_DAYS: window } }) });
  findable(c.store);
  open.push(c);
  return c;
}

function reopen(c: Counterpart, window?: number): Counterpart {
  c.close();
  open.splice(open.indexOf(c), 1);
  return brain(window);
}

function worldAs(c: Counterpart, fields: { saidBy?: "owner" | "self" | "inferred"; about?: "owner" | "us" | "me"; learnedOn?: string }): { noise: string; other: string } {
  calendar = 0;
  c.store.advanceClock(date());
  for (const body of FILLER) c.store.put({ type: "memory", kind: "fact", body });
  return { noise: c.store.put({ type: "memory", kind: "fact", body: NOISE, ...fields }), other: c.store.put({ type: "memory", kind: "fact", body: OTHER }) };
}

function turn(c: Counterpart, session: string, text: string): RecallDecision {
  return c.recallForTurn({ sessionId: session, text }).decision;
}

function shown(d: RecallDecision): string[] {
  return [...d.surfaced, ...d.footnotes];
}

function verdict(d: RecallDecision, id: string): CandidateVerdict | undefined {
  return d.verdicts.find((v) => v.id === id);
}

async function rate(c: Counterpart, session: string, rated: { id: string; score: number }[]): Promise<Record<string, unknown>> {
  const s = new McpServer({ counterpart: c, session, scope: "/work/hb1", registryDir: join(dir, "registry"), now: () => Date.parse(`${date()}T12:00:00.000Z`) });
  const out = (await s.call("session_end", { session, memories: [], rated })).structuredContent;
  return out["rated"] as Record<string, unknown>;
}

/** Two sessions are shown `id` by a turn that reaches it, and call it noise. */
async function ratedNoiseTwice(c: Counterpart, id: string): Promise<void> {
  for (const s of ["noise-1", "noise-2"]) {
    expect(shown(turn(c, s, STRONG))).toContain(id);
    expect((await rate(c, s, [{ id, score: 0 }]))["rated"]).toBe(1);
  }
}

let probes = 0;
/** A fresh session's turn, so the session's own dedup never answers for the window. */
function probe(c: Counterpart): RecallDecision {
  probes += 1;
  return turn(c, `probe-${String(probes)}`, PROBE);
}

/** Held: the gate says so, and the turn that would otherwise show it doesn't. */
function expectHeld(c: Counterpart, id: string): void {
  const d = probe(c);
  expect(verdict(d, id)?.habituated).toBe(true);
  expect(verdict(d, id)?.verdict).toBe("below-bar");
  expect(shown(d)).not.toContain(id);
}

function expectFree(c: Counterpart, id: string): void {
  const d = probe(c);
  expect(verdict(d, id)?.habituated).toBeUndefined();
  expect(shown(d)).toContain(id);
}


function brainWith(tunables: Record<string, unknown>): Counterpart {
  const c = Counterpart.open({ dir, recallTunables: tunables as never });
  findable(c.store);
  open.push(c);
  return c;
}

/** Many sessions are shown `id` and call it noise: five, well past the two habituation needs. */
async function ratedNoiseMany(c: Counterpart, id: string, sessions = 5): Promise<void> {
  for (let i = 0; i < sessions; i++) {
    const s = `noise-${String(i)}`;
    expect(shown(turn(c, s, STRONG))).toContain(id);
    expect((await rate(c, s, [{ id, score: 0 }]))["rated"]).toBe(1);
  }
}

describe("HB1: owner rulings are not habituated", () => {
  test("an owner ruling shown and rated 0 in five sessions is not damped", async () => {
    const c = brain();
    const { noise } = worldAs(c, { saidBy: "owner", about: "us" });
    await ratedNoiseMany(c, noise);
    expect(habituatedIds(c.store, c.store.livedDay(), c.recall.tunables).has(noise)).toBe(false);
    expect(habituationExempted(c.store, c.store.livedDay(), c.recall.tunables)).toBe(1);
    expectFree(c, noise);
    // The same through the rows alone (no note): the note is only a cache.
    expect(habituatedFrom(habituationRows(c.store, c.store.livedDay(), c.recall.tunables).rows, c.store.livedDay(), c.recall.tunables).has(noise)).toBe(true);
  });

  test("a row from before said_by (NULL) about the owner is a ruling too: LT3-P's own rule", async () => {
    const c = brain();
    const { noise } = worldAs(c, { about: "owner", learnedOn: "2026-09-30" });
    await ratedNoiseTwice(c, noise);
    expectFree(c, noise);
  });

  test("narrowed 12-18: an unattributed row about the owner learned since said_by existed is still damped", async () => {
    const c = brain();
    const { noise } = worldAs(c, { about: "owner" });
    await ratedNoiseTwice(c, noise);
    expectHeld(c, noise);
  });

  test("said by the counterpart about us is still damped", async () => {
    const c = brain();
    const { noise } = worldAs(c, { saidBy: "self", about: "us" });
    await ratedNoiseTwice(c, noise);
    expectHeld(c, noise);
    expect(habituationExempted(c.store, c.store.livedDay(), c.recall.tunables)).toBe(0);
  });

  test("inferred about the owner is still damped", async () => {
    const c = brain();
    const { noise } = worldAs(c, { saidBy: "inferred", about: "owner" });
    await ratedNoiseTwice(c, noise);
    expectHeld(c, noise);
  });

  test("an ordinary memory (no attribution) is still damped", async () => {
    const c = brain();
    const { noise } = worldAs(c, {});
    await ratedNoiseTwice(c, noise);
    expectHeld(c, noise);
  });

  test("switch off: the same owner ruling is damped as before", async () => {
    const c = brainWith({ HABITUATION_EXEMPT_RULINGS: false });
    const { noise } = worldAs(c, { saidBy: "owner", about: "us" });
    expect(c.recall.tunables.HABITUATION_EXEMPT_RULINGS).toBe(false);
    await ratedNoiseTwice(c, noise);
    expectHeld(c, noise);
    expect(habituationExempted(c.store, c.store.livedDay(), c.recall.tunables)).toBe(0);
    // And on again (the default): free at once, no rating needed.
    expectFree(reopen(c), noise);
  });

  test("the doctor's Feedback loop line counts the exempted rulings", async () => {
    const c = brain();
    const { noise } = worldAs(c, { saidBy: "owner", about: "us" });
    await ratedNoiseTwice(c, noise);
    const f = feedbackLoopFindings(c.store)[0];
    expect(f?.data["habituatedNow"]).toBe(0);
    expect(f?.data["exemptedNow"]).toBe(1);
    expect(f?.detail).toContain("1 owner ruling exempt");
  });
});
