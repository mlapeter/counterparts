/**
 * TRY2 H (2026-12-16): the /try/ demo shows what its memory did, and its counterpart knows how saving works.
 * Through the real doors (`/demo/turn`, `/demo/new`, `/demo/state`, `/demo/keep`, `/demo/erase`) with a scripted model.
 *
 *   - H1: every answered tool call is one step, `{tool, ok, summary}`, on the turn's answer and on the state door's
 *     last turn; fixed words for a call that failed; never an id, the session or the engine's own text; nothing
 *     from another visitor; the steps go with the chat text (erase, the 14-day sweep).
 *   - H2: the frame's facts about saving match the keep door and the account page's own steps.
 *
 * Hermetic: a temp root per test, removed after; a stub spawner; every word is invented.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { openDb } from "../../src/core/store/db.js";
import { LINK_MS } from "../src/accounts.js";
import { createApp } from "../src/app.js";
import type { App } from "../src/app.js";
import { DEMO_FRAME, DEMO_KEEP_MS, DEMO_STEP_WORDS, solveProof } from "../src/demo.js";
import type { DemoStep } from "../src/demo.js";
import { memoryMailer } from "../src/egress.js";
import { ScriptedModel } from "../src/model.js";
import type { ModelRequest } from "../src/model.js";
import { listen, tempRoot } from "./helpers.js";

const SITE = "https://counterparts.ai";
const DAY = 24 * 60 * 60 * 1000;

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("try2h");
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

interface Rig {
  app: App;
  base: string;
  model: ScriptedModel;
  clock: { at: number };
}

async function rig(): Promise<Rig> {
  const clock = { at: Date.UTC(2026, 11, 16, 12) };
  const model = new ScriptedModel();
  const app = createApp({
    dataRoot: join(tmp.root, "data"),
    publicOrigin: "http://127.0.0.1:1",
    mailer: memoryMailer(),
    embedder: null,
    spawner: () => ({ pid: 4242 }),
    now: () => clock.at,
    storeClock: () => clock.at,
    alerts: { to: "ops@example.test", volume: () => ({ total: 1e12, used: 1 }) },
    demo: { model, minSolveMs: 0, safetyModel: null },
  });
  closers.push(() => app.close());
  await app.start();
  const { base, close } = await listen(app.server);
  closers.push(close);
  return { app, base, model, clock };
}

class Visitor {
  cookie: string | null = null;
  private readonly r: Rig;
  constructor(r: Rig) {
    this.r = r;
  }

  async go(path: string, body?: Record<string, unknown>): Promise<{ status: number; body: Record<string, unknown> }> {
    const headers: Record<string, string> = { origin: SITE };
    if (this.cookie !== null) headers["cookie"] = this.cookie;
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(`${this.r.base}${path}`, { method: body === undefined ? "GET" : "POST", headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(20_000) });
    const set = res.headers.get("set-cookie");
    if (set !== null) {
      const m = /^(cp_demo)=([^;]*)/.exec(set);
      if (m !== null) this.cookie = m[2] === "" ? null : `${m[1]!}=${m[2]!}`;
    }
    const text = await res.text();
    return { status: res.status, body: text.length === 0 ? {} : (JSON.parse(text) as Record<string, unknown>) };
  }

  async say(text: string): Promise<{ status: number; body: Record<string, unknown> }> {
    if (this.cookie !== null) return this.go("/demo/turn", { text });
    const c = await this.go("/demo/challenge");
    const token = c.body["token"] as string;
    return this.go("/demo/turn", { text, proof: { token, nonce: solveProof(token, c.body["bits"] as number) } });
  }
}

const remember = (text: string) => () => ({ tool: { name: "remember", input: { text, about: "owner" } } });
const recall = (question: string) => () => ({ tool: { name: "recall", input: { question, mode: "facts" } } });
const forget = (id: string) => () => ({ tool: { name: "delete_memory", input: { id } } });
const reply = (text: string) => () => ({ text });
const stepsOf = (b: Record<string, unknown>): DemoStep[] => b["steps"] as DemoStep[];
/** The session the turns ran under, from the wake block the model was shown. */
const sessionOf = (req: ModelRequest): string => /Session id for this conversation: (\S+)/.exec(req.system.map((s) => s.text).join("\n"))?.[1] ?? "none";

describe("TRY2 H1: what the memory did, turn by turn", () => {
  test("one step per tool call, the same on the state door; a turn with no call has none", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const KEEP = "They are learning the bandoneon from their neighbour Quilla.";

    r.model.push(remember(KEEP), reply("The bandoneon! How long have you been at it?"));
    const one = await v.say("My neighbour Quilla is teaching me the bandoneon.");
    assert.equal(one.status, 200, JSON.stringify(one.body));
    assert.deepEqual(stepsOf(one.body), [{ tool: "remember", ok: true, summary: KEEP }]);
    for (const s of stepsOf(one.body)) assert.deepEqual(Object.keys(s).sort(), ["ok", "summary", "tool"]);
    const state1 = await v.go("/demo/state");
    assert.deepEqual(state1.body["steps"], one.body["steps"], "the state door's last turn is the turn's");

    r.model.push(recall("  bandoneon\n lessons  "), reply("Quilla again, then."));
    const two = await v.say("What do you remember about my music?");
    assert.deepEqual(stepsOf(two.body), [{ tool: "recall", ok: true, summary: 'looked for "bandoneon lessons": 1 found' }]);

    const id = (one.body["kept"] as { id: string }[])[0]!.id;
    r.model.push(forget(id), reply("Done, I've forgotten it."));
    const three = await v.say("Please forget the bandoneon.");
    assert.deepEqual(stepsOf(three.body), [{ tool: "delete_memory", ok: true, summary: `forgot: ${KEEP}` }]);
    assert.deepEqual(three.body["kept"], []);

    r.model.push(reply("Sure."));
    const four = await v.say("Thanks.");
    assert.deepEqual(stepsOf(four.body), []);
    assert.deepEqual((await v.go("/demo/state")).body["steps"], []);

    // Never an id or the session in a step, even where the engine's answer carried them.
    const session = sessionOf(r.model.requests.at(-1)!);
    for (const b of [one.body, two.body, three.body]) {
      const said = JSON.stringify(b["steps"]);
      assert.doesNotMatch(said, /mem_/);
      assert.ok(!said.includes(session));
    }
  });

  test("a call that fails says fixed words, never the engine's; past three calls, no step", async () => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(forget("mem_000000000000"), reply("Hmm, nothing to forget."));
    const failed = await v.say("Forget my cat.");
    assert.equal(failed.status, 200, JSON.stringify(failed.body));
    assert.deepEqual(stepsOf(failed.body), [{ tool: "delete_memory", ok: false, summary: DEMO_STEP_WORDS.deleteFailed }]);
    assert.doesNotMatch(JSON.stringify(failed.body["steps"]), /mem_/);

    // A remember with nothing to keep: refused by the engine, said in fixed words.
    r.model.push(() => ({ tool: { name: "remember", input: { about: "owner" } } }), reply("Okay."));
    const empty = await v.say("Remember nothing.");
    assert.deepEqual(stepsOf(empty.body).map((s) => s.ok), [false]);
    assert.ok(([DEMO_STEP_WORDS.rememberFailed, DEMO_STEP_WORDS.rememberNothing] as string[]).includes(stepsOf(empty.body)[0]!.summary));

    // Four recalls: three answered, the fourth told no, so three steps.
    r.model.push(recall("one"), recall("two"), recall("three"), recall("four"), reply("Done looking."));
    const looked = await v.say("Look it all up.");
    assert.deepEqual(stepsOf(looked.body).map((s) => s.summary), ['looked for "one": 0 found', 'looked for "two": 0 found', 'looked for "three": 0 found']);
  });

  test("nothing from another visitor: B's steps, kept and recall count never show A's", async () => {
    const r = await rig();
    const a = new Visitor(r);
    const b = new Visitor(r);
    r.model.push(remember("They keep a zorbulent fern on the windowsill."), reply("A fern!"));
    assert.equal((await a.say("I have a zorbulent fern.")).status, 200);

    r.model.push(recall("zorbulent fern"), reply("I don't know about a fern yet."));
    const bb = await b.say("Do you know my fern?");
    assert.equal(bb.status, 200, JSON.stringify(bb.body));
    assert.deepEqual(stepsOf(bb.body), [{ tool: "recall", ok: true, summary: 'looked for "zorbulent fern": 0 found' }]);
    assert.deepEqual(bb.body["kept"], []);
    const bs = await b.go("/demo/state");
    assert.doesNotMatch(JSON.stringify(bs.body), /windowsill/);
    // A's own state still shows A's last turn, untouched by B's.
    assert.deepEqual((await a.go("/demo/state")).body["steps"], [{ tool: "remember", ok: true, summary: "They keep a zorbulent fern on the windowsill." }]);
  });

  test("a new conversation: the opener's steps, on its answer and the state door; none carried from the last one", async () => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(remember("They are walking the Camino in May."), reply("The Camino!"));
    assert.equal((await v.say("I'm walking the Camino in May.")).status, 200);

    r.model.push(recall("Camino"), reply("Back again. Still set on May?"));
    const fresh = await v.go("/demo/new", {});
    assert.equal(fresh.status, 200, JSON.stringify(fresh.body));
    assert.deepEqual(stepsOf(fresh.body), [{ tool: "recall", ok: true, summary: 'looked for "Camino": 1 found' }]);
    assert.deepEqual((await v.go("/demo/state")).body["steps"], fresh.body["steps"]);

    r.model.push(reply("Hello again."));
    const again = await v.go("/demo/new", {});
    assert.deepEqual(stepsOf(again.body), []);
    assert.deepEqual((await v.go("/demo/state")).body["steps"], []);
  });

  test("the steps go with the chat text: at once on erase, and at 14 days by the sweep", async () => {
    const r = await rig();
    const file = join(tmp.root, "data", "demo", "demo.sqlite");
    const count = (): number => {
      const db = openDb(file);
      try {
        return db.get<{ n: number }>("SELECT count(*) AS n FROM steps")?.n ?? -1;
      } finally {
        db.close();
      }
    };
    const marks = (): number => {
      const db = openDb(file);
      try {
        return db.get<{ n: number }>("SELECT count(*) AS n FROM kept_marks")?.n ?? -1;
      } finally {
        db.close();
      }
    };
    const a = new Visitor(r);
    r.model.push(() => ({ tool: { name: "remember", input: { text: "They play the plimsoll quaver on Sundays.", about: "owner", feelings: ["proud"] } } }), reply("Lovely."));
    const first = await a.say("I play the plimsoll quaver.");
    const oldId = (first.body["kept"] as { id: string }[])[0]!.id;
    r.model.push(() => ({ tool: { name: "remember", input: { text: "They play the plimsoll quaver on Saturdays now.", about: "owner", updates: oldId } } }), reply("Saturdays."));
    const second = await a.say("Saturdays now, actually.");
    assert.match(JSON.stringify(second.body["kept"]), /"changed":\{"was":"They play the plimsoll quaver on Sundays\."\}/);
    r.model.push(recall("plimsoll quaver"), reply("Yes."));
    assert.equal((await a.say("Do you know the plimsoll quaver?")).status, 200);
    assert.equal(count(), 1);
    assert.ok(marks() > 0);
    assert.equal((await a.go("/demo/erase", {})).body["erased"], true);
    assert.equal(count(), 0);
    assert.equal(marks(), 0);
    for (const f of [file, `${file}-wal`]) {
      try {
        assert.ok(!readFileSync(f).includes(Buffer.from("plimsoll")), `${f} holds no erased step words`);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      }
    }

    const b = new Visitor(r);
    r.model.push(recall("tamarind"), reply("Nothing yet."));
    assert.equal((await b.say("Tamarind?")).status, 200);
    assert.equal(count(), 1);
    r.clock.at += DEMO_KEEP_MS + 1;
    await r.app.demo!.sweep();
    assert.equal(count(), 0);
  });
});

describe("TRY2: what the store says about each kept item", () => {
  const ALLOWED = ["changed", "eventDate", "feelings", "id", "salience", "text", "weight"];
  type Kept = { id: string; text: string; salience?: number; feelings?: string[]; weight?: number; eventDate?: string; changed?: { was: string } };

  test("salience, feelings with their level, weight, the date it comes back, what it changed; absent when the store has none", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const FIRST = "They are seeing their brother Anselm in Tromso on the 19th.";
    r.model.push(() => ({ tool: { name: "remember", input: { text: FIRST, about: "owner", feelings: ["excited (strong)", "nervous"], eventDate: "2026-12-19" } } }), reply("Tromso!"));
    const one = await v.say("I'm off to see my brother Anselm in Tromso on the 19th, a bit nervous.");
    assert.equal(one.status, 200, JSON.stringify(one.body));
    const k1 = (one.body["kept"] as Kept[])[0]!;
    assert.deepEqual(k1.feelings, ["excited (strong)", "nervous"]);
    assert.equal(k1.eventDate, "2026-12-19");
    assert.ok(typeof k1.salience === "number" && k1.salience >= 0 && k1.salience <= 1);
    assert.ok(typeof k1.weight === "number" && k1.weight >= 0.7 && k1.weight <= 1, "a strong feeling weighs");
    assert.equal(k1.changed, undefined);
    for (const k of one.body["kept"] as Kept[]) for (const key of Object.keys(k)) assert.ok(ALLOWED.includes(key), key);

    // An update: the new one says what it changed; the old leaves the panel.
    const SECOND = "They are seeing their brother Anselm in Tromso on the 20th, not the 19th.";
    r.model.push(() => ({ tool: { name: "remember", input: { text: SECOND, about: "owner", updates: k1.id } } }), reply("The 20th, noted."));
    const two = await v.say("Actually it's the 20th.");
    const kept2 = two.body["kept"] as Kept[];
    assert.equal(kept2.length, 1);
    assert.equal(kept2[0]!.text, SECOND);
    assert.deepEqual(kept2[0]!.changed, { was: FIRST });
    assert.deepEqual(stepsOf(two.body), [{ tool: "remember", ok: true, summary: SECOND, replaced: k1.id }], "the step names the memory it replaced");
    assert.deepEqual((await v.go("/demo/state")).body["kept"], two.body["kept"], "the state door shows the same");

    // A plain one: no feelings, no date.
    r.model.push(remember("They drink their coffee black."), reply("Black coffee."));
    const three = await v.say("I take my coffee black.");
    const plain = (three.body["kept"] as Kept[]).find((k) => k.text.includes("coffee"))!;
    assert.equal(plain.feelings, undefined);
    assert.equal(plain.eventDate, undefined);
    assert.equal(typeof plain.salience, "number");

    // The earlier memory forgotten (shown first by its id, as the engine asks): its words leave the update's `changed`.
    r.model.push(() => ({ tool: { name: "recall", input: { ids: [k1.id] } } }), forget(k1.id), reply("Forgotten."));
    const four = await v.say("Forget the old date.");
    assert.equal(four.status, 200, JSON.stringify(four.body));
    assert.deepEqual(stepsOf(four.body).map((x) => [x.tool, x.ok]), [["recall", true], ["delete_memory", true]]);
    const upd = (four.body["kept"] as Kept[]).find((k) => k.text === SECOND)!;
    assert.equal(upd.changed, undefined);
    assert.ok(!JSON.stringify(four.body["kept"]).includes("on the 19th."));
  });

  test("only this visitor's own store: another visitor's memory never shows in a kept item", async () => {
    const r = await rig();
    const a = new Visitor(r);
    const b = new Visitor(r);
    r.model.push(remember("They keep bees called the Vantablack Swarm."), reply("Bees!"));
    const ak = (await a.say("I keep bees.")).body["kept"] as Kept[];
    const aId = ak[0]!.id;
    // B's model names A's memory as the one it updates: B's own store has no such memory, so nothing of A's comes.
    r.model.push(() => ({ tool: { name: "remember", input: { text: "They are thinking of keeping bees.", about: "owner", updates: aId } } }), reply("Bees, maybe."));
    const bb = await b.say("I might keep bees.");
    assert.equal(bb.status, 200, JSON.stringify(bb.body));
    const said = JSON.stringify(bb.body) + JSON.stringify((await b.go("/demo/state")).body);
    assert.doesNotMatch(said, /Vantablack/);
    for (const k of bb.body["kept"] as Kept[]) assert.equal(k.changed, undefined);
    for (const st of stepsOf(bb.body)) assert.equal(st.replaced, undefined, "no replacement the engine didn't make");

    // A duplicate keep says so in fixed words.
    r.model.push(remember("They keep bees called the Vantablack Swarm."), reply("You told me."));
    const dup = await a.say("I keep bees, did I say?");
    assert.deepEqual(stepsOf(dup.body), [{ tool: "remember", ok: false, summary: DEMO_STEP_WORDS.rememberDuplicate }]);
  });
});

describe("TRY2 H2: the frame's facts about saving are the real ones", () => {
  test("the keep door's page, the 14 days, the link's 15 minutes, the button the site shows", async () => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(reply("Hi."));
    assert.equal((await v.say("hello")).status, 200);
    const keep = await v.go("/demo/keep", {});
    assert.equal(keep.status, 200, JSON.stringify(keep.body));
    assert.equal(new URL(keep.body["url"] as string).pathname + new URL(keep.body["url"] as string).search, "/login?r=demo&keep=1");
    // The frame sends them to the page's button (which calls the keep door), never to a typed address.
    assert.match(DEMO_FRAME, /"Save this counterpart and make it your own" button/);
    assert.ok(!DEMO_FRAME.includes("keep=1"));
    assert.equal(DEMO_KEEP_MS, 14 * DAY);
    assert.match(DEMO_FRAME, /erased 14 days after their last message/);
    assert.match(DEMO_FRAME, new RegExp(`works once, for ${String(LINK_MS / 60_000)} minutes`));
    assert.match(DEMO_FRAME, /one email address, no password/);
    // The frame is sent to the model: it holds the facts.
    assert.match(r.model.requests[0]!.system.map((s) => s.text).join("\n"), /Save this counterpart and make it your own/);
  });

  test("the connect steps it tells are the account page's own", () => {
    const pages = readFileSync(join(import.meta.dirname, "..", "src", "pages.ts"), "utf8").replace(/&gt;/g, ">").replace(/&rsquo;/g, "'");
    const both = [
      "claude.ai/plugins",
      "Add custom connector",
      "Permissions",
      "Always allow",
      "Needs approval",
      "Delete a memory",
      "Settings > Your Claude",
      "Instructions",
      "chatgpt.com/plugins",
      "Add custom MCP server",
      "OAuth",
      "Create as a plugin",
      "Settings > Personalization",
      "Custom instructions",
    ];
    for (const phrase of both) {
      assert.ok(DEMO_FRAME.includes(phrase), `the frame says "${phrase}"`);
      assert.ok(pages.includes(phrase), `the account page says "${phrase}"`);
    }
    // The connector's address is the app's /mcp door (the site's CONNECTOR_URL).
    assert.match(DEMO_FRAME, /app\.counterparts\.ai\/mcp/);
    assert.match(pages, /\$\{publicOrigin\}\/mcp|\/mcp`/);
  });
});
