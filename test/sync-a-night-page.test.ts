/**
 * A NIGHT, WHERE A SENTENCE OF MY PAGE STAYS ON THIS COMPUTER
 * (`core/sync/page-cut.ts#cutForNight`): it reads the page without it, and what
 * it writes gets it back. Through the real nightly run, its children's own
 * memory servers, the hooks their host would call, and real rounds. Invented
 * text; "zanzibar" is what must reach neither a child nor the account.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openAdapter } from "../src/adapters/claude-code/index.js";
import { runNight } from "../src/adapters/claude-code/night-run.js";
import type { NightAnswer } from "../src/adapters/claude-code/night-run.js";
import { McpServer, openServer } from "../src/adapters/mcp/index.js";
import { fenceStore } from "../src/adapters/scopes.js";
import { syncRound } from "../src/adapters/sync/round.js";
import { syncState } from "../src/adapters/sync/state.js";
import { Counterpart } from "../src/core/counterpart.js";
import type { Seat, SeatAct } from "../src/core/counterpart.js";
import { claimKey, pageClaims, storedTraceOf } from "../src/core/self/page.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { computer } from "./sync-d-fixture.js";
import type { Computer } from "./sync-d-fixture.js";

const HOUR = 3_600_000;
const SECRET = /zanzibar/i;
const KILN = "The zanzibar kiln cools for two hours.";
let root: string;
let config: string;
let log: FakeLog;
let clock: number;
let all: Computer[];
let a: Computer;
let b: Computer;
let heard: string[];
let broke: unknown[];
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-night-page-"));
  config = join(root, "claude-code.json");
  clock = Date.UTC(2026, 11, 1, 12);
  log = new FakeLog(() => clock);
  [all, heard, broke] = [[], [], []];
  [a, b] = [await add("a"), await add("b")];
  writeFileSync(config, JSON.stringify({ dataDir: a.dir }));
});
afterEach(() => {
  for (const c of all) c.server.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});
async function add(name: string): Promise<Computer> {
  const c = await computer(root, name, log, clock);
  if (name === "a") fenceStore(c.store, config);
  all.push(c);
  return c;
}
const folder = (mode: "on" | "off"): void =>
  writeFileSync(join(root, "scopes.json"), JSON.stringify({ version: 1, scopes: { "/work/a": { mode, since: new Date(clock).toISOString() } } }));
function pass(ms: number): void {
  clock += ms;
  for (const c of all) c.now = clock;
}
function nextDay(): void {
  pass(24 * HOUR);
  for (const c of all) c.store.advanceClock(new Date(clock).toISOString().slice(0, 10));
}
async function rounds(): Promise<void> {
  for (let i = 0; i < 3; i += 1) for (const c of [a, b]) expect((await syncRound(c.store, () => log)).stopped).toBeNull();
}
const body = (c: Computer): string => c.server.counterpart.self.page()?.body ?? "";
async function saveOpen(text: string): Promise<string> {
  const s = openServer({ dir: a.dir, session: "s_open", scope: "/work/open", storeNow: () => clock, timeZone: "UTC", scopesFile: join(root, "scopes.json") });
  try {
    return String((await s.call("remember", { text })).structuredContent["id"]);
  } finally {
    s.counterpart.close();
  }
}
type Call = (tool: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
/** All a child is given is kept in `heard`: its prompt, what the host's hooks add to it, and every answer of a tool. */
async function nightly(acts: Partial<Record<SeatAct, (call: Call) => Promise<void>>>): Promise<SeatAct[]> {
  const asked: SeatAct[] = [];
  const opened = (): Counterpart => {
    const own = Counterpart.open({ dir: a.dir, snapshotsDir: join(root, "snaps"), now: () => clock, budgetBytes: 9_000, timeZone: "UTC" });
    fenceStore(own.store, config);
    return own;
  };
  const seat: Seat<NightAnswer> = {
    name: "test",
    async answer(ask) {
      asked.push(ask.act);
      heard.push(JSON.stringify(ask));
      const hooks = openAdapter({ dataDir: a.dir, injectionBudgetBytes: 9_000 }, { command: "/bin/true", args: ["runner"], spawner: () => ({ pid: 1 }) as never, configPath: config, now: () => clock } as never);
      try {
        fenceStore(hooks.counterpart.store, config);
        const at = { sessionId: `child-${ask.act}-${String(clock)}`, scope: "/work/open", nightRun: true, at: new Date(clock).toISOString().slice(0, 10) };
        heard.push(JSON.stringify(hooks.sessionStart(at as never)), JSON.stringify(hooks.userPromptSubmit({ ...at, prompt: "What do I know about the kiln, and how long does it cool?" } as never)));
      } finally {
        hooks.counterpart.close();
      }
      const own = opened();
      try {
        const server = new McpServer({ counterpart: own, session: ask.session, scope: ask.scope, registryDir: a.dir, scopesFile: join(root, "scopes.json"), env: { COUNTERPARTS_NIGHT_CHILD: ask.act, COUNTERPARTS_NIGHT_RUN: ask.run } } as never);
        // What a child throws is the night's own to bear, and this test's to show.
        await acts[ask.act]?.(async (tool, args) => {
          const r = (await server.call(tool, { session: ask.session, ...args })) as { structuredContent?: Record<string, unknown> };
          heard.push(JSON.stringify(r));
          return r.structuredContent ?? {};
        });
      } catch (err) {
        broke.push(err);
      } finally {
        own.close();
      }
      return { refused: null, started: true, code: 0, timedOut: false, error: null, ms: 1 };
    },
  };
  await runNight({
    open: opened, config: { dataDir: a.dir, injectionBudgetBytes: 9_000 }, configPath: config, run: `nrn_${String(clock)}`, session: "s-night", scope: "/work/open", kind: { kind: "night" }, seat, now: () => clock,
    round: async (own) => (await syncRound(own.store, () => log)).stopped, wait: async () => undefined,
  });
  expect(broke).toEqual([]);
  return asked;
}
/** A night that looks wherever it can, and adds a sentence nobody is said to have told it. */
const looks = (adds: string): Partial<Record<SeatAct, (call: Call) => Promise<void>>> => ({
  writer: async (call) => {
    await call("dream", { phase: "writer" });
    for (const q of [{ handle: "set down" }, { handle: "still open" }, { handle: "last dream" }, { question: "How long does the kiln cool?" }, { question: "What did I set down?", mode: "meaning" }]) await call("recall", q);
    const at = await call("self_page", {});
    const late = await call("self_page", { body: "Somebody else's page, which is long enough.", reason: "crossed", ifVersion: Number(at["version"]) + 7 });
    expect(late["reason"]).toBe("version-moved");
    const done = await call("self_page", { body: `${String(at["body"])} ${adds}`, reason: "the day", ifVersion: at["version"] });
    if (done["stored"] !== true) throw new Error(JSON.stringify(done));
  },
  dream: async (call) => {
    const d = (await call("dream", { phase: "begin" }))["dream"];
    await call("dream", { phase: "journal", dream: d, text: "A quiet one." });
  },
  reflection: async (call) => {
    const r = await call("reflect", { phase: "begin" });
    const seen = [...new Set(JSON.stringify(r).match(/\bm\d+\b/g) ?? [])].slice(0, 1);
    await call("reflect", { phase: "finish", reflection: r["reflection"], entry: "A plain day, and I was glad of it.", cites: seen });
  },
});

/** The page with a sentence of the folder that is off by now, and the other computer without it. */
async function kept(held = KILN): Promise<string> {
  folder("on");
  const id = String((await a.remember({ text: "What the zanzibar kiln needs is time." }))["id"]);
  pass(HOUR);
  folder("off");
  await a.server.call("self_page", {});
  expect((await a.server.call("self_page", { body: `## Core\n\nI keep the garden notes. The shed roof is mended.\n\n## Lately\n\nOdile came by. ${held}`, reason: "first", claims: [{ text: held, cites: [id] }] })).structuredContent["stored"]).toBe(true);
  await rounds();
  nextDay();
  await saveOpen("The tide table hangs by the door.");
  nextDay();
  await rounds();
  return id;
}

test("three nights: no child is shown the sentence, the page here keeps it, and the page elsewhere grows by what each night adds", async () => {
  const id = await kept();
  const adds = ["A plain thing came to me.", "A second plain thing came after it.", "A third one closed the week."];
  for (const [i, add] of adds.entries()) {
    if (i > 0) {
      nextDay();
      await saveOpen(["The oars need a coat of oil.", "Odile fixed the gate latch."][i - 1] as string);
      nextDay();
      await rounds();
    }
    heard = [];
    expect(await nightly(looks(add))).toContain("writer");
    expect(heard.join("\n")).toContain("The shed roof is mended.");
    expect(heard.filter((h) => SECRET.test(h)).map((h) => h.slice(0, 400))).toEqual([]);
    await rounds();
    expect(pageClaims(body(a))).toEqual(["I keep the garden notes.", "The shed roof is mended.", "Odile came by.", KILN, ...adds.slice(0, i + 1)]);
    expect(pageClaims(body(b))).toEqual(["I keep the garden notes.", "The shed roof is mended.", "Odile came by.", ...adds.slice(0, i + 1)]);
    expect(syncState(a.store).pageHeld).toBe(1);
  }
  const now = a.store.readProse(a.server.counterpart.self.page()!.id);
  expect(storedTraceOf(now.meta, now.body)?.claims?.find((c) => c.of === claimKey(KILN))?.cites).toEqual([id]);
  const got = await log.read((await log.identity()).log, 0, 5_000);
  expect(JSON.stringify(got)).not.toMatch(SECRET);
  expect(JSON.stringify(got)).not.toContain('"unseen"');
});

test("the room it is told leaves what it isn't shown its place", async () => {
  const long = `The zanzibar kiln cools ${"slowly and ".repeat(60)}well.`;
  await kept(long);
  await nightly(looks("A plain thing came to me."));
  const told = heard.find((h) => h.includes("counterparts-page-writer")) ?? "";
  expect(told).toContain(`its room is ${String(4_600 - Buffer.byteLength(` ${long}`))})`);
  expect(body(a)).toContain(long);
});

test("the folder turned on again between its reading and its writing: the sentence it wasn't shown is still there", async () => {
  await kept();
  await nightly({
    writer: async (call) => {
      await call("dream", { phase: "writer" });
      const at = await call("self_page", {});
      folder("on");
      expect((await call("self_page", { body: `${String(at["body"])} A plain thing came to me.`, reason: "the day", ifVersion: at["version"] }))["stored"]).toBe(true);
    },
  });
  expect(pageClaims(body(a))).toEqual(["I keep the garden notes.", "The shed roof is mended.", "Odile came by.", KILN, "A plain thing came to me."]);
});

test("no sentence stays here: the night is shown the page, and gets its wake, as ever", async () => {
  await kept("The tide comes in twice.");
  folder("on");
  a.store.syncStep((t) => t.turnOff());
  await nightly(looks("A plain thing came to me."));
  expect(heard.filter((h) => h.includes("night-page"))).toEqual([]);
  expect(heard.some((h) => h.includes("counterparts-page-writer") && h.includes("The tide comes in twice."))).toBe(true);
});
