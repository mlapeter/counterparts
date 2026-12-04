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

import { connect as connectSocket } from "node:net";
import { performance } from "node:perf_hooks";

import { ERROR_HEADER, ESTIMATE_MAX_MS, HOOK_OUTPUT_MAX_BYTES, HOOK_WAKE_LEAD, HOOK_WAKE_LEAD_OPEN, hookOutputOverhead, HOOKS_ACK_PATH, HOOKS_ACK_WORDS, HOOKS_VERSION, HOOKS_WAKE_PATH, VERSION_HEADER, WAKE_ID_HEADER } from "../src/hooks-door.js";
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

  test("one slow compose doesn't shut the door: the estimate is capped and halves at each drop, and a wake is served again", async () => {
    // A monotonic clock the test can move: the store's first compose looks like 20 seconds.
    let skew = 0;
    const { r, p } = await setUp({ hooksMonotonic: () => performance.now() + skew });
    await r.app.tenants.withTenant(p.storeId, {}, async (_t, server) => {
      const real = server.hookWake.bind(server);
      let once = true;
      server.hookWake = () => {
        if (once) {
          once = false;
          skew += 20_000;
        }
        return real();
      };
    });
    const slow = await post(r, HOOKS_WAKE_PATH, wakeBody({ budgetMs: 2500 }), bearer(p.key));
    assert.equal(slow.status, 503);
    assert.equal(slow.headers.get(ERROR_HEADER), "deadline");
    assert.equal(r.app.hooks?.estimateOf(p.storeId), ESTIMATE_MAX_MS, "capped, not 20 s");
    const codes: number[] = [];
    for (let i = 0; i < 6 && codes.at(-1) !== 200; i++) codes.push((await post(r, HOOKS_WAKE_PATH, wakeBody({ budgetMs: 2500 }), bearer(p.key))).status);
    assert.equal(codes.at(-1), 200, `served again after a few drops: ${codes.join(",")}`);
    assert.ok(codes.length <= 3, codes.join(","));
    // The store's close forgets its estimate (and what it held).
    await r.app.tenants.close(p.storeId);
    assert.equal(r.app.hooks?.estimateOf(p.storeId), null);
  });

  test("a store's close drops the wakes held for it: the ack then marks nothing", async () => {
    const { r, p } = await setUp();
    const res = await post(r, HOOKS_WAKE_PATH, wakeBody(), bearer(p.key));
    const id = res.headers.get(WAKE_ID_HEADER);
    assert.equal(r.app.hooks?.pendingCount(), 1);
    await r.app.tenants.close(p.storeId);
    assert.equal(r.app.hooks?.pendingCount(), 0);
    const ack = await post(r, HOOKS_ACK_PATH, { v: HOOKS_VERSION, wake: id }, bearer(p.key));
    assert.deepEqual(await ack.json(), { v: HOOKS_VERSION, committed: false });
    assert.equal(r.app.accounts.lastWakeOn(p.personId), null);
  });

  test("a morning share waiting: the lead doesn't say to skip the wake tool, and the connector's wake carries the share", async () => {
    const { r, p } = await setUp();
    const SHARE = "ZQSHARE I keep coming back to the lighthouse we talked about.";
    await r.app.tenants.withTenant(p.storeId, {}, async (_t, server) => {
      const c = server.counterpart;
      const cite = c.store.put({
        type: "memory",
        kind: "fact",
        body: "We talked about the lighthouse at Quillmere.",
        salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 },
        physics: { birthDay: c.store.livedDay(), lastUsedDay: c.store.livedDay() },
      });
      const begun = c.reflections.begin({ session: "night-1" });
      assert.ok(begun.ok);
      const done = c.reflections.finish({ reflection: begun.bundle.reflection, session: "night-1", entry: "The lighthouse stays with me.", cites: [cite], share: { text: SHARE, cites: [cite] } });
      assert.ok(done.ok);
    });
    const res = await post(r, HOOKS_WAKE_PATH, wakeBody(), bearer(p.key));
    const { text } = await contextOf(res);
    assert.ok(text.startsWith(HOOK_WAKE_LEAD_OPEN), text.slice(0, 200));
    assert.ok(!text.includes("Don't call the Counterparts wake tool"));
    assert.match(text, /don.t call it before you have answered this first message; at the start of your next reply, call it once/, "the second wake: once, after the ack");
    assert.match(text, /keep passing the session below/);
    assert.ok(!text.includes("ZQSHARE"), "the share is the connector wake's");
    await post(r, HOOKS_ACK_PATH, { v: HOOKS_VERSION, wake: res.headers.get(WAKE_ID_HEADER) }, bearer(p.key));
    const woke = await rpc(`${r.origin}/mcp`, "tools/call", { name: "wake", arguments: {} }, bearer(p.access));
    assert.match(JSON.stringify(woke.body), /ZQSHARE/);
    // Nothing waiting now: the next hook wake says to skip the tool again.
    const next = await contextOf(await post(r, HOOKS_WAKE_PATH, wakeBody(), bearer(p.key)));
    assert.ok(next.text.startsWith(HOOK_WAKE_LEAD), next.text.slice(0, 200));
  });

  test("an ack that fails after its id is taken says the wake shows again, never to try again", async () => {
    const { r, p } = await setUp();
    const res = await post(r, HOOKS_WAKE_PATH, wakeBody(), bearer(p.key));
    const id = res.headers.get(WAKE_ID_HEADER);
    const tenants = r.app.tenants as unknown as { withTenant: (...a: unknown[]) => Promise<unknown> };
    const real = tenants.withTenant.bind(r.app.tenants);
    tenants.withTenant = () => Promise.reject(new Error("disk gone"));
    const ack = await post(r, HOOKS_ACK_PATH, { v: HOOKS_VERSION, wake: id }, bearer(p.key));
    tenants.withTenant = real;
    assert.equal(ack.status, 500);
    assert.equal(ack.headers.get(ERROR_HEADER), "failed");
    assert.equal(ack.headers.get("retry-after"), null);
    const words = await ack.text();
    assert.equal(words, HOOKS_ACK_WORDS.failed);
    assert.match(words, /show again next time/);
    for (const w of Object.values(HOOKS_ACK_WORDS)) assert.ok(!/try again/i.test(w ?? ""), w);
  });

  test("a query string is refused on both paths, before the key is read", async () => {
    const { r, p } = await setUp();
    for (const path of [`${HOOKS_WAKE_PATH}?key=${p.key}`, `${HOOKS_ACK_PATH}?x=1`]) {
      const res = await post(r, path, wakeBody(), bearer(p.key));
      assert.equal(res.status, 400, path);
      assert.equal(res.headers.get(ERROR_HEADER), "query", path);
      assert.ok(!(await res.text()).includes(p.key));
    }
    assert.equal(await events(r, p.storeId, "mcp.wake"), 0);
  });

  test("a call that hangs up still counts in flight until its queued work is done; an answered wake notes the person seen", async () => {
    const { r, p } = await setUp({ hooksLimits: { inFlight: 1 } });
    await r.app.tenants.withTenant(p.storeId, {}, async () => undefined);
    let release: () => void = () => undefined;
    const held = r.app.tenants.withTenant(p.storeId, {}, (t) => t.serial(() => new Promise<void>((done) => (release = done))));
    // A raw socket, so the hang-up is a real close the server sees (a fetch's abort may keep its socket pooled).
    const body = JSON.stringify(wakeBody());
    const port = Number(new URL(r.origin).port);
    const sock = connectSocket(port, "127.0.0.1");
    await new Promise<void>((done) => sock.once("connect", () => done()));
    sock.write(`POST ${HOOKS_WAKE_PATH} HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer ${p.key}\r\nContent-Type: application/json\r\nContent-Length: ${String(Buffer.byteLength(body))}\r\n\r\n${body}`);
    await new Promise((done) => setTimeout(done, 200));
    sock.destroy();
    await new Promise((done) => setTimeout(done, 200));
    // Admitted, it would queue behind the held call: answered or not, the queue is let go after the look.
    const meanwhile = fetch(`${r.origin}${HOOKS_WAKE_PATH}`, { method: "POST", headers: { "content-type": "application/json", ...bearer(p.key) }, body: JSON.stringify(wakeBody()) });
    const first = await Promise.race([meanwhile, new Promise<null>((done) => setTimeout(() => done(null), 2_000))]);
    release();
    await held;
    assert.notEqual(first, null, "answered at once, not queued");
    assert.equal(first?.status, 429);
    assert.equal(first?.headers.get(ERROR_HEADER), "in-flight");
    await new Promise((done) => setTimeout(done, 100));
    const after = await post(r, HOOKS_WAKE_PATH, wakeBody(), bearer(p.key));
    assert.equal(after.status, 200);
    assert.notEqual(r.app.accounts.lastSeenOn(p.personId), null);
  });

  test("a hang-up in the middle of the body gives its in-flight place back (nothing was queued yet), and isn't a server error", async () => {
    const errors: unknown[] = [];
    const { r, p } = await setUp({ hooksLimits: { inFlight: 1 }, onError: (_where, _store, err) => errors.push(err) });
    const port = Number(new URL(r.origin).port);
    for (const path of [HOOKS_WAKE_PATH, HOOKS_ACK_PATH]) {
      const body = JSON.stringify(path === HOOKS_WAKE_PATH ? wakeBody() : { v: HOOKS_VERSION, wake: "a".repeat(32) });
      const sock = connectSocket(port, "127.0.0.1");
      await new Promise<void>((done) => sock.once("connect", () => done()));
      // The headers promise the whole body; only part of it comes, then the caller is gone.
      sock.write(`POST ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer ${p.key}\r\nContent-Type: application/json\r\nContent-Length: ${String(Buffer.byteLength(body))}\r\n\r\n${body.slice(0, 10)}`);
      await new Promise((done) => setTimeout(done, 200));
      sock.destroy();
      await new Promise((done) => setTimeout(done, 300));
      const after = await post(r, HOOKS_WAKE_PATH, wakeBody(), bearer(p.key));
      assert.equal(after.status, 200, `the place came back (${path})`);
      await post(r, HOOKS_ACK_PATH, { v: HOOKS_VERSION, wake: after.headers.get(WAKE_ID_HEADER) }, bearer(p.key));
    }
    assert.deepEqual(errors, [], "a caller that hung up is not a server error");
  });

  test("a full-size wake is fitted to the hook's cap: the whole answer at most 9,000 bytes, the lead and session first, what it left out named", async () => {
    const { r, p } = await setUp();
    const page = Array.from({ length: 14 }, (_, s) => [`## Part ${String(s)}`, ...Array.from({ length: 6 }, (_, l) => `PAGELINE-${String(s)}-${String(l)} I keep the garden's notes, and the cold frame's lid, and the trellis.`)].join("\n")).join("\n\n");
    const unfitted = await r.app.tenants.withTenant(p.storeId, {}, async (_t, server) => {
      await server.call("self_page", { body: page });
      const sal = { relevance: 0.8, emotional: 0.4, predictive: 0.7 };
      for (let i = 0; i < 8; i += 1) {
        server.counterpart.store.put({ type: "memory", kind: "fact", title: `Open question ${String(i)}?`, body: `OPENQ-${String(i)}: does the greenhouse vent need a new hinge?`, meta: { unresolved: true }, salience: sal });
      }
      server.counterpart.rebrief({ budgetBytes: 9_000 });
      // What the wake would be without the fit (no ack: nothing of it is held or marked).
      return server.hookWake().result.content.map((c) => c.text).join("\n");
    });
    const overhead = hookOutputOverhead("UserPromptSubmit");
    assert.ok(Buffer.byteLength(JSON.stringify(unfitted), "utf8") - 2 + overhead > HOOK_OUTPUT_MAX_BYTES, "the wake would be over the cap: the test trims");
    // The page's last line as the wake would carry it (its ladder may have shortened it).
    const last = [...unfitted.matchAll(/PAGELINE-\d+-\d+/g)].at(-1)?.[0] ?? "none";
    assert.ok(last !== "PAGELINE-0-0" && unfitted.includes("Open question"), "a page of many lines and Still open, before the fit");
    const res = await post(r, HOOKS_WAKE_PATH, wakeBody(), bearer(p.key));
    assert.equal(res.status, 200);
    const raw = await res.text();
    assert.ok(Buffer.byteLength(raw, "utf8") <= HOOK_OUTPUT_MAX_BYTES, `${String(Buffer.byteLength(raw, "utf8"))} bytes`);
    const text = (JSON.parse(raw) as { hookSpecificOutput: { additionalContext: string } }).hookSpecificOutput.additionalContext;
    assert.ok(text.startsWith(HOOK_WAKE_LEAD) || text.startsWith(HOOK_WAKE_LEAD_OPEN));
    assert.match(text, /^Counterparts session [0-9a-f-]{36}/m);
    assert.match(text, /^Now: /m);
    assert.ok(text.includes("PAGELINE-0-0"), "the page's head");
    assert.ok(!text.includes(`${last} `), "the page's end went first");
    assert.match(text, /this wake leaves out .*part of my page/);
    // Acked, it marks what it showed: still a wake, not a failure.
    const ack = await post(r, HOOKS_ACK_PATH, { v: HOOKS_VERSION, wake: res.headers.get(WAKE_ID_HEADER) }, bearer(p.key));
    assert.deepEqual(await ack.json(), { v: HOOKS_VERSION, committed: true });
  });

  test("a pending delete closes the door at once", async () => {
    const { r, p } = await setUp();
    await r.app.scheduleDelete(p.personId);
    const res = await post(r, HOOKS_WAKE_PATH, wakeBody(), bearer(p.key));
    assert.equal(res.status, 401);
    assert.equal(res.headers.get(ERROR_HEADER), "key");
  });
});
