/**
 * GAUNTLET-R2 (2026-12-19, round 1c of the sign-up gauntlet: a clean ChatGPT run). Through the real doors (createApp
 * on a socket, a real OAuth connect with ChatGPT's own CIMD document, real `/mcp` calls; a temp root per test):
 *   - item 1: the ChatGPT steps on /account carry a "Let ChatGPT use it without asking" step (the approval card's
 *     "Always allow"), after "Tell ChatGPT to use it", so the step after Allow is unchanged; tools/list, as ChatGPT
 *     gets it, keeps chapter not destructive and every tool closed-world, delete_memory destructive (remember and
 *     session_end say destructive to ChatGPT since 2026-12-26, for its directory: both can replace a memory);
 *   - item 2: ChatGPT's wake carries no scope name (it read "claude-ai:" out loud); the scope itself is unchanged:
 *     a memory saved from ChatGPT is filed under `claude-ai:` as before;
 *   - item 3: ChatGPT's paste block asks for quiet saves;
 *   - item 4: what the remote door says to any AI names no host (the remember description, the no-session words, the
 *     first meeting's introduction).
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { CHATGPT_ALLOW_STEP, CHATGPT_INSTRUCTIONS, STEPS_AFTER_ALLOW } from "../src/pages.js";
import { FIRST_LINE_OPEN } from "../../src/core/onboarding.js";
import { NO_CLAUDE_AI_SESSION, claudeAiBindNote } from "../../src/adapters/mcp/server-words.js";
import { openDb } from "../../src/core/store/db.js";
import { rpc, tempRoot } from "./helpers.js";
import { bearer, connect, rig } from "./oauth-rig.js";
import type { Connected, Rig } from "./oauth-rig.js";

const CHATGPT = JSON.parse(readFileSync(new URL("./fixtures/chatgpt-client.json", import.meta.url), "utf8")) as Record<string, unknown> & { client_id: string; redirect_uris: string[] };
const CHATGPT_CLIENT_INFO = { name: "openai-mcp", version: "1.0.0" };
const EMAIL = "robin@example.com";
const text = (html: string): string => html.replace(/<\/?strong>/g, "").replace(/<(script|style)[\s\S]*?<\/\1>/g, "").replace(/<[^>]+>/g, " ").replace(/&rsquo;/g, "’").replace(/&ldquo;/g, "“").replace(/&rdquo;/g, "”").replace(/&gt;/g, ">").replace(/\s+/g, " ");

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("gauntlet-r2");
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) {
    try {
      await c();
    } catch {
      /* closed */
    }
  }
  tmp.remove();
});

async function open(): Promise<Rig> {
  const r = await rig(tmp.root);
  closers.push(() => r.close());
  r.cimd.set(CHATGPT.client_id, CHATGPT);
  return r;
}

/** ChatGPT connected and initialized: the headers its later calls carry. */
async function chatgpt(r: Rig): Promise<{ c: Connected; headers: Record<string, string> }> {
  const c = await connect(r, { clientId: CHATGPT.client_id, redirectUri: CHATGPT.redirect_uris[0]!, email: EMAIL });
  let headers = bearer(c.access);
  const init = await rpc(`${r.origin}/mcp`, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: CHATGPT_CLIENT_INFO }, headers);
  assert.equal(init.status, 200);
  const sid = init.headers.get("mcp-session-id");
  if (sid !== null) headers = { ...headers, "mcp-session-id": sid };
  return { c, headers };
}

async function call(r: Rig, headers: Record<string, string>, name: string, args: Record<string, unknown>): Promise<{ text: string; structured: Record<string, unknown> }> {
  const out = await rpc(`${r.origin}/mcp`, "tools/call", { name, arguments: args }, headers);
  assert.equal(out.status, 200);
  const result = out.body["result"] as { content: { text: string }[]; structuredContent: Record<string, unknown> };
  return { text: result.content.map((c) => c.text).join("\n"), structured: result.structuredContent };
}

/** The one store under the temp root (each test signs up one account). */
function storeFile(root: string): string {
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name === "counterparts.sqlite") found.push(p);
    }
  };
  walk(root);
  assert.equal(found.length, 1, "one store");
  return found[0]!;
}

describe("GAUNTLET-R2 item 1: ChatGPT's approval cards", () => {
  test("/account's ChatGPT steps: Add, Tell, then Let ChatGPT use it without asking (Always allow), then Say hi; the step after Allow is unchanged", async () => {
    const r = await open();
    const { c } = await chatgpt(r);
    // Before the first call: FIN1's page, open on the step after Allow.
    const html = await (await c.browser.go("/account")).text();
    const gpt = html.slice(html.indexOf('<section class="cp-wiz" id="chatgpt"'));
    const titles = [...gpt.slice(0, gpt.indexOf("</section>")).matchAll(/<span class="cp-num">(\d)<\/span> ([^<]+)<\/h3>/g)].map((m) => `${m[1]!} ${m[2]!}`);
    assert.deepEqual(titles, ["1 Add the connector", "2 Tell ChatGPT to use it", "3 Let ChatGPT use it without asking", "4 Say hi"]);
    assert.equal(STEPS_AFTER_ALLOW.chatgpt, 1, "after Allow, the page still opens on Tell ChatGPT");
    assert.ok(gpt.includes(`<p>${CHATGPT_ALLOW_STEP.body}</p>`));
    assert.ok(gpt.includes(CHATGPT_ALLOW_STEP.why));
    const words = text(gpt);
    assert.ok(words.includes("When ChatGPT first saves something, it may show a card: “Allow ChatGPT to use Counterparts?” Click Always allow."));
    assert.ok(words.includes("Settings > Integrations > Plugins > Counterparts, under Permission."));
    // Nothing promised that wasn't seen: no "never asks again", no wider setting to pick.
    assert.doesNotMatch(words, /never asks? again|won’t ask again|Allow all/);
  });

  test("tools/list as ChatGPT gets it: chapter adds, not destructive, closed-world; remember, session_end and delete_memory destructive; reads are read-only", async () => {
    const r = await open();
    const { headers } = await chatgpt(r);
    const listed = await rpc(`${r.origin}/mcp`, "tools/list", {}, headers);
    const tools = (listed.body["result"] as { tools: { name: string; annotations: Record<string, unknown> }[] }).tools;
    const a = (name: string): Record<string, unknown> => tools.find((t) => t.name === name)!.annotations;
    for (const name of ["remember", "session_end", "chapter"]) assert.deepEqual({ ...a(name), title: undefined }, { title: undefined, readOnlyHint: false, destructiveHint: name !== "chapter", idempotentHint: false, openWorldHint: false }, name);
    assert.equal(a("delete_memory")["destructiveHint"], true);
    assert.equal(a("recall")["readOnlyHint"], true);
    assert.equal(a("status")["readOnlyHint"], true);
    for (const t of tools) assert.equal(t.annotations["openWorldHint"], false, t.name);
  });
});

describe("GAUNTLET-R2 item 2: the wake names no scope to ChatGPT; the scope is unchanged", () => {
  test("ChatGPT's wake: host chatgpt, no scope field, no claude-ai: in the text; a memory saved from ChatGPT is filed under claude-ai:", async () => {
    const r = await open();
    const { headers } = await chatgpt(r);
    const woke = await call(r, headers, "wake", {});
    assert.equal(woke.structured["host"], "chatgpt");
    assert.ok(!("scope" in woke.structured), "no scope name for the model to read out");
    assert.equal(typeof woke.structured["session"], "string");
    assert.ok(!woke.text.includes("claude-ai:"), "the wake's text names no scope");
    const saved = await call(r, headers, "remember", { session: woke.structured["session"], text: "Robin keeps bees on the roof and checks the hives on Sundays." });
    assert.notEqual(saved.structured["reason"], "scope-off");
    const db = openDb(storeFile(tmp.root));
    try {
      const scopes = db.all<{ s: string | null }>("SELECT DISTINCT origin_scope AS s FROM memories WHERE body LIKE '%keeps bees%'").map((x) => x.s);
      assert.deepEqual(scopes, ["claude-ai:"]);
    } finally {
      db.close();
    }
  });
});

describe("GAUNTLET-R2 item 3: ChatGPT's paste block asks for quiet saves", () => {
  test("point 3 says no need to ask or tell each time; the block is otherwise as before", () => {
    // GAUNTLET-R3 (item 4) made it plainer: "Save quietly" (gauntlet-r3.test.ts).
    assert.ok(CHATGPT_INSTRUCTIONS.includes('like "nervous (mild)" or "proud (strong)". Save quietly: don\'t ask me first, and don\'t mention saving unless I ask.\n4. When we\'re wrapping up'));
    assert.equal(CHATGPT_INSTRUCTIONS.split("\n").length, 6);
  });
});

describe("GAUNTLET-R2 item 4: the remote door's words name no host", () => {
  test("remember's description, the no-session and bind words, and the first meeting's introduction, as ChatGPT gets them", async () => {
    const r = await open();
    const { headers } = await chatgpt(r);
    const listed = await rpc(`${r.origin}/mcp`, "tools/list", {}, headers);
    const remember = (listed.body["result"] as { tools: { name: string; description: string }[] }).tools.find((t) => t.name === "remember")!;
    assert.ok(remember.description.includes("nothing here asks at the end of a conversation"));
    assert.doesNotMatch(remember.description, /claude\.ai/);
    assert.doesNotMatch(NO_CLAUDE_AI_SESSION, /claude\.ai/);
    assert.doesNotMatch(claudeAiBindNote("s-1"), /claude\.ai/);
    const woke = await call(r, headers, "wake", {});
    assert.doesNotMatch(woke.text, /claude/i, "the wake ChatGPT reads names no Claude");
    const meet = await call(r, headers, "meet", { session: woke.structured["session"] });
    assert.ok(meet.text.includes(FIRST_LINE_OPEN), "the introduction, host-neutral");
    assert.doesNotMatch(meet.text, /I'm Claude|I’m Claude/);
    // Its only Claude is an example of another host's dialog ("in Claude Code: AskUserQuestion"); no claude.ai.
    assert.doesNotMatch(meet.text, /claude\.ai/i);
    assert.ok(meet.text.includes("remove Counterparts from your AI app's settings"));
    // A wrong session id, and a nameless call that binds to the most recent session: neither names a host or the scope.
    const wrong = await call(r, headers, "remember", { session: "00000000-0000-4000-8000-000000000000", text: "Robin repots the lemon tree every March." });
    assert.equal(wrong.structured["sessionRefused"], "session-unknown");
    assert.doesNotMatch(JSON.stringify(wrong.structured), /claude/i);
    const nameless = await call(r, headers, "remember", { text: "Robin takes the early ferry on Fridays." });
    assert.ok(String(nameless.structured["bindNote"]).includes("filed under the most recent session here"));
    assert.doesNotMatch(JSON.stringify(nameless.structured), /claude/i);
    const handoff = await call(r, headers, "session_end", { entries: [{ text: "Robin is learning to splice rope." }], handoff: "pick up the rope lesson" });
    assert.doesNotMatch(JSON.stringify(handoff.structured), /claude/i);
  });
});
