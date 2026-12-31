/**
 * THE HOOK WAKE FOLLOWS A PLACE'S SETTING (2026-12-22): on, paused, off, resumed, and a setting that won't read, as the
 * `wake` tool does. Through the plugin's own script (`wake.sh`, run as its hook) and the door over HTTP, against a real
 * `createApp` in a temp dir; the setting is changed as a chat changes it, by the `scope` tool on `/mcp`. Invented words.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { CLOUD_PLUGIN_DIR } from "../src/cloud-plugin.js";
import { HOOKS_ACK_PATH, HOOKS_VERSION, HOOKS_WAKE_PATH, WAKE_ID_HEADER } from "../src/hooks-door.js";
import { WAKE_CATCH_UP_MAX_MEMORIES } from "../../src/core/self/behind.js";
import { REFRESH_MARKER, tenantDir, workerPool } from "../src/tenants.js";
import type { WorkerPool } from "../src/tenants.js";
import { eventLine, storeTag } from "../src/main.js";
import { rpc, tempRoot } from "./helpers.js";
import { bearer, connect, rig } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const FACT = "Their daughter Priya is learning the cello.";
let tmp: { root: string; remove: () => void };
let r: Rig;
let key: string;
let storeId: string;
let tool: (name: string, args?: Record<string, unknown>) => Promise<{ text: string; out: Record<string, unknown> }>;

/** The app's worker pool, with the real worker, and how many children it has started. */
let started: number;
let pool: WorkerPool;
/** What the app told its log. */
let events: { name: string; store: string; detail?: string | undefined }[];

const idle = (): boolean => pool.running().length === 0 && pool.pending().length === 0;
async function until(what: string, ok: () => boolean): Promise<void> {
  for (const end = Date.now() + 20_000; !ok(); await new Promise((res) => setTimeout(res, 25))) assert.ok(Date.now() < end, `not in time: ${what}`);
}

beforeEach(async () => {
  tmp = tempRoot("hook-place");
  started = 0;
  events = [];
  pool = workerPool({
    max: 2,
    run: (plan, env) => {
      const child = spawn(plan.command, [...plan.args], { stdio: "ignore", env, timeout: plan.timeoutMs });
      started += 1;
      return child;
    },
  });
  r = await rig(tmp.root, { hooksDoor: true, spawner: pool, onEvent: (name, store, detail) => void events.push({ name, store, detail }) });
  const c = await connect(r, { email: "place@example.com", invite: r.app.accounts.createInvite().code });
  const personId = r.app.accounts.sessionPerson(c.browser.jar.get("cp_session|/")!.v)!;
  storeId = r.app.accounts.person(personId)!.storeId!;
  const made = r.app.accounts.hooksKeys.issue(personId, "test");
  assert.ok(made.ok);
  key = made.key;
  tool = async (name, args = {}) => {
    const a = await rpc(`${r.origin}/mcp`, "tools/call", { name, arguments: args }, bearer(c.access));
    const result = a.body["result"] as { content: { text: string }[]; structuredContent: Record<string, unknown> };
    return { text: result.content.map((x) => x.text).join("\n"), out: result.structuredContent };
  };
  // A memory in the briefing, published as the store's worker publishes it.
  const session = (await tool("wake")).out["session"];
  assert.equal((await tool("remember", { session, text: FACT, about: "owner" })).out["stored"], true);
  await r.app.tenants.withTenant(storeId, {}, async (_t, s) => {
    s.counterpart.rebrief({ budgetBytes: 9_000, at: s.counterpart.store.today() });
  });
});
afterEach(async () => {
  // No child outlives its test: a later one counts its own.
  await until("the workers", idle);
  await r.close().catch(() => undefined);
  tmp.remove();
});

/** The plugin's hook, as Claude Code runs it in a cloud session. */
function hook(mode: "prompt" | "stop", session: string): Promise<string> {
  const home = join(tmp.root, "home");
  mkdirSync(home, { recursive: true });
  return new Promise((done, fail) => {
    const child = spawn("sh", [join(CLOUD_PLUGIN_DIR, "scripts", "wake.sh"), mode], {
      env: { PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: home, TMPDIR: home, CLAUDE_PLUGIN_ROOT: CLOUD_PLUGIN_DIR, CLAUDE_CODE_REMOTE: "true", COUNTERPARTS_HOOKS_URL: r.origin, COUNTERPARTS_HOOKS_KEY: key },
      stdio: ["pipe", "pipe", "inherit"],
    });
    let out = "";
    child.stdout.on("data", (b: Buffer) => (out += b.toString("utf8")));
    child.on("error", fail);
    child.on("close", () => done(out));
    child.stdin.end(JSON.stringify({ session_id: session, prompt: "Morning! What's on today?" }));
  });
}
const contextOf = (out: string): string => (JSON.parse(out) as { hookSpecificOutput: { additionalContext: string } }).hookSpecificOutput.additionalContext;
const post = (path: string, body: Record<string, unknown>): Promise<Response> => fetch(`${r.origin}${path}`, { method: "POST", headers: { "content-type": "application/json", ...bearer(key) }, body: JSON.stringify({ v: HOOKS_VERSION, ...body }) });
const doorWake = (event = "UserPromptSubmit"): Promise<Response> => post(HOOKS_WAKE_PATH, { event, budgetMs: 5000 });
const count = (name: string): Promise<number> => r.app.tenants.withTenant(storeId, {}, async (_t, s) => s.events(name).length);

test("a nearly full hook wake: ordinary memories filled into \"Might be relevant\" don't cost it where the folder stands", async () => {
  const words = "with a good many plain words after it so that the line is long and says rather more than it has to";
  const session = (await tool("wake")).out["session"];
  await until("the first worker", idle);
  await r.app.tenants.withTenant(storeId, {}, async (_t, s) => {
    const store = s.counterpart.store;
    const day = store.livedDay();
    const put = (body: string, claimed: number, more: Record<string, unknown> = {}): string =>
      store.put({ type: "memory", kind: "fact", body, about: "owner", salience: { novelty: null, relevance: 0, emotional: 0, predictive: 0, claimed }, physics: { birthDay: day, lastUsedDay: day }, ...more });
    for (let i = 0; i < 8; i += 1) put(`Plain thing ${String(i)} ${words}, ${words}.`, 0.3);
    for (let i = 0; i < 8; i += 1) put(`Open thing ${String(i)} ${words}.`, 0.6, { meta: { unresolved: true } });
    for (let i = 0; i < 2; i += 1) put(`Due thing ${String(i)} ${words}.`, 0.6, { eventDate: store.today() });
    for (let i = 0; i < 14; i += 1) put(`I am steady about ${String(i)}, ${words}, ${words}, ${words}.`, 0.9, { kind: "self", band: "identity", about: "me", physics: { birthDay: day, lastUsedDay: day, promotedIdentity: true } });
  });
  const handoff = Array.from({ length: 6 }, (_, i) => `Step ${String(i)} is to plane it ${words}, ${words}.`).join("\n");
  await tool("session_end", { session, chapter: `We planed the board ${words}.`, title: "The board day", handoff });
  await until("its worker", idle);
  await r.app.tenants.withTenant(storeId, {}, async (_t, s) => {
    s.counterpart.rebrief({ budgetBytes: 9_000, at: s.counterpart.store.today() });
  });
  const text = contextOf(await (await doorWake("SessionStart")).text());
  await until("the wake's worker", idle);
  assert.ok(text.includes("Where this folder stands") && text.includes("Step 0"), text);
  assert.ok(text.includes("Plain thing"), "some are still filled in");
});

describe("the hook wake follows a place's setting", () => {
  for (const [set, back, says] of [["pause", "resume", "paused for claude.ai"], ["off", "on", "off for claude.ai"]] as const) {
    test(`${set}: one line that says so, as the wake tool answers; ${back}: the briefing at once`, async () => {
      assert.ok(contextOf(await hook("prompt", "before")).includes(FACT), "on: the briefing arrives");
      const wakes = await count("mcp.wake");
      assert.equal((await tool("scope", { mode: set })).out["ok"] ?? true, true);

      const text = contextOf(await hook("prompt", "during"));
      assert.ok(text.includes(says), text);
      assert.equal(text, (await tool("wake")).text, "the tool's own words");
      for (const event of ["UserPromptSubmit", "SessionStart"]) {
        const res = await doorWake(event);
        assert.equal(res.status, 200);
        assert.equal(res.headers.get(WAKE_ID_HEADER), null);
        assert.equal(contextOf(await res.text()), text);
      }
      assert.equal(await hook("stop", "during"), "");
      assert.equal(await count("mcp.wake"), wakes, "no wake was composed");
      assert.equal(await count("mcp.wake.committed"), 0);

      await tool("scope", { mode: back });
      assert.ok(contextOf(await hook("prompt", "after")).includes(FACT));
      await hook("stop", "after");
      assert.equal(await count("mcp.wake.committed"), 1);
    });
  }

  test("paused between a wake and its acknowledgement: nothing is marked", async () => {
    const id = (await doorWake()).headers.get(WAKE_ID_HEADER);
    assert.match(id ?? "", /^[0-9a-f]{32}$/);
    await tool("scope", { mode: "pause" });
    assert.deepEqual(await (await post(HOOKS_ACK_PATH, { wake: id })).json(), { v: HOOKS_VERSION, committed: false });
    assert.equal(await count("mcp.wake.committed"), 0);
  });

  test("a setting that won't read, whole or in part: no briefing, one line; readable again: the briefing", async () => {
    const file = join(tenantDir(r.app.tenants.root, storeId), "scopes.json");
    for (const bad of ["{ not json", JSON.stringify({ version: 1, scopes: { "claude-ai:": { mode: "sideways" } } })]) {
      writeFileSync(file, bad);
      const res = await doorWake();
      const text = contextOf(await res.text());
      assert.ok(text.includes("setting couldn't be read") && !text.includes(FACT), text);
      assert.equal(res.headers.get(WAKE_ID_HEADER), null);
    }
    writeFileSync(file, JSON.stringify({ version: 1, scopes: {} }));
    assert.ok(contextOf(await (await doorWake()).text()).includes(FACT));
    // Logged once for both bad wakes, by the store's tag; read well since, so a new trouble is said again.
    const said = (): typeof events => events.filter((e) => e.name === "hooks.setting-unreadable");
    assert.deepEqual(said(), [{ name: "hooks.setting-unreadable", store: storeTag(storeId), detail: undefined }]);
    writeFileSync(file, "{ not json");
    await doorWake();
    assert.equal(said().length, 2);
    const line = eventLine("hooks.setting-unreadable", storeTag(storeId));
    assert.match(line, /^\[hosted\] error hooks\.setting-unreadable storeTag=[0-9a-f]+: /);
    assert.ok(!line.includes(storeId) && !line.includes("not json"));
  });

  test("the scope tool on a setting it can't read or save: says so, with no path of the server's and no console command", async () => {
    const dir = tenantDir(r.app.tenants.root, storeId);
    const file = join(dir, "scopes.json");
    const plain = (a: { text: string; out: Record<string, unknown> }): void => {
      const all = `${a.text}\n${JSON.stringify(a.out)}`;
      assert.ok(!all.includes(tmp.root) && !all.includes("scopes.json") && !all.includes(storeId) && !all.includes("counterparts scope"), all);
    };
    for (const [bad, reason] of [["{ not json", "registry-unreadable"], [JSON.stringify({ version: 1, scopes: { "claude-ai:": { mode: "sideways" } } }), "registry-partly-unreadable"]] as const) {
      writeFileSync(file, bad);
      const set = await tool("scope", { mode: "on" });
      assert.equal(set.out["reason"], reason, set.text);
      plain(set);
      plain(await tool("scope"));
      // The night's tools are held then, in the same words.
      for (const [name, phase] of bad === "{ not json" ? ([["dream", "launch"], ["reflect", "begin"]] as const) : []) {
        const held = await tool(name, { phase });
        assert.equal(held.out["reason"], "folder-setting-unreadable", held.text);
        assert.equal(held.out["detail"], set.out["detail"]);
        plain(held);
      }
    }
    writeFileSync(file, JSON.stringify({ version: 1, scopes: {} }));
    // A folder it can't write in (not when the tests run as root, who can).
    if (process.getuid?.() !== 0) {
      chmodSync(dir, 0o500);
      try {
        const set = await tool("scope", { mode: "on" });
        assert.equal(set.out["reason"], "registry-unwritable", set.text);
        plain(set);
      } finally {
        chmodSync(dir, 0o700);
      }
    }
    assert.equal((await tool("scope", { mode: "on" })).out["set"], true);
  });

  test("a store over the wake's own limit, paused with a save still to be refreshed: no worker while paused; resumed, the next chat's hook wake has the save", async () => {
    // A quiet of a second, not a minute.
    const queue = r.app.tenants as unknown as { refreshes: { opts: { quietMs?: number } } };
    queue.refreshes.opts = { ...queue.refreshes.opts, quietMs: 1_000 };
    const marker = join(tenantDir(r.app.tenants.root, storeId), REFRESH_MARKER);
    await r.app.tenants.withTenant(storeId, {}, async (_t, s) => {
      const store = s.counterpart.store;
      const day = store.livedDay();
      for (let i = 0; i <= WAKE_CATCH_UP_MAX_MEMORIES; i += 1) store.put({ type: "memory", kind: "fact", body: `Garden note ${String(i)}: the beans by fence post ${String(i)} need string.`, salience: { relevance: 0.1, emotional: 0, predictive: 0.1 }, physics: { birthDay: day, lastUsedDay: day } });
    });
    const SAVE = "They wonder whether to hire a second baker before spring.";
    const session = (await tool("wake")).out["session"];
    await until("the first workers", idle);
    assert.equal((await tool("remember", { session, text: SAVE, unresolved: true })).out["stored"], true);
    const rendered = await count("mcp.wake.caught-up");
    await tool("scope", { mode: "pause" });
    const [before, waiting] = [started, existsSync(marker)];
    assert.equal(waiting, true, "a refresh is still to come");

    const during = contextOf(await hook("prompt", "during"));
    assert.ok(during.includes("paused for claude.ai") && !during.includes("second baker") && !during.includes("cello"), during);
    await new Promise((res) => setTimeout(res, 2_000));
    assert.equal(started, before, "no worker while paused");
    assert.equal(existsSync(marker), true);

    await tool("scope", { mode: "resume" });
    await until("the refresh", () => !existsSync(marker) && idle());
    assert.equal(started, before + 1);
    const next = contextOf(await hook("prompt", "after"));
    assert.ok(next.includes(SAVE), next);
    assert.equal(await count("mcp.wake.caught-up"), rendered, "from the worker, not a render of the wake's own");
  });
});
