/**
 * GM1 (2026-12-02): Google Gemini connects to the hosted connector, through the real hosted door
 * (`createApp` on a free port, real OAuth, real `/mcp`), as a Gemini-shaped client:
 *
 *   - Gemini's web app registers by DCR (client_name "Google") and comes back through Google's
 *     relay, `https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-...`, which
 *     redirects on to another Google origin; its `state` is long (Phone saw over 1,024 chars);
 *   - gemini-cli registers with the body its source builds (`registerClient` in
 *     packages/core/src/mcp/oauth-provider.ts, read 2026-12-02): `token_endpoint_auth_method: none`,
 *     `scope: ''` when it has none, a `http://localhost:<port>/oauth/callback` redirect.
 *
 * What GM1 changed, each pinned here:
 *   1. Allow, Deny and every other end of a sign-in answer 200 with a meta refresh to the resume,
 *      never a redirect, so the Allow page's CSP is `form-action 'self'` (Chrome holds a form's whole
 *      redirect chain to it, and Google's relay redirects on);
 *   2. a GET authorize naming only OIDC scopes (`openid profile email`, what Google's guide says to
 *      expect), or none, asks for `memory`; a refresh naming only those is narrowed to `memory`;
 *      anything else without `memory` is still refused;
 *   3. registration drops `scope` and answers every client `none`, with no secret; a Basic header at
 *      the token endpoint is read as the client's id alone.
 *
 * Hermetic: a temp data root per test, removed after; an in-memory mailer; a CIMD fetch that serves
 * nothing; a stub spawner. No network, no live store.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

import * as oauth from "oauth4webapi";

import { followRefresh, refreshTarget, rpc, tempRoot } from "./helpers.js";
import { GEMINI_ALLOW_NAME, allowName, connectionName, isGeminiRelay } from "../src/oauth.js";
import { Browser, bearer, csrfOf, insecure, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("gm1");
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

const PROJECT = "user_bound_custom-mcp-1234567890abcdef-counterparts_ai";
const RELAY = `https://oauth-redirect.googleusercontent.com/r/${PROJECT}`;
const RELAYS = [RELAY, `https://oauth-redirect-sandbox.googleusercontent.com/r/${PROJECT}`, `https://oauth-redirect-test.googleusercontent.com/r/${PROJECT}`];
/** A long state with every character a form or query could mangle: `+`, `%2B`, `/`, `=`, a space. */
const STATE = `${"Gx9/+=".repeat(600)}%2B a+b/c==`;

async function open(): Promise<Rig> {
  const r = await rig(tmp.root);
  closers.push(() => r.close());
  return r;
}

async function register(r: Rig, body: Record<string, unknown>): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${r.origin}/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

/** Gemini's web app, as Phone saw it register (client_name "Google", the relay), method `none`. */
async function registerGemini(r: Rig, extra: Record<string, unknown> = {}): Promise<string> {
  const reg = await register(r, { client_name: "Google", redirect_uris: RELAYS, grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none", ...extra });
  assert.equal(reg.status, 201, JSON.stringify(reg.body));
  return String(reg.body["client_id"]);
}

interface AtAllow {
  as: oauth.AuthorizationServer;
  resource: string;
  verifier: string;
  allowPath: string;
  allowHtml: string;
  allowCsp: string;
  browser: Browser;
}

/** The 401, discovery, authorize (`scope` null: no parameter), sign-up by link: up to the Allow page. */
async function toAllow(r: Rig, clientId: string, email: string, scope: string | null, redirect = RELAY, state = STATE): Promise<AtAllow> {
  const unauth = await rpc(`${r.origin}/mcp`, "tools/list");
  assert.equal(unauth.status, 401);
  const pointer = /resource_metadata="([^"]+)"/.exec(String(unauth.headers.get("www-authenticate")))![1]!;
  const prm = (await (await fetch(pointer)).json()) as { resource: string; authorization_servers: string[] };
  const issuer = new URL(prm.authorization_servers[0]!);
  const as = await oauth.processDiscoveryResponse(issuer, await oauth.discoveryRequest(issuer, { algorithm: "oauth2", ...insecure }));
  const verifier = oauth.generateRandomCodeVerifier();
  const authz = new URL(as.authorization_endpoint!);
  authz.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirect,
    response_type: "code",
    ...(scope === null ? {} : { scope }),
    resource: prm.resource,
    code_challenge: await oauth.calculatePKCECodeChallenge(verifier),
    code_challenge_method: "S256",
    state,
  }).toString();
  const browser = new Browser(r.origin);
  let res = await browser.go(authz.toString());
  assert.equal(res.status, 303, `authorize answered ${String(res.status)}: ${await res.clone().text()}`);
  const allowPath = new URL(res.headers.get("location")!, r.origin).pathname;
  assert.match(allowPath, /^\/oauth\/allow\//);
  res = await browser.go(allowPath);
  assert.equal(res.status, 303, "not signed in yet");
  await signInByLink(r, browser, email, r.app.accounts.createInvite().code, allowPath);
  res = await browser.go(allowPath);
  assert.equal(res.status, 200);
  return { as, resource: prm.resource, verifier, allowPath, allowHtml: await res.text(), allowCsp: String(res.headers.get("content-security-policy")), browser };
}

/**
 * Press a button on the Allow page as a browser does: the POST answers 200 with a meta refresh (no
 * redirect, so `form-action 'self'` holds), the refresh goes to the resume, the resume 303s to the app.
 * Returns where the app is sent, checking the hand-back page on the way.
 */
async function press(r: Rig, at: AtAllow, decision: "allow" | "deny", redirect = RELAY): Promise<URL> {
  const posted = await at.browser.form(at.allowPath, { csrf: csrfOf(at.allowHtml), decision });
  assert.equal(posted.status, 200, `the ${decision} POST answers with a page, never a redirect`);
  assert.equal(posted.headers.get("location"), null);
  assert.match(String(posted.headers.get("content-security-policy")), /form-action 'self';/);
  const html = await posted.clone().text();
  const uid = at.allowPath.split("/").at(-1)!;
  assert.equal(refreshTarget(html), `${r.origin}/oauth/authorize/${uid}`, "the refresh goes to the library's resume, on our origin");
  assert.ok(html.includes(`href="${r.origin}/oauth/authorize/${uid}"`), "a plain link too, for a browser that ignores the refresh");
  for (const leak of ["code=", "state=", "googleusercontent", STATE.slice(0, 40)]) assert.ok(!html.includes(leak), `the hand-back page carries no ${leak}`);
  const resumed = await followRefresh(at.browser, posted);
  assert.equal(resumed.status, 303);
  const loc = new URL(resumed.headers.get("location")!, r.origin);
  assert.equal(loc.origin + loc.pathname, redirect, `the resume went to ${loc.pathname}, not the app`);
  return loc;
}

async function tokenRequest(as: oauth.AuthorizationServer, fields: Record<string, string>, headers: Record<string, string> = {}): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(as.token_endpoint!, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json", ...headers }, body: new URLSearchParams(fields).toString() });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

/** The code from where the app was sent -> token -> one `/mcp` call; the token answer. */
async function finish(r: Rig, at: AtAllow, clientId: string, loc: URL, redirect = RELAY): Promise<Record<string, unknown>> {
  assert.equal(loc.searchParams.get("error"), null, loc.toString().slice(0, 400));
  assert.equal(loc.searchParams.get("state"), STATE, "the state comes back byte for byte");
  const code = loc.searchParams.get("code");
  assert.ok(code !== null);
  const t = await tokenRequest(at.as, { grant_type: "authorization_code", code, redirect_uri: redirect, client_id: clientId, code_verifier: at.verifier, resource: at.resource });
  assert.equal(t.status, 200, JSON.stringify(t.body));
  assert.equal(t.body["scope"], "memory");
  assert.equal(t.body["id_token"], undefined, "no ID token");
  assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(String(t.body["access_token"])))).status, 200);
  return t.body;
}

describe("GM1 step 1: the sign-in hands back with a page, so form-action is 'self'", () => {
  test("Gemini through its relay: Allow page CSP `form-action 'self'`, Allow -> 200 refresh -> resume -> relay with code and state -> token -> /mcp -> refresh", async () => {
    const r = await open();
    const clientId = await registerGemini(r);
    const at = await toAllow(r, clientId, "gemini@example.com", "memory");
    assert.match(at.allowCsp, /(^|; )form-action 'self';/, at.allowCsp);
    assert.doesNotMatch(at.allowCsp, /googleusercontent/, "the app's origin is no longer in form-action");
    const loc = await press(r, at, "allow");
    const t = await finish(r, at, clientId, loc);
    const refreshed = await tokenRequest(at.as, { grant_type: "refresh_token", refresh_token: String(t["refresh_token"]), client_id: clientId });
    assert.equal(refreshed.status, 200, JSON.stringify(refreshed.body));
    assert.equal(refreshed.body["scope"], "memory");
  });

  test("Deny hands back the same way: access_denied at the relay, the state intact, no grant", async () => {
    const r = await open();
    const clientId = await registerGemini(r);
    const at = await toAllow(r, clientId, "deny@example.com", "memory");
    const loc = await press(r, at, "deny");
    assert.equal(loc.searchParams.get("code"), null);
    assert.equal(loc.searchParams.get("error"), "access_denied");
    assert.equal(loc.searchParams.get("state"), STATE);
    const personId = r.app.accounts.personByIdentity("email", "deny@example.com")!;
    assert.equal(r.app.oauth.store.grantsOf(personId).length, 0);
  });

  test("the refresh can't be replayed into a second code, and without the resume cookie it starts nothing", async () => {
    const r = await open();
    const clientId = await registerGemini(r);
    const at = await toAllow(r, clientId, "replay@example.com", "memory");
    const posted = await at.browser.form(at.allowPath, { csrf: csrfOf(at.allowHtml), decision: "allow" });
    const to = refreshTarget(await posted.text())!;
    // Another browser (no resume cookie) following the same refresh gets no code.
    const stranger = await new Browser(r.origin).go(to);
    assert.ok(stranger.status >= 400 || !String(stranger.headers.get("location")).includes("code="), `a stranger got ${String(stranger.status)} ${String(stranger.headers.get("location"))}`);
    // The person's own browser still finishes, once.
    const first = await at.browser.go(to);
    assert.equal(first.status, 303);
    assert.ok(new URL(first.headers.get("location")!).searchParams.has("code"));
    const again = await at.browser.go(to);
    assert.ok(again.status >= 400 || !String(again.headers.get("location")).includes("code="), "a second pass mints no second code");
  });

  test("a POST with a stale form is still refused with a page and no hand-back", async () => {
    const r = await open();
    const clientId = await registerGemini(r);
    const at = await toAllow(r, clientId, "stale@example.com", "memory");
    const forged = await at.browser.form(at.allowPath, { csrf: "stale", decision: "allow" });
    assert.equal(forged.status, 403);
    assert.equal(refreshTarget(await forged.text()), null);
  });
});

describe("WARM2: Gemini by its name", () => {
  test("connected through the relay: the account page says Gemini (not the relay hosts), and the dashboard's first visit says 'Open Gemini'", async () => {
    const r = await open();
    const clientId = await registerGemini(r);
    const at = await toAllow(r, clientId, "named@example.com", "memory");
    await finish(r, at, clientId, await press(r, at, "allow"));
    const account = await (await at.browser.go("/account")).text();
    assert.match(account, /<h2>Connected AIs<\/h2>[\s\S]*<strong>Gemini<\/strong>/);
    assert.doesNotMatch(account, /googleusercontent|calls itself/);
    // WARM3: the dashboard names the AI on every visit (its home then says "Gemini remembers…" and "Open Gemini").
    assert.match(await (await at.browser.go("/dashboard/")).text(), /<meta name="counterparts-ai" content="gemini">\n<meta name="counterparts-welcome" content="hello">/);
  });

  test("every return on Google's relay over https, whatever it calls itself (EXP1); a CIMD document keeps its host", () => {
    assert.equal(connectionName("dcr-1", RELAYS, "Google"), "Gemini");
    assert.equal(connectionName("dcr-1", RELAYS, " Google "), "Gemini");
    // EXP1: the name plays no part, either way.
    assert.equal(connectionName("dcr-1", RELAYS, "Gemini"), "Gemini");
    assert.equal(connectionName("dcr-1", RELAYS), "Gemini");
    for (const [uris, name] of [
      [["https://evil.example/r/x"], "Google Gemini"], // the name alone
      [[...RELAYS, "https://evil.example/cb"], "Google"], // one return elsewhere
      [["https://googleusercontent.com.evil.example/r/x"], "Google"],
      [["https://34.120.1.2.bc.googleusercontent.com/r/x"], "Google"], // anyone's Compute Engine VM (review of #916)
      [["https://evil.bc.googleusercontent.com/cb"], "Google"],
      [["https://oauth-redirect.googleusercontent.com/other"], "Google"], // the relay host, not its /r/ path
      [["https://oauth-redirect.googleusercontent.com:8443/r/x"], "Google"],
      [["http://oauth-redirect.googleusercontent.com/r/x"], "Google"],
      [[], "Google"],
    ] as const) {
      assert.equal(isGeminiRelay("dcr-1", uris), false, `${String(name)} ${uris.join(" ")}`);
      assert.notEqual(connectionName("dcr-1", uris, name), "Gemini");
    }
    assert.equal(connectionName("https://docs.example/client.json", [RELAY], "Google"), "docs.example");
  });
});

describe("GM1 step 2: a sign-in naming only OIDC scopes, or none, asks for `memory`", () => {
  for (const scope of ["openid profile email", "openid", "", null, "openid profile email offline_access"]) {
    test(`scope ${scope === null ? "absent" : JSON.stringify(scope)}: the Allow page, then \`memory\` alone, the rest declined, no ID token; a refresh with the first ask still works`, async () => {
      const r = await open();
      const clientId = await registerGemini(r);
      const email = `scope-${String(scope).replace(/\W+/g, "-") || "empty"}@example.com`;
      const at = await toAllow(r, clientId, email, scope);
      assert.match(at.allowHtml, /read and add to your Counterparts memory/, "the person is told what is asked");
      const loc = await press(r, at, "allow");
      const t = await finish(r, at, clientId, loc);
      const personId = r.app.accounts.personByIdentity("email", email)!;
      const [conn] = await r.app.oauth.connections.list(personId);
      const grant = await r.app.oauth.provider.Grant.find(conn!.id);
      assert.equal(grant!.getOIDCScope(), "memory");
      // Declined: what was asked, less `offline_access`, which the library drops from a request without `prompt=consent` (OIDC Core §11).
      const expected = (scope ?? "").split(" ").filter((s) => s.length > 0 && s !== "offline_access");
      assert.deepEqual(grant!.getRejectedOIDCScope().split(" ").filter(Boolean).sort(), expected.sort());
      // A refresh repeating what it first asked (or naming nothing): `memory`, never an error an hour in.
      const again = await tokenRequest(at.as, { grant_type: "refresh_token", refresh_token: String(t["refresh_token"]), client_id: clientId, ...(scope === null ? {} : { scope }) });
      assert.equal(again.status, 200, JSON.stringify(again.body));
      assert.equal(again.body["scope"], "memory");
      assert.equal(again.body["id_token"], undefined);
    });
  }

  test("after an `openid profile email` connect, signing in again in the same browser is silent and still `memory`", async () => {
    const r = await open();
    const clientId = await registerGemini(r);
    const at = await toAllow(r, clientId, "silent@example.com", "openid profile email");
    await finish(r, at, clientId, await press(r, at, "allow"));
    const verifier = oauth.generateRandomCodeVerifier();
    const authz = new URL(at.as.authorization_endpoint!);
    authz.search = new URLSearchParams({ client_id: clientId, redirect_uri: RELAY, response_type: "code", scope: "openid profile email", resource: at.resource, code_challenge: await oauth.calculatePKCECodeChallenge(verifier), code_challenge_method: "S256", state: STATE }).toString();
    const res = await at.browser.go(authz.toString());
    assert.equal(res.status, 303);
    const direct = new URL(res.headers.get("location")!, r.origin);
    assert.equal(direct.origin + direct.pathname, RELAY, `not silent: sent to ${direct.pathname}`);
    await finish(r, { ...at, verifier }, clientId, direct);
  });

  test("anything besides OIDC scopes is left alone and still refused at Allow; a repeated scope is the library's to refuse", async () => {
    const r = await open();
    const clientId = await registerGemini(r);
    for (const scope of ["admin", "openid admin"]) {
      const at = await toAllow(r, clientId, `other-${scope.replace(/\W+/g, "-")}@example.com`, scope);
      const loc = await press(r, at, "allow");
      assert.equal(loc.searchParams.get("code"), null, scope);
      assert.equal(loc.searchParams.get("error"), "access_denied", scope);
      assert.equal(loc.searchParams.get("state"), STATE);
    }
    const twice = `${r.origin}/oauth/authorize?${new URLSearchParams([["client_id", clientId], ["redirect_uri", RELAY], ["response_type", "code"], ["scope", "openid"], ["scope", "email"], ["code_challenge", "x".repeat(43)], ["code_challenge_method", "S256"], ["state", "s"]]).toString()}`;
    const res = await fetch(twice, { redirect: "manual" });
    const back = res.headers.get("location");
    assert.ok(back === null || !back.includes("/oauth/allow/"), `a repeated scope reached Allow: ${String(back)}`);
  });
});

describe("GM1 step 2, by client document (CIMD): ChatGPT's own, and a Gemini-shaped one with a scope list", () => {
  test("ChatGPT's document with `openid` alone, an empty scope, or none: `memory`", async () => {
    const { readFileSync } = await import("node:fs");
    const chatgpt = JSON.parse(readFileSync(new URL("./fixtures/chatgpt-client.json", import.meta.url), "utf8")) as Record<string, unknown> & { client_id: string; redirect_uris: string[] };
    const r = await open();
    r.cimd.set(chatgpt.client_id, chatgpt);
    for (const scope of ["openid", "", null]) {
      const at = await toAllow(r, chatgpt.client_id, `chatgpt-${String(scope) || "empty"}@example.com`, scope, chatgpt.redirect_uris[0]!);
      await finish(r, at, chatgpt.client_id, await press(r, at, "allow", chatgpt.redirect_uris[0]!), chatgpt.redirect_uris[0]!);
    }
  });

  test("KNOWN LIMIT, pinned: a client DOCUMENT naming its own `scope` is judged by the library as it stands", async () => {
    // GM1 drops `scope` only from a registration (DCR). A document's `scope` is checked by the library's
    // schema before our validator runs (`client_schema.js`: `scopes()` before the custom metadata), so a
    // document naming `profile`/`email` is refused, and a shared-secret method in any document is refused
    // by the CIMD draft itself. Google's guide says Gemini registers by DCR; if it ever comes by a document
    // like this, the fix is in the CIMD fetch (egress.ts), not here.
    const r = await open();
    const id = "https://gemini.example/oauth/client.json";
    r.cimd.set(id, { client_id: id, client_name: "Google", redirect_uris: [RELAY], token_endpoint_auth_method: "none", scope: "openid profile email" });
    const authz = `${r.origin}/oauth/authorize?${new URLSearchParams({ client_id: id, redirect_uri: RELAY, response_type: "code", scope: "openid profile email", code_challenge: "x".repeat(43), code_challenge_method: "S256", state: "s" }).toString()}`;
    const res = await fetch(authz, { redirect: "manual" });
    assert.equal(res.status, 400);
    assert.match(await res.text(), /scope must only contain Authorization Server supported scope values/);
  });
});

describe("GM1 step 1, again: pressing Allow twice", () => {
  test("a second POST of the same Allow form (a reload before the refresh fires) still hands back, and the app gets one code", async () => {
    const r = await open();
    const clientId = await registerGemini(r);
    const at = await toAllow(r, clientId, "twice@example.com", "memory");
    const first = await at.browser.form(at.allowPath, { csrf: csrfOf(at.allowHtml), decision: "allow" });
    assert.equal(first.status, 200);
    const second = await at.browser.form(at.allowPath, { csrf: csrfOf(at.allowHtml), decision: "allow" });
    const resumed = await followRefresh(at.browser, second);
    const loc = new URL(String(resumed.headers.get("location")), r.origin);
    await finish(r, at, clientId, loc);
    const personId = r.app.accounts.personByIdentity("email", "twice@example.com")!;
    // DIR1 (12-20): a double press used to save two grants, the first left unused on the account page; the second
    // Allow now removes the first (it never gave anything out), so one is left. Pinned so a change is seen.
    assert.equal(r.app.oauth.store.grantsOf(personId).length, 1);
  });
});

describe("GM1 step 3: registration takes any client as a public one, with no scope of its own", () => {
  test("gemini-cli's own registration body (scope '', a localhost callback) -> 201 `none`, no secret -> sign in with no scope -> token -> /mcp", async () => {
    const r = await open();
    const callback = "http://localhost:54123/oauth/callback";
    // As packages/core/src/mcp/oauth-provider.ts#registerClient builds it, with no scopes configured.
    const reg = await register(r, { client_name: "Gemini CLI MCP Client", redirect_uris: [callback], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none", scope: "" });
    assert.equal(reg.status, 201, JSON.stringify(reg.body));
    assert.equal(reg.body["token_endpoint_auth_method"], "none");
    assert.equal(reg.body["client_secret"], undefined);
    assert.equal(reg.body["scope"], undefined);
    const clientId = String(reg.body["client_id"]);
    const at = await toAllow(r, clientId, "cli@example.com", null, callback);
    assert.match(at.allowHtml, /an app on this computer/);
    await finish(r, at, clientId, await press(r, at, "allow", callback), callback);
  });

  for (const method of ["none", "client_secret_basic", "client_secret_post", undefined]) {
    for (const scope of ["openid profile email", "", "openid profile email memory", "memory", "openid", undefined]) {
      test(`auth method ${String(method)}, scope ${scope === undefined ? "absent" : JSON.stringify(scope)}: 201, \`none\`, no secret, no scope kept`, async () => {
        const r = await open();
        const reg = await register(r, { client_name: "Google", redirect_uris: RELAYS, grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], ...(method === undefined ? {} : { token_endpoint_auth_method: method }), ...(scope === undefined ? {} : { scope }) });
        assert.equal(reg.status, 201, JSON.stringify(reg.body));
        assert.equal(reg.body["token_endpoint_auth_method"], "none");
        assert.equal(reg.body["client_secret"], undefined, "no secret is issued");
        assert.equal(reg.body["scope"], undefined);
        // The stored client is as answered: a public client with no scope list of its own.
        const client = await r.app.oauth.provider.Client.find(String(reg.body["client_id"]));
        assert.equal(client!.tokenEndpointAuthMethod, "none");
        assert.equal(client!.clientSecret, undefined);
        assert.equal(client!.scope, undefined);
      });
    }
  }

  test("registered as client_secret_basic with `openid profile email`, asking the same at authorize: connects with `memory`", async () => {
    const r = await open();
    const reg = await register(r, { client_name: "Google", redirect_uris: RELAYS, grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none", scope: "openid profile email" });
    assert.equal(reg.status, 201, JSON.stringify(reg.body));
    const clientId = String(reg.body["client_id"]);
    const at = await toAllow(r, clientId, "basic@example.com", "openid profile email");
    await finish(r, at, clientId, await press(r, at, "allow"));
  });

  test("a client that keeps to client_secret_basic: `Basic <id>:` (empty or made-up secret) is read as its client id, for the code and the refresh; a Basic id unlike the body's is still refused", async () => {
    const r = await open();
    const reg = await register(r, { client_name: "Google", redirect_uris: RELAYS, token_endpoint_auth_method: "client_secret_basic" });
    const clientId = String(reg.body["client_id"]);
    const basicOf = (id: string, secret: string): Record<string, string> => ({ authorization: `Basic ${Buffer.from(`${encodeURIComponent(id)}:${encodeURIComponent(secret)}`).toString("base64")}` });
    const at = await toAllow(r, clientId, "basic-token@example.com", "openid profile email");
    const loc = await press(r, at, "allow");
    const code = loc.searchParams.get("code")!;
    // Another client's id in the body beside this Basic header: refused, and the code isn't spent.
    const other = await registerGemini(r);
    const crossed = await tokenRequest(at.as, { grant_type: "authorization_code", code, redirect_uri: RELAY, code_verifier: at.verifier, client_id: other }, basicOf(clientId, ""));
    assert.ok(crossed.status === 400 || crossed.status === 401, JSON.stringify(crossed.body));
    const t = await tokenRequest(at.as, { grant_type: "authorization_code", code, redirect_uri: RELAY, code_verifier: at.verifier, resource: at.resource }, basicOf(clientId, ""));
    assert.equal(t.status, 200, JSON.stringify(t.body));
    assert.equal(t.body["scope"], "memory");
    assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(String(t.body["access_token"])))).status, 200);
    const refreshed = await tokenRequest(at.as, { grant_type: "refresh_token", refresh_token: String(t.body["refresh_token"]) }, basicOf(clientId, "made-up"));
    assert.equal(refreshed.status, 200, JSON.stringify(refreshed.body));
    assert.equal(refreshed.body["scope"], "memory");
    // The refresh token is still its client's: another client's Basic id can't use it.
    const stolen = await tokenRequest(at.as, { grant_type: "refresh_token", refresh_token: String(refreshed.body["refresh_token"]) }, basicOf(other, ""));
    assert.equal(stolen.status, 400, JSON.stringify(stolen.body));
    assert.equal(stolen.body["error"], "invalid_grant");
  });

  test("registered with `openid` (accepted before GM1 too), then asking `openid` at authorize: no longer `invalid_scope` once `memory` is added", async () => {
    const r = await open();
    const clientId = await registerGemini(r, { scope: "openid" });
    const at = await toAllow(r, clientId, "registered-openid@example.com", "openid");
    await finish(r, at, clientId, await press(r, at, "allow"));
  });

  test("what registration refused before it still refuses: jwks_uri, an http redirect off loopback, a body that isn't JSON", async () => {
    const r = await open();
    const keys = await register(r, { client_name: "Google", redirect_uris: [RELAY], token_endpoint_auth_method: "private_key_jwt", jwks_uri: "https://keys.example/jwks.json" });
    assert.equal(keys.status, 400, JSON.stringify(keys.body));
    assert.equal(keys.body["error"], "invalid_client_metadata");
    const http = await register(r, { client_name: "Google", redirect_uris: ["http://relay.example/r/x"], token_endpoint_auth_method: "client_secret_basic" });
    assert.equal(http.status, 400, JSON.stringify(http.body));
    assert.equal(http.body["error"], "invalid_redirect_uri");
    const junk = await fetch(`${r.origin}/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: "{not json" });
    assert.equal(junk.status, 400);
    assert.equal(((await junk.json()) as Record<string, unknown>)["error"], "invalid_request");
    const big = await fetch(`${r.origin}/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: [RELAY], pad: "x".repeat(57 * 1024) }) });
    assert.equal(big.status, 400);
    assert.equal(((await big.json()) as Record<string, unknown>)["error"], "invalid_request");
    // And the server still answers on a fresh connection after that refusal.
    assert.equal((await register(r, { redirect_uris: [RELAY] })).status, 201);
  });
});

describe("GM1 review of #906", () => {
  const basicOf = (id: string, secret = ""): Record<string, string> => ({ authorization: `Basic ${Buffer.from(`${encodeURIComponent(id)}:${encodeURIComponent(secret)}`).toString("base64")}` });

  test("a Basic `<id>:` revoke is the client's own: 200, and the revoked refresh token is then invalid_grant", async () => {
    const r = await open();
    const reg = await register(r, { client_name: "Google", redirect_uris: RELAYS, token_endpoint_auth_method: "client_secret_basic" });
    const clientId = String(reg.body["client_id"]);
    const at = await toAllow(r, clientId, "revoke-basic@example.com", "memory");
    const tokens = await finish(r, at, clientId, await press(r, at, "allow"));
    const res = await fetch(`${r.origin}/oauth/revoke`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...basicOf(clientId) }, body: new URLSearchParams({ token: String(tokens["refresh_token"]), token_type_hint: "refresh_token" }).toString() });
    assert.equal(res.status, 200, await res.clone().text());
    const after = await tokenRequest(at.as, { grant_type: "refresh_token", refresh_token: String(tokens["refresh_token"]), client_id: clientId });
    assert.equal(after.status, 400, JSON.stringify(after.body));
    assert.equal(after.body["error"], "invalid_grant");
  });

  test("PKCE still binds a client registered as client_secret_*: no challenge, or `plain`, is invalid_request at authorize", async () => {
    const r = await open();
    for (const method of ["client_secret_basic", "client_secret_post"]) {
      const reg = await register(r, { client_name: "Google", redirect_uris: [RELAY], token_endpoint_auth_method: method });
      const clientId = String(reg.body["client_id"]);
      for (const pkce of [{}, { code_challenge: "x".repeat(43), code_challenge_method: "plain" }] as Record<string, string>[]) {
        const q = new URLSearchParams({ client_id: clientId, redirect_uri: RELAY, response_type: "code", scope: "memory", state: "s", ...pkce });
        const res = await fetch(`${r.origin}/oauth/authorize?${q.toString()}`, { redirect: "manual" });
        const loc = res.headers.get("location");
        assert.ok(loc !== null && !loc.includes("/oauth/allow/"), `${method} ${JSON.stringify(pkce)} reached Allow`);
        assert.equal(new URL(loc).searchParams.get("error"), "invalid_request", `${method} ${JSON.stringify(pkce)}: ${loc}`);
      }
    }
  });

  test("the Basic path still needs the PKCE verifier: missing or wrong is refused", async () => {
    const r = await open();
    const reg = await register(r, { client_name: "Google", redirect_uris: RELAYS, token_endpoint_auth_method: "client_secret_basic" });
    const clientId = String(reg.body["client_id"]);
    const at = await toAllow(r, clientId, "basic-pkce@example.com", "memory");
    const code = (await press(r, at, "allow")).searchParams.get("code")!;
    const missing = await tokenRequest(at.as, { grant_type: "authorization_code", code, redirect_uri: RELAY }, basicOf(clientId));
    assert.equal(missing.status, 400, JSON.stringify(missing.body));
    assert.ok(["invalid_grant", "invalid_request"].includes(String(missing.body["error"])), JSON.stringify(missing.body));
    const wrong = await tokenRequest(at.as, { grant_type: "authorization_code", code, redirect_uri: RELAY, code_verifier: oauth.generateRandomCodeVerifier() }, basicOf(clientId));
    assert.equal(wrong.status, 400, JSON.stringify(wrong.body));
    assert.equal(wrong.body["error"], "invalid_grant");
  });

  test("a registration in another charset is the library's to read, unchanged: a secret method or OIDC scopes still fail closed", async () => {
    const r = await open();
    for (const body of [{ redirect_uris: [RELAY], token_endpoint_auth_method: "client_secret_basic" }, { redirect_uris: [RELAY], scope: "openid profile email" }]) {
      const res = await fetch(`${r.origin}/oauth/register`, { method: "POST", headers: { "content-type": "application/json; charset=latin1" }, body: JSON.stringify(body) });
      const out = (await res.json()) as Record<string, unknown>;
      assert.equal(res.status, 400, JSON.stringify(out));
      assert.equal(out["client_secret"], undefined);
    }
  });

  test("an attacker's client_secret, client_secret_jwt or tls_client_auth: registered as `none`, no secret returned or stored", async () => {
    const r = await open();
    for (const extra of [{ token_endpoint_auth_method: "client_secret_post", client_secret: "attacker-chosen" }, { token_endpoint_auth_method: "client_secret_jwt", client_secret: "attacker-chosen" }, { token_endpoint_auth_method: "tls_client_auth", tls_client_auth_subject_dn: "CN=attacker" }]) {
      const reg = await register(r, { client_name: "Google", redirect_uris: [RELAY], ...extra });
      assert.equal(reg.status, 201, JSON.stringify(reg.body));
      assert.equal(reg.body["token_endpoint_auth_method"], "none");
      assert.equal(reg.body["client_secret"], undefined);
      const client = await r.app.oauth.provider.Client.find(String(reg.body["client_id"]));
      assert.equal(client!.tokenEndpointAuthMethod, "none");
      assert.equal(client!.clientSecret, undefined, JSON.stringify(extra));
    }
  });

  test("a POST to authorize is not served at all (the library's enableHttpPostMethods is off): 404, nothing started", async () => {
    const r = await open();
    const clientId = await registerGemini(r);
    const res = await new Browser(r.origin).form("/oauth/authorize", { client_id: clientId, redirect_uri: RELAY, response_type: "code", scope: "openid", code_challenge: "x".repeat(43), code_challenge_method: "S256", state: "s" });
    assert.equal(res.status, 404);
    assert.equal(res.headers.get("location"), null);
  });

  test("PAR with `openid` or no scope is not rewritten (the pushed request is the request): still access_denied at Allow", async () => {
    const r = await open();
    const clientId = await registerGemini(r);
    for (const [how, scope] of [["par", "openid"], ["par", null]] as const) {
      const email = `${how}-${String(scope)}@example.com`;
      const fields: Record<string, string> = { client_id: clientId, redirect_uri: RELAY, response_type: "code", code_challenge: await oauth.calculatePKCECodeChallenge(oauth.generateRandomCodeVerifier()), code_challenge_method: "S256", state: STATE, ...(scope === null ? {} : { scope }) };
      const browser = new Browser(r.origin);
      let res: Response;
      if (how === "par") {
        const pushed = await fetch(`${r.origin}/oauth/par`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString() });
        const body = (await pushed.json()) as Record<string, unknown>;
        assert.equal(pushed.status, 201, JSON.stringify(body));
        res = await browser.go(`/oauth/authorize?${new URLSearchParams({ client_id: clientId, request_uri: String(body["request_uri"]) }).toString()}`);
      } else {
        res = await browser.form("/oauth/authorize", fields);
      }
      assert.equal(res.status, 303, `${how}: ${await res.clone().text()}`);
      const allowPath = new URL(res.headers.get("location")!, r.origin).pathname;
      assert.match(allowPath, /^\/oauth\/allow\//, how);
      await signInByLink(r, browser, email, r.app.accounts.createInvite().code, allowPath);
      const allowHtml = await (await browser.go(allowPath)).text();
      const loc = await press(r, { as: {} as oauth.AuthorizationServer, resource: "", verifier: "", allowPath, allowHtml, allowCsp: "", browser }, "allow");
      assert.equal(loc.searchParams.get("code"), null, `${how} ${String(scope)}`);
      assert.equal(loc.searchParams.get("error"), "access_denied", `${how} ${String(scope)}`);
      const personId = r.app.accounts.personByIdentity("email", email)!;
      assert.equal(r.app.oauth.store.grantsOf(personId).length, 0);
    }
  });
});

/*
 * EXP1 (2026-12-06; Mike's screenshot 12-05 showed Google's raw relay host): the Allow page names Gemini
 * "Gemini (Google)" by the relay alone, says the name in the heading and the account line only, and shows the
 * whole send-back host in one muted line. The name on this page is a trust signal: a client that only CALLS
 * itself Google or Gemini, returning anywhere else, never gets it.
 */
describe("EXP1: the Allow page's name for an app", () => {
  const h1Of = (html: string): string => /<h1>([^<]*)<\/h1>/.exec(html)![1]!;
  const strip = (html: string): string => html.replace(/<[^>]+>/g, "");

  test("Gemini through Google's relay: 'Gemini (Google)' in the heading and the account line, nowhere else; the relay host once, muted", async () => {
    const r = await open();
    const clientId = await registerGemini(r);
    const at = await toAllow(r, clientId, "gem-allow@example.com", "memory");
    assert.equal(h1Of(at.allowHtml), "Connect Gemini (Google) to your memory?");
    assert.equal(at.allowHtml.split(GEMINI_ALLOW_NAME).length - 1, 2, "the heading and the account line");
    assert.ok(strip(at.allowHtml).includes("You’ll connect Gemini (Google) to gem-allow@example.com’s memory.") || at.allowHtml.includes("You&rsquo;ll connect Gemini (Google) to <strong>gem-allow@example.com</strong>&rsquo;s memory."));
    assert.ok(at.allowHtml.includes('<p class="muted">It will send you back to oauth-redirect.googleusercontent.com.'));
    assert.equal(at.allowHtml.split("googleusercontent").length - 1, 1, "the relay host once, in the muted line");
    assert.doesNotMatch(at.allowHtml, /calls itself/);
    // The sign-in form after "Not you?" names it the same way (one function for both).
    assert.equal(await r.app.oauth.pendingLabel(at.allowPath.split("/").at(-1)!), GEMINI_ALLOW_NAME);
  });

  test("a client NAMED 'Google Gemini' (or 'Gemini (Google)') returning anywhere else never shows as Gemini (Google)", async () => {
    const r = await open();
    for (const [name, back] of [
      ["Google Gemini", "https://gemini-google.evil.example/cb"],
      ["Gemini (Google)", "https://evil.example/r/x"],
      ["Google", "https://oauth-redirect.googleusercontent.com.evil.example/r/x"],
    ] as const) {
      const reg = await register(r, { client_name: name, redirect_uris: [back], token_endpoint_auth_method: "none" });
      assert.equal(reg.status, 201, JSON.stringify(reg.body));
      const at = await toAllow(r, String(reg.body["client_id"]), `${name.length}x${back.length}@example.com`, "memory", back);
      const h1 = h1Of(at.allowHtml);
      assert.ok(!h1.startsWith(`Connect ${GEMINI_ALLOW_NAME}`), h1);
      assert.equal(h1, `Connect ${new URL(back).host} (calls itself “${name}”) to your memory?`, h1);
    }
    // Near misses of the relay rule, by the function the page uses.
    for (const uris of [
      ["https://oauth-redirect.googleusercontent.com:8443/r/x"],
      ["https://user@oauth-redirect.googleusercontent.com/r/x"],
      ["http://oauth-redirect.googleusercontent.com/r/x"],
      ["https://oauth-redirect.googleusercontent.com/b/x"],
      ["https://34.120.1.2.bc.googleusercontent.com/r/x"],
      [RELAY, "https://evil.example/r/x"],
      ["https://oauth-redirect.googleusercontent.com/r/someone-elses-project"],
      ["https://oauth-redirect.googleusercontent.com/a/someone-elses-project"],
      ["https://oauth-redirect.googleusercontent.com/r/x/user_bound_custom-mcp-x"],
      [...RELAYS, "https://oauth-redirect.googleusercontent.com/a/someone-elses-project"],
    ]) {
      assert.notEqual(allowName("dcr-1", uris, "Google"), GEMINI_ALLOW_NAME, uris.join(" "));
    }
    assert.notEqual(allowName("https://docs.example/client.json", [RELAY], "Google"), GEMINI_ALLOW_NAME, "never a CIMD client");
  });

  test("on the relay, only /r/ or /a/user_bound_custom-mcp- is Gemini: another project there gets the whole host, like anyone", async () => {
    assert.equal(allowName("dcr-1", ["https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-xyz"]), GEMINI_ALLOW_NAME);
    // What a real Gemini client registers: /r/ and /a/ on all three hosts (the /a/ prefix assumed from Phone's script).
    const six = [...RELAYS, ...RELAYS.map((u) => u.replace("/r/", "/a/"))];
    assert.equal(six.length, 6);
    assert.equal(allowName("dcr-1", six, "Google"), GEMINI_ALLOW_NAME);
    assert.equal(connectionName("dcr-1", six, "Google"), "Gemini");
    assert.equal(allowName("dcr-1", ["https://oauth-redirect.googleusercontent.com/a/someone-elses-project"], "Google"), "oauth-redirect.googleusercontent.com (calls itself “Google”)");
    assert.equal(allowName("dcr-1", ["https://oauth-redirect.googleusercontent.com/r/someone-elses-project"], "Google"), "oauth-redirect.googleusercontent.com (calls itself “Google”)");
    const r = await open();
    const other = "https://oauth-redirect.googleusercontent.com/r/someone-elses-project";
    const reg = await register(r, { client_name: "Google", redirect_uris: [other], token_endpoint_auth_method: "none" });
    assert.equal(reg.status, 201, JSON.stringify(reg.body));
    const at = await toAllow(r, String(reg.body["client_id"]), "other-proj@example.com", "memory", other);
    assert.equal(h1Of(at.allowHtml), "Connect oauth-redirect.googleusercontent.com (calls itself “Google”) to your memory?");
  });

  test("anyone else: the whole host, each said once, never the platform it sits on", async () => {
    assert.equal(allowName("https://claude.ai/oauth/mcp-oauth-client-metadata", []), "claude.ai");
    assert.equal(allowName("https://chatgpt.com/oauth/client.json", []), "chatgpt.com");
    assert.equal(allowName("dcr-1", ["https://a.example.com/cb", "https://a.example.com/cb2", "https://b.example.com/cb"], "App"), "a.example.com, b.example.com (calls itself “App”)");
    assert.equal(allowName("dcr-1", ["http://127.0.0.1:5000/cb"]), "an app on this computer");
    const r = await open();
    for (const host of ["evil.myshopify.com", "evil.sharepoint.com"]) {
      const back = `https://${host}/cb`;
      const reg = await register(r, { redirect_uris: [back], token_endpoint_auth_method: "none" });
      assert.equal(reg.status, 201, JSON.stringify(reg.body));
      const at = await toAllow(r, String(reg.body["client_id"]), `${host.split(".")[1]!}@example.com`, "memory", back);
      assert.equal(h1Of(at.allowHtml), `Connect ${host} to your memory?`);
      assert.equal(at.allowHtml.split(host).length - 1, 3, "heading, account line, and the muted send-back line");
    }
  });

});
