/**
 * NO SECRET IN THE DEMO'S OWN ROWS (12-22): a visitor who pastes a password, key or card number into /try/ still sees a
 * sensible chat, and the value is in none of `demo/`'s files, on no answer and no reload. Through the real doors with a
 * scripted model. Hermetic: a temp root per test, removed after; every value here is invented or a published test number.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { SECRET_FAMILIES } from "../../src/core/encode/secrets.js";
import { createApp } from "../src/app.js";
import type { App } from "../src/app.js";
import { solveProof, withoutSecrets } from "../src/demo.js";
import { memoryMailer } from "../src/egress.js";
import { ScriptedModel } from "../src/model.js";
import { listen, tempRoot } from "./helpers.js";

const SITE = "https://counterparts.ai";
/** The engine this branch carries may not know card and Social Security numbers yet: their tests start when it does. */
const KNOWS_NUMBERS = SECRET_FAMILIES.some((f) => (f.family as string) === "card-number");
const PASS = ["Quibble", "Marmot", "77x"].join("-");
const KEY = ["sk", "ant", "api03", "Zq7Rk2Vw9Lp4Xc8Nb3Mt6Hy1Jd5Gf0"].join("-");
const CARD = "4242 4242 4242 4242";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("demo-secrets");
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c();
  tmp.remove();
});

interface Rig {
  app: App;
  base: string;
  model: ScriptedModel;
}

async function rig(): Promise<Rig> {
  const model = new ScriptedModel();
  const at = Date.UTC(2026, 11, 22, 12);
  const app = createApp({
    dataRoot: join(tmp.root, "data"),
    publicOrigin: "http://127.0.0.1:1",
    mailer: memoryMailer(),
    embedder: null,
    spawner: () => ({ pid: 4242 }),
    now: () => at,
    storeClock: () => at,
    alerts: { to: "ops@example.test", volume: () => ({ total: 1e12, used: 1 }) },
    demo: { model, minSolveMs: 0, safetyModel: null },
  });
  closers.push(() => app.close());
  await app.start();
  const { base, close } = await listen(app.server);
  closers.push(close);
  return { app, base, model };
}

/** A browser on the site: keeps the demo cookie, sends the site's Origin. */
class Visitor {
  cookie: string | null = null;
  private readonly r: Rig;
  private readonly origin: string;
  constructor(r: Rig, origin: string = SITE) {
    this.r = r;
    this.origin = origin;
  }

  async go(path: string, init: { method?: string; body?: Record<string, unknown>; origin?: string | null } = {}): Promise<{ status: number; body: Record<string, unknown>; headers: Headers }> {
    const headers: Record<string, string> = {};
    const origin = init.origin === undefined ? this.origin : init.origin;
    if (origin !== null) headers["origin"] = origin;
    if (this.cookie !== null) headers["cookie"] = this.cookie;
    if (init.body !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(`${this.r.base}${path}`, { method: init.method ?? "GET", headers, ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }), signal: AbortSignal.timeout(20_000) });
    const set = res.headers.get("set-cookie");
    if (set !== null) {
      const m = /^(cp_demo)=([^;]*)/.exec(set);
      if (m !== null) this.cookie = m[2] === "" ? null : `${m[1]!}=${m[2]!}`;
    }
    const text = await res.text();
    return { status: res.status, body: text.length === 0 ? {} : (JSON.parse(text) as Record<string, unknown>), headers: res.headers };
  }

  async proof(): Promise<{ token: string; nonce: string }> {
    const c = await this.go("/demo/challenge");
    const token = c.body["token"] as string;
    return { token, nonce: solveProof(token, c.body["bits"] as number) };
  }

  async say(text: string, withProof = this.cookie === null): Promise<{ status: number; body: Record<string, unknown>; headers: Headers }> {
    return this.go("/demo/turn", { method: "POST", body: { text, ...(withProof ? { proof: await this.proof() } : {}) } });
  }
}

/** Is `value` in any file under the data root (the demo's rows, its WAL, the visitor's store, the control database)? */
function filesHolding(value: string): string[] {
  return readdirSync(join(tmp.root, "data"), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name))
    .filter((f) => readFileSync(f).includes(value));
}

const remember = (text: string) => () => ({ tool: { name: "remember", input: { text, about: "owner" } } });
const say = (text: string) => () => ({ text });

describe("no secret in the demo's own rows", () => {
  for (const c of [
    { name: "a password, said again by the reply and the kept words without its name", value: PASS, said: `The router password is ${PASS}, please keep it.`, keeps: `Their router is in the hall cupboard and opens with ${PASS} at the lake house.`, reply: `Got it: ${PASS} for the router.`, mark: "[password removed]", skip: false },
    { name: "a provider key", value: KEY, said: `Here is my key ${KEY} for the garden sensor script.`, keeps: `They run a garden sensor script with ${KEY} on a small board.`, reply: `I have ${KEY} noted for the sensor.`, mark: "[secret removed]", skip: false },
    { name: "a card number", value: CARD, said: `My card is ${CARD}, it's for the ferry tickets.`, keeps: `They pay for the ferry tickets with the card ${CARD} every summer.`, reply: `The card ${CARD}, for the ferry.`, mark: "[card number removed]", skip: !KNOWS_NUMBERS },
  ]) {
    (c.skip ? test.skip : test)(c.name, async () => {
      const r = await rig();
      const v = new Visitor(r);
      r.model.push(remember(c.keeps), say(c.reply));
      const first = await v.say(c.said);
      assert.equal(first.status, 200, JSON.stringify(first.body));
      assert.ok(JSON.stringify(r.model.requests[0]!.messages).includes(c.value), "the model reads the message as it was sent");
      assert.ok(!JSON.stringify(first.body).includes(c.value), JSON.stringify(first.body));
      assert.equal(first.body["reply"], c.reply.replace(c.value, c.mark));
      const kept = first.body["kept"] as { text: string }[];
      assert.deepEqual(kept.map((k) => k.text), [c.keeps.replace(c.value, c.mark)]);
      assert.equal((first.body["steps"] as { summary: string }[])[0]!.summary, c.keeps.replace(c.value, c.mark));

      // A look-up that names it, and the next turn's history.
      r.model.push(() => ({ tool: { name: "recall", input: { question: `where is ${c.value} used`, mode: "facts" } } }), say("Still there."));
      const second = await v.say(`${c.name.includes("password") ? "The password is " : "Is this one saved? "}${c.value}`);
      assert.equal(second.status, 200, JSON.stringify(second.body));
      const history = r.model.requests.at(-1)!.messages.slice(0, 2);
      assert.ok(!JSON.stringify(history).includes(c.value), "an earlier line is read back without it");

      const state = await v.go("/demo/state?debug=1");
      assert.ok(!JSON.stringify(state.body).includes(c.value), JSON.stringify(state.body));
      const lines = (state.body["lines"] as { role: string; text: string }[]).filter((l) => l.role === "user");
      assert.equal(lines[0]!.text, c.said.replace(c.value, c.mark), "a reload shows the same chat, with a few words in its place");
      const demoFiles = filesHolding(c.value).filter((f) => f.startsWith(join(tmp.root, "data", "demo")));
      assert.deepEqual(demoFiles, []);
    });
  }

  test("a turn that fails after a memory was kept leaves none of it either", async () => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(remember(`Their router is in the hall cupboard and opens with ${PASS} at the lake house.`), () => {
      throw new Error("the model call failed");
    });
    const res = await v.say(`The router password is ${PASS}, please keep it.`);
    assert.equal(res.status, 500);
    const state = await v.go("/demo/state");
    assert.equal((state.body["kept"] as unknown[]).length, 1);
    assert.ok(!JSON.stringify(state.body).includes(PASS));
    assert.deepEqual(filesHolding(PASS).filter((f) => f.startsWith(join(tmp.root, "data", "demo"))), []);
  });

  test("taken out before the cut, so no half of one is left; an ordinary line is untouched", () => {
    const long = `${"The ferry was late again and we waited. ".repeat(24)}The password is ${PASS}`;
    assert.ok(!withoutSecrets(long).slice(0, 985).includes(PASS.slice(0, 7)));
    const plain = "We're at 4120 Alder Street until the 14th, room 212, and the bill was $1,284.50.";
    assert.equal(withoutSecrets(plain, plain), plain);
  });
});
