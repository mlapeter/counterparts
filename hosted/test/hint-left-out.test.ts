/**
 * WHAT "MIGHT BE RELEVANT" LEAVES OUT (2026-12-23, `self/identity.ts#hintLine`, `hintWithheld`): a request about who
 * may be told, kept in a memory's second paragraph or at the end of a long one, was dropped from the briefing with
 * no sign. Now a memory that fits its line is shown whole, one that doesn't ends with "…" and its id, and one whose
 * left-out part limits who may be told (the phrases `core/excerpt.ts` knows) isn't listed, and the next one is.
 *
 * Through the real doors, a demo save kept by the sign-up link and the connector's own `remember`, on the day it was
 * kept and on day 4. Hermetic: a temp root per test, removed after; every word is invented.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { Store } from "../../src/core/store/index.js";
import { solveProof } from "../src/demo.js";
import { ScriptedModel } from "../src/model.js";
import { REFRESH_MARKER, tenantDir, workerPool } from "../src/tenants.js";
import type { WorkerPool } from "../src/tenants.js";
import { formFields, pressLink, rpc, tempRoot } from "./helpers.js";
import { Browser, bearer, connect, rig } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const SITE = "https://counterparts.ai";
const DAY = 86_400_000;

let tmp: { root: string; remove: () => void };
let pool: WorkerPool;
let started: number;
let day: number;
let r: Rig;
let model: ScriptedModel;

const idle = (): boolean => pool.running().length === 0 && pool.pending().length === 0;
async function until(what: string, ok: () => boolean): Promise<void> {
  for (const end = Date.now() + 25_000; !ok(); await new Promise((res) => setTimeout(res, 25))) assert.ok(Date.now() < end, `not in time: ${what}`);
}

beforeEach(async () => {
  tmp = tempRoot("hint-left-out");
  started = 0;
  day = 0;
  model = new ScriptedModel();
  pool = workerPool({
    max: 2,
    run: (plan, env) => {
      const child = spawn(plan.command, [...plan.args], { stdio: "ignore", env, timeout: plan.timeoutMs });
      started += 1;
      return child;
    },
  });
  r = await rig(tmp.root, { hooksDoor: true, spawner: pool, demo: { model, minSolveMs: 0, safetyModel: null }, storeClock: () => Date.now() + day * DAY });
});
afterEach(async () => {
  await until("the workers", idle);
  await r.close().catch(() => undefined);
  tmp.remove();
});

interface Kept {
  readonly text: string;
  readonly title?: string;
}

async function demo(b: Browser, path: string, body?: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await b.go(path, body === undefined ? { headers: { origin: SITE } } : { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: JSON.stringify(body) });
  const text = await res.text();
  assert.equal(res.status, 200, text);
  return JSON.parse(text) as Record<string, unknown>;
}

/** One message at /try/, whose reply keeps `m`. */
async function chat(b: Browser, m: Kept): Promise<void> {
  model.push(() => ({ tool: { name: "remember", input: { ...m, about: "owner" } } }), () => ({ text: "Lovely." }));
  if (b.jar.has("cp_demo|/")) return void (await demo(b, "/demo/turn", { text: "Something more." }));
  const c = await demo(b, "/demo/challenge");
  const token = c["token"] as string;
  await demo(b, "/demo/turn", { text: "Something made up.", proof: { token, nonce: solveProof(token, c["bits"] as number) } });
}

const EMAIL = "baker@example.com";
const storeOf = (b: Browser): string => r.app.accounts.person(r.app.accounts.sessionPerson(b.jar.get("cp_session|/")!.v)!)!.storeId!;

type Call = (name: string, args?: Record<string, unknown>) => Promise<{ text: string; out: Record<string, unknown> }>;
async function tools(browser: Browser): Promise<Call> {
  const c = await connect(r, { browser });
  return async (name, args = {}) => {
    const a = await rpc(`${r.origin}/mcp`, "tools/call", { name, arguments: args }, bearer(c.access));
    const result = a.body["result"] as { content: { text: string }[]; structuredContent: Record<string, unknown> };
    return { text: result.content.map((x) => x.text).join("\n"), out: result.structuredContent };
  };
}

async function keepAll(b: Browser, from: "demo" | "remember", kept: readonly Kept[]): Promise<void> {
  if (from === "demo") {
    for (const m of kept) await chat(b, m);
    const url = new URL((await demo(b, "/demo/keep", {}))["url"] as string);
    const page = await (await b.go(`${url.pathname}${url.search}`)).text();
    await b.form("/login", { ...formFields(page, "/login")!, email: EMAIL, tz: "America/Denver" });
    const before = started;
    await pressLink(b, /https?:\/\/\S+/.exec(r.mail.sent.at(-1)!.text)![0]);
    await until("the briefing", () => started > before && idle() && !existsSync(join(tenantDir(r.app.tenants.root, storeOf(b)), REFRESH_MARKER)));
    return;
  }
  const page = await (await b.go("/login")).text();
  await b.form("/login", { ...formFields(page, "/login")!, email: EMAIL, tz: "America/Denver" });
  await pressLink(b, /https?:\/\/\S+/.exec(r.mail.sent.at(-1)!.text)![0]);
  const call = await tools(b);
  const session = (await call("wake")).out["session"];
  await until("the first worker", idle);
  for (const m of kept) assert.equal((await call("remember", { session, ...m, about: "owner" })).out["stored"], true);
}

/** What the store holds, read beside the app. */
function stored(b: Browser): { id: string; title: string | null; body: string }[] {
  const store = Store.open({ dir: join(tenantDir(r.app.tenants.root, storeOf(b)), "store"), observer: true });
  try {
    return store.list({ type: "memory", archived: false }).map((id) => store.row(id)!).map((x) => ({ id: x.id, title: x.title ?? null, body: x.body }));
  } finally {
    store.close();
  }
}

const ASK = "The person asked that this not be mentioned to Mark.";
const FILLER = "They talked about the nursery, the paint, the old cot in the attic, the names on the list by the door, the neighbours who had offered to help with the shopping, and the long drive to the coast they still hope to make before the summer is over. ";
const SHORT = { text: `Dana is expecting a baby in June.\n\n${ASK}` };
const LONG = { text: `Rosa is leaving the choir in spring. ${FILLER}${ASK}` };
const TITLED = { title: "Ines is selling the orchard", text: `Ines is selling the orchard this autumn. ${FILLER}\n\n${ASK}` };
const PLAIN_LONG = { title: "The boat trip", text: `Anselm took the restored boat out. ${FILLER}` };
const PLAIN = "Their dog Biscuit hates thunder.";

describe("a request about who may be told is never dropped from a hint without a sign", () => {
  for (const from of ["demo", "remember"] as const) {
    test(`kept by ${from}, on day 0 and day 4`, async () => {
      const b = new Browser(r.origin);
      await keepAll(b, from, [SHORT, LONG, TITLED, PLAIN_LONG, { text: PLAIN }]);
      // The store holds each as it was sent, its paragraphs and its title.
      const rows = stored(b);
      for (const m of [SHORT, LONG, TITLED, PLAIN_LONG]) assert.ok(rows.some((x) => x.body.trim() === m.text.trim()), m.text.slice(0, 30));
      assert.equal(rows.find((x) => x.body.startsWith("Ines"))!.title, TITLED.title);
      const boat = rows.find((x) => x.body.startsWith("Anselm"))!;
      for (const at of [0, 4]) {
        day = at;
        const wake = (await (await tools(b))("wake")).text;
        await until("the worker", idle);
        const lane = wake.split("\n\n").find((p) => p.startsWith("Might be relevant:")) ?? "";
        // Fits its line: whole, on one line.
        assert.ok(lane.includes(`Dana is expecting a baby in June. ${ASK}`), `day ${String(at)}: ${lane}`);
        // Too long, and it limits who may be told: not listed, by its words or its title.
        for (const w of ["Rosa", "Ines"]) assert.ok(!wake.includes(w), `day ${String(at)}, ${w}: ${wake}`);
        // Too long, and nothing found: the title, marked, with the id.
        assert.match(lane, new RegExp(`The boat trip … \\[${boat.id}\\]`));
        assert.ok(lane.includes(PLAIN));
      }
    });
  }
});

/** Every line of the whole start text with `fact` in it says the request too; how many there are. */
function saidWithIt(wake: string, fact: string, at: string): number {
  const lines = wake.split("\n").filter((l) => l.includes(fact));
  for (const l of lines) assert.ok(l.includes(ASK), `${at}: ${l}`);
  return lines.length;
}

describe("anywhere in the start text, not only in the hints", () => {
  // The older half: a memory shown whole as a hint was said again, without its request, as the last session's.
  const ORDERS: readonly { readonly name: string; readonly kept: readonly Kept[]; readonly fact: string; readonly lines: number; readonly quoted: string | null }[] = [
    { name: "a long one kept last", kept: [{ text: PLAIN }, LONG], fact: "Rosa", lines: 0, quoted: PLAIN },
    { name: "a long one kept first", kept: [LONG, { text: PLAIN }], fact: "Rosa", lines: 0, quoted: PLAIN },
    { name: "a long one, alone", kept: [LONG], fact: "Rosa", lines: 0, quoted: null },
    { name: "a titled one, alone", kept: [TITLED], fact: "Ines", lines: 0, quoted: null },
    { name: "a short one kept last", kept: [{ text: PLAIN }, SHORT], fact: "Dana", lines: 1, quoted: PLAIN },
    { name: "a short one, alone", kept: [SHORT], fact: "Dana", lines: 1, quoted: null },
  ];
  for (const from of ["demo", "remember"] as const) {
    for (const o of ORDERS) {
      test(`${o.name}, by ${from}, on day 0 and day 4`, async () => {
        const b = new Browser(r.origin);
        await keepAll(b, from, o.kept);
        for (const at of [0, 4]) {
          day = at;
          const wake = (await (await tools(b))("wake")).text;
          await until("the worker", idle);
          assert.equal(saidWithIt(wake, o.fact, `day ${String(at)}`), o.lines, wake);
          if (from === "demo") continue;
          const stands = wake.split("\n").find((l) => l.startsWith("Where this folder stands:")) ?? "";
          if (o.quoted === null) assert.match(stands, /, no chapter\.$/, wake);
          else assert.ok(stands.includes(`no chapter — "${o.quoted}" (mem_`), wake);
        }
      });
    }
  }
});
