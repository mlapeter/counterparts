/**
 * RT1 (2026-12-03): a refresh token presented again no longer ends the connection.
 *
 * Production, 12-03: ChatGPT's grants were live and not one of its tokens was. A spent (rotated)
 * refresh token presented again made the library destroy it, revoke every token of the grant and
 * answer `invalid_grant` (`oidc-provider/lib/actions/grants/refresh_token.js`, "already used"); the
 * Grant row stayed. ChatGPT re-presents one (a retry after a lost answer, or two refreshes at once).
 *
 *   - A: ChatGPT's refresh token (its exact client id) doesn't rotate, so presenting it again is harmless.
 *   - B: every other client's does, and one spent less than `REFRESH_REUSE_GRACE_S` (60 s) ago is read
 *     as unspent: it refreshes again, with fresh tokens. Past that, the replay rule as before.
 *
 * Through the real door: `createApp` on a free port, real OAuth (oauth-rig.ts), real `/mcp`. The
 * spend clock (`oauthSpendClock`) is moved to cross the window; nothing else is. Hermetic: a temp data
 * root per test, removed after; an in-memory mailer; CIMD documents from fixtures; a stub spawner.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, test } from "node:test";

import { rpc, tempRoot } from "./helpers.js";
import { REFRESH_REUSE_GRACE_S } from "../src/oauth-adapter.js";
import { CHATGPT_CLIENT_ID, rotatesRefreshToken } from "../src/oauth.js";
import { CALLBACK, CLAUDE_CODE_CIMD, CLAUDE_CODE_CIMD_URL, bearer, connect, rig } from "./oauth-rig.js";
import type { Connected, Rig } from "./oauth-rig.js";

/** ChatGPT's document as chatgpt.com served it on 2026-12-01 (CG1's fixture). */
const CHATGPT = JSON.parse(readFileSync(new URL("./fixtures/chatgpt-client.json", import.meta.url), "utf8")) as Record<string, unknown> & { client_id: string; redirect_uris: string[] };
const CLAUDE_AI_ID = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const CLAUDE_AI = { client_id: CLAUDE_AI_ID, client_name: "Claude", client_uri: "https://claude.ai", redirect_uris: [CALLBACK], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" };

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];

beforeEach(() => {
  tmp = tempRoot("rt1");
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

interface Rt1Rig extends Rig {
  /** Moves the spend clock (when a refresh token was spent, and its grace) by `s` seconds more. */
  later: (s: number) => void;
}

/** The spend clock is frozen (moved only by `later`): a real second passing mid-test can't move a spend across the window. */
async function open(): Promise<Rt1Rig> {
  let t = Date.now();
  const r = await rig(tmp.root, { oauthSpendClock: () => t });
  r.cimd.set(CHATGPT.client_id, CHATGPT);
  r.cimd.set(CLAUDE_AI_ID, CLAUDE_AI);
  r.cimd.set(CLAUDE_CODE_CIMD_URL, CLAUDE_CODE_CIMD);
  closers.push(() => r.close());
  return { ...r, later: (s) => (t += s * 1000) };
}

async function connectAs(r: Rig, email: string, clientId?: string): Promise<Connected> {
  return connect(r, {
    ...(clientId === undefined ? {} : { clientId }),
    redirectUri: clientId === CHATGPT.client_id ? CHATGPT.redirect_uris[0]! : CALLBACK,
    email,
    invite: r.app.accounts.createInvite().code,
  });
}

interface Answer {
  status: number;
  body: Record<string, unknown>;
}

/** A refresh as a public client sends it: a form with its client id. */
async function refresh(r: Rig, clientId: string, token: string): Promise<Answer> {
  const res = await fetch(`${r.origin}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: token, client_id: clientId }).toString(),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

const mcp = async (r: Rig, access: string): Promise<number> => (await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(access))).status;
const ok = (a: Answer): Record<string, unknown> => {
  assert.equal(a.status, 200, JSON.stringify(a.body));
  return a.body;
};
const grantOf = (r: Rig, email: string): string => {
  const grants = r.app.oauth.store.grantsOf(r.app.accounts.personByIdentity("email", email)!);
  assert.equal(grants.length, 1);
  return grants[0]!.id;
};
/** Plain objects: node:sqlite's rows have a null prototype, which `deepEqual` tells apart from `{}`. */
const refreshRows = (r: Rig, grantId: string): { consumed_at: number | null }[] =>
  r.app.oauth.store.db.all<{ consumed_at: number | null }>("SELECT consumed_at FROM oidc WHERE model = 'RefreshToken' AND grant_id = ? ORDER BY rowid", grantId).map((x) => ({ consumed_at: x.consumed_at }));
const invalidGrants = (r: Rig): number => r.app.errors.day()["oauth.token.invalid_grant"] ?? 0;

describe("RT1 A: ChatGPT's refresh token doesn't rotate", () => {
  test("only ChatGPT's exact client id is spared rotation", () => {
    assert.equal(rotatesRefreshToken(CHATGPT_CLIENT_ID), false);
    for (const id of ["https://claude.ai/oauth/mcp-oauth-client-metadata", "https://chatgpt.com/oauth/client.json/", "https://chatgpt.com/oauth/client.json?x=1", "HTTPS://CHATGPT.COM/oauth/client.json", "https://chatgpt.com.evil.example/oauth/client.json", "some-dcr-client-id"]) {
      assert.equal(rotatesRefreshToken(id), true, id);
    }
    assert.equal(CHATGPT.client_id, CHATGPT_CLIENT_ID, "the fixture is the id the rule names");
  });

  test("refresh, then the SAME token again (and again, an hour of spend clock later): the connection lives; /mcp works with the newest access token", async () => {
    const r = await open();
    const c = await connectAs(r, "chatgpt@example.com", CHATGPT_CLIENT_ID);
    const grantId = grantOf(r, "chatgpt@example.com");
    const first = ok(await refresh(r, CHATGPT_CLIENT_ID, c.refresh));
    assert.equal(first["refresh_token"], c.refresh, "not rotated: the same refresh token comes back");
    assert.notEqual(first["access_token"], c.access);
    const again = ok(await refresh(r, CHATGPT_CLIENT_ID, c.refresh));
    assert.equal(again["refresh_token"], c.refresh);
    assert.equal(await mcp(r, String(again["access_token"])), 200);
    // Never spent, so no window applies: long after, the same token still refreshes.
    r.later(3600);
    const later = ok(await refresh(r, CHATGPT_CLIENT_ID, c.refresh));
    assert.equal(await mcp(r, String(later["access_token"])), 200);
    assert.equal(await mcp(r, String(first["access_token"])), 200, "the earlier access tokens live out their hour");
    assert.deepEqual(refreshRows(r, grantId), [{ consumed_at: null }], "one refresh token, never spent");
    assert.equal(invalidGrants(r), 0);
  });

  test("two refreshes at once with one token: both answered, the grant lives", async () => {
    const r = await open();
    const c = await connectAs(r, "parallel-gpt@example.com", CHATGPT_CLIENT_ID);
    const both = await Promise.all([refresh(r, CHATGPT_CLIENT_ID, c.refresh), refresh(r, CHATGPT_CLIENT_ID, c.refresh)]);
    for (const a of both) assert.equal(await mcp(r, String(ok(a)["access_token"])), 200);
    assert.equal(ok(await refresh(r, CHATGPT_CLIENT_ID, c.refresh))["refresh_token"], c.refresh);
    assert.equal(r.app.oauth.store.grantActive(grantOf(r, "parallel-gpt@example.com")), true);
  });
});

describe("RT1 B: a spent refresh token, presented again", () => {
  test("claude.ai: within the window (up to 59 s) it refreshes again with fresh tokens; the window is from the first spend; past it, the grant is revoked and invalid_grant counted once", async () => {
    const r = await open();
    const c = await connectAs(r, "claude@example.com", CLAUDE_AI_ID);
    const grantId = grantOf(r, "claude@example.com");

    // Rotation as before for every client but ChatGPT.
    const second = ok(await refresh(r, CLAUDE_AI_ID, c.refresh));
    assert.notEqual(second["refresh_token"], c.refresh, "rotated");
    const spentAt = refreshRows(r, grantId)[0]!.consumed_at;
    assert.notEqual(spentAt, null, "the first one is spent");

    // 30 s on (the answer was lost; the client retries): fresh tokens, the connection lives.
    r.later(30);
    const retried = ok(await refresh(r, CLAUDE_AI_ID, c.refresh));
    assert.notEqual(retried["refresh_token"], c.refresh);
    assert.notEqual(retried["refresh_token"], second["refresh_token"], "a fresh refresh token, not the earlier answer");
    assert.equal(await mcp(r, String(retried["access_token"])), 200);
    assert.equal(await mcp(r, String(second["access_token"])), 200, "the first answer's tokens live too");
    // The re-present spent nothing again: the first spend's time stands (the window doesn't slide).
    assert.equal(refreshRows(r, grantId)[0]!.consumed_at, spentAt);

    // 59 s after the first spend: still inside.
    r.later(29);
    assert.equal(await mcp(r, String(ok(await refresh(r, CLAUDE_AI_ID, c.refresh))["access_token"])), 200);
    assert.equal(refreshRows(r, grantId)[0]!.consumed_at, spentAt, "not restamped by the second re-present either");
    // The newest refresh token goes on refreshing.
    const newest = ok(await refresh(r, CLAUDE_AI_ID, String(retried["refresh_token"])));
    assert.equal(await mcp(r, String(newest["access_token"])), 200);
    assert.equal(invalidGrants(r), 0, "nothing in the window counts as an error");

    // 60 s after the first spend (1 s after the last re-present, so a sliding window would still take it):
    // the replay rule, as before. Every token of the grant goes; the Grant row stays, as the library leaves it.
    r.later(1);
    const replay = await refresh(r, CLAUDE_AI_ID, c.refresh);
    assert.equal(replay.status, 400);
    assert.equal(replay.body["error"], "invalid_grant");
    assert.equal(replay.body["error_description"], "grant request is invalid");
    for (const a of [second, retried, newest]) assert.equal(await mcp(r, String(a["access_token"])), 401);
    const after = await refresh(r, CLAUDE_AI_ID, String(newest["refresh_token"]));
    assert.equal(after.body["error"], "invalid_grant");
    assert.deepEqual(refreshRows(r, grantId), [], "no refresh token of the grant is left");
    assert.equal(r.app.oauth.store.grantActive(grantId), false);
    // ERR1: the replay and the dead refresh after it, each counted once.
    assert.equal(invalidGrants(r), 2);
  });

  test("a registered (DCR) client: four refreshes at once with one token all answer and none revokes; four re-presents at once inside the window the same", async () => {
    const r = await open();
    const c = await connectAs(r, "raced@example.com");
    const grantId = grantOf(r, "raced@example.com");
    const raced = await Promise.all([0, 1, 2, 3].map(() => refresh(r, c.clientId, c.refresh)));
    for (const a of raced) assert.equal(await mcp(r, String(ok(a)["access_token"])), 200);
    r.later(10);
    const again = await Promise.all([0, 1, 2, 3].map(() => refresh(r, c.clientId, c.refresh)));
    for (const a of again) assert.equal(await mcp(r, String(ok(a)["access_token"])), 200);
    // Each answer is a chain of its own (the cost the window buys: CONTRACT), and each refreshes.
    const chains = new Set([...raced, ...again].map((a) => String(a.body["refresh_token"])));
    assert.equal(chains.size, 8);
    for (const t of chains) ok(await refresh(r, c.clientId, t));
    assert.equal(invalidGrants(r), 0);
    // Past the window, one replay of the first token ends every chain.
    r.later(REFRESH_REUSE_GRACE_S);
    assert.equal((await refresh(r, c.clientId, c.refresh)).body["error"], "invalid_grant");
    for (const a of [...raced, ...again]) assert.equal(await mcp(r, String(a.body["access_token"])), 401);
    assert.equal(r.app.oauth.store.grantActive(grantId), false);
  });

  test("the window doesn't loosen anything else: another client's id, or a disconnected connection, are still refused inside it", async () => {
    const r = await open();
    const c = await connectAs(r, "rules@example.com", CLAUDE_AI_ID);
    ok(await refresh(r, CLAUDE_AI_ID, c.refresh));
    // Another client presenting the spent token: the library's client check, before any spend is read.
    const other = await refresh(r, CLAUDE_CODE_CIMD_URL, c.refresh);
    assert.equal(other.body["error"], "invalid_grant");
    // Still the connection's own: the wrong client revoked nothing.
    ok(await refresh(r, CLAUDE_AI_ID, c.refresh));
    // A disconnect wins over the window.
    r.app.oauth.store.revokeGrant(grantOf(r, "rules@example.com"));
    assert.equal((await refresh(r, CLAUDE_AI_ID, c.refresh)).body["error"], "invalid_grant");
  });
});
