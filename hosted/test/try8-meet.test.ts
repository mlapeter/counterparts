/**
 * TRY8 (2026-12-17, ROADMAP's prod walk of TRY7): the /try/ demo's first meeting and starter notes, through the real
 * doors (`/demo/challenge`, `/demo/turn`, `/demo/state`) with a scripted model. No network, no key.
 *
 *   1. The name as the name: "Their name is Sam." is kept as "They like to be called Sam." (core, `meetName`).
 *   2. One answer, one memory: the week kept with remember (feelings and all), then sent to meet in the same words,
 *      is one memory, one keep in the panel, and the meeting's week answer (core, `sameAnswerKept`).
 *   3. One introduction: the script's step 1 in the demo is the choice only, never a second introduction.
 *   4. The starter notes named in the frame by title, from `toldSet("demo")`, the same bytes on every call.
 *
 * Hermetic: a temp root per test, removed after; a stub spawner; every word is invented.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { toolDefinitions } from "../../src/adapters/mcp/tools.js";
import { answerIds, firstStep, offerLine } from "../../src/core/onboarding.js";
import { TOLD_TITLE_PREFIX, toldSet } from "../../src/core/told.js";
import { createApp } from "../src/app.js";
import type { App } from "../src/app.js";
import { DEMO_FIRST_LINE, DEMO_FRAME, DEMO_MEET_FIRST_STEP, DEMO_MEET_FIRST_STEP_OPENED, DEMO_MEET_OFFER_OPENED, DEMO_MEET_WEEK_ASKED, DEMO_OFFER_SAVE_TOOL, MEET_OFFER_INTRO, MEET_WEEK_LINE, DEMO_TOLD_LINE, DEMO_TOOLS, solveProof } from "../src/demo.js";
import { memoryMailer } from "../src/egress.js";
import { ScriptedModel } from "../src/model.js";
import type { ModelRequest } from "../src/model.js";
import { engineTools } from "../src/turn.js";
import { freePort, tempRoot } from "./helpers.js";

const SITE = "https://counterparts.ai";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("try8");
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

/** `firstLineSince`: these visitors came before the fixed first line (TRY-FIRST) unless a test says otherwise. */
async function rig(firstLineSince = Number.POSITIVE_INFINITY): Promise<{ app: App; origin: string; model: ScriptedModel }> {
  const port = await freePort();
  const origin = `http://127.0.0.1:${String(port)}`;
  const model = new ScriptedModel();
  const app = createApp({
    dataRoot: join(tmp.root, "data"),
    publicOrigin: origin,
    mailer: memoryMailer(),
    embedder: null,
    spawner: () => ({ pid: 4242 }),
    alerts: { to: "ops@example.test", volume: () => ({ total: 1e12, used: 1 }) },
    demo: { model, minSolveMs: 0, safetyModel: null, firstLineSince },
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
  return { app, origin, model };
}

/** One visitor's browser on the site's page: `/demo/*` with the site's Origin, one cookie jar. */
class Browser {
  private readonly jar = new Map<string, string>();
  private readonly base: string;
  constructor(base: string) {
    this.base = base;
  }
  async demo(path: string, body?: Record<string, unknown>): Promise<{ status: number; body: Record<string, unknown> }> {
    const headers = new Headers(body === undefined ? { origin: SITE } : { origin: SITE, "content-type": "application/json" });
    if (this.jar.size > 0) headers.set("cookie", [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "));
    const res = await fetch(new URL(path, this.base), { method: body === undefined ? "GET" : "POST", headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }), redirect: "manual", signal: AbortSignal.timeout(20_000) });
    for (const raw of res.headers.getSetCookie()) {
      const [kv] = raw.split(";");
      const i = kv!.indexOf("=");
      this.jar.set(kv!.slice(0, i).trim(), kv!.slice(i + 1));
    }
    const text = await res.text();
    return { status: res.status, body: text.length === 0 ? {} : (JSON.parse(text) as Record<string, unknown>) };
  }
  async say(text: string): Promise<{ status: number; body: Record<string, unknown> }> {
    if (this.jar.has("cp_demo")) return this.demo("/demo/turn", { text });
    const c = await this.demo("/demo/challenge");
    const token = c.body["token"] as string;
    return this.demo("/demo/turn", { text, proof: { token, nonce: solveProof(token, c.body["bits"] as number) } });
  }
}

interface Kept {
  id: string;
  text: string;
}
interface Step {
  tool: string;
  ok: boolean;
  summary: string;
}

/** The text of the last tool result the model was handed. */
const lastResult = (req: ModelRequest): string => String((req.messages.at(-1)!.content as { content?: unknown }[])[0]!.content);

function demoStore(app: App): string {
  const p = app.accounts.peopleOfKind("demo")[0]!;
  return app.accounts.person(p.personId)!.storeId!;
}

describe("TRY8: the demo's first meeting", () => {
  test("one introduction; the name as the name; the week kept once, with its feelings, as the meeting's answer", async () => {
    const r = await rig();
    const b = new Browser(r.origin);
    // Turn 1: the wake's offer is the introduction.
    r.model.push(() => ({ text: "Hi, I'm your counterpart here. Want to take about five minutes to get to know each other?" }));
    assert.equal((await b.say("Hi.")).status, 200);

    // Turn 2: they say yes; the script's step 1 is the choice only, never a second introduction.
    let script = "";
    r.model.push(
      () => ({ tool: { name: "meet", input: {} } }),
      (req) => {
        script = lastResult(req);
        return { text: "What should I call you?" };
      },
    );
    assert.equal((await b.say("Sure, now is good.")).status, 200);
    assert.match(script, /COUNTERPARTS: THE FIRST MEETING/);
    assert.ok(script.includes(DEMO_MEET_FIRST_STEP), "the demo's step 1");
    assert.ok(!script.includes(firstStep(true)[0]!) && !script.includes(firstStep(true)[1]!.trim()), "no scripted introduction");
    assert.doesNotMatch(script, /Introduce yourself in one warm line|Hi, I have Counterparts now/);
    // The routing stays: later and skipped still go to meet.
    assert.match(script, /Later → meet \{step: "later"\}/);
    assert.match(script, /meet \{step: "skipped"\}/);
    assert.match(script, /One memory per answer/);

    // Turn 3: the name, sent as a sentence.
    r.model.push(() => ({ tool: { name: "meet", input: { step: "name", answer: "Their name is Sam." } } }), () => ({ text: "Sam it is. What's been the highlight of your week?" }));
    const name = await b.say("I'm Sam.");
    assert.equal(name.status, 200, JSON.stringify(name.body));
    const named = name.body["kept"] as Kept[];
    assert.equal(named.length, 1);
    assert.equal(named[0]!.text, "They like to be called Sam. (from onboarding)");

    // Turn 4: the week, kept with remember (feelings), then sent to meet in the same words: one memory.
    const words = "They adopted a rescue cat called Miso this week and they're over the moon about it.";
    let meetSaid = "";
    r.model.push(
      () => ({ tool: { name: "remember", input: { text: words, about: "owner", feelings: ["owner: delighted (strong)"], salience: 0.6 } } }),
      () => ({ tool: { name: "meet", input: { step: "week", answer: words } } }),
      (req) => {
        meetSaid = lastResult(req);
        return { text: "Miso! What are you working on these days?" };
      },
    );
    const week = await b.say("I adopted a rescue cat called Miso!");
    assert.equal(week.status, 200, JSON.stringify(week.body));
    const kept = week.body["kept"] as Kept[];
    assert.equal(kept.length, 2, `one memory for the week: ${JSON.stringify(kept)}`);
    const miso = kept.find((k) => /Miso/.test(k.text))!;
    assert.ok(!miso.text.includes("(from onboarding)"), "the one kept is remember's");
    assert.match(meetSaid, /^Nothing new stored:/);
    assert.deepEqual(
      (week.body["steps"] as Step[]).map((s) => [s.tool, s.ok]),
      [["remember", true]],
      "one keep shown, no failure for the meet call",
    );
    const got = await r.app.tenants.withTenant(demoStore(r.app), {}, (t, server) =>
      t.serial(async () => {
        const s = server.counterpart.store;
        return { ids: answerIds(s), feelings: s.feelingsFor(miso.id).length };
      }),
    );
    assert.equal(got.ids.week, miso.id, "the remembered memory is the meeting's week answer");
    assert.equal(got.ids.name, named[0]!.id);
    assert.ok(got.feelings > 0, "the week's memory keeps its feelings");
  });
});

describe("TRY8: the starter notes named in the frame", () => {
  test("TRY-FIRST: a first conversation that opened with the first line: no second introduction, no second week question", async () => {
    const r = await rig(0);
    const b = new Browser(r.origin);
    // Turn 1: the wake's offer says it opened with the first line, so no introduction in the offer either.
    let wake = "";
    r.model.push((req) => {
      wake = req.system.map((x) => x.text).join("\n");
      return { text: "A blue bike, nice. Want to take about five minutes to get to know each other?" };
    });
    assert.equal((await b.say("I bought a blue bike this week.")).status, 200);
    assert.ok(wake.includes(DEMO_FIRST_LINE), "the wake says how it opened");
    assert.ok(wake.includes(DEMO_MEET_OFFER_OPENED), "the offer, with no introduction");
    assert.ok(!wake.includes(MEET_OFFER_INTRO), "never 'introduce yourself in one warm line'");

    // Turn 2: the script: step 1 says the opening question was the introduction; the week isn't asked again; the name is.
    let script = "";
    r.model.push(
      () => ({ tool: { name: "meet", input: {} } }),
      (req) => {
        script = lastResult(req);
        return { text: "What should I call you?" };
      },
    );
    assert.equal((await b.say("Sure.")).status, 200);
    assert.ok(script.includes(DEMO_MEET_FIRST_STEP_OPENED));
    assert.ok(!script.includes(DEMO_MEET_FIRST_STEP.split("\n")[0]!));
    assert.ok(script.includes(DEMO_MEET_WEEK_ASKED));
    assert.ok(!script.includes(MEET_WEEK_LINE), "the week question is gone");
    assert.match(script, /name: "What should I call you\?"/);
    assert.match(script, /work: "What are you working on right now\?"/);
  });

  test("TRY-FIRST: the core offer words the demo rewrites are still there to match", () => {
    assert.ok(offerLine("not_started", { web: true, demo: true }).includes(MEET_OFFER_INTRO));
  });

  test("every demo title, from toldSet('demo'), the same bytes on every call", async () => {
    const titles = toldSet("demo").map((m) => m.title.slice(TOLD_TITLE_PREFIX.length));
    assert.equal(titles.length, 9);
    for (const t of titles) assert.ok(DEMO_TOLD_LINE.includes(`"${t}"`), t);
    assert.ok(DEMO_FRAME.includes(DEMO_TOLD_LINE));
    assert.match(DEMO_TOLD_LINE, /^You came with starter notes, in your memory: "where I am", "what I can't do here, and how long I keep things", "who made me", "a note from Étienne", /);
    assert.match(DEMO_TOLD_LINE, /When they ask about you, who made you or this place, recall them first/);

    const r = await rig();
    const b = new Browser(r.origin);
    r.model.push(() => ({ text: "Hello!" }), () => ({ text: "Mike made Counterparts, with Étienne." }));
    assert.equal((await b.say("Hi.")).status, 200);
    assert.equal((await b.say("Who made you?")).status, 200);
    assert.equal(r.model.requests.length, 2);
    for (const req of r.model.requests) assert.equal(req.system[0]!.text, DEMO_FRAME, "the frame is the same bytes on every call");
  });
});

describe("TRY8: the name answer's other door in the demo", () => {
  test("the name kept with remember and sent to meet: the name step never skips, and keeps the name clean", async () => {
    const r = await rig();
    const b = new Browser(r.origin);
    r.model.push(() => ({ text: "Hi! Want to take about five minutes to get to know each other?" }));
    assert.equal((await b.say("Hi.")).status, 200);
    r.model.push(() => ({ tool: { name: "meet", input: {} } }), () => ({ text: "What should I call you?" }));
    assert.equal((await b.say("Sure.")).status, 200);
    // A model that also remembers the name (the frame says name goes to meet only): the name is never skipped.
    r.model.push(
      () => ({ tool: { name: "remember", input: { text: "Their name is Sam, short for Samantha; nobody calls them Sammy.", about: "owner" } } }),
      () => ({ tool: { name: "meet", input: { step: "name", answer: "Their name is Sam." } } }),
      () => ({ text: "Sam it is." }),
    );
    const name = await b.say("I'm Sam.");
    assert.equal(name.status, 200, JSON.stringify(name.body));
    const kept = (name.body["kept"] as Kept[]).map((k) => k.text);
    assert.deepEqual(kept.sort(), ["Their name is Sam, short for Samantha; nobody calls them Sammy.", "They like to be called Sam. (from onboarding)"].sort(), "the name step never skips; the template's name clean");
    assert.match(DEMO_FRAME, /Their name and the style go to meet only\./);
    // A name given outside the meeting is sent too: else no tool keeps it (the news is kept without it).
    assert.match(DEMO_FRAME, /Send meet \{step: "name"\} the first time you learn their own name, even in passing/);
  });
});

/**
 * THE TOOLS ARE THE SAME BYTES (TRY8, as TRY7 pinned the starter words): this round changes the meet tool's RESULT,
 * the script it returns and the demo's frame, never a tool's description or schema. sha256 (first 16 hex) of each
 * list as origin/master 7781278c serves it. A deliberate tool change updates these with its own proof.
 */
describe("TRY8: every host's tool list unchanged", () => {
  const sha = (v: unknown): string => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16);
  test("claude.ai, Claude Code, Desktop, Codex and the demo", () => {
    // GAUNTLET-R2 (item 4b): remember's admission says "nothing here asks", not "nothing on claude.ai asks" (-8 bytes);
    // was 65861f8ef3f2adc6 / 30849.
    assert.equal(sha(toolDefinitions("claude-ai")), "28c3b8c7bec80189"); // #1204: `people` says one name beside kind person is a fact for their card, nothing else (was ef5506c7daabda8a)
    assert.equal(Buffer.byteLength(JSON.stringify(toolDefinitions("claude-ai"))), 31240); // #1204: +100 B, `people` says one name beside kind person is a fact for their card (was 31140)
    assert.equal(sha(toolDefinitions("claude-code")), "b72d008965dbaa75"); // #1204: `people` says one name beside kind person is a fact for their card, nothing else (was 835d3d2ec79f9875)
    assert.equal(sha(toolDefinitions("claude-desktop")), "feb1d5ce5978749b"); // #1204: `people` says one name beside kind person is a fact for their card, nothing else (was 500d7fd65a3f9be7)
    assert.equal(sha(toolDefinitions("codex")), "b72d008965dbaa75"); // #1204: `people` says one name beside kind person is a fact for their card, nothing else (was 835d3d2ec79f9875)
    assert.equal(sha([DEMO_OFFER_SAVE_TOOL, ...engineTools(DEMO_TOOLS)]), "e66f40138eff700b"); // #1204: `people` says one name beside kind person is a fact for their card, nothing else (was 29d4a093837fde8f)
  });
});
