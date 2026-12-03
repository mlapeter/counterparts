/**
 * GM2 (2026-12-03): Gemini lists the hosted tools but failed every chat before calling one. The
 * schemas used JSON-Schema type arrays (`["string","null"]`, `["string","object"]` items, `null`
 * in an enum) and two bare arrays, which Gemini's OpenAPI-subset function declarations refuse.
 *
 * Through the real hosted door (`createApp` on a free port, real OAuth as a client registered by
 * DCR with client_name "Google", real `/mcp`):
 *   1. `tools/list` gives the twelve tools, every schema inside the portable subset
 *      (`src/adapters/mcp/portable-schema.ts`);
 *   2. `remember` in the published shape (an eventDate, feelings as strings) stores the memory and
 *      says the date back;
 *   3. what older clients send still lands: an object-form feeling, `eventDate: null`;
 *   4. "none" on a new memory is nothing (no reminder, nothing dropped), and on a revision it
 *      cancels: `eventDate: "none"` drops the carried date.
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
  tmp = tempRoot("gm2");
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

/** A date `days` ahead of today, as the server's clock reads it (UTC is close enough a month out). */
function ahead(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

describe("GM2: the hosted tools as Gemini sees them", () => {
  test("tools/list: twelve tools, every schema portable (no type arrays, null enums, bare arrays)", async () => {
    const r = await open();
    const access = await asGoogle(r);
    const list = await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(access));
    assert.equal(list.status, 200);
    const tools = (list.body["result"] as { tools: { name: string; inputSchema: unknown }[] }).tools;
    assert.equal(tools.length, 12, tools.map((t) => t.name).join(", "));
    const found = tools.flatMap((t) => unportable(t.inputSchema).map((spot) => `${t.name}${spot}`));
    assert.deepEqual(found, []);
    const remember = tools.find((t) => t.name === "remember")!.inputSchema as { properties: Record<string, { type: unknown; items?: { type: unknown } }> };
    assert.equal(remember.properties["eventDate"]!.type, "string");
    assert.equal(remember.properties["feelings"]!.items!.type, "string");
  });

  test("remember with an eventDate and feelings in the published shape; null and object feelings still read; \"none\" cancels", async () => {
    const r = await open();
    const access = await asGoogle(r);
    const url = `${r.origin}/mcp`;
    const session = String((await tool(url, "wake", {}, bearer(access)))["session"]);
    const date = ahead(30);

    // The published shape: a date string, feelings as strings.
    const dated = await tool(url, "remember", { session, text: "Dentist appointment for the cracked molar, booked with Dr. Ames.", eventDate: date, remind: "plain", feelings: ["owner: anxious — the cracked molar"] }, bearer(access));
    assert.equal(dated["stored"], true, JSON.stringify(dated));
    assert.equal((dated["reminder"] as Record<string, unknown>)["eventDate"], date, JSON.stringify(dated));
    assert.ok(!JSON.stringify(dated["dropped"] ?? []).includes("feelings"), JSON.stringify(dated));
    const id = String(dated["id"]);
    assert.ok(id.length > 0, JSON.stringify(dated));

    // What an older client sends: an object-form feeling and an explicit null date.
    const old = await tool(url, "remember", { session, text: "The pottery kiln finally fired evenly after the new shelf went in.", eventDate: null, feelings: [{ whose: "self", emotion: "relieved", carried_by: "the even firing" }] }, bearer(access));
    assert.equal(old["stored"], true, JSON.stringify(old));
    assert.equal(old["reminder"], undefined, JSON.stringify(old));
    assert.ok(!JSON.stringify(old["dropped"] ?? []).includes("feelings"), JSON.stringify(old));

    // A client that fills every field it is offered (Gemini may): "none" on a new memory is nothing.
    const filled = await tool(url, "remember", { session, text: "Picked up the glaze order from the supply shop on Main Street.", eventDate: "none", recurring: "none", occurredOn: "none", tags: [] }, bearer(access));
    assert.equal(filled["stored"], true, JSON.stringify(filled));
    assert.equal(filled["reminder"], undefined, JSON.stringify(filled));
    assert.equal(filled["dropped"], undefined, JSON.stringify(filled));

    // The new spelling of a cancel: a revision of the dated memory with eventDate "none".
    const cancelled = await tool(url, "remember", { session, text: "The dentist appointment for the cracked molar is cancelled; Dr. Ames is away.", updates: id, eventDate: "none" }, bearer(access));
    assert.equal(cancelled["stored"], true, JSON.stringify(cancelled));
    assert.equal((cancelled["reminder"] as Record<string, unknown>)["cleared"], true, JSON.stringify(cancelled));
  });
});
