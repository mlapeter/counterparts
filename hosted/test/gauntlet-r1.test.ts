/**
 * GAUNTLET-R1 (2026-12-19, the first sign-up gauntlet: a ChatGPT persona signed up fresh and connected ChatGPT;
 * ~/counterparts-notes/2026-12-19-gauntlet/round1.md). Through the real doors (createApp on a socket, cookie jars, a
 * real OAuth connect with ChatGPT's own CIMD document, real `/mcp` calls; mail in memory; a temp root per test):
 *   - wake names the AI that called it: ChatGPT's token (and its real `clientInfo`, "openai-mcp" 1.0.0, from the live
 *     call log) wakes as `chatgpt`, a claude.ai token on the SAME store as `claude-ai`, an unknown client that says
 *     it is Gemini as `gemini`; the scope stays the one `claude-ai:` place for all of them.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, test } from "node:test";

import { rpc, tempRoot } from "./helpers.js";
import { Browser, bearer, connect, rig } from "./oauth-rig.js";
import type { Connected, Rig } from "./oauth-rig.js";

const CLAUDE_AI_ID = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const CLAUDE_AI_DOC = { client_id: CLAUDE_AI_ID, client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };
const CHATGPT = JSON.parse(readFileSync(new URL("./fixtures/chatgpt-client.json", import.meta.url), "utf8")) as Record<string, unknown> & { client_id: string; redirect_uris: string[] };
/** What ChatGPT sends at `initialize`, as the live call log showed it on 2026-12-19. */
const CHATGPT_CLIENT_INFO = { name: "openai-mcp", version: "1.0.0" };
const EMAIL = "dana@example.com";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("gauntlet-r1");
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
  r.cimd.set(CLAUDE_AI_ID, CLAUDE_AI_DOC);
  r.cimd.set(CHATGPT.client_id, CHATGPT);
  return r;
}

const connectChatGpt = (r: Rig, browser?: Browser): Promise<Connected> =>
  connect(r, { clientId: CHATGPT.client_id, redirectUri: CHATGPT.redirect_uris[0]!, email: EMAIL, ...(browser === undefined ? {} : { browser }) });

/** `initialize` as `clientInfo` (none: no initialize at all), then `wake`; its structured result. */
async function wakeAs(r: Rig, access: string, clientInfo: { name: string; version: string } | null): Promise<Record<string, unknown>> {
  let headers = bearer(access);
  if (clientInfo !== null) {
    const init = await rpc(`${r.origin}/mcp`, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo }, headers);
    assert.equal(init.status, 200);
    const sid = init.headers.get("mcp-session-id");
    if (sid !== null) headers = { ...headers, "mcp-session-id": sid };
  }
  const woke = await rpc(`${r.origin}/mcp`, "tools/call", { name: "wake", arguments: {} }, headers);
  assert.equal(woke.status, 200);
  return (woke.body["result"] as { structuredContent: Record<string, unknown> }).structuredContent;
}

describe("GAUNTLET-R1 item 1: wake names the AI that called it", () => {
  test("ChatGPT wakes as chatgpt, claude.ai on the same store as claude-ai; one scope for both", async () => {
    const r = await open();
    const gpt = await connectChatGpt(r);
    const chat = await wakeAs(r, gpt.access, CHATGPT_CLIENT_INFO);
    assert.equal(chat["host"], "chatgpt");
    assert.equal(chat["scope"], "claude-ai:", "the place every AI on the account shares is unchanged");
    // The same person (same browser, so the same account) connects claude.ai too.
    const claude = await connect(r, { clientId: CLAUDE_AI_ID, browser: gpt.browser });
    const ai = await wakeAs(r, claude.access, { name: "Anthropic/ClaudeAI", version: "1.0.0" });
    assert.equal(ai["host"], "claude-ai");
    assert.equal(ai["scope"], "claude-ai:");
    // And ChatGPT again after claude.ai initialized last: still chatgpt.
    assert.equal((await wakeAs(r, gpt.access, null))["host"], "chatgpt");
  });

  test("ChatGPT's token alone says it, with no initialize (a deploy forgot the connection)", async () => {
    const r = await open();
    const gpt = await connectChatGpt(r);
    assert.equal((await wakeAs(r, gpt.access, null))["host"], "chatgpt");
  });

  test("a client we don't know by its sign-in: its connection's name decides (Gemini), else claude-ai as before", async () => {
    const r = await open();
    const dcr = await connect(r, { email: EMAIL });
    assert.equal((await wakeAs(r, dcr.access, { name: "Gemini", version: "1.0" }))["host"], "gemini");
    assert.equal((await wakeAs(r, dcr.access, { name: "some-client", version: "1" }))["host"], "claude-ai");
    assert.equal((await wakeAs(r, dcr.access, null))["host"], "claude-ai");
  });
});
