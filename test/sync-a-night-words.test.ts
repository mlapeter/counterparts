/**
 * A NIGHT'S SHORT WORDS WHEN IT HAD A MEMORY THAT STAYS HERE BEFORE IT
 * (`core/sync/night-words.ts`): through the memory server's own `dream`,
 * `reflect` and `self_page`, a whole night and real rounds. "zanzibar" is the
 * kept memory's mark, and each field the night writes says it with a name of
 * its own. Every check reads the queue's raw rows and the account's log.
 * Invented text.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ClaudeCodeAdapter } from "../src/adapters/claude-code/hooks.js";
import { Counterpart } from "../src/core/counterpart.js";
import { NO_SESSION, handedAtNight, handedTo } from "../src/core/sync/handed.js";
import { noteHanded } from "../src/core/sync/note-handed.js";
import { McpServer, openServer } from "../src/adapters/mcp/index.js";
import { installedBuild, recordSession, stampSessionOpened } from "../src/adapters/sessions.js";
import { syncRound, turnOn } from "../src/adapters/sync/round.js";
import { syncNotes, syncState } from "../src/adapters/sync/state.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { computer } from "./sync-d-fixture.js";
import type { Computer } from "./sync-d-fixture.js";

const DAY = 86_400_000;
type Json = Record<string, unknown>;
let root: string;
let log: FakeLog;
let clock: number;
let a: Computer;
let b: Computer;
/** The same memory, from a session in the folder that keeps its own. */
let kept: McpServer;
/** What that folder is set to: `null` can't be read. */
let off: boolean | null;
/** The memory server of the session that reads and dreams, where that isn't the computer's own. */
let live: McpServer | null;
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-night-words-"));
  clock = Date.UTC(2026, 11, 1, 12);
  log = new FakeLog(() => clock);
  off = true;
  live = null;
  [a, b] = [await computer(root, "a", log, clock), await computer(root, "b", log, clock)];
  kept = openServer({ dir: a.dir, session: "sess_kept", scope: "/work/kept", storeNow: () => a.now, timeZone: "UTC" });
  for (const s of [a.store, b.store, kept.counterpart.store]) s.fenceWith((f) => (f === "/work/kept" ? off : false));
  for (const c of [a, b]) for (const d of ["2026-11-30", "2026-12-01"]) c.store.advanceClock(d);
});
afterEach(() => {
  kept.counterpart.close();
  live?.counterpart.close();
  for (const c of [a, b]) c.server.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});
function pass(ms: number): void {
  const day = Math.floor(clock / DAY);
  clock += ms;
  for (const c of [a, b]) c.now = clock;
  for (let d = day + 1; d <= Math.floor(clock / DAY); d += 1) for (const c of [a, b]) c.store.advanceClock(new Date(d * DAY).toISOString().slice(0, 10));
}
const here = async (text: string, more: Json = {}): Promise<string> => String((await a.remember({ text, ...more }))["id"]);
const keep = async (text: string): Promise<string> => String((await kept.call("remember", { text })).structuredContent["id"]);
const call = async (tool: string, args: Json, s: McpServer = live ?? a.server): Promise<Json> => (await s.call(tool, s === live && /^(dream|reflect)$/.test(tool) ? { session: LIVE, ...args } : args)).structuredContent;
async function rounds(): Promise<void> {
  pass(1_000);
  for (const c of [a, b, a]) expect((await syncRound(c.store, () => log)).stopped).toBeNull();
}
const raw = (): string => JSON.stringify(a.store.syncRead((t) => t.db.all("SELECT * FROM sync_queue")));
async function account(): Promise<string> {
  const page = await log.read((await log.identity()).log, 0, 5_000);
  if (!page.ok) throw new Error(page.reason);
  return JSON.stringify(page.entries);
}
const said = async (): Promise<string[]> => [...new Set(`${raw()}${await account()}`.match(/zanzibar\w*/gi) ?? [])];
async function begin(): Promise<string> {
  await call("dream", { phase: "begin" });
  await rounds();
  return String((await call("dream", { phase: "begin" }))["dream"]);
}

/** A whole night that says "zanzibar…" in everything it may write, on memories that travel. */
async function night(ids: Record<"ferry" | "tide" | "oars" | "lamp" | "open", string>, d?: string, reflects = true): Promise<Json> {
  d ??= await begin();
  const did = await call("dream", { phase: "propose", dream: d, changes: [
    { action: "feeling-now", id: ids.tide, core: "calm", emotion: "zanzibarword", strength: 0.2, carried_by: "zanzibarcarried closes in March" },
    { action: "settle", holds: ids.ferry, over: ids.oars, how: "changed", why: "zanzibarwhy closes in March" },
    { action: "contradiction", a: ids.tide, b: ids.lamp },
    { action: "nominate-core", id: ids.lamp, why: "zanzibarcore closes in March" },
  ] });
  expect(JSON.stringify(did)).not.toContain('"ok":false');
  await call("dream", { phase: "journal", dream: d, title: "Zanzibartitle", text: "zanzibarjournal: a closing in March." });
  if (!reflects) return { did };
  const r = await call("reflect", { phase: "begin" });
  const done = await call("reflect", {
    phase: "finish", reflection: r["reflection"], title: "Zanzibarnight", entry: "zanzibarentry: I thought of March.", cites: [ids.ferry], line: "zanzibarline",
    share: { text: "zanzibarshare: March is near.", cites: [ids.ferry] },
    feelings: [{ id: ids.ferry, core: "calm", emotion: "content", strength: 0.3, carried_by: "zanzibarlater" }],
    traits: [{ id: ids.ferry, axis: "inward-outward", toward: "outward", strength: 0.3, carried_by: "zanzibarnudge" }],
    about: [{ id: ids.lamp, about: "world", why: "zanzibarabout" }],
    closeNow: [{ id: ids.open, why: "zanzibarclosed", shows: ids.ferry }],
    page: { text: "## Core\n\nI like the sea. zanzibarpage closes in March.", cites: [ids.ferry], setDown: [{ line: "I row on Sundays.", why: "zanzibardown closes in March", skill: "zanzibarskill: row only when the wind is low." }] },
  });
  expect(JSON.stringify(done)).not.toMatch(/"notWritten":\[\{"id":"[^"]*","reason":"(?!birth-day)|"again"|notRead/);
  return { did, done };
}
async function tagNight(id: string, tags: string[]): Promise<Json> {
  const child = new McpServer({ counterpart: a.server.counterpart, session: "sess_tags", scope: "/work/a", now: () => clock, env: { COUNTERPARTS_NIGHT_CHILD: "tags", COUNTERPARTS_NIGHT_RUN: "nrn_1" } });
  // A server without the person's settings file says for itself which folders keep theirs.
  a.store.fenceWith((f) => (f === "/work/kept" ? off : false));
  await call("dream", { phase: "tags", session: "sess_tags" }, child);
  return call("dream", { phase: "tags", session: "sess_tags", tagged: [{ id, tags }] }, child);
}
async function lived(): Promise<Record<"ferry" | "tide" | "oars" | "lamp" | "open", string>> {
  const open = await here("The pier still needs a railing.", { unresolved: true });
  pass(8 * DAY);
  await call("self_page", {});
  expect((await call("self_page", { body: "## Core\n\nI like the sea. I row on Sundays.", reason: "first words" }))["stored"]).toBe(true);
  const out = { open, ferry: await here("The ferry leaves at seven on weekdays."), tide: await here("The tide table hangs by the back door."), oars: await here("The oars are kept in the loft."), lamp: await here("The lamp on the pier is green.") };
  return out;
}

const KEPT = "The zanzibar merger closes in March, says Ines.";
/** What another computer has of that night: the acts. */
function acts(c: Computer, ids: Record<"ferry" | "tide" | "oars" | "lamp" | "open", string>): Json {
  const felt = (id: string): Json[] => c.store.feelingsFor(id).map((f) => ({ source: f.source, core: f.core }));
  return {
    tide: felt(ids.tide), ferry: felt(ids.ferry), nudge: c.store.traitsFor(ids.ferry).map((t) => t.toward), about: c.store.row(ids.lamp)?.about, open: c.store.readProse(ids.open).meta["unresolved"],
    settled: c.store.contradictions({}).filter((p) => p.state === "settled").map((p) => [p.how, p.holds, p.over]), flagged: c.store.contradictions({}).length,
  };
}

test("a whole night with a kept memory before it: no field it writes leaves with a word of it, and every act arrives", async () => {
  const ids = await lived();
  await keep(KEPT);
  await rounds();
  await night(ids);
  await tagNight(ids.lamp, ["zanzibartag", "pier"]);
  expect(await said()).toEqual([]);
  await rounds();
  expect(await said()).toEqual([]);
  expect(acts(b, ids)).toEqual(acts(a, ids));
  expect(acts(b, ids)).toMatchObject({ tide: [{ source: "dream", core: "calm" }], ferry: [{ source: "reflection", core: "calm" }], nudge: ["outward"], about: "world", open: false, settled: [["changed", ids.ferry, ids.oars]], flagged: 2 });
  // A tag is all word. One the memory says itself goes.
  expect(b.store.tagsOf(ids.lamp).map((t) => t.tag)).toEqual(["pier"]);
  // Taken off again, it isn't named either; and here nothing was lost.
  expect(a.store.feelingsFor(ids.ferry)[0]?.carried_by).toContain("zanzibarlater");
  a.did(() => a.store.untagMemory(ids.lamp, ["zanzibartag", "pier"]));
  await rounds();
  expect(await said()).toEqual([]);
  expect(b.store.tagsOf(ids.lamp)).toEqual([]);
});

test("the same night with nothing kept says all of it: what the test above looks for is what would go", async () => {
  off = false;
  const ids = await lived();
  await keep(KEPT);
  await rounds();
  await night(ids);
  await tagNight(ids.lamp, ["zanzibartag", "pier"]);
  await rounds();
  const all = (await said()).map((w) => w.toLowerCase());
  for (const f of ["word", "carried", "why", "title", "journal", "night", "entry", "share", "later", "nudge", "about", "closed", "page", "down", "skill", "tag"]) expect(all).toContain(`zanzibar${f}`);
  // These two are told to nobody: a nomination is this store's own, and so is the night's own line.
  for (const f of ["core", "line"]) expect(all).not.toContain(`zanzibar${f}`);
});

test("turned off after the night wrote and before it was sent, the words come out of the queue", async () => {
  off = false;
  const ids = await lived();
  await keep(KEPT);
  await rounds();
  await night(ids);
  await tagNight(ids.lamp, ["zanzibartag", "pier"]);
  expect(raw()).toContain("zanzibarwhy");
  off = true;
  await rounds();
  expect(await account()).not.toMatch(/zanzibar(?! merger)/i);
  expect(acts(b, ids)).toEqual(acts(a, ids));
});

for (const then of ["off", "on"] as const) {
  test(`settings that can't be read: the night waits whole, and once the folder is ${then} it goes ${then === "off" ? "without the words" : "with them"}`, async () => {
    const ids = await lived();
    off = null;
    await keep(KEPT);
    await rounds();
    await night(ids);
    await tagNight(ids.lamp, ["zanzibartag", "pier"]);
    await rounds();
    expect(await account()).not.toMatch(/zanzibar/i);
    expect(b.store.contradictionSettles({})).toEqual([]);
    off = then === "off";
    await rounds();
    await rounds();
    expect(acts(b, ids)).toEqual(acts(a, ids));
    if (then === "off") expect(await said()).toEqual([]);
    else expect(b.store.contradictionSettles({})[0]?.why).toContain("zanzibarwhy");
  });
}

test("sync turned on after that night: the rows are read without the words", async () => {
  const d = await computer(root, "d", log, clock, { keep: true });
  a.server.counterpart.close();
  kept.counterpart.close();
  for (const day of ["2026-11-30", "2026-12-01"]) d.store.advanceClock(day);
  d.store.fenceWith((f) => f === "/work/kept");
  a = d;
  kept = openServer({ dir: a.dir, session: "sess_kept", scope: "/work/kept", storeNow: () => a.now, timeZone: "UTC" });
  kept.counterpart.store.fenceWith((f) => f === "/work/kept");
  const ids = await lived();
  await keep(KEPT);
  const first = await call("dream", { phase: "begin" });
  expect(String(first["dream"])).toStartWith("drm_");
  await night(ids, String(first["dream"]));
  await tagNight(ids.lamp, ["zanzibartag", "pier"]);
  turnOn(a.store, (await log.identity()).log);
  await rounds();
  await rounds();
  expect(await said()).toEqual([]);
  expect(acts(b, ids)).toEqual(acts(a, ids));
});

test("a session's answer goes as its saves do; one from a session that used a kept memory goes without its why", async () => {
  const [one, two, three] = [await here("The ferry leaves at seven."), await here("The ferry leaves at eight."), await here("The ferry leaves at nine.")];
  const k = await keep(KEPT);
  await rounds();
  const c = a.server.counterpart;
  pass(DAY);
  expect(c.settleContradiction({ holds: two, over: one, how: "changed", why: "the new timetable", actor: "session", actorId: "sess_other" }).ok).toBe(true);
  a.did(() => a.store.reinforce(k, a.store.livedDay(), "referenced", { session: "sess_a" }));
  expect(c.settleContradiction({ holds: three, over: two, how: "changed", why: "zanzibarwhy again", actor: "session", actorId: "sess_a" }).ok).toBe(true);
  await rounds();
  expect(await said()).toEqual([]);
  expect(b.store.contradictionSettles({}).map((s) => s.why)).toEqual(expect.arrayContaining(["the new timetable", null]));
});

test("a chapter that says it drew on a kept memory stays, with its summary, and the status counts it; one that didn't goes", async () => {
  const k = await keep(KEPT);
  const ferry = await here("The ferry leaves at seven on weekdays.");
  await rounds();
  const wrote = await call("chapter", { text: "zanzibarchapter: we spoke of March.", title: "Zanzibarname", summary: "zanzibarsummary: March.", drewOn: [k, ferry, "mem_nobody"] });
  expect(wrote["stored"]).toBe(true);
  const id = String(wrote["episodeId"]);
  expect(a.store.readProse(id).meta["drewOn"]).toEqual([k, ferry]);
  await rounds();
  expect(await said()).toEqual([]);
  expect(a.store.syncRead((t) => t.whyHere(id))).toBe("made-from-what-stays");
  expect(syncState(a.store).madeHeld).toBe(1);
  expect(syncNotes(syncState(a.store), a.store).join(" ")).toContain("1 memory here was made from one of a folder that keeps its memories here");
  await call("chapter", { text: "zanzibarmore, later the same day." });
  await rounds();
  expect(await said()).toEqual([]);
  const plain = openServer({ dir: a.dir, session: "sess_plain", scope: "/work/a", storeNow: () => a.now, timeZone: "UTC" });
  plain.counterpart.store.fenceWith((f) => f === "/work/kept");
  const other = await call("chapter", { text: "We mended the oars today and hung them back in the loft to dry, and then we had tea by the window.", drewOn: [ferry] }, plain);
  plain.counterpart.close();
  await rounds();
  expect(b.store.row(String(other["episodeId"]))?.body).toContain("mended the oars");
});

// ── what the night, or its session, was handed by any door (`core/sync/handed.ts`) ──

/** An older kept memory, so that neither the day nor a bundle has it. */
async function older(): Promise<{ id: string; ids: Awaited<ReturnType<typeof lived>> }> {
  const id = await keep(KEPT);
  await rounds();
  const ids = await lived();
  await rounds();
  return { id, ids };
}
const opens = async (id: string): Promise<void> => expect(JSON.stringify(await call("recall", { ids: [id] }))).toMatch(/zanzibar/i);

test("an older kept memory nobody opened is not before the night: its words go, which is what the tests below look for", async () => {
  const { ids } = await older();
  await night(ids, undefined, false);
  await rounds();
  expect((await said()).sort()).toEqual(["Zanzibartitle", "zanzibarcarried", "zanzibarjournal", "zanzibarwhy", "zanzibarword"]);
});

const WAYS: Record<string, (id: string) => Promise<string | undefined>> = {
  "the session read it awake, days before": async (id) => {
    await opens(id);
    pass(3 * DAY);
    return undefined;
  },
  "the night opens it itself": async (id) => {
    const d = await begin();
    await opens(id);
    return d;
  },
  "kept for good, its folder on again, and the night opens it": async (id) => {
    off = false;
    await rounds();
    const d = await begin();
    await opens(id);
    return d;
  },
  "the night opens an update of it, written in an open folder": async (id) => {
    const u = await here("The zanzibar merger moved to April, says Ines.", { updates: id, how: "changed" });
    pass(3 * DAY);
    const d = await begin();
    await opens(u);
    return d;
  },
  "the session is shown it beside something it saves": async () => {
    const r = await a.remember({ text: "The merger closes in March, says Ines." });
    expect(JSON.stringify(r["neighbours"])).toMatch(/zanzibar/i);
    pass(3 * DAY);
    return undefined;
  },
  "the night is opened before midnight, and writes after it": async (id) => {
    pass(11 * 3_600_000 + 40 * 60_000);
    const d = await begin();
    await opens(id);
    pass(30 * 60_000);
    return d;
  },
};
// The reflection is shown the memory anyway, so without one is the harder case.
for (const reflects of [false, true]) for (const [how, way] of Object.entries(WAYS))
  test(`${how}${reflects ? "" : ", and no reflection after the dream"}: no field of the night leaves with a word of it`, async () => {
    const { id, ids } = await older();
    const d = await way(id);
    if (d === undefined) for (const [i, k] of (["ferry", "tide", "oars", "lamp"] as const).entries()) ids[k] = await here(["The heron is back on the pier.", "The heron sleeps on one leg.", "The boat needs a new rope.", "The gate latch sticks."][i] as string);
    await night(ids, d, reflects);
    await rounds();
    expect(await said()).toEqual([]);
  });

/** As Claude Code starts it: told no session, and bound to one by its first claim. `found`: its process says which. */
function starts(found: boolean): void {
  live?.counterpart.close();
  recordSession(a.dir, { sessionId: LIVE, scope: "/work/a", phase: "start", at: clock });
  stampSessionOpened(a.dir, LIVE, { build: installedBuild(), hookPpid: 4242, at: clock });
  live = openServer({ dir: a.dir, scope: "/work/a", storeNow: () => clock, now: () => clock, timeZone: "UTC", registryDir: a.dir, scopesFile: join(root, "scopes.json"), env: { CLAUDECODE: "1", CLAUDE_CODE_ENTRYPOINT: "cli" } } as never);
  live.counterpart.store.fenceWith((f) => (f === "/work/kept" ? off : false));
  if (found) live.recordLaunch({ pid: 90_001, hostPid: 4242, heartbeatMs: 0 } as never);
  expect(live.session).toBeNull();
}
const LIVE = "sess_live";
for (const [how, found, again] of [["its process says which", true, false], ["nothing says which", false, false], ["nothing says which, and the server was started again since", false, true]] as const)
  test(`a server that was told no session at its start, ${how}: what it read awake is before the night it dreams then`, async () => {
    const { id, ids } = await older();
    starts(found);
    await opens(id);
    expect(handedTo(a.store, found ? LIVE : NO_SESSION)).toContain(id);
    pass(DAY);
    recordSession(a.dir, { sessionId: LIVE, scope: "/work/a", phase: "start", at: clock });
    if (again) starts(found);
    for (const [i, k] of (["ferry", "tide", "oars", "lamp"] as const).entries()) ids[k] = await here(["The heron is back on the pier.", "The heron sleeps on one leg.", "The boat needs a new rope.", "The gate latch sticks."][i] as string);
    await night(ids, undefined, false);
    expect(live?.session).toBe(LIVE);
    await rounds();
    expect(await said()).toEqual([]);
  });

test("a note of what was handed goes a month on once its memory may travel or is gone; of one that stays it is kept", async () => {
  const id = await keep(KEPT);
  const other = await keep("The zanzibar shed has a new lock.");
  await opens(id);
  await opens(other);
  a.store.syncStep((t) => t.set("handed.by.sess_gone mem_0123456789ab", String(clock)));
  const noted = (): string[] => a.store.syncRead((t) => t.db.all<{ key: string }>("SELECT key FROM sync_state WHERE key LIKE 'handed.%' ORDER BY key"))!.map((r) => String(r.key.split(" ")[1]));
  expect(new Set(noted())).toEqual(new Set([id, other, "mem_0123456789ab"]));
  pass(29 * DAY);
  await rounds();
  expect(new Set(noted()).size).toBe(3);
  a.store.syncStep((t) => t.unkeep(other));
  a.store.fenceWith(() => false);
  pass(3 * DAY);
  await rounds();
  expect([...new Set(noted())]).toEqual([id]);
});

test("two processes note what they hand to one night at once: every id is there", async () => {
  const ids = await Promise.all(Array.from({ length: 60 }, (_, i) => keep(`The zanzibar crate ${String(i)} stands in row ${String(i * 7)}.`)));
  const two = Counterpart.open({ dir: a.dir, now: () => clock, timeZone: "UTC" });
  two.store.fenceWith((f) => (f === "/work/kept" ? off : false));
  // Each reads what is there before the other writes.
  const read = a.store.syncRead.bind(a.store);
  let n = 0;
  a.store.syncRead = ((from: never) => {
    const was = read(from);
    if (n < 30 && Array.isArray(was)) noteHanded(two.store, { session: "sess_a" }, { ids: [ids[30 + n++]] }, true);
    return was;
  }) as never;
  for (const id of ids.slice(0, 30)) noteHanded(a.store, { session: "sess_a" }, { ids: [id] }, true);
  a.store.syncRead = read;
  two.close();
  expect(n).toBe(30);
  expect(new Set(handedTo(a.store, "sess_a"))).toEqual(new Set(ids));
  expect(new Set(handedAtNight(a.store, [a.store.today()]))).toEqual(new Set(ids));
});

test("a server that was told its session takes nothing that was noted under no name", async () => {
  const { id, ids } = await older();
  starts(false);
  await opens(id);
  live?.counterpart.close();
  live = null;
  await night(ids, undefined, false);
  await rounds();
  expect(await said()).not.toEqual([]);
});

test("a chapter and a session's end written during a night: a chapter that names it stays; what a session says itself goes, as in the day", async () => {
  const { id } = await older();
  await begin();
  await opens(id);
  await call("chapter", { title: "Zanzibarchapter", text: "We went over the zanzibarmerger again tonight, and what it will mean for the spring and for the boats.", drewOn: [id] });
  await call("session_end", { memories: [{ text: "The gate latch sticks when it rains." }] });
  await rounds();
  expect(await said()).toEqual([]);
  expect(await account()).toContain("The gate latch sticks when it rains.");
});

test("a hook's text counts as handed, by the memory's words where its id isn't said", async () => {
  const { id } = await older();
  const own = Counterpart.open({ dir: a.dir, now: () => clock, timeZone: "UTC", budgetBytes: 9_000 });
  own.store.fenceWith((f) => (f === "/work/kept" ? off : false));
  const hooks = new ClaudeCodeAdapter({ counterpart: own, config: { dataDir: a.dir, injectionBudgetBytes: 9_000 }, command: "/bin/true", args: ["runner"], spawner: () => ({ pid: 1 }), configPath: join(root, "claude-code.json"), now: () => clock } as never);
  // Said without its id, as a line of the wake can be.
  Object.assign(hooks, { sessionStart: () => ({ injection: `Yesterday: ${KEPT}` }), userPromptSubmit: () => ({ injection: "Now: a plain morning." }) });
  hooks.hook("user-prompt-submit", { sessionId: "sess_hook", scope: "/work/a", prompt: "?" } as never);
  expect(handedTo(own.store, "sess_hook")).toEqual([]);
  hooks.hook("session-start", { sessionId: "sess_hook", scope: "/work/a" } as never);
  expect(handedTo(own.store, "sess_hook")).toEqual([id]);
  own.close();
});

test("sync off and no folder that keeps its own: nothing is written down", async () => {
  off = false;
  const ids = await lived();
  a.store.syncStep((t) => t.turnOff());
  const noted = (): unknown => a.store.syncRead((t) => t.db.all("SELECT key, value FROM sync_state WHERE key LIKE 'handed.%'"));
  const was = noted();
  const plain = await here("The heron is back on the pier.");
  await call("recall", { ids: [ids.ferry, plain] });
  expect(noted()).toEqual(was as never);
});

test("to note what was handed decides nothing of it: with settings that can't be read, no memory is set down as staying", async () => {
  off = false;
  const id = await keep(KEPT);
  await rounds();
  off = null;
  const local = (): unknown => a.store.syncRead((t) => t.db.all("SELECT * FROM sync_local"));
  expect(local()).toEqual([]);
  noteHanded(a.store, { session: "sess_a" }, { ids: [id] }, true);
  expect(handedTo(a.store, "sess_a")).toEqual([id]);
  expect(local()).toEqual([]);
});
