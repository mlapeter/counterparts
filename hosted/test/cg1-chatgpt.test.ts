/**
 * CG1 (2026-12-01): ChatGPT signs in to the hosted connector with its own Client ID Metadata
 * Document, through the real hosted door (`createApp` on a free port, real OAuth, real `/mcp`).
 *
 * ChatGPT's document names a `jwks_uri`, `private_key_jwt`, a signing alg and a jwt-bearer grant,
 * and says it also does `none`. Hosted authenticates no client by key and fetches no URL a client
 * chose, so the document is taken as a public client: its key fields are dropped unread, its method
 * is `none`, PKCE binds the code. Here, on the document as chatgpt.com served it on 2026-12-01:
 *
 *   - authorize -> the Allow page (naming chatgpt.com) -> Allow -> token -> one `/mcp` call, then a
 *     refresh and a revoke, which run client authentication too;
 *   - the only URL the server ever fetches is the document's own, never its `jwks_uri`;
 *   - a `client_assertion` at the token endpoint is IGNORED: not a parameter this server reads (it
 *     offers only `none`), so it neither authenticates nor refuses; the code still needs its PKCE
 *     verifier, and without a `client_id` in the body there is no client at all;
 *   - registration (DCR) still refuses `jwks_uri` and `jwks`, even beside an https `client_id`.
 *
 * Hermetic: a temp data root per test, removed after; an in-memory mailer; a CIMD fetch serving the
 * fixture and recording every URL asked for; a stub spawner. No network, no live store.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, test } from "node:test";

import * as oauth from "oauth4webapi";

import { rpc, tempRoot } from "./helpers.js";
import { Browser, bearer, csrfOf, insecure, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

/** ChatGPT's document, copied verbatim from https://chatgpt.com/oauth/client.json on 2026-12-01. */
const CHATGPT = JSON.parse(readFileSync(new URL("./fixtures/chatgpt-client.json", import.meta.url), "utf8")) as Record<string, unknown> & { client_id: string; redirect_uris: string[]; jwks_uri: string };
const ID = CHATGPT.client_id;
const REDIRECT = CHATGPT.redirect_uris[0]!;

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];

beforeEach(() => {
  tmp = tempRoot("cg1");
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

interface ChatGptRig extends Rig {
  /** Every URL the server asked its CIMD fetch for. */
  fetched: string[];
}

/** A rig whose CIMD fetch serves `docs` (ChatGPT's alone by default) and records every URL. */
async function open(docs: Record<string, unknown> = { [ID]: CHATGPT }): Promise<ChatGptRig> {
  const fetched: string[] = [];
  const r = await rig(tmp.root, {
    cimdFetch: async (input) => {
      fetched.push(String(input));
      // The fixture at its own URL; ANY other URL (its jwks_uri included) would answer a key set,
      // so a fetch of it would be both recorded and usable: the test sees it either way.
      const doc = docs[String(input)];
      if (doc !== undefined) return new Response(JSON.stringify(doc), { status: 200, headers: { "content-type": "application/json", "cache-control": "public, max-age=300" } });
      return new Response(JSON.stringify({ keys: [] }), { status: 200, headers: { "content-type": "application/json" } });
    },
  });
  closers.push(() => r.close());
  return { ...r, fetched };
}

interface Authorized {
  as: oauth.AuthorizationServer;
  resource: string;
  code: string;
  /** The callback parameters as `validateAuthResponse` returned them (oauth4webapi takes only those). */
  params: URLSearchParams;
  verifier: string;
  allowHtml: string;
  browser: Browser;
}

/** ChatGPT's side up to the code: the 401, discovery, authorize, sign-in, the Allow page, Allow. */
async function authorize(r: Rig, email: string, clientId = ID, redirect = REDIRECT, scope = "memory"): Promise<Authorized> {
  const at = await toAllow(r, email, clientId, redirect, scope);
  const loc = await pressAllow(r, at.browser, at.allowPath, at.allowHtml, redirect);
  const params = oauth.validateAuthResponse(at.as, { client_id: clientId, token_endpoint_auth_method: "none" }, loc, "cg-1");
  return { as: at.as, resource: at.resource, code: params.get("code")!, params, verifier: at.verifier, allowHtml: at.allowHtml, browser: at.browser };
}

interface AtAllow {
  as: oauth.AuthorizationServer;
  resource: string;
  verifier: string;
  allowPath: string;
  allowHtml: string;
  browser: Browser;
}

/** The 401, discovery, authorize with `scope`, sign-in: up to the Allow page, signed in. */
async function toAllow(r: Rig, email: string, clientId = ID, redirect = REDIRECT, scope = "memory"): Promise<AtAllow> {
  const unauth = await rpc(`${r.origin}/mcp`, "tools/list");
  assert.equal(unauth.status, 401);
  const pointer = /resource_metadata="([^"]+)"/.exec(String(unauth.headers.get("www-authenticate")))![1]!;
  const prm = (await (await fetch(pointer)).json()) as { resource: string; authorization_servers: string[] };
  const issuer = new URL(prm.authorization_servers[0]!);
  const as = await oauth.processDiscoveryResponse(issuer, await oauth.discoveryRequest(issuer, { algorithm: "oauth2", ...insecure }));
  assert.deepEqual(as.token_endpoint_auth_methods_supported, ["none"], "the server offers ChatGPT `none` only");

  const verifier = oauth.generateRandomCodeVerifier();
  const authz = new URL(as.authorization_endpoint!);
  authz.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirect,
    response_type: "code",
    scope,
    resource: prm.resource,
    code_challenge: await oauth.calculatePKCECodeChallenge(verifier),
    code_challenge_method: "S256",
    state: "cg-1",
  }).toString();
  const browser = new Browser(r.origin);
  let res = await browser.go(authz.toString());
  assert.equal(res.status, 303, `authorize answered ${String(res.status)}: ${await res.clone().text()}`);
  const allowPath = new URL(res.headers.get("location")!, r.origin).pathname;
  assert.match(allowPath, /^\/oauth\/allow\//);
  res = await browser.go(allowPath);
  assert.equal(res.status, 303, "not signed in yet: sent to sign in");
  const { code: invite } = r.app.accounts.createInvite();
  const signed = await signInByLink(r, browser, email, invite, allowPath);
  assert.equal(signed.headers.get("location"), allowPath);
  res = await browser.go(allowPath);
  assert.equal(res.status, 200);
  const allowHtml = await res.text();
  return { as, resource: prm.resource, verifier, allowPath, allowHtml, browser };
}

/**
 * Press Allow and follow the resume to the app's redirect URI: the URL the app is sent back to
 * (a code, or an error). Never a fresh Allow page on the way (the 0.4.3 loop, CG2).
 */
async function pressAllow(r: Rig, browser: Browser, allowPath: string, allowHtml: string, redirect = REDIRECT): Promise<URL> {
  let res = await browser.form(allowPath, { csrf: csrfOf(allowHtml), decision: "allow" });
  assert.equal(res.status, 303, `Allow answered ${String(res.status)}`);
  let loc = new URL(res.headers.get("location")!, r.origin);
  for (let i = 0; i < 5 && res.status === 303 && loc.origin !== new URL(redirect).origin; i++) {
    // The resume after Allow reaches the app, never a fresh Allow page (the 0.4.3 loop, CG2).
    assert.doesNotMatch(loc.pathname, /^\/oauth\/allow\//, `Allow led back to the Allow page (hop ${String(i)})`);
    res = await browser.go(loc.toString());
    assert.equal(res.status, 303, `hop ${String(i)} to ${loc.pathname} answered ${String(res.status)}: ${(await res.clone().text()).slice(0, 300)}`);
    loc = new URL(res.headers.get("location")!, r.origin);
  }
  assert.equal(loc.origin + loc.pathname, redirect);
  return loc;
}

/** A token request as a form, the way any client sends one, with whatever fields the test gives. */
async function tokenRequest(as: oauth.AuthorizationServer, fields: Record<string, string>): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(as.token_endpoint!, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" }, body: new URLSearchParams(fields).toString() });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

/**
 * A client assertion of ChatGPT's kind (RFC 7523): a JWT naming ChatGPT, for our token endpoint,
 * whose signature is junk. Were it read, it could only fail (401) or make the server fetch the key
 * set at `jwks_uri` to check it: the test asserts neither happens.
 */
function assertion(audience: string): string {
  const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  return `${b64({ alg: "RS256", typ: "JWT", kid: "chatgpt-key" })}.${b64({ iss: ID, sub: ID, aud: audience, iat: now, exp: now + 300, jti: `j-${String(now)}` })}.${Buffer.from("not a signature").toString("base64url")}`;
}
const ASSERTION_TYPE = "urn:ietf:params:oauth:client-assertion-type:jwt-bearer";

describe("CG1: ChatGPT signs in with its own client document", () => {
  test("authorize -> Allow (naming chatgpt.com) -> token -> /mcp, a refresh and a revoke; only the document is ever fetched", async () => {
    const r = await open();
    const a = await authorize(r, "chatgpt@example.com");
    // The Allow page names the app by where its document lives, not by what it calls itself.
    assert.match(a.allowHtml, /<h1>Connect chatgpt\.com to your memory\?<\/h1>/);
    assert.match(a.allowHtml, /send you back to chatgpt\.com/);

    // The client the library built from the document: a public client, nothing of its keys kept.
    const client = await r.app.oauth.provider.Client.find(ID);
    assert.ok(client !== undefined);
    const meta = client.metadata() as Record<string, unknown>;
    assert.equal(meta["token_endpoint_auth_method"], "none");
    assert.equal(meta["jwks_uri"], undefined);
    assert.equal(meta["jwks"], undefined);
    assert.equal(meta["token_endpoint_auth_signing_alg"], undefined);
    assert.deepEqual(meta["grant_types"], ["authorization_code", "refresh_token"], "the jwt-bearer grant is dropped");
    assert.deepEqual(meta["response_types"], ["code"]);

    // The token, as a public client: client_id in the body, the PKCE verifier, no secret, no assertion.
    const tokens = await oauth.processAuthorizationCodeResponse(
      a.as,
      { client_id: ID, token_endpoint_auth_method: "none" },
      await oauth.authorizationCodeGrantRequest(a.as, { client_id: ID, token_endpoint_auth_method: "none" }, oauth.None(), a.params, REDIRECT, a.verifier, { additionalParameters: { resource: a.resource }, ...insecure }),
    );
    const list = await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(tokens.access_token));
    assert.equal(list.status, 200);
    const tools = ((list.body["result"] as { tools: { name: string }[] }).tools ?? []).map((t) => t.name);
    assert.ok(tools.includes("wake"), `tools: ${tools.join(", ")}`);

    // A refresh (client authentication again: `none`), then a revoke of the new access token.
    const next = await oauth.processRefreshTokenResponse(a.as, { client_id: ID, token_endpoint_auth_method: "none" }, await oauth.refreshTokenGrantRequest(a.as, { client_id: ID, token_endpoint_auth_method: "none" }, oauth.None(), tokens.refresh_token!, insecure));
    assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(next.access_token))).status, 200);
    const revoked = await oauth.revocationRequest(a.as, { client_id: ID, token_endpoint_auth_method: "none" }, oauth.None(), next.access_token, insecure);
    assert.equal(revoked.status, 200);
    assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(next.access_token))).status, 401);

    // The document, and nothing else: never its jwks_uri.
    assert.ok(r.fetched.length > 0);
    assert.deepEqual([...new Set(r.fetched)], [ID]);
    assert.ok(!r.fetched.includes(CHATGPT.jwks_uri));
  });

  test("a client_assertion at the token endpoint is ignored: it authenticates nothing, refuses nothing, fetches nothing", async () => {
    const r = await open();
    const a = await authorize(r, "assert@example.com");
    const withAssertion = { client_assertion_type: ASSERTION_TYPE, client_assertion: assertion(a.as.token_endpoint!) };

    // Without the PKCE verifier the assertion is worth nothing: the code is refused as for any client.
    const wrong = await tokenRequest(a.as, { grant_type: "authorization_code", code: a.code, redirect_uri: REDIRECT, client_id: ID, code_verifier: oauth.generateRandomCodeVerifier(), resource: a.resource, ...withAssertion });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body["error"], "invalid_grant");

    // A fresh code, then ChatGPT's likely request: client_id, the verifier AND an assertion. 200, as `none`.
    const b = await authorize(r, "assert2@example.com");
    const ok = await tokenRequest(b.as, { grant_type: "authorization_code", code: b.code, redirect_uri: REDIRECT, client_id: ID, code_verifier: b.verifier, resource: b.resource, ...withAssertion });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const access = String(ok.body["access_token"]);
    assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(access))).status, 200);

    // A refresh with an assertion beside client_id: the same.
    const refreshed = await tokenRequest(b.as, { grant_type: "refresh_token", refresh_token: String(ok.body["refresh_token"]), client_id: ID, ...withAssertion });
    assert.equal(refreshed.status, 200, JSON.stringify(refreshed.body));

    // An assertion ALONE (no client_id in the body) names no client to this server: invalid_request,
    // never a client found through the assertion's own `sub`. (Phone's 10-27 connect got a client_id from
    // ChatGPT, in the body or a Basic header: its token route takes either, so which is unknown.)
    const c = await authorize(r, "assert3@example.com");
    const alone = await tokenRequest(c.as, { grant_type: "authorization_code", code: c.code, redirect_uri: REDIRECT, code_verifier: c.verifier, resource: c.resource, ...withAssertion });
    assert.equal(alone.status, 400, JSON.stringify(alone.body));
    assert.equal(alone.body["error"], "invalid_request");

    // And the other shape to watch for: client_id only in a Basic header with an empty secret. The
    // library reads Basic as client_secret_basic and refuses an empty secret, so here (unlike Phone)
    // a public client's client_id has to be in the body. Pinned, so a live failure of this kind is known.
    const basic = await fetch(c.as.token_endpoint!, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json", authorization: `Basic ${Buffer.from(`${encodeURIComponent(ID)}:`).toString("base64")}` },
      body: new URLSearchParams({ grant_type: "authorization_code", code: c.code, redirect_uri: REDIRECT, code_verifier: c.verifier, resource: c.resource }).toString(),
    });
    assert.equal(basic.status, 400, await basic.clone().text());
    assert.equal(((await basic.json()) as Record<string, unknown>)["error"], "invalid_request");

    assert.deepEqual([...new Set(r.fetched)], [ID], "the assertion's key set was never fetched");
  });

  test("other key-based documents: inline jwks and self_signed_tls_client_auth become `none` and sign in; an HTTPS:// id in capitals is the same", async () => {
    const JWKS_ID = "https://jwks.example/client.json";
    const TLS_ID = "https://tls.example/client.json";
    const UPPER_ID = "HTTPS://upper.example/client.json";
    const back = (host: string): string => `https://${host}/callback`;
    const inlineKey = { kty: "RSA", kid: "k1", use: "sig", alg: "RS256", e: "AQAB", n: "sXchDaQebHnPiGvyDOAT4saGEUetSyo9MKLOoWFsueri23bOdgWp4Dy1WlUzewbgBHod5pcM9H95GQRV3JDXboIRROSBigeC5yjU1hGzHHyXss8UDprecbAYxknTcQkhslANGRUZmdTOQ5qTRsLAt6BTYuyvVRdhS8exSZEy_c4gs_7svlJJQ4H9_NxsiIoLwAEk7-Q3UXERGYw_75IDrGA84-lA_-Ct4eTlXHBIY2EaV7t7LjJaynVJCpkv4LKjTTAumiGUIuQhrNhZLuF_RJLqHpM2kgWFLU7-VTdL1VbC2tejvcI2BlMkEpk1BzBZI0KQB0GaDWFLN-aEAw3vRw" };
    const r = await open({
      [JWKS_ID]: { client_id: JWKS_ID, redirect_uris: [back("jwks.example")], token_endpoint_auth_method: "private_key_jwt", jwks: { keys: [inlineKey] }, grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] },
      [TLS_ID]: { client_id: TLS_ID, redirect_uris: [back("tls.example")], token_endpoint_auth_method: "self_signed_tls_client_auth", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] },
      [UPPER_ID]: { client_id: UPPER_ID, redirect_uris: [back("upper.example")], token_endpoint_auth_method: "private_key_jwt", jwks_uri: "https://upper.example/jwks.json" },
    });
    for (const [id, host] of [[JWKS_ID, "jwks.example"], [TLS_ID, "tls.example"], [UPPER_ID, "upper.example"]] as const) {
      const a = await authorize(r, `${host}@example.com`, id, back(host));
      assert.match(a.allowHtml, new RegExp(`<h1>Connect ${host.replace(".", "\\.")} to your memory\\?</h1>`), id);
      const meta = (await r.app.oauth.provider.Client.find(id))!.metadata() as Record<string, unknown>;
      assert.equal(meta["token_endpoint_auth_method"], "none", id);
      assert.equal(meta["jwks"], undefined, id);
      assert.equal(meta["jwks_uri"], undefined, id);
      const tokens = await oauth.processAuthorizationCodeResponse(
        a.as,
        { client_id: id, token_endpoint_auth_method: "none" },
        await oauth.authorizationCodeGrantRequest(a.as, { client_id: id, token_endpoint_auth_method: "none" }, oauth.None(), a.params, back(host), a.verifier, { additionalParameters: { resource: a.resource }, ...insecure }),
      );
      assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(tokens.access_token))).status, 200, id);
    }
    // Only the three documents were fetched; never a key set.
    assert.deepEqual([...new Set(r.fetched)].sort(), [JWKS_ID, TLS_ID, UPPER_ID].sort());
  });

  test("a document with jwks_uri beside sector_identifier_uri is still refused, and only the document is fetched", async () => {
    const SECTOR_ID = "https://sector.example/client.json";
    const r = await open({ [SECTOR_ID]: { ...CHATGPT, client_id: SECTOR_ID, redirect_uris: ["https://sector.example/callback"], sector_identifier_uri: "https://internal.example/sector.json" } });
    const as = await oauth.processDiscoveryResponse(new URL(r.origin), await oauth.discoveryRequest(new URL(r.origin), { algorithm: "oauth2", ...insecure }));
    const u = new URL(as.authorization_endpoint!);
    u.search = new URLSearchParams({ client_id: SECTOR_ID, redirect_uri: "https://sector.example/callback", response_type: "code", scope: "memory", code_challenge: await oauth.calculatePKCECodeChallenge(oauth.generateRandomCodeVerifier()), code_challenge_method: "S256", state: "s" }).toString();
    const res = await fetch(u, { redirect: "manual" });
    assert.equal(res.status, 400);
    assert.match(await res.text(), /invalid_client_metadata: sector_identifier_uri is not accepted by this server/);
    assert.deepEqual([...new Set(r.fetched)], [SECTOR_ID]);
  });

  test("registration still refuses jwks_uri and jwks, even beside an https client_id", async () => {
    const r = await open();
    const reg = `${r.origin}/oauth/register`;
    for (const extra of [{ jwks_uri: CHATGPT.jwks_uri }, { jwks: { keys: [] } }, { client_id: ID, jwks_uri: CHATGPT.jwks_uri }, { client_id: ID, token_endpoint_auth_method: "private_key_jwt", jwks_uri: CHATGPT.jwks_uri }]) {
      const res = await fetch(reg, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token_endpoint_auth_method: "none", redirect_uris: [REDIRECT], ...extra }) });
      const body = (await res.json()) as Record<string, unknown>;
      assert.equal(res.status, 400, JSON.stringify(extra));
      assert.equal(body["error"], "invalid_client_metadata", JSON.stringify(body));
    }
    assert.equal(r.fetched.length, 0, "registration fetched nothing");
  });
});

describe("CG2: ChatGPT asks for `openid memory`", () => {
  test("authorize with `openid memory` -> Allow -> back to ChatGPT with a code (no second Allow page) -> token -> /mcp -> refresh", async () => {
    const r = await open();
    const a = await authorize(r, "openid@example.com", ID, REDIRECT, "openid memory");
    // Why ChatGPT may ask for `openid` at all: the library's default `claims.openid` survives our
    // `claims: {}`, so the authorization-server document lists it (the resource metadata lists
    // `memory` alone). Pinned, so a change to what is advertised is a choice: it is declined at Allow.
    assert.deepEqual(a.as.scopes_supported, ["memory", "openid"]);
    const client = { client_id: ID, token_endpoint_auth_method: "none" } as const;
    const res = await oauth.authorizationCodeGrantRequest(a.as, client, oauth.None(), a.params, REDIRECT, a.verifier, { additionalParameters: { resource: a.resource }, ...insecure });
    const raw = (await res.clone().json()) as Record<string, unknown>;
    assert.equal(res.status, 200, JSON.stringify(raw));
    assert.equal(raw["scope"], "memory", "granted `memory` only");
    assert.equal(raw["id_token"], undefined, "no ID token is issued");
    assert.equal(typeof raw["refresh_token"], "string");
    const access = String(raw["access_token"]);
    assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(access))).status, 200);

    // A refresh that names no scope (the usual one): `memory`, still no ID token.
    const refreshed = await tokenRequest(a.as, { grant_type: "refresh_token", refresh_token: String(raw["refresh_token"]), client_id: ID });
    assert.equal(refreshed.status, 200, JSON.stringify(refreshed.body));
    assert.equal(refreshed.body["scope"], "memory");
    assert.equal(refreshed.body["id_token"], undefined);
    assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(String(refreshed.body["access_token"])))).status, 200);
    // One naming `memory` works too; one naming `openid memory` again is narrowed to `memory`, not
    // refused (the library alone would say `invalid_scope`, an hour after ChatGPT connects).
    const named = await tokenRequest(a.as, { grant_type: "refresh_token", refresh_token: String(refreshed.body["refresh_token"]), client_id: ID, scope: "memory" });
    assert.equal(named.status, 200, JSON.stringify(named.body));
    const wider = await tokenRequest(a.as, { grant_type: "refresh_token", refresh_token: String(named.body["refresh_token"]), client_id: ID, scope: "openid memory" });
    assert.equal(wider.status, 200, JSON.stringify(wider.body));
    assert.equal(wider.body["scope"], "memory");
    assert.equal(wider.body["id_token"], undefined);
    assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(String(wider.body["access_token"])))).status, 200);

    // The grant records `openid` as declined, `memory` alone as granted.
    const personId = r.app.accounts.personByIdentity("email", "openid@example.com")!;
    const [conn] = await r.app.oauth.connections.list(personId);
    const grant = await r.app.oauth.provider.Grant.find(conn!.id);
    assert.equal(grant!.getOIDCScope(), "memory");
    assert.equal(grant!.getRejectedOIDCScope(), "openid");
  });

  test("a wider ask (`openid memory profile email offline_access admin`) still gets `memory` alone and no ID token", async () => {
    const r = await open();
    const a = await authorize(r, "wide@example.com", ID, REDIRECT, "openid memory profile email offline_access admin");
    const ok = await tokenRequest(a.as, { grant_type: "authorization_code", code: a.code, redirect_uri: REDIRECT, client_id: ID, code_verifier: a.verifier, resource: a.resource });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body["scope"], "memory");
    assert.equal(ok.body["id_token"], undefined);
    assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(String(ok.body["access_token"])))).status, 200);
  });

  test("a refresh can't gain a scope: extras beside `memory` are dropped, and one naming only scopes it doesn't hold is refused", async () => {
    const r = await open();
    const a = await authorize(r, "refresh-gain@example.com", ID, REDIRECT, "openid memory");
    const ok = await tokenRequest(a.as, { grant_type: "authorization_code", code: a.code, redirect_uri: REDIRECT, client_id: ID, code_verifier: a.verifier, resource: a.resource });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    let refresh = String(ok.body["refresh_token"]);

    const extras = await tokenRequest(a.as, { grant_type: "refresh_token", refresh_token: refresh, client_id: ID, scope: "memory admin profile openid offline_access" });
    assert.equal(extras.status, 200, JSON.stringify(extras.body));
    assert.equal(extras.body["scope"], "memory");
    assert.equal(extras.body["id_token"], undefined);
    refresh = String(extras.body["refresh_token"]);

    // Asking only for what was never granted: refused as before, never narrowed to `memory`.
    for (const scope of ["openid", "admin profile"]) {
      const none = await tokenRequest(a.as, { grant_type: "refresh_token", refresh_token: refresh, client_id: ID, scope });
      assert.equal(none.status, 400, `${scope}: ${JSON.stringify(none.body)}`);
      assert.equal(none.body["error"], "invalid_scope", scope);
    }
    // A refused refresh leaves the refresh token as it was: it still works for `memory`.
    const after = await tokenRequest(a.as, { grant_type: "refresh_token", refresh_token: refresh, client_id: ID });
    assert.equal(after.status, 200, JSON.stringify(after.body));
    assert.equal(after.body["scope"], "memory");

    // The token body is read up front now: one past the library's own 56 KiB limit is still refused.
    const big = await tokenRequest(a.as, { grant_type: "refresh_token", refresh_token: refresh, client_id: ID, pad: "x".repeat(57 * 1024) });
    assert.equal(big.status, 400, JSON.stringify(big.body).slice(0, 300));
    assert.equal(big.body["error"], "invalid_request");
  });

  test("`openid` alone, without `memory`: Allow sends ChatGPT an error, not a code and not another Allow page", async () => {
    const r = await open();
    const errs: { error?: string; error_detail?: string }[] = [];
    r.app.oauth.provider.on("authorization.error", (_ctx: unknown, err: { error?: string; error_detail?: string }) => errs.push(err));
    const at = await toAllow(r, "openid-only@example.com", ID, REDIRECT, "openid");
    const loc = await pressAllow(r, at.browser, at.allowPath, at.allowHtml);
    assert.equal(loc.searchParams.get("code"), null);
    assert.equal(loc.searchParams.get("error"), "access_denied", loc.toString());
    // The library's own check after consent is met: nothing it may put in a code was granted.
    assert.deepEqual(errs.map((e) => [e.error, e.error_detail]), [["access_denied", "authorization request resolved without requesting interactions but no scope was granted"]]);
  });

  test("`memory` alone (claude.ai's shape) is unchanged: nothing declined, `memory` granted, no ID token", async () => {
    const r = await open();
    const a = await authorize(r, "memory-only@example.com");
    const ok = await tokenRequest(a.as, { grant_type: "authorization_code", code: a.code, redirect_uri: REDIRECT, client_id: ID, code_verifier: a.verifier, resource: a.resource });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body["scope"], "memory");
    assert.equal(ok.body["id_token"], undefined);
    const personId = r.app.accounts.personByIdentity("email", "memory-only@example.com")!;
    const [conn] = await r.app.oauth.connections.list(personId);
    const grant = await r.app.oauth.provider.Grant.find(conn!.id);
    assert.equal(grant!.getOIDCScope(), "memory");
    assert.equal(grant!.getRejectedOIDCScope(), "");
  });

  test("if Allow still can't satisfy the library, the person sees a plain error page, not a fresh Allow page", async () => {
    const r = await open();
    const at = await toAllow(r, "guard@example.com");
    let res = await at.browser.form(at.allowPath, { csrf: csrfOf(at.allowHtml), decision: "allow" });
    assert.equal(res.status, 303);
    // The grant Allow just made is gone before the resume reads it: the library asks for consent again.
    r.app.oauth.revokeAll(r.app.accounts.personByIdentity("email", "guard@example.com")!);
    let loc = new URL(res.headers.get("location")!, r.origin);
    for (let i = 0; i < 5 && !loc.pathname.startsWith("/oauth/allow/"); i++) {
      res = await at.browser.go(loc.toString());
      assert.equal(res.status, 303, `hop ${String(i)}: ${String(res.status)}`);
      loc = new URL(res.headers.get("location")!, r.origin);
    }
    assert.match(loc.pathname, /^\/oauth\/allow\//, "the library asked for consent again");
    res = await at.browser.go(loc.pathname);
    assert.equal(res.status, 400);
    const html = await res.text();
    assert.match(html, /That app can't connect yet/);
    assert.doesNotMatch(html, /<form/, "no Allow button to press again");
  });
});
