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
import { request } from "node:http";
import { afterEach, beforeEach, describe, test } from "node:test";

import * as oauth from "oauth4webapi";

import { followRefresh, rpc, tempRoot } from "./helpers.js";
import { DECLINABLE } from "../src/oauth.js";
import { Browser, CLAUDE_CODE_CIMD, CLAUDE_CODE_CIMD_URL, bearer, connect, csrfOf, insecure, rig, signInByLink } from "./oauth-rig.js";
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
/** `scope` null: no `scope` parameter at all. */
async function toAllow(r: Rig, email: string, clientId = ID, redirect = REDIRECT, scope: string | null = "memory"): Promise<AtAllow> {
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
    ...(scope === null ? {} : { scope }),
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
  let res = await followRefresh(browser, await browser.form(allowPath, { csrf: csrfOf(allowHtml), decision: "allow" }));
  assert.equal(res.status, 303, `Allow answered ${String(res.status)}`);
  let loc = new URL(res.headers.get("location")!, r.origin);
  for (let i = 0; i < 5 && res.status === 303 && loc.origin !== new URL(redirect).origin; i++) {
    // The resume after Allow reaches the app, never a fresh Allow page (the 0.4.3 loop, CG2).
    assert.doesNotMatch(loc.pathname, /^\/oauth\/allow\//, `Allow led back to the Allow page (hop ${String(i)})`);
    res = await followRefresh(browser, await browser.go(loc.toString()));
    assert.equal(res.status, 303, `hop ${String(i)} to ${loc.pathname} answered ${String(res.status)}: ${(await res.clone().text()).slice(0, 300)}`);
    loc = new URL(res.headers.get("location")!, r.origin);
  }
  assert.equal(loc.origin + loc.pathname, redirect);
  return loc;
}

/** Follow a 303 chain from `res` until it leaves for the app's redirect URI: the URL the app is sent to. */
async function followToApp(r: Rig, browser: Browser, res: Response, redirect = REDIRECT): Promise<URL> {
  let loc = new URL(res.headers.get("location")!, r.origin);
  for (let i = 0; i < 8 && loc.origin !== new URL(redirect).origin; i++) {
    const next = await followRefresh(browser, await browser.go(loc.toString()));
    assert.equal(next.status, 303, `hop ${String(i)} to ${loc.pathname} answered ${String(next.status)}: ${(await next.clone().text()).slice(0, 300)}`);
    loc = new URL(next.headers.get("location")!, r.origin);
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
    // library alone reads Basic as client_secret_basic and refuses an empty secret; since GM1 the
    // header is read as the public client's id (as Phone's token route does), so it works as `none`.
    const basic = await fetch(c.as.token_endpoint!, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json", authorization: `Basic ${Buffer.from(`${encodeURIComponent(ID)}:`).toString("base64")}` },
      body: new URLSearchParams({ grant_type: "authorization_code", code: c.code, redirect_uri: REDIRECT, code_verifier: c.verifier, resource: c.resource }).toString(),
    });
    assert.equal(basic.status, 200, await basic.clone().text());
    assert.equal(((await basic.json()) as Record<string, unknown>)["scope"], "memory");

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

  test("a refresh can't gain a scope: extras beside `memory` are dropped, only-OIDC is `memory`, and one naming something else without `memory` is refused", async () => {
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

    // Only scopes Allow declines (GM1): narrowed to `memory`, as authorize does, never wider.
    for (const scope of ["openid", "openid profile email", ""]) {
      const oidc = await tokenRequest(a.as, { grant_type: "refresh_token", refresh_token: refresh, client_id: ID, scope });
      assert.equal(oidc.status, 200, `${scope}: ${JSON.stringify(oidc.body)}`);
      assert.equal(oidc.body["scope"], "memory", scope);
      assert.equal(oidc.body["id_token"], undefined, scope);
      refresh = String(oidc.body["refresh_token"]);
    }
    // Asking for something else and not `memory`: refused as before, never narrowed to `memory`.
    for (const scope of ["admin", "admin profile", "openid admin"]) {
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

  test("no `memory` and something besides OIDC scopes (`admin`, `openid admin`): Allow sends the app access_denied, and saves no grant and no audit row, however often it's retried", async () => {
    const r = await open();
    for (const [n, scope] of [["admin", "admin"], ["admin-again", "admin"], ["openid-admin", "openid admin"]] as const) {
      const at = await toAllow(r, `nomem-${n}@example.com`, ID, REDIRECT, scope);
      const loc = await pressAllow(r, at.browser, at.allowPath, at.allowHtml);
      assert.equal(loc.searchParams.get("code"), null, n);
      assert.equal(loc.searchParams.get("error"), "access_denied", loc.toString());
      assert.equal(loc.searchParams.get("error_description"), "this server offers only memory", n);
      const personId = r.app.accounts.personByIdentity("email", `nomem-${n}@example.com`)!;
      assert.deepEqual(await r.app.oauth.connections.list(personId), [], `${n}: nothing shows as connected`);
      assert.equal(r.app.oauth.store.grantsOf(personId).length, 0, n);
      const actions = r.app.accounts.auditOf(personId).map((a) => a.action);
      assert.ok(!actions.includes("oauth.allowed"), `${n}: ${actions.join(",")}`);
    }
    // The same person retrying, in the same browser: still nothing saved.
    const at = await toAllow(r, "retry@example.com", ID, REDIRECT, "openid admin");
    await pressAllow(r, at.browser, at.allowPath, at.allowHtml);
    const authz = new URL(at.as.authorization_endpoint!);
    authz.search = new URLSearchParams({ client_id: ID, redirect_uri: REDIRECT, response_type: "code", scope: "openid admin", resource: at.resource, code_challenge: await oauth.calculatePKCECodeChallenge(oauth.generateRandomCodeVerifier()), code_challenge_method: "S256", state: "cg-1" }).toString();
    const res = await at.browser.go(authz.toString());
    assert.equal(res.status, 303);
    const allowPath = new URL(res.headers.get("location")!, r.origin).pathname;
    assert.match(allowPath, /^\/oauth\/allow\//);
    const html = await (await at.browser.go(allowPath)).text();
    const again = await pressAllow(r, at.browser, allowPath, html);
    assert.equal(again.searchParams.get("error"), "access_denied");
    const retrier = r.app.accounts.personByIdentity("email", "retry@example.com")!;
    assert.equal(r.app.oauth.store.grantsOf(retrier).length, 0);
    assert.ok(!r.app.accounts.auditOf(retrier).some((a) => a.action === "oauth.allowed"));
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

  test("if Allow still can't satisfy the library (its grant revoked first), the app is sent access_denied, not a fresh Allow page", async () => {
    const r = await open();
    const at = await toAllow(r, "guard@example.com");
    const res = await at.browser.form(at.allowPath, { csrf: csrfOf(at.allowHtml), decision: "allow" });
    assert.equal(res.status, 200, "Allow answers with its own page; the resume waits for the refresh");
    // The grant Allow just made is gone before the resume reads it: the library asks for consent again.
    r.app.oauth.revokeAll(r.app.accounts.personByIdentity("email", "guard@example.com")!);
    const loc = await followToApp(r, at.browser, await followRefresh(at.browser, res));
    assert.equal(loc.searchParams.get("code"), null);
    assert.equal(loc.searchParams.get("error"), "access_denied", loc.toString());
    assert.equal(loc.searchParams.get("error_description"), "the sign-in could not finish after Allow; start connecting again from the app");
  });

  test("the guard with the grant still there (its declined `openid` stripped): access_denied to the app, that grant alone is removed, and the failure is audited", async () => {
    const r = await open();
    const at = await toAllow(r, "guard2@example.com", ID, REDIRECT, "openid memory");
    const personId = r.app.accounts.personByIdentity("email", "guard2@example.com")!;
    // Earlier connections of the same person: one for ChatGPT itself, one for another app. They stay.
    const earlier: string[] = [];
    for (const clientId of [ID, "https://other.example/client.json"]) {
      const g = new r.app.oauth.provider.Grant({ accountId: personId, clientId });
      g.addResourceScope(at.resource, "memory");
      g.addOIDCScope("memory");
      const id = await g.save();
      // Connections that worked (used at /mcp): DIR1's clean-up of never-used Allows leaves them alone.
      r.app.oauth.store.touchGrant(id, 0);
      earlier.push(id);
    }
    const res = await at.browser.form(at.allowPath, { csrf: csrfOf(at.allowHtml), decision: "allow" });
    assert.equal(res.status, 200, "Allow answers with its own page; the resume waits for the refresh");
    const made = r.app.oauth.store.grantsOf(personId).find((g) => !earlier.includes(g.id));
    assert.ok(made !== undefined, "Allow saved a grant");
    // Strip what Allow declined: the resume finds `openid` neither granted nor declined, and asks again.
    const grant = (await r.app.oauth.provider.Grant.find(made.id))!;
    (grant as unknown as { rejected?: unknown }).rejected = undefined;
    await grant.save();
    const loc = await followToApp(r, at.browser, await followRefresh(at.browser, res));
    assert.equal(loc.searchParams.get("code"), null);
    assert.equal(loc.searchParams.get("error"), "access_denied", loc.toString());
    assert.equal(loc.searchParams.get("error_description"), "the sign-in could not finish after Allow; start connecting again from the app");
    assert.deepEqual(r.app.oauth.store.grantsOf(personId).map((g) => g.id).sort(), [...earlier].sort(), "the first Allow's grant is gone, the earlier two stay");
    assert.equal((await r.app.oauth.connections.list(personId)).length, 2);
    const actions = r.app.accounts.auditOf(personId).map((a) => a.action);
    assert.ok(actions.includes("oauth.allowed") && actions.includes("oauth.failed"), actions.join(","));
  });

  test("`openid memory` from a dynamically registered client and from Claude Code's loopback client: `memory`, no ID token", async () => {
    const r = await open({ [CLAUDE_CODE_CIMD_URL]: CLAUDE_CODE_CIMD });
    const dcr = await connect(r, { scope: "openid memory", email: "dcr-openid@example.com", invite: r.app.accounts.createInvite().code });
    assert.equal(dcr.scope, "memory");
    assert.equal(dcr.idToken, undefined);
    assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(dcr.access))).status, 200);
    const cc = await connect(r, { clientId: CLAUDE_CODE_CIMD_URL, redirectUri: "http://localhost:3118/callback", scope: "openid memory", email: "cc-openid@example.com", invite: r.app.accounts.createInvite().code });
    assert.equal(cc.scope, "memory");
    assert.equal(cc.idToken, undefined);
    assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(cc.access))).status, 200);
  });

  test("after an `openid memory` connect, a silent re-authorization (no Allow page) gets `memory` and no ID token", async () => {
    const r = await open();
    const a = await authorize(r, "silent@example.com", ID, REDIRECT, "openid memory");
    const first = await tokenRequest(a.as, { grant_type: "authorization_code", code: a.code, redirect_uri: REDIRECT, client_id: ID, code_verifier: a.verifier, resource: a.resource });
    assert.equal(first.status, 200, JSON.stringify(first.body));
    // Again, in the same browser: the grant (memory granted, openid declined) meets consent at once.
    const verifier = oauth.generateRandomCodeVerifier();
    const authz = new URL(a.as.authorization_endpoint!);
    authz.search = new URLSearchParams({ client_id: ID, redirect_uri: REDIRECT, response_type: "code", scope: "openid memory", resource: a.resource, code_challenge: await oauth.calculatePKCECodeChallenge(verifier), code_challenge_method: "S256", state: "cg-2" }).toString();
    const res = await a.browser.go(authz.toString());
    assert.equal(res.status, 303);
    const direct = new URL(res.headers.get("location")!, r.origin);
    assert.equal(direct.origin + direct.pathname, REDIRECT, `not silent: sent to ${direct.pathname}`);
    const code = direct.searchParams.get("code");
    assert.ok(code !== null, `no code: ${direct.toString()}`);
    const again = await tokenRequest(a.as, { grant_type: "authorization_code", code, redirect_uri: REDIRECT, client_id: ID, code_verifier: verifier, resource: a.resource });
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.equal(again.body["scope"], "memory");
    assert.equal(again.body["id_token"], undefined);
    const personId = r.app.accounts.personByIdentity("email", "silent@example.com")!;
    assert.equal(r.app.oauth.store.grantsOf(personId).length, 1, "the same one grant, reused");
  });

  test("the token body reader: a declared length over 56 KiB is refused up front, a chunked one while reading, both as the library answers; another charset goes to the library", async () => {
    const r = await open();
    const token = `${r.origin}/oauth/token`;
    // What the server saw of each token request's framing.
    const framing: { length: string | undefined; te: string | undefined }[] = [];
    r.app.server.on("request", (req: import("node:http").IncomingMessage) => {
      if (req.url === "/oauth/token") framing.push({ length: req.headers["content-length"], te: req.headers["transfer-encoding"] });
    });
    const pad = `grant_type=refresh_token&refresh_token=x&client_id=${encodeURIComponent(ID)}&pad=${"x".repeat(57 * 1024)}`;
    const shape = async (res: Response): Promise<Record<string, unknown>> => {
      const h = res.headers;
      return { status: res.status, body: await res.json(), type: h.get("content-type"), cache: h.get("cache-control"), acao: h.get("access-control-allow-origin"), aceh: h.get("access-control-expose-headers"), vary: h.get("vary") };
    };
    // The library's own answer: a charset it decodes itself, so the pre-read leaves it alone.
    const library = await shape(await fetch(token, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded; charset=iso-8859-1" }, body: pad }));
    assert.equal(library["status"], 400);
    assert.deepEqual(library["body"], { error: "invalid_request", error_description: "failed to parse the request body" });
    // Declared length (fetch sets it from a string body): refused before reading, the same answer.
    assert.deepEqual(await shape(await fetch(token, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: pad })), library);
    // Chunked, no declared length: refused once the read passes the limit, the same answer.
    // node:http with several writes and no Content-Length sends `Transfer-Encoding: chunked`.
    const chunkedResponse = (): Promise<Response> => new Promise<Response>((done, fail) => {
      const req = request(token, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" } }, (res) => {
        const parts: Buffer[] = [];
        res.on("data", (c: Buffer) => parts.push(c));
        res.on("end", () => {
          const headers = new Headers();
          for (const [k, v] of Object.entries(res.headers)) if (typeof v === "string") headers.set(k, v);
          done(new Response(Buffer.concat(parts), { status: res.statusCode ?? 0, headers }));
        });
      });
      req.on("error", fail);
      for (let o = 0; o < pad.length; o += 8192) req.write(pad.slice(o, o + 8192));
      req.end();
    });
    framing.length = 0;
    assert.deepEqual(await shape(await chunkedResponse()), library);
    assert.deepEqual(framing, [{ length: undefined, te: "chunked" }], "the server saw no declared length");
    // The refusal closes the connection: a request after it isn't read as the rest of the old body
    // (CI on bun, #898: a bare `400` with no CORS, now and then). Several times, as it was intermittent.
    for (let i = 0; i < 40; i++) {
      const refused = await chunkedResponse();
      assert.equal(refused.headers.get("connection"), "close");
      await refused.arrayBuffer();
      const next = await fetch(token, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", origin: "https://chatgpt.com" }, body: pad });
      await next.arrayBuffer();
      assert.equal(next.headers.get("access-control-allow-origin"), "https://chatgpt.com", `after refusal ${String(i)}: ${String(next.status)}`);
    }
    // With an Origin, the library reflects it; so do we.
    const withOrigin = async (cty: string): Promise<string | null> => (await fetch(token, { method: "POST", headers: { "content-type": cty, origin: "https://chatgpt.com" }, body: pad })).headers.get("access-control-allow-origin");
    assert.equal(await withOrigin("application/x-www-form-urlencoded"), "https://chatgpt.com");
    assert.equal(await withOrigin("application/x-www-form-urlencoded; charset=iso-8859-1"), "https://chatgpt.com");

    // A refresh in another charset isn't narrowed (left to the library, which refuses the extra scope
    // as before); in UTF-8, any case, quoted or not, it is.
    const a = await authorize(r, "charset@example.com", ID, REDIRECT, "openid memory");
    const ok = await tokenRequest(a.as, { grant_type: "authorization_code", code: a.code, redirect_uri: REDIRECT, client_id: ID, code_verifier: a.verifier, resource: a.resource });
    let refresh = String(ok.body["refresh_token"]);
    const send = async (cty: string): Promise<{ status: number; body: Record<string, unknown> }> => {
      const res = await fetch(token, { method: "POST", headers: { "content-type": cty }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refresh, client_id: ID, scope: "openid memory" }).toString() });
      return { status: res.status, body: (await res.json()) as Record<string, unknown> };
    };
    const latin = await send("application/x-www-form-urlencoded; charset=iso-8859-1");
    assert.equal(latin.status, 400, JSON.stringify(latin.body));
    assert.equal(latin.body["error"], "invalid_scope");
    for (const cty of ["application/x-www-form-urlencoded; charset=UTF-8", 'application/x-www-form-urlencoded; charset="utf-8"']) {
      const utf = await send(cty);
      assert.equal(utf.status, 200, `${cty}: ${JSON.stringify(utf.body)}`);
      assert.equal(utf.body["scope"], "memory");
      refresh = String(utf.body["refresh_token"]);
    }
  });

  test("only scopes the library could count are recorded as declined: `admin` and a URL are not stored in the grant", async () => {
    const r = await open();
    const a = await authorize(r, "declinable@example.com", ID, REDIRECT, "openid memory admin https://evil.example/x profile openid");
    // Everything the library counts as a scope is covered, or consent would loop again.
    for (const s of a.as.scopes_supported ?? []) assert.ok(s === "memory" || DECLINABLE.has(s), s);
    const personId = r.app.accounts.personByIdentity("email", "declinable@example.com")!;
    const [made] = r.app.oauth.store.grantsOf(personId);
    const grant = (await r.app.oauth.provider.Grant.find(made!.id))!;
    assert.equal(grant.getOIDCScope(), "memory");
    assert.equal(grant.getRejectedOIDCScope(), "openid profile");
  });
});
