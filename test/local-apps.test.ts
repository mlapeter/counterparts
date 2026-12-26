/**
 * ANY OTHER LOCAL APP (2026-12-26): VS Code and every other stdio MCP client
 * that says a name this build has no host for is a third hookless chat host. It
 * gets `wake` and words that name no app, and files under the folder it was
 * started in, as it always did. Claude Code, Codex, Cursor and a client with no
 * name see what they always saw.
 *
 * Hermetic (CLAUDE.md): a fresh temp directory per test, a fake home for every
 * process started, no worker spawned in-process.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { HOST_WORDING, LOCAL_APP_HOST, hostOfClient, neverClaudeCode, upgradeWords } from "../src/adapters/hosts.js";
import { DESKTOP_TOOLS, TOOL_NAMES, openServer, serveStdio, toolDefinitions } from "../src/adapters/mcp/index.js";
import type { McpServer, ToolResult } from "../src/adapters/mcp/index.js";
import { LOCAL_APP_NO_BRIEFING, LOCAL_APP_NO_FOLDER, chatWordsFor, localAppDreamLine, localAppUninstallWords, settingSaidFor } from "../src/adapters/mcp/server-words.js";
import { LOCAL_APP_TOOLS } from "../src/adapters/mcp/tools.js";
import { setScope, writeScopes } from "../src/adapters/scopes.js";
import type { ScopeMode } from "../src/adapters/scopes.js";
import { hostOf, listSessions, readSession, recordSession } from "../src/adapters/sessions.js";
import { coverageLines } from "../src/adapters/cli/coverage.js";
import { Counterpart } from "../src/core/counterpart.js";
import { BOOTSTRAP, BRIEFING_KEY, WAKE_SHOWN_KEY } from "../src/core/self/index.js";
import { WAKE_SHAPE_KEY } from "../src/core/self/tunables.js";
import { Store } from "../src/core/store/index.js";
import { localDate } from "../src/core/time.js";
import { Machine } from "./fixtures/app-door.js";

const VSCODE = "Visual Studio Code";
/** What another app must never be told about. */
const OTHER_APPS = /Claude|Desktop|Code tab|Codex|terminal(?! *\.)|\/mcp|Agent tool|Stop ask/;

let on: Machine;
let dir: string;
const open: { close(): void }[] = [];

beforeEach(() => {
  on = new Machine();
  dir = on.store;
});
afterEach(async () => {
  for (const c of open.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  await on.away();
});

/** An app's server in this process, after its `initialize`: for a clock or a version a real process can't be given. */
async function app(name: string, opts: Parameters<typeof openServer>[0] = {}): Promise<McpServer> {
  const s = openServer({ dir, env: {}, manifestVersion: () => null, lifecycle: { spawner: () => ({ pid: 4242 }) }, ...opts });
  open.push(s.counterpart);
  const input = (async function* () {
    yield `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", clientInfo: { name, version: "1" } } })}\n`;
  })();
  await serveStdio(s, input, { write: () => undefined });
  return s;
}

const said = (r: ToolResult): Record<string, unknown> => r.structuredContent;
async function wake(s: McpServer): Promise<{ session: string; text: string }> {
  const w = said(await s.call("wake", {}));
  return { session: String(w["session"]), text: String(w["wake"]) };
}
const set = (folder: string, mode: ScopeMode, from: Parameters<typeof setScope>[0] = null): ReturnType<typeof setScope> => {
  const next = setScope(from, folder, mode, { at: new Date().toISOString() });
  writeScopes(on.scopes, next);
  return next;
};

/** Lived days and memories enough that a night is owed. */
function owesANight(c: McpServer["counterpart"]): void {
  for (let d = 10; d <= 20; d += 1) c.store.advanceClock(`2026-09-${String(d)}`);
  const day = c.store.livedDay();
  for (const body of ["Juniper flies kites on the long beach.", "The red kite lost its tail in spring.", "Juniper wants a box kite next.", "Kite paper is kept flat under the atlas."]) {
    c.store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.5, emotional: 0, predictive: 0.5 }, physics: { birthDay: day, lastUsedDay: day } });
  }
}

describe("who is another local app", () => {
  test("any name but Desktop's and the clients that may have hooks of their own; no name is nobody", () => {
    for (const name of [VSCODE, "Visual Studio Code - Insiders", "vscode-agent-host", "zed", "mcp-inspector", "Some App"]) expect(hostOfClient(name)).toBe(LOCAL_APP_HOST);
    for (const name of ["claude-code", "cursor", "cursor-vscode", "Cursor", "codex-mcp-client", "", "  ", undefined]) expect(hostOfClient(name)).toBeNull();
    for (const name of [VSCODE, "Visual Studio Code - Insiders", "vscode-agent-host"]) expect(neverClaudeCode(name)).toBe(true);
    for (const name of ["claude-code", "some-proxy", undefined]) expect(neverClaudeCode(name)).toBe(false);
  });

  test("through the shipped server's own stdio: who is offered wake, and gets one, in the folder it was started in", async () => {
    const folder = on.folder("kites");
    const woken: Parameters<Machine["open"]>[] = [
      [VSCODE],
      ["vscode-agent-host"],
      ["some-app"],
      // Opened from a Claude Code terminal: the markers are inherited, and the name wins.
      [VSCODE, { env: { CLAUDECODE: "1", CLAUDE_CODE_ENTRYPOINT: "cli" } }],
      ["vscode-agent-host", { env: { CLAUDECODE: "1" } }],
    ];
    for (const [name, o] of woken) {
      const a = await on.open(name, { ...o, cwd: folder });
      expect(await a.tools()).toEqual([...TOOL_NAMES, "wake"]);
      expect(String(a.init["instructions"])).toContain("call its wake tool first");
      const w = await a.wake();
      expect(w.scope).toBe(folder);
      expect(JSON.stringify([a.init, w])).not.toMatch(OTHER_APPS);
    }
    const asBefore: Parameters<Machine["open"]>[] = [
      [undefined],
      ["claude-code"],
      ["cursor-vscode"],
      // A proxy Claude Code started: the markers are right about it.
      ["some-proxy", { env: { CLAUDECODE: "1" } }],
      [VSCODE, { args: ["--host", "codex"] }],
    ];
    for (const [name, o] of asBefore) {
      const a = await on.open(name, { ...o, cwd: folder });
      expect(await a.tools()).toEqual([...TOOL_NAMES]);
      expect((await a.send("tools/call", { name: "wake", arguments: {} })).error?.code).toBe(-32601);
    }
  }, 60_000);
});

describe("the words", () => {
  test("no tool, instruction, refusal or setting names another app", () => {
    expect(LOCAL_APP_TOOLS.map((t) => t.name)).toEqual(DESKTOP_TOOLS.map((t) => t.name));
    expect(JSON.stringify(toolDefinitions(LOCAL_APP_HOST))).not.toMatch(OTHER_APPS);
    const at = { here: "~/kites", inherited: null, entryCommand: (f: string) => `COMMAND ${f}`, hereCommand: (f: string) => `COMMAND ${f}` };
    const w = HOST_WORDING[LOCAL_APP_HOST]!;
    const chat = chatWordsFor(LOCAL_APP_HOST);
    const refusals = [w.offRefusal(at), w.pausedRefusal(at), w.offRefusal({ ...at, inherited: "/" }), w.pausedRefusal({ ...at, inherited: "/" })];
    const all = [...refusals, w.reconnect, w.reconnectFirst, w.scopeOff, w.scopeOn, w.scopeReadSet, w.scopeReadUnset, chat.instructions, chat.noSession, chat.bindNote("s"), chat.placeWords, LOCAL_APP_NO_FOLDER, LOCAL_APP_NO_BRIEFING, ...Object.values(settingSaidFor(LOCAL_APP_HOST)), ...[null, "drm_1"].map((reflects) => localAppDreamLine({ session: "s", reflects, who: "Juniper" }))];
    for (const line of all) expect(line).not.toMatch(OTHER_APPS);
    // The way back on is the tool, for this folder: no command an `npx` user lacks, and never the parent's setting.
    for (const line of refusals) expect(line).not.toContain("COMMAND");
    expect(JSON.stringify(upgradeWords(new Set([LOCAL_APP_HOST])))).not.toMatch(OTHER_APPS);
  });

  test("nor does what the tools answer: the meeting, a launch, an update waiting, a stale id", async () => {
    const s = await app(VSCODE, { manifestVersion: () => "99.0.0", scope: on.folder("kites"), scopesFile: on.scopes });
    const w = await wake(s);
    expect(w.text).toContain("Counterparts was updated. Restart the counterparts MCP server in this app");
    const answers = [
      w.text,
      said(await s.call("chapter", { session: "gone", text: "A line." }))["detail"],
      said(await s.call("remember", { text: "Juniper keeps a red paper kite in the hall closet." })),
      said(await s.call("dream", { phase: "launch", session: w.session })),
      said(await s.call("reflect", { phase: "launch", session: w.session })),
      said(await s.call("scope", {})),
    ];
    for (const a of answers) expect(JSON.stringify(a)).not.toMatch(OTHER_APPS);
    const meeting = String(said(await s.call("meet", { session: w.session }))["script"]);
    // `counterparts uninstall` refuses where nothing was ever installed, so it is named only where it works.
    expect(meeting).toContain("take the counterparts server out of this app's MCP settings and quit the app; the memory stays in the folder");
    expect(meeting).not.toContain("counterparts uninstall");
    const uninstall = localAppUninstallWords(true, "~/.counterparts");
    expect(uninstall).toContain("npx -y -p counterparts counterparts uninstall");
    expect(meeting).toContain("own question dialog when it has one; otherwise");
    for (const line of [meeting, uninstall.replace("in a terminal", "")]) expect(line).not.toMatch(OTHER_APPS);
  });

  test("the first wake, before anything is composed, is plain about it, empty or not; other hosts keep core's line", async () => {
    const s = await app(VSCODE);
    const empty = (await wake(s)).text;
    await s.call("remember", { text: "Juniper keeps a red paper kite in the hall closet." });
    for (const text of [empty, (await wake(s)).text]) {
      expect(text).toContain(LOCAL_APP_NO_BRIEFING);
      expect(text).not.toContain(BOOTSTRAP);
    }
    expect((await wake(await app("claude-ai"))).text).toContain(BOOTSTRAP);
  });
});

describe("one folder, several apps and Claude Code", () => {
  test("what was written for one folder is not shown in an app opened in another, a handoff included", async () => {
    const [acme, borealis] = [on.folder("acme"), on.folder("borealis")];
    const a = await on.open(VSCODE, { cwd: acme });
    const inA = await a.wake();
    await a.call("remember", { session: inA.session, about: "work", unresolved: true, settlesWhen: "the vault moves", text: "The Zephyr vault behind the bakery is secret until the spring move." });
    await a.call("remember", { session: inA.session, about: "work", title: "Zephyr lock", text: "The Zephyr lock takes a brass key." });
    await a.call("remember", { session: inA.session, about: "work", eventDate: "tomorrow", text: "Zephyr inspection with the bakery owner." });
    await a.call("chapter", { session: inA.session, title: "Zephyr drawings", text: "We drew the Zephyr vault's south wall and argued about hinges." });
    const left = await a.call("session_end", { session: inA.session, memories: [], handoff: "Zephyr: the vault plans are half drawn; the north wall is next." });
    expect((left["handoff"] as Record<string, unknown>)["written"]).toBe(true);
    const there = await on.open(VSCODE, { cwd: borealis });
    for (let i = 0; i < 2; i += 1) {
      expect((await there.wake()).text).not.toContain("Zephyr");
      expect(JSON.stringify(await there.call("recall", { handle: "handoffs" }))).not.toContain("Zephyr:");
      // (`comingUp` beside it lists other folders' dates to a chat that asks, on every host.)
      expect((await there.call("recall", { handle: "still open" }))["items"]).toEqual([]);
      // Once the worker has composed the wake, it still isn't there.
      await Bun.sleep(3000);
    }
    // Nor under a ceiling the published wake was not made for, or with no record of one (an older build's).
    await there.quit();
    await a.quit();
    for (const ceiling of [null, 7777]) {
      const store = Store.open({ dir: on.store });
      const shown = JSON.parse(store.getMeta(WAKE_SHOWN_KEY)!) as Record<string, unknown>;
      expect(store.getMeta(BRIEFING_KEY)).toContain("Zephyr");
      store.setMeta(WAKE_SHOWN_KEY, JSON.stringify({ ...shown, ceiling }));
      store.setMeta(WAKE_SHAPE_KEY, "off"); // the published wake is read only with the shape off
      store.close();
      const again = await on.open(VSCODE, { cwd: borealis });
      const text = (await again.wake()).text;
      expect(text).not.toContain("Zephyr");
      expect(text.includes(LOCAL_APP_NO_BRIEFING)).toBe(ceiling === null);
      await again.quit();
    }
    // The folder it was written for has it.
    expect((await (await on.open("vscode-agent-host", { cwd: acme })).wake()).text).toContain("Zephyr: the vault plans");
  }, 60_000);

  test("work due today in one folder is not coming up in another, nor with no project open, on a store the server made with no configuration", async () => {
    // No configuration named, so the default place is read: in this test's own empty home, and the store is still named.
    expect(on.env["HOME"]).toBe(on.home);
    expect(on.home.startsWith(on.root)).toBe(true);
    delete on.env["COUNTERPARTS_CONFIG"];
    delete on.env["COUNTERPARTS_REQUIRE_EXPLICIT_DIR"];
    const acme = on.folder("acme");
    const a = await on.open(VSCODE, { cwd: acme });
    const { session } = await a.wake();
    for (const [about, text] of [["work", "Zephyr inspection with the bakery owner."], ["work", "Zephyr hinges are delivered."], ["me", "Juniper's own birthday walk by the lake."]] as const) {
      expect((await a.call("remember", { session, about, eventDate: "today", text }))["stored"]).toBe(true);
    }
    // Quit, so the worker's composed wake is the whole of what is published.
    await Bun.sleep(3000);
    await a.quit();
    const store = Store.open({ dir: on.store });
    store.setMeta(WAKE_SHAPE_KEY, "off"); // the older shape: the newer one has always kept other folders' work out
    expect(store.getMeta(BRIEFING_KEY)).toBeDefined();
    store.close();
    const wakeIn = async (client: string, cwd: string): Promise<string> => {
      const app = await on.open(client, { cwd });
      const { text } = await app.wake();
      await app.quit();
      expect(text).not.toContain(LOCAL_APP_NO_BRIEFING);
      return text;
    };
    for (const cwd of [on.folder("borealis"), on.home, "/"]) {
      const text = await wakeIn(VSCODE, cwd);
      expect(text).toContain("birthday walk by the lake");
      expect(text).not.toContain("Zephyr");
    }
    expect(await wakeIn(VSCODE, acme)).toContain("Zephyr inspection");
  }, 90_000);

  test("Claude Code's own wake, put together the older way, lists what it always did", () => {
    const c = Counterpart.open({ dir, budgetBytes: 9000 });
    open.push(c);
    c.store.setMeta(WAKE_SHAPE_KEY, "off");
    const today = c.store.today();
    c.store.advanceClock(today);
    const day = c.store.livedDay();
    c.store.put({ type: "memory", kind: "fact", about: "work", origin: { scope: on.folder("acme") }, body: "Zephyr inspection with the bakery owner.", eventDate: today, learnedOn: today, salience: { relevance: 0.8, emotional: 0, predictive: 0.8 }, physics: { birthDay: day, lastUsedDay: day } });
    c.rebrief();
    const at = (ownDatesOnly: boolean): string => c.wake(9000, { date: today }, { scope: on.folder("borealis"), ...(ownDatesOnly ? { ownDatesOnly } : {}) }).text;
    expect(at(false)).toContain("Zephyr inspection");
    expect(at(true)).not.toContain("Zephyr inspection");
  });

  test("what an app saved before it had `wake` is still open there after", async () => {
    const folder = on.folder("kites");
    // No name at all is still served as every such app was before.
    const before = await on.open(undefined, { cwd: folder });
    expect((await before.call("remember", { about: "work", unresolved: true, settlesWhen: "the string arrives", text: "Waiting on Juniper to order more kite string." }))["stored"]).toBe(true);
    await before.quit();
    const after = await on.open(VSCODE, { cwd: folder });
    await after.wake();
    expect(JSON.stringify(await after.call("recall", { handle: "still open" }))).toContain("kite string");
  }, 60_000);

  test("a call that names no session is filed under a chat its own app woke, never the other's", async () => {
    const a = await app(VSCODE);
    const b = await app("some-app");
    const inA = await wake(a);
    // B has woken nothing: A's session is live and the newest, and is not B's to guess.
    expect(said(await b.call("chapter", { text: "A line from B." }))["reason"]).toBe("session-required");
    const inB = await wake(b);
    expect(said(await a.call("remember", { text: "A paper kite needs a tail of about six feet." }))["boundTo"]).toBe(inA.session);
    expect(said(await b.call("remember", { text: "Linen thread holds better than cotton on a kite." }))["boundTo"]).toBe(inB.session);
    expect(readSession(dir, inA.session)).toMatchObject({ host: LOCAL_APP_HOST, scope: a.scope });
  });

  test("one server, two chats: each call goes where it names; a restart keeps the id; another folder's is refused", async () => {
    const [folder, other] = [on.folder("kites"), on.folder("boats")];
    const a = await on.open(VSCODE, { cwd: folder });
    const [one, two] = [await a.wake(), await a.wake()];
    expect((await a.call("chapter", { session: one.session, text: "We talked about paper kites and their tails." }))["stored"]).toBe(true);
    expect((await a.call("chapter", { session: two.session, text: "We talked about mending the box kite." }))["stored"]).toBe(true);
    await a.quit();
    const back = await on.open(VSCODE, { cwd: folder });
    expect((await back.call("chapter", { text: "No id." }))["reason"]).toBe("session-required");
    expect((await back.call("chapter", { session: one.session, text: "We went on about kites after the restart." }))["stored"]).toBe(true);
    expect((await (await on.open(VSCODE, { cwd: other })).call("chapter", { session: one.session, text: "Not this folder's." }))["reason"]).toBe("scope-mismatch");
  }, 60_000);

  test("in the same folder an app never acts as a Claude Code session, nor Claude Code as an app's chat, handoffs included", async () => {
    const folder = on.folder("kites");
    const vs = await on.open(VSCODE, { cwd: folder });
    const { session } = await vs.wake();
    recordSession(dir, { sessionId: "cc-1", scope: folder, phase: "start" });
    const code = await on.open("claude-code", { cwd: folder, env: { CLAUDECODE: "1", CLAUDE_PROJECT_DIR: folder } });
    const tries = (id: string): [string, Record<string, unknown>][] => [
      ["chapter", { session: id, text: "Not mine to write." }],
      ["session_end", { session: id, memories: [], handoff: "Not mine to leave." }],
      ["session_end", { session: id, memories: [], retireHandoff: ["han_1"] }],
    ];
    for (const [tool, args] of tries("cc-1")) expect((await vs.call(tool, args))["reason"]).toBe("session-unknown");
    for (const [tool, args] of tries(session)) expect((await code.call(tool, args))["reason"]).toBe("session-unknown");
    // Nor by writing the other's session up.
    const up = await vs.call("session_end", { session, writeUp: "cc-1" });
    expect(up["stored"]).toBe(false);
    // The other's name on a tool that runs unbound binds nothing either.
    expect((await vs.call("remember", { session: "cc-1", text: "A paper kite needs a tail of about six feet." }))["sessionRefused"]).toBe("session-unknown");
    // Each still has its own.
    expect((await vs.call("session_end", { session, memories: [], handoff: "The tail is measured; cut it next." }))["handoff"]).toMatchObject({ written: true });
    expect((await code.call("session_end", { session: "cc-1", memories: [], handoff: "The shop page is drafted." }))["handoff"]).toMatchObject({ written: true });
  }, 60_000);

  test("the night: the day's question goes to one chat in one app, in words for it; on auto nobody is asked; one run at a time", async () => {
    const at = new Date("2026-09-26T12:00:00").getTime();
    const a = await app(VSCODE, { now: () => at });
    const b = await app("some-app", { now: () => at });
    const c = a.counterpart;
    owesANight(c);
    expect(c.dreams.setSetting("auto", { by: "owner" }).ok).toBe(true);
    expect((await wake(a)).text).not.toContain("a night's memory work is due");
    expect(c.dreams.setSetting("ask", { by: "owner" }).ok).toBe(true);
    const first = await wake(a);
    expect(first.text).toContain("a night's memory work is due");
    expect(first.text).toContain(`phase "launch", session: ${first.session}`);
    expect(first.text).not.toMatch(OTHER_APPS);
    const second = await wake(b);
    expect(second.text).not.toContain("a night's memory work is due");
    // Asked for in both anyway: the second run is refused while the first is under way.
    expect((await a.call("dream", { phase: "launch", session: first.session })).isError).not.toBe(true);
    expect((await a.call("dream", { phase: "begin", session: first.session })).isError).not.toBe(true);
    expect(said(await b.call("dream", { phase: "begin", session: second.session }))["reason"]).toBe("dreaming-now");
  });

  test("the night stays Claude's where Claude is in use: no offer and nothing started or claimed; asked for in words, it runs", async () => {
    const DAY = 24 * 60 * 60 * 1000;
    const at = new Date("2026-09-26T12:00:00").getTime();
    const DUE = "a night's memory work is due";
    const a = await app(VSCODE, { now: () => at });
    const c = a.counterpart;
    owesANight(c);
    const today = localDate(at, c.store.zone());
    const offered = async (): Promise<boolean> => (await wake(a)).text.includes(DUE);
    const untouched = (): void => {
      expect(c.store.dreamAsk(today)).toBeUndefined();
      expect(c.store.dreams({ limit: 5 })).toEqual([]);
    };
    // On auto: nothing, and nothing either on a day Claude's own run could not start (Claude Code asks then).
    expect(c.dreams.setSetting("auto", { by: "owner" }).ok).toBe(true);
    expect(await offered()).toBe(false);
    expect(c.dreams.nightRun()).toBeNull();
    c.dreams.recordNightRun({ run: "nrn_kite", date: today, session: "cc-1", state: "could-not-start", reason: "no-claude", startedAt: at } as Parameters<typeof c.dreams.recordNightRun>[0]);
    expect(c.dreams.offer({ at: today, session: "cc-1" })?.fallback).toBe(true);
    expect(await offered()).toBe(false);
    untouched();
    // On ask: not within 7 days of a Claude Code or Claude Desktop session, open or ended.
    expect(c.dreams.setSetting("ask", { by: "owner" }).ok).toBe(true);
    for (const host of [undefined, "claude-desktop"]) {
      const claude = { sessionId: `claude-${String(host)}`, scope: on.folder("shop"), ...(host === undefined ? {} : { host }) };
      recordSession(dir, { ...claude, phase: "start", at: at - 6 * DAY });
      expect(await offered()).toBe(false);
      recordSession(dir, { ...claude, phase: "end", at: at - 6 * DAY });
      expect(await offered()).toBe(false);
      untouched();
      rmSync(join(dir, "sessions", `${claude.sessionId}.json`));
    }
    // The person's word runs it all the same, on ask and on auto.
    recordSession(dir, { sessionId: "cc-2", scope: on.folder("shop"), phase: "start", at: at - DAY });
    const { session } = await wake(a);
    for (const setting of ["auto", "ask"] as const) {
      expect(c.dreams.setSetting(setting, { by: "owner" }).ok).toBe(true);
      expect((await a.call("dream", { phase: "launch", session })).isError).not.toBe(true);
    }
    expect((await a.call("dream", { phase: "begin", session })).isError).not.toBe(true);
  });

  test("so does the morning's share: left for Claude to tell where Claude is in use, told here where it is not", async () => {
    const DAY = 24 * 60 * 60 * 1000;
    const at = new Date("2026-09-26T12:00:00").getTime();
    const share = "I kept thinking about the kite with no tail.";
    for (const [age, told] of [[1, false], [8, true]] as const) {
      const store = on.folder(`share-${String(age)}`);
      const s = await app(VSCODE, { now: () => at, dir: store, scope: on.folder("borealis") });
      const r = s.counterpart.reflections;
      owesANight(s.counterpart);
      recordSession(store, { sessionId: "cc-1", scope: on.folder("acme"), phase: "start", at: at - age * DAY });
      recordSession(store, { sessionId: "cc-1", scope: on.folder("acme"), phase: "end", at: at - age * DAY });
      const day = s.counterpart.store.livedDay();
      s.counterpart.store.openReflection({ id: "rfl_kite", session: "cc-1", day, date: "2026-09-20", questions: [], shown: [] });
      s.counterpart.store.updateReflection("rfl_kite", { state: "reflected", entry: "e", share, shareState: "offered" });
      expect(r.pendingShare({ session: "cc-2" })).not.toBeNull();
      expect((await wake(s)).text.includes(share)).toBe(told);
      expect(r.pendingShare({ session: "cc-2" }) === null).toBe(told);
      if (!told) expect(r.carryLine({ session: "cc-2", reflection: r.pendingShare({ session: "cc-2" })!.id })).toContain(share);
    }
  });

  test("with Claude gone for over a week, or only its unattended runs, the app is asked as before", async () => {
    const DAY = 24 * 60 * 60 * 1000;
    const at = new Date("2026-09-26T12:00:00").getTime();
    const a = await app(VSCODE, { now: () => at });
    owesANight(a.counterpart);
    expect(a.counterpart.dreams.setSetting("ask", { by: "owner" }).ok).toBe(true);
    const scope = on.folder("shop");
    recordSession(dir, { sessionId: "cc-old", scope, phase: "start", at: at - 8 * DAY });
    recordSession(dir, { sessionId: "cc-bot", scope, phase: "start", at: at - DAY, entrypoint: "sdk-cli" });
    recordSession(dir, { sessionId: "writeup-nrn_1", scope, phase: "start", at: at - DAY });
    expect((await wake(a)).text).toContain("a night's memory work is due");
  });
});

describe("a folder's setting", () => {
  test("turned off or paused from the app, it is turned back on from the app, for that folder alone", async () => {
    const folder = on.folder("books");
    const a = await on.open(VSCODE, { cwd: folder });
    for (const [mode, back] of [["off", "on"], ["pause", "resume"]] as const) {
      expect(await a.call("scope", { mode })).toMatchObject({ set: true, scope: folder, stance: "off" });
      const refused = await a.call("wake");
      expect(refused["reason"]).toBe("scope-off");
      expect(String(refused["detail"])).toContain(`mode \`${back}\``);
      expect(String(refused["detail"])).not.toMatch(OTHER_APPS);
      expect(await a.call("scope", { mode: back })).toMatchObject({ set: true, scope: folder, stance: "on" });
      expect((await a.wake()).scope).toBe(folder);
    }
  }, 60_000);

  test("memory off everywhere but one folder: another folder turns itself on alone, and nothing says to turn on all", async () => {
    const [kept, folder] = [on.folder("kept"), on.folder("books")];
    set(kept, "on", set("/", "off"));
    const a = await on.open(VSCODE, { cwd: folder });
    const detail = String((await a.call("wake"))["detail"]);
    expect(detail).toContain("for this folder alone");
    expect(detail).not.toContain("counterparts scope");
    expect(await a.call("scope", { mode: "on" })).toMatchObject({ set: true, scope: folder });
    const after = JSON.parse(readFileSync(on.scopes, "utf8")) as { scopes: Record<string, { mode: string }> };
    expect([after.scopes["/"]?.mode, after.scopes[kept]?.mode, after.scopes[folder]?.mode]).toEqual(["off", "on", "on"]);
  }, 60_000);

  test("observer set before the app opened: it reads, writes nothing, and cannot open itself", async () => {
    const folder = on.folder("books");
    await (await on.open(VSCODE, { cwd: folder })).quit();
    set(folder, "observer");
    const a = await on.open(VSCODE, { cwd: folder });
    for (const [tool, args] of [["wake", {}], ["remember", { text: "Nothing is written here." }], ["scope", { mode: "on" }]] as const) expect((await a.call(tool, args))["stoodDown"]).toBe(true);
  }, 60_000);

  test("with no project open (the home folder, and `/`): it files there as before, and reaches no setting for every folder", async () => {
    for (const cwd of [on.home, "/"]) {
      writeFileSync(on.scopes, JSON.stringify({ version: 1, scopes: {} }));
      const a = await on.open(VSCODE, { cwd });
      const untouched = readFileSync(on.scopes, "utf8");
      const w = await a.wake();
      expect(w.scope).toBe(cwd);
      expect((await a.call("remember", { session: w.session, text: `Juniper flies kites near ${cwd}.` }))["stored"]).toBe(true);
      for (const mode of ["on", "off", "observer", "pause", "resume"]) expect((await a.call("scope", { mode }))["reason"]).toBe("no-folder");
      expect((await a.call("meet", { session: w.session, step: "where", answer: "this" }))["reason"]).toBe("no-folder");
      expect(readFileSync(on.scopes, "utf8")).toBe(untouched);
      // Off there still holds, and neither the refusal nor a read offers the setting for every folder.
      set(cwd, "off", set("/", "off"));
      for (const mode of ["on", "resume"]) expect((await a.call("scope", { mode }))["reason"]).toBe("no-folder");
      for (const answer of [await a.call("wake"), await a.call("scope")]) {
        expect(answer["setBy"]).toBeUndefined();
        expect(String(answer["detail"])).toContain("open its folder in this app");
        expect(String(answer["detail"])).not.toContain("counterparts scope");
        expect(String(answer["detail"])).not.toContain("back on");
      }
      expect((await a.call("wake"))["reason"]).toBe("scope-off");
    }
  }, 60_000);

  test("the home folder turned off or paused itself (an earlier version allowed it) is turned back on there, and nothing else is", async () => {
    const a = await on.open(VSCODE, { cwd: on.home });
    const other = on.folder("shop");
    for (const [mode, back] of [["off", "on"], ["paused", "resume"]] as const) {
      set(on.home, mode, set(other, "off"));
      for (const answer of [await a.call("wake"), await a.call("scope"), await a.call("scope", { mode: "off" }), await a.call("scope", { mode: "observer" })]) {
        expect(String(answer["detail"])).toContain(`with mode \`${back}\` to turn it back on`);
        expect(String(answer["detail"])).not.toMatch(OTHER_APPS);
      }
      expect(await a.call("scope", { mode: back })).toMatchObject({ set: true, scope: on.home, stance: "on" });
      const after = JSON.parse(readFileSync(on.scopes, "utf8")) as { scopes: Record<string, { mode: string }> };
      expect(Object.entries(after.scopes).map(([k, v]) => [k, v.mode]).sort()).toEqual([[on.home, "on"], [other, "off"]].sort());
      expect((await a.wake()).scope).toBe(on.home);
      // Back on, it is once more a setting no call there changes.
      for (const m of ["on", "off", "pause", "resume"]) expect((await a.call("scope", { mode: m }))["reason"]).toBe("no-folder");
    }
  }, 60_000);
});

test("coverage counts these chats as unmeasured, apart from Claude Desktop's", async () => {
  const s = await app(VSCODE);
  await wake(s);
  expect(listSessions(dir).map(hostOf)).toEqual([LOCAL_APP_HOST]);
  const today = localDate(Date.now(), s.counterpart.store.zone());
  const lines = coverageLines({ store: s.counterpart.store, date: today, today }).join("\n");
  expect(lines).toContain("Other apps (such as VS Code): 1 session that day — unmeasured");
  expect(lines).not.toContain("Claude Desktop");
});
