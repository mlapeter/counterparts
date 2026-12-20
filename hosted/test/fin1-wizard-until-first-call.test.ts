/**
 * FIN1 (12-11): the setup steps stay until the first tool call. Through the real doors (createApp on a socket, cookie
 * jars, a real OAuth connect, real `/mcp` calls; mail in memory; a temp root per test):
 *   - connected, no tool call on record: /account opens on the wizard of the AI they connected, past its Allow step
 *     (step 2 for claude.ai and ChatGPT, step 5 for Gemini, whose Allow is step 4), "Connected to <AI> ✓" above it, the
 *     other AIs in the closed "Connect another AI" fold; /dashboard/ carries the one-line banner to /account;
 *   - an authenticated call that isn't a tool call (`tools/list`) changes nothing; the first `tools/call` (any tool, a wake
 *     not required) brings the connected page and takes the banner away;
 *   - someone already in use, Claude Code alone (no steps page) and an AI connected twice: as before / the first one.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

import { hooksEnv } from "../src/main.js";
import { HOOKS_VERSION, HOOKS_WAKE_PATH } from "../src/hooks-door.js";
import { FINISH_SETUP_BANNER, LAST_SEEN_SINCE, unfinishedSetup } from "../src/pages.js";
import type { ConnectionView } from "../src/pages.js";
import { readFileSync } from "node:fs";

import type { AppOptions } from "../src/app.js";
import { rpc, tempRoot } from "./helpers.js";
import { Browser, CLAUDE_CODE_CIMD, CLAUDE_CODE_CIMD_URL, bearer, connect, firstCall, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const CLAUDE_AI_ID = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const CLAUDE_AI_DOC = { client_id: CLAUDE_AI_ID, client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };
const CHATGPT = JSON.parse(readFileSync(new URL("./fixtures/chatgpt-client.json", import.meta.url), "utf8")) as Record<string, unknown> & { client_id: string; redirect_uris: string[] };
const GEMINI_RELAY = "https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-1234567890abcdef-counterparts_ai";

interface StartModule {
  startWords(x: { ai: string | null; hello: boolean; count: number; setup?: boolean }): { finish: { label: string; href: string } | null };
}
const start = (await import(new URL("../../src/adapters/dashboard/web/pages/home/sections/start.js", import.meta.url).href)) as StartModule;

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("fin1");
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

async function open(extra: Partial<AppOptions> = {}): Promise<Rig> {
  // The plugin's optional step and the hooks door are on, so the tests can see the one and flip with the other.
  const r = await rig(tmp.root, { ...hooksEnv({ HOSTED_HOOKS_DOOR: "1", HOSTED_HOOKS_PLUGIN_DOWNLOAD: "1" }).options, ...extra });
  closers.push(() => r.close());
  r.cimd.set(CLAUDE_AI_ID, CLAUDE_AI_DOC);
  r.cimd.set(CHATGPT.client_id, CHATGPT);
  r.cimd.set(CLAUDE_CODE_CIMD_URL, CLAUDE_CODE_CIMD);
  return r;
}

const section = (html: string, id: string): string => {
  const from = html.indexOf(`<section class="cp-wiz" id="${id}"`);
  assert.ok(from >= 0, id);
  return html.slice(from, html.indexOf("</section>", from));
};
const wizardIds = (html: string): string[] => [...html.matchAll(/<section class="cp-wiz" id="([^"]+)"/g)].map((m) => m[1]!);
const fold = (html: string): string => html.slice(html.indexOf('<details id="connect-another">'), html.indexOf('<details id="your-account">'));
const text = (html: string): string => html.replace(/<(script|style)[\s\S]*?<\/\1>/g, "").replace(/<[^>]+>/g, " ").replace(/&rsquo;/g, "’").replace(/&#10003;/g, "\u2713").replace(/\s+/g, " ");
function noIdTwice(html: string): void {
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]!);
  assert.deepEqual(ids.filter((x, i) => ids.indexOf(x) !== i), [], "no id served twice");
}
const tag = (html: string): boolean => /<meta name="counterparts-setup" content="unfinished">/.test(html);

/** What the dashboard says for this browser: whether the tag is there, and the line the page draws from it. */
async function dashboard(b: Browser): Promise<{ tagged: boolean; finish: { label: string; href: string } | null }> {
  const page = await b.go("/dashboard/");
  assert.equal(page.status, 200);
  const html = await page.text();
  const ai = /<meta name="counterparts-ai" content="([^"]+)">/.exec(html)?.[1] ?? null;
  return { tagged: tag(html), finish: start.startWords({ ai, hello: false, count: 0, setup: tag(html) }).finish };
}

describe("FIN1: the steps stay until the first tool call", () => {
  test("claude.ai connected, no tool call: the wizard opens after Allow, the others sit in the fold; the dashboard has the banner; a tools/list changes nothing; the first tool call ends both", async () => {
    const r = await open();
    const c = await connect(r, { clientId: CLAUDE_AI_ID, email: "claude@example.com", invite: r.app.accounts.createInvite().code });
    const b = c.browser;
    const html = await (await b.go("/account")).text();
    assert.match(html, /<h1>Finish setting up<\/h1>/);
    assert.doesNotMatch(html, /<h1>Your account<\/h1>|<h1>Connect your AI<\/h1>/);
    assert.match(text(html), /Connected to claude\.ai ✓ A few steps left to finish setup\./);
    // The claude.ai wizard opens on step 2 (index 1); step 1 is the done one. Its steps, plugin included, are there once.
    assert.ok(html.includes('<section class="cp-wiz" id="setup" data-from="1">'));
    assert.deepEqual(wizardIds(html), ["setup", "chatgpt", "gemini"]);
    assert.ok(section(html, "setup").includes("Let Claude use it without asking"));
    assert.doesNotMatch(html, /data-from="[02-9]"/);
    // The fold: closed, the other two AIs with their tabs; no step's copy box or id twice.
    const f = fold(html);
    assert.ok(f.startsWith('<details id="connect-another"><summary>Connect another AI</summary>'));
    assert.ok(f.includes('<a href="#chatgpt">ChatGPT</a>') && f.includes('<a href="#gemini">Gemini') && !f.includes('<a href="#setup">'));
    assert.ok(!f.includes('<section class="cp-wiz" id="setup"'));
    assert.equal(html.split('id="cp-mcp"').length - 1, 1);
    assert.equal(html.split('id="plugin"').length - 1, 1, "the plugin step once");
    noIdTwice(html);
    // The connections, the settings in the closed fold, and no connected-page "Connect another" before the steps.
    assert.ok(html.indexOf('id="setup"') < html.indexOf("<h2>Connected AIs</h2>") && html.indexOf("<h2>Connected AIs</h2>") < html.indexOf('<details id="connect-another">'));
    assert.match(html, /<details id="your-account"><summary>Your account<\/summary>/);
    assert.match(html, /<a href="\/account" aria-current="page">Set up<\/a>/);

    const d = await dashboard(b);
    assert.equal(d.tagged, true);
    assert.deepEqual(d.finish, { label: "A few steps left to finish setup →", href: "/account" });
    assert.equal(FINISH_SETUP_BANNER, "A few steps left to finish setup");

    // An authenticated request that is not a tool call (what claude.ai sends right after Allow) leaves both as they were.
    const listed = await rpc(`${r.origin}/mcp`, "tools/list", {}, bearer(c.access));
    assert.equal(listed.status, 200);
    assert.match(await (await b.go("/account")).text(), /<h1>Finish setting up<\/h1>/);
    assert.equal((await dashboard(b)).tagged, true);

    // The first tool call, any tool (a wake isn't needed): the connected page, the steps in the fold, no banner.
    await firstCall(r, c);
    const after = await (await b.go("/account")).text();
    assert.match(after, /<h1>Your account<\/h1>/);
    assert.doesNotMatch(after, /Finish setting up|data-from=/);
    assert.deepEqual(wizardIds(after), ["setup", "chatgpt", "gemini"]);
    assert.ok(fold(after).includes('<section class="cp-wiz" id="setup">'));
    assert.match(after, /<a href="\/account" aria-current="page">Settings<\/a>/);
    noIdTwice(after);
    const gone = await dashboard(b);
    assert.equal(gone.tagged, false);
    assert.equal(gone.finish, null);
  });

  test("ChatGPT connected, no tool call: its wizard opens on step 2, claude.ai and Gemini in the fold", async () => {
    const r = await open();
    const c = await connect(r, { clientId: CHATGPT.client_id, redirectUri: CHATGPT.redirect_uris[0]!, email: "gpt@example.com", invite: r.app.accounts.createInvite().code });
    const html = await (await c.browser.go("/account")).text();
    assert.match(text(html), /Connected to ChatGPT ✓/);
    assert.ok(html.includes('<section class="cp-wiz" id="chatgpt" data-from="1">'));
    assert.ok(section(html, "chatgpt").includes("Tell ChatGPT to use it"));
    const f = fold(html);
    assert.ok(f.includes('<section class="cp-wiz" id="setup">') && f.includes('<section class="cp-wiz" id="gemini">') && !f.includes('id="chatgpt"'));
    assert.ok(f.includes('<a href="#setup">claude.ai</a>') && !f.includes('<a href="#chatgpt">'));
    assert.equal(html.split('id="plugin"').length - 1, 1, "the plugin step once, in the claude.ai wizard of the fold");
    noIdTwice(html);
    assert.equal((await dashboard(c.browser)).tagged, true);
    await firstCall(r, c);
    assert.match(await (await c.browser.go("/account")).text(), /<h1>Your account<\/h1>/);
    assert.equal((await dashboard(c.browser)).tagged, false);
  });

  test("Gemini connected, no tool call: its wizard opens past its Allow step (step 5 of 6)", async () => {
    const r = await open();
    const c = await connect(r, { redirectUri: GEMINI_RELAY, email: "gem@example.com", invite: r.app.accounts.createInvite().code });
    const html = await (await c.browser.go("/account")).text();
    assert.match(text(html), /Connected to Gemini ✓/);
    assert.ok(html.includes('<section class="cp-wiz" id="gemini" data-from="4">'));
    const steps = [...section(html, "gemini").matchAll(/<h3 class="cp-step-h"><span class="cp-num">(\d)<\/span> ([^<]+)<\/h3>/g)].map((m) => `${m[1]!} ${m[2]!}`);
    assert.equal(steps[3], "4 Sign in and allow");
    assert.equal(steps[4], "5 Let Gemini use it without asking");
    const f = fold(html);
    assert.ok(f.includes('id="setup"') && f.includes('id="chatgpt"') && !f.includes('id="gemini"'));
    noIdTwice(html);
    assert.equal((await dashboard(c.browser)).tagged, true);
    await firstCall(r, c);
    assert.equal((await dashboard(c.browser)).tagged, false);
  });

  test("two AIs connected, no tool call: the first one connected has the steps", async () => {
    const r = await open();
    const email = "two@example.com";
    await connect(r, { clientId: CLAUDE_AI_ID, email, invite: r.app.accounts.createInvite().code });
    const second = await connect(r, { clientId: CHATGPT.client_id, redirectUri: CHATGPT.redirect_uris[0]!, signIn: (b, next) => signInByLink(r, b, email, "", next) });
    const html = await (await second.browser.go("/account")).text();
    assert.match(text(html), /Connected to claude\.ai ✓/);
    assert.ok(html.includes('<section class="cp-wiz" id="setup" data-from="1">'));
    assert.ok(!html.includes('data-from="1">\n<h2>In ChatGPT') && !fold(html).includes('id="setup"'));
    // ChatGPT made older than claude.ai: now it is the first.
    const personId = r.app.accounts.personByIdentity("email", email)!;
    const gpt = (await r.app.oauth.connections.list(personId)).find((g) => g.client === "ChatGPT")!;
    r.app.oauth.store.db.run("UPDATE oidc SET payload = json_set(payload, '$.iat', ?) WHERE model = 'Grant' AND key = ?", Math.floor(Date.now() / 1000) - 3 * 24 * 3600, gpt.id);
    assert.ok((await (await second.browser.go("/account")).text()).includes('<section class="cp-wiz" id="chatgpt" data-from="1">'));
  });

  test("someone already in use, Claude Code alone, and a signed-out connection: the pages as they were", async () => {
    const r = await open();
    // Already in use: a tool call on record from the day it was connected.
    const used = await connect(r, { clientId: CLAUDE_AI_ID, email: "used@example.com", invite: r.app.accounts.createInvite().code });
    await firstCall(r, used);
    const usedHtml = await (await used.browser.go("/account")).text();
    assert.match(usedHtml, /<h1>Your account<\/h1>/);
    assert.doesNotMatch(usedHtml, /Finish setting up|data-from=/);
    assert.equal((await dashboard(used.browser)).tagged, false);
    // Claude Code alone has no steps page: the connected page, no banner, though it has made no call.
    const code = await connect(r, { clientId: CLAUDE_CODE_CIMD_URL, redirectUri: "http://localhost/callback", email: "cc@example.com", invite: r.app.accounts.createInvite().code });
    const ccHtml = await (await code.browser.go("/account")).text();
    assert.match(ccHtml, /<h1>Your account<\/h1>/);
    assert.doesNotMatch(ccHtml, /Finish setting up|data-from=/);
    assert.equal((await dashboard(code.browser)).tagged, false);
  });

  test("a connection that signed out is not 'connected': the setup page as before", async () => {
    const r = await open();
    const c = await connect(r, { clientId: CLAUDE_AI_ID, email: "dead@example.com", invite: r.app.accounts.createInvite().code });
    const personId = r.app.accounts.personByIdentity("email", "dead@example.com")!;
    const [g] = await r.app.oauth.connections.list(personId);
    r.app.oauth.store.db.run("DELETE FROM oidc WHERE grant_id = ? AND model IN ('AccessToken', 'RefreshToken')", g!.id);
    const html = await (await c.browser.go("/account")).text();
    assert.match(html, /<h1>Connect your AI<\/h1>/);
    assert.doesNotMatch(html, /data-from=/);
  });

  test("the rule itself: live, known host with a steps page, no call; the oldest wins", () => {
    const row = (o: Partial<ConnectionView> & { client: string }): ConnectionView => ({ id: o.client, createdAt: 1, lastUsedAt: null, active: true, ...o });
    const claude = row({ client: "claude.ai", kind: "claude" });
    assert.deepEqual(unfinishedSetup([claude], null), { host: "setup", client: "claude.ai" });
    assert.equal(unfinishedSetup([claude], "2026-12-11"), null, "a tool call on record");
    assert.equal(unfinishedSetup([{ ...claude, active: false }], null), null, "signed out");
    assert.equal(unfinishedSetup([row({ client: "Claude Code", kind: "claude" })], null), null, "no steps page");
    assert.equal(unfinishedSetup([row({ client: "example.com" })], null), null, "an app we don't know");
    assert.equal(unfinishedSetup([], null), null);
    const older = row({ client: "ChatGPT", kind: "chatgpt", createdAt: 0 });
    assert.deepEqual(unfinishedSetup([claude, older], null), { host: "chatgpt", client: "ChatGPT" });
    assert.deepEqual(unfinishedSetup([row({ client: "Gemini", kind: "gemini" })], null), { host: "gemini", client: "Gemini" });
  });

  test("the page's scripts: the wizard opens on its data-from step, and the tabs touch only the wizards they name", async () => {
    const r = await open();
    const c = await connect(r, { clientId: CLAUDE_AI_ID, email: "js@example.com", invite: r.app.accounts.createInvite().code });
    const html = await (await c.browser.go("/account")).text();
    assert.ok(html.includes('w.getAttribute("data-from")'));
    assert.ok(html.includes('tw=ws.filter(function(w){return ids.indexOf(w.id)>=0})'));
    // The wizard's own heading shows beside the fold's tabs (the tabs hide the headings of the wizards they switch between only).
    assert.ok((await (await c.browser.go("/account")).text()).includes("<h2>In claude.ai</h2>"));
  });
  test("a person made before last_seen_on was recorded (null, live grant) sees the connected pages and no dashboard line; one made after it does see the steps", async () => {
    // The app's clock (the person's created_at) starts before the cutoff and moves past it; a connect needs no more than that.
    const clock = { t: LAST_SEEN_SINCE - 5 * 24 * 3600 * 1000 };
    const r = await open({ now: () => clock.t });
    const old = await connect(r, { clientId: CLAUDE_AI_ID, email: "old@example.com", invite: r.app.accounts.createInvite().code });
    const personId = r.app.accounts.personByIdentity("email", "old@example.com")!;
    assert.ok(r.app.accounts.person(personId)!.createdAt < LAST_SEEN_SINCE);
    assert.equal(r.app.accounts.lastSeenOn(personId), null, "no tool call on record, a live grant");
    for (const t of [clock.t, LAST_SEEN_SINCE + 3 * 24 * 3600 * 1000]) {
      clock.t = t;
      const html = await (await old.browser.go("/account")).text();
      assert.match(html, /<h1>Your account<\/h1>/);
      assert.doesNotMatch(html, /Finish setting up|data-from=/);
      assert.equal((await dashboard(old.browser)).tagged, false);
      // And sign-in lands on the dashboard, as it always did.
      assert.equal((await old.browser.go("/")).headers.get("location"), "/dashboard/");
    }
    // Someone made after the cutoff, the same way, is in the state.
    const fresh = await connect(r, { clientId: CLAUDE_AI_ID, email: "fresh@example.com", invite: r.app.accounts.createInvite().code });
    assert.match(await (await fresh.browser.go("/account")).text(), /<h1>Finish setting up<\/h1>/);
    assert.equal((await dashboard(fresh.browser)).tagged, true);
  });

  test("a wake through the hooks door is a call on record, but (DIR1) only the first remember flips both pages", async () => {
    const r = await open();
    const c = await connect(r, { clientId: CLAUDE_AI_ID, email: "door@example.com", invite: r.app.accounts.createInvite().code });
    const personId = r.app.accounts.personByIdentity("email", "door@example.com")!;
    assert.match(await (await c.browser.go("/account")).text(), /<h1>Finish setting up<\/h1>/);
    assert.equal((await dashboard(c.browser)).tagged, true);
    const made = r.app.accounts.hooksKeys.issue(personId, "test");
    assert.ok(made.ok);
    const res = await fetch(`${r.origin}${HOOKS_WAKE_PATH}`, { method: "POST", headers: { "content-type": "application/json", ...bearer(made.key) }, body: JSON.stringify({ v: HOOKS_VERSION, event: "UserPromptSubmit", budgetMs: 5000 }) });
    assert.equal(res.status, 200);
    assert.notEqual(r.app.accounts.lastSeenOn(personId), null, "the day is on record");
    // DIR1 (12-20): for an account made from DIR1's day, a wake alone leaves the steps; the first remember ends them.
    assert.match(await (await c.browser.go("/account")).text(), /<h1>Finish setting up<\/h1>/);
    await firstCall(r, c);
    assert.match(await (await c.browser.go("/account")).text(), /<h1>Your account<\/h1>/);
    assert.equal((await dashboard(c.browser)).tagged, false);
  });

  test("sign-in lands on /account while the setup is unfinished, and on the dashboard after the first call", async () => {
    const r = await open();
    const email = "land@example.com";
    const c = await connect(r, { clientId: CLAUDE_AI_ID, email, invite: r.app.accounts.createInvite().code });
    // Signed in, the bare address and /login: the account page, where the steps are.
    assert.equal((await c.browser.go("/")).headers.get("location"), "/account");
    assert.equal((await c.browser.go("/login")).headers.get("location"), "/account?from=signed-in");
    // A fresh browser signing in by link lands there too.
    const other = new Browser(r.origin);
    assert.equal((await signInByLink(r, other, email, "", "/account")).headers.get("location"), "/account");
    await firstCall(r, c);
    assert.equal((await c.browser.go("/")).headers.get("location"), "/dashboard/");
    assert.equal((await signInByLink(r, new Browser(r.origin), email, "", "/account")).headers.get("location"), "/dashboard/");
  });

  test("ChatGPT or Gemini first: the plugin offer is an h2 in settings (once), not a step in the claude.ai wizard in the fold; claude.ai first: in its wizard", async () => {
    const r = await open();
    const gpt = await connect(r, { clientId: CHATGPT.client_id, redirectUri: CHATGPT.redirect_uris[0]!, email: "pg@example.com", invite: r.app.accounts.createInvite().code });
    const html = await (await gpt.browser.go("/account")).text();
    assert.equal(html.split('id="plugin"').length - 1, 1);
    assert.match(html, /<h2 id="plugin">/);
    assert.ok(html.indexOf('<details id="your-account">') < html.indexOf('<h2 id="plugin">'), "in the account fold's settings");
    assert.ok(!section(html, "setup").includes('id="plugin"') && !html.includes('<div class="cp-optional">'));
    const claude = await connect(r, { clientId: CLAUDE_AI_ID, email: "pc@example.com", invite: r.app.accounts.createInvite().code });
    const ch = await (await claude.browser.go("/account")).text();
    assert.match(ch, /<h3 id="plugin">/);
    assert.doesNotMatch(ch, /<h2 id="plugin">/);
  });
});
