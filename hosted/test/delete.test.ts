/**
 * R6 (Mike, 2026-10-27): delete is LOCKED AT ONCE and ERASED AFTER 24 HOURS
 * unless the person keeps it; "delete everything now" stays beside it.
 *
 * Through the real doors: the account pages in a browser, a real OAuth client
 * (`oauth4webapi`, as claude.ai) and `/mcp`, and the app's own finish timer —
 * run every few milliseconds here, with an injected clock standing in for the
 * 24 hours. R2 is an in-memory object store; the sidecar is a stub.
 *
 * Hermetic: a temp data root per test, removed after it. No network.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import * as oauth from "oauth4webapi";

import { DELETE_GRACE_MS, Accounts } from "../src/accounts.js";
import { createApp } from "../src/app.js";
import type { App } from "../src/app.js";
import { keyObject, replicaPrefix, tombstoneObject } from "../src/backup.js";
import { memoryMailer, memoryObjectStore, resendMailer } from "../src/egress.js";
import type { Mail, Mailer, ObjectStore } from "../src/egress.js";
import { EnvKeyWrapper } from "../src/keys.js";
import { eventLine } from "../src/main.js";
import { deadlineWords } from "../src/pages.js";
import { StoreLocked, storeTag, tenantDir } from "../src/tenants.js";
import { PAGE_STYLE } from "../src/web.js";
import { openDb } from "../../src/core/store/db.js";
import { REFUSED_ERROR } from "../../src/adapters/remote/http.js";
import { followRefresh, RECOVERY, pressLink, rpc, tempRoot, tool } from "./helpers.js";

const CALLBACK = "https://claude.ai/api/mcp/auth_callback";
const insecure = { [oauth.allowInsecureRequests]: true } as const;
const HOUR = 60 * 60 * 1000;
const TICK_MS = 15;

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("delete");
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

async function freePort(): Promise<number> {
  const s = createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const port = (s.address() as { port: number }).port;
  await new Promise<void>((r) => s.close(() => r()));
  return port;
}

/** A browser: a cookie jar that honours each cookie's path (the OAuth library sets path cookies). */
class Browser {
  readonly jar = new Map<string, { v: string; path: string }>();
  readonly base: string;
  constructor(base: string) {
    this.base = base;
  }
  cookie(name: string): string | null {
    for (const [k, c] of this.jar) if (k.split("|")[0] === name) return c.v;
    return null;
  }
  async go(target: string, init: RequestInit = {}): Promise<Response> {
    const url = new URL(target, this.base);
    const headers = new Headers(init.headers);
    const c = [...this.jar]
      .filter(([, x]) => url.pathname.startsWith(x.path))
      .map(([k, x]) => `${k.split("|")[0]}=${x.v}`)
      .join("; ");
    if (c.length > 0) headers.set("cookie", c);
    const res = await fetch(url, { ...init, headers, redirect: "manual" });
    for (const raw of res.headers.getSetCookie()) {
      const parts = raw.split(";").map((p) => p.trim());
      const i = parts[0]!.indexOf("=");
      const k = parts[0]!.slice(0, i);
      const v = parts[0]!.slice(i + 1);
      const path = parts.find((p) => /^path=/i.test(p))?.slice(5) ?? "/";
      const gone = v === "" || parts.some((p) => /^max-age=0$/i.test(p) || (/^expires=/i.test(p) && Date.parse(p.slice(8)) < Date.now()));
      if (gone) this.jar.delete(`${k}|${path}`);
      else this.jar.set(`${k}|${path}`, { v, path });
    }
    return res;
  }
  async form(target: string, fields: Record<string, string>): Promise<Response> {
    return this.go(target, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString() });
  }
}
const csrfOf = (html: string): string => /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? "";
const bearer = (t: string): Record<string, string> => ({ authorization: `Bearer ${t}` });

interface Rig {
  app: App;
  origin: string;
  mail: ReturnType<typeof memoryMailer>;
  objects: ReturnType<typeof memoryObjectStore>;
  clock: { at: number };
}

const ring = (): Map<string, Buffer> => new Map([["v1", randomBytes(32)]]);

/** One server on a data root. Pass the same `dataRoot`, `objects` and `wrapper` to restart it on the same volume and bucket. */
async function rig(
  o: {
    clock?: { at: number };
    objects?: ReturnType<typeof memoryObjectStore>;
    store?: ObjectStore;
    wrapper?: EnvKeyWrapper;
    finishEveryMs?: number;
    onEvent?: (name: string, store: string) => void;
    failMail?: { on: boolean; via?: Mailer };
  } = {},
): Promise<Rig> {
  const port = await freePort();
  const origin = `http://127.0.0.1:${String(port)}`;
  const mail = memoryMailer();
  // `failMail.on`: from the moment it is set, every send throws at once (the provider down), or goes `via` a
  // mailer that fails its own way (a real `resendMailer` answered late with an error).
  const failMail = o.failMail;
  const mailer: Mailer =
    failMail === undefined
      ? mail
      : {
          send: (m) => {
            if (!failMail.on) return mail.send(m);
            if (failMail.via !== undefined) return failMail.via.send(m);
            throw new Error("mail provider answered 503");
          },
        };
  const objects = o.objects ?? memoryObjectStore();
  const clock = o.clock ?? { at: Date.now() };
  const app = createApp({
    dataRoot: join(tmp.root, "data"),
    publicOrigin: origin,
    mailer,
    embedder: null,
    spawner: () => ({ pid: 1 }),
    now: () => clock.at,
    finishEveryMs: o.finishEveryMs ?? TICK_MS,
    ...(o.onEvent === undefined ? {} : { onEvent: o.onEvent }),
    backup: {
      wrapper: o.wrapper ?? new EnvKeyWrapper(ring(), "v1"),
      sealer: RECOVERY.sealer,
      objects: o.store ?? objects,
      bucket: "bkt",
      endpoint: "https://acct.r2.cloudflarestorage.com",
      sidecar: { reload: () => undefined, stop: async () => undefined },
    },
  });
  closers.push(() => app.close());
  await app.start();
  await new Promise<void>((r) => app.server.listen(port, "127.0.0.1", () => r()));
  closers.push(
    () =>
      new Promise<void>((r) => {
        app.server.close(() => r());
        app.server.closeAllConnections?.();
      }),
  );
  return { app, origin, mail, objects, clock };
}

async function stop(r: Rig): Promise<void> {
  await new Promise<void>((res) => {
    r.app.server.close(() => res());
    r.app.server.closeAllConnections?.();
  });
  await r.app.close();
}

/** Sign `browser` in by email link (a sign-up when `invite` is given), landing on `next`. */
async function signIn(r: Rig, browser: Browser, email: string, invite: string, next = "/account"): Promise<Response> {
  const form = await (await browser.go(`/login?next=${encodeURIComponent(next)}`)).text();
  const before = r.mail.sent.length;
  await browser.form("/login", { csrf: csrfOf(form), email, invite, tz: "America/Denver", next });
  assert.equal(r.mail.sent.length, before + 1, "a sign-in link was mailed");
  const link = /https?:\/\/\S+/.exec(r.mail.sent.at(-1)!.text)![0];
  return pressLink(browser, link);
}

/** A person signed up in a browser, with their ids. */
async function signUp(r: Rig, email: string): Promise<{ browser: Browser; personId: string; storeId: string }> {
  const { code } = r.app.accounts.createInvite();
  const browser = new Browser(r.origin);
  assert.equal((await signIn(r, browser, email, code)).status, 303);
  const personId = r.app.accounts.sessionPerson(browser.cookie("cp_session"))!;
  return { browser, personId, storeId: r.app.accounts.person(personId)!.storeId! };
}

interface Connected {
  as: oauth.AuthorizationServer;
  client: oauth.Client;
  access: string;
  refresh: string;
}

/** What claude.ai does, from the 401 to a token, in a browser already signed in. */
async function connect(r: Rig, browser: Browser, seen: { allow?: string } = {}): Promise<Connected> {
  const unauth = await rpc(`${r.origin}/mcp`, "tools/list");
  const pointer = /resource_metadata="([^"]+)"/.exec(String(unauth.headers.get("www-authenticate")))![1]!;
  const prm = (await (await fetch(pointer)).json()) as { resource: string; authorization_servers: string[] };
  const issuer = new URL(prm.authorization_servers[0]!);
  const as = await oauth.processDiscoveryResponse(issuer, await oauth.discoveryRequest(issuer, { algorithm: "oauth2", ...insecure }));
  const reg = await oauth.processDynamicClientRegistrationResponse(
    await oauth.dynamicClientRegistrationRequest(as, { redirect_uris: [CALLBACK], token_endpoint_auth_method: "none", client_name: "Claude", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }, insecure),
  );
  const client: oauth.Client = { client_id: reg.client_id, token_endpoint_auth_method: "none" };
  const verifier = oauth.generateRandomCodeVerifier();
  const authz = new URL(as.authorization_endpoint!);
  authz.search = new URLSearchParams({
    client_id: client.client_id,
    redirect_uri: CALLBACK,
    response_type: "code",
    scope: "memory",
    resource: prm.resource,
    code_challenge: await oauth.calculatePKCECodeChallenge(verifier),
    code_challenge_method: "S256",
    state: "st-1",
  }).toString();
  let res = await browser.go(authz.toString());
  let loc = new URL(res.headers.get("location")!, r.origin);
  const allowPath = loc.pathname;
  res = await browser.go(allowPath);
  assert.equal(res.status, 200, "the Allow page (the browser is signed in)");
  seen.allow = await res.text();
  res = await followRefresh(browser, await browser.form(allowPath, { csrf: csrfOf(seen.allow), decision: "allow" }));
  for (let i = 0; i < 5 && res.status === 303; i++) {
    loc = new URL(res.headers.get("location")!, r.origin);
    if (loc.origin === "https://claude.ai") break;
    res = await browser.go(loc.toString());
  }
  const params = oauth.validateAuthResponse(as, client, loc, "st-1");
  const tokens = await oauth.processAuthorizationCodeResponse(
    as,
    client,
    await oauth.authorizationCodeGrantRequest(as, client, oauth.None(), params, CALLBACK, verifier, { additionalParameters: { resource: prm.resource }, ...insecure }),
  );
  return { as, client, access: tokens.access_token, refresh: tokens.refresh_token! };
}

/** Wait for the finish timer to have run a few times (it ticks every TICK_MS). */
const ticks = (n = 6): Promise<void> => new Promise((res) => setTimeout(res, TICK_MS * n));

async function until(cond: () => boolean, what: string, ms = 5000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((res) => setTimeout(res, 5));
  }
}

/** Delete (the default button) from the account page. */
async function deleteLater(browser: Browser, email: string): Promise<Response> {
  const page = await (await browser.go("/account")).text();
  return browser.form("/account/delete", { csrf: csrfOf(page), when: "later", confirm: email });
}

/** Everything of the store is still here and in the bucket. */
async function assertKept(r: Rig, storeId: string): Promise<void> {
  assert.ok(existsSync(join(tenantDir(r.app.tenants.root, storeId), "store")), "the store's files");
  assert.notEqual(r.app.keys!.wrapped(storeId), null, "its wrapped key");
  assert.ok(r.objects.objects.has(keyObject(storeId)), "its key object in R2");
  assert.ok((await r.objects.list(replicaPrefix(storeId))).length > 0, "its replica in R2");
  assert.match(readFileSync(r.app.backups!.configPath, "utf8"), new RegExp(storeId), "its place in the sidecar's configuration");
}

/** Nothing of the store is left, here or in the bucket (the existing §5.4 check). */
async function assertErased(r: Rig, storeId: string): Promise<void> {
  assert.equal(r.objects.objects.has(keyObject(storeId)), false, "no key object in R2");
  assert.deepEqual(await r.objects.list(replicaPrefix(storeId)), [], "no replica in R2");
  assert.ok(r.objects.objects.has(tombstoneObject(storeId)), "the tombstone");
  assert.equal(r.app.keys!.wrapped(storeId), null, "no wrapped key here");
  assert.equal(existsSync(tenantDir(r.app.tenants.root, storeId)), false, "no tenant dir");
  assert.doesNotMatch(readFileSync(r.app.backups!.configPath, "utf8"), new RegExp(storeId), "not in the sidecar's configuration");
}

/** Litestream's objects for a store, as the sidecar would have written them. */
async function replicate(r: Rig, storeId: string): Promise<void> {
  for (const n of [1, 2]) await r.objects.put(`${replicaPrefix(storeId)}ltx/0/${String(n)}.ltx`, "ciphertext");
}

/** Remember `text`, then start a recall for `question` whose body is only partly sent (authenticated, holding the store). */
async function slowRecall(r: Rig, c: Connected, text: string, question: string): Promise<{ finish: () => Promise<{ status: number; text: string; headers: Record<string, string | string[] | undefined> }> }> {
  const woke = await tool(`${r.origin}/mcp`, "wake", {}, bearer(c.access));
  const session = String(woke["session"]);
  await tool(`${r.origin}/mcp`, "remember", { session, text }, bearer(c.access));
  const found = await rpc(`${r.origin}/mcp`, "tools/call", { name: "recall", arguments: { session, question, mode: "facts" } }, bearer(c.access));
  assert.match(JSON.stringify(found.body), new RegExp(question.split(" ")[0]!), "the memory is there to be found");
  const body = JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "recall", arguments: { session, question, mode: "facts" } } });
  const url = new URL(`${r.origin}/mcp`);
  let sendRest: () => void = () => undefined;
  const answer = new Promise<{ status: number; text: string; headers: Record<string, string | string[] | undefined> }>((resolve, reject) => {
    const req = httpRequest(
      { host: url.hostname, port: url.port, path: url.pathname, method: "POST", headers: { "content-type": "application/json", accept: "application/json", "content-length": String(Buffer.byteLength(body)), authorization: `Bearer ${c.access}` } },
      (res) => {
        let got = "";
        res.setEncoding("utf8");
        res.on("data", (d: string) => (got += d));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, text: got, headers: res.headers }));
      },
    );
    req.on("error", reject);
    req.write(body.slice(0, 20));
    sendRest = (): void => void req.end(body.slice(20));
  });
  await new Promise((res) => setTimeout(res, 150)); // authenticated, holding the store, body half sent
  return {
    finish: async () => {
      sendRest();
      return answer;
    },
  };
}

/** Remember `text`, hold the store's queue, then send a whole recall for `question`: its body is in and it waits its turn. `release` lets it run. */
async function queuedRecall(r: Rig, storeId: string, c: Connected, text: string, question: string): Promise<{ release: () => ReturnType<typeof rpc> }> {
  const woke = await tool(`${r.origin}/mcp`, "wake", {}, bearer(c.access));
  const session = String(woke["session"]);
  await tool(`${r.origin}/mcp`, "remember", { session, text }, bearer(c.access));
  let open: () => void = () => undefined;
  const held = r.app.tenants.withTenant(storeId, {}, (t) => t.serial(() => new Promise<void>((res) => (open = res))));
  await new Promise((res) => setTimeout(res, 50));
  const answer = rpc(`${r.origin}/mcp`, "tools/call", { name: "recall", arguments: { session, question, mode: "facts" } }, bearer(c.access));
  await new Promise((res) => setTimeout(res, 150)); // body in, past the gate, queued behind the hold
  return {
    release: async () => {
      open();
      await held;
      return answer;
    },
  };
}

/**
 * The pages' style gives buttons their weight by selectors on markup the pages
 * already have (web.ts#PAGE_STYLE, gate S). Each selector must still match the
 * real page it was written for, so a renamed route or value fails here instead
 * of quietly drawing a delete button as a quiet one.
 */
describe("the style's primary and danger selectors match the real pages", () => {
  const rules = [...PAGE_STYLE.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selectors: m[1]!.split(",").map((x) => x.trim()), body: m[2]! }));
  const selectorsOf = (body: RegExp): string[] => rules.filter((r) => body.test(r.body) && !r.selectors.some((x) => x.includes(":"))).flatMap((r) => r.selectors);
  const forms = (html: string, action: string): string[] =>
    [...html.matchAll(/<form\b[^>]*\baction="([^"]+)"[^>]*>([\s\S]*?)<\/form>/g)].filter((f) => f[1] === action).map((f) => f[2]!);
  /** Does `html` hold an element `selector` picks? Only the two shapes the style uses; any other fails, so this test grows with it. */
  const matches = (selector: string, html: string): boolean => {
    const byValue = /^button\[value=([a-z]+)\]$/.exec(selector);
    if (byValue !== null) return new RegExp(`<button\\b[^>]*\\bvalue="${byValue[1]!}"`).test(html);
    const byForm = /^form\[action="([^"]+)"\] button$/.exec(selector);
    if (byForm !== null) return forms(html, byForm[1]!).some((f) => /<button\b/.test(f));
    const byClass = /^a\.([a-z-]+)$/.exec(selector);
    if (byClass !== null) return new RegExp(`<a\\b[^>]*\\bclass="${byClass[1]!}"`).test(html);
    throw new Error(`a selector shape this test doesn't know: ${selector}`);
  };

  test("primary: Allow, sign-in, keep, the dashboard link; danger: every delete button; each selector matches a real page", async () => {
    const r = await rig();
    const login = await (await new Browser(r.origin).go("/login")).text();
    const me = await signUp(r, "styled@example.com");
    const seen: { allow?: string } = {};
    await connect(r, me.browser, seen);
    const allow = seen.allow!;
    const account = await (await me.browser.go("/account")).text();
    const setToDelete = await (await deleteLater(me.browser, "styled@example.com")).text();
    const back = new Browser(r.origin);
    await signIn(r, back, "styled@example.com", "");
    const pending = await (await back.go("/account")).text();
    assert.match(pending, /set to be deleted/);

    const primary = selectorsOf(/background:var\(--accent\)/);
    const danger = selectorsOf(/^color:var\(--danger\)/);
    // (WARM2: the wizard's done-step tick is filled with the accent too; it is not a button.)
    assert.deepEqual([...primary].sort(), ['.cp-js .cp-done .cp-num', 'a.cp-button', 'button[value=allow]', 'form[action="/account/keep"] button', 'form[action="/login"] button', 'form[action="/login/link"] button', 'form[action="/login/code"] button'].sort());
    assert.deepEqual(danger, ['form[action="/account/delete"] button']);
    // Each selector on the page it was written for.
    assert.ok(matches("button[value=allow]", allow), "Allow is primary on the Allow page");
    assert.ok(!matches("button[value=allow]", allow.replace(/<button\b[^>]*value="allow"[^>]*>/, "")), "and only Allow: Deny is not");
    assert.ok(matches('form[action="/login"] button', login), "the sign-in button");
    assert.ok(matches('form[action="/account/keep"] button', pending), "keep, on the pending page");
    // WARM2: the connected account page is the dashboard's settings (sign-in lands on the dashboard); the 09 page's one
    // button, Sign in, is a primary link.
    assert.ok(matches("a.cp-button", setToDelete), "Sign in, on the set-to-be-deleted page");
    assert.match(setToDelete, /<a class="cp-button" href="\/login">Sign in<\/a>/);
    for (const [name, html] of [["account", account], ["pending", pending]] as const) {
      const deletes = [...html.matchAll(/<button\b[^>]*>Delete[^<]*<\/button>/g)].map((d) => d[0]);
      assert.ok(deletes.length > 0, `the ${name} page has delete buttons`);
      const danger = forms(html, "/account/delete").join("");
      for (const d of deletes) assert.ok(danger.includes(d), `${name}: ${d} is drawn as danger`);
    }
  });
});

describe("the account page with a connected AI (11-25): what a returning person came for first", () => {
  test("the way back to the dashboard, then who and Sign out, the connected AIs, time zone, download, delete, and the note last; no setup steps (WARM2: the dashboard's settings)", async () => {
    const r = await rig();
    const me = await signUp(r, "back@example.com");
    await connect(r, me.browser);
    const html = await (await me.browser.go("/account")).text();
    const at = (s: string): number => {
      const i = html.indexOf(s);
      assert.ok(i >= 0, `the page has ${s}`);
      return i;
    };
    const order = [
      at('<a href="/dashboard/">&larr; Your dashboard</a>'),
      at("<h1>Your account</h1>"),
      at("Signed in as <strong>back@example.com</strong>"),
      at('action="/logout"'),
      at("<h2>Connected AIs</h2>"),
      at("<h2>Your day</h2>"),
      at("<h2>Take your memory with you</h2>"),
      at("<h2>Delete your account</h2>"),
      at('<h2 id="privacy">What we keep, and your choices</h2>'),
      at("Hosted Counterparts is a free beta."),
      at("Found a bug?"),
    ];
    assert.deepEqual([...order].sort((x, y) => x - y), order);
    assert.doesNotMatch(html.replace(/<style[\s\S]*?<\/style>/, ""), /Setting it up in claude\.ai|One thing left|1\. Make your account: done|None yet\./,"a connected account sees no setup steps");
    // ... but for a closed "Connect another AI" fold (WARM2 review of #916), the steps' only place on the page.
    const fold = html.slice(html.indexOf('<details id="connect-another">'), html.indexOf("</details>\n<h2>Your day</h2>"));
    assert.ok(fold.length > 0 && html.split('class="cp-paste').length === fold.split('class="cp-paste').length, "the steps only in the fold");
  });
});

describe("delete, the default: locked at once, kept within 24 hours", () => {
  test("pending: every door refuses but keep and delete-now; a keep at 23 h brings it back as it was, and the old token stays refused", async () => {
    const r = await rig();
    const me = await signUp(r, "kept@example.com");
    const c = await connect(r, me.browser);
    const woke = await tool(`${r.origin}/mcp`, "wake", {}, bearer(c.access));
    const session = String(woke["session"]);
    await tool(`${r.origin}/mcp`, "remember", { session, text: "The kept memory: a blue heron nests by the mill pond." }, bearer(c.access));
    await replicate(r, me.storeId);
    const t0 = r.clock.at;

    // Delete (the default). The done page names the deadline, and signs out.
    const done = await deleteLater(me.browser, "kept@example.com");
    assert.equal(done.status, 200);
    const words = await done.text();
    assert.match(words, /set to be deleted/);
    // WARM2 (09): one line with the erase time and what to do, one button; the rest in Details.
    assert.match(words, /<p>Your memory will be erased on <strong>[^<]+<\/strong>\. Changed your mind\? Sign in before then\.<\/p>/);
    assert.match(words, /<details class="cp-why"><summary>Details<\/summary>/);
    assert.equal(me.browser.cookie("cp_session"), null);
    const person = r.app.accounts.person(me.personId)!;
    assert.equal(person.state, "pending-delete");
    assert.equal(person.deleteAfter, t0 + DELETE_GRACE_MS);
    assert.match(words, /Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Monday/);

    // Every door refuses: the connector (the token, its refresh, a new connection) ...
    assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(c.access))).status, 401);
    const refreshed = await oauth.refreshTokenGrantRequest(c.as, c.client, oauth.None(), c.refresh, insecure);
    assert.equal(((await refreshed.json()) as { error: string }).error, "invalid_grant");
    // ... and nothing opens the store, even from inside the process.
    await assert.rejects(r.app.tenants.withTenant(me.storeId, {}, async () => undefined), StoreLocked);
    // The store is kept as it was: files, key, backups.
    await assertKept(r, me.storeId);
    // An operator can't change a pending person either way: keeping is the person's.
    assert.equal(r.app.accounts.setState(me.personId, "active"), false);
    assert.equal(r.app.accounts.setState(me.personId, "suspended"), false);
    assert.equal(r.app.accounts.person(me.personId)!.state, "pending-delete");

    // Signing in (by a new link: every session ended) shows the pending page, and only it.
    assert.equal((await signIn(r, me.browser, "kept@example.com", "")).headers.get("location"), "/account");
    const pending = await (await me.browser.go("/account")).text();
    assert.match(pending, /Your account is set to be deleted/);
    assert.match(pending, /Keep my account/);
    assert.match(pending, /Delete everything now/);
    assert.doesNotMatch(pending, /Connected AIs|Download my memory|Time zone/);
    const csrf = csrfOf(pending);
    for (const [path, fields] of [
      ["/account/export", {}],
      ["/account/export-readable", {}],
      ["/account/timezone", { tz: "Europe/Berlin" }],
      ["/account/disconnect", { id: "x" }],
    ] as const) {
      assert.equal((await me.browser.form(path, { csrf, ...fields })).status, 403, `${path} refuses a pending delete`);
    }
    assert.equal((await me.browser.go("/login")).headers.get("location"), "/account");
    // A new connection can't be made: the Allow page sends them to sign in, which sends them back to the pending page.
    const unauth = await rpc(`${r.origin}/mcp`, "tools/list");
    assert.equal(unauth.status, 401);
    const reg = await oauth.processDynamicClientRegistrationResponse(
      await oauth.dynamicClientRegistrationRequest(c.as, { redirect_uris: [CALLBACK], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }, insecure),
    );
    const authz = new URL(c.as.authorization_endpoint!);
    authz.search = new URLSearchParams({ client_id: reg.client_id, redirect_uri: CALLBACK, response_type: "code", scope: "memory", resource: `${r.origin}/mcp`, code_challenge: await oauth.calculatePKCECodeChallenge(oauth.generateRandomCodeVerifier()), code_challenge_method: "S256", state: "s" }).toString();
    // (The library's own login session of this browser ended with the delete: a 500 here before R6 ended it.)
    const started = await me.browser.go(authz.toString());
    assert.equal(started.status, 303);
    const allowAt = new URL(started.headers.get("location")!, r.origin).pathname;
    const toLogin = await me.browser.go(allowAt);
    assert.equal(toLogin.status, 303);
    assert.match(String(toLogin.headers.get("location")), /^\/login\?next=/);
    assert.equal((await me.browser.go(toLogin.headers.get("location")!)).headers.get("location"), "/account");
    // "Delete" again from the pending page sets no new deadline.
    assert.equal((await me.browser.form("/account/delete", { csrf, when: "later", confirm: "kept@example.com" })).headers.get("location"), "/account");
    assert.equal(r.app.accounts.person(me.personId)!.deleteAfter, t0 + DELETE_GRACE_MS);

    // 23 hours on, the timer has run and erased nothing.
    r.clock.at = t0 + 23 * HOUR;
    await ticks();
    assert.equal(r.app.accounts.person(me.personId)!.state, "pending-delete");
    await assertKept(r, me.storeId);

    // Keep it.
    const kept = await me.browser.form("/account/keep", { csrf: csrfOf(await (await me.browser.go("/account")).text()) });
    assert.equal(kept.status, 200);
    // WARM2 (11): one line and the way on.
    assert.match(await kept.text(), /<p>Your AIs were disconnected; reconnect from your dashboard\.<\/p><p><a class="cp-button" href="\/dashboard\/">Open your dashboard<\/a><\/p>/);
    const back = r.app.accounts.person(me.personId)!;
    assert.equal(back.state, "active");
    assert.equal(back.deleteAfter, null);
    assert.equal(back.storeId, me.storeId);
    assert.match(await (await me.browser.go("/account")).text(), /<h1>Connect your AI<\/h1>/, "kept, nothing connected: the setup steps");
    // The old token and its refresh stay refused: grants are not restored.
    assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(c.access))).status, 401);
    const again = await oauth.refreshTokenGrantRequest(c.as, c.client, oauth.None(), c.refresh, insecure);
    assert.equal(((await again.json()) as { error: string }).error, "invalid_grant");
    // Connected again, the memory is all there.
    const c2 = await connect(r, me.browser);
    const woke2 = await tool(`${r.origin}/mcp`, "wake", {}, bearer(c2.access));
    const found = await rpc(`${r.origin}/mcp`, "tools/call", { name: "recall", arguments: { session: String(woke2["session"]), question: "heron mill pond", mode: "facts" } }, bearer(c2.access));
    assert.match(JSON.stringify(found.body), /blue heron nests by the mill pond/);
    // Past the old deadline, nothing happens to a kept account.
    r.clock.at = t0 + 25 * HOUR;
    await ticks();
    assert.equal(r.app.accounts.person(me.personId)!.state, "active");
    await assertKept(r, me.storeId);
    const audit = r.app.accounts.auditOf(me.personId).map((a) => a.action);
    assert.ok(audit.includes("account.pending-delete") && audit.includes("account.kept"));
  });

  test("24 hours pass: the timer erases it with the existing sequence (R2 has no key or replica), and not a tick early", async () => {
    const r = await rig();
    const me = await signUp(r, "erased@example.com");
    const other = await signUp(r, "stays@example.com");
    for (const id of [me.storeId, other.storeId]) {
      await r.app.tenants.withTenant(id, {}, async () => undefined);
      await replicate(r, id);
    }
    const t0 = r.clock.at;
    assert.equal((await deleteLater(me.browser, "erased@example.com")).status, 200);

    r.clock.at = t0 + DELETE_GRACE_MS - 1;
    await ticks();
    assert.equal(r.app.accounts.person(me.personId)!.state, "pending-delete");
    await assertKept(r, me.storeId);

    r.clock.at = t0 + DELETE_GRACE_MS;
    await until(() => r.app.accounts.person(me.personId)!.state === "deleted", "the erase");
    await assertErased(r, me.storeId);
    assert.equal(r.app.accounts.person(me.personId)!.email, null);
    // The address is a stranger's now: it would sign up afresh (WARM2: sign-up never closes), never back into the old account.
    const again = r.app.accounts.requestLink({ email: "erased@example.com", browser: "b".repeat(43) });
    assert.ok(again.send && again.signUp);
    assert.ok(r.app.accounts.auditOf(me.personId).some((a) => a.action === "account.deleting.due"));
    // The other person is untouched.
    await assertKept(r, other.storeId);
    assert.equal(r.app.accounts.person(other.personId)!.state, "active");
  });

  test("a copy on the volume from before snapshots were off: not in the sidecar's configuration, there through the 24 hours, gone with the erase", async () => {
    const r = await rig();
    const later = await signUp(r, "later-copy@example.com");
    const now = await signUp(r, "now-copy@example.com");
    const copyOf = (storeId: string): string => join(tenantDir(r.app.tenants.root, storeId), "snapshots", "2026-10-30T12-00-00-000Z", "counterparts.sqlite");
    for (const id of [later.storeId, now.storeId]) {
      await r.app.tenants.withTenant(id, {}, async () => undefined);
      await replicate(r, id);
      mkdirSync(dirname(copyOf(id)), { recursive: true });
      writeFileSync(copyOf(id), "a day's copy");
    }
    const sidecar = readFileSync(r.app.backups!.configPath, "utf8");
    assert.match(sidecar, new RegExp(`${later.storeId}/store/counterparts\\.sqlite`));
    assert.doesNotMatch(sidecar, /snapshots\//, "the sidecar watches each store's database and nothing beside it");

    const t0 = r.clock.at;
    assert.equal((await deleteLater(later.browser, "later-copy@example.com")).status, 200);
    r.clock.at = t0 + DELETE_GRACE_MS - 1;
    await ticks();
    assert.ok(existsSync(copyOf(later.storeId)), "a keep brings everything back, so it stays for the 24 hours");
    r.clock.at = t0 + DELETE_GRACE_MS;
    await until(() => r.app.accounts.person(later.personId)!.state === "deleted", "the erase");
    assert.equal(existsSync(copyOf(later.storeId)), false, "gone at the erase");
    await assertErased(r, later.storeId);

    const page = await (await now.browser.go("/account")).text();
    assert.equal((await now.browser.form("/account/delete", { csrf: csrfOf(page), when: "now", confirm: "now-copy@example.com" })).status, 200);
    assert.equal(existsSync(copyOf(now.storeId)), false, "gone at delete everything now");
    await assertErased(r, now.storeId);
  });

  test("a keep after the deadline, before the timer's tick, is refused: the erase is due, and runs", async () => {
    const r = await rig({ finishEveryMs: 60 * 60 * 1000 });
    const me = await signUp(r, "late@example.com");
    await r.app.tenants.withTenant(me.storeId, {}, async () => undefined);
    const t0 = r.clock.at;
    assert.equal((await deleteLater(me.browser, "late@example.com")).status, 200);
    await signIn(r, me.browser, "late@example.com", "");
    const csrf = csrfOf(await (await me.browser.go("/account")).text());
    r.clock.at = t0 + DELETE_GRACE_MS + 1;
    const page = await (await me.browser.go("/account")).text();
    assert.match(page, /The time to keep it has passed/);
    assert.doesNotMatch(page, /Keep my account/);
    assert.equal((await me.browser.form("/account/keep", { csrf })).status, 409);
    assert.equal(r.app.accounts.person(me.personId)!.state, "pending-delete");
    assert.equal(await r.app.finishPendingDeletes(), 1);
    assert.equal(r.app.accounts.person(me.personId)!.state, "deleted");
  });
});

describe("delete everything now", () => {
  test("from the pending page: erased at once, with the typed address; R2 has nothing of it right after", async () => {
    const r = await rig({ finishEveryMs: 60 * 60 * 1000 });
    const me = await signUp(r, "now@example.com");
    await r.app.tenants.withTenant(me.storeId, {}, async () => undefined);
    await replicate(r, me.storeId);
    assert.equal((await deleteLater(me.browser, "now@example.com")).status, 200);
    await signIn(r, me.browser, "now@example.com", "");
    const csrf = csrfOf(await (await me.browser.go("/account")).text());
    assert.equal((await me.browser.form("/account/delete", { csrf, when: "now", confirm: "someone@example.com" })).status, 400);
    assert.equal(r.app.accounts.person(me.personId)!.state, "pending-delete");
    const gone = await me.browser.form("/account/delete", { csrf, when: "now", confirm: "now@example.com" });
    assert.equal(gone.status, 200);
    assert.match(await gone.text(), /Your memory, its backups and its key are erased/);
    assert.equal(r.app.accounts.person(me.personId)!.state, "deleted");
    await assertErased(r, me.storeId);
    assert.equal((await me.browser.go("/account")).status, 303);
  });

  test("from an active account: the account page offers both, and 'now' erases at once", async () => {
    const r = await rig({ finishEveryMs: 60 * 60 * 1000 });
    const me = await signUp(r, "both@example.com");
    await replicate(r, me.storeId);
    const page = await (await me.browser.go("/account")).text();
    assert.match(page, /<button type="submit" name="when" value="later">Delete my account<\/button>/);
    assert.match(page, /Your memory is locked at once and erased after 24 hours\. Changed your mind\? Sign in before then and keep it\./);
    assert.match(page, /Delete everything now/);
    // The default button comes first, so Enter in the address field is the delete that can be kept.
    assert.ok(page.indexOf('value="later"') < page.indexOf('value="now"'));
    // One memory is deleted by asking Claude (HD1, EX1), with its 24-hour undo; the page claims no encrypted disks of its own (DESIGN §5.1).
    assert.match(page, /To delete a single memory, ask Claude: it&#39;s hidden at once and erased after 24 hours, and Claude can undo it before then\./);
    assert.doesNotMatch(page, /Removing a single memory isn/);
    // The download says what it is: a plain file (EX1).
    assert.match(page, /not encrypted: keep it somewhere safe/);
    assert.doesNotMatch(page, /Forgetting one memory|encrypted disks/);
    assert.equal((await me.browser.form("/account/delete", { csrf: csrfOf(page), when: "now", confirm: "both@example.com" })).status, 200);
    await assertErased(r, me.storeId);
  });
});

describe("a pending delete across restarts and outages", () => {
  test("a restart mid-window keeps the deadline and the lock; start-up never erases early; the timer erases at 24 h", async () => {
    const clock = { at: Date.now() };
    const wrapper = new EnvKeyWrapper(ring(), "v1");
    const objects = memoryObjectStore();
    const a = await rig({ clock, objects, wrapper });
    const me = await signUp(a, "restart@example.com");
    await a.app.tenants.withTenant(me.storeId, {}, async () => undefined);
    await replicate(a, me.storeId);
    const t0 = clock.at;
    assert.equal((await deleteLater(me.browser, "restart@example.com")).status, 200);
    clock.at = t0 + 12 * HOUR;
    await stop(a);

    const b = await rig({ clock, objects, wrapper });
    const person = b.app.accounts.person(me.personId)!;
    assert.equal(person.state, "pending-delete");
    assert.equal(person.deleteAfter, t0 + DELETE_GRACE_MS);
    await assertKept(b, me.storeId);
    // The lock is the accounts row, not this process's memory.
    await assert.rejects(b.app.tenants.withTenant(me.storeId, {}, async () => undefined), StoreLocked);
    // A start at 23 h erases nothing either.
    clock.at = t0 + 23 * HOUR;
    await stop(b);
    const c = await rig({ clock, objects, wrapper });
    assert.equal(c.app.accounts.person(me.personId)!.state, "pending-delete");
    await assertKept(c, me.storeId);

    clock.at = t0 + DELETE_GRACE_MS;
    await until(() => c.app.accounts.person(me.personId)!.state === "deleted", "the erase");
    await assertErased(c, me.storeId);
  });

  test("a start after the deadline erases it before serving", async () => {
    const clock = { at: Date.now() };
    const wrapper = new EnvKeyWrapper(ring(), "v1");
    const objects = memoryObjectStore();
    const a = await rig({ clock, objects, wrapper, finishEveryMs: 60 * 60 * 1000 });
    const me = await signUp(a, "boot@example.com");
    await a.app.tenants.withTenant(me.storeId, {}, async () => undefined);
    const t0 = clock.at;
    assert.equal((await deleteLater(me.browser, "boot@example.com")).status, 200);
    await stop(a);
    clock.at = t0 + DELETE_GRACE_MS + 5 * HOUR; // the server was down through the deadline
    const b = await rig({ clock, objects, wrapper, finishEveryMs: 60 * 60 * 1000 });
    assert.equal(b.app.accounts.person(me.personId)!.state, "deleted");
    await assertErased(b, me.storeId);
  });

  test("R2 down at the deadline: nothing before it, the erase begins at it and is finished once R2 is back, never early", async () => {
    const clock = { at: Date.now() };
    const inner = memoryObjectStore();
    let down = false;
    const flaky: ObjectStore = {
      put: async (k, b) => {
        if (down) throw new Error("object store PUT answered 503");
        await inner.put(k, b);
      },
      get: (k) => inner.get(k),
      list: (p) => inner.list(p),
      delete: async (k) => {
        if (down) throw new Error("object store DELETE answered 503");
        await inner.delete(k);
      },
      deletePrefix: async (p) => {
        if (down) throw new Error("object store DELETE answered 503");
        return inner.deletePrefix(p);
      },
    };
    const r = await rig({ clock, objects: inner, store: flaky });
    const me = await signUp(r, "outage@example.com");
    await r.app.tenants.withTenant(me.storeId, {}, async () => undefined);
    await replicate(r, me.storeId);
    const t0 = clock.at;
    down = true;
    // The delete itself needs no R2.
    assert.equal((await deleteLater(me.browser, "outage@example.com")).status, 200);
    clock.at = t0 + 20 * HOUR;
    await ticks();
    assert.equal(r.app.accounts.person(me.personId)!.state, "pending-delete");
    await assertKept(r, me.storeId);

    clock.at = t0 + DELETE_GRACE_MS + 1;
    await until(() => r.app.accounts.auditOf(me.personId).some((x) => x.action === "delete.retry.failed"), "a failed erase");
    // Begun and cut short: no keep, no sign-in, still in the bucket, retried.
    assert.equal(r.app.accounts.person(me.personId)!.state, "suspended");
    assert.equal(r.app.accounts.keep(me.personId), false);
    assert.equal(r.app.accounts.requestLink({ email: "outage@example.com", browser: "b".repeat(43) }).send, false);
    assert.ok(inner.objects.has(keyObject(me.storeId)));

    down = false;
    await until(() => r.app.accounts.person(me.personId)!.state === "deleted", "the erase, once R2 is back");
    await assertErased(r, me.storeId);
  });
});

describe("keys and the schema", () => {
  test("a store set to be deleted is never given a new key at start-up (a lost key stays lost); an active one in the same state is", async () => {
    const clock = { at: Date.now() };
    const wrapper = new EnvKeyWrapper(ring(), "v1");
    const objects = memoryObjectStore();
    const a = await rig({ clock, objects, wrapper });
    // Two people signed up and never opened: the only state today's start-up mints a key for.
    const gone = await signUp(a, "locked-key@example.com");
    const live = await signUp(a, "live-key@example.com");
    assert.equal((await deleteLater(gone.browser, "locked-key@example.com")).status, 200);
    for (const id of [gone.storeId, live.storeId]) {
      a.app.keys!.delete(id);
      await objects.delete(keyObject(id));
    }
    await stop(a);
    const b = await rig({ clock, objects, wrapper });
    assert.equal(b.app.keys!.wrapped(gone.storeId), null);
    assert.equal(objects.objects.has(keyObject(gone.storeId)), false);
    assert.notEqual(b.app.keys!.wrapped(live.storeId), null);
    assert.equal(b.app.accounts.person(gone.personId)!.state, "pending-delete");
    assert.ok(b.app.accounts.auditOf(gone.personId).some((x) => x.action === "backup.keyless" && x.detail === "locked"), "the skip is audited with its reason");
  });

  test("R5's mint state (lived, database here, no key, no replica, the bucket proven): an active store is minted a key, a pending one never, and the skip says why", async () => {
    const clock = { at: Date.now() };
    const wrapper = new EnvKeyWrapper(ring(), "v1");
    const objects = memoryObjectStore();
    const a = await rig({ clock, objects, wrapper });
    const gone = await signUp(a, "locked-mint@example.com");
    const live = await signUp(a, "live-mint@example.com");
    clock.at = Date.now() + 60_000; // opened after this volume's control key was made (R5's keys-newer check reads the real clock there)
    for (const who of [gone, live]) await a.app.tenants.withTenant(who.storeId, {}, async () => undefined);
    assert.equal((await deleteLater(gone.browser, "locked-mint@example.com")).status, 200);
    for (const who of [gone, live]) {
      a.app.keys!.delete(who.storeId);
      await objects.delete(keyObject(who.storeId));
      for (const k of await objects.list(replicaPrefix(who.storeId))) await objects.delete(k);
    }
    await stop(a);
    const events: string[] = [];
    const b = await rig({ clock, objects, wrapper, onEvent: (name) => events.push(name) });
    assert.notEqual(b.app.keys!.wrapped(live.storeId), null, "R5 mints for the active store");
    assert.equal(b.app.keys!.wrapped(gone.storeId), null, "never for the pending one");
    assert.equal(objects.objects.has(keyObject(gone.storeId)), false);
    assert.ok(events.includes("backup.key.minted"));
    assert.ok(events.includes("backup.keyless.locked"));
    assert.ok(b.app.accounts.auditOf(gone.personId).some((x) => x.action === "backup.keyless" && x.detail === "locked"));
    assert.ok(!b.app.accounts.auditOf(gone.personId).some((x) => x.action === "backup.key.minted"));
  });

  test("an accounts database from before R6 (no delete_after) opens and gains the column; its people are untouched", () => {
    const path = join(tmp.root, "control", "accounts.sqlite");
    const old = new Accounts({ path });
    const { code } = old.createInvite();
    const asked = old.requestLink({ email: "beta@example.com", inviteCode: code, browser: "b".repeat(43) });
    assert.ok(asked.send);
    const used = old.useLink({ token: asked.token, browser: "b".repeat(43) });
    assert.ok(used.ok);
    old.close();
    // Make it the beta's shape: drop the column (SQLite 3.35+), as a volume made before this change has it.
    const db = openDb(path, { wal: true });
    db.exec("ALTER TABLE people DROP COLUMN delete_after");
    assert.equal(db.all<{ name: string }>("PRAGMA table_info(people)").some((c) => c.name === "delete_after"), false);
    db.close();
    const now = new Accounts({ path });
    try {
      const p = now.person(used.personId)!;
      assert.equal(p.state, "active");
      assert.equal(p.email, "beta@example.com");
      assert.equal(p.deleteAfter, null);
      assert.notEqual(now.markPendingDelete(used.personId), null);
      assert.equal(now.person(used.personId)!.state, "pending-delete");
    } finally {
      now.close();
    }
  });
});

describe("the #659 review", () => {
  test("a revoke that fails at the delete: the done page still renders, and a keep revokes first, so the old token never comes back", async () => {
    const r = await rig({ finishEveryMs: 60 * 60 * 1000 });
    const me = await signUp(r, "revoke-fails@example.com");
    const c = await connect(r, me.browser);
    const store = r.app.oauth.store;
    const real = store.revokeAccount.bind(store);
    let failNext = 1;
    store.revokeAccount = (id: string): void => {
      if (failNext > 0) {
        failNext -= 1;
        throw new Error("oauth.sqlite is busy");
      }
      real(id);
    };
    const done = await deleteLater(me.browser, "revoke-fails@example.com");
    assert.equal(done.status, 200, "the delete took effect, so the done page says so");
    assert.equal(r.app.accounts.person(me.personId)!.state, "pending-delete");
    assert.ok(r.app.accounts.auditOf(me.personId).some((a) => a.action === "delete.lock.revoke.failed"));
    assert.ok(store.grantsOf(me.personId).length > 0, "the grant outlived the failed revoke");
    // Refused anyway while pending (the person isn't live).
    assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(c.access))).status, 401);
    await signIn(r, me.browser, "revoke-fails@example.com", "");
    const csrf = csrfOf(await (await me.browser.go("/account")).text());
    // A keep whose revoke fails keeps nothing.
    failNext = 1;
    assert.equal((await me.browser.form("/account/keep", { csrf })).status, 503);
    assert.equal(r.app.accounts.person(me.personId)!.state, "pending-delete");
    // A keep that revokes: the account is back, the old connection is not.
    assert.equal((await me.browser.form("/account/keep", { csrf })).status, 200);
    assert.equal(r.app.accounts.person(me.personId)!.state, "active");
    assert.equal(store.grantsOf(me.personId).length, 0);
    assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(c.access))).status, 401);
    const refreshed = await oauth.refreshTokenGrantRequest(c.as, c.client, oauth.None(), c.refresh, insecure);
    assert.equal(((await refreshed.json()) as { error: string }).error, "invalid_grant");
  });

  test("a revoke that failed (or a crash between the two writes) is healed by the finish timer", async () => {
    const r = await rig();
    const me = await signUp(r, "healed@example.com");
    await connect(r, me.browser);
    const store = r.app.oauth.store;
    const real = store.revokeAccount.bind(store);
    let failNext = 1;
    store.revokeAccount = (id: string): void => {
      if (failNext-- > 0) throw new Error("oauth.sqlite is busy");
      real(id);
    };
    assert.equal((await deleteLater(me.browser, "healed@example.com")).status, 200);
    await until(() => store.grantsOf(me.personId).length === 0, "the timer's revoke");
    assert.equal(r.app.accounts.person(me.personId)!.state, "pending-delete");
  });

  test("a call authenticated before the delete, its body still arriving, never runs after the lock: 401, no memory, and the delete page doesn't wait for it", async () => {
    const r = await rig({ finishEveryMs: 60 * 60 * 1000 });
    const me = await signUp(r, "slow-body@example.com");
    const c = await connect(r, me.browser);
    const call = await slowRecall(r, c, "The slow body asks about the lantern in the bell tower.", "lantern bell tower");
    const started = Date.now();
    assert.equal((await deleteLater(me.browser, "slow-body@example.com")).status, 200);
    assert.ok(Date.now() - started < 2000, "the delete page didn't wait for the held body");
    const got = await call.finish();
    assert.equal(got.status, 401);
    assert.match(String(got.headers["www-authenticate"]), /invalid_token/);
    assert.doesNotMatch(got.text, /lantern/);
  });

  test("the same slow body after a delete AND a Keep (the lock gone again, the grant not): 401, no memory", async () => {
    const r = await rig({ finishEveryMs: 60 * 60 * 1000 });
    const me = await signUp(r, "slow-keep@example.com");
    const c = await connect(r, me.browser);
    const call = await slowRecall(r, c, "The slow keeper hides the brass compass under the stairs.", "brass compass stairs");
    assert.equal((await deleteLater(me.browser, "slow-keep@example.com")).status, 200);
    await signIn(r, me.browser, "slow-keep@example.com", "");
    const csrf = csrfOf(await (await me.browser.go("/account")).text());
    assert.equal((await me.browser.form("/account/keep", { csrf })).status, 200);
    assert.equal(r.app.tenants.isLocked(me.storeId), false, "kept: the store is unlocked");
    const got = await call.finish();
    assert.equal(got.status, 401);
    assert.doesNotMatch(got.text, /brass compass/);
  });

  test("the same slow body after a disconnect of its connection: 401, no memory", async () => {
    const r = await rig({ finishEveryMs: 60 * 60 * 1000 });
    const me = await signUp(r, "slow-disc@example.com");
    const c = await connect(r, me.browser);
    const call = await slowRecall(r, c, "The disconnected call asks for the silver thimble.", "silver thimble");
    const grant = r.app.oauth.store.grantsOf(me.personId)[0]!.id;
    const csrf = csrfOf(await (await me.browser.go("/account")).text());
    await me.browser.form("/account/disconnect", { csrf, id: grant });
    assert.equal(r.app.oauth.store.grantsOf(me.personId).length, 0);
    const got = await call.finish();
    assert.equal(got.status, 401);
    assert.doesNotMatch(got.text, /silver thimble/);
  });

  test("a whole body queued behind another call when the lock lands: the same 401 (not a 200 'internal error'), no memory", async () => {
    const r = await rig({ finishEveryMs: 60 * 60 * 1000 });
    const me = await signUp(r, "queued@example.com");
    const c = await connect(r, me.browser);
    const q = await queuedRecall(r, me.storeId, c, "The queued call asks about the copper kettle in the attic.", "copper kettle attic");
    assert.equal((await deleteLater(me.browser, "queued@example.com")).status, 200);
    const got = await q.release();
    assert.equal(got.status, 401);
    assert.match(String(got.headers.get("www-authenticate")), /invalid_token/);
    assert.doesNotMatch(JSON.stringify(got.body), /copper kettle/);
  });

  test("a whole body queued behind another call while a delete AND a Keep land: 401 at its turn, no memory", async () => {
    const r = await rig({ finishEveryMs: 60 * 60 * 1000 });
    const me = await signUp(r, "queued-keep@example.com");
    const c = await connect(r, me.browser);
    const q = await queuedRecall(r, me.storeId, c, "The patient call asks about the jade frog on the sill.", "jade frog sill");
    assert.equal((await deleteLater(me.browser, "queued-keep@example.com")).status, 200);
    await signIn(r, me.browser, "queued-keep@example.com", "");
    const csrf = csrfOf(await (await me.browser.go("/account")).text());
    assert.equal((await me.browser.form("/account/keep", { csrf })).status, 200);
    assert.equal(r.app.tenants.isLocked(me.storeId), false, "kept: the store is unlocked");
    const got = await q.release();
    assert.equal(got.status, 401);
    assert.doesNotMatch(JSON.stringify(got.body), /jade frog/);
  });
});

describe("the #659 re-check rider: a refusal inside a batch", () => {
  test("a batch [remember, recall] whose recall is refused after the remember ran (a disconnect between them): 200, the remember's answer kept, only the recall carries the refusal", async () => {
    const r = await rig({ finishEveryMs: 60 * 60 * 1000 });
    const me = await signUp(r, "batch@example.com");
    const c = await connect(r, me.browser);
    const session = String((await tool(`${r.origin}/mcp`, "wake", {}, bearer(c.access)))["session"]);
    // Hold the store's queue, so the batch's first message waits its turn behind A.
    let openA: () => void = () => undefined;
    const heldA = r.app.tenants.withTenant(me.storeId, {}, (t) => t.serial(() => new Promise<void>((res) => (openA = res))));
    await new Promise((res) => setTimeout(res, 50));
    const batch = [
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "remember", arguments: { session, text: "The batch wrote this: the spare oars hang in the boathouse rafters." } } },
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "recall", arguments: { session, question: "spare oars boathouse", mode: "facts" } } },
    ];
    const answer = fetch(`${r.origin}/mcp`, { method: "POST", headers: { ...bearer(c.access), "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify(batch), signal: AbortSignal.timeout(60_000) });
    await new Promise((res) => setTimeout(res, 150)); // the body is in; its first message is queued behind A
    // B, queued behind the first message: the second is handed to the queue only once the first has answered, so it waits behind B.
    let openB: () => void = () => undefined;
    let bStarted: () => void = () => undefined;
    const started = new Promise<void>((res) => (bStarted = res));
    const heldB = r.app.tenants.withTenant(me.storeId, {}, (t) =>
      t.serial(
        () =>
          new Promise<void>((res) => {
            bStarted();
            openB = res;
          }),
      ),
    );
    openA();
    await heldA;
    await started; // the remember has run
    const grant = r.app.oauth.store.grantsOf(me.personId)[0]!.id;
    const csrf = csrfOf(await (await me.browser.go("/account")).text());
    await me.browser.form("/account/disconnect", { csrf, id: grant });
    assert.equal(r.app.oauth.store.grantsOf(me.personId).length, 0);
    openB();
    await heldB;
    const res = await answer;
    assert.equal(res.status, 200, "made answers are kept: never a whole-request 401 once a message ran");
    const body = (await res.json()) as Record<string, unknown>[];
    assert.equal(body.length, 2);
    assert.equal(body[0]!["id"], 1);
    const remembered = body[0]!["result"] as Record<string, unknown>;
    assert.notEqual(remembered["isError"], true);
    assert.equal(body[1]!["id"], 2);
    assert.deepEqual(body[1]!["error"], { code: REFUSED_ERROR, message: "refused (HTTP 401): this message did not run", data: { status: 401 } });
    assert.doesNotMatch(JSON.stringify(body), /spare oars/, "the recall never ran");
    // The remember was written: a new connection finds it.
    const again = await connect(r, me.browser);
    const s2 = String((await tool(`${r.origin}/mcp`, "wake", {}, bearer(again.access)))["session"]);
    const found = await rpc(`${r.origin}/mcp`, "tools/call", { name: "recall", arguments: { session: s2, question: "spare oars boathouse", mode: "facts" } }, bearer(again.access));
    assert.match(JSON.stringify(found.body), /spare oars hang in the boathouse rafters/);
  });
});

describe("R9: the delete emails", () => {
  /** The emails a delete sent (not the sign-in links). */
  const deleteMails = (r: Rig): Mail[] => r.mail.sent.filter((m) => /deleted/.test(m.subject));

  /** No token, no id, nothing of the memory: the only link is the plain /login. */
  function assertClean(r: Rig, m: Mail, secrets: readonly string[]): void {
    for (const s of secrets) assert.equal(m.text.includes(s) || m.subject.includes(s), false, `the email carries none of: ${s.slice(0, 12)}…`);
    assert.doesNotMatch(m.text, /token|session|[?&]\w+=/i);
    for (const url of m.text.match(/https?:\/\/\S+/g) ?? []) assert.equal(url, `${r.origin}/login`);
    assert.doesNotMatch(m.text, /[A-Za-z0-9_-]{24,}/, "nothing token-shaped");
  }

  /** Connect, wake, remember `text`, and give back what a leak would show: the tokens, the cookies, the ids. */
  async function lived(r: Rig, me: { browser: Browser; personId: string; storeId: string }, text: string): Promise<{ c: Connected; secrets: string[] }> {
    const c = await connect(r, me.browser);
    const woke = await tool(`${r.origin}/mcp`, "wake", {}, bearer(c.access));
    await tool(`${r.origin}/mcp`, "remember", { session: String(woke["session"]), text }, bearer(c.access));
    const cookies = [...me.browser.jar.values()].map((x) => x.v);
    return { c, secrets: [c.access, c.refresh, me.personId, me.storeId, storeTag(me.storeId), ...cookies] };
  }

  test("delete (24 h): one email to the account's address, with the deadline in their zone and how to keep it; a second delete and a keep send nothing", async () => {
    const r = await rig();
    const me = await signUp(r, "mailed@example.com");
    const { secrets } = await lived(r, me, "The quince orchard hides behind the crimson gate.");
    const t0 = r.clock.at;

    const done = await deleteLater(me.browser, "mailed@example.com");
    assert.equal(done.status, 200);
    assert.match(await done.text(), /An email with this is on its way to you/);
    assert.equal(deleteMails(r).length, 1);
    const m = deleteMails(r)[0]!;
    assert.equal(m.to, "mailed@example.com");
    assert.equal(m.subject, "Your Counterparts account is set to be deleted");
    const when = deadlineWords(t0 + DELETE_GRACE_MS, "America/Denver");
    assert.match(when, /^(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day, \w+ \d+ at \d+:\d\d [AP]M M[DS]T$/, "the person's own zone (signUp's America/Denver)");
    assert.ok(m.text.includes(`Your account and memory are locked, and every connected AI is disconnected. After ${when} your memory, its backups and its key are erased. Until then your memory isn't read, shown or used.`));
    assert.ok(m.text.includes(`Sign in at ${r.origin}/login before then and click "Keep my account".`));
    assert.match(m.text, /If it wasn't you, sign in and keep your account before then/);
    assertClean(r, m, [...secrets, "quince", "orchard", "crimson"]);

    // A second delete, from the pending page: no new deadline, no email.
    await signIn(r, me.browser, "mailed@example.com", "");
    const csrf = csrfOf(await (await me.browser.go("/account")).text());
    assert.equal((await me.browser.form("/account/delete", { csrf, when: "later", confirm: "mailed@example.com" })).headers.get("location"), "/account");
    assert.equal(deleteMails(r).length, 1);
    // Keep: no email.
    r.clock.at = t0 + 2 * HOUR;
    assert.equal((await me.browser.form("/account/keep", { csrf })).status, 200);
    assert.equal(r.app.accounts.person(me.personId)!.state, "active");
    assert.equal(deleteMails(r).length, 1);
    // A delete after the keep sets a new deadline, and its email names it.
    assert.equal((await deleteLater(me.browser, "mailed@example.com")).status, 200);
    assert.equal(deleteMails(r).length, 2);
    assert.ok(deleteMails(r)[1]!.text.includes(`After ${deadlineWords(t0 + 2 * HOUR + DELETE_GRACE_MS, "America/Denver")} your memory`));
  });

  test("the timer's erase at 24 h sends nothing", async () => {
    const r = await rig();
    const me = await signUp(r, "timer@example.com");
    await r.app.tenants.withTenant(me.storeId, {}, async () => undefined);
    const t0 = r.clock.at;
    assert.equal((await deleteLater(me.browser, "timer@example.com")).status, 200);
    const sent = r.mail.sent.length;
    r.clock.at = t0 + DELETE_GRACE_MS;
    await until(() => r.app.accounts.person(me.personId)!.state === "deleted", "the erase");
    await ticks();
    assert.equal(r.mail.sent.length, sent);
    assert.equal(deleteMails(r).length, 1);
  });

  test("delete everything now: one email, sent although the address is purged after; from an active account and from the pending page", async () => {
    const r = await rig({ finishEveryMs: 60 * 60 * 1000 });
    const me = await signUp(r, "gone@example.com");
    const { secrets } = await lived(r, me, "The quince orchard hides behind the crimson gate.");
    const page = await (await me.browser.go("/account")).text();
    const gone = await me.browser.form("/account/delete", { csrf: csrfOf(page), when: "now", confirm: "gone@example.com" });
    assert.equal(gone.status, 200);
    assert.match(await gone.text(), /An email with this is on its way to you/);
    assert.equal(r.app.accounts.person(me.personId)!.email, null, "the address is purged");
    await assertErased(r, me.storeId);
    assert.equal(deleteMails(r).length, 1);
    const m = deleteMails(r)[0]!;
    assert.equal(m.to, "gone@example.com");
    assert.equal(m.subject, "Your Counterparts account is deleted");
    assert.equal(
      m.text,
      "Your memory, its backups and its key are erased, and your account is closed. Your account email is purged from our encrypted account backups within 24 hours. A record of the account's events, with no email and nothing of your memory, is kept for up to 12 months after the deletion, then erased too. Our hosting provider also keeps short-term snapshots of its disks for its own recovery, and rotates them on its own schedule.\n\nThank you for trying Counterparts.\n",
    );
    assertClean(r, m, [...secrets, "quince", "orchard", "crimson"]);

    // From the pending page: the delete's email, then exactly one more.
    const two = await signUp(r, "pending-now@example.com");
    assert.equal((await deleteLater(two.browser, "pending-now@example.com")).status, 200);
    assert.equal(deleteMails(r).length, 2);
    await signIn(r, two.browser, "pending-now@example.com", "");
    const csrf = csrfOf(await (await two.browser.go("/account")).text());
    assert.equal((await two.browser.form("/account/delete", { csrf, when: "now", confirm: "pending-now@example.com" })).status, 200);
    assert.equal(r.app.accounts.person(two.personId)!.state, "deleted");
    assert.equal(r.app.accounts.person(two.personId)!.email, null);
    assert.equal(deleteMails(r).length, 3);
    assert.equal(deleteMails(r)[2]!.to, "pending-now@example.com");
    assert.equal(deleteMails(r)[2]!.subject, "Your Counterparts account is deleted");
  });

  test("delete everything now cut short (R2 down): the email says what the 202 page says, and the timer that finishes it sends nothing", async () => {
    const inner = memoryObjectStore();
    let down = false;
    const flaky: ObjectStore = {
      put: async (k, b) => {
        if (down) throw new Error("object store PUT answered 503");
        await inner.put(k, b);
      },
      get: (k) => inner.get(k),
      list: (p) => inner.list(p),
      delete: (k) => inner.delete(k),
      deletePrefix: (p) => inner.deletePrefix(p),
    };
    const r = await rig({ objects: inner, store: flaky });
    const me = await signUp(r, "cut@example.com");
    await r.app.tenants.withTenant(me.storeId, {}, async () => undefined);
    down = true;
    const page = await (await me.browser.go("/account")).text();
    const res = await me.browser.form("/account/delete", { csrf: csrfOf(page), when: "now", confirm: "cut@example.com" });
    assert.equal(res.status, 202);
    assert.equal(deleteMails(r).length, 1);
    const m = deleteMails(r)[0]!;
    assert.equal(m.to, "cut@example.com");
    assert.equal(m.subject, "Your Counterparts account is being deleted");
    assert.match(m.text, /^Your account is closed\. Part of the deletion didn't finish just now, so the server will keep retrying/);
    assert.doesNotMatch(m.text, /are erased/);
    down = false;
    await until(() => r.app.accounts.person(me.personId)!.state === "deleted", "the retried erase");
    await ticks();
    assert.equal(deleteMails(r).length, 1);
  });

  test("a mailer that throws: the delete stands (locked, deadline set, grants revoked), the page renders, and the log has no address", async () => {
    const failMail = { on: false };
    const events: [string, string][] = [];
    const r = await rig({ failMail, finishEveryMs: 60 * 60 * 1000, onEvent: (name, store) => void events.push([name, store]) });
    const me = await signUp(r, "unmailed@example.com");
    const { c } = await lived(r, me, "A note about the harbour.");
    const t0 = r.clock.at;
    failMail.on = true;

    const done = await deleteLater(me.browser, "unmailed@example.com");
    assert.equal(done.status, 200);
    const words = await done.text();
    assert.match(words, /Your account is set to be deleted/);
    assert.ok(words.includes(deadlineWords(t0 + DELETE_GRACE_MS, "America/Denver")));
    assert.equal(me.browser.cookie("cp_session"), null);
    const person = r.app.accounts.person(me.personId)!;
    assert.equal(person.state, "pending-delete");
    assert.equal(person.deleteAfter, t0 + DELETE_GRACE_MS);
    assert.equal(r.app.oauth.store.grantsOf(me.personId).length, 0, "every grant revoked");
    assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(c.access))).status, 401);
    await until(() => r.app.accounts.auditOf(me.personId).some((a) => a.action === "delete.mail.failed"), "the failure audited");
    assert.deepEqual(
      events.filter(([n]) => n === "delete.mail.failed"),
      [["delete.mail.failed", storeTag(me.storeId)]],
    );
    const line = eventLine("delete.mail.failed", storeTag(me.storeId));
    assert.match(line, /^\[hosted\] delete\.mail\.failed storeTag=[0-9a-f]{16}: /);
    for (const logged of [line, JSON.stringify(events), JSON.stringify(r.app.accounts.auditOf(me.personId))]) {
      assert.doesNotMatch(logged, /@|unmailed/, "no address in the log or the audit");
    }
    assert.equal(line.includes(me.storeId), false, "the log line names the store by its tag only");
    assert.equal(deleteMails(r).length, 0);

    // Delete everything now with the mailer still down: erased, and the page renders.
    failMail.on = false;
    await signIn(r, me.browser, "unmailed@example.com", "");
    failMail.on = true;
    const csrf = csrfOf(await (await me.browser.go("/account")).text());
    const gone = await me.browser.form("/account/delete", { csrf, when: "now", confirm: "unmailed@example.com" });
    assert.equal(gone.status, 200);
    assert.match(await gone.text(), /Your memory, its backups and its key are erased/);
    assert.equal(r.app.accounts.person(me.personId)!.state, "deleted");
    await assertErased(r, me.storeId);
    await until(() => r.app.accounts.auditOf(me.personId).filter((a) => a.action === "delete.mail.failed").length === 2, "the second failure audited");
    assert.deepEqual(
      events.filter(([n]) => n === "delete.mail.failed").map(([, s]) => s),
      [storeTag(me.storeId), storeTag(me.storeId)],
      "a pending person's store is still named by its tag",
    );
  });

  test("the real Resend mailer failing LATE (a 502 after the page, after the purge): audited and logged by tag, with no address and no error text (the #662 review)", async () => {
    const called: { at: number; to: string }[] = [];
    const late = resendMailer({
      apiKey: "re_test_not_a_key",
      from: "Counterparts <memory@counterparts.ai>",
      fetchFn: (async (_url: string, init: RequestInit) => {
        await new Promise((res) => setTimeout(res, 250));
        called.push({ at: Date.now(), to: String(JSON.parse(String(init.body)).to) });
        return new Response("upstream says: quota exceeded for late@example.com", { status: 502 });
      }) as unknown as typeof fetch,
    });
    const failMail = { on: false, via: late };
    const events: [string, string][] = [];
    const r = await rig({ failMail, finishEveryMs: 60 * 60 * 1000, onEvent: (name, store) => void events.push([name, store]) });
    const me = await signUp(r, "late@example.com");
    await r.app.tenants.withTenant(me.storeId, {}, async () => undefined);
    failMail.on = true;

    const page = await (await me.browser.go("/account")).text();
    const gone = await me.browser.form("/account/delete", { csrf: csrfOf(page), when: "now", confirm: "late@example.com" });
    assert.equal(gone.status, 200, "the page doesn't wait for the provider");
    assert.match(await gone.text(), /Your memory, its backups and its key are erased/);
    // The purge is done, and the provider hasn't answered yet: the failure lands after it.
    assert.equal(r.app.accounts.person(me.personId)!.state, "deleted");
    assert.equal(r.app.accounts.person(me.personId)!.email, null);
    await assertErased(r, me.storeId);
    assert.equal(r.app.accounts.auditOf(me.personId).some((a) => a.action === "delete.mail.failed"), false, "not failed yet");

    await until(() => r.app.accounts.auditOf(me.personId).some((a) => a.action === "delete.mail.failed"), "the late failure audited");
    assert.deepEqual(called.map((c) => c.to), ["late@example.com"], "the send went to the address read before the purge");
    assert.deepEqual(events.filter(([n]) => n === "delete.mail.failed"), [["delete.mail.failed", storeTag(me.storeId)]]);
    const line = eventLine("delete.mail.failed", storeTag(me.storeId));
    // \b502\b: the signup audit detail is a random hex hash, which can hold "502" by chance.
    for (const logged of [line, JSON.stringify(events), JSON.stringify(r.app.accounts.auditOf(me.personId))]) {
      assert.doesNotMatch(logged, /@|late@|\b502\b|answered|quota|upstream/, "no address and no error text");
    }
  });

  test("delete everything now that fails BEFORE the erase begins: nothing changed, no email, and the page says try again (the #662 review)", async () => {
    const r = await rig({ finishEveryMs: 60 * 60 * 1000 });
    const me = await signUp(r, "unbegun@example.com");
    const accounts = r.app.accounts;
    const real = accounts.markDeleting.bind(accounts);
    let failNext = 2;
    accounts.markDeleting = (personId: string, o?: { due?: boolean }): boolean => {
      if (failNext > 0) {
        failNext -= 1;
        throw new Error("accounts.sqlite is busy");
      }
      return real(personId, o);
    };
    const before = deleteMails(r).length;

    // From an active account.
    let page = await (await me.browser.go("/account")).text();
    let res = await me.browser.form("/account/delete", { csrf: csrfOf(page), when: "now", confirm: "unbegun@example.com" });
    assert.equal(res.status, 503);
    assert.match(await res.text(), /couldn&#39;t be deleted just now\. Nothing changed\. Try again in a minute/);
    assert.equal(accounts.person(me.personId)!.state, "active");
    assert.notEqual(me.browser.cookie("cp_session"), null, "still signed in");
    assert.equal(deleteMails(r).length, before, "no email");

    // From the pending page: still set to be deleted, no email beyond the delete's own.
    assert.equal((await deleteLater(me.browser, "unbegun@example.com")).status, 200);
    assert.equal(deleteMails(r).length, before + 1);
    await signIn(r, me.browser, "unbegun@example.com", "");
    page = await (await me.browser.go("/account")).text();
    res = await me.browser.form("/account/delete", { csrf: csrfOf(page), when: "now", confirm: "unbegun@example.com" });
    assert.equal(res.status, 503);
    assert.match(await res.text(), /Nothing changed: it is still set to be deleted/);
    assert.equal(accounts.person(me.personId)!.state, "pending-delete");
    assert.equal(deleteMails(r).length, before + 1, "no email");

    // Tried again, it erases, and sends its one email.
    res = await me.browser.form("/account/delete", { csrf: csrfOf(page), when: "now", confirm: "unbegun@example.com" });
    assert.equal(res.status, 200);
    assert.equal(accounts.person(me.personId)!.state, "deleted");
    assert.equal(deleteMails(r).length, before + 2);
    assert.equal(deleteMails(r).at(-1)!.subject, "Your Counterparts account is deleted");
  });
});
