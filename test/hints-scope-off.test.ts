/**
 * "Might be relevant" and a folder whose memory is off, paused or observing
 * (2026-12-23, `Counterpart#hintKeptOut`): what was kept there before the
 * setting changed is not listed in another folder's wake, whether the wake is
 * assembled at the start or the published one is delivered as it is. Until then
 * only a chapter's summary was left out. Since 2027-01-02 no host's start delivers
 * the published one while another folder is off; code that calls `Counterpart#wake`
 * itself, without `foldersOff`, still can (the last-but-one test).
 *
 * Hermetic: a fresh temp store per test, removed after; every word is invented.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ClaudeCodeAdapter } from "../src/adapters/claude-code/hooks.js";
import type { HookInput } from "../src/adapters/claude-code/hooks.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { setScope, writeScopes } from "../src/adapters/scopes.js";
import type { ScopeMode, ScopeVerdict } from "../src/adapters/scopes.js";
import { Counterpart } from "../src/core/counterpart.js";

const AT = "2026-12-01";
const BUDGET = 9_000;
/** Another ceiling than the bundle's: the published wake is delivered as it is, unless another folder is off (`stored-wake-folder-off.test.ts`). */
const OTHER = 9_400;
const GARDEN = "/garden";
const SHED = "/shed";
const MINE = "The kettle in the garden is violet.";
const FILLED = "The lantern oil is on the shed's top shelf.";
const WARM = "The shed's roof has to last another winter.";
const NIGHT = "The shed keeps both the oil and a tired roof.";

let root: string;
let c: Counterpart;
const now = (): number => Date.parse(`${AT}T09:00:00Z`);

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-hints-off-"));
  c = Counterpart.open({ dir: join(root, "store"), snapshotsDir: join(root, "snaps"), budgetBytes: BUDGET, now, timeZone: "UTC" });
});
afterEach(() => {
  c.close();
  rmSync(root, { recursive: true, force: true });
});

async function remember(text: string, scope: string, more: Record<string, unknown> = {}): Promise<string> {
  const s = new McpServer({ counterpart: c, session: "d0d0d0d0-0000-4000-8000-000000000001", scope, registryDir: join(root, "registry"), now });
  const out = (await s.call("remember", { text, about: "owner", ...more })).structuredContent;
  expect(out["stored"]).toBe(true);
  return String(out["id"]);
}
const set = (mode: ScopeMode): void => writeScopes(join(root, "scopes.json"), setScope(null, SHED, mode, { at: AT }));

/** What a session opening in `scope` is shown under the lane, and whether its wake was assembled. */
function lane(scope: string, budget: number, config = true): { text: string; assembled: boolean } {
  const before = c.events("counterpart.wake.assembled").length;
  const adapter = new ClaudeCodeAdapter({
    counterpart: c,
    config: { dataDir: join(root, "store"), injectionBudgetBytes: budget },
    ...(config ? { configPath: join(root, "claude-code.json") } : {}),
    now,
    scope: { mode: "on", matched: scope, entry: null } as ScopeVerdict,
    command: "/bin/true",
    args: ["runner"],
    spawner: () => ({ pid: 4242 }),
  });
  const wake = adapter.sessionStart({ sessionId: "d0d0d0d0-0000-4000-8000-000000000009", scope, at: AT } as HookInput).injection;
  return { text: wake.split("\n\n").find((p) => p.startsWith("Might be relevant:")) ?? "", assembled: c.events("counterpart.wake.assembled").length > before };
}

test("both roads: listed while the folder is on, gone while it is off, paused or observing, back when it is on again", async () => {
  await remember(MINE, GARDEN);
  // 0.3 is under the floor from birth, so it is there only as a filled one.
  const filled = await remember(FILLED, SHED, { salience: 0.3 });
  const warm = await remember(WARM, SHED, { salience: 0.7 });
  // What a night wrote from the two, filed under no folder: read by its originals'.
  c.store.put({ type: "memory", kind: "fact", body: NIGHT, about: "owner", source: "dreamed", meta: { sources: [filled, warm] }, salience: { novelty: null, relevance: 0, emotional: 0, predictive: 0, claimed: 0.4 }, physics: { birthDay: 0, lastUsedDay: 0 } });
  c.rebrief({ budgetBytes: BUDGET, at: AT });
  for (const budget of [BUDGET, OTHER]) {
    for (const mode of ["on", "off", "paused", "observer", "on"] as const) {
      set(mode);
      const got = lane(GARDEN, budget);
      expect(got.assembled).toBe(budget === BUDGET || mode !== "on");
      expect(got.text).toContain(MINE);
      for (const w of [FILLED, WARM, NIGHT]) expect([budget, mode, w, got.text.includes(w)]).toEqual([budget, mode, w, mode === "on"]);
    }
  }
});

/** What a night made of `sources`, filed under `folder`. */
const night = (body: string, key: "sources" | "mergedFrom", ids: readonly string[], folder?: string): string =>
  c.store.put({ type: "memory", kind: "fact", body, about: "owner", source: "dreamed", meta: { [key]: ids }, ...(folder === undefined ? {} : { origin: { scope: folder } }), salience: { novelty: null, relevance: 0, emotional: 0, predictive: 0, claimed: 0.7 }, physics: { birthDay: 0, lastUsedDay: 0 } });

test("a night's row whose originals are partly gone is read by the ones left; with none left, by its own folder", async () => {
  const GONE = "mem_000000000000";
  const inShed = await remember(FILLED, SHED, { salience: 0.3 });
  const inGarden = await remember(MINE, GARDEN);
  night("Merged, one gone and one from the shed.", "mergedFrom", [GONE, inShed]);
  night("Merged, one gone and one from the garden.", "mergedFrom", [GONE, inGarden], SHED);
  night("Merged, none left, filed in the shed.", "mergedFrom", [GONE], SHED);
  night("Merged, none left, filed nowhere.", "mergedFrom", [GONE]);
  // And one night's row made of another.
  night("Merged from a merge.", "sources", [night("The inner merge.", "mergedFrom", [GONE, inShed])]);
  c.rebrief({ budgetBytes: BUDGET, at: AT });
  for (const budget of [BUDGET, OTHER]) {
    for (const mode of ["on", "paused"] as const) {
      set(mode);
      const got = lane(GARDEN, budget);
      expect(got.assembled).toBe(budget === BUDGET || mode !== "on");
      for (const w of ["one gone and one from the garden", "none left, filed nowhere"]) expect([mode, w, got.text.includes(w)]).toEqual([mode, w, true]);
      for (const w of ["one gone and one from the shed", "none left, filed in the shed", "Merged from a merge", "The inner merge"]) expect([mode, w, got.text.includes(w)]).toEqual([mode, w, mode === "on"]);
    }
  }
});

test("the published wake delivered as it is, to a caller that doesn't say a folder is off: its hints are left out all the same", async () => {
  await remember(MINE, GARDEN);
  await remember(WARM, SHED, { salience: 0.7 });
  c.rebrief({ budgetBytes: BUDGET, at: AT });
  for (const on of [true, false]) {
    const before = c.events("counterpart.wake.assembled").length;
    const { text } = c.wake(OTHER, { date: AT }, { scope: GARDEN, exportsFrom: (s) => on || s !== SHED });
    expect(c.events("counterpart.wake.assembled").length).toBe(before);
    expect([text.includes(MINE), text.includes(WARM)]).toEqual([true, on]);
  }
});

test("no setting to read: another folder's ordinary memories stay listed, as before", async () => {
  await remember(WARM, SHED, { salience: 0.7 });
  c.rebrief({ budgetBytes: BUDGET, at: AT });
  expect(lane(GARDEN, BUDGET, false).text).toContain(WARM);
});
