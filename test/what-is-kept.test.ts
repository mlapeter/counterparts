/**
 * WHAT THE FIRST MEETING SAYS IS KEPT, held to what is on disk (2026-12-26): a
 * privacy statement, said word for word, so each clock in it is measured here
 * through the real tools and the worker's own retention step. Claude Code's
 * search copy is measured in `transcript-search.test.ts`, which has its files.
 * Hermetic (CLAUDE.md): a fresh temp store per test, a clock that is handed in.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { retentionJob } from "../src/adapters/claude-code/bin/runner.js";
import { openServer, serveStdio } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";
import { CODE_TAB_ENTRYPOINT } from "../src/adapters/hosts.js";
import { pruneSessions, recordSession } from "../src/adapters/sessions.js";
import { DESKTOP_RETENTION_LINE, LOCAL_APP_RETENTION_LINE, RETENTION_LINE } from "../src/core/onboarding.js";
import { localDate } from "../src/core/time.js";

const DAY = 86_400_000;
let root: string;
let clock: number;
const open: McpServer[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "cp-kept-")));
  mkdirSync(join(root, "kites"));
  clock = Date.now();
});
afterEach(() => {
  for (const s of open.splice(0)) s.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});

const store = (): string => join(root, "store");
async function app(name: string): Promise<McpServer> {
  const s = openServer({ dir: store(), env: {}, scope: join(root, "kites"), now: () => clock, storeNow: () => clock, manifestVersion: () => null, lifecycle: { spawner: () => ({ pid: 4242 }) } });
  open.push(s);
  const input = (async function* () {
    yield `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", clientInfo: { name, version: "1" } } })}\n`;
  })();
  await serveStdio(s, input, { write: () => undefined });
  return s;
}
const call = async (s: McpServer, tool: string, args: Record<string, unknown> = {}): Promise<Record<string, unknown>> => (await s.call(tool, args)).structuredContent;

/** Everything under `spans/`, where a note's wording is kept beside the memory. */
function apart(): string {
  const at = join(store(), "spans");
  if (!existsSync(at)) return "";
  return (readdirSync(at, { recursive: true }) as string[]).filter((f) => f.endsWith(".jsonl")).map((f) => readFileSync(join(at, f), "utf8")).join("\n");
}
/** The worker's daily step, `days` after the start: the old session records go, then the text that is due. */
function later(s: McpServer, days: number, from: number): void {
  clock = from + days * DAY;
  pruneSessions(store(), clock);
  expect(retentionJob({ counterpart: s.counterpart, date: localDate(clock, "UTC") }).report).not.toBeNull();
}

test("a Claude Desktop chat: only what it sends is held, and each note's own copy goes within 14 days of the last note", async () => {
  const s = await app("claude-ai");
  const session = String((await call(s, "wake"))["session"]);
  const script = String((await call(s, "meet", { session }))["script"]);
  expect(script).toContain(DESKTOP_RETENTION_LINE);
  expect(script).not.toContain(RETENTION_LINE);
  const from = clock;
  expect((await call(s, "remember", { session, text: "Juniper keeps a red paper kite in the hall closet." }))["stored"]).toBe(true);
  await call(s, "recall", { session, mode: "facts", question: "where is the ZQASKED kite" });
  await call(s, "chapter", { session, text: "We talked about ZQCHAPTER string." });
  expect((await call(s, "remember", { session, text: "ZQREFUSED" }))["stored"]).toBe(false);
  expect(apart()).not.toMatch(/ZQASKED|ZQCHAPTER/);
  // Nothing ends a chat there, so the 3 days it used to say never started.
  // Whole days apart, so no two fall on one date: the step runs once a date, and 13.5 with 14.1 shared one from noon UTC on.
  for (const days of [4, 6.9, 13]) {
    later(s, days, from);
    expect(apart()).toContain("red paper kite");
    expect(apart()).toContain("ZQREFUSED");
  }
  later(s, 14.1, from);
  expect(apart()).not.toMatch(/red paper kite|ZQREFUSED/);
  expect(JSON.stringify(await call(s, "recall", { session, mode: "facts", question: "red paper kite" }))).toContain("hall closet");
});

test("another app has the shorter words, with no other app in them; Claude Code its own, and Desktop's Code tab Claude Code's", async () => {
  const vscode = await app("Visual Studio Code");
  const { session } = await call(vscode, "wake");
  const there = String((await call(vscode, "meet", { session }))["script"]);
  expect(there).toContain(`What's kept: "${LOCAL_APP_RETENTION_LINE}"`);
  expect(there).not.toContain("Claude");
  recordSession(store(), { sessionId: "cc-1", scope: join(root, "kites"), phase: "start", at: clock, entrypoint: CODE_TAB_ENTRYPOINT });
  for (const client of ["claude-code", "claude-ai"]) {
    const script = String((await call(await app(client), "meet", { session: "cc-1" }))["script"]);
    expect(script).toContain(`What's kept: "${RETENTION_LINE}"`);
  }
});
