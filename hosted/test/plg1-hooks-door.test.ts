/**
 * PLG1 (2026-12-03): the hooks door, wake only. `POST /hooks/wake` with a hooks key runs the store's wake in its
 * queue and answers the hook's output; nothing it shows is marked until `POST /hooks/wake/ack`. Its own rate
 * budget, a version handshake, the caller's deadline, plain refusals.
 *
 * Through the real doors: a real `createApp` in a temp dir, a person signed up and connected as claude.ai does,
 * a key from `accounts.hooksKeys` (the account page's form is `plg1-hooks-key.test.ts`), HTTP calls to the door.
 * Hermetic: a temp data root per test, removed after it; no network, no bucket, a stub spawner.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

import { ERROR_HEADER, HOOK_WAKE_LEAD, HOOKS_ACK_PATH, HOOKS_VERSION, HOOKS_WAKE_PATH, VERSION_HEADER, WAKE_ID_HEADER } from "../src/hooks-door.js";
import type { AppOptions } from "../src/app.js";
import { rpc, tempRoot } from "./helpers.js";
import { bearer, connect, rig } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

let tmp: { root: string; remove: () => void };
const closers: (() => Promise<void>)[] = [];
beforeEach(() => {
  tmp = tempRoot("plg1-door");
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c().catch(() => undefined);
  tmp.remove();
});

interface Person {
  personId: string;
  storeId: string;
  access: string;
  key: string;
  cookie: string;
}

async function setUp(extra: Partial<AppOptions> = {}): Promise<{ r: Rig; p: Person }> {
  const r = await rig(tmp.root, { hooksDoor: true, ...extra });
  closers.push(r.close);
  return { r, p: await person(r, "door@example.com") };
}

async function person(r: Rig, email: string): Promise<Person> {
  const c = await connect(r, { email, invite: r.app.accounts.createInvite().code });
  const cookie = c.browser.jar.get("cp_session|/")!.v;
  const personId = r.app.accounts.sessionPerson(cookie)!;
  const storeId = r.app.accounts.person(personId)!.storeId!;
  const made = r.app.accounts.hooksKeys.issue(personId, "test");
  assert.ok(made.ok);
  return { personId, storeId, access: c.access, key: made.key, cookie };
}

function post(r: Rig, path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(`${r.origin}${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
}

const wakeBody = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ v: HOOKS_VERSION, event: "UserPromptSubmit", budgetMs: 5000, ...over });

async function events(r: Rig, storeId: string, name: string): Promise<number> {
  return r.app.tenants.withTenant(storeId, {}, async (_t, server) => server.events(name).length);
}

const MEET = "<counterparts-meet>";
const contextOf = async (res: Response): Promise<{ event: string; text: string }> => {
  const j = (await res.json()) as { hookSpecificOutput: { hookEventName: string; additionalContext: string } };
  return { event: j.hookSpecificOutput.hookEventName, text: j.hookSpecificOutput.additionalContext };
};

describe("PLG1: the hooks door", () => {
  test("a key gets the wake as the hook's own output; nothing is marked until the ack, and an unacked wake is shown again", async () => {
    const { r, p } = await setUp();
    const res = await post(r, HOOKS_WAKE_PATH, wakeBody(), bearer(p.key));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get(VERSION_HEADER), String(HOOKS_VERSION));
    assert.match(res.headers.get("content-type") ?? "", /^application\/json/);
    const id = res.headers.get(WAKE_ID_HEADER);
    assert.match(id ?? "", /^[0-9a-f]{32}$/);
    const first = await contextOf(res);
    assert.equal(first.event, "UserPromptSubmit");
    assert.ok(first.text.startsWith(HOOK_WAKE_LEAD), "the lead line first: this is the wake, no tool call");
    assert.match(first.text, /^Counterparts session [0-9a-f-]{36}/m);
    assert.ok(first.text.includes(MEET), "a new memory's wake offers the first meeting");
    // Not acked: no mark. The day of the last wake is unwritten, and the next wake offers the meeting again.
    assert.equal(r.app.accounts.lastWakeOn(p.personId), null);
    assert.equal(await events(r, p.storeId, "mcp.wake.committed"), 0);
    const again = await post(r, HOOKS_WAKE_PATH, wakeBody(), bearer(p.key));
    assert.equal(again.status, 200);
    const againId = again.headers.get(WAKE_ID_HEADER);
    const second = await contextOf(again);
    assert.ok(second.text.includes(MEET), "unacked, the offer is still due");
    // The ack marks it: the offer was made (once a day), and the day of the last wake is written.
    const ack = await post(r, HOOKS_ACK_PATH, { v: HOOKS_VERSION, wake: againId }, bearer(p.key));
    assert.equal(ack.status, 200);
    assert.deepEqual(await ack.json(), { v: HOOKS_VERSION, committed: true });
    assert.notEqual(r.app.accounts.lastWakeOn(p.personId), null);
    assert.equal(await events(r, p.storeId, "mcp.wake.committed"), 1);
    const third = await contextOf(await post(r, HOOKS_WAKE_PATH, wakeBody({ event: "SessionStart" }), bearer(p.key)));
    assert.equal(third.event, "SessionStart");
    assert.ok(!third.text.includes(MEET), "acked, the offer was made today");
    // An ack runs once: again, nothing waits under that id.
    const twice = await post(r, HOOKS_ACK_PATH, { v: HOOKS_VERSION, wake: againId }, bearer(p.key));
    assert.deepEqual(await twice.json(), { v: HOOKS_VERSION, committed: false });
  });

  test("another person's key can't ack someone's wake", async () => {
    const { r, p } = await setUp();
    const q = await person(r, "other@example.com");
    const res = await post(r, HOOKS_WAKE_PATH, wakeBody(), bearer(p.key));
    const id = res.headers.get(WAKE_ID_HEADER);
    const theirs = await post(r, HOOKS_ACK_PATH, { v: HOOKS_VERSION, wake: id }, bearer(q.key));
    assert.deepEqual(await theirs.json(), { v: HOOKS_VERSION, committed: false });
    const mine = await post(r, HOOKS_ACK_PATH, { v: HOOKS_VERSION, wake: id }, bearer(p.key));
    assert.deepEqual(await mine.json(), { v: HOOKS_VERSION, committed: true }, "still there for its owner");
  });

  test("the door takes only a hooks key: an OAuth token, a session cookie, no key, a revoked key are each a 401", async () => {
    const { r, p } = await setUp();
    const tries: [string, Record<string, string>][] = [
      ["an OAuth access token", bearer(p.access)],
      ["the session cookie", { cookie: `cp_session=${p.cookie}` }],
      ["the session cookie's value as a bearer", bearer(p.cookie)],
      ["no key", {}],
    ];
    for (const [what, headers] of tries) {
      const res = await post(r, HOOKS_WAKE_PATH, wakeBody(), headers);
      assert.equal(res.status, 401, what);
      assert.equal(res.headers.get(ERROR_HEADER), "key", what);
      assert.equal(res.headers.get(VERSION_HEADER), String(HOOKS_VERSION), what);
      assert.ok(!/resource_metadata/.test(res.headers.get("www-authenticate") ?? ""), `${what}: no OAuth pointer`);
    }
    assert.equal(await events(r, p.storeId, "mcp.wake"), 0, "no wake ran");
    // Revoked: refused at once.
    const id = r.app.accounts.hooksKeys.list(p.personId)[0]!.id;
    assert.equal(r.app.accounts.hooksKeys.revoke(p.personId, id), true);
    const revoked = await post(r, HOOKS_WAKE_PATH, wakeBody(), bearer(p.key));
    assert.equal(revoked.status, 401);
    assert.equal(revoked.headers.get(ERROR_HEADER), "key");
    // And the connector is untouched by any of it.
    assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(p.access))).status, 200);
  });

  test("the caller's deadline: a wake that would be ready after it is dropped, said so, and nothing of it ran", async () => {
    const { r, p } = await setUp();
    // Open the store, then hold its queue for 700 ms, as a slow call ahead of it would.
    await r.app.tenants.withTenant(p.storeId, {}, async () => undefined);
    let release: () => void = () => undefined;
    const held = r.app.tenants.withTenant(p.storeId, {}, (t) => t.serial(() => new Promise<void>((done) => (release = done))));
    const call = post(r, HOOKS_WAKE_PATH, wakeBody({ budgetMs: 300 }), bearer(p.key));
    await new Promise((done) => setTimeout(done, 700));
    release();
    await held;
    const res = await call;
    assert.equal(res.status, 503);
    assert.equal(res.headers.get(ERROR_HEADER), "deadline");
    assert.equal(res.headers.get(WAKE_ID_HEADER), null);
    assert.match(await res.text(), /nothing was marked/);
    assert.equal(await events(r, p.storeId, "mcp.wake"), 0, "the wake was never composed");
    // With room, the same call is served.
    assert.equal((await post(r, HOOKS_WAKE_PATH, wakeBody({ budgetMs: 3000 }), bearer(p.key))).status, 200);
  });

  test("its own rate budget: past it, 429 with Retry-After, and /mcp is unaffected", async () => {
    const { r, p } = await setUp({ hooksLimits: { perMinute: 2 } });
    assert.equal((await post(r, HOOKS_WAKE_PATH, wakeBody(), bearer(p.key))).status, 200);
    assert.equal((await post(r, HOOKS_WAKE_PATH, wakeBody(), bearer(p.key))).status, 200);
    const over = await post(r, HOOKS_WAKE_PATH, wakeBody(), bearer(p.key));
    assert.equal(over.status, 429);
    assert.equal(over.headers.get(ERROR_HEADER), "rate-limited");
    assert.ok(Number(over.headers.get("retry-after")) > 0);
    const mcp = await rpc(`${r.origin}/mcp`, "tools/call", { name: "status", arguments: {} }, bearer(p.access));
    assert.equal(mcp.status, 200);
    assert.notEqual((mcp.body as { result?: { isError?: boolean } }).result?.isError, true, "the connector's own budget is separate");
  });

  test("the version handshake: a wrong or missing v is refused in words that say which the door speaks", async () => {
    const { r, p } = await setUp();
    for (const body of [wakeBody({ v: 2 }), { event: "UserPromptSubmit", budgetMs: 1000 }, wakeBody({ v: "1" })]) {
      const res = await post(r, HOOKS_WAKE_PATH, body, bearer(p.key));
      assert.equal(res.status, 400);
      assert.equal(res.headers.get(ERROR_HEADER), "version");
      assert.equal(res.headers.get(VERSION_HEADER), String(HOOKS_VERSION));
      assert.match(await res.text(), new RegExp(`version ${String(HOOKS_VERSION)}`));
    }
    const ack = await post(r, HOOKS_ACK_PATH, { v: 2, wake: "0".repeat(32) }, bearer(p.key));
    assert.equal(ack.headers.get(ERROR_HEADER), "version");
  });

  test("plain refusals: unknown fields (no prompt text), a bad event, not JSON, too big, a web page's Origin, GET", async () => {
    const { r, p } = await setUp();
    const cases: [string, () => Promise<Response>, number, string][] = [
      ["a prompt field", () => post(r, HOOKS_WAKE_PATH, wakeBody({ prompt: "my secret plans" }), bearer(p.key)), 400, "bad-request"],
      ["a bad event", () => post(r, HOOKS_WAKE_PATH, wakeBody({ event: "Stop" }), bearer(p.key)), 400, "bad-request"],
      ["no budget", () => post(r, HOOKS_WAKE_PATH, { v: 1, event: "UserPromptSubmit" }, bearer(p.key)), 400, "bad-request"],
      ["not JSON", () => post(r, HOOKS_WAKE_PATH, "v=1", { ...bearer(p.key), "content-type": "text/plain" }), 415, "content-type"],
      ["broken JSON", () => post(r, HOOKS_WAKE_PATH, "{", bearer(p.key)), 400, "bad-request"],
      ["too big", () => post(r, HOOKS_WAKE_PATH, { v: 1, pad: "x".repeat(4000) }, bearer(p.key)), 413, "too-big"],
      ["an Origin", () => post(r, HOOKS_WAKE_PATH, wakeBody(), { ...bearer(p.key), origin: "https://site.example" }), 403, "origin"],
      ["GET", () => fetch(`${r.origin}${HOOKS_WAKE_PATH}`, { headers: bearer(p.key) }), 405, "method"],
      ["a bad wake id", () => post(r, HOOKS_ACK_PATH, { v: 1, wake: "not-an-id" }, bearer(p.key)), 400, "bad-request"],
    ];
    for (const [what, call, status, code] of cases) {
      const res = await call();
      assert.equal(res.status, status, `${what}: ${String(res.status)} ${res.headers.get(ERROR_HEADER) ?? ""} ${(await res.clone().text()).slice(0, 200)}`);
      assert.equal(res.headers.get(ERROR_HEADER), code, what);
      const words = await res.text();
      assert.ok(!words.includes("secret"), `${what}: nothing the request sent comes back`);
      assert.ok(words.length < 300, `${what}: one sentence`);
    }
    assert.equal(await events(r, p.storeId, "mcp.wake"), 0);
  });

  test("off by default: the door is not there", async () => {
    const r = await rig(tmp.root, {});
    closers.push(r.close);
    const res = await post(r, HOOKS_WAKE_PATH, wakeBody(), { authorization: `Bearer cph_${"a".repeat(43)}` });
    assert.equal(res.status, 404);
    assert.equal((await post(r, HOOKS_ACK_PATH, { v: 1, wake: "0".repeat(32) })).status, 404);
  });

  test("a pending delete closes the door at once", async () => {
    const { r, p } = await setUp();
    await r.app.scheduleDelete(p.personId);
    const res = await post(r, HOOKS_WAKE_PATH, wakeBody(), bearer(p.key));
    assert.equal(res.status, 401);
    assert.equal(res.headers.get(ERROR_HEADER), "key");
  });
});
