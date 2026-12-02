/**
 * A connection outlives the OAuth library's own 24 h login session (2026-12-01, found in the review of #898).
 *
 * oidc-provider binds every code and token to its login Session unless `expiresWithSession` says no: its
 * default is "no `offline_access` scope", and this server never grants that scope. So without the setting,
 * once that Session expired (24 h) or was deleted, `/mcp` was 401 and a refresh `invalid_grant`, and a
 * second sign-in of the same app in the same browser (the Session's `grantIdFor` re-pointed) killed the
 * first connection's tokens. Through the real hosted door (`createApp` on a free port, real OAuth, `/mcp`):
 *
 *   - the Session row expired, then deleted: `/mcp` and refresh still work;
 *   - a second Claude Code sign-in in the same browser (a loopback client: Allow every time, a new grant)
 *     leaves the first connection's tokens working, and the account page lists both;
 *   - tokens minted before the fix (`expiresWithSession: true` in their payload, copied forward on every
 *     refresh) are unbound when the store opens, once: they too outlive the Session;
 *   - sign-out still leaves connections alone, as before; disconnect and account delete (`revokeAll`) still
 *     end them at once; suspension pauses them (`isLive`) and restoring the account revives them.
 *
 * Hermetic: a temp data root per test, removed after; an in-memory mailer; a stub spawner; no network.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { OidcStore } from "../src/oauth-adapter.js";
import { rpc, tempRoot } from "./helpers.js";
import { CLAUDE_CODE_CIMD, CLAUDE_CODE_CIMD_URL, bearer, connect, csrfOf, rig } from "./oauth-rig.js";
import type { Connected, Rig } from "./oauth-rig.js";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];

beforeEach(() => {
  tmp = tempRoot("oauth-session");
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
  return r;
}

const mcp = async (r: Rig, access: string): Promise<number> => (await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(access))).status;

/** A refresh as a public client: the new tokens on 200, else the error. */
async function refresh(r: Rig, c: Connected, token: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${r.origin}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: token, client_id: c.clientId }).toString(),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

const sessionRows = (r: Rig): number => r.app.oauth.store.db.get<{ n: number }>("SELECT count(*) AS n FROM oidc WHERE model = 'Session'")!.n;

describe("a connection outlives the library's 24 h login session", () => {
  test("the Session expired, then deleted: /mcp and refresh still work", async () => {
    const r = await open();
    const c = await connect(r, { email: "lasting@example.com", invite: r.app.accounts.createInvite().code });
    assert.equal(await mcp(r, c.access), 200);
    assert.ok(sessionRows(r) > 0, "the library made its login session");

    // A day on: the Session row has expired (the adapter reads it as gone).
    r.app.oauth.store.db.run("UPDATE oidc SET expires_at = ? WHERE model = 'Session'", Date.now() - 1000);
    assert.equal(await mcp(r, c.access), 200, "the access token outlives the expired session");
    const first = await refresh(r, c, c.refresh);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(await mcp(r, String(first.body["access_token"])), 200);

    // And deleted outright.
    r.app.oauth.store.db.run("DELETE FROM oidc WHERE model = 'Session'");
    assert.equal(sessionRows(r), 0);
    assert.equal(await mcp(r, String(first.body["access_token"])), 200);
    const second = await refresh(r, c, String(first.body["refresh_token"]));
    assert.equal(second.status, 200, JSON.stringify(second.body));
    assert.equal(await mcp(r, String(second.body["access_token"])), 200);
  });

  test("a second sign-in of the same app in the same browser leaves the first connection working; the account page lists both", async () => {
    const r = await open();
    r.cimd.set(CLAUDE_CODE_CIMD_URL, CLAUDE_CODE_CIMD);
    const first = await connect(r, { clientId: CLAUDE_CODE_CIMD_URL, redirectUri: "http://localhost:3118/callback", email: "twice@example.com", invite: r.app.accounts.createInvite().code });
    // Claude Code is a native client: Allow every time, so a new grant, in the same browser and library session.
    const second = await connect(r, { clientId: CLAUDE_CODE_CIMD_URL, redirectUri: "http://localhost:3119/callback", browser: first.browser });
    assert.equal(await mcp(r, second.access), 200);
    assert.equal(await mcp(r, first.access), 200, "the first connection's access token still works");
    const renewed = await refresh(r, first, first.refresh);
    assert.equal(renewed.status, 200, JSON.stringify(renewed.body));
    assert.equal(await mcp(r, String(renewed.body["access_token"])), 200);
    const personId = r.app.accounts.personByIdentity("email", "twice@example.com")!;
    assert.equal((await r.app.oauth.connections.list(personId)).length, 2, "two live connections, two rows");
  });

  test("tokens minted before the fix are unbound when the store opens: they outlive a deleted Session; a second open changes nothing", async () => {
    const r = await open();
    const c = await connect(r, { email: "older@example.com", invite: r.app.accounts.createInvite().code });
    const db = r.app.oauth.store.db;
    // As a pre-fix server minted them: every code and token bound to the library's login session.
    db.run("UPDATE oidc SET payload = json_set(payload, '$.expiresWithSession', json('true')) WHERE model IN ('AccessToken', 'RefreshToken', 'AuthorizationCode')");
    const bound = (): number => db.get<{ n: number }>("SELECT count(*) AS n FROM oidc WHERE json_extract(payload, '$.expiresWithSession') = 1")!.n;
    assert.ok(bound() >= 2, "an access and a refresh token, bound");
    // While bound, the Session's loss is fatal (the bug the open heals).
    const sessions = db.all<Record<string, unknown>>("SELECT * FROM oidc WHERE model = 'Session'");
    db.run("DELETE FROM oidc WHERE model = 'Session'");
    assert.equal(await mcp(r, c.access), 401, "bound and session-less: refused, as before the fix");
    // Put the Session back, so the open below is what heals, not the order of events.
    for (const row of sessions) db.run("INSERT INTO oidc (model, key, payload, grant_id, uid_hash, account_id, expires_at, consumed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", ...(["model", "key", "payload", "grant_id", "uid_hash", "account_id", "expires_at", "consumed_at"].map((k) => row[k] ?? null) as (string | number | null)[]));
    assert.equal(await mcp(r, c.access), 200);

    // The store opens again (a restart): every bound row is unbound, once.
    const path = join(tmp.root, "data", "control", "oauth.sqlite");
    const reopened = new OidcStore(path);
    assert.ok(reopened.unboundAtOpen >= 2, String(reopened.unboundAtOpen));
    reopened.close();
    assert.equal(bound(), 0);
    const again = new OidcStore(path);
    assert.equal(again.unboundAtOpen, 0, "a second open changes nothing");
    again.close();

    db.run("DELETE FROM oidc WHERE model = 'Session'");
    assert.equal(await mcp(r, c.access), 200, "the old access token outlives the Session now");
    const renewed = await refresh(r, c, c.refresh);
    assert.equal(renewed.status, 200, JSON.stringify(renewed.body));
    assert.equal(await mcp(r, String(renewed.body["access_token"])), 200);
    const next = await refresh(r, c, String(renewed.body["refresh_token"]));
    assert.equal(next.status, 200, JSON.stringify(next.body));
  });

  test("sign-out leaves connections alone, as before; suspension pauses them and restoring revives them; disconnect and revokeAll (delete) end them at once", async () => {
    const r = await open();
    const c = await connect(r, { email: "ends@example.com", invite: r.app.accounts.createInvite().code });
    const account = await (await c.browser.go("/account")).text();
    assert.equal((await c.browser.form("/logout", { csrf: csrfOf(account) })).status, 303);
    assert.equal(await mcp(r, c.access), 200, "signing out of the web pages doesn't disconnect the app");
    const renewed = await refresh(r, c, c.refresh);
    assert.equal(renewed.status, 200, JSON.stringify(renewed.body));
    const access = String(renewed.body["access_token"]);

    const personId = r.app.accounts.personByIdentity("email", "ends@example.com")!;
    r.app.accounts.setState(personId, "suspended");
    assert.equal(await mcp(r, access), 401, "suspended: paused");
    r.app.accounts.setState(personId, "active");
    assert.equal(await mcp(r, access), 200, "restored: the same connection works again");

    // Disconnect, from the account page: that connection ends.
    const d = await connect(r, { email: "ends-d@example.com", invite: r.app.accounts.createInvite().code });
    const page = await (await d.browser.go("/account")).text();
    const id = /name="id" value="([^"]+)"/.exec(page)![1]!;
    assert.equal((await d.browser.form("/account/disconnect", { csrf: csrfOf(page), id })).status, 303);
    assert.equal(await mcp(r, d.access), 401);
    const gone = await refresh(r, d, d.refresh);
    assert.equal(gone.body["error"], "invalid_grant");

    // revokeAll (account delete): every connection of that person ends, and the library's sessions.
    r.app.oauth.revokeAll(personId);
    assert.equal(await mcp(r, access), 401);
    const dead = await refresh(r, c, String(renewed.body["refresh_token"]));
    assert.equal(dead.status, 400);
    assert.equal(dead.body["error"], "invalid_grant");
    assert.equal(r.app.oauth.store.db.get<{ n: number }>("SELECT count(*) AS n FROM oidc WHERE model = 'Session' AND json_extract(payload, '$.accountId') = ?", personId)!.n, 0, "revokeAll ends that person's library sessions too");
  });
});
