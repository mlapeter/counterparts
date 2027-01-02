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

import { ClaudeCodeAdapter } from "../src/adapters/claude-code/index.js";
import { runNight } from "../src/adapters/claude-code/night-run.js";
import type { NightAnswer } from "../src/adapters/claude-code/night-run.js";
import { McpServer, openServer } from "../src/adapters/mcp/index.js";
import { fenceStore } from "../src/adapters/scopes.js";
import { syncRound } from "../src/adapters/sync/round.js";
import { syncState } from "../src/adapters/sync/state.js";
import { Counterpart } from "../src/core/counterpart.js";
import type { Seat, SeatAct } from "../src/core/counterpart.js";
import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { findPageRow, claimKey, pageClaims, readStoredPage, storedTraceOf } from "../src/core/self/page.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { unprintPages } from "../src/core/sync/page.js";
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
async function removeOpen(id: string, undo = false): Promise<void> {
  const s = openServer({ dir: a.dir, session: "s_open", scope: "/work/open", storeNow: () => clock, timeZone: "UTC", scopesFile: join(root, "scopes.json") });
  try {
    await s.call("recall", undo ? { handle: "deleted" } : { ids: [id] });
    await s.call("remember", { remove: { id, ...(undo ? { undo } : {}) } });
  } finally {
    s.counterpart.close();
  }
}
type Call = (tool: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
/** All a child is given is kept in `heard`: its prompt, what the host's hooks add to it, and every answer of a tool. */
async function nightly(acts: Partial<Record<SeatAct, (call: Call) => Promise<void>>>, net: "up" | "offline" = "up"): Promise<SeatAct[]> {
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
      const hooks = new ClaudeCodeAdapter({ counterpart: opened(), config: { dataDir: a.dir, injectionBudgetBytes: 9_000 }, command: "/bin/true", args: ["runner"], spawner: () => ({ pid: 1 }) as never, configPath: config, now: () => clock } as never);
      try {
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
    round: async (own) => (await syncRound(own.store, () => (net === "offline" ? null : log) as never)).stopped, wait: async () => undefined,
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
async function kept(held = KILN, went = false): Promise<string> {
  folder("on");
  const id = String((await a.remember({ text: "What the zanzibar kiln needs is time." }))["id"]);
  // One the account has: its folder's setting alone says whether what is new of it goes.
  if (went) await rounds();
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

for (const says of ["another sentence", "the very sentence that stays here", "both"] as const)
  test(`and one is on its delete, which ${says} says: the night sees neither, the page keeps both, an undo has all of it, and an erase takes what says it`, async () => {
    await kept();
    const ids = [...(says !== "another sentence" ? [await saveOpen(KILN)] : []), ...(says !== "the very sentence that stays here" ? [await saveOpen("The shed roof is mended.")] : [])];
    for (const id of ids) await removeOpen(id);
    // In a paragraph of its own: of one the night wrote anew, what it wasn't shown is only in the earlier version (`cut-night.ts#putBack`).
    await nightly(looks("\n\nA plain thing came to me."));
    const all = ["I keep the garden notes.", "The shed roof is mended.", "Odile came by.", KILN, "A plain thing came to me."];
    const stored = (): string[] => pageClaims(readStoredPage(a.store)?.body ?? "");
    expect(heard.filter((h) => h.includes("zanzibar kiln cools")).map((h) => h.slice(0, 300))).toEqual([]);
    expect(stored()).toEqual(all);
    if (says === "both") {
      for (const id of ids) await removeOpen(id, true);
      await rounds();
      expect(pageClaims(body(a))).toEqual(all);
      return;
    }
    await rounds();
    pass(25 * HOUR);
    await rounds();
    sweepHeldRemovals(a.store, { now: clock });
    expect(ids.map((id) => a.store.isErased(id))).toEqual([true]);
    expect(stored()).toEqual(all.filter((x) => x !== (says === "another sentence" ? "The shed roof is mended." : KILN)));
  });

test("the page says a memory that never came here, and the erase is only heard of: it goes back, and the sentence that stays here is still in it", async () => {
  await kept();
  const before = body(a);
  const LAMP = "The copper lantern under the mill stairs belongs to Orsolya.";
  const id = String((await b.remember({ text: LAMP }))["id"]);
  b.store.syncStep((t) => t.keepHere(id, "test", clock));
  const clean = body(b);
  expect(clean).not.toContain("zanzibar");
  const at = (await b.server.call("self_page", {})).structuredContent["version"];
  expect((await b.server.call("self_page", { body: `${clean}\n\n${LAMP}`, reason: "amended", ifVersion: at })).structuredContent["stored"]).toBe(true);
  await rounds();
  expect(pageClaims(body(a))).toEqual([...pageClaims(before), LAMP]);
  await b.server.call("recall", { ids: [id] });
  await b.server.call("remember", { remove: { id } });
  await rounds();
  pass(15 * 24 * HOUR);
  for (let i = 0; i < 3; i += 1) expect((await syncRound(a.store, () => log, { between: () => void sweepHeldRemovals(a.store) })).stopped).toBeNull();
  expect(pageClaims(body(a))).toEqual(pageClaims(before));
  expect(before).toContain(KILN);
  for (let i = 0; i < 3; i += 1) for (const c of [b, a]) expect((await syncRound(c.store, () => log, { between: () => void sweepHeldRemovals(c.store) })).stopped).toBeNull();
  expect(b.store.isErased(id)).toBe(true);
  expect(pageClaims(body(a))).toEqual(pageClaims(before));
  expect(body(b)).toBe(clean);
  expect(JSON.stringify(a.store.versions(findPageRow(a.store)!))).not.toContain("copper lantern");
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

// ── a sentence that stays here leaves the page only by the person, or by a writer who saw it ──

const CLAY = "The zanzibar clay is kept in the cellar.";
const ADDS = "A plain thing came to me.";
/** The writer reads the page, `meanwhile` happens, and it writes what it read and a sentence, naming no version unless asked. */
const between = (meanwhile: () => void | Promise<void>, how: { named?: boolean; out?: (r: Record<string, unknown>) => void; text?: (read: string) => string } = {}): Partial<Record<SeatAct, (call: Call) => Promise<void>>> => ({
  writer: async (call) => {
    await call("dream", { phase: "writer" });
    const at = await call("self_page", {});
    await meanwhile();
    const done = await call("self_page", { body: how.text?.(String(at["body"])) ?? `${String(at["body"])} ${ADDS}`, reason: "the day", ...(how.named === true ? { ifVersion: at["version"] } : {}) });
    (how.out ?? ((r) => expect(r["stored"]).toBe(true)))(done);
  },
});
/** A night whose writer did run. */
const written = async (acts: Parameters<typeof nightly>[0]): Promise<void> => {
  const was = runs;
  await nightly({ ...acts, writer: async (call) => {
    await acts.writer?.(call);
    runs += 1;
  } });
  expect(runs).toBe(was + 1);
};
let runs = 0;
const unheard = (): void => expect(heard.filter((h) => SECRET.test(h)).map((h) => h.slice(0, 300))).toEqual([]);
const sessionWrites = async (c: Computer, text: string, claims: unknown[] = []): Promise<void> => {
  expect((await c.server.call("self_page", { body: text, reason: "by hand", ...(claims.length === 0 ? {} : { claims }) })).structuredContent["stored"]).toBe(true);
};
const count = (text: string, s: string): number => text.split(s).length - 1;

test("a session changes the page between a night's reading and its writing: what stays here is still there, what the session added of it too", async () => {
  const id = await kept();
  await written(between(() => sessionWrites(a, `${body(a)} ${CLAY}`, [{ text: CLAY, cites: [id] }])));
  unheard();
  expect(pageClaims(body(a))).toContain(KILN);
  expect(pageClaims(body(a))).toContain(CLAY);
  expect(pageClaims(body(a))).toContain(ADDS);
  await rounds();
  expect(body(b)).not.toMatch(SECRET);
});

test("the same, and the folder is turned on again meanwhile", async () => {
  await kept(KILN, true);
  await written(between(async () => {
    folder("on");
    await sessionWrites(a, body(a).replace("Odile came by.", "Odile came by twice."));
  }));
  expect(pageClaims(body(a))).toContain(KILN);
});

test("a page from the other computer comes in between a night's reading and its writing", async () => {
  await kept();
  await written(between(async () => {
    await sessionWrites(b, `${body(b)} The well was cleaned.`);
    await rounds();
    expect(body(a)).toContain("The well was cleaned.");
    expect(body(a)).toContain(KILN);
  }));
  unheard();
  expect(count(body(a), KILN)).toBe(1);
  await rounds();
  expect(body(b)).not.toMatch(SECRET);
});

test("another night's page comes in between", async () => {
  await kept();
  await written(between(() => {
    const own = a.server.counterpart.self;
    const read = own.nightPage()?.body ?? "";
    expect(read).not.toMatch(SECRET);
    expect(own.revisePage(read.replace("I keep the garden notes.", "I keep the garden notes and the keys."), { by: "reflection", reason: "another night" }).written).toBe(true);
    expect(body(a)).toContain(KILN);
  }));
  unheard();
  expect(count(body(a), KILN)).toBe(1);
});

test("thirteen hours pass between a night's reading and its writing, the folder as it was or turned on again", async () => {
  await kept(KILN, true);
  await written(between(() => pass(13 * HOUR), { named: true }));
  expect(count(body(a), KILN)).toBe(1);
  nextDay();
  await saveOpen("The oars need a coat of oil.");
  nextDay();
  await written(between(() => {
    pass(13 * HOUR);
    folder("on");
  }, { named: true }));
  expect(count(body(a), KILN)).toBe(1);
});

test("sync is turned off between a night's reading and its writing", async () => {
  await kept();
  await written(between(() => a.store.syncStep((t) => t.turnOff()), { named: true }));
  expect(count(body(a), KILN)).toBe(1);
});

test("a night is killed between its reading and its writing, and the next goes on: nothing is lost or said twice", async () => {
  await kept();
  await nightly({ writer: async (call) => void (await call("dream", { phase: "writer" }), await call("self_page", {})) });
  expect(count(body(a), KILN)).toBe(1);
  nextDay();
  await saveOpen("The oars need a coat of oil.");
  nextDay();
  heard = [];
  await written(between(() => undefined));
  unheard();
  expect(count(body(a), KILN)).toBe(1);
});

test("a part of the night that isn't the page's writer writes the page: what it wasn't shown stays", async () => {
  await kept();
  await nightly({
    dream: async (call) => {
      const at = await call("self_page", {});
      expect(at["body"]).not.toMatch(SECRET);
      expect((await call("self_page", { body: `${String(at["body"])} ${ADDS}`, reason: "in passing", ifVersion: at["version"] }))["stored"]).toBe(true);
    },
  });
  expect(pageClaims(body(a))).toContain(ADDS);
  expect(count(body(a), KILN)).toBe(1);
});

test("a session with a night's part under way is shown the page without it, and what it writes keeps it, and it is told", async () => {
  await kept();
  const s = a.server;
  // The first asks the account for the night.
  await s.call("dream", { phase: "begin", session: "sess_a" });
  await rounds();
  const dream = (await s.call("dream", { phase: "begin", session: "sess_a" })).structuredContent["dream"];
  const at = (await s.call("self_page", {})).structuredContent;
  expect(at["body"]).not.toMatch(SECRET);
  const end = await s.call("dream", { phase: "journal", dream, text: "A quiet one.", session: "sess_a" });
  expect(end.isError).not.toBe(true);
  const done = (await s.call("self_page", { body: `${String(at["body"])} ${ADDS}`, reason: "the day" })).structuredContent;
  expect(done["stored"]).toBe(true);
  expect(count(body(a), KILN)).toBe(1);
  expect(JSON.stringify(done)).toContain("1 sentence of the page stays on this computer");
});

test("what the person takes out while a night runs stays out", async () => {
  await kept();
  await written(between(() => sessionWrites(a, body(a).replace(` ${KILN}`, ""))));
  expect(body(a)).not.toMatch(SECRET);
  expect(body(a)).toContain(ADDS);
});

test("a later night that is shown the sentence, its folder on again, may take it out", async () => {
  await kept(KILN, true);
  await written(between(() => undefined));
  folder("on");
  nextDay();
  await saveOpen("The oars need a coat of oil.");
  nextDay();
  await rounds();
  await written(between(() => undefined, { text: (read) => {
    expect(read).toContain(KILN);
    return read.replace(` ${KILN}`, "");
  } }));
  expect(body(a)).not.toMatch(SECRET);
});

test("it can't be told what the night wasn't shown: the page stands as it was, and the record says why", async () => {
  await kept();
  const stood = body(a);
  await written(between(() => a.store.syncStep((t) => t.set("night.kept", "{")), { out: (r) => expect(r["reason"]).toBe("held-unknown") }));
  expect(body(a)).toBe(stood);
  expect(a.store.eventLog({ name: "self.page.refused", sinceDay: 0 }).map((e) => JSON.parse(String(e.payload))["reason"] as string)).toContain("held-unknown");
});

test("the page is over its room: the night's own words wait to be cut, never what stays here", async () => {
  const long = `The zanzibar kiln cools ${"slowly and ".repeat(380)}well.`;
  expect(Buffer.byteLength(long)).toBeGreaterThan(4_000);
  await kept(long);
  const answers: Record<string, unknown>[] = [];
  const own = (n: number): string => `## Core\n\nI keep the garden notes.\n\n## Lately\n\nOdile came by. ${"A plain day went on. ".repeat(n)}`;
  // Within the quarter it is always left: kept the first time.
  await written(between(() => undefined, { text: () => own(30), out: (r) => void answers.push(r) }));
  expect(answers[0]?.["stored"]).toBe(true);
  expect(body(a)).toContain(long);
  nextDay();
  await saveOpen("The oars need a coat of oil.");
  nextDay();
  // Past it, and never sent again: told by how much of its own, and kept at the run's end with the sentence in it.
  await written(between(() => undefined, { text: () => own(80), out: (r) => void answers.push(r) }));
  expect(answers[1]?.["reason"]).toBe("past-room");
  expect(answers[1]?.["room"]).toBe(1_150);
  expect(Number(answers[1]?.["bytes"])).toBeLessThan(2_000);
  expect(body(a)).toContain("A plain day went on. A plain day went on.");
  expect(body(a)).toContain(long);
});

test("night after night of new words around them: none is lost, said twice, or sinks to the end", async () => {
  const id = await kept();
  await sessionWrites(a, `## Core\n\nI keep the garden notes. ${CLAY}\n\n## Lately\n\n${KILN}\n\nOdile came by.\n\nThe shed roof is mended.`, [{ text: CLAY, cites: [id] }, { text: KILN, cites: [id] }]);
  await rounds();
  for (let i = 0; i < 4; i += 1) {
    nextDay();
    await saveOpen(["The oars need a coat of oil.", "Odile fixed the gate latch.", "The well was cleaned.", "The barn door sticks."][i] as string);
    nextDay();
    await rounds();
    heard = [];
    // Not one sentence under "Lately" is the one before's.
    await written(between(() => undefined, { text: () => `## Core\n\nI keep the garden notes.\n\n## Lately\n\nDay ${String(i)} began well.\n\nDay ${String(i)} went on.\n\nDay ${String(i)} ended late.` }));
    unheard();
    expect(pageClaims(body(a))).toEqual(["I keep the garden notes.", CLAY, KILN, `Day ${String(i)} began well.`, `Day ${String(i)} went on.`, `Day ${String(i)} ended late.`]);
    await rounds();
    expect(body(b)).not.toMatch(SECRET);
  }
});

test("the same night reads again thirteen hours on, its folder on by then: what it wrote from its first reading loses nothing", async () => {
  await kept(KILN, true);
  await nightly({
    writer: async (call) => {
      await call("dream", { phase: "writer" });
      const at = await call("self_page", {});
      expect(at["body"]).not.toMatch(SECRET);
      pass(13 * HOUR);
      folder("on");
      await call("recall", { question: "How long does the kiln cool?" });
      expect((await call("self_page", {}))["body"]).toContain(KILN);
      expect((await call("self_page", { body: `${String(at["body"])} ${ADDS}`, reason: "the day" }))["stored"]).toBe(true);
    },
  });
  expect(pageClaims(body(a))).toContain(ADDS);
  expect(count(body(a), KILN)).toBe(1);
});

test("taken out at once by the person, in a session that was shown the page without it: gone, and what was written down for a night with it", async () => {
  await kept();
  await written(between(() => undefined));
  const own = a.server.counterpart.self;
  const key = claimKey(KILN);
  const noted = (): string => JSON.stringify(a.store.syncRead((t) => [t.get("night.kept"), t.get("night.page")]));
  expect(own.pageToRead(true)?.body).not.toMatch(SECRET);
  expect(noted()).toContain(key);
  expect(own.cutPage(new Set([key]), { by: "session", reason: "asked", deniedIds: [] })?.written).toBe(true);
  expect(body(a)).not.toMatch(SECRET);
  a.store.syncStep((t) => unprintPages(a.store, t, new Set()));
  expect(noted()).not.toContain(key);
});

test("the other children of a night, tags and person cards, and a meeting in it: none is handed a word of it", async () => {
  await kept();
  const ask = async (call: Call): Promise<void> => {
    for (const phase of ["tags", "cards", "card"]) await call("dream", { phase });
    await call("meet", {});
    for (const handle of ["still open", "coming up", "handoffs", "last exchange"]) await call("recall", { handle });
  };
  heard = [];
  const asked = await nightly({ writer: ask, dream: ask, reflection: ask, tags: ask, cards: ask, card: ask });
  for (const act of ["writer", "dream", "reflection", "tags"] as const) expect(asked).toContain(act);
  expect(heard.length).toBeGreaterThan(20);
  unheard();
});

// ── the folder is turned off after the night read, and before anything of it was sent ──

const RETOLD = "The zanzibar oven wants a hundred and twenty minutes before anyone opens it.";
/** The sentence is on the page here and nobody has it yet; the memory it rests on is with the account. */
async function unsent(): Promise<string> {
  folder("on");
  const id = String((await a.remember({ text: "The big kiln is slow to cool." }))["id"]);
  await saveOpen("The tide table hangs by the door.");
  nextDay();
  const open = await saveOpen("The heron is back on the pier.");
  await rounds();
  await a.server.call("self_page", {});
  expect((await a.server.call("self_page", { body: `## Core\n\nI keep the garden notes.\n\n## Lately\n\nOdile came by. ${KILN}`, reason: "first", claims: [{ text: KILN, cites: [id] }] })).structuredContent["stored"]).toBe(true);
  // Three days without the account, and a computer dreams by itself.
  for (let i = 0; i < 4; i += 1) {
    nextDay();
    await syncRound(a.store, () => null as never);
  }
  await saveOpen("Odile fixed the gate latch.");
  nextDay();
  return open;
}
const SPOILS: Record<string, { open: boolean; after: boolean; cited: boolean }> = {
  "read whole, turned off before its next call": { open: false, after: false, cited: false },
  "read whole, turned off before its write": { open: true, after: false, cited: false },
  "read whole, turned off after its write": { open: false, after: true, cited: false },
  "and it names another memory for it": { open: true, after: false, cited: true },
  "and it names another memory for it, turned off after its write": { open: false, after: true, cited: true },
};
for (const [how, o] of Object.entries(SPOILS))
  test(`the night says it in other words, ${how}: nothing it added goes, and all of it does once the folder is on`, async () => {
    const open = await unsent();
    await nightly({
      writer: async (call) => {
        await call("dream", { phase: "writer" });
        const at = await call("self_page", {});
        expect(at["body"]).toContain(KILN);
        if (!o.after) folder("off");
        if (o.open) for (const [tool, args] of [["recall", { question: "Where is the tide table?" }], ["self_page", {}]] as const) await call(tool, args);
        expect((await call("self_page", { body: `${String(at["body"]).replace(KILN, RETOLD)}`, reason: "the day", ...(o.cited ? { claims: [{ text: RETOLD, cites: [open] }] } : {}) }))["stored"]).toBe(true);
      },
    }, "offline");
    folder("off");
    await rounds();
    await rounds();
    expect(body(a)).toContain(RETOLD);
    expect(JSON.stringify(await log.read((await log.identity()).log, 0, 5_000))).not.toMatch(SECRET);
    expect(body(b)).not.toMatch(SECRET);
    folder("on");
    await rounds();
    await rounds();
    expect(body(b)).toContain(RETOLD);
  });
const sent = async (): Promise<string> => JSON.stringify(await log.read((await log.identity()).log, 0, 5_000));

test("it reads the whole page, writes, has the folder turned off, reads the page again and writes again: the second writing stays too", async () => {
  const open = await unsent();
  await nightly({
    writer: async (call) => {
      await call("dream", { phase: "writer" });
      const one = await call("self_page", {});
      expect((await call("self_page", { body: `${String(one["body"])} A plain thing came to me.`, reason: "the day" }))["stored"]).toBe(true);
      folder("off");
      const two = await call("self_page", {});
      expect((await call("self_page", { body: `${String(two["body"])} ${RETOLD}`, reason: "the day", claims: [{ text: RETOLD, cites: [open] }] }))["stored"]).toBe(true);
    },
  }, "offline");
  await rounds();
  expect(body(a)).toContain(RETOLD);
  expect(await sent()).not.toMatch(SECRET);
});

test("the night after says again what that night said, and names another memory: that stays too, and so does the line set down", async () => {
  const open = await unsent();
  await nightly({
    writer: async (call) => {
      await call("dream", { phase: "writer" });
      const at = await call("self_page", {});
      expect((await call("self_page", { body: String(at["body"]).replace(KILN, RETOLD), reason: "the day", claims: [{ text: RETOLD, cites: [open] }] }))["stored"]).toBe(true);
    },
  }, "offline");
  nextDay();
  await saveOpen("The oars need a coat of oil.");
  nextDay();
  const again = "I think of the zanzibar oven as a lesson in waiting.";
  await nightly({
    writer: async (call) => {
      await call("dream", { phase: "writer" });
      const at = await call("self_page", {});
      expect(at["body"]).toContain(RETOLD);
      expect((await call("self_page", { body: String(at["body"]).replace(RETOLD, again), reason: "the day", setDown: [{ line: RETOLD, why: "said better now" }], claims: [{ text: again, cites: [open] }] }))["stored"]).toBe(true);
    },
  }, "offline");
  folder("off");
  await rounds();
  await rounds();
  expect(body(a)).toContain(again);
  const down = a.store.list({ type: "memory", archived: false }).map((m) => a.store.row(m)).filter((m) => m?.body.includes(RETOLD));
  expect(down.length).toBe(1);
  expect(await sent()).not.toMatch(SECRET);
});

for (const cited of [true, false])
  test(`a folder that has long been off, and something saved in it that day: what the night adds ${cited ? "and names a source for goes" : "without one stays"}`, async () => {
    await kept(KILN, true);
    await a.server.call("remember", { text: "The zanzibar kiln has a new door." });
    const open = await saveOpen("Odile fixed the gate latch.");
    nextDay();
    await nightly({
      writer: async (call) => {
        await call("dream", { phase: "writer" });
        const at = await call("self_page", {});
        const line = "The gate latch holds again.";
        expect((await call("self_page", { body: `${String(at["body"])} ${line}`, reason: "the day", ...(cited ? { claims: [{ text: line, cites: [open] }] } : {}) }))["stored"]).toBe(true);
      },
    });
    await rounds();
    expect(body(b).includes("The gate latch holds again.")).toBe(cited);
    expect(body(b)).not.toMatch(SECRET);
  });

// ── a page that waits to go, and its note (`page.copy.<print>`) ──

const MEANWHILE: Record<string, () => Promise<void>> = {
  "a session writes it": () => sessionWrites(a, `${body(a)} ${ADDS}`),
  "a night begins": async () => void (await a.server.call("dream", { phase: "begin" })),
  "a night begins, and a session writes it": async () => {
    await a.server.call("dream", { phase: "begin" });
    await sessionWrites(a, `${body(a)} ${ADDS}`);
  },
  "two sessions write it": async () => {
    await sessionWrites(a, `${body(a)} ${ADDS}`);
    await sessionWrites(a, `${body(a)} The well was cleaned.`);
  },
};
/** The page waits, and so does the memory its sentence rests on: nobody has either. */
async function neither(): Promise<void> {
  folder("on");
  await saveOpen("The tide table hangs by the door.");
  await rounds();
  nextDay();
  const id = String((await a.remember({ text: "The big kiln is slow to cool." }))["id"]);
  await a.server.call("self_page", {});
  await sessionWrites(a, `## Core\n\nI keep the garden notes.\n\n## Lately\n\nOdile came by. ${KILN}`, [{ text: KILN, cites: [id] }]);
}
for (const [how, act] of Object.entries(MEANWHILE)) for (const [both, before] of [["", unsent], [" with the memory it rests on", neither]] as const)
  test(`a page waits to go${both}, its folder is turned off, and ${how} before the next round: the sentence stays, the rest goes`, async () => {
    await before();
    folder("off");
    await act();
    await rounds();
    await rounds();
    expect(await sent()).not.toMatch(SECRET);
    expect(body(a)).toContain(KILN);
    expect(pageClaims(body(b))).toEqual(pageClaims(body(a)).filter((s) => s !== KILN));
    folder("on");
    await rounds();
    await rounds();
    // A memory nobody had when its folder was turned off stays for good (CONTRACT), and so does what rests on it.
    expect(body(b).includes(KILN)).toBe(before === unsent);
  });

for (const broken of ["{", '{"of":7}', "null"])
  for (const waits of [true, false])
    test(`what was written down of a page can't be read (${broken}), ${waits ? "and it waits to go" : "and it went"}: nothing that stays goes, and the page goes on`, async () => {
      if (waits) await unsent();
      else await kept();
      folder("off");
      a.store.syncStep((t) => t.db.run("UPDATE sync_state SET value = ? WHERE key LIKE 'page.copy.%'", broken));
      await rounds();
      await sessionWrites(a, `${body(a)} ${ADDS}`);
      await rounds();
      await rounds();
      expect(await sent()).not.toMatch(SECRET);
      expect(body(a)).toContain(KILN);
      expect(body(b)).toContain(ADDS);
      expect(body(b)).not.toMatch(SECRET);
    });

// ── what was read is what counts, and by whom ──

const OVEN = "It takes the zanzibar kiln two hours to cool.";
for (const [how, edit, left] of [
  ["leaves it out", (t: string) => t.replace(` ${KILN}`, ""), []],
  ["says it better", (t: string) => t.replace(KILN, OVEN), [OVEN]],
  ["leaves it", (t: string) => t, [KILN]],
] as const)
  test(`a night was shown the sentence, its folder is turned off, and it ${how}: so it is, once`, async () => {
    await unsent();
    await nightly(between(() => folder("off"), { text: (t) => `${edit(t)} ${ADDS}` }), "offline");
    expect(pageClaims(body(a)).filter((s) => SECRET.test(s))).toEqual([...left]);
    expect(body(a)).toContain(ADDS);
    await rounds();
    await rounds();
    expect(await sent()).not.toMatch(SECRET);
  });

test("the memory server starts again between a session's reading and its writing, in that session's own night: what it wasn't shown stays", async () => {
  await kept();
  const server = (): McpServer => {
    const s = openServer({ dir: a.dir, session: "s_own", scope: "/work/open", storeNow: () => clock, now: () => clock, timeZone: "UTC", scopesFile: join(root, "scopes.json") });
    fenceStore(s.counterpart.store, config);
    return s;
  };
  let s = server();
  try {
    await s.call("dream", { phase: "begin" });
    await rounds();
    const d = (await s.call("dream", { phase: "begin" })).structuredContent;
    expect(d["ok"] === false ? d : d["dream"]).toMatch(/^drm_/);
    const at = (await s.call("self_page", {})).structuredContent;
    expect(at["body"]).not.toMatch(SECRET);
    s.counterpart.close();
    s = server();
    expect((await s.call("self_page", { body: `${String(at["body"])} ${ADDS}`, reason: "in passing", ifVersion: at["version"] })).structuredContent["stored"]).toBe(true);
  } finally {
    s.counterpart.close();
  }
  expect(count(body(a), KILN)).toBe(1);
  expect(body(a)).toContain(ADDS);
  await rounds();
  expect(await sent()).not.toMatch(SECRET);
});
