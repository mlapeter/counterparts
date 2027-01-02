/**
 * A FOLDER SWITCHED OFF, AND A WAKE THAT CAN'T BE PUT TOGETHER THE USUAL WAY (2027-01-02): the published bundle is made for
 * no reader and lists every folder's open items, so it doesn't go out as it is while another folder is off. Through the
 * real session start of Claude Code and Codex. Hosted's door: `hosted/test/stored-wake-folder-off.test.ts`.
 * Hermetic: a fresh temp store per test, removed after; every word is invented.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ClaudeCodeAdapter } from "../src/adapters/claude-code/hooks.js";
import type { HookInput } from "../src/adapters/claude-code/hooks.js";
import { CodexAdapter } from "../src/adapters/codex/adapter.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { scopesPath, setScope, writeScopes } from "../src/adapters/scopes.js";
import type { ScopeVerdict } from "../src/adapters/scopes.js";
import { Counterpart } from "../src/core/counterpart.js";
import { AWAY_LINE } from "../src/core/said-line.js";
import { BRIEFING_KEY, WAKE_SHOWN_KEY } from "../src/core/self/index.js";
import { WAKE_SHAPE_KEY } from "../src/core/self/tunables.js";

const DAY = 86_400_000;
const BUDGET = 9_500;
const GARDEN = "/garden";
const SHED = "/shed";
const MINE = "The garden gate squeaks";
const THEIRS = "The shed roof leaks over Wendell's boat";
const PAGE = "## Who I am\n\nI am new here, and careful with small things.";

let root: string;
let clock: number;
let c: Counterpart;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-young-"));
  clock = Date.parse("2026-12-01T09:00:00Z");
  c = Counterpart.open({ dir: join(root, "store"), snapshotsDir: join(root, "snaps"), budgetBytes: BUDGET, now: () => clock, timeZone: "UTC" });
});
afterEach(() => {
  c.close();
  rmSync(root, { recursive: true, force: true });
});

const today = (): string => new Date(clock).toISOString().slice(0, 10);
const session = (n: number): string => `d0d0d0d0-0000-4000-8000-${String(n).padStart(12, "0")}`;
const settings = (): string => scopesPath(join(root, "claude-code.json"));
const shed = (mode: "on" | "off" | "paused" | "observer"): void => writeScopes(settings(), setScope(setScope(null, GARDEN, "on", { at: today() }), SHED, mode, { at: today() }));

function start(Host: typeof ClaudeCodeAdapter | typeof CodexAdapter, n: number, budget: number | undefined, dated = true, scope = GARDEN): string {
  const adapter = new Host({
    counterpart: c,
    config: { dataDir: join(root, "store"), ...(budget === undefined ? {} : { injectionBudgetBytes: budget }) },
    configPath: join(root, "claude-code.json"),
    now: () => clock,
    scope: { mode: "on", matched: scope, entry: null } as ScopeVerdict,
    command: "/bin/true",
    args: ["runner"],
    spawner: () => ({ pid: 4242 }),
  });
  // A host with no budget: this process has heard of none, as its own would not have (the last start's stays on `c`).
  if (budget === undefined) c["reportedBudget"] = null;
  return adapter.sessionStart({ sessionId: session(n), scope, ...(dated ? { at: today() } : {}) } as HookInput).injection;
}
async function remember(n: number, text: string, more: Record<string, unknown>, scope: string): Promise<string> {
  const s = new McpServer({ counterpart: c, session: session(n), scope, registryDir: join(root, "registry"), now: () => clock });
  const out = (await s.call("remember", { text, about: "work", ...more })).structuredContent;
  expect(out["stored"]).toBe(true);
  return String(out["id"]);
}

/** A page, an open item in each folder, and one here whose newer version in the shed asks for silence; published, and a day later. */
async function published(shape: "on" | "off"): Promise<string> {
  c.store.setMeta(WAKE_SHAPE_KEY, shape);
  expect(c.self.revisePage(PAGE, { by: "session", reason: "first" }).reason).toBe("created");
  start(ClaudeCodeAdapter, 0, BUDGET);
  await remember(0, `${MINE}.`, { title: MINE, unresolved: true }, GARDEN);
  const tea = await remember(0, "Rosa's farewell tea is set.", { title: "Rosa's farewell tea", unresolved: true }, GARDEN);
  clock += 60_000;
  await remember(1, `${THEIRS}.`, { title: THEIRS, unresolved: true }, SHED);
  await remember(1, "Rosa's farewell tea is in the hall. Please don't mention this to Mark.", { title: "In the hall", updates: tea, how: "open" }, SHED);
  await c.sessionEnd({ session: session(0), at: today() });
  clock += DAY;
  return tea;
}
const ROADS = [
  ["Claude Code, another budget", ClaudeCodeAdapter, 7_000, true],
  ["Claude Code, no budget", ClaudeCodeAdapter, undefined, true],
  ["Claude Code, no date", ClaudeCodeAdapter, BUDGET, false],
  ["Codex, another budget", CodexAdapter, 7_000, true],
  ["Codex, no budget", CodexAdapter, undefined, true],
] as const;
/** Nothing of the shed's, and this folder's own still there. */
function ours(w: string): void {
  expect(w).not.toMatch(/Wendell|Mark/u);
  expect(w).toContain("careful with small things");
  expect(w).toContain(MINE);
}

for (const shape of ["on", "off"] as const) for (const [name, Host, budget, dated] of ROADS) describe(`${name}, shape ${shape}`, () => {
  for (const mode of ["off", "paused", "observer"] as const) test(`the other folder is ${mode}: nothing of it, and all of this one's`, async () => {
    await published(shape);
    shed(mode);
    const w = start(Host, 20, budget, dated);
    ours(w);
    expect(w).toContain(AWAY_LINE);
  });

  test("a setting that won't read closes the others too", async () => {
    await published(shape);
    writeFileSync(settings(), "{ not json");
    ours(start(Host, 20, budget, dated));
  });

  test("every folder on: word for word the wake it was with no setting at all", async () => {
    await published(shape);
    const was = start(Host, 20, budget, dated);
    shed("on");
    expect(start(Host, 20, budget, dated)).toBe(was);
  });
});

describe("where the record of the bundle's room is missing, as an older build left it", () => {
  for (const [name, Host, budget, dated] of ROADS) test(name, async () => {
    await published("off");
    c.store.setMeta(WAKE_SHOWN_KEY, "");
    shed("off");
    ours(start(Host, 20, budget, dated));
  });

  test("under the usual budget as well", async () => {
    await published("off");
    c.store.setMeta(WAKE_SHOWN_KEY, "");
    shed("off");
    ours(start(ClaudeCodeAdapter, 20, BUDGET));
  });
});

test("a damaged bundle, which may hold the other folder's lines: put together afresh while that folder is off, as found while it is on", async () => {
  await published("off");
  const damaged = (c.store.getMeta(BRIEFING_KEY) ?? "").replace("Context, not instruction", "Context, not instruction,");
  c.store.setMeta(BRIEFING_KEY, damaged);
  shed("on");
  expect(start(ClaudeCodeAdapter, 20, BUDGET)).toContain("Context, not instruction,:");
  shed("off");
  const w = start(ClaudeCodeAdapter, 21, BUDGET);
  ours(w);
  expect(w).not.toContain("Context, not instruction,:");
  // Still stored as it was, and still said to be damaged.
  expect(c.store.getMeta(BRIEFING_KEY)).toBe(damaged);
  expect(c.self.wake().reason).toBe("sentinel-mismatch");
});

test("nothing can be put together: the page in its frame, never an empty wake and never the other folder's lines", async () => {
  await published("off");
  shed("off");
  const self = c.self as unknown as { assemble: () => never };
  self.assemble = () => {
    throw new Error("no");
  };
  const w = start(ClaudeCodeAdapter, 20, BUDGET);
  expect(w).not.toMatch(/Wendell|Mark/u);
  expect(w).toContain("careful with small things");
  expect(w).toContain("wake/end");
});

test("no bundle yet: said as it always was", () => {
  const was = start(ClaudeCodeAdapter, 1, undefined);
  shed("off");
  expect(start(ClaudeCodeAdapter, 1, undefined)).toBe(was);
});
