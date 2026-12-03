/**
 * WARM3b (2026-12-03): the hosted home's follow-ups, through the real doors (createApp, a socket, cookie jars,
 * claude.ai's connect over OAuth, `/mcp`'s remember; mail in memory; a temp root per test):
 *   - no button, no hint: an AI we don't know, or no tag, shows neither;
 *   - the newest lists each thread once: a memory updated by a newer one (it stays live, faded) isn't listed beside it;
 *   - hosted's `/api/overview` is the warm home's four parts, with the same count, newest, feelings and map the
 *     whole view has over the same store;
 *   - the first-chat page's re-check: `/api/meta` is a 409 until the first chat, then answers (the page reloads on
 *     that; the browser half is the preview's, `preview-dashboard.ts`).
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { Dashboard } from "../../src/adapters/dashboard/index.js";
import { holdForRemoval } from "../../src/core/removal-hold.js";
import { HOSTED_HOST, LOCAL_HOST, viewReply } from "../../src/adapters/dashboard/web/respond.js";
import { tenantDir } from "../src/tenants.js";
import { tempRoot, tool } from "./helpers.js";
import { Browser, bearer, connect, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const CLAUDE_AI_ID = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const CLAUDE_AI_DOC = { client_id: CLAUDE_AI_ID, client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };

interface StartModule {
  startWords(x: { ai: string | null; hello: boolean; count: number }): { button: { label: string; href: string } | null; hint: string | null; heading: string };
}
const startPath = new URL("../../src/adapters/dashboard/web/pages/home/sections/start.js", import.meta.url).href;
const start = (await import(startPath)) as StartModule;

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("warm3b");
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
  return r;
}

function storeOf(r: Rig, b: Browser): string {
  const personId = r.app.accounts.sessionPerson(b.jar.get("cp_session|/")?.v ?? null)!;
  return r.app.accounts.person(personId)!.storeId!;
}

/** Signed in, claude.ai connected, a chat session open on `/mcp`. */
async function chatting(r: Rig, email: string): Promise<{ me: Browser; say: (args: Record<string, unknown>) => Promise<Record<string, unknown>> }> {
  const me = new Browser(r.origin);
  await signInByLink(r, me, email, "", "/account");
  const c = await connect(r, { browser: me, clientId: CLAUDE_AI_ID, signIn: async () => assert.fail("already signed in") });
  const url = `${r.origin}/mcp`;
  const session = String((await tool(url, "wake", {}, bearer(c.access)))["session"]);
  return {
    me,
    say: async (args) => {
      const out = await tool(url, "remember", { session, ...args }, bearer(c.access));
      assert.equal(out["stored"], true, JSON.stringify(out));
      // A few ms apart, so "newest" has an order.
      await new Promise((res) => setTimeout(res, 5));
      return out;
    },
  };
}

describe("WARM3b: the hosted home's follow-ups, through the real door", () => {
  test("no button, no hint: an AI we don't know, or no tag, shows neither; a known AI shows both", () => {
    for (const ai of ["other", null]) {
      for (const count of [0, 4]) {
        const w = start.startWords({ ai, hello: false, count });
        assert.equal(w.button, null, `${String(ai)} ${String(count)}`);
        assert.equal(w.hint, null, `${String(ai)} ${String(count)}`);
      }
    }
    assert.equal(start.startWords({ ai: "other", hello: false, count: 4 }).heading, "Your AI remembers 4 things about you");
    const claude = start.startWords({ ai: "claude", hello: false, count: 4 });
    assert.deepEqual(claude.button, { label: "Open Claude", href: "https://claude.ai/new" });
    assert.equal(claude.hint, "Try asking: “What do you remember about me?”");
  });

  test("the newest lists each thread once: a memory a newer one updated isn't listed beside it", async () => {
    const r = await open();
    const { me, say } = await chatting(r, "thread@example.com");
    const ids: string[] = [];
    for (const text of ["Sam is planning a camping trip to the Bob Marshall in June.", "Anna's 40th birthday is on the 14th.", "Sam is learning to make sourdough; the second loaf came out flat.", "Sam's dog Juniper is afraid of the vacuum cleaner."]) {
      ids.push(String((await say({ text }))["id"]));
    }
    const juniper = ids[3]!;
    const update = String((await say({ text: "Sam's dog Juniper is not afraid of the vacuum cleaner any more; she sleeps through it now.", updates: juniper }))["id"]);
    // The update settled as `changed`: the older memory stays live (faded), the newer holds over it (else this
    // proves nothing about a repeat).
    await r.app.tenants.withTenant(storeOf(r, me), { timeZone: "America/Denver" }, (t, server) =>
      t.serial(async () => {
        const store = server.counterpart.store;
        assert.equal(store.row(juniper)?.archived, 0);
        const pair = store.contradictionsOf([juniper]).get(juniper)?.find((p) => p.state === "settled");
        assert.equal(pair?.over, juniper);
        assert.equal(pair?.holds, update);
      }),
    );
    const res = await me.go("/dashboard/api/overview");
    assert.equal(res.status, 200);
    const body = (await res.json()) as { newest: { id: string; text: string }[]; hero: { memories: number } };
    assert.deepEqual(body.newest.map((m) => m.id), [update, ids[2], ids[1]]);
    assert.ok(!body.newest.some((m) => /is afraid of the vacuum/.test(m.text)), JSON.stringify(body.newest));
    // Each still opens its card.
    assert.equal((await me.go(`/dashboard/api/memory?id=${encodeURIComponent(body.newest[0]!.id)}`)).status, 200);
    // The newer one deleted in a chat (on its hold, HD1): the older is the thread's current version again.
    await r.app.tenants.withTenant(storeOf(r, me), { timeZone: "America/Denver" }, (t, server) =>
      t.serial(async () => {
        assert.equal(holdForRemoval(server.counterpart.store, update).ok, true);
      }),
    );
    const held = (await (await me.go("/dashboard/api/overview")).json()) as { newest: { id: string }[] };
    assert.deepEqual(held.newest.map((m) => m.id), [juniper, ids[2], ids[1]]);
  });

  test("hosted's overview is the warm home's four parts, the same as the whole view's over the same store", async () => {
    const r = await open();
    const { me, say } = await chatting(r, "parts@example.com");
    await say({ text: "Ben is training for a half marathon in April.", feelings: ["proud"] });
    await say({ text: "Ben's knee hurts after long runs; he is seeing a physio on Friday." });
    const gone = String((await say({ text: "Ben's spare key is under the blue flowerpot." }))["id"]);
    const put = String((await say({ text: "Ben's old running shoes went to the charity shop." }))["id"]);
    // One deleted in a chat (on its hold, HD1), one put away (archived): neither is counted or listed, by either view.
    const storeId = storeOf(r, me);
    await r.app.tenants.withTenant(storeId, { timeZone: "America/Denver" }, (t, server) =>
      t.serial(async () => {
        assert.equal(holdForRemoval(server.counterpart.store, gone).ok, true);
        server.counterpart.store.archive(put, "test");
      }),
    );
    const served = (await (await me.go("/dashboard/api/overview")).json()) as Record<string, unknown>;
    assert.deepEqual(Object.keys(served).sort(), ["feelings", "hero", "map", "newest"]);
    // The whole view (the local home's), read over the same store as the hosted door reads it.
    const whole = await r.app.tenants.withTenant(storeId, { timeZone: "America/Denver" }, (t) =>
      t.serial(async () => {
        const look = Dashboard.open({ dir: join(tenantDir(r.app.tenants.root, storeId), "store"), timeZone: "America/Denver" });
        try {
          const at = new URL("/api/overview", "http://dashboard.invalid");
          return {
            local: JSON.parse(viewReply(at, look.source, LOCAL_HOST)!.body!) as Record<string, unknown>,
            hosted: JSON.parse(viewReply(at, look.source, HOSTED_HOST)!.body!) as Record<string, unknown>,
          };
        } finally {
          look.close();
        }
      }),
    );
    for (const k of ["hero", "newest", "feelings", "map"]) assert.deepEqual(whole.hosted[k], whole.local[k], k);
    assert.deepEqual(served, whole.hosted);
    assert.equal((served["hero"] as { memories: number }).memories, 2);
    assert.ok((served["feelings"] as { carrying: number }).carrying >= 1);
  });

  test("the first-chat page's re-check: /api/meta says empty until the first chat, then answers the store", async () => {
    const r = await open();
    const me = new Browser(r.origin);
    await signInByLink(r, me, "first@example.com", "", "/account");
    const c = await connect(r, { browser: me, clientId: CLAUDE_AI_ID, signIn: async () => assert.fail("already signed in") });
    // What the page asks each time it looks again (app.js#untilTheFirstChat): no store yet is `{ empty: true }`
    // (WALK3), and a look, however often, creates nothing.
    for (let i = 0; i < 2; i++) {
      const before = await me.go("/dashboard/api/meta");
      assert.equal(before.status, 200);
      assert.equal(((await before.json()) as { empty?: boolean }).empty, true);
    }
    assert.equal((await me.go("/dashboard/api/overview")).status, 409);
    const url = `${r.origin}/mcp`;
    const session = String((await tool(url, "wake", {}, bearer(c.access)))["session"]);
    await tool(url, "remember", { session, text: "Ben's first chat: he keeps bees on the roof." }, bearer(c.access));
    const after = await me.go("/dashboard/api/meta");
    assert.equal(after.status, 200);
    // Where the page's pulse starts: the log's newest event, so its first tick doesn't take every event as news.
    const meta = (await after.json()) as { lastSeq: number; empty: boolean };
    assert.equal(meta.empty, false);
    const activity = (await (await me.go("/dashboard/api/activity?limit=40&sinceSeq=0")).json()) as { lastSeq: number };
    assert.ok(meta.lastSeq > 0);
    assert.ok(meta.lastSeq >= activity.lastSeq);
    assert.deepEqual(((await (await me.go(`/dashboard/api/activity?limit=40&sinceSeq=${String(meta.lastSeq)}`)).json()) as { events: unknown[] }).events, []);
    const overview = (await (await me.go("/dashboard/api/overview")).json()) as { hero: { memories: number } };
    assert.equal(overview.hero.memories, 1);
  });
});
