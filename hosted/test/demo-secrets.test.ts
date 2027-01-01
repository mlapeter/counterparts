/**
 * THE DEMO'S SECRET FILTER (12-22): the chat, the panel, the steps, the wake and the visitor's store hold a few plain
 * words in a secret's place. Through the real doors with a scripted model, then a search of every file in the data folder.
 * Hermetic: a temp root per test, removed after; every value here is invented or a published test number.
 */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { SECRET_FAMILIES } from "../../src/core/encode/secrets.js";
import { openDb } from "../../src/core/store/db.js";
import { createApp } from "../src/app.js";
import type { App } from "../src/app.js";
import { secretsIn, solveProof, withoutSecrets } from "../src/demo.js";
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
/** The files holding `value`. Four digits also turn up inside random ids (…-7304c1d2…), so a short number counts only when no id character touches it. */
function filesHolding(value: string): string[] {
  const held = /^\d{1,6}$/.test(value) ? new RegExp(`(?<![0-9a-f-])${value}(?![0-9a-f-])`) : null;
  return readdirSync(join(tmp.root, "data"), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name))
    .filter((f) => (held ? held.test(readFileSync(f).toString("latin1")) : readFileSync(f).includes(value)));
}

const remember = (text: string) => () => ({ tool: { name: "remember", input: { text, about: "owner" } } });
const say = (text: string) => () => ({ text });

describe("the demo's secret filter", () => {
  test("the file check: a kept PIN is found, the same digits inside an id are not", () => {
    mkdirSync(join(tmp.root, "data"), { recursive: true });
    writeFileSync(join(tmp.root, "data", "kept.txt"), "Opens the side door with 7304 each summer.");
    writeFileSync(join(tmp.root, "data", "ids.txt"), '{"id":"0b7304c1-7304-4efb-bcdf-080f85727304","at":1797304800000}');
    assert.deepEqual(filesHolding("7304"), [join(tmp.root, "data", "kept.txt")]);
  });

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
      await r.app.close();
      assert.deepEqual(filesHolding(c.value), []);
    });
  }

  // Said once by the visitor, then again without its name: by the reply, the kept words and a look-up.
  for (const c of [
    { name: "a short password", value: "hunter2", said: "My wifi password is hunter2." },
    { name: "a PIN", value: "7304", said: "The PIN for the side door is 7304, ok?" },
    { name: "a passphrase", value: "correct horse battery staple", said: "The passphrase is correct horse battery staple, for the lake house." },
    { name: "a password in a URL", value: "tidepool88", said: "It's at https://sam:tidepool88@cabin.example.test/admin if you need it." },
    { name: "a password, in a message that ends in the word", value: "hunter2", said: "The password is hunter2. That's the lake house router password" },
    { name: "a password after a line of dividers", value: "hunter2", said: "Notes\n\n=====\n\nmy password is hunter2" },
    { name: "a password that answers a question", value: "hunter2", said: "hunter2", asked: "Nice. What's the password?" },
    { name: "a password after \"it's\"", value: "hunter2", said: "it's hunter2", asked: "Nice. What's the password?" },
    { name: "a password sent after its own first half", value: "hunter2", said: "hunter2", first: "my wifi password is" },
  ] as { name: string; value: string; said: string; asked?: string; first?: string }[]) {
    test(`${c.name}, said again without its name`, async () => {
      const r = await rig();
      const v = new Visitor(r);
      if (c.asked !== undefined || c.first !== undefined) {
        r.model.push(say(c.asked ?? "Go on?"));
        assert.equal((await v.say(c.first ?? "We have a new router.")).status, 200);
      }
      r.model.push(remember(`Opens the hall router at the lake house with ${c.value} each summer.`), () => ({ tool: { name: "recall", input: { question: `lake house ${c.value}`, mode: "facts" } } }), say(`Got it, ${c.value}.`));
      const turn = await v.say(c.said);
      assert.equal(turn.status, 200, JSON.stringify(turn.body));
      assert.match(turn.body["reply"] as string, /^Got it, \[(?:password|secret) removed\]\.$/);
      assert.match((turn.body["kept"] as { text: string }[])[0]!.text, /^Opens the hall router at the lake house with \[(?:password|secret) removed\] each summer\.$/);
      // The next conversation's wake carries the kept words.
      r.model.push(say("Hello again."));
      assert.equal((await v.go("/demo/new", { method: "POST", body: {} })).status, 200);
      const db = openDb(join(tmp.root, "data", "demo", "demo.sqlite"));
      try {
        assert.match(db.get<{ wake: string }>("SELECT wake FROM visitors")!.wake, /lake house with \[(?:password|secret) removed\] each summer/);
      } finally {
        db.close();
      }
      const state = await v.go("/demo/state?debug=1");
      assert.ok(!JSON.stringify([turn.body, state.body]).includes(c.value));
      await r.app.close();
      assert.deepEqual(filesHolding(c.value), []);
    });
  }

  test("a stock value or a URL's own username goes only where it is named", () => {
    for (const [said, reply] of [
      ["postgres://postgres:postgres@localhost:5432/app", "Use the postgres service name."],
      ["postgres://ferry:ferry@localhost:5432/app", "The ferry database is up."],
      ["set password: 'test' and the test fails", "Then the test itself is wrong."],
      ["MYSQL_ROOT_PASSWORD: root", "Log in as root first."],
    ] as const) assert.equal(withoutSecrets(reply, secretsIn(said)), reply, said);
  });

  test("a tool call's choices, dates, ids and session stay as sent", async () => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(() => ({ tool: { name: "recall", input: { question: "the ferry", mode: "facts" } } }), () => ({ tool: { name: "remember", input: { text: "They take the early ferry to the lake house.", about: "owner", kind: "fact", occurredOn: "2026-12-20" } } }), say("Noted."));
    const turn = await v.say("My password is facts and the PIN is 2026.");
    assert.equal(turn.status, 200, JSON.stringify(turn.body));
    assert.deepEqual((turn.body["steps"] as { tool: string; ok: boolean }[]).map((s) => [s.tool, s.ok]), [["recall", true], ["remember", true]]);
    const kept = (turn.body["kept"] as { text: string; kind?: string }[])[0]!;
    assert.deepEqual([kept.text, kept.kind], ["They take the early ferry to the lake house.", "fact"]);
  });

  test("several values in one message, each taken whole", () => {
    const two = secretsIn("The passphrase is correct horse battery staple and the gate code is 7304");
    assert.deepEqual([...two.keys()].sort(), ["7304", "correct horse battery staple"]);
    const back = withoutSecrets("So correct horse battery staple, and 7304.", two);
    assert.equal(back, "So [password removed], and [password removed].");
  });

  (KNOWS_NUMBERS ? test : test.skip)("two spaced card numbers side by side, then one of them again", () => {
    const cards = secretsIn(`Cards ${CARD} 5555 5555 5555 4444`);
    assert.equal(withoutSecrets(`You use ${CARD} most.`, cards), "You use [card number removed] most.");
  });

  test("a line of dividers stays whole in the message, the reply and a kept note", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const bar = "\n\n=====\n\n";
    const [said, note, reply] = [`One list${bar}and another`, `They keep two lists${bar}one for the ferry and one for the cabin.`, `First part${bar}second part`];
    r.model.push(remember(note), say(reply));
    const turn = await v.say(said);
    assert.equal(turn.body["reply"], reply);
    assert.equal((turn.body["kept"] as { text: string }[])[0]!.text, note);
    const state = await v.go("/demo/state");
    assert.deepEqual((state.body["lines"] as { text: string }[]).slice(-2).map((l) => l.text), [said, reply]);
  });

  test("only the value itself goes: other numbers, other words and ordinary answers stay", () => {
    const pin = secretsIn("my PIN is 1024");
    const others = "10245, 10.24, 1024-12-01, 1,024 and x1024";
    assert.equal(withoutSecrets(`1024: ${others}`, pin), `[password removed]: ${others}`);
    assert.deepEqual([...secretsIn("the pin is 4821 and the password is hunter2").keys()].sort(), ["4821", "hunter2"]);
    for (const answer of ["later", "why do you ask?", "no thanks", "We had 3 dogs"]) assert.equal(secretsIn(answer, ["What's the password?"]).size, 0, answer);
  });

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
    await r.app.close();
    assert.deepEqual(filesHolding(PASS), []);
  });

  test("taken out before the cut, so no half of one is left; an ordinary line is untouched", () => {
    const long = `${"The ferry was late again and we waited. ".repeat(24)}The password is ${PASS}`;
    assert.ok(!withoutSecrets(long).slice(0, 985).includes(PASS.slice(0, 7)));
    const plain = "We're at 4120 Alder Street until the 14th, room 212, and the bill was $1,284.50.";
    assert.equal(withoutSecrets(plain, secretsIn(plain, [plain])), plain);
  });
});
