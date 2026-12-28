/**
 * A NEW PERSON'S FIRST WEEK (2026-12-23): with no self page yet, "Might be relevant" is all a wake carries of their
 * memories, and ordinary ones passed under its floor a lived day or two after they were kept, so the third day's
 * chats opened with none (`self/identity.ts#youngFill`).
 *
 * Through the real doors: the site's /demo/* and the sign-up link, or the connector's own `remember`; then a day's
 * two chats by the connector's `wake`, with the REAL worker child between them. Hermetic: a temp root per test,
 * removed after; every word is invented.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import type { AppOptions } from "../src/app.js";
import { solveProof } from "../src/demo.js";
import { ScriptedModel } from "../src/model.js";
import { REFRESH_MARKER, tenantDir, workerPool } from "../src/tenants.js";
import type { WorkerPool } from "../src/tenants.js";
import { formFields, pressLink, rpc, tempRoot } from "./helpers.js";
import { Browser, bearer, connect, rig } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const SITE = "https://counterparts.ai";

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
  tmp = tempRoot("young-store");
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

type Call = (name: string, args?: Record<string, unknown>) => Promise<{ text: string; out: Record<string, unknown> }>;
async function tools(browser: Browser): Promise<Call> {
  const c = await connect(r, { browser });
  return async (name, args = {}) => {
    const a = await rpc(`${r.origin}/mcp`, "tools/call", { name, arguments: args }, bearer(c.access));
    const result = a.body["result"] as { content: { text: string }[]; structuredContent: Record<string, unknown> };
    return { text: result.content.map((x) => x.text).join("\n"), out: result.structuredContent };
  };
}

/** A person who signs up with no demo. */
async function signUp(b: Browser, email: string): Promise<void> {
  const page = await (await b.go("/login")).text();
  await b.form("/login", { ...formFields(page, "/login")!, email, tz: "America/Denver" });
  await pressLink(b, /https?:\/\/\S+/.exec(r.mail.sent.at(-1)!.text)![0]);
}

/** Ordinary memories, as a person's plain facts are kept: no salience, no feeling. */
const FACTS = [
  "They run a small bakery with two ovens.",
  "Their daughter Priya is learning the cello.",
  "Their dog Biscuit hates thunder.",
  "They are planning a trip to Lisbon in May.",
  "They repaint the shop sign each spring.",
  "Their brother Anselm restores wooden boats.",
  "They keep bees behind the shed.",
  "They take the early tram on market days.",
  "Their neighbour Odile lends them a ladder.",
  "They collect postcards of lighthouses.",
];
const DAY = 86_400_000;
/** The first seven days, the fourth of them a day off. */
const DAYS = [0, 1, 2, 4, 5, 6];
const listed = (wake: string): number => {
  const lane = wake.split("\n\n").find((p) => p.startsWith("Might be relevant:")) ?? "";
  return FACTS.filter((f) => lane.includes(f)).length;
};

describe("a new person's first week, with no self page: each day's first and second chat list what was kept", () => {
  for (const from of ["demo", "remember"] as const) {
    for (const n of [1, 3, 5, 10]) {
      test(`${String(n)} kept by ${from}`, async () => {
        let day = 0;
        await open({ storeClock: () => Date.now() + day * DAY });
        const b = new Browser(r.origin);
        const facts = FACTS.slice(0, n);
        if (from === "demo") {
          for (const f of facts) await chat(b, f);
          const { link } = await keep(b, "baker@example.com");
          const before = started;
          await pressLink(b, link);
          await until("the briefing", () => started > before && idle() && !existsSync(marker(storeOf(b))));
        } else {
          await signUp(b, "baker@example.com");
          const call = await tools(b);
          const session = (await call("wake")).out["session"];
          await until("the first worker", idle);
          for (const text of facts) assert.equal((await call("remember", { session, text, about: "owner" })).out["stored"], true);
        }
        const table: string[] = [];
        for (day of DAYS) {
          const call = await tools(b);
          const first = listed((await call("wake")).text);
          await until("the day's worker", idle);
          const second = listed((await call("wake")).text);
          await until("the second worker", idle);
          table.push(`day ${String(day)}: ${String(first)} then ${String(second)}`);
        }
        if (process.env["SHOW_TABLE"] === "1") console.log(`${from} ${String(n)} | ${table.join(" | ")}`);
        const all = Math.min(n, 8);
        assert.deepEqual(table, DAYS.map((d) => `day ${String(d)}: ${String(all)} then ${String(all)}`));
      });
    }
  }
});
