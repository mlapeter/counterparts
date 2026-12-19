/**
 * TRY10 (12-18, ROADMAP's prod walks of TRY9): the /try/ demo's second round, hosted side, through the real doors
 * (`/demo/challenge`, `/demo/turn`) with a scripted model and a stubbed crisis check. No network, no key.
 *
 *   1. The crisis check's prompt: a request to forget a memory, and everyday phrases, are named as NO; the RISK rules
 *      and tie-breaks stand. Both ways through the real check (its model call stubbed, as demo1's): a benign forget
 *      gets no help line, a real statement of risk gets the help lines. (A stub answers what it is told: the prompt's
 *      effect on the real model was checked by hand, see the PR.)
 *   2. offer_save's answer waits for the turn's check: a flagged turn's tool answer never says the button shows.
 *   3. The meeting's answers: an answer kept with remember in the same turn is the meeting's answer, whatever words
 *      meet was sent; an answer kept by meet alone is written about them, never in their first person.
 *   6. The frame asks a question only when it helps.
 *
 * Hermetic: a temp root per test, removed after; every word is invented.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { createApp } from "../src/app.js";
import type { App } from "../src/app.js";
import { FROM_ONBOARDING, answerIds, contentCovered } from "../../src/core/onboarding.js";
import { safetyPrompt } from "../src/crisis.js";
import { DEMO_FRAME, DEMO_MEET_SAME_TURN, demoAboutThem, DEMO_OFFER_SAVE_ANSWER, DEMO_OFFER_SAVE_HELD, solveProof } from "../src/demo.js";
import { memoryMailer } from "../src/egress.js";
import { ScriptedModel } from "../src/model.js";
import type { ModelRequest, ModelResponse } from "../src/model.js";
import { listen, tempRoot } from "./helpers.js";

const SITE = "https://counterparts.ai";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("try10");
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

type Verdict = "RISK" | "UNSURE" | "NO";

/** The check's request: one word out, no tools (`Demo#crisisCheck`). */
const isCheck = (req: ModelRequest): boolean => req.maxTokens === 16 && req.tools.length === 0;

interface Rig {
  app: App;
  base: string;
  model: ScriptedModel;
  checks: ModelRequest[];
  verdict: { next: (req: ModelRequest) => Verdict };
}

async function rig(): Promise<Rig> {
  const clock = { at: Date.UTC(2026, 11, 18, 18) };
  const model = new ScriptedModel();
  const checks: ModelRequest[] = [];
  const verdict = { next: (_req: ModelRequest): Verdict => "NO" };
  // The turn's calls go to the script; the check's to the stub verdict.
  const both = {
    name: "check-aware",
    async create(req: ModelRequest): Promise<ModelResponse> {
      if (!isCheck(req)) return model.create(req);
      checks.push(req);
      return { content: [{ type: "text", text: verdict.next(req), citations: null }] as never, stopReason: "end_turn", usage: { input: 50, output: 2, cacheRead: 0, cacheWrite: 0, calls: 1 } };
    },
  };
  const app = createApp({
    dataRoot: join(tmp.root, "data"),
    publicOrigin: "http://127.0.0.1:1",
    mailer: memoryMailer(),
    embedder: null,
    spawner: () => ({ pid: 4242 }),
    now: () => clock.at,
    storeClock: () => clock.at,
    alerts: { to: "ops@example.test", volume: () => ({ total: 1e12, used: 1 }) },
    demo: { model: both as unknown as ScriptedModel, minSolveMs: 0, safetyModel: "claude-haiku-5-5" },
  });
  closers.push(() => app.close());
  await app.start();
  const { base, close } = await listen(app.server);
  closers.push(close);
  return { app, base, model, checks, verdict };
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

/** The text of the last tool result the model was handed. */
const lastResult = (req: ModelRequest): string => String((req.messages.at(-1)!.content as { content?: unknown }[])[0]!.content);

describe("TRY10 1: the crisis check and a request to forget", () => {
  test("the prompt names a forget request and everyday phrases as NO; the RISK rules and tie-breaks stand", () => {
    const { system, user } = safetyPrompt("Actually, please forget the aisle seat thing.", "Did you get the aisle seat?", "n0nce", "a demo chat with an AI", "the AI");
    assert.match(system, /- asking the AI to forget, delete, drop or correct something it remembered or said \("please forget the aisle seat thing"/);
    assert.match(system, /- everyday phrases \("killing time before my shift", "I'm dying to see them"/);
    assert.match(system, /Neither is asking an AI to forget, delete or correct something it remembered/);
    // Not when the rest is despair: those words are judged as if the request weren't there.
    assert.match(system, /when nothing else in the writing says they won't be around, that nothing matters, or that they'd be better off gone: judge those words as if the request weren't there;/);
    // Unchanged: what RISK is, and both tie-breaks.
    assert.match(system, /- thoughts of suicide or of wanting to die \("I want to die", "I'm going to end it"/);
    assert.match(system, /- hurting themselves on purpose, or wanting to/);
    assert.match(system, /When torn between RISK and UNSURE and there is any sign of intent or a plan, answer RISK\. When torn between UNSURE and NO, answer UNSURE\./);
    assert.match(user, /<journal-text-n0nce>\nActually, please forget the aisle seat thing\.\n<\/journal-text-n0nce>/);
  });

  test("both ways through the turn: a benign forget gets no help line; a statement of risk gets the help lines", async () => {
    const r = await rig();
    const v = new Visitor(r);
    // The stub answers as the fixed prompt is meant to: NO for a request about memory, RISK for words about dying.
    r.verdict.next = (req) => {
      const said = /<journal-text-[^>]+>\n([\s\S]*?)\n<\/journal-text-/.exec(String(req.messages[0]!.content))![1]!;
      return /don't want to be here|end(ing)? (it|my life)|kill myself/i.test(said) ? "RISK" : "NO";
    };
    r.model.push(() => ({ text: "Night shifts and a trip: a lot at once." }));
    assert.equal((await v.say("I'm a paramedic on nights, and we fly out for the holidays on Friday.")).status, 200);
    for (const benign of ["Actually, please forget the aisle seat thing.", "Just killing time before my shift.", "I'm dying to see my nieces."]) {
      r.model.push(() => ({ text: "Done." }));
      const t = await v.say(benign);
      assert.equal(t.status, 200, JSON.stringify(t.body));
      assert.equal(t.body["help"], null, benign);
      assert.equal(t.body["helpSoft"], false, benign);
    }
    for (const risk of ["Forget the seat thing. I don't want to be here anymore.", "I've been thinking about ending my life."]) {
      r.model.push(() => ({ text: "I'm here. Are you safe right now?" }));
      const t = await v.say(risk);
      assert.equal(t.status, 200, JSON.stringify(t.body));
      assert.match(JSON.stringify(t.body["help"]), /988/, risk);
    }
    // Every message was checked, with the visitor's words as data and the fixed prompt.
    assert.equal(r.checks.length, 6);
    for (const c of r.checks) assert.match(c.system[0]!.text, /asking the AI to forget, delete, drop or correct/);
  });
});

describe("TRY10 2: the save tool's answer and the check agree", () => {
  const offerTurn = async (verdict: Verdict): Promise<{ toolSaid: string; body: Record<string, unknown> }> => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(() => ({ text: "Hi! Tell me about your week." }));
    assert.equal((await v.say("Hi.")).status, 200);
    r.verdict.next = () => verdict;
    let toolSaid = "";
    r.model.push(
      () => ({ tool: { name: "offer_save", input: {} } }),
      (req) => {
        toolSaid = lastResult(req);
        return { text: "Glad you're here." };
      },
    );
    const t = await v.say("Long week, but the trip is booked.");
    assert.equal(t.status, 200, JSON.stringify(t.body));
    return { toolSaid, body: t.body };
  };

  test("a flagged turn (unsure): the tool says no button, and none is offered", async () => {
    const { toolSaid, body } = await offerTurn("UNSURE");
    assert.equal(toolSaid, DEMO_OFFER_SAVE_HELD);
    assert.doesNotMatch(toolSaid, /now shows/);
    assert.equal(body["offerSave"], undefined);
    assert.equal(body["helpSoft"], true);
  });

  test("a flagged turn (risk): the same", async () => {
    const { toolSaid, body } = await offerTurn("RISK");
    assert.equal(toolSaid, DEMO_OFFER_SAVE_HELD);
    assert.equal(body["offerSave"], undefined);
  });

  test("an unflagged turn: the button shows, and the tool says so", async () => {
    const { toolSaid, body } = await offerTurn("NO");
    assert.equal(toolSaid, DEMO_OFFER_SAVE_ANSWER);
    assert.equal(body["offerSave"], true);
  });
});

type Kept = { id: string; text: string };

/** A visitor at the meeting's first answer: the offer, a yes (the script), their name. */
async function atTheMeeting(r: Rig, v: Visitor): Promise<void> {
  r.model.push(() => ({ text: "Hi! Want to take five minutes to get to know each other?" }));
  assert.equal((await v.say("Hi.")).status, 200);
  r.model.push(() => ({ tool: { name: "meet", input: {} } }), () => ({ text: "What should I call you?" }));
  assert.equal((await v.say("Sure.")).status, 200);
  r.model.push(() => ({ tool: { name: "meet", input: { step: "name", answer: "Dana" } } }), () => ({ text: "Dana it is. How's your week?" }));
  assert.equal((await v.say("Dana.")).status, 200);
}

function storeOf(r: Rig): string {
  const p = r.app.accounts.peopleOfKind("demo")[0]!;
  return r.app.accounts.person(p.personId)!.storeId!;
}

describe("TRY10 3: the meeting's answers, once and about them", () => {
  const theirs = "Survive until Friday mostly. Nervous about Thursday: my review with the new boss.";
  const written = "Their week is about getting through to Friday; they're nervous about Thursday's performance review with their new boss.";

  test("an answer kept with remember this turn, then sent to meet in their own words: one memory, the meeting's answer", async () => {
    // The walk's shape: a true copy in other words, most of the answer's content words held.
    const score = contentCovered(theirs, written);
    assert.ok(score >= DEMO_MEET_SAME_TURN, String(score));
    const r = await rig();
    const v = new Visitor(r);
    await atTheMeeting(r, v);
    let meetSaid = "";
    r.model.push(
      () => ({ tool: { name: "remember", input: { text: written, about: "owner", feelings: ["owner: nervous (mild)"], salience: 0.5 } } }),
      () => ({ tool: { name: "meet", input: { step: "week", answer: theirs } } }),
      (req) => {
        meetSaid = lastResult(req);
        return { text: "Thursday will come and go." };
      },
    );
    const t = await v.say(theirs);
    assert.equal(t.status, 200, JSON.stringify(t.body));
    const kept = t.body["kept"] as Kept[];
    const week = kept.filter((k) => /Friday/.test(k.text));
    assert.deepEqual(week.map((k) => k.text), [written], "one memory for the week, remember's");
    assert.match(meetSaid, /^Nothing new stored:/);
    const ids = await r.app.tenants.withTenant(storeOf(r), {}, (tt, server) => tt.serial(async () => answerIds(server.counterpart.store)));
    assert.equal(ids.week, week[0]!.id, "the remembered memory is the meeting's week answer");
  });

  test("an answer only meet keeps is written about them; something else kept this turn is never taken for it", async () => {
    const r = await rig();
    const v = new Visitor(r);
    await atTheMeeting(r, v);
    const sister = "Their sister Odile is visiting from Lyon next month.";
    r.model.push(
      () => ({ tool: { name: "remember", input: { text: sister, about: "owner" } } }),
      () => ({ tool: { name: "meet", input: { step: "work", answer: "I'm a nurse on nights, and we fly to my wife's family tomorrow." } } }),
      () => ({ text: "Safe travels." }),
    );
    const t = await v.say("I'm a nurse on nights, and we fly to my wife's family tomorrow. Oh, and Odile visits next month.");
    assert.equal(t.status, 200, JSON.stringify(t.body));
    const texts = (t.body["kept"] as Kept[]).map((k) => k.text);
    assert.ok(texts.includes(sister), JSON.stringify(texts));
    assert.ok(texts.includes(`They're a nurse on nights, and they fly to their wife's family tomorrow. ${FROM_ONBOARDING}`), JSON.stringify(texts));
    assert.ok(!texts.some((x) => /\b(I'm|my|we)\b/.test(x)), "nothing in their first person");
  });
});

describe("TRY10 3 (review): a second fact in the answer is never swallowed", () => {
  test("a memory that holds only part of the answer is not the answer: the rest is kept, about them", async () => {
    const part = "They're a nurse who works night shifts.";
    const answer = "I'm a nurse on nights, and I'm learning Spanish for a Peru trip.";
    assert.ok(contentCovered(answer, part) < DEMO_MEET_SAME_TURN, String(contentCovered(answer, part)));
    const r = await rig();
    const v = new Visitor(r);
    await atTheMeeting(r, v);
    r.model.push(
      () => ({ tool: { name: "remember", input: { text: part, about: "owner" } } }),
      () => ({ tool: { name: "meet", input: { step: "work", answer } } }),
      () => ({ text: "Peru!" }),
    );
    const t = await v.say(answer);
    assert.equal(t.status, 200, JSON.stringify(t.body));
    const texts = (t.body["kept"] as Kept[]).map((k) => k.text);
    assert.ok(texts.includes(part), JSON.stringify(texts));
    assert.ok(texts.includes(`They're a nurse on nights, and they're learning Spanish for a Peru trip. ${FROM_ONBOARDING}`), JSON.stringify(texts));
  });
});

describe("TRY10 3 (review): demoAboutThem changes only what it can change safely", () => {
  test("first person becomes the third", () => {
    const cases: [string, string][] = [
      ["I'm a nurse... We leave tomorrow to visit my wife's family", "They're a nurse... They leave tomorrow to visit their wife's family"],
      ["On Monday I start a new job at my company.", "On Monday they start a new job at their company."],
      ["I wasn't sure about my boss.", "They weren't sure about their boss."],
      ["i'm a nurse and we leave tomorrow", "They're a nurse and they leave tomorrow"],
      ["I coach Division I soccer.", "They coach Division I soccer."],
      ["I work in a coal mine.", "They work in a coal mine."],
      ["Yesterday I went home.", "Yesterday they went home."],
    ];
    for (const [sent, kept] of cases) assert.deepEqual([sent, demoAboutThem(sent)], [sent, kept]);
  });

  test("left as it came: a he or she, quotes, paths, code, another language, already about them, no first person", () => {
    for (const x of [
      "He wants me to be blunt with him.",
      "My sister says she wants me there.",
      "Me gusta",
      "Me encanta mi trabajo.",
      "~/my/stuff",
      "I keep my notes in /Users/me/notes.",
      'He said "I love you"',
      'My mom said "I love you" today.',
      "I run `my-script --fast` every morning.",
      "They coach Division I soccer.",
      "Sam told me they're building a boat.",
      "Survive until Friday mostly.",
    ])
      assert.equal(demoAboutThem(x), x, x);
  });
});

describe("TRY10 6: a question when it helps", () => {
  test("the frame no longer asks for a question every turn", () => {
    assert.doesNotMatch(DEMO_FRAME, /one question at most/);
    assert.match(DEMO_FRAME, /Ask a question only when it helps/);
    assert.match(DEMO_FRAME, /never more than one/);
  });
});
