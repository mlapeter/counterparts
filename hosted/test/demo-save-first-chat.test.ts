/**
 * THE FIRST CHAT AFTER A DEMO SAVE (12-23, seen live): the save wrote its memories straight into the new account, and
 * nothing made that account's briefing, so the first chat knew none of them; the second did.
 *
 * Through the real doors: the site's /demo/*, the sign-up link, then the plugin's hooks door or an OAuth connector's
 * `wake`, with the REAL worker child. Hermetic: a temp root per test, removed after; every word is invented.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import type { AppOptions } from "../src/app.js";
import { solveProof } from "../src/demo.js";
import { HOOKS_WAKE_PATH } from "../src/hooks-door.js";
import { ScriptedModel } from "../src/model.js";
import { REFRESH_MARKER, tenantDir, workerPool } from "../src/tenants.js";
import type { WorkerPool } from "../src/tenants.js";
import { formFields, pressLink, rpc, tempRoot } from "./helpers.js";
import { Browser, bearer, connect, rig } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const SITE = "https://counterparts.ai";
const BAKERY = "They run a small bakery with two ovens.";
const CELLO = "Their daughter Priya is learning the cello.";

let tmp: { root: string; remove: () => void };
let pool: WorkerPool;
let started: number;
let r: Rig;
let model: ScriptedModel;

const idle = (): boolean => pool.running().length === 0 && pool.pending().length === 0;
async function until(what: string, ok: () => boolean): Promise<void> {
  for (const end = Date.now() + 25_000; !ok(); await new Promise((res) => setTimeout(res, 25))) assert.ok(Date.now() < end, `not in time: ${what}`);
}

beforeEach(() => {
  tmp = tempRoot("first-chat");
  started = 0;
  model = new ScriptedModel();
  pool = workerPool({
    max: 2,
    run: (plan, env) => {
      const child = spawn(plan.command, [...plan.args], { stdio: "ignore", env, timeout: plan.timeoutMs });
      started += 1;
      return child;
    },
  });
});
afterEach(async () => {
  await until("the workers", idle);
  await r.close().catch(() => undefined);
  tmp.remove();
});

const open = async (extra: Partial<AppOptions> = {}): Promise<void> => {
  r = await rig(tmp.root, { hooksDoor: true, spawner: pool, demo: { model, minSolveMs: 0, safetyModel: null }, ...extra });
};

async function demo(b: Browser, path: string, body?: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await b.go(path, body === undefined ? { headers: { origin: SITE } } : { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: JSON.stringify(body) });
  const text = await res.text();
  assert.equal(res.status, 200, text);
  return JSON.parse(text) as Record<string, unknown>;
}

/** One message at /try/, whose reply keeps `memory`. */
async function chat(b: Browser, memory: string): Promise<void> {
  model.push(() => ({ tool: { name: "remember", input: { text: memory, about: "owner" } } }), () => ({ text: "Lovely." }));
  if (b.jar.has("cp_demo|/")) return void (await demo(b, "/demo/turn", { text: "Something more." }));
  const c = await demo(b, "/demo/challenge");
  const token = c["token"] as string;
  await demo(b, "/demo/turn", { text: "Something made up.", proof: { token, nonce: solveProof(token, c["bits"] as number) } });
}

/** "Keep this one", up to the emailed link. */
async function keep(b: Browser, email: string): Promise<{ link: string; code: string; page: string }> {
  const url = new URL((await demo(b, "/demo/keep", {}))["url"] as string);
  const page = await (await b.go(`${url.pathname}${url.search}`)).text();
  const sent = await b.form("/login", { ...formFields(page, "/login")!, email, tz: "America/Denver" });
  const text = r.mail.sent.at(-1)!.text;
  return { link: /https?:\/\/\S+/.exec(text)![0], code: /in that same browser: (\d{6})/.exec(text)![1]!, page: await sent.text() };
}

const personOf = (b: Browser): string => r.app.accounts.sessionPerson(b.jar.get("cp_session|/")!.v)!;
const storeOf = (b: Browser): string => r.app.accounts.person(personOf(b))!.storeId!;
const marker = (id: string): string => join(tenantDir(r.app.tenants.root, id), REFRESH_MARKER);

/** The first words a chat opens with, by the door it comes in. */
const doors = {
  plugin: async (b: Browser): Promise<string> => {
    const made = r.app.accounts.hooksKeys.issue(personOf(b), "test");
    assert.ok(made.ok);
    const res = await fetch(`${r.origin}${HOOKS_WAKE_PATH}`, { method: "POST", headers: { ...bearer(made.key), "content-type": "application/json" }, body: JSON.stringify({ v: 1, event: "UserPromptSubmit", budgetMs: 2_500 }) });
    assert.equal(res.status, 200);
    return ((await res.json()) as { hookSpecificOutput: { additionalContext: string } }).hookSpecificOutput.additionalContext;
  },
  connector: async (b: Browser): Promise<string> => (await tools(b))("wake").then((x) => x.text),
};

type Call = (name: string, args?: Record<string, unknown>) => Promise<{ text: string; out: Record<string, unknown> }>;
async function tools(browser: Browser): Promise<Call> {
  const c = await connect(r, { browser });
  return async (name, args = {}) => {
    const a = await rpc(`${r.origin}/mcp`, "tools/call", { name, arguments: args }, bearer(c.access));
    const result = a.body["result"] as { content: { text: string }[]; structuredContent: Record<string, unknown> };
    return { text: result.content.map((x) => x.text).join("\n"), out: result.structuredContent };
  };
}

describe("the first chat after a demo save", () => {
  for (const door of ["plugin", "connector"] as const) {
    test(`a new account, through the ${door}: it knows what was just saved`, async () => {
      await open();
      const b = new Browser(r.origin);
      // Three, so a night would be worth asking about.
      await chat(b, BAKERY);
      await chat(b, CELLO);
      await chat(b, "They keep bees behind the shed.");
      const { link } = await keep(b, "baker@example.com");
      // The demo's own chat starts a worker too: only one after the press is the account's.
      const before = started;
      assert.equal((await pressLink(b, link)).headers.get("location"), "/account?from=demo-moved");
      // Inside the quiet an ordinary save waits for (`REFRESH_QUIET_MS`, a minute).
      await until("the briefing", () => started > before && idle() && !existsSync(marker(storeOf(b))));
      const first = await doors[door](b);
      for (const words of ["two ovens", "cello", "bees"]) assert.ok(first.includes(words), first);
      // It is still their first chat: the meeting is offered, and no "last night" is.
      assert.match(first, /haven't properly met yet/);
      assert.doesNotMatch(first, /sorting/);
    });
  }

  test("an account that already had memories: the next chat knows both, even opened at once", async () => {
    await open();
    const b = new Browser(r.origin);
    await chat(b, BAKERY);
    // Pressed on a phone: the account is made there, and the demo stays where it was.
    const phone = new Browser(r.origin);
    assert.equal((await pressLink(phone, (await keep(b, "baker@example.com")).link)).headers.get("location"), "/account?from=demo-elsewhere");
    const call = await tools(phone);
    const session = (await call("wake")).out["session"];
    assert.equal((await call("remember", { session, text: CELLO, about: "owner" })).out["stored"], true);
    await until("the first chat's worker", idle);
    // Saved again from the browser that chatted.
    const again = await keep(b, "baker@example.com");
    const done = await b.form("/login/code", { ...formFields(again.page, "/login/code")!, code: again.code });
    assert.equal(done.headers.get("location"), "/account?from=demo-moved");
    const next = (await call("wake")).text;
    assert.ok(next.includes("two ovens") && next.includes("cello"), next);
  });

  test("the briefing can't be made: the save still lands, and it's left to be made later", async () => {
    let tried = 0;
    await open({
      spawner: () => {
        tried += 1;
        throw new Error("no worker today");
      },
    });
    const b = new Browser(r.origin);
    await chat(b, BAKERY);
    const { link } = await keep(b, "baker@example.com");
    // The demo's own chat may ask for a worker too: only what comes after the press counts.
    const before = tried;
    assert.equal((await pressLink(b, link)).headers.get("location"), "/account?from=demo-moved");
    await until("the try", () => tried > before);
    const bodies = await r.app.tenants.withTenant(storeOf(b), {}, async (_t, s) => s.counterpart.store.liveMemoryTexts().map((m) => m.body));
    assert.ok(bodies.includes(BAKERY));
    assert.equal(r.app.accounts.peopleOfKind("demo").length, 0, "the demo is gone, as after any save");
    assert.ok(existsSync(marker(storeOf(b))), "asked for again at the next start");
  });
});
