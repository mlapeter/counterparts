/**
 * TRY4 (2026-12-16, ROADMAP's live walk at 18:00): /try/ round 2. Through the real doors (`/demo/turn`, `/demo/new`,
 * `/demo/state`, `/demo/erase`) with a scripted model and the real engine.
 *
 *   1. A recall's step counts what it DELIVERED, on every path: an address recall (`ids`, `handle`) answers `memories`,
 *      not `ids`, so every one said "0 found" (the walk: "0 found", then two deletes of memories it had just shown).
 *   2. The delete guard (`not-shown`: a memory carried in must be shown in this conversation first) is a neutral step
 *      in its own words, not a red "couldn't forget that"; the frame says to recall it first.
 *   3. A forgotten memory leaves a wordless row: `forgotten`, `{ at, turn? }`, gone wherever the visitor's rows go.
 *
 * Hermetic: a temp root per test, removed after; a stub spawner; every word is invented.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { openDb } from "../../src/core/store/db.js";
import { createApp } from "../src/app.js";
import type { App } from "../src/app.js";
import { DEMO_FRAME, DEMO_KEEP_MS, DEMO_STEP_WORDS, demoStepsFull, recallDelivered, solveProof } from "../src/demo.js";
import type { DemoStep, DemoStepOutcome } from "../src/demo.js";
import { memoryMailer } from "../src/egress.js";
import { NO_USAGE, ScriptedModel } from "../src/model.js";
import type { ModelRequest } from "../src/model.js";
import type { TurnResult } from "../src/turn.js";
import { listen, tempRoot } from "./helpers.js";

const SITE = "https://counterparts.ai";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("try4");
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
  root: string;
}

async function rig(): Promise<Rig> {
  const clock = { at: Date.UTC(2026, 11, 16, 18) };
  const model = new ScriptedModel();
  const dataRoot = join(tmp.root, "data");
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
  return { app, base, model, clock, root: dataRoot };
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

type Kept = { id: string; text: string };
type Script = (req: ModelRequest) => { text?: string; tool?: { name: string; input: Record<string, unknown> } };
type Forgotten = { at: number; turn?: number };

const remember = (text: string): Script => () => ({ tool: { name: "remember", input: { text, about: "owner" } } });
const recall = (input: Record<string, unknown>): Script => () => ({ tool: { name: "recall", input } });
const forget = (id: string | (() => string)): Script => () => ({ tool: { name: "delete_memory", input: { id: typeof id === "string" ? id : id() } } });
const reply = (text: string): Script => () => ({ text });
const kept = (b: Record<string, unknown>): Kept[] => b["kept"] as Kept[];
const stepsOf = (b: Record<string, unknown>): (DemoStep & { outcome?: DemoStepOutcome })[] => b["steps"] as (DemoStep & { outcome?: DemoStepOutcome })[];
const forgottenOf = (b: Record<string, unknown>): Forgotten[] => b["forgotten"] as Forgotten[];
const count = (dataRoot: string, table: string): number => {
  const db = openDb(join(dataRoot, "demo", "demo.sqlite"));
  try {
    return db.get<{ n: number }>(`SELECT count(*) AS n FROM ${table}`)?.n ?? -1;
  } finally {
    db.close();
  }
};

/** Five memories, two of them about the canal (a word in every memory of a store this small matches nothing: see the PR). */
const FIVE = [
  "They row on the canal before work.",
  "Their flat looks over the canal locks.",
  "They are learning Portuguese from a podcast.",
  "Their cat Ottoline sleeps in the bread bin.",
  "They bake sourdough on Sundays.",
];

async function fiveKept(r: Rig, v: Visitor): Promise<string[]> {
  r.model.push(...FIVE.map(remember), reply("Lots to know."));
  const one = await v.say("Canal rowing, the locks, Portuguese, Ottoline, sourdough.");
  assert.equal(one.status, 200, JSON.stringify(one.body));
  const ids = kept(one.body).map((k) => k.id);
  assert.equal(ids.length, 5);
  return ids;
}

describe("TRY4 1: a recall's step counts what it delivered, on every path", () => {
  test("a question over two kept memories says 2 found; ids, handle and meaning count theirs; nothing found says 0", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const ids = await fiveKept(r, v);
    const look = async (input: Record<string, unknown>): Promise<DemoStep & { outcome?: DemoStepOutcome }> => {
      r.model.push(recall(input), reply("Here's what I have."));
      const t = await v.say("What do you remember?", { debug: true });
      assert.equal(t.status, 200, JSON.stringify(t.body));
      const steps = stepsOf(t.body);
      assert.equal(steps.length, 1);
      return steps[0]!;
    };

    const facts = await look({ question: "canal", mode: "facts" });
    assert.equal(facts.summary, 'looked for "canal": 2 found');
    assert.deepEqual([...facts.outcome!.ids].sort(), [ids[0]!, ids[1]!].sort());

    // An address recall answers `memories`, never `ids`: this said "0 found" before TRY4.
    const byIds = await look({ ids: [ids[2]!, ids[3]!, ids[4]!] });
    assert.equal(byIds.summary, "looked through its memories: 3 found");
    assert.deepEqual([...byIds.outcome!.ids].sort(), [ids[2]!, ids[3]!, ids[4]!].sort(), "the debug outcome names what it showed");
    for (const s of [byIds]) assert.ok(!JSON.stringify({ ...s, outcome: undefined }).includes("mem_"), "no id in the step itself");

    const byHandle = await look({ handle: ids[3]! });
    assert.equal(byHandle.summary, "looked through its memories: 1 found");
    assert.deepEqual(byHandle.outcome!.ids, [ids[3]!]);

    const meaning = await look({ question: "canal", mode: "meaning" });
    assert.match(meaning.summary, /^looked for "canal": [1-9]\d* found$/, "meaning counts the memories its answer shows");
    assert.equal(meaning.summary, `looked for "canal": ${String(meaning.outcome!.ids.length)} found`);

    const none = await look({ question: "zorbulent fern", mode: "facts" });
    assert.equal(none.summary, 'looked for "zorbulent fern": 0 found');
    assert.deepEqual(none.outcome!.ids, []);


    // A reload says the same.
    const all = (await v.go("/demo/state")).body["allSteps"] as DemoStep[];
    assert.deepEqual(
      all.filter((s) => s.tool === "recall").map((s) => s.summary),
      [facts, byIds, byHandle, meaning, none].map((s) => s.summary),
    );
  });
});

describe("TRY4 2: the delete guard is a neutral step, not a failure", () => {
  test("a forget in a new conversation of a memory carried in: the guard's words, then the look-up, then the forget", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const KEEP = "They are saving for a narrowboat called the Wrenna.";
    r.model.push(remember(KEEP), reply("A narrowboat!"));
    const one = await v.say("I'm saving for a narrowboat, the Wrenna.");
    const id = kept(one.body)[0]!.id;

    r.model.push(reply("Back again. How's the boat fund?"));
    assert.equal((await v.go("/demo/new", {})).status, 200);
    // What a model does without the frame's hint: deletes first, is turned back, recalls, deletes again.
    r.model.push(forget(id), recall({ ids: [id] }), forget(id), reply("Done, I've forgotten the narrowboat."));
    const two = await v.say("Please forget the narrowboat.");
    assert.equal(two.status, 200, JSON.stringify(two.body));
    assert.deepEqual(stepsOf(two.body), [
      { tool: "delete_memory", ok: false, neutral: true, summary: DEMO_STEP_WORDS.deleteNotShown },
      { tool: "recall", ok: true, summary: "looked through its memories: 1 found" },
      { tool: "delete_memory", ok: true, summary: DEMO_STEP_WORDS.forgotOne },
    ]);
    assert.equal(DEMO_STEP_WORDS.deleteNotShown, "had to look it up first, to be sure which memory");
    assert.deepEqual(kept(two.body), [], "it was forgotten");
    // The same after a reload, with the guard's code in the outcome.
    const state = await v.go("/demo/state?debug=1");
    const logged = state.body["allSteps"] as (DemoStep & { outcome: DemoStepOutcome })[];
    assert.equal(logged[0]!.neutral, true);
    assert.equal(logged[0]!.outcome.reason, "not-shown");
  });

  test("an undo turned back by the same guard stays a failure; any other refusal stays a failure", () => {
    const call = (input: Record<string, unknown>, structured: Record<string, unknown>): TurnResult => ({
      text: "",
      usage: NO_USAGE,
      ended: "end_turn" as TurnResult["ended"],
      calls: [{ name: "delete_memory", input, ok: false, result: "", structured }],
    });
    const [undo] = demoStepsFull(call({ id: "mem_0123456789ab", undo: true }, { ok: false, reason: "not-shown" }));
    assert.deepEqual(undo!.step, { tool: "delete_memory", ok: false, summary: DEMO_STEP_WORDS.deleteFailed });
    const [other] = demoStepsFull(call({ id: "mem_0123456789ab" }, { ok: false, reason: "unknown-id" }));
    assert.deepEqual(other!.step, { tool: "delete_memory", ok: false, summary: DEMO_STEP_WORDS.deleteFailed });
    const [guard] = demoStepsFull(call({ id: "mem_0123456789ab" }, { ok: false, reason: "not-shown" }));
    assert.deepEqual(guard!.step, { tool: "delete_memory", ok: false, neutral: true, summary: DEMO_STEP_WORDS.deleteNotShown });
  });

  test("the frame says to recall a memory before deleting it (carried in or just kept: the guard wants a recall in this conversation)", () => {
    assert.ok(
      DEMO_FRAME.includes(
        "If they ask you to forget something, do it with delete_memory and tell them it's done. delete_memory only takes a memory a recall has shown you in this conversation (carrying it in or keeping it isn't enough), so if no recall has shown it to you here yet, recall it by its id first, then delete it.",
      ),
    );
  });

  test("the frame says a changed memory's earlier version stays on file: only delete_memory makes one go", () => {
    assert.ok(DEMO_FRAME.includes("The earlier version stays on file, marked as replaced: after a change, never say the old one is gone, deleted or forgotten. Only delete_memory makes a memory go."));
    assert.ok(DEMO_FRAME.includes("The wrong one stays on file, marked as corrected, so don't say it's gone."));
  });
});

describe("TRY4 3: a forgotten memory leaves a wordless row", () => {
  test("the forget leaves `forgotten` {at, turn} and no words; an undo takes it back; a new conversation drops the turn", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const GONE = "They keep a jar of buttons from their grandmother Philippa.";
    const STAYS = "They mend their own bicycle.";
    r.model.push(remember(GONE), remember(STAYS), reply("Buttons and bikes."));
    const one = await v.say("My grandma's buttons, and I fix my bike.");
    assert.deepEqual(forgottenOf(one.body), [], "nothing forgotten yet");
    const gone = kept(one.body)[0]!.id;

    r.model.push(recall({ ids: [gone] }), forget(gone), reply("Forgotten."));
    const two = await v.say("Forget the buttons, please.");
    assert.equal(two.status, 200, JSON.stringify(two.body));
    assert.deepEqual(forgottenOf(two.body), [{ at: r.clock.at, turn: 2 }]);
    for (const f of forgottenOf(two.body)) assert.deepEqual(Object.keys(f).sort(), ["at", "turn"], "no id, no text");
    assert.deepEqual(kept(two.body).map((k) => k.text), [STAYS]);

    const state = await v.go("/demo/state?debug=1");
    assert.deepEqual(forgottenOf(state.body), forgottenOf(two.body), "the state door says the same");
    const said = JSON.stringify(state.body);
    assert.ok(!said.includes("Philippa"), "its words are nowhere in the state door");
    const db = openDb(join(r.root, "demo", "demo.sqlite"));
    try {
      for (const t of ["forgotten", "kept", "kept_marks", "kept_state", "step_log", "steps"]) assert.ok(!JSON.stringify(db.all(`SELECT * FROM ${t}`)).includes("Philippa"), t);
    } finally {
      db.close();
    }

    // Seen twice (the delete, then the next turn's reconcile against the store): still one row.
    r.model.push(reply("Sure."));
    assert.deepEqual(forgottenOf((await v.say("Thanks.")).body), [{ at: forgottenOf(two.body)[0]!.at, turn: 2 }]);

    // An undo brings it back to the list, and its forgotten row goes.
    r.model.push(() => ({ tool: { name: "delete_memory", input: { id: gone, undo: true } } }), reply("It's back."));
    const back = await v.say("Actually, bring the buttons back.");
    assert.equal(back.status, 200, JSON.stringify(back.body));
    assert.ok(kept(back.body).some((k) => k.id === gone), "back on the panel");
    assert.deepEqual(forgottenOf(back.body), []);

    // Forgotten again, then a new conversation: the row stays (the panel spans conversations), without a turn.
    r.model.push(recall({ ids: [gone] }), forget(gone), reply("Forgotten again."));
    assert.equal(forgottenOf((await v.say("No, forget them after all.")).body).length, 1);
    r.model.push(reply("Hello again."));
    const fresh = await v.go("/demo/new", {});
    assert.equal(fresh.status, 200, JSON.stringify(fresh.body));
    assert.deepEqual(forgottenOf(fresh.body), [{ at: r.clock.at }]);
    assert.deepEqual(forgottenOf((await v.go("/demo/state")).body), [{ at: r.clock.at }]);
  });

  test("gone with the visitor: erase, the 14-day sweep, and orphans", async () => {
    const r = await rig();
    const a = new Visitor(r);
    r.model.push(remember("They collect tram tickets."), reply("Tram tickets!"));
    const one = await a.say("I collect tram tickets.");
    const tram = kept(one.body)[0]!.id;
    r.model.push(recall({ ids: [tram] }), forget(tram), reply("Forgotten."));
    await a.say("Forget that.");
    assert.equal(count(r.root, "forgotten"), 1);
    assert.equal((await a.go("/demo/erase", {})).body["erased"], true);
    assert.equal(count(r.root, "forgotten"), 0);

    const b = new Visitor(r);
    r.model.push(remember("They keep bees on the roof."), reply("Bees!"));
    const kb = await b.say("I keep bees.");
    const bees = kept(kb.body)[0]!.id;
    r.model.push(recall({ ids: [bees] }), forget(bees), reply("Forgotten."));
    await b.say("Forget the bees.");
    assert.equal(count(r.root, "forgotten"), 1);
    r.clock.at += DEMO_KEEP_MS + 1;
    await r.app.demo!.sweep();
    assert.equal(count(r.root, "forgotten"), 0);

    const db = openDb(join(r.root, "demo", "demo.sqlite"));
    try {
      db.run("INSERT INTO forgotten (person_id, memory_id, conversation, turn, at) VALUES ('ghost', 'mem_x', 1, 1, ?)", r.clock.at);
    } finally {
      db.close();
    }
    await r.app.demo!.sweep();
    assert.equal(count(r.root, "forgotten"), 0);
  });
});

describe("TRY4 review: what a recall delivered, on every answer shape", () => {
  test("memories, the deleted handle's items, and a question's ids each count; waiting ids don't", () => {
    assert.deepEqual(recallDelivered({ memories: [{ id: "mem_a" }, { id: "mem_b" }], waiting: ["mem_c"] }), ["mem_a", "mem_b"]);
    assert.deepEqual(recallDelivered({ path: "handle", handle: "deleted", total: 2, items: [{ id: "mem_x", title: "x" }, { id: "mem_y", title: "y" }] }), ["mem_x", "mem_y"]);
    assert.deepEqual(recallDelivered({ ids: ["mem_q"] }), ["mem_q"]);
    assert.deepEqual(recallDelivered({}), []);
  });
});
