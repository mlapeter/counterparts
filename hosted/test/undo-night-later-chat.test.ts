/**
 * "Undo that dream", said in a later chat (2026-12-23): the dream tool's
 * `undo` with no id takes back the newest night that still stands, over the
 * hosted server's real /mcp socket, as claude.ai and as ChatGPT. A delete
 * since that night keeps "undo that" the memory's.
 *
 * Hermetic: a temp root per test, removed after; a stub spawner; the store's
 * clock is moved, not waited; every word is invented.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { addDays } from "../../src/core/time.js";
import { createHostedServer } from "../src/server.js";
import type { Caller } from "../src/server.js";
import { Tenants } from "../src/tenants.js";
import { listen, rpc, storeId, tempRoot } from "./helpers.js";

const DAY = 24 * 3_600_000;
const STAYS = "What I wrote in my reflection and on my page stays.";
const PAGE = "## Core\nI keep the garden's notes with Wren.\n\n## Lately\nA quiet week by the cold frame.";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("undo-night");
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
  auth: Record<string, string>;
  clock: { at: number };
  client: string;
}
type Out = Record<string, unknown>;
interface Chat {
  session: string;
  call(name: string, args?: Out): Promise<{ isError: boolean; out: Out }>;
}

async function rig(client: string): Promise<Rig> {
  const clock = { at: Date.UTC(2026, 10, 3, 12) };
  const tenants = new Tenants({ root: join(tmp.root, "tenants"), embedder: null, spawner: () => ({ pid: 4242 }), storeClock: () => clock.at });
  closers.push(() => tenants.closeAll());
  const caller: Caller = { personId: "person-a", storeId: storeId(), timeZone: "UTC" };
  const token = randomBytes(24).toString("base64url");
  const server = createHostedServer({ tenants, publicOrigin: "https://app.counterparts.ai", authenticate: async (t) => (t === token ? caller : null) });
  const { base, close } = await listen(server);
  closers.push(close);
  const r: Rig = { url: `${base}/mcp`, tenants, caller, auth: { authorization: `Bearer ${token}` }, clock, client };
  await inStore(r, (c) => {
    c.store.setMeta("onboarding.meet", "done");
    for (let d = 10; d >= 1; d -= 1) c.store.advanceClock(addDays(c.store.today(), -d));
  });
  return r;
}

type Counterpart = Parameters<Parameters<Tenants["withTenant"]>[2]>[1]["counterpart"];
const inStore = <T>(r: Rig, fn: (c: Counterpart) => T): Promise<T> => r.tenants.withTenant(r.caller.storeId, {}, async (_t, server) => fn(server.counterpart));

/** A new chat: its own connection, and its wake. */
async function chat(r: Rig): Promise<Chat> {
  const init = await rpc(r.url, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: r.client, version: "1.0.0" } }, r.auth);
  const headers = { ...r.auth, "mcp-session-id": String(init.headers.get("mcp-session-id")) };
  const send = async (name: string, args: Out): Promise<{ isError: boolean; out: Out }> => {
    const a = await rpc(r.url, "tools/call", { name, arguments: args }, headers);
    assert.equal(a.status, 200);
    const result = a.body["result"] as { isError?: boolean; structuredContent: Out };
    return { isError: result.isError === true, out: result.structuredContent };
  };
  const session = String((await send("wake", {})).out["session"]);
  assert.ok(session.length > 0);
  return { session, call: (name, args = {}) => send(name, { session, ...args }) };
}

interface Night {
  dream: string;
  date: string;
  /** The memory the night's merge made, and the two it was made from. */
  merged: string;
  from: string[];
}

/** A night run in `c`, which merges two memories; with its reflection unless told not to. */
async function night(r: Rig, c: Chat, texts: [string, string], opts: { reflect?: boolean } = {}): Promise<Night> {
  const from: string[] = await inStore(r, (x) =>
    texts.map((body) => {
      const day = x.store.livedDay();
      return x.store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.5, emotional: 0, predictive: 0.5 }, physics: { birthDay: day, lastUsedDay: day } });
    }),
  );
  const ok = async (name: string, args: Out): Promise<Out> => {
    const a = await c.call(name, args);
    assert.equal(a.isError, false, JSON.stringify(a.out));
    return a.out;
  };
  await ok("dream", { phase: "launch" });
  await ok("dream", { phase: "writer" });
  const dream = String((await ok("dream", { phase: "begin" }))["dream"]);
  const p = await ok("dream", { phase: "propose", dream, changes: [{ action: "merge", ids: from, text: `${texts[0]} (Said twice.)` }] });
  assert.ok(Array.isArray(p["made"]), JSON.stringify(p));
  const merged = String((p["made"] as { id: string }[])[0]?.id);
  await ok("dream", { phase: "journal", dream, title: "The garden", text: "I dreamed the garden folded in two." });
  if (opts.reflect !== false) {
    const reflection = String((await ok("reflect", { phase: "begin", dream }))["reflection"]);
    await ok("reflect", { phase: "finish", reflection, entry: "The garden is on my mind, and that is fine." });
  }
  const date = await inStore(r, (x) => String(x.store.dream(dream)?.date));
  // Later the same day.
  r.clock.at += 60_000;
  return { dream, date, merged, from };
}

const A: [string, string] = ["The rain barrel overflows toward the shed.", "Toward the shed is where the rain barrel overflows."];
const B: [string, string] = ["The cold frame lid sticks in the damp.", "In the damp the cold frame lid sticks."];

const state = (r: Rig, id: string): Promise<string | undefined> => inStore(r, (c) => c.store.dream(id)?.state);
/** Does the night's merge stand (true), or is it taken back (false)? */
const stands = (r: Rig, n: Night): Promise<boolean> => inStore(r, (c) => c.store.row(n.merged)?.archived === 0);

for (const [host, client] of [["claude.ai", "Anthropic/ClaudeAI"], ["ChatGPT", "openai-mcp"]] as const) {
  describe(`undo a night with no id, on ${host}`, () => {
    test("the same chat, and a later one: the night is taken back, named by its date, and the reflection and page stay", async () => {
      for (const later of [false, true]) {
        const r = await rig(client);
        const first = await chat(r);
        assert.equal((await first.call("self_page", { body: PAGE })).isError, false);
        const n = await night(r, first, A);
        const wrote = (c: Counterpart): unknown => ({ page: c.selfPage()?.body, reflection: c.store.reflections({ dreamId: n.dream }).map((x) => [x.state, x.entry]) });
        const before = await inStore(r, wrote);
        assert.equal(await stands(r, n), true);
        const u = await (later ? await chat(r) : first).call("dream", { phase: "undo" });
        assert.equal(u.isError, false, JSON.stringify(u.out));
        assert.equal(u.out["dream"], n.dream);
        assert.equal(u.out["date"], n.date);
        const said = String(u.out["said"]);
        assert.ok(said.includes(`the dream of ${n.date}`), said);
        assert.ok(said.includes(STAYS), said);
        assert.equal(await stands(r, n), false);
        assert.equal(await state(r, n.dream), "undone");
        assert.deepEqual(await inStore(r, wrote), before);
      }
    });

    test("two nights in a row: the newest goes first and the older stands; asked again, the older goes, by its own date; then none is left", async () => {
      const r = await rig(client);
      const one = await night(r, await chat(r), A);
      r.clock.at += DAY;
      const two = await night(r, await chat(r), B);
      assert.notEqual(one.date, two.date);

      const u = await (await chat(r)).call("dream", { phase: "undo" });
      assert.equal(u.out["dream"], two.dream);
      assert.ok(String(u.out["said"]).includes(two.date));
      assert.equal(await stands(r, two), false);
      assert.equal(await stands(r, one), true);

      // The newest is already undone: the next that stands is meant, and the answer says which.
      const again = await (await chat(r)).call("dream", { phase: "undo" });
      assert.equal(again.out["dream"], one.dream);
      assert.ok(String(again.out["said"]).includes(one.date));
      assert.equal(await stands(r, one), false);

      const none = await (await chat(r)).call("dream", { phase: "undo" });
      assert.equal(none.isError, true);
      assert.equal(none.out["reason"], "no-dream");
    });

    test("no night at all, and one still running: nothing is undone", async () => {
      const r = await rig(client);
      const c = await chat(r);
      assert.equal((await c.call("dream", { phase: "undo" })).out["reason"], "no-dream");
      await inStore(r, (x) => {
        const day = x.store.livedDay();
        for (const body of [...A, ...B]) x.store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.5, emotional: 0, predictive: 0.5 }, physics: { birthDay: day, lastUsedDay: day } });
      });
      await c.call("dream", { phase: "launch" });
      await c.call("dream", { phase: "writer" });
      const running = String((await c.call("dream", { phase: "begin" })).out["dream"]);
      assert.equal((await (await chat(r)).call("dream", { phase: "undo" })).out["reason"], "no-dream");
      assert.equal(await state(r, running), "begun");
    });

    test("right after a delete no night is undone; the memory comes back; then the night can be undone", async () => {
      const r = await rig(client);
      const n = await night(r, await chat(r), A);
      const c = await chat(r);
      const id = String((await c.call("remember", { text: "The spare key is under the blue flowerpot.", title: "The spare key" })).out["id"]);
      await c.call("recall", { ids: [id] });
      assert.equal((await c.call("delete_memory", { id })).out["reason"], "held");

      const u = await c.call("dream", { phase: "undo" });
      assert.equal(u.isError, true);
      assert.equal(u.out["reason"], "deleted-since");
      assert.match(String(u.out["detail"]), /delete_memory with \{id, undo: true\}/);
      assert.ok(String(u.out["detail"]).includes(`dream: ${n.dream}`));
      assert.equal(await stands(r, n), true);

      // Hours later, in that chat, it still could mean the memory; in a chat that never saw it, it means the night.
      r.clock.at += 3 * 3_600_000;
      assert.equal((await c.call("dream", { phase: "undo" })).out["reason"], "deleted-since");
      assert.equal(await stands(r, n), true);
      assert.equal((await c.call("delete_memory", { id, undo: true })).out["reason"], "released");
      assert.equal((await c.call("dream", { phase: "undo" })).out["dream"], n.dream);
      assert.equal(await stands(r, n), false);
    });

    test("a delete from before the night, or hours ago in another chat, doesn't hold the night back; one minutes ago does", async () => {
      const r = await rig(client);
      const day = await chat(r);
      const save = async (c: Chat, text: string): Promise<string> => String((await c.call("remember", { text })).out["id"]);
      const old = await save(day, "The blue kettle whistles off key.");
      await day.call("recall", { ids: [old] });
      assert.equal((await day.call("delete_memory", { id: old })).out["reason"], "held");
      r.clock.at += 60_000;
      const one = await night(r, day, A);
      assert.equal((await day.call("dream", { phase: "undo" })).out["dream"], one.dream);

      r.clock.at += DAY;
      const two = await night(r, await chat(r), B);
      const other = await chat(r);
      const gone = await save(other, "The porch light hums in the cold.");
      await other.call("recall", { ids: [gone] });
      assert.equal((await other.call("delete_memory", { id: gone })).out["reason"], "held");
      const later = await chat(r);
      assert.equal((await later.call("dream", { phase: "undo" })).out["reason"], "deleted-since");
      r.clock.at += 3_600_000;
      assert.equal((await later.call("dream", { phase: "undo" })).out["dream"], two.dream);
    });

    test("a night with no reflection is not told it has one; an id still names an older night", async () => {
      const r = await rig(client);
      const one = await night(r, await chat(r), A, { reflect: false });
      r.clock.at += DAY;
      const two = await night(r, await chat(r), B);
      const u = await (await chat(r)).call("dream", { phase: "undo", dream: one.dream });
      assert.equal(u.out["dream"], one.dream);
      const said = String(u.out["said"]);
      assert.ok(said.includes("What I wrote on my page stays.") && !said.includes("reflection"), said);
      assert.equal(await stands(r, two), true);
    });
  });
}
