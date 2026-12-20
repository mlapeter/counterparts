/**
 * GAUNTLET-R4 (2026-12-20, the sign-up gauntlet's next round). Through the real doors (createApp on a socket, a real
 * OAuth connect with ChatGPT's own CIMD document, real `/mcp` calls; a temp root per test; invented words only):
 *   - item A: recall names no `claude-ai:` place. Every AI on an account files under that one scope, so "learned …
 *     in claude-ai:" said nothing, and ChatGPT read it as "Claude wrote this". Facts mode and recall by id, for a
 *     memory and a handoff, as ChatGPT gets them; the rows keep their scope.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { openDb } from "../../src/core/store/db.js";
import { rpc, tempRoot } from "./helpers.js";
import { bearer, connect, rig } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const CHATGPT = JSON.parse(readFileSync(new URL("./fixtures/chatgpt-client.json", import.meta.url), "utf8")) as Record<string, unknown> & { client_id: string; redirect_uris: string[] };
const CHATGPT_CLIENT_INFO = { name: "openai-mcp", version: "1.0.0" };
const EMAIL = "robin@example.com";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("gauntlet-r4");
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
async function chatgpt(r: Rig): Promise<Record<string, string>> {
  const c = await connect(r, { clientId: CHATGPT.client_id, redirectUri: CHATGPT.redirect_uris[0]!, email: EMAIL });
  let headers = bearer(c.access);
  const init = await rpc(`${r.origin}/mcp`, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: CHATGPT_CLIENT_INFO }, headers);
  assert.equal(init.status, 200);
  const sid = init.headers.get("mcp-session-id");
  if (sid !== null) headers = { ...headers, "mcp-session-id": sid };
  return headers;
}

async function call(r: Rig, headers: Record<string, string>, name: string, args: Record<string, unknown>): Promise<{ isError: boolean; text: string; structured: Record<string, unknown> }> {
  const out = await rpc(`${r.origin}/mcp`, "tools/call", { name, arguments: args }, headers);
  assert.equal(out.status, 200);
  const result = out.body["result"] as { isError?: boolean; content: { text: string }[]; structuredContent: Record<string, unknown> };
  assert.ok(result !== undefined, JSON.stringify(out.body));
  return { isError: result.isError === true, text: result.content.map((c) => c.text).join("\n"), structured: result.structuredContent };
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

describe("GAUNTLET-R4 item A: recall names no claude-ai: place", () => {
  test("facts mode and by id, a memory and a handoff, as ChatGPT gets them: no claude-ai anywhere; the rows keep their scope", async () => {
    const r = await open();
    const headers = await chatgpt(r);
    const woke = await call(r, headers, "wake", {});
    const session = String(woke.structured["session"]);
    const saved = await call(r, headers, "remember", { session, text: "Robin keeps the spare hive key under the blue flowerpot." });
    assert.equal(saved.isError, false, saved.text);
    const ended = await call(r, headers, "session_end", { session, entries: [{ text: "Robin is building a second hive stand." }], handoff: "finish the hive stand plan" });
    assert.equal(ended.isError, false, ended.text);
    const db = openDb(storeFile(tmp.root));
    let ids: string[];
    try {
      const rows = db.all<{ id: string; type: string; s: string | null; meta: string }>("SELECT id, type, origin_scope AS s, meta FROM memories WHERE body LIKE '%hive%' AND archived = 0");
      ids = rows.map((x) => x.id);
      // The memories keep their place key; the handoff carries its own on its meta.
      const memories = rows.filter((x) => x.type === "memory");
      assert.ok(memories.length >= 1, JSON.stringify(rows));
      for (const row of memories) assert.equal(row.s, "claude-ai:", "the place key is unchanged");
      const handoff = rows.find((x) => x.type === "schema");
      assert.ok(handoff !== undefined, JSON.stringify(rows));
      assert.ok(handoff.meta.includes("claude-ai:"), "the handoff's place key is unchanged");
    } finally {
      db.close();
    }
    const facts = await call(r, headers, "recall", { question: "Where is the hive key and what about the hive stand?", mode: "facts" });
    assert.equal(facts.isError, false, facts.text);
    assert.ok(facts.text.includes("hive"), facts.text);
    assert.match(facts.text, /learned /, "the learned line is still there");
    assert.doesNotMatch(facts.text, /claude-ai/);
    assert.doesNotMatch(JSON.stringify(facts.structured), /claude-ai/);
    // And before the fix it was there: the learned line named the scope.
    assert.doesNotMatch(facts.text, /learned [^\n]* in /);
    const byId = await call(r, headers, "recall", { ids });
    assert.equal(byId.isError, false, byId.text);
    assert.ok(byId.text.includes("hive"), byId.text);
    // Each memory's `from` (who, where, when) names no place. The handoff's stored title still carries its scope
    // ("Handoff — claude-ai:"): a row's own words, not the place line, and left as it is here.
    const read = byId.structured["memories"] as { id: string; from?: string; title: string | null }[];
    assert.equal(read.length, ids.length);
    for (const m of read) {
      assert.ok(typeof m.from === "string" && m.from.length > 0, m.id);
      assert.doesNotMatch(m.from!, /claude-ai/, m.id);
    }
    assert.doesNotMatch(JSON.stringify(read.map((m) => m.from)), /claude-ai/);
  });
});
