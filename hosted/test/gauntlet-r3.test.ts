/**
 * GAUNTLET-R3 items 3 and 4 (2026-12-20, after round 2 of the sign-up gauntlet). Through the real doors (createApp on
 * a socket, a real OAuth connect with ChatGPT's own CIMD document, a real `/mcp` call; a temp root per test):
 *   - item 3: the ChatGPT steps on /account name the Edit button next to ChatGPT (not Codex), tell the person to
 *     replace an older Counterparts block (keeping their own words), and say Always allow covers Delete a memory too;
 *   - item 4: ChatGPT's paste block asks for quiet saves in plain words, and the block stays short.
 * Tool descriptions are not touched (the tool-list hash pins don't move).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, test } from "node:test";

import { CHATGPT_ALLOW_STEP, CHATGPT_INSTRUCTIONS, CHATGPT_REPLACE_OLDER } from "../src/pages.js";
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
  tmp = tempRoot("gauntlet-r3");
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


async function chatgptSteps(r: Rig): Promise<string> {
  const { c } = await chatgpt(r);
  const html = await (await c.browser.go("/account")).text();
  const gpt = html.slice(html.indexOf('<section class="cp-wiz" id="chatgpt"'));
  return gpt.slice(0, gpt.indexOf("</section>"));
}

describe("GAUNTLET-R3 item 3: ChatGPT's setup steps", () => {
  test("Tell ChatGPT: the Edit next to ChatGPT, not Codex; an older Counterparts block is replaced, the person's own words kept", async () => {
    const words = text(await chatgptSteps(await open()));
    assert.ok(words.includes("Scroll down to Custom instructions and click the Edit next to ChatGPT (not the one next to Codex)."));
    assert.ok(words.includes("Paste this into Custom instructions. If an older Counterparts block is there, replace it with this one. Keep anything else you’ve written there and add this below it."));
    assert.ok(CHATGPT_REPLACE_OLDER.includes("replace it with this one"));
    assert.doesNotMatch(words, /don’t replace it/);
  });

  test("Let ChatGPT use it without asking: Always allow covers Delete a memory too, said once, with the 24-hour undo", async () => {
    const gpt = await chatgptSteps(await open());
    assert.ok(gpt.includes(CHATGPT_ALLOW_STEP.why));
    const words = text(gpt);
    assert.ok(words.includes("Always allow covers all of Counterparts’ tools, Delete a memory too, so ChatGPT shows no card before deleting a memory, though it may ask you in the chat. A deleted memory can be brought back for 24 hours."));
    assert.equal(words.split("Delete a memory too").length, 2, "said once");
  });

  test("the 24 hours is true: a memory ChatGPT deletes is hidden and comes back with undo", async () => {
    const r = await open();
    const { headers } = await chatgpt(r);
    const wake = await rpc(`${r.origin}/mcp`, "tools/call", { name: "wake", arguments: {} }, headers);
    const session = ((wake.body["result"] as { structuredContent: Record<string, unknown> }).structuredContent["session"]) as string;
    const saved = await rpc(`${r.origin}/mcp`, "tools/call", { name: "remember", arguments: { session, content: "Robin keeps a jar of buttons from old coats." } }, headers);
    const id = ((saved.body["result"] as { structuredContent: Record<string, unknown> }).structuredContent["id"]) as string;
    assert.ok(typeof id === "string" && id.length > 0, "saved");
    // Shown first, as a person asking to delete one would see it (delete_memory refuses an id not shown in the chat).
    await rpc(`${r.origin}/mcp`, "tools/call", { name: "recall", arguments: { session, handle: id } }, headers);
    const ok = (res: { body: Record<string, unknown> }): unknown => (res.body["result"] as { structuredContent: Record<string, unknown> }).structuredContent["ok"];
    const del = await rpc(`${r.origin}/mcp`, "tools/call", { name: "delete_memory", arguments: { session, id } }, headers);
    assert.equal(ok(del), true, "deleted");
    const undo = await rpc(`${r.origin}/mcp`, "tools/call", { name: "delete_memory", arguments: { session, id, undo: true } }, headers);
    assert.equal(ok(undo), true, "undo brings it back");
  });
});

describe("GAUNTLET-R3 item 4: ChatGPT's paste block asks for quiet saves, plainly", () => {
  test("point 3 ends with Save quietly; the block is still six lines and short", async () => {
    assert.ok(CHATGPT_INSTRUCTIONS.includes("Save quietly: don't ask me first, and don't mention saving unless I ask.\n4. When we're wrapping up"));
    assert.doesNotMatch(CHATGPT_INSTRUCTIONS, /tell me each time/);
    assert.equal(CHATGPT_INSTRUCTIONS.split("\n").length, 6);
    assert.ok(CHATGPT_INSTRUCTIONS.length < 1100, "well under ChatGPT's Custom instructions limit, with room for the person's own words");
    const html = await (await (await chatgpt(await open())).c.browser.go("/account")).text();
    assert.ok(html.includes("Save quietly: don&#39;t ask me first") || html.includes("Save quietly: don&apos;t ask me first") || html.includes("Save quietly: don't ask me first"), "the page's copy box carries it");
  });
});
