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
import { join } from "node:path";

import { MEET_LINE_OPEN, ONBOARDING_MEET_KEY, ONBOARDING_OFFERED_KEY, ONBOARDING_SERVER_MADE_KEY, lastOffer, meetState, serverMade } from "../src/core/onboarding.js";
import { BOOTSTRAP } from "../src/core/self/index.js";
import { Store } from "../src/core/store/index.js";
import { toldSet } from "../src/core/told.js";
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

test("two servers starting together on a new store: one offer between them, one set of starter memories", async () => {
  const pair = [on.spawn(), on.spawn()];
  await Promise.all(pair.map((a, i) => a.hello(i === 0 ? VSCODE : "vscode-agent-host")));
  const texts = (await Promise.all(pair.map((a) => a.wake()))).map((w) => w.text);
  expect(texts.filter((t) => t.includes(MEET_LINE_OPEN)).length).toBe(1);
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
