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
import { wheelEntry } from "../../src/core/feelings-wheel.js";
import { TUNABLES, strength } from "../../src/core/physics/index.js";
import { SIGN_UP_CLAUDE_CODE, SIGN_UP_FREE, SIGN_UP_NEXT } from "../src/pages.js";
import { DEMO_CURVE_DAYS, DEMO_FRAME, DEMO_KEEP_LOGIN_WORDS, DEMO_KEEP_MS, DEMO_SAVING_LATER, DEMO_SAVING_QUIET, DEMO_STEP_WORDS, solveProof } from "../src/demo.js";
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

/**
 * With `checks`, the crisis check is on: its calls (16 tokens, no tools) are answered from `checks.next` ("no",
 * "unsure", "risk"), every other call from the scripted model.
 */
async function rig(checks?: { next: string }): Promise<Rig> {
  const clock = { at: Date.UTC(2026, 11, 16, 12) };
  const model = new ScriptedModel();
  const served =
    checks === undefined
      ? model
      : ({
          name: "check-aware",
          async create(req: ModelRequest) {
            if (req.maxTokens === 16 && req.tools.length === 0) {
              return { content: [{ type: "text", text: checks.next, citations: null }], stopReason: "end_turn", usage: { input: 50, output: 1, cacheRead: 0, cacheWrite: 0, calls: 1 } };
            }
            return model.create(req);
          },
        } as unknown as ScriptedModel);
  const app = createApp({
    dataRoot: join(tmp.root, "data"),
    publicOrigin: "http://127.0.0.1:1",
    mailer: memoryMailer(),
    embedder: null,
    spawner: () => ({ pid: 4242 }),
    now: () => clock.at,
    storeClock: () => clock.at,
    alerts: { to: "ops@example.test", volume: () => ({ total: 1e12, used: 1 }) },
    demo: { model: served, minSolveMs: 0, safetyModel: checks === undefined ? null : "claude-haiku-5-5" },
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
    // TRY3 review: the turn answers its steps as stored, so a forgotten memory's words are never quoted, live or after a reload.
    assert.deepEqual(stepsOf(three.body), [{ tool: "delete_memory", ok: true, summary: DEMO_STEP_WORDS.forgotOne }]);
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

  test("a call that fails says fixed words, never the engine's; past six calls, no step", async () => {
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

    // Seven recalls: six answered (TRY3: the cap is six), the seventh told no, so six steps.
    const words = ["one", "two", "three", "four", "five", "six", "seven"];
    r.model.push(...words.map((w) => recall(w)), reply("Done looking."));
    const looked = await v.say("Look it all up.");
    assert.deepEqual(stepsOf(looked.body).map((s) => s.summary), words.slice(0, 6).map((w) => `looked for "${w}": 0 found`));
    assert.match(JSON.stringify(r.model.requests.at(-1)!.messages.at(-1)), /No more tool calls this turn/);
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
  const ALLOWED = ["changed", "curve", "eventDate", "feelingPath", "feelings", "id", "kind", "novelty", "saidBy", "salience", "state", "stateBy", "status", "strengthToday", "text", "valence", "weight"];
  type Kept = { id: string; text: string; salience?: number; feelings?: string[]; weight?: number; eventDate?: string; changed?: { was: string } };

  test("salience, feelings with their level, weight, the date it comes back, what it changed; absent when the store has none", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const FIRST = "They are seeing their brother Anselm in Tromso on the 19th.";
    r.model.push(() => ({ tool: { name: "remember", input: { text: FIRST, about: "owner", feelings: ["excited (strong)", "nervous"], eventDate: "2026-12-19" } } }), reply("Tromso!"));
    const one = await v.say("I'm off to see my brother Anselm in Tromso on the 19th, a bit nervous.");
    assert.equal(one.status, 200, JSON.stringify(one.body));
    const k1 = (one.body["kept"] as Kept[])[0]!;
    assert.deepEqual(k1.feelings, ["excited (strong)", "nervous (ordinary)"]);
    assert.equal(k1.eventDate, "2026-12-19");
    assert.ok(typeof k1.salience === "number" && k1.salience >= 0 && k1.salience <= 1);
    assert.ok(typeof k1.weight === "number" && k1.weight >= 0.7 && k1.weight <= 1, "a strong feeling weighs");
    assert.equal(k1.changed, undefined);
    for (const k of one.body["kept"] as Kept[]) for (const key of Object.keys(k)) assert.ok(ALLOWED.includes(key), key);

    // An update: the new one says what it changed; the old stays on the panel, marked replaced by it (TRY3).
    const SECOND = "They are seeing their brother Anselm in Tromso on the 20th, not the 19th.";
    r.model.push(() => ({ tool: { name: "remember", input: { text: SECOND, about: "owner", updates: k1.id } } }), reply("The 20th, noted."));
    const two = await v.say("Actually it's the 20th.");
    const kept2 = two.body["kept"] as (Kept & { state?: string; stateBy?: string })[];
    assert.equal(kept2.length, 2);
    assert.equal(kept2[1]!.text, SECOND);
    assert.deepEqual(kept2[1]!.changed, { was: FIRST });
    assert.equal(kept2[0]!.id, k1.id);
    assert.equal(kept2[0]!.state, "replaced");
    assert.equal(kept2[0]!.stateBy, kept2[1]!.id);
    assert.equal(kept2[1]!.state, undefined);
    assert.deepEqual(stepsOf(two.body), [{ tool: "remember", ok: true, summary: SECOND, replaced: k1.id, settled: "replaced" }], "the step names the memory it replaced");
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
      "accept the warning",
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

describe("TRY2 review: saving is mentioned gently, and not where it shouldn't be", () => {
  const sys = (req: ModelRequest): string => req.system.map((x) => x.text).join("\n");

  test("no loss framing: about their memories, never the counterpart's survival", () => {
    assert.doesNotMatch(DEMO_FRAME, /save you|erased in 14 days|I'm erased|only live in this demo/i);
    assert.match(DEMO_FRAME, /what you've kept about them is erased 14 days after their last message/);
    assert.match(DEMO_FRAME, /at most once in a conversation, and never in a conversation's opening message/);
  });

  test("a later conversation's wake says not to bring saving up unless asked; the first's says nothing", async () => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(reply("Hi."));
    assert.equal((await v.say("hello")).status, 200);
    assert.doesNotMatch(sys(r.model.requests.at(-1)!), /About saving/);
    r.model.push(reply("Hello again."));
    assert.equal((await v.go("/demo/new", {})).status, 200);
    assert.ok(sys(r.model.requests.at(-1)!).includes(DEMO_SAVING_LATER), "the opener's wake");
    r.model.push(reply("Sure."));
    assert.equal((await v.say("and now?")).status, 200);
    assert.ok(sys(r.model.requests.at(-1)!).includes(DEMO_SAVING_LATER));
  });

  for (const word of ["risk", "unsure"]) {
    test(`a turn the crisis check calls ${word}: from the next turn, no word about saving in this conversation`, async () => {
      const checks = { next: "no" };
      const r = await rig(checks);
      const v = new Visitor(r);
      r.model.push(reply("Hi."));
      assert.equal((await v.say("hello")).status, 200);
      assert.doesNotMatch(sys(r.model.requests.at(-1)!), /About saving/);
      assert.equal((await v.go("/demo/state")).body["quiet"], false);

      checks.next = word;
      r.model.push(reply("I'm here with you. Are you safe right now?"));
      const flagged = await v.say("Everything feels too heavy today.");
      assert.equal(flagged.status, 200, JSON.stringify(flagged.body));
      assert.equal(word === "risk" ? flagged.body["help"] !== null : flagged.body["helpSoft"] === true, true);
      // That reply was written beside the check: its call never saw the verdict.
      assert.doesNotMatch(sys(r.model.requests.filter((q) => q.tools.length > 0).at(-1)!), /About saving/);

      checks.next = "no";
      r.model.push(reply("Thank you for telling me."));
      assert.equal((await v.say("A bit better now.")).status, 200);
      const after = sys(r.model.requests.filter((q) => q.tools.length > 0).at(-1)!);
      assert.ok(after.includes(DEMO_SAVING_QUIET));
      assert.ok(!after.includes(DEMO_SAVING_LATER), "one line about saving, the stricter");

      assert.equal((await v.go("/demo/state")).body["quiet"], true, "the state door says so, for the site after a reload");
      // A new conversation: an unsure starts without the flag (its own "later" line instead); a risk carries to the
      // visitor for 24 hours (QUIET1 fix round, `quiet1-save-hold.test.ts` has the release).
      r.model.push(reply("Hello again."));
      const newer = await v.go("/demo/new", {});
      assert.equal(newer.status, 200);
      const carried = word === "risk";
      assert.equal(newer.body["quiet"], carried);
      assert.equal((await v.go("/demo/state")).body["quiet"], carried);
      const fresh = sys(r.model.requests.filter((q) => q.tools.length > 0).at(-1)!);
      assert.equal(fresh.includes(DEMO_SAVING_QUIET), carried);
      assert.equal(fresh.includes(DEMO_SAVING_LATER), !carried);

      // Erased with the visitor.
      assert.equal((await v.go("/demo/erase", {})).body["erased"], true);
      const db = openDb(join(tmp.root, "data", "demo", "demo.sqlite"));
      try {
        assert.equal(db.get<{ n: number }>("SELECT count(*) AS n FROM quiet")?.n, 0);
      } finally {
        db.close();
      }
    });
  }
});

describe("TRY2 review: the panel follows what the engine did", () => {
  test("an update the engine didn't make leaves the earlier memory on the panel", async () => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(remember("They grow quince in the back garden."), reply("Quince!"));
    const one = await v.say("I grow quince.");
    const id = (one.body["kept"] as { id: string }[])[0]!.id;
    // A later conversation, the quince never shown in it: the model names it as the one it updates.
    r.model.push(reply("Hello again."));
    assert.equal((await v.go("/demo/new", {})).status, 200);
    r.model.push(() => ({ tool: { name: "remember", input: { text: "They are thinking of planting a medlar.", about: "owner", updates: id } } }), reply("A medlar!"));
    const two = await v.say("Maybe a medlar too.");
    assert.equal(two.status, 200, JSON.stringify(two.body));
    const kept = two.body["kept"] as { id: string; text: string }[];
    assert.ok(kept.some((k) => k.id === id), "the quince stays");
    assert.ok(kept.some((k) => k.text.includes("medlar")), "the new one was kept and settled nothing, so the guard is what kept the quince");
    for (const st of stepsOf(two.body)) assert.equal(st.replaced, undefined);
  });

  test("a delete undone comes back to the panel", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const TEXT = "They sing in a choir on Thursday evenings.";
    r.model.push(remember(TEXT), reply("A choir!"));
    const id = ((await v.say("I sing in a choir.")).body["kept"] as { id: string }[])[0]!.id;
    r.model.push(() => ({ tool: { name: "recall", input: { ids: [id] } } }), forget(id), reply("Forgotten."));
    const gone = await v.say("Forget the choir.");
    assert.deepEqual(gone.body["kept"], []);
    r.model.push(() => ({ tool: { name: "delete_memory", input: { id, undo: true } } }), reply("It's back."));
    const back = await v.say("Actually, undo that.");
    assert.equal(back.status, 200, JSON.stringify(back.body));
    assert.deepEqual(stepsOf(back.body), [{ tool: "delete_memory", ok: true, summary: `brought back: ${TEXT}` }]);
    assert.deepEqual((back.body["kept"] as { id: string; text: string }[]).map((k) => [k.id, k.text]), [[id, TEXT]]);
  });

  test("a recall question loses the session id and memory ids the model pasted in", async () => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(reply("Hi."));
    assert.equal((await v.say("hello")).status, 200);
    const session = /Session id for this conversation: (\S+)/.exec(r.model.requests.at(-1)!.system.map((x) => x.text).join("\n"))![1]!;
    r.model.push(() => ({ tool: { name: "recall", input: { question: `garden ${session} mem_0123456789ab`, mode: "facts" } } }), reply("Nothing yet."));
    const looked = await v.say("What about my garden?");
    assert.deepEqual(stepsOf(looked.body), [{ tool: "recall", ok: true, summary: 'looked for "garden": 0 found' }]);
  });
});

describe("TRY2 batch 2: the newest memory up close", () => {
  type Card = Record<string, unknown> & { id: string; text: string };

  test("who said it, kind, status, novelty, the feeling's path and valence, strength today, the forgetting chart", async () => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(
      () => ({ tool: { name: "remember", input: { text: "They are going to their first pottery class on Friday.", about: "owner", kind: "fact", status: "planned", saidBy: "owner", feelings: ["nervous", "excited (strong)"] } } }),
      reply("Pottery!"),
    );
    const one = await v.say("My first pottery class is Friday, I'm excited and a bit nervous.");
    assert.equal(one.status, 200, JSON.stringify(one.body));
    const card = (one.body["kept"] as Card[])[0]!;
    assert.equal(card["saidBy"], "you");
    assert.equal(card["kind"], "fact");
    assert.equal(card["status"], "planned");
    assert.equal(card["novelty"], undefined, "not measured (no embedder): absent, never estimated");
    assert.deepEqual(card["feelingPath"], { core: "happy", middle: "eager", word: "excited" }, "the strongest sets the weight");
    assert.deepEqual(card["feelings"], ["nervous (ordinary)", "excited (strong)"]);
    const e = wheelEntry("excited")!;
    assert.deepEqual(card["feelingPath"], { core: e.core, middle: wheelEntry(e.parent!)!.word, word: e.word }, "the wheel's own path");
    assert.ok(typeof card["valence"] === "number" && (card["valence"] as number) > 0 && (card["valence"] as number) <= 1);
    assert.equal(card["weight"], 0.75);
    const curve = card["curve"] as { days: number[]; self: number[]; fact: number[]; smallTalk: number[]; reach: number; todayDay: number };
    assert.deepEqual(curve.days, [...DEMO_CURVE_DAYS]);
    assert.ok(curve.days.length <= 30);
    for (const tick of [0, 1, 7, 30, 365, 1825]) assert.ok(curve.days.includes(tick), `day ${String(tick)} is a point`);
    assert.equal(curve.days.at(-1), 1825);
    for (const line of [curve.self, curve.fact, curve.smallTalk]) {
      assert.equal(line.length, curve.days.length);
      for (let i = 1; i < line.length; i++) assert.ok(line[i]! <= line[i - 1]!, "a forgetting curve never rises");
    }
    assert.equal(curve.reach, TUNABLES.REACH);
    assert.equal(curve.todayDay, 0);
    assert.equal(curve.self[0], card["strengthToday"], "today, on its first day, is the curve's start");
    // The references are the physics' own: a plain fact at q 0.5, small talk at q 0.25.
    const ref = (q: number) => ({ kind: "fact" as const, salience: { novelty: null, relevance: q, emotional: 0, predictive: q, claimed: null }, birthDay: 0, uses: 0, lastUsedDay: 0, consolidated: false, promotedIdentity: false, protected: false, pressure: 0, lastChallengedDay: null });
    assert.deepEqual(curve.fact, curve.days.map((d) => Math.round(strength(ref(0.5), d) * 1000) / 1000));
    assert.deepEqual(curve.smallTalk, curve.days.map((d) => Math.round(strength(ref(0.25), d) * 1000) / 1000));

    // A second: the chart moves to the newest; an inference reads "guess" (sent without about "owner", which the engine
    // reads as the owner's own words); no feeling, no path.
    r.model.push(() => ({ tool: { name: "remember", input: { text: "They seem to like making things with their hands.", saidBy: "inferred" } } }), reply("Hands-on."));
    const two = await v.say("I like making things.");
    const [first, second] = two.body["kept"] as Card[];
    assert.equal(first!["curve"], undefined);
    assert.ok(second!["curve"] !== undefined);
    assert.equal(second!["saidBy"], "guess");
    assert.equal(second!["feelingPath"], undefined);
    assert.equal(second!["valence"], undefined);
    assert.deepEqual((await v.go("/demo/state")).body["kept"], two.body["kept"], "the state door shows the same");

    // A word of their own, off the wheel: its feeling is listed, with no path.
    r.model.push(() => ({ tool: { name: "remember", input: { text: "They miss the sea since moving inland.", about: "owner", feelings: ["longing"] } } }), reply("The sea."));
    const three = await v.say("I miss the sea.");
    const own = (three.body["kept"] as Card[]).at(-1)!;
    assert.equal(wheelEntry("longing"), undefined);
    assert.ok(Array.isArray(own["feelings"]) && (own["feelings"] as string[])[0]!.startsWith("longing"));
    assert.equal(own["feelingPath"], undefined);
    assert.ok(own["curve"] !== undefined, "the newest carries the chart");
    assert.equal((three.body["kept"] as Card[]).filter((k) => k["curve"] !== undefined).length, 1, "and only the newest");
    // Bounded: the whole panel stays small.
    assert.ok(JSON.stringify(two.body["kept"]).length < 4000);
  });
});

describe("the plain sign-up page says what's next (12-16)", () => {
  test("/login shows it; the demo's keep page and a connect-in-progress sign-in keep their own words", async () => {
    const r = await rig();
    const html = async (path: string, cookie?: string): Promise<string> => {
      const res = await fetch(`${r.base}${path}`, { redirect: "manual", headers: cookie === undefined ? {} : { cookie }, signal: AbortSignal.timeout(20_000) });
      assert.equal(res.status, 200, path);
      return res.text();
    };
    const plain = await html("/login");
    assert.ok(plain.includes(SIGN_UP_NEXT));
    assert.ok(plain.includes("connect Counterparts to claude.ai or ChatGPT, with the steps shown next."), "ChatGPT is named, with no beta label (GAUNTLET-R3)");
    assert.doesNotMatch(SIGN_UP_NEXT, /\(beta\)/);
    assert.ok(plain.includes(`${SIGN_UP_CLAUDE_CODE.lead} <a href="https://counterparts.ai/claude-code/#install" rel="noopener">${SIGN_UP_CLAUDE_CODE.link}</a> &rarr;`));
    assert.doesNotMatch(SIGN_UP_NEXT, /Gemini/, "only the doors both the account page and the site's /claude-ai/ list");
    assert.ok((await html("/login?r=site")).includes(SIGN_UP_NEXT), "the site's door is the plain page");

    // The demo's keep page: its own words, none of these.
    const v = new Visitor(r);
    r.model.push(reply("Hi."));
    assert.equal((await v.say("hello")).status, 200);
    assert.equal((await v.go("/demo/keep", {})).status, 200);
    const keep = await html("/login?r=demo&keep=1", v.cookie!);
    assert.ok(DEMO_KEEP_LOGIN_WORDS.includes("memories from the demo come with you") && keep.includes("memories from the demo come with you"), "its own words");
    assert.ok(!keep.includes(SIGN_UP_NEXT) && !keep.includes("Install it instead"));
    // ONB 6a (walk10 #3): only "Free while in beta." of it, under the line.
    assert.ok(keep.includes(`<p class="muted">${SIGN_UP_FREE}</p>`) && SIGN_UP_NEXT.startsWith(SIGN_UP_FREE));
    assert.ok(!plain.includes(`<p class="muted">${SIGN_UP_FREE}</p>`), "the plain page has it once, in SIGN_UP_NEXT");
    assert.ok(!(await html("/login?r=demo&keep=1")).includes(SIGN_UP_NEXT));
    // Mid-connect (an Allow page's sign-in): not the sign-up story.
    assert.ok(!(await html(`/login?next=${encodeURIComponent("/oauth/allow/abc")}`)).includes(SIGN_UP_NEXT));
    assert.ok(!(await html(`/login?r=demo&next=${encodeURIComponent("/oauth/allow/abc")}`)).includes(SIGN_UP_FREE), "nor mid-connect from the demo");
    // Nor under an error (the fresh review): a mistyped address sent from the demo's page gets its notice alone.
    const g = await fetch(`${r.base}/login?r=demo`, { redirect: "manual", signal: AbortSignal.timeout(20_000) });
    const jar = g.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const csrf = /name="csrf" value="([^"]+)"/.exec(await g.text())![1]!;
    const bad = await fetch(`${r.base}/login`, { method: "POST", redirect: "manual", headers: { cookie: jar, origin: "http://127.0.0.1:1", "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ csrf, email: "not-an-address", r: "demo", next: "/account" }).toString(), signal: AbortSignal.timeout(20_000) });
    assert.equal(bad.status, 400);
    const badHtml = await bad.text();
    assert.ok(badHtml.includes("look like an email address"), badHtml.slice(0, 300));
    assert.ok(!badHtml.includes(SIGN_UP_FREE));
  });
});

describe("TRY2: the save button's signal (offer_save)", () => {
  const offerSave = () => ({ tool: { name: "offer_save", input: {} } });
  const toolNames = (req: ModelRequest): string[] => req.tools.map((t) => t.name);
  const lastTurnReq = (r: Rig): ModelRequest => r.model.requests.filter((q) => q.tools.length > 0).at(-1)!;
  const offersRows = (): number => {
    const db = openDb(join(tmp.root, "data", "demo", "demo.sqlite"));
    try {
      return db.get<{ n: number }>("SELECT count(*) AS n FROM offers")?.n ?? -1;
    } finally {
      db.close();
    }
  };

  test("called: offerSave on the answer, no step; once a conversation; never in an opener; erased with the visitor", async () => {
    const r = await rig();
    const v = new Visitor(r);
    assert.match(DEMO_FRAME, /call offer_save/);
    assert.match(DEMO_FRAME, /shows under the chat/);
    assert.match(DEMO_FRAME, /No urgency and no "save me"/);

    r.model.push(reply("Hi."));
    const first = await v.say("hello");
    assert.equal(first.body["offerSave"], undefined, "absent when not called");
    assert.ok(!toolNames(lastTurnReq(r)).includes("offer_save"), "not on their first message");

    r.model.push(offerSave, reply("If you'd like to keep what I've kept, the button under the chat saves it to your own account."));
    const offered = await v.say("How do I keep you?");
    assert.equal(offered.status, 200, JSON.stringify(offered.body));
    assert.equal(offered.body["offerSave"], true);
    assert.deepEqual(offered.body["steps"], [], "no step line: the steps stay memory's own");
    assert.match(JSON.stringify(lastTurnReq(r).messages.at(-1)), /save button now shows under the chat/);

    // A second time in this conversation: not offered, and a call anyway is refused, so no offerSave.
    r.model.push(offerSave, reply("The button's under the chat."));
    const again = await v.say("Where was that button?");
    assert.ok(!toolNames(lastTurnReq(r)).includes("offer_save"));
    assert.equal(again.body["offerSave"], undefined);

    // The opener never has it; the next conversation's first turn does again.
    r.model.push(reply("Hello again."));
    assert.equal((await v.go("/demo/new", {})).status, 200);
    assert.deepEqual(toolNames(r.model.requests.at(-1)!), ["recall"]);
    r.model.push(reply("Sure."));
    assert.equal((await v.say("hi again")).status, 200);
    assert.ok(!toolNames(lastTurnReq(r)).includes("offer_save"), "not on the new conversation's first message");
    r.model.push(reply("Go on."));
    assert.equal((await v.say("one more thing")).status, 200);
    assert.ok(toolNames(lastTurnReq(r)).includes("offer_save"));

    assert.equal(offersRows(), 1);
    assert.equal((await v.go("/demo/erase", {})).body["erased"], true);
    assert.equal(offersRows(), 0);
  });

  test("never beside the help lines: dropped on a turn the check flags, not offered after it", async () => {
    const checks = { next: "risk" };
    const r = await rig(checks);
    const v = new Visitor(r);
    r.model.push(offerSave, reply("I'm here with you. Are you safe right now?"));
    const flagged = await v.say("I can't do this anymore.");
    assert.equal(flagged.status, 200, JSON.stringify(flagged.body));
    assert.ok(flagged.body["help"] !== null);
    assert.equal(flagged.body["offerSave"], undefined, "dropped, whatever the model did");
    assert.equal(offersRows(), 0);

    checks.next = "no";
    r.model.push(reply("Thank you for telling me."));
    assert.equal((await v.say("A little better.")).status, 200);
    assert.ok(!toolNames(lastTurnReq(r)).includes("offer_save"), "a quiet conversation isn't offered the tool");

    // Unsure drops it too.
    const u = new Visitor(r);
    checks.next = "unsure";
    r.model.push(offerSave, reply("That sounds like a lot."));
    const soft = await u.say("Everything is a lot lately.");
    assert.equal(soft.body["helpSoft"], true);
    assert.equal(soft.body["offerSave"], undefined);
  });
});
