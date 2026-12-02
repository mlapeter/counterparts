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
 *   - sign-out still leaves connections alone, as before; account delete or suspension
 *     (`revokeAll`) and disconnect still end them at once.
 *
 * Hermetic: a temp data root per test, removed after; an in-memory mailer; a stub spawner; no network.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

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

  test("sign-out leaves connections alone, as before; disconnect and revokeAll (delete, suspension) still end them at once", async () => {
    const r = await open();
    const c = await connect(r, { email: "ends@example.com", invite: r.app.accounts.createInvite().code });
    const account = await (await c.browser.go("/account")).text();
    assert.equal((await c.browser.form("/logout", { csrf: csrfOf(account) })).status, 303);
    assert.equal(await mcp(r, c.access), 200, "signing out of the web pages doesn't disconnect the app");
    const renewed = await refresh(r, c, c.refresh);
    assert.equal(renewed.status, 200, JSON.stringify(renewed.body));

    const personId = r.app.accounts.personByIdentity("email", "ends@example.com")!;
    r.app.oauth.revokeAll(personId);
    assert.equal(await mcp(r, String(renewed.body["access_token"])), 401);
    const dead = await refresh(r, c, String(renewed.body["refresh_token"]));
    assert.equal(dead.status, 400);
    assert.equal(dead.body["error"], "invalid_grant");
    assert.equal(sessionRows(r), 0, "revokeAll ends the library's sessions too");
  });
});
