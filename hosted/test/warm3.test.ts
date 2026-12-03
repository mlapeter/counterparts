/**
 * WARM3 (2026-12-03): the hosted dashboard's home for a new person, through the real doors (createApp, a socket,
 * cookie jars, claude.ai's connect over OAuth; mail in memory; a temp root per test). The page draws its top block
 * from a meta tag and one view, so each case reads both as served and hands them to the page's own words
 * (`pages/home/sections/start.js#startWords`, DOM-free):
 *   - not connected: `counterparts-ai` = none, no store yet (409): "Your memory is ready", "Connect your AI";
 *   - connected, never chatted: `claude`, a hello once, no store yet: "Claude is ready to remember you", "Open Claude";
 *   - connected with memories: "Claude remembers N things about you", the newest few (each opens its card), the hint;
 *   - the starter notes a store is born with are not counted in N, nor listed;
 *   - hosted wears the warm look; the local page keeps its own.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

import { HOSTED_HOST, LOCAL_HOST, pageFor } from "../../src/adapters/dashboard/web/respond.js";
import { tempRoot } from "./helpers.js";
import { Browser, connect, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const CLAUDE_AI_ID = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const CLAUDE_AI_DOC = { client_id: CLAUDE_AI_ID, client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };

interface Words {
  eyebrow: string | null;
  heading: string;
  line: string | null;
  button: { label: string; href: string } | null;
  hint: string | null;
}
interface StartModule {
  startWords(x: { ai: string | null; hello: boolean; count: number }): Words;
  statCards(hero: { day: number; newToday: number; memories: number }): [string, string][];
}
// The page's own module (plain JS, served to the browser as is).
const startPath = new URL("../../src/adapters/dashboard/web/pages/home/sections/start.js", import.meta.url).href;
const start = (await import(startPath)) as StartModule;

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("warm3");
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

/** What the page reads: its meta tags (as served) and the home's one view. */
async function look(b: Browser): Promise<{ html: string; ai: string | null; hello: boolean; overview: { status: number; body: Record<string, unknown> } }> {
  const page = await b.go("/dashboard/");
  assert.equal(page.status, 200);
  const html = await page.text();
  const ai = /<meta name="counterparts-ai" content="([^"]+)">/.exec(html)?.[1] ?? null;
  const hello = /<meta name="counterparts-welcome" content="hello">/.test(html);
  const res = await b.go("/dashboard/api/overview");
  return { html, ai, hello, overview: { status: res.status, body: (await res.json()) as Record<string, unknown> } };
}

/** The words the page draws for what it was served (app.js: a 409 is nothing remembered yet). */
function wordsFor(l: Awaited<ReturnType<typeof look>>): Words {
  const count = l.overview.status === 409 ? 0 : ((l.overview.body["hero"] as { memories: number }).memories);
  return start.startWords({ ai: l.ai, hello: l.hello, count });
}

function storeOf(r: Rig, b: Browser): string {
  const personId = r.app.accounts.sessionPerson(b.jar.get("cp_session|/")?.v ?? null)!;
  return r.app.accounts.person(personId)!.storeId!;
}

/** Memories written as a chat would (the tenant's own queue), a few ms apart so "newest" has an order. */
async function write(r: Rig, storeId: string, bodies: readonly string[]): Promise<void> {
  await r.app.tenants.withTenant(storeId, { timeZone: "America/Denver" }, (t, server) =>
    t.serial(async () => {
      const store = server.counterpart.store;
      const day = store.livedDay();
      for (const body of bodies) {
        store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 }, physics: { birthDay: day, lastUsedDay: day } });
        await new Promise((res) => setTimeout(res, 3));
      }
    }),
  );
}

describe("WARM3: the hosted home's top, through the real door", () => {
  test("not connected: 'Your memory is ready' and one button, Connect your AI (the setup); the warm look", async () => {
    const r = await open();
    const me = new Browser(r.origin);
    await signInByLink(r, me, "new@example.com", "", "/account");
    const l = await look(me);
    assert.equal(l.ai, "none");
    assert.equal(l.hello, false);
    assert.match(l.html, /<html lang="en" data-theme="warm">/);
    // No store yet: a look doesn't create one, and the page draws its top block at nothing remembered.
    assert.equal(l.overview.status, 409);
    const w = wordsFor(l);
    assert.equal(w.heading, "Your memory is ready");
    assert.equal(w.line, "Connect it to your AI to start.");
    assert.deepEqual(w.button, { label: "Connect your AI", href: "/account" });
    assert.equal(w.hint, null);
    assert.equal(w.eyebrow, null);
    // The setup is where the button goes.
    assert.match(await (await me.go("/account")).text(), /<h1>Connect your AI<\/h1>/);
  });

  test("connected, never chatted: 'Claude is ready to remember you', Open Claude, say hi; the welcome folded in, once", async () => {
    const r = await open();
    const me = new Browser(r.origin);
    await signInByLink(r, me, "ready@example.com", "", "/account");
    await connect(r, { browser: me, clientId: CLAUDE_AI_ID, signIn: async () => assert.fail("already signed in") });
    const first = await look(me);
    assert.equal(first.ai, "claude");
    assert.equal(first.hello, true);
    const w = wordsFor(first);
    assert.equal(w.eyebrow, "Welcome! Your memory is connected.");
    assert.equal(w.heading, "Claude is ready to remember you");
    assert.deepEqual(w.button, { label: "Open Claude", href: "https://claude.ai/new" });
    assert.equal(w.hint, "Say hi, and tell it something about you.");
    // The next visit: the same words without the hello.
    const again = await look(me);
    assert.equal(again.hello, false);
    assert.equal(wordsFor(again).eyebrow, null);
    assert.equal(wordsFor(again).heading, "Claude is ready to remember you");
  });

  test("connected with memories: 'Claude remembers N things about you', the newest three (each opens its card), the hint", async () => {
    const r = await open();
    const me = new Browser(r.origin);
    await signInByLink(r, me, "known@example.com", "", "/account");
    await connect(r, { browser: me, clientId: CLAUDE_AI_ID, signIn: async () => assert.fail("already signed in") });
    const bodies = ["Sam is planning a camping trip in June.", "Anna's 40th birthday is on the 14th.", "Sam is learning to make sourdough.", "Sam's dog Juniper is afraid of the vacuum."];
    await write(r, storeOf(r, me), bodies);
    const l = await look(me);
    assert.equal(l.overview.status, 200);
    const hero = l.overview.body["hero"] as { memories: number; starter: number; day: number; newToday: number };
    assert.equal(hero.memories, 4);
    const w = wordsFor(l);
    assert.equal(w.heading, "Claude remembers 4 things about you");
    assert.deepEqual(w.button, { label: "Open Claude", href: "https://claude.ai/new" });
    assert.equal(w.hint, "Try asking: “What do you remember about me?”");
    const newest = l.overview.body["newest"] as { id: string; text: string }[];
    assert.deepEqual(newest.map((m) => m.text), [bodies[3], bodies[2], bodies[1]]);
    // Each is a link to its memory: the card's view answers for it.
    const card = await me.go(`/dashboard/api/memory?id=${encodeURIComponent(newest[0]!.id)}`);
    assert.equal(card.status, 200);
    // One thing remembered is "1 thing".
    assert.equal(start.startWords({ ai: "claude", hello: false, count: 1 }).heading, "Claude remembers 1 thing about you");
    // The cards: every memory is new today, so "new today" would only repeat the top; day one has no day card.
    assert.deepEqual(start.statCards(hero), hero.day >= 1 ? [[`Day ${String(hero.day + 1)}`, "since your first conversation"]] : []);
    assert.deepEqual(start.statCards({ day: 4, newToday: 2, memories: 30 }), [["Day 5", "since your first conversation"], ["2 new today", "remembered since this morning"]]);
  });

  test("the starter notes a store is born with are not counted in N, nor listed", async () => {
    const r = await open();
    const me = new Browser(r.origin);
    await signInByLink(r, me, "starter@example.com", "", "/account");
    await connect(r, { browser: me, clientId: CLAUDE_AI_ID, signIn: async () => assert.fail("already signed in") });
    // The store opened (as a first chat would), nothing written yet: only its starter notes.
    await write(r, storeOf(r, me), []);
    const l = await look(me);
    assert.equal(l.overview.status, 200);
    const hero = l.overview.body["hero"] as { memories: number; starter: number };
    assert.ok(hero.starter > 0, "the store was born with starter notes (else this proves nothing)");
    assert.equal(hero.memories, 0);
    assert.deepEqual(l.overview.body["newest"], []);
    assert.equal(wordsFor(l).heading, "Claude is ready to remember you");
    // And beside a lived memory, N is the lived one only.
    await write(r, storeOf(r, me), ["Sam takes her coffee black."]);
    const after = await look(me);
    assert.equal((after.overview.body["hero"] as { memories: number }).memories, 1);
    assert.deepEqual((after.overview.body["newest"] as { text: string }[]).map((m) => m.text), ["Sam takes her coffee black."]);
    assert.equal(wordsFor(after).heading, "Claude remembers 1 thing about you");
  });

  test("other AIs by name, an unknown client as 'Your AI' with no button, and no tag shows no button", () => {
    assert.deepEqual(start.startWords({ ai: "chatgpt", hello: false, count: 3 }).button, { label: "Open ChatGPT", href: "https://chatgpt.com/" });
    assert.equal(start.startWords({ ai: "gemini", hello: false, count: 3 }).heading, "Gemini remembers 3 things about you");
    const other = start.startWords({ ai: "other", hello: true, count: 2 });
    assert.equal(other.heading, "Your AI remembers 2 things about you");
    assert.equal(other.button, null);
    assert.equal(other.eyebrow, "Welcome! Your memory is connected.");
    assert.equal(start.startWords({ ai: null, hello: false, count: 0 }).button, null);
    // Signed out after using it: the count stays, the button connects again.
    const back = start.startWords({ ai: "none", hello: false, count: 7 });
    assert.equal(back.heading, "Your AI remembers 7 things about you");
    assert.deepEqual(back.button, { label: "Connect your AI", href: "/account" });
  });

  test("the look is the host's: hosted warm, local glow (and the local page is otherwise as it was)", () => {
    const raw = '<html lang="en" data-theme="glow">\n<meta name="counterparts-host" content="local">\n<script type="module" src="/app.js"></script>';
    assert.match(pageFor(raw, HOSTED_HOST, false), /data-theme="warm"/);
    assert.equal(pageFor(raw, LOCAL_HOST, true), raw);
  });
});
