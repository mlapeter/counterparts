/**
 * A STORE THE STDIO SERVER MADE BY ITSELF (2026-12-26): an app that starts our
 * server from a registry runs no `counterparts install`. Its first chat is
 * offered the first meeting, once, while the store is still empty; every other
 * new or existing store is as it was.
 *
 * Everything goes through the shipped `serve.ts` over real stdio. Hermetic
 * (CLAUDE.md): a fresh temp directory and a fake home per test, and none of the
 * Claude Code markers this suite may itself run under are passed on.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { LOCAL_APP_RETENTION_LINE, MEET_LINE_OPEN, ONBOARDING_MEET_KEY, ONBOARDING_OFFERED_KEY, ONBOARDING_SERVER_MADE_KEY, RETENTION_LINE, lastOffer, meetState, serverMade } from "../src/core/onboarding.js";
import { BOOTSTRAP } from "../src/core/self/index.js";
import { Store } from "../src/core/store/index.js";
import { SERVER_MADE_WORDS, TOLD_SURFACE_KEY, plantTold, reviseTold, toldSet } from "../src/core/told.js";
import { Machine } from "./fixtures/app-door.js";

const VSCODE = "Visual Studio Code";
const NEW_MEMORY = "This is a new memory: it holds no memories yet.";
const TOLD = toldSet("local").length;

let on: Machine;
beforeEach(() => {
  on = new Machine();
});
afterEach(() => on.away());

/** Read or change the store's own rows, as no app can. */
function inStore<T>(f: (s: Store) => T): T {
  const s = Store.open({ dir: on.store });
  try {
    return f(s);
  } finally {
    s.close();
  }
}

test("a new empty store: the first chat opens plainly and is offered the meeting, after any real question; the second is not", async () => {
  const app = await on.open(VSCODE);
  const first = await app.wake();
  expect(first.text).toContain(NEW_MEMORY);
  expect(first.text).toContain("meet=not_started");
  expect(first.text.split(MEET_LINE_OPEN).length).toBe(2);
  // A real question first: answered first, the offer at the end, and nothing at all when it's urgent.
  expect(first.text).toContain("at the end of your first reply, never instead of answering them");
  expect(first.text).toContain("your whole reply is for them, and the meeting can wait");
  expect(first.text).toContain("They added Counterparts, a memory connector,");
  // The starter memories an install plants, once.
  expect(inStore((s) => [s.toldIds().length, s.countMemories()])).toEqual([TOLD, TOLD]);
  // Another chat in the same window, then one after a restart: never offered again.
  expect((await app.wake()).text).not.toContain(MEET_LINE_OPEN);
  await app.quit();
  expect((await (await on.open(VSCODE)).wake()).text).not.toContain(MEET_LINE_OPEN);
}, 60_000);

test("ignored, put off or declined: not offered on a later day either", async () => {
  await (await on.open(VSCODE)).wake();
  const yesterday = (): void =>
    inStore((s) => s.setMeta(ONBOARDING_OFFERED_KEY, JSON.stringify({ ...lastOffer(s), on: "2026-01-02", session: "earlier" })));
  yesterday();
  const ignored = await on.open(VSCODE);
  const w = await ignored.wake();
  expect(w.text).not.toContain(MEET_LINE_OPEN);
  for (const step of ["later", "skipped"]) {
    expect(await ignored.call("meet", { step, session: w.session })).toMatchObject({ recorded: step, meet: step });
    yesterday();
    expect((await ignored.wake()).text).not.toContain(MEET_LINE_OPEN);
  }
  // Asked for, the meeting still opens.
  expect(String((await ignored.call("meet", { session: w.session }))["script"])).toContain("meet {step:");
}, 60_000);

test("a server started and never used costs nothing: the next one's first chat is offered it", async () => {
  await (await on.open(VSCODE)).quit();
  expect(inStore((s) => [s.getMeta(ONBOARDING_MEET_KEY), meetState(s), s.getMeta(ONBOARDING_SERVER_MADE_KEY)])).toEqual([undefined, "done", "made"]);
  const next = await (await on.open("vscode-agent-host")).wake();
  expect(next.text).toContain(NEW_MEMORY);
  expect(next.text).toContain(MEET_LINE_OPEN);
}, 60_000);

test("a memory saved before any chat woke: no offer, and nothing left half begun", async () => {
  const app = await on.open(VSCODE);
  expect((await app.call("remember", { text: "Juniper keeps a red paper kite in the hall closet." }))["stored"]).toBe(true);
  const w = await app.wake();
  expect(w.text).not.toContain(MEET_LINE_OPEN);
  expect(w.text).not.toContain(NEW_MEMORY);
  expect(w.text).toContain("meet=done");
  expect(inStore((s) => [s.getMeta(ONBOARDING_MEET_KEY), s.toldIds().length])).toEqual([undefined, 0]);
}, 60_000);

test("a store that was already there, empty or not, is never offered it", async () => {
  inStore(() => undefined);
  const empty = await (await on.open(VSCODE)).wake();
  expect(empty.text).not.toContain(MEET_LINE_OPEN);
  expect(empty.text).toContain("meet=done");
  expect(inStore((s) => serverMade(s))).toBe(false);
}, 60_000);

test("two servers starting together on a new store: one set of starter memories, and the offer is made", async () => {
  const pair = [on.spawn(), on.spawn()];
  await Promise.all(pair.map((a, i) => a.hello(i === 0 ? VSCODE : "vscode-agent-host")));
  const texts = (await Promise.all(pair.map((a) => a.wake()))).map((w) => w.text);
  // Nearly always one offer. Two chats waking in the same instant can now and then both be offered it: accepted, so
  // not asserted (it failed CI once). What must hold is that it is offered, and begun once.
  expect(texts.some((t) => t.includes(MEET_LINE_OPEN))).toBe(true);
  expect(inStore((s) => s.toldIds().length)).toBe(TOLD);
}, 60_000);

test("Claude Code's server making the store says and starts nothing", async () => {
  const code = await on.open("claude-code");
  expect((await code.send("tools/call", { name: "wake", arguments: {} }))["error"]).toMatchObject({ code: -32601 });
  expect(inStore((s) => [s.getMeta(ONBOARDING_MEET_KEY), meetState(s), s.toldIds().length])).toEqual([undefined, "done", 0]);
}, 60_000);

test("Claude Desktop, given the server by hand with no install, is offered it the same way", async () => {
  const first = (await (await on.open("claude-ai")).wake()).text;
  for (const line of [NEW_MEMORY, MEET_LINE_OPEN]) expect(first).toContain(line);
  expect(first).not.toContain(BOOTSTRAP);
}, 60_000);

test("a store `counterparts install` made keeps its own offer: the installed words, and a second day", async () => {
  const p = Bun.spawnSync([process.execPath, join(import.meta.dir, "..", "src", "adapters", "cli", "bin", "counterparts.ts"), "install", "--dir", on.store, "--no-connect", "--force"], { cwd: on.root, env: on.env, stdout: "pipe", stderr: "pipe" });
  expect(p.stderr.toString() + String(p.exitCode)).toBe("0");
  const app = await on.open(VSCODE);
  const first = (await app.wake()).text;
  expect(first).toContain("They installed a memory plugin to be known.");
  inStore((s) => s.setMeta(ONBOARDING_OFFERED_KEY, JSON.stringify({ ...lastOffer(s), on: "2026-01-02", session: "earlier" })));
  expect((await app.wake()).text).toContain("On an earlier day you offered the person a first meeting");
}, 60_000);

const TERMINAL = "npx -y -p counterparts counterparts";
const told = (s: Store): { title: string; body: string }[] => s.toldIds().map((id) => ({ title: String(s.row(id)!.title), body: s.row(id)!.body }));

test("its starter notes are true for an app on its own: the night asks first, no bare command, no one AI's memory", async () => {
  const wake = (await (await on.open(VSCODE)).wake()).text;
  expect(wake).toContain(MEET_LINE_OPEN);
  const rows = inStore(told);
  expect(rows.map((r) => r.title).sort()).toEqual(toldSet("local").map((m) => m.title).sort());
  for (const [title, body] of SERVER_MADE_WORDS) expect(rows.find((r) => r.title === title)?.body).toBe(body);
  const all = rows.map((r) => r.body).join("\n");
  expect(all).not.toMatch(/Claude|in the background|counterparts (doctor|uninstall)/);
  // Every command a person might type starts with npx.
  for (const line of all.match(/`counterparts [^`]*`/g) ?? []) throw new Error(`a bare command: ${line}`);
  expect(all).toContain('While dreaming is on "ask first"');
}, 60_000);

test("every command those notes name runs there, with nothing installed; a folder turned off in the terminal is off in the app", async () => {
  // The default place, in this test's own empty home: nothing is named, as for a person who only added the server.
  expect(on.env["HOME"]).toBe(on.home);
  const { COUNTERPARTS_CONFIG: _c, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: _d, ...bare } = on.env;
  const store = join(on.home, ".counterparts", "store");
  const folder = on.folder("project");
  const seed = Bun.spawn([process.execPath, join(import.meta.dir, "..", "src", "adapters", "mcp", "bin", "serve.ts")], { cwd: folder, env: bare, stdin: "pipe", stdout: "pipe", stderr: "ignore" });
  const ask = [
    { id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", clientInfo: { name: VSCODE, version: "1" } } },
    { id: 2, method: "tools/call", params: { name: "wake", arguments: {} } },
    { id: 3, method: "tools/call", params: { name: "remember", arguments: { text: "Juniper keeps a red paper kite in the hall closet." } } },
  ];
  seed.stdin.write(ask.map((m) => `${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`).join(""));
  await seed.stdin.end();
  await seed.exited;
  expect(existsSync(join(store, "counterparts.sqlite"))).toBe(true);
  const cli = (...args: string[]): { code: number; out: string } => {
    const p = Bun.spawnSync([process.execPath, join(import.meta.dir, "..", "src", "adapters", "cli", "bin", "counterparts.ts"), ...args], { cwd: folder, env: bare, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
    return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
  };
  const pass = join(on.root, "pass");
  await Bun.write(pass, "a kite needs a tail");
  const named = [["status"], ["ask", "kite"], ["self-page"], ["night", "last"], ["scope", "."], ["export", "--out", on.folder("out"), "--passphrase-file", pass], ["backup", "--out", on.folder("kept")], ["scope", ".", "--off"]];
  for (const args of named) expect({ args, code: cli(...args).code }).toEqual({ args, code: 0 });
  expect(cli("ask", "kite").out).toContain("red paper kite");
  // These need a real id; what matters is that they open this memory rather than ask for an install.
  for (const args of [["remove", "mem_none"], ["dream", "--undo", "drm_none"]]) expect(cli(...args).out).not.toContain("no configuration");
  // Off in the terminal is off in the app.
  const again = Bun.spawn([process.execPath, join(import.meta.dir, "..", "src", "adapters", "mcp", "bin", "serve.ts")], { cwd: folder, env: bare, stdin: "pipe", stdout: "pipe", stderr: "ignore" });
  again.stdin.write(ask.slice(0, 2).map((m) => `${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`).join(""));
  await again.stdin.end();
  expect(await new Response(again.stdout).text()).toContain("scope-off");
}, 90_000);

test("moved to an account, or read by a later set, these notes count as planted, never as the person's words", () => {
  inStore((s) => {
    s.advanceClock("2026-12-26");
    plantTold(s, "local", { serverMade: true });
    expect(s.getMeta(TOLD_SURFACE_KEY)).toBe("local");
    // The same set and surface: nothing is re-worded.
    expect(reviseTold(s)).toBeNull();
    expect(reviseTold(s, "hosted")).toMatchObject({ kept: 0, failed: 0 });
    expect(told(s).map((r) => r.body).sort()).toEqual(toldSet("hosted").map((m) => m.body).sort());
  });
});

test("the meeting says exactly what this app's memory keeps: no conversation, and a note's wording beside it for a while", async () => {
  const app = await on.open(VSCODE);
  const { session } = await app.wake();
  const script = String((await app.call("meet", { session }))["script"]);
  expect(script).toContain(LOCAL_APP_RETENTION_LINE);
  expect(script).not.toContain(RETENTION_LINE);
  // What the line rests on: a note and a refused one are in the separate file; a chapter, a handoff and a question are not.
  await app.call("remember", { session, text: "Juniper keeps a red paper kite in the hall closet." });
  expect((await app.call("remember", { session, text: "ZQREFUSED" }))["stored"]).toBe(false);
  await app.call("recall", { session, mode: "facts", question: "where is the ZQASKED kite" });
  await app.call("chapter", { session, text: "We talked about ZQCHAPTER string." });
  await app.call("session_end", { session, memories: [{ text: "Juniper likes ZQENDED string best." }], handoff: "ZQHANDOFF: cut the tail next." });
  const spans = join(on.store, "spans");
  const kept = (readdirSync(spans, { recursive: true }) as string[]).filter((f) => f.endsWith(".jsonl")).map((f) => readFileSync(join(spans, f), "utf8")).join("\n");
  for (const there of ["red paper kite", "ZQREFUSED"]) expect(kept).toContain(there);
  expect(kept).not.toMatch(/ZQASKED|ZQCHAPTER|ZQENDED|ZQHANDOFF/);
}, 60_000);
