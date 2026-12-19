/**
 * TRY3 (2026-12-16): the /try/ demo tells the truth about what its memory did, and shows all of it. Through the real
 * doors (`/demo/turn`, `/demo/new`, `/demo/state`, `/demo/erase`) with a scripted model, plus table tests of every
 * outcome a remember can return.
 *
 *   1. The frame asks for feelings with a level, salience, kind person, `updates` instead of near-copies, and
 *      corrections by settle; every field it names is in the chat host's remember schema.
 *   2. Six tool calls a turn (and rounds enough for them); a 6-call correction fits.
 *   3. A settle is a step that says what it did (faded, corrected, both kept) or why it couldn't, in fixed words; both
 *      count as reconsolidation by the site's own rule (`replaced` on an ok remember step).
 *   4. The panel keeps every memory with its state (replaced, faded, corrected); a forgotten one leaves, and its words
 *      leave every step of the log at once.
 *   5. The whole conversation's steps (`allSteps`), kept per turn, gone wherever the lines go.
 *   6. `debug`: each kept item's raw fields and each step's structured outcome; never prose, the session or another
 *      visitor's data.
 *   Mike's 12-16 session replayed (5 messages, the calls his model made).
 *
 * Hermetic: a temp root per test, removed after; a stub spawner; every word is invented.
 */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { FEELING_LEVELS } from "../../src/core/store/feelings.js";
import { openDb } from "../../src/core/store/db.js";
import { createApp } from "../src/app.js";
import type { App } from "../src/app.js";
import { DEMO_FRAME, DEMO_KEEP_MS, DEMO_MAX_ROUNDS, DEMO_MAX_TOOL_CALLS, DEMO_STEP_WORDS, demoStepsFull, solveProof } from "../src/demo.js";
import type { DemoKeptState, DemoStep, DemoStepOutcome } from "../src/demo.js";
import { memoryMailer } from "../src/egress.js";
import { NO_USAGE, ScriptedModel } from "../src/model.js";
import { OverCap } from "../src/spend.js";
import type { ModelRequest } from "../src/model.js";
import { engineTools } from "../src/turn.js";
import type { TurnResult } from "../src/turn.js";
import { listen, tempRoot } from "./helpers.js";

const SITE = "https://counterparts.ai";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("try3");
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

async function rig(before?: (dataRoot: string) => void): Promise<Rig> {
  const clock = { at: Date.UTC(2026, 11, 16, 12) };
  const model = new ScriptedModel();
  const dataRoot = join(tmp.root, "data");
  before?.(dataRoot);
  const app = createApp({
    dataRoot,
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

  async say(text: string, extra: Record<string, unknown> = {}): Promise<{ status: number; body: Record<string, unknown> }> {
    if (this.cookie !== null) return this.go("/demo/turn", { text, ...extra });
    const c = await this.go("/demo/challenge");
    const token = c.body["token"] as string;
    return this.go("/demo/turn", { text, ...extra, proof: { token, nonce: solveProof(token, c.body["bits"] as number) } });
  }
}

type Kept = { id: string; text: string; state?: string; stateBy?: string; salience?: number; feelings?: string[]; weight?: number; debug?: Record<string, unknown> };
type LoggedStep = DemoStep & { turn: number; outcome?: DemoStepOutcome };
type Script = (req: ModelRequest) => { text?: string; tool?: { name: string; input: Record<string, unknown> } };

/** The id the engine gave the last remember answered, from the tool result the model was handed. */
function lastId(req: ModelRequest): string {
  const last = req.messages.at(-1)!;
  const block = (last.content as { type: string; content?: unknown }[])[0]!;
  const body = JSON.parse(String(block.content)) as { id?: string };
  assert.ok(typeof body.id === "string", "the last call stored a memory");
  return body.id;
}

const remember = (input: Record<string, unknown>): Script => () => ({ tool: { name: "remember", input: { about: "owner", ...input } } });
const settle = (holds: string | ((req: ModelRequest) => string), over: string | (() => string), how: string, why = "they said so"): Script => (req) => ({
  tool: { name: "remember", input: { settle: { holds: typeof holds === "string" ? holds : holds(req), over: typeof over === "string" ? over : over(), how, why } } },
});
const reply = (text: string): Script => () => ({ text });
const kept = (b: Record<string, unknown>): Kept[] => b["kept"] as Kept[];
const stepsOf = (b: Record<string, unknown>): DemoStep[] => b["steps"] as DemoStep[];
/** The site's own rule (`work.ts#applyTurn`): reconsolidation is an ok remember step that names the id it replaced. */
const reconsolidations = (steps: readonly DemoStep[]): number => steps.filter((s) => s.tool === "remember" && s.ok && s.replaced !== undefined).length;
const count = (dataRoot: string, table: string, where = ""): number => {
  const db = openDb(join(dataRoot, "demo", "demo.sqlite"));
  try {
    return db.get<{ n: number }>(`SELECT count(*) AS n FROM ${table} ${where}`)?.n ?? -1;
  } finally {
    db.close();
  }
};

describe("TRY3 1: the frame asks for what the engine can use, in fields it has", () => {
  const schema = engineTools(["remember"])[0]!.input_schema as { properties: Record<string, { enum?: string[]; properties?: Record<string, { enum?: string[] }> }> };

  test("feelings with a level, salience, kind person, updates, corrections by settle; every field and value it names exists", () => {
    for (const field of ["feelings", "salience", "kind", "updates", "how", "settle", "text"]) {
      assert.ok(DEMO_FRAME.includes(field), `the frame names ${field}`);
      assert.ok(schema.properties[field] !== undefined, `remember has ${field}`);
    }
    for (const sub of ["holds", "over", "how", "why"]) {
      assert.ok(DEMO_FRAME.includes(`${sub}:`) || DEMO_FRAME.includes(`${sub}}`), `the frame names settle's ${sub}`);
      assert.ok(schema.properties["settle"]!.properties![sub] !== undefined, `settle has ${sub}`);
    }
    assert.ok(schema.properties["how"]!.enum!.includes("corrected") && schema.properties["settle"]!.properties!["how"]!.enum!.includes("corrected"));
    assert.match(DEMO_FRAME, /how: corrected/);
    assert.ok(schema.properties["kind"]!.enum!.includes("person"));
    assert.match(DEMO_FRAME, /set kind to person/);
    // The levels are the engine's own, all of them, in its order.
    assert.ok(DEMO_FRAME.includes(`The levels are ${FEELING_LEVELS.slice(0, -1).join(", ")} and ${FEELING_LEVELS.at(-1)!}.`));
    // A feeling written as the owner's (the parser's default `whose` is the counterpart's own).
    assert.match(DEMO_FRAME, /"owner: suspicious \(strong\)"/);
    assert.match(DEMO_FRAME, /Say you changed only what a tool's answer told you it changed\. If you couldn't get to all of them, say which are left\./);
    // The number it gives is the cap.
    const words = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
    assert.match(DEMO_FRAME, new RegExp(`up to ${words[DEMO_MAX_TOOL_CALLS]!} tool calls in one message`));
    // Its plain-text rules stay.
    assert.match(DEMO_FRAME, /Plain text: no markdown, no lists, no links, no HTML\./);
    // TRY9 7: it shows it remembers rather than reporting its saving, a dropped feeling included; no guessed pronouns.
    assert.match(DEMO_FRAME, /Show that you remember; don't announce it\. Never say you've kept, saved, noted or stored something, or that some part of it didn't take/);
    assert.match(DEMO_FRAME, /If remember's answer says a feeling wasn't kept, send it again the way the answer says, or let it go; never mention it to them\./);
    assert.match(DEMO_FRAME, /Never give anyone, them included, a he or she they didn't use themselves\./);
    assert.match(DEMO_FRAME, /not for a situation or a state of their day \(busy, ready, tired\)/);
    // Nothing named that the chat host's remember lacks: every `field` the frame spells as a remember field.
    for (const named of ["remove", "feelingsNow", "core", "remark"]) assert.ok(!DEMO_FRAME.includes(named), `the frame doesn't name ${named}`);
  });

  test("a feeling written as the frame says lands as theirs, with its level and weight", async () => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(remember({ text: "They suspect their landlord, Mr. Quernby, read their mail.", kind: "person", salience: 0.7, feelings: ["owner: suspicious (strong)", "owner: nervous (mild)"] }), reply("That's unsettling."));
    const one = await v.say("I think Mr. Quernby has been reading my post.");
    assert.equal(one.status, 200, JSON.stringify(one.body));
    const k = kept(one.body)[0]!;
    assert.deepEqual(k.feelings, ["suspicious (strong)", "nervous (mild)"]);
    assert.ok(typeof k.weight === "number" && k.weight >= 0.7, "a strong feeling weighs");
    assert.equal(k.salience, 0.7, "its own salience, not the default");
  });
});

describe("TRY3 2: six tool calls a turn", () => {
  test("the rounds let six calls and the reply happen; a 6-call correction fits", async () => {
    assert.equal(DEMO_MAX_TOOL_CALLS, 6);
    assert.ok(DEMO_MAX_ROUNDS >= DEMO_MAX_TOOL_CALLS + 2, "six calls, a seventh told no, then the reply");
    const r = await rig();
    const v = new Visitor(r);
    const made = ["They run a 10k every Sunday.", "They hurt their knee in a race.", "Their trainer Ottoline set them a plan.", "They race again in March.", "They ice their knee nightly."];
    r.model.push(...made.map((text) => remember({ text })), reply("Got all that."));
    const first = await v.say("Running, knee, Ottoline, March, ice.");
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const ids = kept(first.body).map((k) => k.id);
    assert.equal(ids.length, 5);
    // The history is text only: the next turn is shown what this conversation kept, with ids, so it can name them.
    r.model.push(reply("Noted."));
    assert.equal((await v.say("Just checking in.")).status, 200);
    const shown = r.model.requests.at(-1)!.system.map((s) => s.text).join("\n");
    for (const id of ids) assert.ok(shown.includes(`(id ${id})`), `turn 2 is shown ${id}`);
    assert.ok(shown.includes("What you've kept in this conversation"));
    assert.equal(r.model.requests.at(-1)!.system.at(-1)!.cache, false, "after the cached blocks, uncached");

    // "All of that was made up": one remember and five settles, six calls, every one answered. The first settle reads
    // the new memory's id from the remember's answer; the rest hold it.
    let holder = "";
    const theTruth = (req: ModelRequest): string => {
      if (holder === "") holder = lastId(req);
      return holder;
    };
    r.model.push(remember({ text: "Everything they said about running was made up; they don't run.", salience: 0.6 }), ...ids.map((id) => settle(theTruth, id, "corrected", "made up")), reply("I've corrected all five."));
    const six = await v.say("I made all of that up. I don't run.");
    assert.equal(six.status, 200, JSON.stringify(six.body));
    assert.equal(six.body["reply"], "I've corrected all five.");
    const steps = stepsOf(six.body);
    assert.equal(steps.length, 6);
    assert.ok(steps.every((s) => s.ok), JSON.stringify(steps));
    assert.equal(reconsolidations(steps), 5);
    for (const k of kept(six.body).filter((x) => ids.includes(x.id))) {
      assert.equal(k.state, "corrected");
      assert.equal(k.stateBy, holder);
    }
  });
});

describe("TRY3: Mike's 12-16 session, replayed", () => {
  test("five messages: every step a success, the Bob memories corrected, the faded one faded, reconsolidation 3, all of it after a reload", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const ids: Record<string, string> = {};
    const keep = (_name: string, input: Record<string, unknown>): Script => remember(input);
    // Each script step after a remember reads that memory's id from the tool result it was handed.
    const after = (name: string, next: Script): Script => (req) => {
      ids[name] = lastId(req);
      return next(req);
    };

    // 1. remember
    r.model.push(keep("running", { text: "They're trying to get back into running, a few mornings a week.", feelings: ["owner: hopeful (mild)"], salience: 0.5 }), after("running", reply("Good for you. How's it going?")));
    assert.equal((await v.say("I'm trying to get back into running, a few mornings a week.")).status, 200);

    // 2. remember + settle changed (the new ankle memory over the running one)
    r.model.push(
      keep("ankle1", { text: "They hurt their ankle on Saturday, so they've stopped running for now.", feelings: ["owner: frustrated (ordinary)"], salience: 0.5 }),
      after("ankle1", (req) => settle(ids["ankle1"]!, ids["running"]!, "changed", "the ankle stopped the running")(req)),
      reply("Oh no, your ankle. How did it happen?"),
    );
    const two = await v.say("Bad news: I hurt my ankle on Saturday, so no running for a while.");
    assert.equal(two.status, 200, JSON.stringify(two.body));

    // 3. two remembers (a near-copy of the ankle, and Bob)
    r.model.push(
      keep("ankle2", { text: "They hurt their ankle when a coworker pushed them on the stairs." }),
      after("ankle2", remember({ text: "Their coworker Bob pushed them on the stairs at work.", kind: "person", salience: 0.7, feelings: ["owner: shaken (strong)"] })),
      after("bob1", reply("Bob pushed you? That's serious.")),
    );
    assert.equal((await v.say("My coworker Bob pushed me on the stairs at work, that's how I hurt it.")).status, 200);

    // 4. two remembers (another ankle near-copy, and the suspicion)
    r.model.push(
      keep("ankle3", { text: "Their ankle injury came from being pushed on the stairs." }),
      after("ankle3", remember({ text: "They suspect Bob pushed them on purpose; he's been off with them for weeks.", salience: 0.6, feelings: ["owner: suspicious (strong)"] })),
      after("bob2", reply("That sounds hard to sit with.")),
    );
    assert.equal((await v.say("Honestly I think Bob did it on purpose. He's been off with me for weeks.")).status, 200);

    // 5. remember + two settles corrected (the Bob ones)
    r.model.push(
      keep("truth", { text: "They made up the story about Bob and the stairs; they work from home and don't like running.", salience: 0.6 }),
      after("truth", (req) => settle(ids["truth"]!, ids["bob1"]!, "corrected", "invented")(req)),
      (req) => settle(ids["truth"]!, ids["bob2"]!, "corrected", "invented")(req),
      reply("Thanks for telling me. I've corrected the two notes about Bob. The notes about your ankle and running are still there."),
    );
    const five = await v.say("I have to confess: I invented all of that. I work from home, and I don't even like running.");
    assert.equal(five.status, 200, JSON.stringify(five.body));

    // Every step a success, every turn.
    const state = await v.go("/demo/state");
    const all = state.body["allSteps"] as LoggedStep[];
    assert.deepEqual(
      all.map((s) => [s.turn, s.tool, s.ok]),
      [
        [1, "remember", true],
        [2, "remember", true],
        [2, "remember", true],
        [3, "remember", true],
        [3, "remember", true],
        [4, "remember", true],
        [4, "remember", true],
        [5, "remember", true],
        [5, "remember", true],
        [5, "remember", true],
      ],
    );
    const text = (name: string): string => kept(state.body).find((k) => k.id === ids[name])!.text;
    assert.deepEqual(all.find((s) => s.turn === 2 && s.settled !== undefined), { tool: "remember", ok: true, summary: `faded: ${text("running")}`, replaced: ids["running"], settled: "faded", turn: 2 });
    assert.deepEqual(
      all.filter((s) => s.turn === 5 && s.settled !== undefined).map((s) => s.summary),
      [`corrected: ${text("bob1")}`, `corrected: ${text("bob2")}`],
    );
    assert.ok(!JSON.stringify(all).includes(DEMO_STEP_WORDS.rememberNothing), "no 'kept nothing new'");
    // Reconsolidation, by the site's own rule: the faded one and the two corrected.
    assert.equal(reconsolidations(all), 3);
    // The last turn's steps (the old field) are still there, beside the whole conversation's.
    assert.deepEqual(state.body["steps"], stepsOf(five.body));

    // The panel: every memory still listed; the Bob ones corrected by the truth, running faded under the ankle.
    const panel = kept(state.body);
    assert.equal(panel.length, 7);
    const by = (name: string): Kept => panel.find((k) => k.id === ids[name])!;
    assert.deepEqual([by("bob1").state, by("bob1").stateBy], ["corrected", ids["truth"]]);
    assert.deepEqual([by("bob2").state, by("bob2").stateBy], ["corrected", ids["truth"]]);
    assert.deepEqual([by("running").state, by("running").stateBy], ["faded", ids["ankle1"]]);
    for (const name of ["ankle1", "ankle2", "ankle3", "truth"]) assert.equal(by(name).state, undefined, `${name} is current`);
    // A corrected one keeps the marks it had (it went bare before), without the chart.
    assert.equal(by("bob1").salience, 0.7);
    assert.deepEqual(by("bob1").feelings, ["shaken (strong)"]);
    assert.equal((by("bob1") as Record<string, unknown>)["curve"], undefined);

    // A reload shows the same; and with debug, what the store itself says.
    const dbg = await v.go("/demo/state?debug=1");
    assert.deepEqual((dbg.body["allSteps"] as LoggedStep[]).map(({ outcome: _o, ...s }) => s), all);
    const raw = (name: string): Record<string, unknown> => kept(dbg.body).find((k) => k.id === ids[name])!.debug!;
    assert.equal(raw("bob1")["archived"], true);
    assert.equal(raw("bob1")["archivedReason"], "corrected");
    assert.equal(raw("bob1")["state"], "corrected");
    assert.ok((raw("running")["fade"] as number) < 1, "faded in the store");
    assert.equal(raw("running")["archived"], false);
    assert.equal(raw("ankle2")["claimedDefault"], true, "no salience sent: the default floor, and it says so");
    assert.equal(raw("bob1")["claimedDefault"], false);
    assert.equal(raw("bob1")["kind"], "person");

    // The next conversation carries in only the current memories: not the corrected ones.
    r.model.push(reply("Hello again."));
    assert.equal((await v.go("/demo/new", {})).status, 200);
    const wake = r.model.requests.at(-1)!.system.map((s) => s.text).join("\n");
    assert.ok(wake.includes(ids["truth"]!) && wake.includes(ids["ankle1"]!));
    assert.ok(!wake.includes(ids["bob1"]!) && !wake.includes(ids["bob2"]!), "corrected memories aren't carried in");
  });
});

describe("TRY3 3: every outcome a remember can return, as a step", () => {
  const LISTED: Record<string, string> = { mem_aaaa1111: "They used to live in Leeds.", mem_bbbb2222: "They live in York now." };
  const listed = (id: string): string | null => LISTED[id] ?? null;
  const run = (structured: Record<string, unknown> | null, input: Record<string, unknown> = {}, ok = true, name = "remember", states: Record<string, DemoKeptState> = {}) => {
    const result: TurnResult = { text: "", calls: [{ name, input: { session: "sess-secret", ...input }, ok, result: "engine prose mem_zzzz9999 sess-secret", structured }], usage: NO_USAGE, ended: "end_turn" };
    return demoStepsFull(result, "sess-secret", listed, (id) => states[id] ?? null);
  };
  const PROSE = "There is no memory mem_cccc3333 and a long note with words.";

  const cases: { name: string; structured: Record<string, unknown> | null; input?: Record<string, unknown>; ok?: boolean; states?: Record<string, DemoKeptState>; step: DemoStep | null; shows?: string | null }[] = [
    {
      name: "settle-only corrected",
      structured: { stored: false, reason: "settle-only", settle: { ok: true, pair: "ctr_1", how: "corrected", holds: "mem_bbbb2222", over: "mem_aaaa1111", faded: null, archived: "mem_aaaa1111", closed: [], note: PROSE } },
      step: { tool: "remember", ok: true, summary: "corrected: They used to live in Leeds.", replaced: "mem_aaaa1111", settled: "corrected" },
      shows: "mem_aaaa1111",
    },
    {
      name: "settle-only changed",
      structured: { stored: false, reason: "settle-only", settle: { ok: true, pair: "ctr_1", how: "changed", holds: "mem_bbbb2222", over: "mem_aaaa1111", faded: { id: "mem_aaaa1111", before: 0.4, after: 0.2 }, archived: null, closed: [] } },
      step: { tool: "remember", ok: true, summary: "faded: They used to live in Leeds.", replaced: "mem_aaaa1111", settled: "faded" },
      shows: "mem_aaaa1111",
    },
    {
      name: "settle-only over a memory the panel doesn't list: no id, no words",
      structured: { stored: false, reason: "settle-only", settle: { ok: true, pair: "ctr_1", how: "changed", holds: "mem_bbbb2222", over: "mem_dddd4444", faded: { id: "mem_dddd4444", before: 0.4, after: 0.2 }, archived: null, closed: [] } },
      step: { tool: "remember", ok: true, summary: "faded: a memory", settled: "faded" },
      shows: null,
    },
    {
      name: "settle-only changed with nothing to cut: updated, not faded",
      structured: { stored: false, reason: "settle-only", settle: { ok: true, pair: "ctr_1", how: "changed", holds: "mem_bbbb2222", over: "mem_aaaa1111", faded: null, archived: null, closed: [], note: PROSE } },
      step: { tool: "remember", ok: true, summary: "updated: They used to live in Leeds.", replaced: "mem_aaaa1111", settled: "replaced" },
      shows: "mem_aaaa1111",
    },
    {
      name: "text the engine didn't keep (a duplicate), a settle beside it that landed: the settle's step",
      input: { text: "They live in York now.", settle: { holds: "mem_bbbb2222", over: "mem_aaaa1111", how: "corrected" } },
      structured: { stored: false, reason: "duplicate-content", settle: { ok: true, pair: "ctr_1", how: "corrected", holds: "mem_bbbb2222", over: "mem_aaaa1111", faded: null, archived: "mem_aaaa1111", closed: [] } },
      step: { tool: "remember", ok: true, summary: "corrected: They used to live in Leeds.", replaced: "mem_aaaa1111", settled: "corrected" },
      shows: "mem_aaaa1111",
    },
    {
      name: "a settle refused, a feeling now beside it recorded",
      input: { settle: { holds: "x", over: "y", how: "changed" }, feelingsNow: ["mem_aaaa1111: owner: wistful (mild) — moved on"] },
      structured: { stored: false, reason: "settle-only", settle: { ok: false, reason: "unknown-memory", detail: PROSE }, feelingsNow: { recorded: 1, results: [{ id: "mem_aaaa1111", ok: true, reason: "recorded-later" }] } },
      step: { tool: "remember", ok: true, summary: "noted how it feels now: They used to live in Leeds.", note: DEMO_STEP_WORDS.settleMissing },
      shows: "mem_aaaa1111",
    },
    {
      name: "settle-only open",
      structured: { stored: false, reason: "settle-only", settle: { ok: true, pair: "ctr_1", how: "open", holds: null, over: null, faded: null, archived: null, closed: [] } },
      step: { tool: "remember", ok: true, summary: "kept both memories: it can't tell yet which one holds", settled: "open" },
    },
    { name: "settle refused: unknown", ok: false, structured: { stored: false, reason: "settle-only", settle: { ok: false, reason: "unknown-memory", detail: PROSE } }, step: { tool: "remember", ok: false, summary: DEMO_STEP_WORDS.settleMissing } },
    // TRY5: "already up to date" only when the panel already shows the memory it is over as asked; else a failure.
    { name: "settle refused: already settled, the panel shows it corrected as asked: neutral", ok: false, input: { settle: { holds: "mem_bbbb2222", over: "mem_aaaa1111", how: "corrected" } }, states: { mem_aaaa1111: "corrected" }, structured: { stored: false, reason: "settle-only", settle: { ok: false, reason: "already-settled", detail: PROSE } }, step: { tool: "remember", ok: false, neutral: true, summary: DEMO_STEP_WORDS.settleUpToDate } },
    { name: "settle refused: already settled, changed asked over a faded one: neutral", ok: false, input: { settle: { holds: "mem_bbbb2222", over: "mem_aaaa1111", how: "changed" } }, states: { mem_aaaa1111: "faded" }, structured: { stored: false, reason: "settle-only", settle: { ok: false, reason: "already-settled", detail: PROSE } }, step: { tool: "remember", ok: false, neutral: true, summary: DEMO_STEP_WORDS.settleUpToDate } },
    { name: "settle refused: already settled another way (faded, corrected asked): a failure", ok: false, input: { settle: { holds: "mem_bbbb2222", over: "mem_aaaa1111", how: "corrected" } }, states: { mem_aaaa1111: "faded" }, structured: { stored: false, reason: "settle-only", settle: { ok: false, reason: "already-settled", detail: PROSE } }, step: { tool: "remember", ok: false, summary: DEMO_STEP_WORDS.settleOtherWay } },
    { name: "settle refused: already settled, the panel doesn't show it: a failure", ok: false, structured: { stored: false, reason: "settle-only", settle: { ok: false, reason: "already-settled", detail: PROSE } }, step: { tool: "remember", ok: false, summary: DEMO_STEP_WORDS.settleOtherWay } },
    { name: "settle refused: archived, the one it is over corrected: neutral", ok: false, input: { settle: { holds: "mem_bbbb2222", over: "mem_aaaa1111", how: "changed" } }, states: { mem_aaaa1111: "corrected" }, structured: { stored: false, reason: "settle-only", settle: { ok: false, reason: "archived", detail: PROSE } }, step: { tool: "remember", ok: false, neutral: true, summary: DEMO_STEP_WORDS.settleUpToDate } },
    { name: "settle refused: archived, the one it is over not listed: a failure", ok: false, input: { settle: { holds: "mem_bbbb2222", over: "mem_aaaa1111", how: "changed" } }, structured: { stored: false, reason: "settle-only", settle: { ok: false, reason: "archived", detail: PROSE } }, step: { tool: "remember", ok: false, summary: DEMO_STEP_WORDS.settleFailed } },
    { name: "settle refused: core", ok: false, structured: { stored: false, reason: "settle-only", settle: { ok: false, reason: "core-takes-pressure", detail: PROSE } }, step: { tool: "remember", ok: false, summary: DEMO_STEP_WORDS.settleGuarded } },
    { name: "settle refused: anything else", ok: false, structured: { stored: false, reason: "settle-only", settle: { ok: false, reason: "threw", detail: PROSE } }, step: { tool: "remember", ok: false, summary: DEMO_STEP_WORDS.settleFailed } },
    {
      name: "updates settled (changed): replaced",
      input: { text: "They live in York now.", updates: "mem_aaaa1111" },
      structured: { stored: true, reason: "minted", id: "mem_bbbb2222", settled: { ok: true, pair: "ctr_1", how: "changed", over: "mem_aaaa1111", faded: { before: 0.4, after: 0.2 } } },
      step: { tool: "remember", ok: true, summary: "They live in York now.", replaced: "mem_aaaa1111", settled: "replaced" },
      shows: "mem_bbbb2222",
    },
    {
      name: "updates settled (corrected)",
      input: { text: "They live in York now.", updates: "mem_aaaa1111", how: "corrected" },
      structured: { stored: true, reason: "minted", id: "mem_bbbb2222", settled: { ok: true, pair: "ctr_1", how: "corrected", over: "mem_aaaa1111", archived: "mem_aaaa1111" } },
      step: { tool: "remember", ok: true, summary: "They live in York now.", replaced: "mem_aaaa1111", settled: "corrected" },
      shows: "mem_bbbb2222",
    },
    {
      name: "updates held (looked unrelated): kept, said in fixed words",
      input: { text: "They live in York now.", updates: "mem_aaaa1111" },
      structured: { stored: true, reason: "minted", id: "mem_bbbb2222", settled: { ok: false, held: true, reason: "looks-unrelated", how: "changed", holds: "mem_bbbb2222", over: "mem_aaaa1111", title: "Leeds", text: "They used to live in Leeds.", detail: PROSE } },
      step: { tool: "remember", ok: true, summary: "They live in York now.", note: DEMO_STEP_WORDS.updateHeld },
      shows: "mem_bbbb2222",
    },
    {
      name: "updates refused (not applied)",
      input: { text: "They live in York now.", updates: "mem_aaaa1111", how: "corrected" },
      structured: { stored: true, reason: "minted", id: "mem_bbbb2222", settled: { ok: false, applied: false, path: "belief", reason: "belief", detail: PROSE } },
      step: { tool: "remember", ok: true, summary: "They live in York now.", note: DEMO_STEP_WORDS.updateRefused },
      shows: "mem_bbbb2222",
    },
    {
      name: "text with a settle beside it",
      input: { text: "They live in York now.", settle: { holds: "mem_bbbb2222", over: "mem_aaaa1111", how: "changed" } },
      structured: { stored: true, reason: "minted", id: "mem_bbbb2222", settle: { ok: true, pair: "ctr_1", how: "changed", holds: "mem_bbbb2222", over: "mem_aaaa1111", faded: { id: "mem_aaaa1111", before: 0.4, after: 0.2 }, archived: null, closed: [] } },
      step: { tool: "remember", ok: true, summary: "They live in York now.", replaced: "mem_aaaa1111", settled: "faded" },
      shows: "mem_bbbb2222",
    },
    {
      name: "text with a settle refused beside it",
      input: { text: "They live in York now.", settle: { holds: "x", over: "y", how: "changed" } },
      structured: { stored: true, reason: "minted", id: "mem_bbbb2222", settle: { ok: false, reason: "unknown-memory", detail: PROSE } },
      step: { tool: "remember", ok: true, summary: "They live in York now.", note: DEMO_STEP_WORDS.settleMissing },
      shows: "mem_bbbb2222",
    },
    {
      name: "TRY5: text with a settle already made beside it: the note says up to date",
      input: { text: "They live in York now.", settle: { holds: "mem_bbbb2222", over: "mem_aaaa1111", how: "corrected" } },
      states: { mem_aaaa1111: "corrected" },
      structured: { stored: true, reason: "minted", id: "mem_bbbb2222", settle: { ok: false, reason: "already-settled", detail: PROSE } },
      step: { tool: "remember", ok: true, summary: "They live in York now.", note: DEMO_STEP_WORDS.settleUpToDate },
      shows: "mem_bbbb2222",
    },
    {
      name: "TRY5: updates refused as already archived: kept, the note says up to date",
      input: { text: "They live in York now.", updates: "mem_aaaa1111" },
      states: { mem_aaaa1111: "corrected" },
      structured: { stored: true, reason: "minted", id: "mem_bbbb2222", settled: { ok: false, reason: "archived", detail: PROSE } },
      step: { tool: "remember", ok: true, summary: "They live in York now.", note: DEMO_STEP_WORDS.updateUpToDate },
      shows: "mem_bbbb2222",
    },
    {
      name: "updates refused otherwise: kept, the older one couldn't be updated",
      input: { text: "They live in York now.", updates: "mem_aaaa1111" },
      structured: { stored: true, reason: "minted", id: "mem_bbbb2222", settled: { ok: false, reason: "failed", detail: PROSE } },
      step: { tool: "remember", ok: true, summary: "They live in York now.", note: DEMO_STEP_WORDS.updateRefused },
      shows: "mem_bbbb2222",
    },
    {
      name: "remark-only",
      input: { remark: { id: "mem_aaaa1111", about: "us", why: "x" } },
      structured: { stored: false, reason: "remark-only", remark: { ok: true, id: "mem_aaaa1111", note: PROSE } },
      step: { tool: "remember", ok: true, summary: "changed who a memory is about: They used to live in Leeds." },
      shows: "mem_aaaa1111",
    },
    { name: "remark-only refused", ok: false, input: { remark: { id: "mem_aaaa1111" } }, structured: { stored: false, reason: "remark-only", remark: { ok: false, reason: "not-shown-or-gone", detail: PROSE } }, step: { tool: "remember", ok: false, summary: DEMO_STEP_WORDS.remarkFailed } },
    {
      name: "feelings-now-only",
      input: { feelingsNow: ["mem_aaaa1111: owner: wistful (mild) — moved on"] },
      structured: { stored: false, reason: "feelings-now-only", feelingsNow: { recorded: 1, results: [{ id: "mem_aaaa1111", ok: true, reason: "recorded-later" }] } },
      step: { tool: "remember", ok: true, summary: "noted how it feels now: They used to live in Leeds." },
      shows: "mem_aaaa1111",
    },
    { name: "feelings-now-only refused", ok: false, structured: { stored: false, reason: "feelings-now-only", feelingsNow: { recorded: 0, results: [{ id: "mem_aaaa1111", ok: false, reason: "not-shown-or-gone", detail: PROSE }] } }, step: { tool: "remember", ok: false, summary: DEMO_STEP_WORDS.feelingNowFailed } },
    { name: "core-only: ignored", structured: { stored: false, reason: "core-only", core: { ok: true, reason: "kept", id: "mem_aaaa1111", note: PROSE } }, step: null },
    { name: "core-only refused: ignored", ok: false, structured: { stored: false, reason: "core-only", core: { ok: false, reason: "not-core", detail: PROSE } }, step: null },
    { name: "remove-only: ignored", structured: { stored: false, reason: "remove-only", remove: { ok: true } }, step: null },
    { name: "remove sent through remember (this host): refused in delete's words", ok: false, input: { remove: { id: "mem_aaaa1111" } }, structured: { tool: "remember", stored: false, reason: "remove-moved", detail: PROSE }, step: { tool: "remember", ok: false, summary: DEMO_STEP_WORDS.deleteFailed } },
  ];

  for (const c of cases) {
    test(c.name, () => {
      const out = run(c.structured, c.input ?? {}, c.ok ?? true, "remember", c.states ?? {});
      if (c.step === null) {
        assert.deepEqual(out, [], "no step");
        return;
      }
      assert.equal(out.length, 1);
      assert.deepEqual(out[0]!.step, c.step);
      assert.equal(out[0]!.shows, c.shows ?? null);
      // Never the engine's prose, the session, or an id the panel doesn't list, in a step.
      const said = JSON.stringify(out[0]!.step);
      assert.ok(!said.includes("sess-secret") && !said.includes("no memory") && !said.includes("mem_cccc3333") && !said.includes("mem_zzzz9999") && !said.includes("mem_dddd4444"), said);
      // The outcome: codes and ids only.
      const o = JSON.stringify(out[0]!.outcome);
      assert.ok(!o.includes("sess-secret") && !o.includes("no memory") && !o.includes("Leeds") && !o.includes("York"), o);
      for (const id of out[0]!.outcome.ids) assert.match(id, /^mem_[0-9a-z]+$/);
    });
  }

  test("an outcome's whitelist: tool, ok, stored, reason, settle and updates codes, the ids the engine named", () => {
    const out = run({ stored: true, reason: "minted", id: "mem_bbbb2222", settled: { ok: true, pair: "ctr_1", how: "changed", over: "mem_aaaa1111", note: PROSE }, neighbours: [{ id: "mem_eeee5555", title: "x" }], neighboursHint: PROSE }, { text: "They live in York now.", updates: "mem_aaaa1111" });
    assert.deepEqual(out[0]!.outcome, { tool: "remember", ok: true, stored: true, reason: "minted", updates: { ok: true, how: "changed" }, ids: ["mem_bbbb2222", "mem_aaaa1111"] });
    const failed = run({ stored: false, reason: "settle-only", settle: { ok: false, reason: "unknown-memory", detail: PROSE } }, { settle: { holds: "mem_ffff6666", over: "mem_gggg7777" } }, false);
    assert.deepEqual(failed[0]!.outcome, { tool: "remember", ok: false, stored: false, reason: "settle-only", settle: { ok: false, reason: "unknown-memory" }, ids: [] }, "the model's own ids are never taken as touched");
  });
});

describe("TRY3 3: through the doors", () => {
  test("a settle the engine refuses, an update it holds, a core decision: what the visitor sees", async () => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(remember({ text: "They collect brass door knockers." }), reply("Knockers!"));
    const one = await v.say("I collect brass door knockers.");
    const id = kept(one.body)[0]!.id;

    r.model.push(settle(id, "mem_000000000000", "corrected"), remember({ text: "They are learning the harpsichord.", updates: id }), () => ({ tool: { name: "remember", input: { core: { id, decision: "keep", why: "x" } } } }), reply("Noted."));
    const two = await v.say("Also the harpsichord.", { debug: true });
    assert.equal(two.status, 200, JSON.stringify(two.body));
    const steps = stepsOf(two.body) as (DemoStep & { outcome?: DemoStepOutcome })[];
    assert.deepEqual(
      steps.map(({ outcome: _o, ...s }) => s),
      [
        { tool: "remember", ok: false, summary: DEMO_STEP_WORDS.settleMissing },
        { tool: "remember", ok: true, summary: "They are learning the harpsichord.", note: DEMO_STEP_WORDS.updateHeld },
      ],
      "the core decision has no step",
    );
    assert.equal(steps[1]!.outcome!.updates!.held, true);
    assert.equal(steps[1]!.outcome!.updates!.reason, "looks-unrelated");
    // The held one stays current on the panel.
    assert.equal(kept(two.body).find((k) => k.id === id)!.state, undefined);
    assert.doesNotMatch(JSON.stringify(two.body["steps"]), /There is no memory|looks unrelated to what you just wrote/);
  });
});

describe("TRY3 4: a forgotten memory leaves the panel, and its words leave the log at once", () => {
  test("its remember step, a settle step showing it, and the delete itself, in fixed words; ids and codes stay", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const OLD = "They keep a pet axolotl named Bramwell.";
    const NEW = "They gave Bramwell the axolotl to a friend.";
    r.model.push(remember({ text: OLD }), reply("An axolotl!"));
    const one = await v.say("I have an axolotl called Bramwell.");
    const oldId = kept(one.body)[0]!.id;
    let newId = "";
    r.model.push(
      remember({ text: NEW }),
      (req) => {
        newId = lastId(req);
        return settle(newId, oldId, "changed")(req);
      },
      reply("A good home."),
    );
    assert.equal((await v.say("I gave Bramwell to a friend.")).status, 200);
    const mid = await v.go("/demo/state");
    assert.equal(kept(mid.body).find((k) => k.id === oldId)!.state, "faded");
    assert.ok(JSON.stringify(mid.body["allSteps"]).includes(`faded: ${OLD}`));

    r.model.push(() => ({ tool: { name: "recall", input: { ids: [oldId] } } }), () => ({ tool: { name: "delete_memory", input: { id: oldId } } }), reply("Forgotten."));
    const gone = await v.say("Please forget the old axolotl note.");
    assert.equal(gone.status, 200, JSON.stringify(gone.body));
    // The turn's own answer is its steps as stored: fixed words, as a reload shows (TRY3 review).
    assert.deepEqual(stepsOf(gone.body).at(-1), { tool: "delete_memory", ok: true, summary: DEMO_STEP_WORDS.forgotOne });
    const after = await v.go("/demo/state?debug=1");
    assert.deepEqual(kept(after.body).map((k) => k.id), [newId], "the forgotten one leaves the panel");
    const said = JSON.stringify(after.body);
    assert.ok(!said.includes("pet axolotl"), "its words are nowhere in the state door: kept, marks, steps, allSteps, debug");
    const all = after.body["allSteps"] as LoggedStep[];
    assert.deepEqual(
      all.map((s) => [s.turn, s.summary]),
      [
        [1, DEMO_STEP_WORDS.forgottenSince],
        [2, NEW],
        [2, DEMO_STEP_WORDS.forgottenSince],
        [3, all[3]!.summary],
        [3, DEMO_STEP_WORDS.forgotOne],
      ],
    );
    assert.match(all[3]!.summary, /^looked through its memories: \d found$/);
    assert.equal(all[2]!.replaced, oldId, "the step keeps its shape: still a reconsolidation");
    assert.ok(all[0]!.outcome!.ids.includes(oldId), "ids and codes stay in the outcome");
    assert.deepEqual(after.body["steps"], all.filter((s) => s.turn === 3).map(({ turn: _t, outcome: _o, ...s }) => s), "the last turn's steps too");
    // And in the file: no step row holds its words.
    const db = openDb(join(tmp.root, "data", "demo", "demo.sqlite"));
    try {
      for (const t of ["step_log", "steps", "kept", "kept_marks", "kept_state", "forgotten"]) assert.ok(!JSON.stringify(db.all(`SELECT * FROM ${t}`)).includes("pet axolotl"), t);
    } finally {
      db.close();
    }
  });
});

describe("TRY3 5: the whole conversation's steps go wherever the lines go", () => {
  test("each turn appended; a new conversation shows only its own; erase; the 14-day sweep; orphans", async () => {
    const r = await rig();
    const root = join(tmp.root, "data");
    const a = new Visitor(r);
    r.model.push(remember({ text: "They grow chillies on the balcony." }), reply("Chillies!"));
    await a.say("I grow chillies.");
    r.model.push(() => ({ tool: { name: "recall", input: { question: "chillies", mode: "facts" } } }), reply("Yes, chillies."));
    await a.say("What do I grow?");
    r.model.push(reply("Sure."));
    const three = await a.say("Thanks.");
    assert.equal(three.body["turn"], 3);
    const s1 = await a.go("/demo/state");
    assert.deepEqual((s1.body["allSteps"] as LoggedStep[]).map((s) => [s.turn, s.tool]), [
      [1, "remember"],
      [2, "recall"],
    ]);
    assert.deepEqual(s1.body["steps"], [], "the old field: the last turn's, which had none");

    // A new conversation: its opener is turn 0, and the last conversation's steps don't show.
    r.model.push(() => ({ tool: { name: "recall", input: { question: "balcony", mode: "facts" } } }), reply("Back again. How are the chillies?"));
    assert.equal((await a.go("/demo/new", {})).status, 200);
    assert.deepEqual(((await a.go("/demo/state")).body["allSteps"] as LoggedStep[]).map((s) => [s.turn, s.tool]), [[0, "recall"]]);
    assert.equal(count(root, "step_log"), 3);

    // Erase: at once.
    assert.equal((await a.go("/demo/erase", {})).body["erased"], true);
    assert.equal(count(root, "step_log"), 0);
    assert.equal(count(root, "kept_state"), 0);

    // The sweep: 14 days after.
    const b = new Visitor(r);
    r.model.push(remember({ text: "They are reading Middlemarch." }), reply("Middlemarch!"));
    const kb = await b.say("I'm reading Middlemarch.");
    r.model.push(remember({ text: "They finished Middlemarch.", updates: kept(kb.body)[0]!.id }), reply("Finished!"));
    await b.say("Finished it.");
    assert.equal(count(root, "step_log"), 2);
    assert.equal(count(root, "kept_state"), 1);
    r.clock.at += DEMO_KEEP_MS + 1;
    await r.app.demo!.sweep();
    assert.equal(count(root, "step_log"), 0);
    assert.equal(count(root, "kept_state"), 0);

    // Orphans (a visitor row lost): the sweep takes their steps and states.
    const db = openDb(join(root, "demo", "demo.sqlite"));
    try {
      db.run("INSERT INTO step_log (person_id, conversation, turn, n, step, outcome, shows, at) VALUES ('ghost', 1, 1, 0, '{}', '{}', NULL, ?)", r.clock.at);
      db.run("INSERT INTO kept_state (person_id, memory_id, state, by, at) VALUES ('ghost', 'mem_x', 'faded', NULL, ?)", r.clock.at);
    } finally {
      db.close();
    }
    await r.app.demo!.sweep();
    assert.equal(count(root, "step_log"), 0);
    assert.equal(count(root, "kept_state"), 0);
  });

  test("a demo file made by f54dc79d (live 12-16) opens: the new tables come, the old rows stay", async () => {
    const old = readFileSync(join(import.meta.dirname, "fixtures", "demo-schema-f54dc79d.sql"), "utf8");
    const r = await rig((dataRoot) => {
      mkdirSync(join(dataRoot, "demo"), { recursive: true });
      const db = openDb(join(dataRoot, "demo", "demo.sqlite"), { wal: true });
      try {
        db.exec(old);
        db.run("INSERT INTO steps (person_id, conversation, steps, at) VALUES ('someone', 1, '[]', 1)");
      } finally {
        db.close();
      }
    });
    const v = new Visitor(r);
    r.model.push(remember({ text: "They have played the oud since their grandfather taught them in Aleppo." }), reply("The oud!"));
    const one = await v.say("I play the oud.");
    assert.equal(one.status, 200, JSON.stringify(one.body));
    const state = await v.go("/demo/state?debug=1");
    assert.equal((state.body["allSteps"] as LoggedStep[]).length, 1);
    assert.equal(kept(state.body)[0]!.debug!["kind"], "fact");
  });
});

describe("TRY3 review: forgetting holds whatever happens to the turn; states only move up; ids as the engine reads them", () => {
  /** The visitor's own store, through the app (the only visitor in these tests). */
  const storeOf = (r: Rig): string => {
    const db = openDb(join(tmp.root, "data", "demo", "demo.sqlite"));
    try {
      return db.get<{ store_id: string }>("SELECT store_id FROM visitors")!.store_id;
    } finally {
      db.close();
    }
  };
  /** No demo table but the chat's own lines, and nothing the state door answers beside them, holds `words`. */
  const nowhere = async (v: Visitor, words: string): Promise<void> => {
    const { lines: _lines, ...rest } = (await v.go("/demo/state?debug=1")).body;
    const said = JSON.stringify(rest);
    assert.ok(!said.includes(words), `the state door: ${said.slice(0, 400)}`);
    const db = openDb(join(tmp.root, "data", "demo", "demo.sqlite"));
    try {
      for (const t of ["step_log", "steps", "kept", "kept_marks", "kept_state", "forgotten"]) assert.ok(!JSON.stringify(db.all(`SELECT * FROM ${t}`)).includes(words), t);
    } finally {
      db.close();
    }
  };

  test("1a: a delete, then the next model call throws: the words go anyway, and a retry stays clean", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const WORDS = "They keep a tortoise called Mabel Fortescue.";
    r.model.push(remember({ text: WORDS }), reply("A tortoise!"));
    const id = kept((await v.say("I have a tortoise called Mabel Fortescue.")).body)[0]!.id;
    r.model.push(
      () => ({ tool: { name: "recall", input: { ids: [id] } } }),
      () => ({ tool: { name: "delete_memory", input: { id } } }),
      () => {
        throw new Error("upstream 529");
      },
    );
    const failed = await v.say("Forget the tortoise.");
    assert.equal(failed.status, 500, JSON.stringify(failed.body));
    await nowhere(v, "Mabel Fortescue");
    const logged = (await v.go("/demo/state")).body["allSteps"] as LoggedStep[];
    assert.deepEqual(logged.map((s) => [s.turn, s.tool, s.summary]), [
      [1, "remember", DEMO_STEP_WORDS.forgottenSince],
      [2, "recall", logged[1]!.summary],
      [2, "delete_memory", DEMO_STEP_WORDS.forgotOne],
    ]);
    // The retry: the delete is refused (already held), and nothing comes back.
    r.model.push(() => ({ tool: { name: "delete_memory", input: { id } } }), reply("It's gone."));
    const retry = await v.say("Forget the tortoise.");
    assert.equal(retry.status, 200, JSON.stringify(retry.body));
    await nowhere(v, "Mabel Fortescue");
  });

  test("1a: the spend cap reached mid-turn (OverCap): what was answered is noted", async () => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(remember({ text: "They are teaching their parrot Augustin to whistle Mozart." }), reply("Mozart!"));
    const id = kept((await v.say("My parrot Augustin whistles Mozart.")).body)[0]!.id;
    r.model.push(
      () => ({ tool: { name: "recall", input: { ids: [id] } } }),
      () => ({ tool: { name: "delete_memory", input: { id } } }),
      () => {
        throw new OverCap();
      },
    );
    const capped = await v.say("Forget Augustin.");
    assert.equal(capped.status, 503, JSON.stringify(capped.body));
    await nowhere(v, "Augustin");
  });

  test("1b: a listed memory the store holds for deletion leaves at the next turn, however it was deleted", async () => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(remember({ text: "They are building a canoe named Wendeline in the garage." }), reply("A canoe!"));
    const id = kept((await v.say("I'm building a canoe called Wendeline.")).body)[0]!.id;
    // Deleted behind the demo's back: straight through the engine, as a turn the demo never saw.
    await r.app.tenants.withTenant(storeOf(r), {}, (t, server) =>
      t.serial(async () => {
        const woke = (await server.call("wake", { night: true })) as unknown as { structuredContent: { session: string } };
        const session = woke.structuredContent.session;
        await server.call("recall", { session, ids: [id] });
        const out = (await server.call("delete_memory", { session, id })) as unknown as { structuredContent: { ok: boolean } };
        assert.equal(out.structuredContent.ok, true);
      }),
    );
    r.model.push(reply("How's the varnish going?"));
    assert.equal((await v.say("Still sanding.")).status, 200);
    await nowhere(v, "Wendeline");
  });

  test("2: a replaced memory a later settle fades stays replaced, out of the wake and the move", async () => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(remember({ text: "They are planning a trip to Lisbon in May with their sister." }), reply("Lisbon!"));
    const a = kept((await v.say("Lisbon in May with my sister.")).body)[0]!.id;
    let b = "";
    r.model.push(
      remember({ text: "They are planning a trip to Lisbon in June with their sister, not May.", updates: a }),
      (req) => {
        b = lastId(req);
        return { text: "June, then." };
      },
    );
    const two = await v.say("Actually June.");
    assert.equal(kept(two.body).find((k) => k.id === a)!.state, "replaced");
    let c = "";
    r.model.push(
      remember({ text: "They booked the Lisbon trip with their sister for June." }),
      (req) => {
        c = lastId(req);
        return settle(c, a, "changed", "booked")(req);
      },
      reply("Booked!"),
    );
    const three = await v.say("We booked Lisbon!");
    assert.equal(three.status, 200, JSON.stringify(three.body));
    const steps = stepsOf(three.body);
    assert.ok(steps[1]!.ok, "the engine took the settle");
    const A = kept(three.body).find((k) => k.id === a)!;
    assert.deepEqual([A.state, A.stateBy], ["replaced", b], "never back down to faded");
    r.model.push(reply("Hello again."));
    assert.equal((await v.go("/demo/new", {})).status, 200);
    const wake = r.model.requests.at(-1)!.system.map((x) => x.text).join("\n");
    assert.ok(!wake.includes(`(id ${a})`), "not carried in as current");
    assert.ok(wake.includes(`(id ${c})`));
  });

  test("3: delete_memory with spaces around the id: the engine deletes it, and so does the panel", async () => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(remember({ text: "They knit socks for their neighbour Thaddeus every winter." }), reply("Socks!"));
    const id = kept((await v.say("I knit socks for Thaddeus.")).body)[0]!.id;
    r.model.push(() => ({ tool: { name: "recall", input: { ids: [id] } } }), () => ({ tool: { name: "delete_memory", input: { id: `  ${id} ` } } }), reply("Forgotten."));
    const gone = await v.say("Forget the socks.");
    assert.equal(gone.status, 200, JSON.stringify(gone.body));
    assert.equal(stepsOf(gone.body).at(-1)!.ok, true);
    await nowhere(v, "Thaddeus");
  });

  test("a memory the wake carried in, then forgotten: its words leave the stored wake and the next turn's prompt", async () => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(remember({ text: "They keep bees on the roof of their flat in Gdansk." }), reply("Bees!"));
    const id = kept((await v.say("I keep bees on my roof in Gdansk.")).body)[0]!.id;
    r.model.push(reply("Hello again."));
    assert.equal((await v.go("/demo/new", {})).status, 200);
    assert.ok(r.model.requests.at(-1)!.system.map((x) => x.text).join("\n").includes(`(id ${id})`), "carried in");
    r.model.push(() => ({ tool: { name: "recall", input: { ids: [id] } } }), () => ({ tool: { name: "delete_memory", input: { id } } }), reply("Forgotten."));
    const gone = await v.say("Forget the bees.");
    assert.equal(gone.status, 200, JSON.stringify(gone.body));
    assert.equal(stepsOf(gone.body).at(-1)!.ok, true);
    await nowhere(v, "Gdansk");
    const db = openDb(join(tmp.root, "data", "demo", "demo.sqlite"));
    try {
      assert.ok(!JSON.stringify(db.all("SELECT wake FROM visitors")).includes("Gdansk"), "the stored wake");
    } finally {
      db.close();
    }
    r.model.push(reply("What else is new?"));
    assert.equal((await v.say("Anything else?")).status, 200);
    assert.ok(!r.model.requests.at(-1)!.system.map((x) => x.text).join("\n").includes("Gdansk"), "the next turn's prompt");
  });

  test("4 and 5: the uncached block is capped, and names what the wake carried in that is no longer current", async () => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(remember({ text: "They play chess with their grandfather Ignatius on Sundays." }), reply("Chess!"));
    const old = kept((await v.say("Chess with my grandfather on Sundays.")).body)[0]!.id;
    r.model.push(reply("Hello again."));
    assert.equal((await v.go("/demo/new", {})).status, 200);
    // Forty listed memories of this conversation, long ones (rows in the panel only: the block is built from it).
    const db = openDb(join(tmp.root, "data", "demo", "demo.sqlite"));
    try {
      const person = db.get<{ person_id: string }>("SELECT person_id FROM visitors")!.person_id;
      for (let i = 0; i < 40; i++) db.run("INSERT INTO kept (person_id, memory_id, text, at) VALUES (?, ?, ?, ?)", person, `mem_cap${String(i).padStart(4, "0")}`, `Item ${String(i)}: ${"a long kept sentence about them. ".repeat(12)}`, r.clock.at + i);
    } finally {
      db.close();
    }
    r.model.push(remember({ text: "They play chess with their grandfather Ignatius on Saturdays now.", updates: old }), reply("Saturdays."));
    assert.equal((await v.say("Saturdays now.")).status, 200);
    const block = r.model.requests.filter((q) => q.tools.length > 0).at(-2)!.system.at(-1)!;
    assert.equal(block.cache, false);
    assert.ok(Buffer.byteLength(block.text, "utf8") <= 8 * 1024 + 200, `capped: ${String(Buffer.byteLength(block.text, "utf8"))} B`);
    const listed = block.text.match(/\(id mem_cap\d+\)/g) ?? [];
    assert.ok(listed.length > 0 && listed.length <= 30);
    assert.ok(block.text.includes("(id mem_cap0039)"), "the newest are the ones kept");
    assert.ok(!block.text.includes("(id mem_cap0000)"));
    // The next turn: the chess memory the wake carried in is now replaced, and says so.
    r.model.push(reply("Good luck."));
    assert.equal((await v.say("Wish me luck.")).status, 200);
    const next = r.model.requests.at(-1)!.system.at(-1)!.text;
    assert.ok(next.includes(`no longer current (replaced by `) && next.includes(`id ${old}`), next.slice(-400));
  });

  test("8: /demo/turn answers its steps as stored: live and a reload say the same words, and a forgotten memory's in neither", async () => {
    const r = await rig();
    const v = new Visitor(r);
    // A turn that keeps a memory and then forgets it.
    let fresh = "";
    r.model.push(
      remember({ text: "They named their sourdough starter Bartholomew Crumb." }),
      (req) => {
        fresh = lastId(req);
        return { tool: { name: "recall", input: { ids: [fresh] } } };
      },
      () => ({ tool: { name: "delete_memory", input: { id: fresh } } }),
      reply("Forgotten, as you asked."),
    );
    const one = await v.say("Keep my starter's name. Actually, no, forget it.", { debug: true });
    assert.equal(one.status, 200, JSON.stringify(one.body));
    // A turn that forgets a memory an earlier step quoted.
    r.model.push(remember({ text: "They are learning the Welsh word for every bird they see, starting with drudwen." }), reply("Drudwen!"));
    const two = await v.say("I'm learning Welsh bird names.");
    const id = kept(two.body).at(-1)!.id;
    r.model.push(() => ({ tool: { name: "recall", input: { ids: [id] } } }), () => ({ tool: { name: "delete_memory", input: { id } } }), reply("Forgotten."));
    const three = await v.say("Forget the Welsh birds.", { debug: true });
    assert.equal(three.status, 200, JSON.stringify(three.body));
    const reload = (await v.go("/demo/state?debug=1")).body["allSteps"] as LoggedStep[];
    for (const [answer, turn] of [[one, 1], [three, 3]] as const) {
      assert.deepEqual(stepsOf(answer.body), reload.filter((s) => s.turn === turn).map(({ turn: _t, ...s }) => s), `turn ${String(turn)}: live = reload`);
      const said = JSON.stringify(answer.body["steps"]);
      assert.ok(!said.includes("Bartholomew") && !said.includes("drudwen"), said);
    }
    assert.ok(!JSON.stringify(reload).includes("Bartholomew") && !JSON.stringify(reload).includes("drudwen"));
    assert.equal(stepsOf(one.body)[0]!.summary, DEMO_STEP_WORDS.forgottenSince);
    assert.equal(stepsOf(one.body).at(-1)!.summary, DEMO_STEP_WORDS.forgotOne);
  });

  test("6: the engine's own level hints ask for a level on every feeling, ordinary included", async () => {
    const { LEVEL_HINT, NOW_LEVEL_HINT } = await import("../../src/adapters/mcp/server-args.js");
    const { LEVEL_ASK_CLAUSE } = await import("../../src/core/store/feelings.js");
    for (const t of [LEVEL_HINT, NOW_LEVEL_HINT]) assert.match(t, /\(faint, mild, ordinary, strong, overwhelming\)/);
    assert.match(LEVEL_ASK_CLAUSE, /ordinary included/);
  });
});

describe("TRY3 6: debug", () => {
  test("raw fields per kept item and a structured outcome per step, after a reload; nothing without the flag; never the session or another visitor's", async () => {
    const r = await rig();
    const a = new Visitor(r);
    const b = new Visitor(r);
    r.model.push(remember({ text: "They swim in the lido at dawn.", salience: 0.6, feelings: ["owner: joyful (strong)"], kind: "fact" }), reply("The lido!"));
    const one = await a.say("I swim at the lido at dawn.", { debug: true });
    const session = /Session id for this conversation: (\S+)/.exec(r.model.requests.at(-1)!.system.map((s) => s.text).join("\n"))![1]!;
    const k = kept(one.body)[0]!;
    const d = k.debug!;
    assert.equal(d["id"], k.id);
    for (const f of ["kind", "saidBy", "salience", "claimed", "claimedDefault", "novelty", "emotional", "weight", "feelings", "strengthToday", "stability", "uses", "fade", "supersededBy", "archived", "archivedReason", "held", "statusMark", "state"]) assert.ok(f in d, f);
    assert.equal(d["salience"], 0.6);
    assert.equal(d["claimed"], 0.6);
    assert.equal(d["claimedDefault"], false);
    assert.equal(d["archived"], false);
    assert.ok(typeof d["stability"] === "number" && (d["stability"] as number) > 0);
    assert.deepEqual((d["feelings"] as { word: string; level: string }[]).map((f) => [f.word, f.level]), [["joyful", "strong"]]);
    const step = (stepsOf(one.body)[0] as DemoStep & { outcome: DemoStepOutcome }).outcome;
    assert.deepEqual(step, { tool: "remember", ok: true, stored: true, reason: "minted", ids: [k.id] });

    // Without the flag: none of it.
    const plain = await a.go("/demo/state");
    assert.equal(kept(plain.body)[0]!.debug, undefined);
    assert.ok((plain.body["allSteps"] as LoggedStep[]).every((s) => s.outcome === undefined));
    // After a reload, with it: the stored outcome.
    const reload = await a.go("/demo/state?debug=1");
    assert.deepEqual((reload.body["allSteps"] as LoggedStep[])[0]!.outcome, step);
    assert.ok(!JSON.stringify(reload.body).includes(session), "never the session");

    // Another visitor's debug state: only their own.
    r.model.push(() => ({ tool: { name: "remember", input: { text: "They are thinking about the lido.", about: "owner", updates: k.id } } }), reply("Maybe."));
    const bb = await b.say("The lido, maybe.", { debug: true });
    assert.equal(bb.status, 200, JSON.stringify(bb.body));
    const bs = await b.go("/demo/state?debug=1");
    const said = JSON.stringify(bb.body) + JSON.stringify(bs.body);
    assert.ok(!said.includes(k.id), "A's memory id never shows in B's answers");
    assert.ok(!said.includes("at dawn"));
  });
});
