/**
 * GW1 (2026-12-05): Gemini never runs the night in its chat. Gemini's web app (`clientInfo.name`
 * "Gemini") followed the first-chat night line literally and hung at "Connecting to Counterparts".
 * Through the hosted server's real /mcp socket, each connection opened by its own `initialize`:
 *
 *   - a Gemini wake on a day that owes a night carries the one plain line, no launch, no ask, on
 *     `auto` and on `ask`; on `off`, nothing;
 *   - it claims nothing: a later claude.ai wake the same day still gets the night, and claims it;
 *   - the client is the CONNECTION's (one server per store serves every connection): Gemini waking
 *     after another client initialized is still Gemini's, and a claude.ai connection waking after
 *     Gemini initialized is still claude.ai's, byte for byte;
 *   - the dream tool stays callable from Gemini; the hooks door's wake is never Gemini's.
 *
 * Hermetic: a temp root per test, removed after; a stub spawner; every word is invented.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { NO_NIGHT_CHAIN_CLIENTS, runsNoNightChain } from "../../src/adapters/hosts.js";
import { CLAUDE_AI_NIGHT_SAID, NO_CHAIN_NIGHT_LINE, claudeAiNightLine } from "../../src/adapters/mcp/server-words.js";
import { ConnectionClients } from "../../src/adapters/remote/http.js";
import { addDays } from "../../src/core/time.js";
import { createHostedServer } from "../src/server.js";
import type { Caller } from "../src/server.js";
import { Tenants } from "../src/tenants.js";
import { listen, rpc, storeId, tempRoot } from "./helpers.js";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];

beforeEach(() => {
  tmp = tempRoot("gw1");
});

afterEach(async () => {
  for (const c of closers.splice(0).reverse()) {
    try {
      await c();
    } catch {
      /* already closed */
    }
  }
  tmp.remove();
});

interface Rig {
  url: string;
  tenants: Tenants;
  caller: Caller;
  headers: Record<string, string>;
}

/** A door and its tenants; `same` reopens that rig's store behind a new door (a deploy). */
async function rig(same?: Rig): Promise<Rig> {
  const tenants = new Tenants({ root: join(tmp.root, "tenants"), embedder: null, spawner: () => ({ pid: 4242 }), zoneFor: () => "UTC" }); // the person's zone, as `app.ts` gives it: without it the machine's
  closers.push(() => tenants.closeAll());
  const caller: Caller = same?.caller ?? { personId: "person-a", storeId: storeId(), timeZone: "UTC" };
  const token = randomBytes(24).toString("base64url");
  const server = createHostedServer({ tenants, publicOrigin: "https://app.counterparts.ai", authenticate: async (t) => (t === token ? caller : null) });
  const { base, close } = await listen(server);
  closers.push(close);
  return { url: `${base}/mcp`, tenants, caller, headers: { authorization: `Bearer ${token}` } };
}

/** A connection: `initialize` as `client`, then its `Mcp-Session-Id` on every call. */
async function connect(r: Rig, client: string): Promise<Record<string, string>> {
  const init = await rpc(r.url, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: client, version: "1.0.0" } }, r.headers);
  assert.equal(init.status, 200);
  const id = init.headers.get("mcp-session-id");
  assert.ok(id !== null && id.length > 0);
  return { ...r.headers, "mcp-session-id": id };
}

interface Answer {
  isError: boolean;
  text: string;
  out: Record<string, unknown>;
}

async function call(r: Rig, headers: Record<string, string>, name: string, args: Record<string, unknown>): Promise<Answer> {
  const a = await rpc(r.url, "tools/call", { name, arguments: args }, headers);
  assert.equal(a.status, 200);
  const result = a.body["result"] as { isError?: boolean; content: { text: string }[]; structuredContent: Record<string, unknown> };
  assert.ok(result !== undefined, JSON.stringify(a.body));
  return { isError: result.isError === true, text: result.content[0]?.text ?? "", out: result.structuredContent };
}

/** A store with a night owed today (as `first-chat-night.test.ts` builds it). */
async function owed(r: Rig, setting: "auto" | "ask" | "off" = "auto"): Promise<string> {
  return r.tenants.withTenant(r.caller.storeId, {}, async (_t, server) => {
    const c = server.counterpart;
    const today = c.store.today();
    c.store.setMeta("onboarding.meet", "done");
    for (let d = 10; d >= 1; d -= 1) c.store.advanceClock(addDays(today, -d));
    for (const body of ["The cold frame lid sticks in the morning damp.", "Wren talks plans through out loud first.", "The rain barrel overflows toward the shed.", "Wren wants the bean trellis taller this year."]) {
      const day = c.store.livedDay();
      c.store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.5, emotional: 0, predictive: 0.5 }, physics: { birthDay: day, lastUsedDay: day } });
    }
    assert.equal(c.dreams.setSetting(setting, { by: "owner" }).ok, true);
    return today;
  });
}

async function dayRow(r: Rig, today: string): Promise<{ state: string; session: string | null } | undefined> {
  return r.tenants.withTenant(r.caller.storeId, {}, async (_t, server) => server.counterpart.store.dreamAsk(today));
}

/** No instruction to run anything, before or after the reply, and no ask. */
function noChain(text: string): void {
  assert.equal(text.includes('phase "launch"'), false, text.slice(-600));
  assert.equal(text.includes("call the dream tool"), false);
  assert.equal(text.includes("call the reflect tool"), false);
  assert.equal(text.includes("dreaming asks first"), false);
  assert.equal(text.includes(CLAUDE_AI_NIGHT_SAID), false);
}

describe("the night words for a client that can't hold the chain (GW1)", () => {
  test("the set is exact names, Gemini's today", () => {
    assert.deepEqual([...NO_NIGHT_CHAIN_CLIENTS], ["Gemini"]);
    assert.equal(runsNoNightChain("Gemini"), true);
    for (const other of ["claude-ai", "ChatGPT", "openai-mcp", "claude-code", "gemini-cli-mcp-client", "gemini", "", null, undefined]) assert.equal(runsNoNightChain(other), false, String(other));
    assert.equal(NO_CHAIN_NIGHT_LINE, "Last night's memory sorting will run the next time you use Counterparts in claude.ai or ChatGPT.");
  });

  test("the door's connection map is bounded, least recently used first", () => {
    const m = new ConnectionClients(2);
    m.set("a", "Gemini");
    m.set("b", null);
    assert.equal(m.get("a"), "Gemini"); // a read makes "a" the newest
    m.set("c", "claude-ai");
    assert.equal(m.get("b"), undefined);
    assert.equal(m.get("a"), "Gemini");
    assert.equal(m.get("c"), "claude-ai");
  });
});

describe("Gemini's wake through hosted /mcp (GW1)", () => {
  test("auto: the one line at the end, no launch, and the day unclaimed; a later claude.ai wake gets the night, byte for byte, and claims it", async () => {
    const r = await rig();
    const today = await owed(r, "auto");
    const gemini = await connect(r, "Gemini");
    const g = await call(r, gemini, "wake", {});
    assert.equal(g.isError, false);
    assert.ok(g.text.trimEnd().endsWith(NO_CHAIN_NIGHT_LINE), g.text.slice(-400));
    assert.equal(g.text.split(NO_CHAIN_NIGHT_LINE).length, 2, "said once");
    noChain(g.text);
    assert.equal(await dayRow(r, today), undefined, "a Gemini wake claims nothing");
    // A second Gemini wake the same day: the same line, still unclaimed.
    assert.ok((await call(r, gemini, "wake", {})).text.includes(NO_CHAIN_NIGHT_LINE));
    assert.equal(await dayRow(r, today), undefined);

    const claude = await connect(r, "claude-ai");
    const c = await call(r, claude, "wake", {});
    const session = String(c.out["session"]);
    const line = claudeAiNightLine({ session, setting: "auto", reflects: null, who: "the person" });
    assert.ok(c.text.trimEnd().endsWith(line), c.text.slice(-400));
    assert.equal(c.text.includes(NO_CHAIN_NIGHT_LINE), false);
    assert.deepEqual(await dayRow(r, today).then((x) => ({ state: x?.state, session: x?.session })), { state: "launched", session });
    // Once another host has the night, Gemini is told nothing of it.
    assert.equal((await call(r, gemini, "wake", {})).text.includes(NO_CHAIN_NIGHT_LINE), false);
  });

  test("ask: the same one line, no question; off: nothing; neither claims", async () => {
    const r = await rig();
    const today = await owed(r, "ask");
    const gemini = await connect(r, "Gemini");
    const g = await call(r, gemini, "wake", {});
    assert.ok(g.text.trimEnd().endsWith(NO_CHAIN_NIGHT_LINE), g.text.slice(-400));
    noChain(g.text);
    assert.equal(await dayRow(r, today), undefined);
    // claude.ai's ask is unchanged.
    const claude = await connect(r, "claude-ai");
    const c = await call(r, claude, "wake", {});
    assert.ok(c.text.includes(claudeAiNightLine({ session: String(c.out["session"]), setting: "ask", reflects: null, who: "the person" })));
    assert.equal((await dayRow(r, today))?.state, "offered");

    const r2 = await rig();
    const today2 = await owed(r2, "off");
    const off = await call(r2, await connect(r2, "Gemini"), "wake", {});
    assert.equal(off.text.includes(NO_CHAIN_NIGHT_LINE), false);
    noChain(off.text);
    assert.equal(await dayRow(r2, today2), undefined);
  });

  test("the client is the connection's: interleaved initializes on one store each keep their own", async () => {
    const r = await rig();
    const today = await owed(r, "auto");
    const gemini = await connect(r, "Gemini");
    const claude = await connect(r, "claude-ai"); // initialized last: the store's server now says claude-ai
    const g = await call(r, gemini, "wake", {});
    assert.ok(g.text.includes(NO_CHAIN_NIGHT_LINE), g.text.slice(-400));
    noChain(g.text);
    assert.equal(await dayRow(r, today), undefined);
    await connect(r, "Gemini"); // and now Gemini initialized last
    const c = await call(r, claude, "wake", {});
    assert.ok(c.text.includes(claudeAiNightLine({ session: String(c.out["session"]), setting: "auto", reflects: null, who: "the person" })), c.text.slice(-400));
    assert.equal((await dayRow(r, today))?.state, "launched");
  });

  test("a Gemini wake that carries no Mcp-Session-Id falls back to the store's last initialize: Gemini's, the one line, no claim", async () => {
    const r = await rig();
    const today = await owed(r, "auto");
    await connect(r, "Gemini");
    const g = await call(r, r.headers, "wake", {});
    assert.ok(g.text.trimEnd().endsWith(NO_CHAIN_NIGHT_LINE), g.text.slice(-400));
    noChain(g.text);
    assert.equal(await dayRow(r, today), undefined);
  });

  test("after a deploy (a new door), an old connection id says nothing of the night and claims nothing; a fresh claude.ai chat still gets it", async () => {
    const before = await rig();
    const today = await owed(before, "auto");
    const gemini = await connect(before, "Gemini");
    await before.tenants.closeAll();
    const after = await rig(before);
    // Gemini comes back on its old id, with the new door's token.
    const old = await call(after, { ...after.headers, "mcp-session-id": gemini["mcp-session-id"]! }, "wake", {});
    assert.equal(old.isError, false);
    noChain(old.text);
    assert.equal(old.text.includes(NO_CHAIN_NIGHT_LINE), false);
    assert.equal(await dayRow(after, today), undefined);
    const claude = await connect(after, "claude-ai");
    const c = await call(after, claude, "wake", {});
    const session = String(c.out["session"]);
    assert.ok(c.text.trimEnd().endsWith(claudeAiNightLine({ session, setting: "auto", reflects: null, who: "the person" })), c.text.slice(-400));
    assert.deepEqual(await dayRow(after, today).then((x) => ({ state: x?.state, session: x?.session })), { state: "launched", session });
  });

  test("after a deploy, on a store that never had Gemini, claude.ai's old connection id still gets and claims the night", async () => {
    const before = await rig();
    const today = await owed(before, "auto");
    const claudeOld = await connect(before, "claude-ai");
    await before.tenants.closeAll();
    const after = await rig(before);
    const c = await call(after, { ...after.headers, "mcp-session-id": claudeOld["mcp-session-id"]! }, "wake", {});
    const session = String(c.out["session"]);
    assert.ok(c.text.trimEnd().endsWith(claudeAiNightLine({ session, setting: "auto", reflects: null, who: "the person" })), c.text.slice(-400));
    assert.deepEqual(await dayRow(after, today).then((x) => ({ state: x?.state, session: x?.session })), { state: "launched", session });
  });

  test("the dream tool stays callable from Gemini; the hooks door's wake is never Gemini's", async () => {
    const r = await rig();
    const today = await owed(r, "auto");
    const gemini = await connect(r, "Gemini");
    const s = String((await call(r, gemini, "wake", {})).out["session"]);
    // The hooks door (no MCP client) after Gemini initialized: claude.ai's words, as before.
    const hook = await r.tenants.withTenant(r.caller.storeId, {}, (t, server) => t.serial(async () => server.hookWake()));
    const hookText = hook.result.content[0]?.text ?? "";
    assert.ok(hookText.includes(CLAUDE_AI_NIGHT_SAID), hookText.slice(-400));
    assert.equal(hookText.includes(NO_CHAIN_NIGHT_LINE), false);
    assert.equal(await dayRow(r, today), undefined, "uncommitted");
    // A person's explicit ask still works from Gemini.
    const launched = await call(r, gemini, "dream", { phase: "launch", session: s });
    assert.equal(launched.isError, false, launched.text);
  });
});
