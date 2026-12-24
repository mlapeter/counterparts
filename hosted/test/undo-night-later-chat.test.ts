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
  /** The server stopped and started again on the same files. */
  restart(): Promise<void>;
}
type Out = Record<string, unknown>;
interface Chat {
  session: string;
  call(name: string, args?: Out): Promise<{ isError: boolean; out: Out }>;
}

async function rig(client: string): Promise<Rig> {
  const clock = { at: Date.UTC(2026, 10, 3, 12) };
  const caller: Caller = { personId: "person-a", storeId: storeId(), timeZone: "UTC" };
  const token = randomBytes(24).toString("base64url");
  let stop = async (): Promise<void> => {};
  const start = async (): Promise<{ url: string; tenants: Tenants }> => {
    const tenants = new Tenants({ root: join(tmp.root, "tenants"), embedder: null, spawner: () => ({ pid: 4242 }), storeClock: () => clock.at });
    const server = createHostedServer({ tenants, publicOrigin: "https://app.counterparts.ai", authenticate: async (t) => (t === token ? caller : null) });
    const { base, close } = await listen(server);
    stop = async () => {
      await close();
      await tenants.closeAll();
    };
    return { url: `${base}/mcp`, tenants };
  };
  closers.push(() => stop());
  const r: Rig = {
    ...(await start()),
    caller,
    auth: { authorization: `Bearer ${token}` },
    clock,
    client,
    restart: async () => {
      await stop();
      Object.assign(r, await start());
    },
  };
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

/** Memories lived today, written as an account with a past has them. */
const put = (r: Rig, texts: string[]): Promise<string[]> =>
  inStore(r, (x) =>
    texts.map((body) => {
      const day = x.store.livedDay();
      return x.store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.5, emotional: 0, predictive: 0.5 }, physics: { birthDay: day, lastUsedDay: day } });
    }),
  );

/** A night run in `c`, which merges two memories; with its reflection unless told not to, and `finish`'s other fields. */
async function night(r: Rig, c: Chat, texts: [string, string], opts: { reflect?: boolean; finish?: Out | ((made: string) => Out); dreaming?: () => Promise<void>; writer?: () => Promise<void>; during?: (reflection: string) => Promise<void> } = {}): Promise<Night> {
  const from = await put(r, texts);
  const ok = async (name: string, args: Out): Promise<Out> => {
    const a = await c.call(name, args);
    assert.equal(a.isError, false, JSON.stringify(a.out));
    return a.out;
  };
  await ok("dream", { phase: "launch" });
  await ok("dream", { phase: "writer" });
  await opts.writer?.();
  const dream = String((await ok("dream", { phase: "begin" }))["dream"]);
  await opts.dreaming?.();
  const p = await ok("dream", { phase: "propose", dream, changes: [{ action: "merge", ids: from, text: `${texts[0]} (Said twice.)` }] });
  assert.ok(Array.isArray(p["made"]), JSON.stringify(p));
  const merged = String((p["made"] as { id: string }[])[0]?.id);
  await ok("dream", { phase: "journal", dream, title: "The garden", text: "I dreamed the garden folded in two." });
  if (opts.reflect !== false) {
    const reflection = String((await ok("reflect", { phase: "begin", dream }))["reflection"]);
    await opts.during?.(reflection);
    await ok("reflect", { phase: "finish", reflection, entry: "The garden is on my mind, and that is fine.", ...(typeof opts.finish === "function" ? opts.finish(merged) : opts.finish) });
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
        assert.ok(said.endsWith("My reflection stays."), said);
        assert.equal(await stands(r, n), false);
        assert.equal(await state(r, n.dream), "undone");
        assert.deepEqual(await inStore(r, wrote), before);
      }
    });

    test("two nights in a row: the newest goes, and asked again at once, after a restart or days later, the older stands until it is named", async () => {
      const r = await rig(client);
      const one = await night(r, await chat(r), A);
      r.clock.at += DAY;
      const two = await night(r, await chat(r), B);
      assert.notEqual(one.date, two.date);

      const c = await chat(r);
      const u = await c.call("dream", { phase: "undo" });
      assert.equal(u.out["dream"], two.dream);
      assert.ok(String(u.out["said"]).includes(two.date));
      assert.equal(await stands(r, two), false);

      const refused = async (chat: Chat): Promise<void> => {
        const a = await chat.call("dream", { phase: "undo" });
        assert.equal(a.isError, true);
        assert.equal(a.out["reason"], "already-undone");
        const detail = String(a.out["detail"]);
        assert.ok(detail.includes(`The dream of ${two.date} is already undone`), detail);
        assert.ok(detail.includes(`the dream of ${one.date}`) && detail.includes(`dream: ${one.dream}`), detail);
        assert.equal(await stands(r, one), true);
      };
      await refused(c);
      await refused(await chat(r));
      await r.restart();
      await refused(await chat(r));
      r.clock.at += 11 * 60_000;
      await refused(await chat(r));
      r.clock.at += 3 * DAY;
      await refused(await chat(r));

      const named = await (await chat(r)).call("dream", { phase: "undo", dream: one.dream });
      assert.equal(named.out["dream"], one.dream);
      assert.ok(String(named.out["said"]).includes(one.date));
      assert.equal(await stands(r, one), false);
      const none = await (await chat(r)).call("dream", { phase: "undo" });
      assert.equal(none.out["reason"], "already-undone");
      assert.match(String(none.out["detail"]), /No other night is left to undo/);
    });

    test("with its id, the night before goes at once; a memory deleted after an undo is still what \"undo that\" means", async () => {
      const r = await rig(client);
      const one = await night(r, await chat(r), A);
      r.clock.at += DAY;
      const two = await night(r, await chat(r), B);
      const c = await chat(r);
      assert.equal((await c.call("dream", { phase: "undo" })).out["dream"], two.dream);
      const id = String((await c.call("remember", { text: "The blue kettle whistles off key." })).out["id"]);
      await c.call("recall", { ids: [id] });
      r.clock.at += 1_000;
      assert.equal((await c.call("delete_memory", { id })).out["reason"], "held");
      const that = await c.call("dream", { phase: "undo" });
      assert.equal(that.out["reason"], "deleted-since");
      assert.equal(await stands(r, one), true);
      assert.equal((await c.call("dream", { phase: "undo", dream: one.dream })).out["dream"], one.dream);
      assert.equal(await stands(r, one), false);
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
      assert.equal((await (await chat(r)).call("dream", { phase: "undo" })).out["reason"], "night-under-way");
      assert.equal(await state(r, running), "begun");
    });

    test("while tonight's sorting runs, from its launch to its reflection, no id undoes nothing; an id names an older night; one that crashed lets go", async () => {
      const r = await rig(client);
      const zero = await night(r, await chat(r), ["The mill pond froze at the edges.", "At the edges the mill pond froze."]);
      r.clock.at += DAY;
      const one = await night(r, await chat(r), A);
      r.clock.at += DAY;
      const tonight = await chat(r);
      const other = await chat(r);
      let asked = 0;
      const refused = async (): Promise<void> => {
        for (const c of [tonight, other]) {
          const a = await c.call("dream", { phase: "undo" });
          assert.equal(a.out["reason"], "night-under-way", JSON.stringify(a.out));
          asked += 1;
        }
        assert.equal(await stands(r, one), true);
      };
      const two = await night(r, tonight, B, { writer: refused, dreaming: refused, during: refused });
      assert.equal(asked, 6);
      assert.equal(await stands(r, two), true);

      // The next night crashes part way: while it could still be running, only an id undoes; then it is passed over.
      r.clock.at += DAY;
      await inStore(r, (x) => {
        const day = x.store.livedDay();
        for (const body of ["Wren sanded the garden bench.", "The gate latch rusts shut."]) x.store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.5, emotional: 0, predictive: 0.5 }, physics: { birthDay: day, lastUsedDay: day } });
      });
      const crashed = await chat(r);
      const launch = await crashed.call("dream", { phase: "launch" });
      assert.equal(launch.isError, false, JSON.stringify(launch.out));
      const later = await chat(r);
      const at = await later.call("dream", { phase: "undo" });
      assert.equal(at.out["reason"], "night-under-way");
      assert.ok(String(at.out["detail"]).includes(`dream: ${two.dream}`), JSON.stringify(at.out));
      const begun = await crashed.call("dream", { phase: "begin" });
      assert.equal(begun.isError, false, JSON.stringify(begun.out));
      // Not even by its own id: it is still being written.
      assert.equal((await later.call("dream", { phase: "undo", dream: String(begun.out["dream"]) })).out["reason"], "night-under-way");
      r.clock.at += 29 * 60_000;
      assert.equal((await later.call("dream", { phase: "undo" })).out["reason"], "night-under-way");
      assert.equal((await later.call("dream", { phase: "undo", dream: zero.dream })).out["dream"], zero.dream);
      r.clock.at += 2 * 60_000;
      assert.equal((await later.call("dream", { phase: "undo" })).out["dream"], two.dream);
      assert.equal(await stands(r, one), true);
    });

    test("a newer night left half-done with changes: no id undoes nothing and names both; its id undoes it, and then nothing older is taken for it", async () => {
      const r = await rig(client);
      const one = await night(r, await chat(r), A);
      r.clock.at += DAY;
      const from = await put(r, B);
      const c = await chat(r);
      await c.call("dream", { phase: "launch" });
      const half = String((await c.call("dream", { phase: "begin" })).out["dream"]);
      const p = await c.call("dream", { phase: "propose", dream: half, changes: [{ action: "merge", ids: from, text: `${B[0]} (Said twice.)` }] });
      const merged = String((p.out["made"] as { id: string }[])[0]?.id);
      const halfStands = (): Promise<boolean> => inStore(r, (x) => x.store.row(merged)?.archived === 0);
      const halfDate = await inStore(r, (x) => String(x.store.dream(half)?.date));
      r.clock.at += 31 * 60_000;

      const later = await chat(r);
      const u = await later.call("dream", { phase: "undo" });
      assert.equal(u.isError, true);
      assert.equal(u.out["reason"], "night-unfinished");
      const detail = String(u.out["detail"]);
      for (const part of [halfDate, `dream: ${half}`, one.date, `dream: ${one.dream}`]) assert.ok(detail.includes(part), detail);
      assert.deepEqual([await halfStands(), await stands(r, one)], [true, true]);

      // Named, it is undone; asked again with no id, it is the one already undone.
      assert.equal((await later.call("dream", { phase: "undo", dream: half })).out["dream"], half);
      const again = await later.call("dream", { phase: "undo" });
      assert.equal(again.out["reason"], "already-undone");
      assert.ok(String(again.out["detail"]).includes(`The dream of ${halfDate} is already undone`), JSON.stringify(again.out));
      assert.deepEqual([await halfStands(), await stands(r, one)], [false, true]);
    });

    test("a reflection asked for on an undone night is told it was undone", async () => {
      const r = await rig(client);
      const c = await chat(r);
      const n = await night(r, c, A, { reflect: false });
      await c.call("dream", { phase: "undo" });
      const a = await c.call("reflect", { phase: "begin", dream: n.dream });
      assert.equal(a.isError, true);
      assert.match(JSON.stringify(a.out), /That dream was undone/);
    });

    test("a night launched and never begun lets go too", async () => {
      const r = await rig(client);
      const one = await night(r, await chat(r), A);
      r.clock.at += DAY;
      const c = await chat(r);
      await c.call("dream", { phase: "launch" });
      assert.equal((await c.call("dream", { phase: "undo" })).out["reason"], "night-under-way");
      r.clock.at += 31 * 60_000;
      assert.equal((await c.call("dream", { phase: "undo" })).out["dream"], one.dream);
    });

    test("what the reflection added to the memory the night made goes with it, and is not said to stay", async () => {
      const added: [string, (made: string) => Out][] = [
        ["a feeling", (id) => ({ feelings: [{ id, core: "happy", emotion: "glad", strength: 0.5 }] })],
        ["a mark", (id) => ({ about: [{ id, about: "us", why: "They tend that corner together." }] })],
      ];
      for (const [what, finish] of added) {
        const r = await rig(client);
        const n = await night(r, await chat(r), A, { finish });
        const had = await inStore(r, (x) => (x.store.feelingsOn([n.merged]).get(n.merged) ?? []).length > 0 || x.store.row(n.merged)?.about === "us");
        assert.equal(had, true, what);
        const said = String((await (await chat(r)).call("dream", { phase: "undo" })).out["said"]);
        assert.equal(await stands(r, n), false);
        assert.ok(said.endsWith("My reflection stays, except what it added to a memory that night had made."), `${what}: ${said}`);
      }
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

    test("what stays is said by the parts the night had, and each does stay: a feeling, a pair settled, a page", async () => {
      const page = { text: PAGE.replace("A quiet week", "A wet week") };
      const cases: [string, { feel?: boolean; settle?: boolean; page?: boolean }][] = [
        ["My reflection stays, with what it changed, and so does my page.", { feel: true, page: true }],
        ["My reflection stays, with what it changed.", { settle: true }],
        ["My reflection stays and so does my page.", { page: true }],
      ];
      for (const [sentence, had] of cases) {
        const r = await rig(client);
        const c = await chat(r);
        const [x, y] = (await Promise.all(["Wren fixed the greenhouse door today.", "The heron came back to the mill pond."].map((text) => c.call("remember", { text })))).map((a) => String(a.out["id"])) as [string, string];
        const n = await night(r, c, A, {
          during: async (reflection) => {
            if (had.settle !== true) return;
            const a = await c.call("reflect", { phase: "settle", reflection, holds: y, over: x, how: "changed", why: "The newer one says how it stands now." });
            assert.equal(a.isError, false, JSON.stringify(a.out));
          },
          finish: { cites: [x], ...(had.feel === true ? { feelings: [{ id: x, core: "happy", emotion: "glad", strength: 0.5 }] } : {}), ...(had.page === true ? { page: { ...page, cites: [x] } } : {}) },
        });
        const kept = (k: Counterpart): unknown => ({ page: k.selfPage()?.body, feelings: k.store.feelingsOn([x]).get(x) ?? [], pair: k.store.contradictionBetween(x, y)?.state });
        const before = (await inStore(r, kept)) as { page?: string; feelings: unknown[]; pair?: string };
        assert.deepEqual([before.page !== undefined, before.feelings.length > 0, before.pair === "settled"], [had.page === true, had.feel === true, had.settle === true]);
        const said = String((await (await chat(r)).call("dream", { phase: "undo" })).out["said"]);
        assert.equal(await stands(r, n), false);
        assert.ok(said.endsWith(sentence), `${sentence} / ${said}`);
        assert.deepEqual(await inStore(r, kept), before);
      }
    });

    test("a night with no reflection is not told it has one; an id still names an older night", async () => {
      const r = await rig(client);
      const one = await night(r, await chat(r), A, { reflect: false });
      r.clock.at += DAY;
      const two = await night(r, await chat(r), B);
      const u = await (await chat(r)).call("dream", { phase: "undo", dream: one.dream });
      assert.equal(u.out["dream"], one.dream);
      const said = String(u.out["said"]);
      assert.ok(said.endsWith("as a record that it happened."), said);
      assert.equal(await stands(r, two), true);
    });

    test("a night whose day's end wrote the page, with no reflection: only the page is said", async () => {
      const r = await rig(client);
      const day = await chat(r);
      await day.call("remember", { text: "Wren fixed the greenhouse door today." });
      r.clock.at += DAY;
      const c = await chat(r);
      await night(r, c, A, {
        reflect: false,
        writer: async () => {
          const a = await c.call("self_page", { body: PAGE });
          assert.equal(a.isError, false, JSON.stringify(a.out));
        },
      });
      const said = String((await (await chat(r)).call("dream", { phase: "undo" })).out["said"]);
      assert.ok(said.endsWith("What I wrote on my page that night stays."), said);
      assert.equal(await inStore(r, (x) => x.selfPage()?.body), PAGE);
    });
  });
}
