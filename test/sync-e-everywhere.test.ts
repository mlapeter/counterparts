/**
 * THE SAME DELETE, MADE HERE AND HEARD FROM ANOTHER COMPUTER (builder E): every file of the folder is read as plain bytes
 * afterwards, for a word of its own in each place a memory's words come to stand. Only rounds and the sweep run on the
 * desk, nobody saves there, no night comes and no worker that would write the wake again: that is a computer left on by
 * itself. Invented words only. Hermetic: fresh folders, no network.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { runOnce } from "../src/adapters/claude-code/bin/runner.js";
import { syncRound } from "../src/adapters/sync/round.js";
import { BRIEFING_KEY, briefingStale } from "../src/core/self/index.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { computer } from "./sync-d-fixture.js";
import type { Ref } from "../src/core/sync/types.js";
import type { Computer } from "./sync-d-fixture.js";

const NOON = Date.UTC(2026, 11, 1, 12);
const HOUR = 3_600_000;

let root: string;
let log: FakeLog;
let open: Computer[];
let clock: number;
let priorEnv: string | undefined;
beforeEach(() => {
  priorEnv = process.env["COUNTERPARTS_DATA_DIR"];
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-everywhere-"));
  process.env["COUNTERPARTS_DATA_DIR"] = join(root, "never");
  clock = NOON;
  log = new FakeLog(() => clock);
  open = [];
});
afterEach(() => {
  for (const c of open) c.server.counterpart.close();
  if (priorEnv === undefined) delete process.env["COUNTERPARTS_DATA_DIR"];
  else process.env["COUNTERPARTS_DATA_DIR"] = priorEnv;
  rmSync(root, { recursive: true, force: true });
});
function pass(ms: number): void {
  clock += ms;
  for (const c of open) c.now = clock;
}
async function two(): Promise<[Computer, Computer]> {
  for (const name of ["laptop", "desk"]) {
    const c = await computer(root, name, log, clock);
    c.store.advanceClock("2026-12-01");
    open.push(c);
  }
  return [open[0]!, open[1]!];
}
/** A turn's end, which writes the wake. */
const turnEnd = (c: Computer): Promise<unknown> => runOnce({ config: { dataDir: c.dir, injectionBudgetBytes: 9000, snapshots: { daily: false } }, embedder: null, build: null, now: () => c.now } as Parameters<typeof runOnce>[0]);
/** Left on by itself: rounds, and what is due. */
async function rounds(...cs: Computer[]): Promise<void> {
  for (let i = 0; i < 2; i += 1) {
    for (const c of cs) expect((await syncRound(c.store, () => log, { between: () => void sweepHeldRemovals(c.store) })).stopped).toBeNull();
  }
}
const sc = (r: { structuredContent?: Record<string, unknown> }): Record<string, unknown> => r.structuredContent ?? {};
const ask = async (c: Computer, tool: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => sc(await c.server.call(tool, args));
async function remove(c: Computer, id: Ref, undo = false): Promise<void> {
  await ask(c, "recall", undo ? { handle: "deleted" } : { ids: [id] });
  expect((await ask(c, "remember", { remove: { id, ...(undo ? { undo: true } : {}) } }))["remove"]).toMatchObject(undo ? { reason: "waits-for-account" } : { ok: true });
}
const holding = (c: Computer, word: string): string[] =>
  (readdirSync(c.dir, { recursive: true }) as string[]).filter((f) => statSync(join(c.dir, f)).isFile() && readFileSync(join(c.dir, f)).toString("latin1").toLowerCase().includes(word)).sort();

const SAID = "Odile keeps the spare greenhouse key under the blue watering can";
/** A word of its own for each place. */
const OWN = ["qfirst", "qnow", "qtitle", "qtag", "qcarried", "qlater", "qtrait"];
/** Of a memory of its own that says it too, and of my own accounts of the day: those lose the sentence the next night, as with sync off. */
const OTHERS = ["qcopy", "qchapter", "qsummary", "qhandoff", "qpage"];

/** One memory with words in every place, known to both, and in the wake the desk saved. */
async function lived(): Promise<{ laptop: Computer; desk: Computer; id: Ref }> {
  const [laptop, desk] = await two();
  const id = String((await laptop.remember({
    text: `${SAID}, qfirst.`, title: "Qtitle of the greenhouse key", tags: ["qtag"], people: ["Odile"], settles: "when Odile has a second key cut",
    feelings: [{ whose: "self", core: "happy", emotion: "proud", strength: 0.7, carriedBy: "qcarried in how she showed me the can" }],
    traits: [{ axis: "warmth", toward: "warm", strength: 0.4, carried_by: "qtrait in the way she trusts me with it" }],
  }))["id"]);
  await rounds(laptop, desk);
  // Its first wording is in a wake, and then corrected on the other.
  await turnEnd(desk);
  pass(60_000);
  laptop.did(() => laptop.store.revise(id, { body: `${SAID}, qnow.`, reason: "reworded" }));
  desk.did(() => desk.store.addFeelings(id, [{ whose: "owner", core: "calm", emotion: "content", strength: 0.5, carriedBy: "qlater said at the desk that evening" }]));
  await laptop.remember({ text: `The list of the sheds, qcopy. ${SAID}.` });
  await ask(desk, "chapter", { title: "Potting", summary: `A day of potting. ${SAID}, qsummary.`, text: `We potted on all morning. ${SAID}, qchapter. Then it rained.` });
  await ask(desk, "session_end", { handoff: `Next: oil the hinge. ${SAID}, qhandoff.` });
  const page = await ask(desk, "self_page", {});
  await ask(desk, "self_page", { body: `## Core\n\nI keep the garden notes. ${SAID}, qpage.`, reason: "kept up", ifVersion: page["version"] });
  await rounds(laptop, desk);
  return { laptop, desk, id };
}

describe("a delete made on another computer clears this one as a delete made here does", () => {
  async function left(by: "laptop" | "desk", wake: "first" | "now"): Promise<Record<string, string[]>> {
    const { laptop, desk, id } = await lived();
    if (wake === "now") await turnEnd(desk);
    for (const c of [laptop, desk]) expect(holding(c, "qnow")).not.toEqual([]);
    expect(desk.store.getMeta(BRIEFING_KEY) ?? "").toContain("greenhouse key");
    await remove(by === "laptop" ? laptop : desk, id);
    await rounds(laptop, desk);
    // My page still says it, here as there, until the next night cuts that sentence.
    expect((desk.store.getMeta(BRIEFING_KEY) ?? "").toLowerCase()).not.toMatch(/qfirst|qnow|qtitle/);
    pass(25 * HOUR);
    await rounds(laptop, desk);
    for (const c of [laptop, desk]) expect(c.store.isErased(id)).toBe(true);
    return Object.fromEntries([...OWN, ...OTHERS].map((w) => [w, holding(desk, w).map((f) => f.replace(/epi_\w+|-wal$/g, ""))]).filter(([, at]) => at!.length > 0));
  }
  for (const wake of ["first", "now"] as const) {
    test(`every file of the folder, as bytes: nothing of it, with its ${wake === "first" ? "earlier" : "last"} wording in the saved wake`, async () => {
      const heard = await left("laptop", wake);
      for (const c of open) c.server.counterpart.close();
      rmSync(root, { recursive: true, force: true });
      root = mkdtempSync(join(tmpdir(), "counterparts-sync-everywhere-"));
      clock = NOON;
      log = new FakeLog(() => clock);
      open = [];
      const here = await left("desk", wake);
      for (const at of [heard, here]) expect(OWN.filter((x) => at[x] !== undefined)).toEqual([]);
      for (const [x, at] of Object.entries(heard)) expect([x, at.filter((f) => here[x]?.includes(f) !== true)]).toEqual([x, []]);
    });
  }

  test("the next session start composes its wake from what is left; an undo brings the memory back to it, and the plain line is never what is read", async () => {
    const { laptop, desk, id } = await lived();
    await turnEnd(desk);
    const heron = String((await desk.remember({ text: "The heron is back on the jetty.", settles: "when it leaves for the winter" }))["id"]);
    await turnEnd(desk);
    const wake = (): string => desk.server.counterpart.wake(9000, { date: "2026-12-01" }, { scope: "/work/desk" }).text;
    expect(wake()).toContain("The heron is back on the jetty");
    await remove(laptop, id);
    await rounds(laptop, desk);
    expect(briefingStale(desk.store)).toBe(true);
    expect(wake()).toContain("The heron is back on the jetty");
    expect(wake()).not.toMatch(/qnow|being composed again/);
    await remove(laptop, id, true);
    await rounds(laptop, desk);
    expect(wake()).toContain("The heron is back on the jetty");
    expect(wake()).not.toContain("being composed again");
    await turnEnd(desk);
    expect(briefingStale(desk.store)).toBe(false);
    expect(desk.store.getMeta(BRIEFING_KEY)).toContain("greenhouse key");
    expect(desk.store.isErased(heron)).toBe(false);
  });
});
