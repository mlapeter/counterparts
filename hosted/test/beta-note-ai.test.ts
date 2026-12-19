/**
 * The beta privacy note names the connected AI (split out of GAUNTLET-R1, 12-19; waits on Mike, whose note it is).
 * Through the real doors (createApp on a socket, a real OAuth connect with ChatGPT's own CIMD document, a real `/mcp`
 * call; a temp root per test): a ChatGPT-only account reads ChatGPT where the note read Claude, and nothing else in it
 * moves; a claude.ai account reads the note byte for byte as written.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, test } from "node:test";

import { rpc, tempRoot } from "./helpers.js";
import { bearer, connect, rig } from "./oauth-rig.js";
import type { Connected, Rig } from "./oauth-rig.js";

const CLAUDE_AI_ID = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const CLAUDE_AI_DOC = { client_id: CLAUDE_AI_ID, client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };
const CHATGPT = JSON.parse(readFileSync(new URL("./fixtures/chatgpt-client.json", import.meta.url), "utf8")) as Record<string, unknown> & { client_id: string; redirect_uris: string[] };

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("beta-note-ai");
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

/** The note's paragraphs as served: from its heading to the end of the page body. */
const note = (html: string): string => html.slice(html.indexOf('<h2 id="privacy">'));

async function used(r: Rig, c: Connected): Promise<string> {
  assert.equal((await rpc(`${r.origin}/mcp`, "tools/call", { name: "status", arguments: {} }, bearer(c.access))).status, 200);
  return note(await (await c.browser.go("/account")).text());
}

describe("the beta note names the connected AI", () => {
  test("ChatGPT only: ChatGPT in place of Claude, nothing else changed; claude.ai: as written", async () => {
    const r = await rig(tmp.root);
    closers.push(() => r.close());
    r.cimd.set(CLAUDE_AI_ID, CLAUDE_AI_DOC);
    r.cimd.set(CHATGPT.client_id, CHATGPT);
    const claude = await used(r, await connect(r, { clientId: CLAUDE_AI_ID, email: "claude@example.com" }));
    assert.ok(claude.includes("We store what Claude writes") && claude.includes("by asking Claude"));
    const gpt = await used(r, await connect(r, { clientId: CHATGPT.client_id, redirectUri: CHATGPT.redirect_uris[0]!, email: "dana@example.com" }));
    assert.ok(gpt.includes("We store what ChatGPT writes") && gpt.includes("by asking ChatGPT"));
    assert.ok(!gpt.includes("Claude"));
    // Word for word but for the name.
    const paras = (h: string): string => (h.match(/<p class="muted">[\s\S]*?<\/p>/g) ?? []).slice(0, 5).join("\n");
    assert.equal(paras(gpt).replace(/ChatGPT/g, "Claude"), paras(claude));
  });
});
