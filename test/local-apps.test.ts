/**
 * ANY OTHER LOCAL APP (2026-12-26): VS Code and every other stdio MCP client
 * that says a name this build has no host for is a third hookless chat host. It
 * gets `wake`, words that name no app, one place shared with its kind, and it
 * keeps the setting of the folder it was started in. Claude Code, Codex, Cursor
 * and a client with no name see what they always saw.
 *
 * Hermetic (CLAUDE.md): a fresh temp directory per test, a fake home for every
 * process started, no worker spawned in-process. The Claude Code markers this
 * suite may itself run under are never passed on.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { HOST_WORDING, LOCAL_APP_HOST, LOCAL_APP_SCOPE, hostOfClient, neverClaudeCode, upgradeWords } from "../src/adapters/hosts.js";
import { DESKTOP_TOOLS, TOOL_NAMES, openServer, serveStdio, toolDefinitions } from "../src/adapters/mcp/index.js";
import type { McpServer, ToolResult } from "../src/adapters/mcp/index.js";
import { chatWordsFor, localAppDreamLine, settingSaidFor } from "../src/adapters/mcp/server-words.js";
import { LOCAL_APP_TOOLS } from "../src/adapters/mcp/tools.js";
import { setScope, writeScopes } from "../src/adapters/scopes.js";
import type { ScopeMode } from "../src/adapters/scopes.js";
import { hostOf, listSessions, readSession, recordSession } from "../src/adapters/sessions.js";
import { coverageLines } from "../src/adapters/cli/coverage.js";
import { localDate } from "../src/core/time.js";

const VSCODE = "Visual Studio Code";
/** What another app must never be told about. */
const OTHER_APPS = /Claude|Desktop|Code tab|Codex|terminal(?! *\.)|\/mcp|Agent tool|Stop ask/;
const SERVE = join(import.meta.dir, "..", "src", "adapters", "mcp", "bin", "serve.ts");

let root: string;
let dir: string;
let scopesFile: string;
const open: { close(): void }[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-local-apps-")));
  dir = join(root, "store");
  scopesFile = join(root, "scopes.json");
});
afterEach(() => {
  for (const c of open.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(root, { recursive: true, force: true });
});

type Answer = { result?: Record<string, unknown>; error?: { code: number } };

/** An app's server, after its `initialize`; `list` is the tools it was offered. */
async function app(name: string, opts: Parameters<typeof openServer>[0] = {}): Promise<{ s: McpServer; init: Record<string, unknown>; list: { name: string }[] }> {
  const s = openServer({ dir, env: {}, manifestVersion: () => null, lifecycle: { spawner: () => ({ pid: 4242 }) }, ...opts });
  open.push(s.counterpart);
  const out: Answer[] = [];
  const input = (async function* () {
    yield `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", clientInfo: { name, version: "1" } } })}\n`;
    yield `${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" })}\n`;
  })();
  await serveStdio(s, input, { write: (chunk) => void chunk.trim().split("\n").forEach((l) => out.push(JSON.parse(l) as Answer)) });
  return { s, init: out[0]!.result!, list: out[1]!.result!["tools"] as { name: string }[] };
}

const said = (r: ToolResult): Record<string, unknown> => r.structuredContent;
async function wake(s: McpServer): Promise<{ session: string; text: string }> {
  const w = said(await s.call("wake", {}));
  return { session: String(w["session"]), text: String(w["wake"]) };
}

/** The shipped server as an app starts it: its own process, a fake home, real stdio. */
async function door(client: string | undefined, o: { env?: Record<string, string>; args?: string[] } = {}): Promise<{ init: Record<string, unknown>; tools: string[]; wake: Answer }> {
  const at = mkdtempSync(join(root, "door-"));
  mkdirSync(join(at, "home"));
  const config = join(at, "claude-code.json");
  writeFileSync(config, JSON.stringify({ dataDir: join(at, "store") }));
  const p = Bun.spawn([process.execPath, SERVE, "--dir", join(at, "store"), ...(o.args ?? [])], {
    cwd: at,
    env: { PATH: process.env["PATH"] ?? "", HOME: join(at, "home"), COUNTERPARTS_CONFIG: config, COUNTERPARTS_UPDATE_CHECK: "off", COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", ...o.env },
    stdin: "pipe",
    stdout: "pipe",
    stderr: "ignore",
  });
  const lines = [
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, ...(client === undefined ? {} : { clientInfo: { name: client, version: "1" } }) } },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "tools/list" },
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "wake", arguments: {} } },
  ];
  p.stdin.write(lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
  await p.stdin.end();
  const answers = (await new Response(p.stdout).text()).trim().split("\n").map((l) => JSON.parse(l) as Answer);
  await p.exited;
  return { init: answers[0]!.result!, tools: (answers[1]!.result!["tools"] as { name: string }[]).map((t) => t.name), wake: answers[2]! };
}

describe("who is another local app", () => {
  test("any name but Desktop's and the clients that may have hooks of their own; no name is nobody", () => {
    for (const name of [VSCODE, "Visual Studio Code - Insiders", "vscode-agent-host", "zed", "mcp-inspector", "Some App"]) expect(hostOfClient(name)).toBe(LOCAL_APP_HOST);
    for (const name of ["claude-code", "cursor", "cursor-vscode", "Cursor", "codex-mcp-client", "", "  ", undefined]) expect(hostOfClient(name)).toBeNull();
    for (const name of [VSCODE, "Visual Studio Code - Insiders", "vscode-agent-host"]) expect(neverClaudeCode(name)).toBe(true);
    for (const name of ["claude-code", "some-proxy", undefined]) expect(neverClaudeCode(name)).toBe(false);
  });

  test("through the shipped server's own stdio: who is offered wake, and gets one", async () => {
    const woken = [
      await door(VSCODE),
      await door("vscode-agent-host"),
      await door("some-app"),
      // Opened from a Claude Code terminal: the markers are inherited, and the name wins.
      await door(VSCODE, { env: { CLAUDECODE: "1", CLAUDE_CODE_ENTRYPOINT: "cli" } }),
      await door("vscode-agent-host", { env: { CLAUDECODE: "1" } }),
    ];
    for (const d of woken) {
      expect(d.tools).toEqual([...TOOL_NAMES, "wake"]);
      expect(String(d.init["instructions"])).toContain("call its wake tool first");
      expect((d.wake.result!["structuredContent"] as Record<string, unknown>)["scope"]).toBe(LOCAL_APP_SCOPE);
      expect(JSON.stringify([d.init, d.wake])).not.toMatch(OTHER_APPS);
    }
    const asBefore = [
      await door(undefined),
      await door("claude-code"),
      await door("cursor-vscode"),
      // A proxy Claude Code started: the markers are right about it.
      await door("some-proxy", { env: { CLAUDECODE: "1" } }),
      await door(VSCODE, { args: ["--host", "codex"] }),
    ];
    for (const d of asBefore) {
      expect(d.tools).toEqual([...TOOL_NAMES]);
      expect(d.wake.error?.code).toBe(-32601);
    }
  }, 60_000);
});

describe("the words", () => {
  test("no tool, instruction, refusal or setting names another app", () => {
    expect(LOCAL_APP_TOOLS.map((t) => t.name)).toEqual(DESKTOP_TOOLS.map((t) => t.name));
    expect(JSON.stringify(toolDefinitions(LOCAL_APP_HOST))).not.toMatch(OTHER_APPS);
    const at = { here: LOCAL_APP_SCOPE, inherited: null, entryCommand: (f: string) => f, hereCommand: (f: string) => f };
    const w = HOST_WORDING[LOCAL_APP_HOST]!;
    const chat = chatWordsFor(LOCAL_APP_HOST);
    const all = [w.reconnect, w.reconnectFirst, w.scopeOff, w.scopeOn, w.scopeReadSet, w.scopeReadUnset, w.offRefusal(at), w.pausedRefusal(at), w.offRefusal({ ...at, inherited: "~/x" }), w.pausedRefusal({ ...at, inherited: "~/x" }), chat.instructions, chat.noSession, chat.bindNote("s"), chat.placeWords, ...Object.values(settingSaidFor(LOCAL_APP_HOST)), ...[null, "drm_1"].map((reflects) => localAppDreamLine({ session: "s", reflects, who: "Juniper" }))];
    for (const line of all) expect(line).not.toMatch(OTHER_APPS);
    expect(JSON.stringify(upgradeWords(new Set([LOCAL_APP_HOST])))).not.toMatch(OTHER_APPS);
  });

  test("nor does what the tools answer: the meeting, a launch, an update waiting, a stale id", async () => {
    const { s } = await app(VSCODE, { manifestVersion: () => "99.0.0" });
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
    // The meeting's one "in a terminal" is a command the person types (how to remove Counterparts).
    const meeting = JSON.stringify(said(await s.call("meet", { session: w.session }))).replaceAll("run counterparts uninstall in a terminal", "");
    expect(meeting).toContain("own question dialog when it has one; otherwise");
    expect(meeting).not.toMatch(OTHER_APPS);
  });
});

describe("two apps, or an app and Claude Code, on one store", () => {
  test("a call that names no session is filed under a chat its own app woke, never the other's; a named one goes where it says", async () => {
    const a = (await app(VSCODE)).s;
    const b = (await app("some-app")).s;
    const inA = await wake(a);
    // B has woken nothing: A's session is live and the newest, and is not B's to guess.
    expect(said(await b.call("chapter", { text: "A line from B." }))["reason"]).toBe("session-required");
    const inB = await wake(b);
    expect(said(await a.call("remember", { text: "A paper kite needs a tail of about six feet." }))["boundTo"]).toBe(inA.session);
    expect(said(await b.call("remember", { text: "Linen thread holds better than cotton on a kite." }))["boundTo"]).toBe(inB.session);
    expect(said(await a.call("chapter", { session: inA.session, text: "We talked about kites." }))["stored"]).toBe(true);
    expect(readSession(dir, inA.session)).toMatchObject({ host: LOCAL_APP_HOST, scope: LOCAL_APP_SCOPE });
  });

  test("a restarted server still takes the id its chat was given", async () => {
    const before = await wake((await app(VSCODE)).s);
    const after = (await app(VSCODE)).s;
    expect(said(await after.call("chapter", { text: "No id." }))["reason"]).toBe("session-required");
    expect(said(await after.call("chapter", { session: before.session, text: "We went on about kites after the restart." }))["stored"]).toBe(true);
  });

  test("an app cannot speak as a Claude Code session, nor Claude Code as an app's chat", async () => {
    const project = join(root, "proj");
    mkdirSync(project);
    recordSession(dir, { sessionId: "cc-1", scope: project, phase: "start", entrypoint: "claude-desktop" });
    const { s } = await app(VSCODE);
    const { session } = await wake(s);
    expect(said(await s.call("chapter", { session: "cc-1", text: "Not mine." }))["reason"]).toBe("session-unknown");
    const code = (await app("claude-code", { scope: project })).s;
    expect(said(await code.call("chapter", { session, text: "Not mine either." }))["reason"]).toBe("scope-mismatch");
    expect(said(await code.call("chapter", { session: "cc-1", text: "A stretch of work on the kite shop." }))["stored"]).toBe(true);
  });

  test("the night: the day's question goes to one chat in one app, in words for it; on auto nobody is asked; one run at a time", async () => {
    const at = new Date("2026-09-26T12:00:00").getTime();
    const a = (await app(VSCODE, { now: () => at })).s;
    const b = (await app("some-app", { now: () => at })).s;
    const c = a.counterpart;
    for (let d = 10; d <= 20; d += 1) c.store.advanceClock(`2026-09-${String(d)}`);
    const day = c.store.livedDay();
    for (const body of ["Juniper flies kites on the long beach.", "The red kite lost its tail in spring.", "Juniper wants a box kite next.", "Kite paper is kept flat under the atlas."]) {
      c.store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.5, emotional: 0, predictive: 0.5 }, physics: { birthDay: day, lastUsedDay: day } });
    }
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
});

describe("the folder an app is working in keeps its setting", () => {
  const set = (folder: string, mode: ScopeMode): void => writeScopes(scopesFile, setScope(null, folder, mode, { at: new Date().toISOString() }));

  test("off, paused or observer there holds for the app's chats, at once, and the shared place's tool does not undo it", async () => {
    const folder = join(root, "books");
    mkdirSync(folder);
    const started = process.cwd();
    let s: McpServer;
    try {
      process.chdir(folder);
      s = (await app(VSCODE, { scopesFile })).s;
    } finally {
      process.chdir(started);
    }
    expect(s.scope).toBe(LOCAL_APP_SCOPE);
    await wake(s);
    for (const [mode, flag] of [["off", "--on"], ["paused", "--resume"]] as const) {
      set(folder, mode);
      const refused = said(await s.call("wake", {}));
      expect(refused["reason"]).toBe("scope-off");
      expect(String(refused["detail"])).toContain("the folder this app is working in");
      expect(String(refused["detail"])).toContain(flag);
      expect(String(refused["detail"])).not.toMatch(OTHER_APPS);
      expect(said(await s.call("scope", {}))).toMatchObject({ stance: "off", setBy: folder });
      expect(said(await s.call("scope", { mode: "on" }))["reason"]).toBe("folder-setting");
    }
    set(folder, "observer");
    expect(said(await s.call("wake", {}))["stoodDown"]).toBe(true);
    expect(said(await s.call("remember", { text: "Nothing is written here." }))["stoodDown"]).toBe(true);
    // The folder on again; the shared place's own off is the tool's to set and undo.
    set(folder, "on");
    expect(said(await s.call("scope", { mode: "off" }))["set"]).toBe(true);
    expect(said(await s.call("status", {}))["reason"]).toBe("scope-off");
    expect(said(await s.call("scope", { mode: "on" }))["set"]).toBe(true);
    expect(said(await s.call("status", {}))["reason"]).toBeUndefined();
  });
});

test("coverage counts these chats as unmeasured, apart from Claude Desktop's", async () => {
  const { s } = await app(VSCODE);
  await wake(s);
  expect(listSessions(dir).map(hostOf)).toEqual([LOCAL_APP_HOST]);
  const today = localDate(Date.now(), s.counterpart.store.zone());
  const lines = coverageLines({ store: s.counterpart.store, date: today, today }).join("\n");
  expect(lines).toContain("Other apps (such as VS Code): 1 session that day — unmeasured");
  expect(lines).not.toContain("Claude Desktop");
});
