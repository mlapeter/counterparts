/**
 * PLG1 piece 1 (2026-12-03): the per-person hooks key. Issued, listed and revoked on the account page behind
 * `AppOptions.hooksDoor`; only its hash kept; shown once; at most `HOOKS_KEYS_MAX` live; audited; and it opens
 * NOTHING but the hooks door: not `/mcp`, not the dashboard, not the account pages, not `/ops/counts`. (The door
 * itself, and an OAuth token refused there, are `plg1-hooks-door.test.ts`.)
 *
 * Through the real doors: a person signed up and connected as claude.ai does, then the account page's forms in
 * a cookie-keeping browser. Hermetic: a temp data root per test, removed after it; no network, no bucket.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { openDb } from "../../src/core/store/db.js";
import { HOOKS_KEYS_MAX, HOOKS_KEY_SHAPE } from "../src/hooks-keys.js";
import { HOOKS_KEYS_WORDS } from "../src/pages.js";
import { rpc, tempRoot } from "./helpers.js";
import { Browser, bearer, connect, csrfOf, rig } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

let tmp: { root: string; remove: () => void };
const closers: (() => Promise<void>)[] = [];
beforeEach(() => {
  tmp = tempRoot("plg1-key");
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c().catch(() => undefined);
  tmp.remove();
});

const COUNTS_TOKEN = "c".repeat(40);

async function setUp(extra: { hooksDoor?: boolean } = { hooksDoor: true }): Promise<{ r: Rig; access: string; browser: Browser; personId: string }> {
  const r = await rig(tmp.root, { ...extra, countsToken: COUNTS_TOKEN });
  closers.push(r.close);
  const c = await connect(r, { email: "key@example.com", invite: r.app.accounts.createInvite().code });
  const personId = r.app.accounts.sessionPerson(c.browser.jar.get("cp_session|/")?.v ?? null);
  assert.ok(personId !== null, "signed in");
  return { r, access: c.access, browser: c.browser, personId };
}

async function makeKey(browser: Browser, label = "claude.ai plugin"): Promise<Response> {
  const page = await (await browser.go("/account")).text();
  return browser.form("/account/hooks-key", { csrf: csrfOf(page), label });
}

const keyOf = (html: string): string | null => /<code id="cp-key">([^<]+)<\/code>/.exec(html)?.[1] ?? null;

/** Every byte under the control directory, as latin1, to look for a plaintext key. */
function controlBytes(r: Rig): string {
  const dir = join(tmp.root, "data", "control");
  return readdirSync(dir)
    .map((n) => readFileSync(join(dir, n)).toString("latin1"))
    .join("");
}

describe("PLG1: the hooks key", () => {
  test("off by default: no section on the account page, and the forms are not found", async () => {
    const { r, browser } = await setUp({});
    const page = await (await browser.go("/account")).text();
    assert.ok(!page.includes(HOOKS_KEYS_WORDS.keysHeading));
    const res = await browser.form("/account/hooks-key", { csrf: csrfOf(page), label: "x" });
    assert.equal(res.status, 404);
    assert.equal(r.app.accounts.hooksKeys.list(r.app.accounts.sessionPerson(browser.jar.get("cp_session|/")!.v)!).length, 0);
  });

  test("issued on the account page, shown once with no-store, kept only as a hash, listed without the key, audited", async () => {
    const { r, browser, personId } = await setUp();
    const before = await (await browser.go("/account")).text();
    assert.ok(before.includes(HOOKS_KEYS_WORDS.keysHeading));
    assert.ok(before.includes(HOOKS_KEYS_WORDS.none));
    const res = await makeKey(browser);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    const html = await res.text();
    const key = keyOf(html);
    assert.ok(key !== null && HOOKS_KEY_SHAPE.test(key), "a cph_ key is shown");
    assert.ok(html.includes("Copy this key now."));
    // Listed, by its label, and never shown again.
    const after = await (await browser.go("/account")).text();
    assert.ok(after.includes("claude.ai plugin"));
    assert.ok(!after.includes(key));
    const listed = r.app.accounts.hooksKeys.list(personId);
    assert.equal(listed.length, 1);
    assert.ok(!JSON.stringify(listed).includes(key));
    // Only the hash is on disk: the key's text appears in no control file; the audit has the row id, not the key.
    assert.ok(!controlBytes(r).includes(key), "no plaintext key in the control database");
    const audit = r.app.accounts.auditOf(personId);
    const issued = audit.filter((a) => a.action === "hooks.key.issued");
    assert.equal(issued.length, 1);
    assert.equal(issued[0]!.detail, listed[0]!.id);
    assert.ok(!JSON.stringify(audit).includes(key));
    // It names the person and their store.
    const who = r.app.accounts.hooksKeys.caller(key);
    assert.equal(who?.personId, personId);
    assert.equal(who?.storeId, r.app.accounts.person(personId)?.storeId);
  });

  test("a hooks key opens nothing else: not /mcp, not the dashboard, not the account page, not /ops/counts", async () => {
    const { r, browser } = await setUp();
    const key = keyOf(await (await makeKey(browser)).text())!;
    // /mcp: a 401, the store never opened.
    // /mcp's own check refuses it too, not only the bearer parser in front of it.
    assert.equal(await r.app.oauth.authenticate(key), null);
    const mcp = await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(key));
    assert.equal(mcp.status, 401);
    assert.match(String(mcp.headers.get("www-authenticate")), /resource_metadata=/);
    const call = await rpc(`${r.origin}/mcp`, "tools/call", { name: "wake", arguments: {} }, bearer(key));
    assert.equal(call.status, 401);
    // The pages read only the session cookie: a key as a bearer, or as the cookie's value, signs nobody in.
    const stranger = new Browser(r.origin);
    for (const path of ["/account", "/dashboard/"]) {
      const asBearer = await stranger.go(path, { headers: bearer(key) });
      assert.notEqual(asBearer.status, 200, `${path} with the key as a bearer`);
      const asCookie = await fetch(`${r.origin}${path}`, { headers: { cookie: `cp_session=${key}` }, redirect: "manual" });
      assert.notEqual(asCookie.status, 200, `${path} with the key as the session cookie`);
    }
    // The operator's counts take their own token only.
    const counts = await fetch(`${r.origin}/ops/counts`, { headers: bearer(key) });
    assert.notEqual(counts.status, 200);
    // And the other way: an OAuth access token or a session cookie's value is not a hooks key.
    const { access } = await (async () => ({ access: (await connect(r, { browser, signIn: async () => assert.fail("already signed in") })).access }))();
    assert.equal(r.app.accounts.hooksKeys.caller(access), null);
    assert.equal(r.app.accounts.hooksKeys.caller(browser.jar.get("cp_session|/")!.v), null);
  });

  test(`at most ${String(HOOKS_KEYS_MAX)} live keys; revoking one makes room; another person's id revokes nothing`, async () => {
    const { r, browser, personId } = await setUp();
    const keys: string[] = [];
    for (let i = 0; i < HOOKS_KEYS_MAX; i++) keys.push(keyOf(await (await makeKey(browser, `k${String(i)}`)).text())!);
    const over = await makeKey(browser, "one too many");
    assert.equal(over.status, 409);
    assert.ok((await over.text()).includes("Revoke one first"));
    assert.equal(r.app.accounts.auditOf(personId).filter((a) => a.action === "hooks.key.refused").length, 1);
    // Revoke the first through the form: it stops at once, and there's room again.
    const listed = r.app.accounts.hooksKeys.list(personId);
    const first = listed.find((k) => k.label === "k0")!;
    const page = await (await browser.go("/account")).text();
    const res = await browser.form("/account/hooks-key/revoke", { csrf: csrfOf(page), id: first.id });
    assert.equal(res.status, 303);
    assert.equal(r.app.accounts.hooksKeys.caller(keys[0]!), null);
    assert.ok(r.app.accounts.hooksKeys.caller(keys[1]!) !== null);
    assert.equal(r.app.accounts.auditOf(personId).filter((a) => a.action === "hooks.key.revoked").length, 1);
    assert.equal((await makeKey(browser, "again")).status, 200);
    // Someone else's revoke form naming this person's key id: nothing happens.
    const other = await connect(r, { email: "other@example.com", invite: r.app.accounts.createInvite().code });
    const otherPage = await (await other.browser.go("/account")).text();
    const second = r.app.accounts.hooksKeys.list(personId).find((k) => k.label === "k1")!;
    await other.browser.form("/account/hooks-key/revoke", { csrf: csrfOf(otherPage), id: second.id });
    assert.ok(r.app.accounts.hooksKeys.caller(keys[1]!) !== null, "another person can't revoke it");
  });

  test("a form without its CSRF token makes nothing", async () => {
    const { r, browser, personId } = await setUp();
    const res = await browser.form("/account/hooks-key", { csrf: "nope", label: "x" });
    assert.equal(res.status, 403);
    assert.equal(r.app.accounts.hooksKeys.list(personId).length, 0);
  });

  test("a pending delete stops every key at once and a Keep doesn't bring them back; the erase removes the rows", async () => {
    const { r, browser, personId } = await setUp();
    const key = keyOf(await (await makeKey(browser)).text())!;
    assert.ok(r.app.accounts.hooksKeys.caller(key) !== null);
    await r.app.scheduleDelete(personId);
    assert.equal(r.app.accounts.hooksKeys.caller(key), null);
    assert.equal(r.app.accounts.auditOf(personId).filter((a) => a.action === "hooks.keys.revoked-all").length, 1);
    assert.equal(r.app.keepAccount(personId), true);
    assert.equal(r.app.accounts.hooksKeys.caller(key), null, "kept, the key stays revoked");
    await r.app.deleteAccount(personId);
    const db = openDb(join(tmp.root, "data", "control", "accounts.sqlite"));
    try {
      assert.equal(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM hooks_keys WHERE person_id = ?", personId)?.n, 0, "the erase removed the rows");
    } finally {
      db.close();
    }
  });
});
