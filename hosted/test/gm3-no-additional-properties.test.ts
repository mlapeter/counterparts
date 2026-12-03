/**
 * GM3 (2026-12-03): with Mike's Gemini API key, the hosted tools/list sent as `parameters` (the
 * OpenAPI subset Gemini's app evidently hands MCP schemas to) was a 400 for the whole request:
 * "Unknown name additionalProperties", carried by wake, recall, status, scope, meet and
 * delete_memory. Stripped of it, the same request called wake. So no served schema says it now.
 *
 * Through the real hosted door (`createApp` on a free port, real OAuth as a client registered by
 * DCR with client_name "Google", real `/mcp`):
 *   1. `tools/list` gives the twelve tools and the word `additionalProperties` is nowhere in them;
 *   2. a call carrying an argument the tool does not name is served as if it were not there
 *      (ignored, as the handlers always did): wake, status, recall, delete_memory and its undo,
 *      scope; and scope's `updates`, read by the handler but not published here, is refused by name.
 *
 * Hermetic: a temp data root per test, removed after; an in-memory mailer; no network.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

import { unportable } from "../../src/adapters/mcp/portable-schema.js";
import { rpc, tempRoot, tool } from "./helpers.js";
import { CALLBACK, bearer, connect, rig } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("gm3");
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
  return r;
}

/** Connected as Gemini registers: DCR, client_name "Google", method none. */
async function asGoogle(r: Rig): Promise<string> {
  const res = await fetch(`${r.origin}/oauth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_name: "Google", redirect_uris: [CALLBACK], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" }),
  });
  assert.equal(res.status, 201);
  const clientId = String(((await res.json()) as Record<string, unknown>)["client_id"]);
  const c = await connect(r, { clientId, email: "gemini@example.com", invite: r.app.accounts.createInvite().code });
  return c.access;
}

/** A tools/call's whole result: isError and the structured body. */
async function call(url: string, name: string, args: Record<string, unknown>, headers: Record<string, string>): Promise<{ isError: boolean; body: Record<string, unknown> }> {
  const out = await rpc(url, "tools/call", { name, arguments: args }, headers);
  assert.equal(out.status, 200, JSON.stringify(out.body));
  const result = out.body["result"] as Record<string, unknown> | undefined;
  assert.ok(result !== undefined, JSON.stringify(out.body));
  return { isError: result["isError"] === true, body: result["structuredContent"] as Record<string, unknown> };
}

describe("GM3: no additionalProperties in the hosted tools, and an unnamed argument is ignored", () => {
  test("tools/list as Google: twelve tools, additionalProperties nowhere, every schema portable", async () => {
    const r = await open();
    const access = await asGoogle(r);
    const list = await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(access));
    assert.equal(list.status, 200);
    const tools = (list.body["result"] as { tools: { name: string; inputSchema: unknown }[] }).tools;
    assert.equal(tools.length, 12, tools.map((t) => t.name).join(", "));
    // The six that carried it are still served.
    const names = tools.map((t) => t.name);
    for (const n of ["wake", "recall", "status", "scope", "meet", "delete_memory"]) assert.ok(names.includes(n), names.join(", "));
    assert.ok(!JSON.stringify(tools.map((t) => t.inputSchema)).includes("additionalProperties"));
    assert.deepEqual(tools.flatMap((t) => unportable(t.inputSchema).map((spot) => `${t.name}${spot}`)), []);
  });

  test("a call with an argument the tool does not name is served as without it", async () => {
    const r = await open();
    const access = await asGoogle(r);
    const url = `${r.origin}/mcp`;
    const h = bearer(access);

    const woke = await call(url, "wake", { gemini_extra: "x" }, h);
    assert.equal(woke.isError, false, JSON.stringify(woke.body));
    const session = String(woke.body["session"]);
    assert.ok(session.length > 0, JSON.stringify(woke.body));

    const status = await call(url, "status", { verbose: true }, h);
    assert.equal(status.isError, false, JSON.stringify(status.body));
    assert.equal(typeof status.body["live"], "number", JSON.stringify(status.body));

    const kept = await tool(url, "remember", { session, text: "The community garden plot by the creek got its first tomatoes this week.", about: "owner" }, h);
    assert.equal(kept["stored"], true, JSON.stringify(kept));
    const id = String(kept["id"]);

    const plain = await call(url, "recall", { session, question: "community garden tomatoes", mode: "facts" }, h);
    const extra = await call(url, "recall", { session, question: "community garden tomatoes", mode: "facts", limit: 3, filter: { by: "date" } }, h);
    assert.equal(extra.isError, false, JSON.stringify(extra.body));
    assert.ok(JSON.stringify(extra.body).includes(id), JSON.stringify(extra.body));
    assert.equal(JSON.stringify(extra.body["answer"]), JSON.stringify(plain.body["answer"]));

    const deleted = await call(url, "delete_memory", { session, id, reason: "asked to" }, h);
    assert.equal(deleted.isError, false, JSON.stringify(deleted.body));
    assert.equal(deleted.body["ok"], true, JSON.stringify(deleted.body));
    const back = await call(url, "delete_memory", { session, id, undo: true, confirm: "yes" }, h);
    assert.equal(back.isError, false, JSON.stringify(back.body));
    assert.equal(back.body["ok"], true, JSON.stringify(back.body));

    // A key the handler reads but claude.ai does not publish is reported, not acted on: scope's
    // `updates` (the update-check switch) is refused by name, and an unnamed key beside a mode is ignored.
    const updates = await call(url, "scope", { session, updates: "off" }, h);
    assert.equal(updates.isError, true, JSON.stringify(updates.body));
    assert.equal(updates.body["reason"], "updates-not-here", JSON.stringify(updates.body));
    const read = await call(url, "scope", { session, path: "/somewhere/else" }, h);
    assert.equal(read.isError, false, JSON.stringify(read.body));
    // The memory is still on: the unnamed `path` set nothing.
    const after = await call(url, "status", { session }, h);
    assert.equal(after.isError, false, JSON.stringify(after.body));
  });
});
