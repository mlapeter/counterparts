/**
 * THE HOOK WAKE FOLLOWS A PLACE'S SETTING (2026-12-22): on, paused, off, resumed, and a setting that won't read, as the
 * `wake` tool does. Through the plugin's own script (`wake.sh`, run as its hook) and the door over HTTP, against a real
 * `createApp` in a temp dir; the setting is changed as a chat changes it, by the `scope` tool on `/mcp`. Invented words.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { CLOUD_PLUGIN_DIR } from "../src/cloud-plugin.js";
import { HOOKS_ACK_PATH, HOOKS_VERSION, HOOKS_WAKE_PATH, WAKE_ID_HEADER } from "../src/hooks-door.js";
import { tenantDir } from "../src/tenants.js";
import { rpc, tempRoot } from "./helpers.js";
import { bearer, connect, rig } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const FACT = "Their daughter Priya is learning the cello.";
let tmp: { root: string; remove: () => void };
let r: Rig;
let key: string;
let storeId: string;
let tool: (name: string, args?: Record<string, unknown>) => Promise<{ text: string; out: Record<string, unknown> }>;

beforeEach(async () => {
  tmp = tempRoot("hook-place");
  r = await rig(tmp.root, { hooksDoor: true });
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
  });
});
