/**
 * ACC2 (12-04, from Mike's reconnect at 10:44): "Not you?" on the Allow page, and the names and words around a
 * connection. Through the real doors (createApp on a socket, cookie jars, real OAuth with PKCE, mail in memory, a
 * temp root per test, a CIMD fetch that serves fixtures and never the network):
 *   - authorize, "Use a different email", sign in as someone else by the emailed link, back on the Allow page for the
 *     same client, redirect URI and state, Allow, a code, a token that is the second person's; the first person's
 *     own connection keeps working, and their web session is dead (its old cookie too);
 *   - a plain sign-out, then another person's Allow in that browser: the library's own login no longer stands in the
 *     way (it used to answer with its logout confirmation, and the app got no code);
 *   - the switch is the form's answer: no CSRF token, or another Origin, signs nobody out; a forged `next` is not read;
 *   - an expired or finished sign-in ends on "Start again from your AI", never a 500 or /account, before and after
 *     the switch;
 *   - the way back is an Allow page and nothing else under /oauth/ (no open redirect through /oauth/authorize);
 *   - Gemini, by Google's relay (`/r/` and `/a/`), is named "Gemini" on /account; a near miss is not;
 *   - the words: claude.ai's Plugins first and Customize > Connectors as the fallback, ChatGPT's Settings >
 *     Integrations > Plugins and Reconnect, and nothing says "Apps & Connectors".
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, test } from "node:test";

import * as oauth from "oauth4webapi";

import { welcomeMail, nudgeMail } from "../src/email.js";
import { connectionName, isGeminiRelay } from "../src/oauth.js";
import { RECONNECT_CHATGPT_HTML, RECONNECT_CLAUDE_HTML, SWITCH_WORDS_ANY, switchWords } from "../src/pages.js";
import { escapeHtml, safeNext } from "../src/web.js";
import { followRefresh, pressLink, rpc, tempRoot } from "./helpers.js";
import { Browser, CALLBACK, bearer, connect, csrfOf, followAllow, insecure, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const CLAUDE_AI_ID = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const CLAUDE_AI_DOC = { client_id: CLAUDE_AI_ID, client_name: "Claude", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };
const CHATGPT = JSON.parse(readFileSync(new URL("./fixtures/chatgpt-client.json", import.meta.url), "utf8")) as Record<string, unknown> & { client_id: string; redirect_uris: string[] };
/* EXP1 review: Gemini is named only at the observed path, `/r/user_bound_custom-mcp-…`, on any of the three hosts. */
const RELAY_R = "https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-gemini-app";
const RELAY_SANDBOX = "https://oauth-redirect-sandbox.googleusercontent.com/r/user_bound_custom-mcp-gemini-app";
const RELAY_TEST = "https://oauth-redirect-test.googleusercontent.com/r/user_bound_custom-mcp-gemini-app";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("acc2");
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
  r.cimd.set(CHATGPT.client_id, CHATGPT);
  return r;
}

interface Started {
  as: oauth.AuthorizationServer;
  client: oauth.Client;
  verifier: string;
  resource: string;
  redirectUri: string;
  state: string;
  allowPath: string;
  uid: string;
}

/** An app starts a sign-in in `b`: discovery, a client (a CIMD id, or registered with `register`), PKCE, authorize, up to the Allow page's address. */
async function begin(r: Rig, b: Browser, o: { clientId?: string; register?: Record<string, unknown>; redirectUri: string; state: string }): Promise<Started> {
  const issuer = new URL(r.origin);
  const as = await oauth.processDiscoveryResponse(issuer, await oauth.discoveryRequest(issuer, { algorithm: "oauth2", ...insecure }));
  let clientId = o.clientId;
  if (clientId === undefined) {
    const reg = await fetch(`${r.origin}/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: [o.redirectUri], client_name: "Claude", ...o.register }) });
    assert.equal(reg.status, 201);
    clientId = String(((await reg.json()) as Record<string, unknown>)["client_id"]);
  }
  const client: oauth.Client = { client_id: clientId, token_endpoint_auth_method: "none" };
  const verifier = oauth.generateRandomCodeVerifier();
  const resource = `${r.origin}/mcp`;
  const authz = new URL(as.authorization_endpoint!);
  authz.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: o.redirectUri,
    response_type: "code",
    scope: "memory",
    resource,
    code_challenge: await oauth.calculatePKCECodeChallenge(verifier),
    code_challenge_method: "S256",
    state: o.state,
  }).toString();
  const res = await b.go(authz.toString());
  assert.equal(res.status, 303, `authorize answered ${String(res.status)}`);
  const allowPath = new URL(res.headers.get("location")!, r.origin).pathname;
  const uid = /^\/oauth\/allow\/([A-Za-z0-9_-]+)$/.exec(allowPath)?.[1];
  assert.ok(uid !== undefined, `not an Allow page: ${allowPath}`);
  return { as, client, verifier, resource, redirectUri: o.redirectUri, state: o.state, allowPath, uid };
}

/** Allow on the page the browser is signed in to, then on to the app: its code checked against the state, and exchanged. */
async function allowAndExchange(r: Rig, b: Browser, s: Started): Promise<{ access: string; landed: URL }> {
  const page = await b.go(s.allowPath);
  assert.equal(page.status, 200);
  let res = await followAllow(b, await b.form(s.allowPath, { csrf: csrfOf(await page.text()), decision: "allow" }));
  const back = new URL(s.redirectUri);
  let loc = new URL(r.origin);
  for (let i = 0; i < 6 && res.status === 303; i++) {
    loc = new URL(res.headers.get("location")!, r.origin);
    if (loc.origin === back.origin) break;
    res = await b.go(loc.toString());
  }
  assert.equal(loc.origin + loc.pathname, back.origin + back.pathname, `ended at ${loc.toString()} (${String(res.status)})`);
  const params = oauth.validateAuthResponse(s.as, s.client, loc, s.state);
  const tokens = await oauth.processAuthorizationCodeResponse(
    s.as,
    s.client,
    await oauth.authorizationCodeGrantRequest(s.as, s.client, oauth.None(), params, s.redirectUri, s.verifier, { additionalParameters: { resource: s.resource }, ...insecure }),
  );
  return { access: tokens.access_token, landed: loc };
}

const personOf = (r: Rig, email: string): string => r.app.accounts.personByIdentity("email", email)!;
const sessionCookie = (b: Browser): [string, { v: string; path: string }] | undefined => [...b.jar].find(([k]) => k.split("|")[0] === "cp_session");

describe("ACC2: Use a different email", () => {
  test("authorize, Use a different email, sign in as B by link, the same Allow page (client, redirect URI, state), a code, B's token", async () => {
    const r = await open();
    const { code } = r.app.accounts.createInvite({ maxUses: 5 });
    // A has connected an AI in this browser before: the library's own login is A's.
    const a = await connect(r, { clientId: CLAUDE_AI_ID, email: "a@example.com", invite: code });
    const b = a.browser;
    const aSession = sessionCookie(b);
    assert.ok(aSession !== undefined, "A has a web session");

    // A new app (a registered one, as claude.ai's connector UI may make) starts a sign-in in this browser.
    const s = await begin(r, b, { redirectUri: CALLBACK, state: "keep-this-state" });
    const html = await (await b.go(s.allowPath)).text();
    const label = "claude.ai (calls itself “Claude”)";
    assert.ok(html.includes(`<p class="cp-account">You&rsquo;ll connect ${escapeHtml(label)} to <strong>a@example.com</strong>&rsquo;s memory.</p>`));
    assert.ok(html.includes('<p class="muted">Not you? <button type="submit" name="decision" value="switch">Use a different email</button></p>'));
    assert.doesNotMatch(html, /href="\/account">Not you\?/);
    // Allow is the form's first button, so Enter is still Allow; the switch is in the same CSRF-bound form.
    assert.ok(html.indexOf('value="allow"') < html.indexOf('value="switch"'));

    // The switch, with a forged `next` beside it: not read.
    const sw = await b.form(s.allowPath, { csrf: csrfOf(html), decision: "switch", next: "https://evil.example/x" });
    assert.equal(sw.status, 303);
    assert.equal(sw.headers.get("location"), `/login?next=${encodeURIComponent(s.allowPath)}`);
    assert.equal(sessionCookie(b), undefined, "the session cookie is cleared");
    // Signed out in the store, not just the cookie: A's old cookie, replayed, is no one.
    const replay = new Browser(r.origin);
    replay.jar.set(aSession[0], aSession[1]);
    assert.equal((await replay.go("/account")).headers.get("location"), "/login?next=%2Faccount");
    assert.equal((await b.go("/account")).headers.get("location"), "/login?next=%2Faccount");
    // The app's sign-in is still pending: its Allow page now asks for a sign-in, as on a first connect.
    assert.equal((await b.go(s.allowPath)).headers.get("location"), `/login?next=${encodeURIComponent(s.allowPath)}`);
    assert.ok(r.app.accounts.person(personOf(r, "a@example.com")) !== null, "A's account is untouched");

    // The sign-in form says why, naming the app as the Allow page did.
    const login = await (await b.go(sw.headers.get("location")!)).text();
    assert.ok(login.includes(`<p>${escapeHtml(switchWords(label))}</p>`));
    assert.ok(login.includes(`<input type="hidden" name="next" value="${escapeHtml(s.allowPath)}">`));
    // Only in this browser: the same address opened anywhere else names no app (an app's name is its own claim, and
    // anyone can start a sign-in and send its address around), and a stranger's first connect page is unchanged.
    for (const elsewhere of [new Browser(r.origin), (() => {
      const forged = new Browser(r.origin);
      forged.jar.set("cp_switch|/", { v: "someone-elses-uid", path: "/" });
      return forged;
    })()]) {
      const theirs = await (await elsewhere.go(sw.headers.get("location")!)).text();
      assert.doesNotMatch(theirs, /Sign in as someone else|calls itself/);
      assert.ok(theirs.includes(`<input type="hidden" name="next" value="${escapeHtml(s.allowPath)}">`));
    }

    // B signs in by the emailed link: it carries the Allow page as `next` and nothing else of the sign-in.
    const before = r.mail.sent.length;
    const signed = await signInByLink(r, b, "b@example.com", code, s.allowPath);
    const mailed = r.mail.sent.slice(before).map((m) => m.text).join("\n");
    const link = /https?:\/\/\S+/.exec(mailed)![0];
    const q = new URL(link).searchParams;
    assert.deepEqual([...q.keys()].sort(), ["next", "token"]);
    assert.equal(q.get("next"), s.allowPath);
    assert.doesNotMatch(mailed, /code_challenge|keep-this-state|redirect_uri|client_id/);
    assert.equal(signed.headers.get("location"), s.allowPath, "back on the same Allow page");

    // The Allow page now names B, for the same app.
    const bPage = await (await b.go(s.allowPath)).text();
    assert.ok(bPage.includes(`You&rsquo;ll connect ${escapeHtml(label)} to <strong>b@example.com</strong>&rsquo;s memory.`));
    const { access, landed } = await allowAndExchange(r, b, s);
    assert.equal(landed.searchParams.get("state"), "keep-this-state");
    assert.equal(landed.origin + landed.pathname, CALLBACK);

    // The token is B's; A's own connection still works.
    const caller = await r.app.oauth.authenticate(access);
    assert.equal(caller?.personId, personOf(r, "b@example.com"));
    assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(access))).status, 200);
    assert.equal((await r.app.oauth.authenticate(a.access))?.personId, personOf(r, "a@example.com"));
    assert.equal((await r.app.oauth.connections.list(personOf(r, "a@example.com"))).length, 1, "nothing new on A's page");
    assert.equal((await r.app.oauth.connections.list(personOf(r, "b@example.com"))).length, 1);

    // Done: the way back is spent.
    const again = await b.go(s.allowPath);
    assert.equal(again.status, 400);
    assert.match(await again.text(), /<h1>Start again from your AI<\/h1>/);
  });

  test("a plain sign-out, then another person's Allow in that browser: their code, not the library's logout page", async () => {
    const r = await open();
    const { code } = r.app.accounts.createInvite({ maxUses: 5 });
    const a = await connect(r, { clientId: CLAUDE_AI_ID, email: "first@example.com", invite: code });
    const acct = await (await a.browser.go("/account")).text();
    assert.equal((await a.browser.form("/logout", { csrf: csrfOf(acct) })).status, 303);
    const s = await begin(r, a.browser, { clientId: CLAUDE_AI_ID, redirectUri: CALLBACK, state: "st-plain" });
    assert.equal((await signInByLink(r, a.browser, "second@example.com", code, s.allowPath)).headers.get("location"), s.allowPath);
    const { access, landed } = await allowAndExchange(r, a.browser, s);
    assert.equal(landed.searchParams.get("state"), "st-plain");
    assert.equal((await r.app.oauth.authenticate(access))?.personId, personOf(r, "second@example.com"));
    assert.equal((await r.app.oauth.authenticate(a.access))?.personId, personOf(r, "first@example.com"));
  });

  test("the switch is the form's answer: without the CSRF token, or from another Origin, nobody is signed out", async () => {
    const r = await open();
    const b = new Browser(r.origin);
    await signInByLink(r, b, "stay@example.com", "", "/account");
    const s = await begin(r, b, { clientId: CLAUDE_AI_ID, redirectUri: CALLBACK, state: "st" });
    const html = await (await b.go(s.allowPath)).text();
    const none = await b.form(s.allowPath, { decision: "switch" });
    assert.equal(none.status, 403);
    const wrong = await b.form(s.allowPath, { csrf: "x".repeat(40), decision: "switch" });
    assert.equal(wrong.status, 403);
    const elsewhere = await b.go(s.allowPath, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", origin: "https://evil.example" }, body: new URLSearchParams({ csrf: csrfOf(html), decision: "switch" }).toString() });
    assert.equal(elsewhere.status, 403);
    // A GET can't do it either: the page is only shown.
    assert.equal((await b.go(`${s.allowPath}?decision=switch`)).status, 200);
    assert.equal((await b.go("/account")).status, 200, "still signed in");
    // Another browser, with this one's CSRF token, can't reach this sign-in at all (the library's interaction cookie).
    const other = new Browser(r.origin);
    await signInByLink(r, other, "other@example.com", "", "/account");
    const theirs = await other.form(s.allowPath, { csrf: csrfOf(html), decision: "switch" });
    assert.equal(theirs.status, 400);
    assert.equal((await other.go("/account")).status, 200, "and they stay signed in");
  });

  test("a page opened as one person does nothing once the browser is signed in as another: the Allow page's three answers, and every account form", async () => {
    const r = await open();
    const { code } = r.app.accounts.createInvite({ maxUses: 5 });
    const b = new Browser(r.origin);
    await signInByLink(r, b, "ann@example.com", code, "/account");
    const s = await begin(r, b, { clientId: CLAUDE_AI_ID, redirectUri: CALLBACK, state: "st-two" });
    const allowOfAnn = await (await b.go(s.allowPath)).text();
    assert.ok(allowOfAnn.includes("ann@example.com"));
    const ofAnn = csrfOf(await (await b.go("/account")).text());
    // In another tab, the same browser is now Ben's.
    assert.equal((await b.form("/logout", { csrf: ofAnn })).status, 303);
    await signInByLink(r, b, "ben@example.com", code, "/account");
    const ben = personOf(r, "ben@example.com");
    const before = JSON.stringify(r.app.accounts.person(ben));

    for (const decision of ["allow", "deny", "switch"]) {
      const res = await b.form(s.allowPath, { csrf: csrfOf(allowOfAnn), decision });
      assert.equal(res.status, 403, decision);
      assert.match(await res.text(), /opened for a different account than the one signed in now\. Nothing was changed/);
    }
    assert.equal((await r.app.oauth.connections.list(ben)).length, 0, "nothing joined Ben's memory");

    const forms: [string, Record<string, string>][] = [
      ["/account/delete", { when: "now", confirm: "ben@example.com" }], ["/account/keep", {}], ["/account/export", {}], ["/account/export-readable", {}],
      ["/account/timezone", { tz: "Europe/Berlin" }], ["/account/disconnect", { id: "any" }], ["/account/setup-done", {}], ["/logout", {}],
    ];
    for (const [path, fields] of forms) assert.equal((await b.form(path, { csrf: ofAnn, ...fields })).status, 403, path);
    assert.equal(JSON.stringify(r.app.accounts.person(ben)), before);

    // Opened again, both pages are Ben's, and work.
    const mine = await (await b.go("/account")).text();
    assert.equal((await b.form("/account/timezone", { csrf: csrfOf(mine), tz: "Europe/Berlin" })).status, 303);
    assert.ok((await (await b.go(s.allowPath)).text()).includes("ben@example.com"));
    const { access } = await allowAndExchange(r, b, s);
    assert.equal((await r.app.oauth.authenticate(access))?.personId, ben);
  });

  test("an expired or finished sign-in ends on 'Start again from your AI', never a 500 or /account, before and after the switch", async () => {
    const r = await open();
    const b = new Browser(r.origin);
    await signInByLink(r, b, "late@example.com", "", "/account");
    // Expired before the switch: the page, and a switch from a page left open, both say start again; still signed in.
    const s = await begin(r, b, { clientId: CLAUDE_AI_ID, redirectUri: CALLBACK, state: "st" });
    const html = await (await b.go(s.allowPath)).text();
    await (await r.app.oauth.provider.Interaction.find(s.uid))!.destroy();
    for (const res of [await b.go(s.allowPath), await b.form(s.allowPath, { csrf: csrfOf(html), decision: "switch" })]) {
      assert.equal(res.status, 400);
      const text = await res.text();
      assert.match(text, /<h1>Start again from your AI<\/h1>/);
      assert.match(text, /you&#39;re done\. If not, go back to your AI \(claude\.ai, ChatGPT or Gemini\) and connect Counterparts again\./);
    }
    assert.equal((await b.go("/account")).status, 200, "a dead sign-in signs nobody out");

    // Expired after the switch: the sign-in form still works, says it plainly, and the sign-in lands on the clear page.
    const t = await begin(r, b, { clientId: CLAUDE_AI_ID, redirectUri: CALLBACK, state: "st2" });
    const page = await (await b.go(t.allowPath)).text();
    const sw = await b.form(t.allowPath, { csrf: csrfOf(page), decision: "switch" });
    assert.equal(sw.status, 303);
    await (await r.app.oauth.provider.Interaction.find(t.uid))!.destroy();
    const login = await (await b.go(sw.headers.get("location")!)).text();
    assert.ok(login.includes(`<p>${escapeHtml(SWITCH_WORDS_ANY)}</p>`));
    const signed = await signInByLink(r, b, "late2@example.com", "", t.allowPath);
    assert.equal(signed.headers.get("location"), t.allowPath);
    const end = await b.go(t.allowPath);
    assert.equal(end.status, 400);
    assert.match(await end.text(), /Start again from your AI/);
  });

  test("the way back is an Allow page and nothing else under /oauth/: no open redirect", async () => {
    assert.equal(safeNext("/oauth/allow/AbC_123-xyz"), "/oauth/allow/AbC_123-xyz");
    assert.equal(safeNext("/oauth/allow/abc?x=1"), "/oauth/allow/abc", "bare: no query");
    assert.equal(safeNext("/oauth/allow/abc#x"), "/oauth/allow/abc", "bare: no fragment");
    for (const bad of [
      "/oauth/authorize?client_id=evil&redirect_uri=https%3A%2F%2Fevil.example%2Fcb&response_type=code",
      "/oauth/token",
      "/oauth/allow/",
      "/oauth/allow/abc/x",
      "/oauth/allow/abc/../../authorize?client_id=evil",
      "/oauth/allow/%2e%2e/%2e%2e/authorize",
      "/oauth/register",
      "https://evil.example/oauth/allow/abc",
      "//evil.example/oauth/allow/abc",
    ]) {
      assert.equal(safeNext(bad), "/account", bad);
    }
    // Through the door: a sign-in asked with an /oauth/authorize `next` lands on /account, not at the app's redirect.
    const r = await open();
    const b = new Browser(r.origin);
    const evil = `/oauth/authorize?client_id=${encodeURIComponent(CLAUDE_AI_ID)}&redirect_uri=${encodeURIComponent(CALLBACK)}&response_type=code&scope=memory`;
    const form = await (await b.go(`/login?next=${encodeURIComponent(evil)}`)).text();
    assert.ok(form.includes('<input type="hidden" name="next" value="/account">'));
    assert.doesNotMatch(form, /Sign in as someone else/);
    await b.form("/login", { csrf: csrfOf(form), email: "redir@example.com", invite: "", tz: "UTC", next: evil });
    const link = /https?:\/\/\S+/.exec(r.mail.sent.at(-1)!.text)![0];
    assert.equal(new URL(link).searchParams.get("next"), "/account");
    assert.equal((await pressLink(b, link.replace(/next=[^&]*/, `next=${encodeURIComponent(evil)}`))).headers.get("location"), "/account");
  });
});

describe("ACC2: names and words", () => {
  test("Gemini by Google's relay at /r/ or /a/user_bound_custom-mcp- on the three hosts (whatever it calls itself), named Gemini on /account; near misses are not", async () => {
    for (const ok of [[RELAY_R], [RELAY_SANDBOX], [RELAY_TEST], [RELAY_R, RELAY_SANDBOX, RELAY_TEST], ["https://oauth-redirect.googleusercontent.com:443/r/user_bound_custom-mcp-x"], ["https://oauth-redirect.googleusercontent.com/a/user_bound_custom-mcp-x"], [RELAY_R, "https://oauth-redirect.googleusercontent.com/a/user_bound_custom-mcp-gemini-app"]]) {
      assert.ok(isGeminiRelay("abc", ok), ok.join(" "));
    }
    for (const bad of [
      ["https://oauth-redirect.googleusercontent.com:8443/r/x"],
      ["https://user@oauth-redirect.googleusercontent.com/r/x"],
      ["https://:pw@oauth-redirect.googleusercontent.com/r/x"],
      ["http://oauth-redirect.googleusercontent.com/r/x"],
      ["https://oauth-redirect.googleusercontent.com/b/x"],
      ["https://1.2.3.4.bc.googleusercontent.com/r/x"],
      [RELAY_R, "https://evil.example/r/x"],
      ["https://oauth-redirect.googleusercontent.com/r/someone-elses-project"],
      ["https://oauth-redirect.googleusercontent.com/a/someone-elses-project"],
      [],
    ]) {
      assert.equal(isGeminiRelay("abc", bad), false, bad.join(" "));
    }
    // EXP1: the name plays no part (anyone can type it); where the codes go is the whole rule.
    assert.equal(connectionName("abc", [RELAY_SANDBOX], "Gemini?"), "Gemini", "any name, or none, on the relay");
    assert.equal(connectionName("abc", [RELAY_SANDBOX]), "Gemini");
    assert.equal(connectionName("abc", ["https://evil.example/r/x"], "Google"), "evil.example (calls itself “Google”)", "the name alone is nothing");
    assert.equal(isGeminiRelay("https://x.example/doc", [RELAY_SANDBOX]), false, "never a CIMD client");

    const r = await open();
    const { code } = r.app.accounts.createInvite();
    const b = new Browser(r.origin);
    await signInByLink(r, b, "gem@example.com", code, "/account");
    const s = await begin(r, b, { redirectUri: RELAY_SANDBOX, state: "g", register: { client_name: "Google", redirect_uris: [RELAY_SANDBOX, RELAY_R, RELAY_TEST] } });
    await allowAndExchange(r, b, s);
    const html = await (await b.go("/account")).text();
    const rows = [...html.matchAll(/<li><strong>([^<]+)<\/strong> <span class="muted">/g)].map((m) => m[1]);
    assert.deepEqual(rows, ["Gemini"]);
    assert.doesNotMatch(html, /oauth-redirect|calls itself/);
  });

  test("the words: Plugins first for claude.ai, Settings > Integrations > Plugins for ChatGPT, Reconnect on a signed-out row; no Apps & Connectors", async () => {
    const r = await open();
    const email = "words@example.com";
    const c = await connect(r, { clientId: CLAUDE_AI_ID, email });
    await connect(r, { clientId: CHATGPT.client_id, redirectUri: CHATGPT.redirect_uris[0]!, signIn: (b, next) => signInByLink(r, b, email, "", next) });
    const personId = personOf(r, email);
    // Both signed out (their tokens expired), as OB1's and ACC1's tests do.
    for (const g of await r.app.oauth.connections.list(personId)) r.app.oauth.store.db.run("UPDATE oidc SET expires_at = ? WHERE grant_id = ? AND model IN ('AccessToken', 'RefreshToken')", Date.now() - 1000, g.id);
    const html = await (await c.browser.go("/account")).text();
    assert.ok(html.includes(`<p class="cp-dead">Not working: <a href="#setup">connect again</a>. ${RECONNECT_CLAUDE_HTML}</p>`));
    assert.ok(html.includes(`<p class="cp-dead">Not working: <a href="#chatgpt">connect again</a>. ${RECONNECT_CHATGPT_HTML}</p>`));
    // claude.ai: Plugins first, Customize > Connectors the fallback, in the row and in the steps.
    assert.ok(RECONNECT_CLAUDE_HTML.indexOf("claude.ai/plugins") < RECONNECT_CLAUDE_HTML.indexOf("Customize &gt; Connectors"));
    const setup = html.slice(html.indexOf('<section class="cp-wiz" id="setup">'), html.indexOf('<section class="cp-wiz" id="chatgpt">'));
    assert.ok(setup.indexOf("https://claude.ai/plugins") < setup.indexOf("Customize &gt; Connectors"));
    assert.ok(setup.includes("click <strong>Reconnect</strong> beside Counterparts"));
    // ChatGPT: Settings > Integrations > Plugins, Counterparts > Reconnect, the new tab.
    const gpt = html.slice(html.indexOf('<section class="cp-wiz" id="chatgpt">'), html.indexOf('<section class="cp-wiz" id="gemini">'));
    assert.ok(gpt.includes("<strong>Settings &gt; Integrations &gt; Plugins</strong>, then <strong>Counterparts &gt; Reconnect &gt; Continue to Counterparts</strong>. The sign-in opens in a new tab"));
    // Nowhere the old names: not on the page, not in the two emails (which link to the page and name no menu).
    const mails = [welcomeMail(r.origin, "https://u.example/stop"), nudgeMail(r.origin, "https://u.example/stop")];
    for (const text of [html, ...mails.flatMap((m) => [m.text, m.html])]) {
      assert.doesNotMatch(text, /Apps (&amp;|&|and) Connectors/i);
    }
    for (const m of mails) assert.doesNotMatch(m.text, /Connectors|Integrations/);
  });
});
