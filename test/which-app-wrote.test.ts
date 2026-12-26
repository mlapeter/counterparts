/** Which app wrote a dream, a reflection or the self page (`mcp/wrote.ts`). Hermetic: a store of its own per test. */
import { afterEach, beforeEach, expect, test } from "bun:test";

import { openServer } from "../src/adapters/mcp/index.js";
import type { ToolResult } from "../src/adapters/mcp/index.js";
import { WROTE_PREFIX, appName, wroteLog } from "../src/adapters/mcp/wrote.js";
import type { Wrote } from "../src/adapters/mcp/wrote.js";
import { recordSession } from "../src/adapters/sessions.js";
import { Store } from "../src/core/store/index.js";
import { Machine } from "./fixtures/app-door.js";
import type { App } from "./fixtures/app-door.js";

let on: Machine;
beforeEach(() => {
  on = new Machine();
});
afterEach(() => on.away());

function inStore<T>(f: (s: Store) => T): T {
  const s = Store.open({ dir: on.store });
  try {
    return f(s);
  } finally {
    s.close();
  }
}
const log = (): Wrote[] => inStore(wroteLog);
const short = (w: Wrote): unknown[] => [w.what, w.app, w.host, w.session];
const PAGE = "## Core\n\nI keep notes about kites.";

function owesANight(): void {
  inStore((s) => {
    for (let d = 10; d <= 20; d += 1) s.advanceClock(`2026-09-${String(d)}`);
    const day = s.livedDay();
    for (const body of ["Juniper flies kites on the long beach.", "The red kite lost its tail in spring.", "Kite paper is kept flat under the atlas."]) {
      s.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.5, emotional: 0, predictive: 0.5 }, physics: { birthDay: day, lastUsedDay: day } });
    }
  });
}

test("a night and a page written from an app name it, over real stdio; nothing else a call does leaves a row", async () => {
  owesANight();
  const app = await on.open("Visual Studio Code");
  const { session } = await app.wake();
  await app.call("remember", { session, text: "Juniper wants a box kite next." });
  await app.call("chapter", { session, title: "Kites", text: "We measured the tail." });
  expect(log()).toEqual([]);
  const dream = String((await app.call("dream", { phase: "begin", session }))["dream"]);
  // Taken up again, once it has changed something.
  const ids = inStore((s) => s.list({ kind: "fact" })).slice(0, 2);
  await app.call("dream", { phase: "propose", session, dream, changes: [{ action: "link", a: ids[0], b: ids[1] }] });
  expect(await app.call("dream", { phase: "begin", session })).toMatchObject({ dream, resumed: true });
  await app.call("dream", { phase: "journal", session, dream, title: "The beach", text: "I dreamed of the long beach." });
  const reflection = String((await app.call("reflect", { phase: "begin", session, dream }))["reflection"]);
  expect((await app.call("self_page", { session, body: PAGE }))["stored"]).toBe(true);
  expect((await app.call("self_page", { session, body: "" }))["stored"]).not.toBe(true);
  const rows = log();
  const who = { app: "Visual Studio Code", host: "local-app", session };
  expect(rows).toMatchObject([
    { what: "dream", ref: dream, ...who },
    { what: "dream", ref: dream, resumed: true, ...who },
    { what: "reflection", ref: reflection, ...who },
    { what: "page", version: 0, ...who },
  ]);
  // Names, ids and numbers: no words of a memory, the page or the dream. And in no list or count of events.
  expect(JSON.stringify(rows)).not.toMatch(/kite|beach|Juniper/i);
  inStore((s) => expect(s.eventNames().filter((n) => n.startsWith(WROTE_PREFIX))).toEqual([]));
}, 60_000);

test("every local app is named: Claude Code and its session, Claude Desktop, Cursor, and one that gives no name", async () => {
  recordSession(on.store, { sessionId: "cc-1", scope: on.folder("project"), phase: "start" });
  const write = async (a: App, session?: string): Promise<void> => {
    const page = await a.call("self_page", {});
    expect((await a.call("self_page", { body: PAGE, ...(session === undefined ? {} : { session }), ...(typeof page["version"] === "number" && page["version"] >= 0 ? { ifVersion: page["version"] } : {}) }))["stored"]).toBe(true);
  };
  const code = await on.open("claude-code");
  await code.call("chapter", { session: "cc-1", title: "Kites", text: "We measured the tail." });
  await write(code);
  const desktop = await on.open("claude-ai");
  const { session } = await desktop.wake();
  await write(desktop, session);
  await write(await on.open("cursor-vscode"));
  // Codex may read the page, never write it: no row.
  expect((await (await on.open("codex-mcp-client", { args: ["--host", "codex"] })).call("self_page", { body: PAGE }))["stored"]).not.toBe(true);
  await write(await on.open(undefined));
  expect(log().map(short)).toEqual([
    ["page", "claude-code", "claude-code", "cc-1"],
    ["page", "claude-ai", "claude-desktop", session],
    ["page", "cursor-vscode", "claude-code", null],
    ["page", null, "claude-code", null],
  ]);
}, 60_000);

test("the hosted door names the AI each call came from, never whoever connected last", async () => {
  const s = openServer({ dir: on.store, host: "claude-ai", env: {}, lifecycle: { spawner: () => ({ pid: 4242 }) } });
  try {
    const hello = (name: string): Promise<unknown> => s.handle({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name, version: "1" } } }, { client: name });
    const page = (body: string, context: Parameters<typeof s.handle>[1]): Promise<unknown> => s.handle({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "self_page", arguments: { body } } }, context);
    await hello("claude-ai");
    await hello("openai-mcp");
    await page(PAGE, { client: "claude-ai" });
    await page(`${PAGE} And tails.`, { client: "openai-mcp" });
    await page(`${PAGE} And string.`, { client: null, unknownConnection: true });
    expect(wroteLog(s.counterpart.store).map((w) => w.app)).toEqual(["claude-ai", "openai-mcp", null]);
  } finally {
    s.counterpart.close();
  }
});

test("a store that can't keep the row keeps the write", async () => {
  const s = openServer({ dir: on.store, env: {} });
  try {
    const store = s.counterpart.store;
    const set = store.setMeta.bind(store);
    store.setMeta = (key, value) => {
      if (key.startsWith(WROTE_PREFIX)) throw new Error("full");
      set(key, value);
    };
    const r: ToolResult = await s.call("self_page", { body: PAGE });
    expect(r.structuredContent["stored"]).toBe(true);
    expect(wroteLog(store)).toEqual([]);
  } finally {
    s.counterpart.close();
  }
});

test("an app's name is cleaned and cut short", () => {
  expect(appName("Visual Studio Code")).toBe("Visual Studio Code");
  expect(appName("  odd\n<b>app</b>\u0000\u202e  \"x\" ")).toBe("odd b app /b x");
  expect(appName("é".repeat(200))).toBe("é".repeat(60));
  for (const none of [null, undefined, "", " \n\t"]) expect(appName(none)).toBeNull();
});
