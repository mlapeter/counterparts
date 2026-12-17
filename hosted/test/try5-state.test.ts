/**
 * TRY5 (2026-12-16): the /try/ panel's states come from the visitor's own store, not only from the demo's own steps;
 * and a settle of a change that had already happened is a neutral step ("already up to date"), not a failure.
 *
 * From Mike's live visitor (12-16 21:12): two Bob memories corrected at ~15:27, before TRY3 wrote `kept_state`, showed
 * on the panel as live; the model settled them again and the steps read "didn't work" twice.
 *
 *   1. A memory corrected, replaced (a merge) or faded "behind the demo's back" (straight through the engine) shows its
 *      state on /demo/state, with no turn: `stateBy` only when the panel lists that memory.
 *   2. A second settle of an already-corrected pair is a neutral step, not ok, counted nowhere; a holder that is the
 *      stale one is still a failure.
 *   3. One way: a fade the engine shows never lowers a state the demo holds.
 *   4. A visitor's file from before TRY3 (no kept_state, step_log or forgotten), with a corrected memory, heals on
 *      /demo/state.
 *
 * Hermetic: a temp root per test, removed after; a stub spawner; every word is invented.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { openDb } from "../../src/core/store/db.js";
import { createApp } from "../src/app.js";
import type { App } from "../src/app.js";
import { DEMO_STEP_WORDS, solveProof } from "../src/demo.js";
import type { DemoStep } from "../src/demo.js";
import { memoryMailer } from "../src/egress.js";
import { ScriptedModel } from "../src/model.js";
import type { ModelRequest } from "../src/model.js";
import { listen, tempRoot } from "./helpers.js";

const SITE = "https://counterparts.ai";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("try5");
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
  close: () => Promise<void>;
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
  await app.start();
  const { base, close: closeHttp } = await listen(app.server);
  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    await closeHttp();
    await app.close();
  };
  closers.push(close);
  return { app, base, model, close };
}

class Visitor {
  cookie: string | null = null;
  r: Rig;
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

type Kept = { id: string; text: string; state?: string; stateBy?: string; debug?: Record<string, unknown> };
type Script = (req: ModelRequest) => { text?: string; tool?: { name: string; input: Record<string, unknown> } };
const remember = (text: string): Script => () => ({ tool: { name: "remember", input: { about: "owner", text } } });
const settle = (holds: string, over: string, how: string): Script => () => ({ tool: { name: "remember", input: { settle: { holds, over, how, why: "they said so" } } } });
const reply = (text: string): Script => () => ({ text });
const kept = (b: Record<string, unknown>): Kept[] => b["kept"] as Kept[];
const steps = (b: Record<string, unknown>): DemoStep[] => b["steps"] as DemoStep[];
/** The site's own rule (`work.ts`): reconsolidation is an ok remember step that names the id it replaced. */
const reconsolidations = (s: readonly DemoStep[]): number => s.filter((x) => x.tool === "remember" && x.ok && x.replaced !== undefined).length;
/** The site's and the harness's failure: not ok and not neutral. */
const failures = (s: readonly DemoStep[]): number => s.filter((x) => !x.ok && x.neutral !== true).length;

const demoDb = () => openDb(join(tmp.root, "data", "demo", "demo.sqlite"));
const storeOf = (): string => {
  const db = demoDb();
  try {
    return db.get<{ store_id: string }>("SELECT store_id FROM visitors")!.store_id;
  } finally {
    db.close();
  }
};
const stateRows = (): number => {
  const db = demoDb();
  try {
    return db.get<{ n: number }>("SELECT count(*) AS n FROM kept_state")!.n;
  } finally {
    db.close();
  }
};

/** Three memories kept through the door, in one turn; their ids in the order kept. */
async function three(r: Rig, v: Visitor, texts: [string, string, string]): Promise<[string, string, string]> {
  r.model.push(remember(texts[0]), remember(texts[1]), remember(texts[2]), reply("Noted."));
  const one = await v.say("Some things about me.");
  assert.equal(one.status, 200, JSON.stringify(one.body));
  const ids = kept(one.body).map((k) => k.id);
  assert.equal(ids.length, 3);
  return [ids[0]!, ids[1]!, ids[2]!];
}

/** Engine calls straight on the visitor's store, as a turn the demo never saw (TRY3's 1b does a delete this way). */
async function behindTheBack(r: Rig, fn: (call: (tool: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>, store: { supersedeInto: (a: string, b: string, reason: string) => void }) => Promise<void>): Promise<void> {
  await r.app.tenants.withTenant(storeOf(), {}, (t, server) =>
    t.serial(async () => {
      const woke = (await server.call("wake", { night: true })) as unknown as { structuredContent: { session: string } };
      const session = woke.structuredContent.session;
      const call = async (tool: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => ((await server.call(tool, { session, ...args })) as unknown as { structuredContent: Record<string, unknown> }).structuredContent;
      await fn(call, server.counterpart.store);
    }),
  );
}

describe("TRY5 1: the panel's states from the store, on /demo/state, with no turn", () => {
  test("corrected behind the demo's back: corrected, by the memory that holds", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const [truth, bob, other] = await three(r, v, ["They work from home and never take the stairs at work.", "Their coworker Bob pushed them on the stairs at work.", "They keep a lemon tree on the balcony."]);
    await behindTheBack(r, async (call) => {
      const out = await call("remember", { settle: { holds: truth, over: bob, how: "corrected", why: "made up" } });
      assert.equal((out["settle"] as { ok: boolean }).ok, true);
    });
    assert.equal(stateRows(), 0, "the demo saw nothing");
    const state = await v.go("/demo/state");
    assert.equal(state.status, 200);
    const B = kept(state.body).find((k) => k.id === bob)!;
    assert.deepEqual([B.state, B.stateBy], ["corrected", truth]);
    assert.equal(kept(state.body).find((k) => k.id === other)!.state, undefined, "the others stay current");
    assert.equal(kept(state.body).find((k) => k.id === truth)!.state, undefined);
    // It holds, and it is out of what a new conversation carries in.
    r.model.push(reply("Hello again."));
    assert.equal((await v.go("/demo/new", {})).status, 200);
    const wake = r.model.requests.at(-1)!.system.map((x) => x.text).join("\n");
    assert.ok(!wake.includes(`(id ${bob})`), "not carried in as current");
    assert.deepEqual(kept((await v.go("/demo/state")).body).find((k) => k.id === bob)!.state, "corrected");
  });

  test("corrected by a memory the panel doesn't list: corrected, no stateBy", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const [, bob] = await three(r, v, ["They grow chillies on the windowsill.", "Their neighbour Ottoline borrowed their ladder.", "They cycle to the market on Saturdays."]);
    await behindTheBack(r, async (call) => {
      const holder = (await call("remember", { about: "owner", text: "Ottoline never borrowed the ladder; it was in the shed all along." }))["id"] as string;
      const out = await call("remember", { settle: { holds: holder, over: bob, how: "corrected", why: "wrong" } });
      assert.equal((out["settle"] as { ok: boolean }).ok, true);
    });
    const B = kept((await v.go("/demo/state")).body).find((k) => k.id === bob)!;
    assert.equal(B.state, "corrected");
    assert.equal(B.stateBy, undefined, "only a memory the panel lists");
  });

  test("replaced (a merge: superseded_by) and faded (a settled changed pair that cut it)", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const [a, b, c] = await three(r, v, ["They take the 7:40 train to work.", "They take the early train to work every weekday.", "They play five-a-side football on Thursdays."]);
    let d = "";
    await behindTheBack(r, async (call, store) => {
      // A dream's merge of two near-copies: a folded into b.
      store.supersedeInto(a, b, "merged");
      d = (await call("remember", { about: "owner", text: "They stopped five-a-side after hurting a knee." }))["id"] as string;
      const out = await call("remember", { settle: { holds: d, over: c, how: "changed", why: "knee" } });
      assert.ok((out["settle"] as { faded: unknown }).faded !== null, "the engine cut it");
    });
    const items = kept((await v.go("/demo/state?debug=1")).body);
    const A = items.find((k) => k.id === a)!;
    const C = items.find((k) => k.id === c)!;
    assert.deepEqual([A.state, A.stateBy], ["replaced", b]);
    assert.equal(A.debug!["supersededBy"], b);
    assert.deepEqual([C.state, C.stateBy], ["faded", undefined], "faded; its holder isn't listed");
    assert.ok((C.debug!["fade"] as number) < 1);
    assert.equal(items.find((k) => k.id === b)!.state, undefined);
  });

  test("a turn heals them too (the reconcile), with no step about them", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const [truth, bob] = await three(r, v, ["They have never owned a car.", "They crashed their car into a hedge last spring.", "They like crosswords."]);
    await behindTheBack(r, async (call) => {
      await call("remember", { settle: { holds: truth, over: bob, how: "corrected", why: "never had a car" } });
    });
    r.model.push(reply("Crosswords, then."));
    const turn = await v.say("Anyway.");
    assert.equal(turn.status, 200, JSON.stringify(turn.body));
    assert.deepEqual(steps(turn.body), []);
    // Before the model is asked, not after: the block of memories kept since the wake no longer offers it as current.
    const sys = r.model.requests.at(-1)!.system.map((x) => x.text).join("\n");
    assert.ok(sys.includes(`(id ${truth})`), "the block is there");
    assert.ok(!sys.includes(`(id ${bob})`), "the corrected one isn't offered as current");
    const B = kept(turn.body).find((k) => k.id === bob)!;
    assert.deepEqual([B.state, B.stateBy], ["corrected", truth]);
  });
});

describe("TRY5 2: a settle already made is neutral, \"already up to date\"", () => {
  test("the same corrected pair settled again, and the corrected memory settled by another holder: neutral, not ok, counted nowhere", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const [truth, bob1, bob2] = await three(r, v, ["They made up the story about Bob.", "Their coworker Bob pushed them on the stairs.", "They suspect Bob did it on purpose."]);
    r.model.push(settle(truth, bob1, "corrected"), settle(truth, bob2, "corrected"), reply("Corrected both."));
    const two = await v.say("I made Bob up.");
    assert.equal(two.status, 200, JSON.stringify(two.body));
    assert.equal(reconsolidations(steps(two.body)), 2);
    // Mike's walk: the model, told its list was out of date, settles them again (the same pair, and another holder).
    r.model.push(settle(truth, bob1, "corrected"), settle(truth, bob2, "corrected"), settle(bob1, bob2, "corrected"), reply("Already done."));
    const three_ = await v.say("Did you fix the Bob notes?");
    assert.equal(three_.status, 200, JSON.stringify(three_.body));
    const s = steps(three_.body);
    assert.equal(s.length, 3);
    for (const x of s.slice(0, 2)) assert.deepEqual(x, { tool: "remember", ok: false, neutral: true, summary: DEMO_STEP_WORDS.settleUpToDate });
    // bob1 holding over bob2: both stale, refused `archived` (bob2, the one it is over, is): up to date too.
    assert.deepEqual(s[2], { tool: "remember", ok: false, neutral: true, summary: DEMO_STEP_WORDS.settleUpToDate });
    assert.equal(failures(s), 0, "not a failure");
    assert.equal(reconsolidations(s), 0, "not work");
    // The log says the same after a reload; the outcome keeps the engine's code.
    const logged = ((await v.go("/demo/state?debug=1")).body["allSteps"] as (DemoStep & { turn: number; outcome: { settle?: { reason?: string } } })[]).filter((x) => x.turn === 3);
    assert.deepEqual(logged.map((x) => [x.neutral, x.outcome.settle?.reason]), [
      [true, "already-settled"],
      [true, "already-settled"],
      [true, "archived"],
    ]);
  });

  test("changed, then corrected over the same pair: the engine refuses (already settled), the memory stays faded, and the step is a failure, not up to date", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const [truth, wrong] = await three(r, v, ["They work as a nurse at the county hospital.", "They work as a teacher at the middle school.", "Their dog is called Pepper."]);
    r.model.push(settle(truth, wrong, "changed"), reply("Changed jobs, then."));
    const a = await v.say("I'm a nurse now.");
    assert.equal(a.status, 200, JSON.stringify(a.body));
    assert.equal(kept(a.body).find((k) => k.id === wrong)!.state, "faded");
    // "That was never true": asked as a correction of the same pair, which stands as changed.
    r.model.push(settle(truth, wrong, "corrected"), reply("Fixed."));
    const b = await v.say("Actually I was never a teacher; that was wrong.", { debug: true });
    assert.equal(b.status, 200, JSON.stringify(b.body));
    const s = steps(b.body) as (DemoStep & { outcome?: { settle?: { reason?: string } } })[];
    assert.equal(s.length, 1);
    assert.equal(s[0]!.outcome!.settle!.reason, "already-settled", "the engine's answer");
    const { outcome: _o, ...step } = s[0]!;
    assert.deepEqual(step, { tool: "remember", ok: false, summary: DEMO_STEP_WORDS.settleOtherWay });
    assert.equal(failures(s), 1, "a real failure");
    assert.equal(kept(b.body).find((k) => k.id === wrong)!.state, "faded", "still only faded");
    const W = kept((await v.go("/demo/state")).body).find((k) => k.id === wrong)!;
    assert.deepEqual([W.state, W.stateBy], ["faded", truth]);
  });

  test("a stale holder over a current memory is still a failure: it isn't up to date, the holder is gone", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const [truth, wrong, current] = await three(r, v, ["They have two sisters.", "They have three sisters.", "Their sister Ilse lives in Graz."]);
    r.model.push(settle(truth, wrong, "corrected"), reply("Two, then."));
    assert.equal((await v.say("Two sisters, not three.")).status, 200);
    r.model.push(settle(wrong, current, "changed"), reply("Hm."));
    const s = steps((await v.say("Ilse moved.")).body);
    assert.deepEqual(s, [{ tool: "remember", ok: false, summary: DEMO_STEP_WORDS.settleFailed }]);
    assert.equal(failures(s), 1);
  });
});

describe("TRY5 3: one way", () => {
  test("an engine fade read after a stored corrected doesn't lower it, nor change its stateBy; a same-rank read fills only a missing stateBy", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const [a, b, c] = await three(r, v, ["They own a red kayak.", "They paddle the kayak on the canal at dawn.", "They bought a second kayak, a green one."]);
    // The demo holds a corrected (as a step it saw would leave it), by a; the engine only faded it, by c.
    const db = demoDb();
    try {
      db.run("INSERT INTO kept_state (person_id, memory_id, state, by, at) SELECT person_id, ?, 'corrected', ?, 1 FROM visitors", b, a);
      db.run("INSERT INTO kept_state (person_id, memory_id, state, by, at) SELECT person_id, ?, 'faded', NULL, 1 FROM visitors", a);
    } finally {
      db.close();
    }
    await behindTheBack(r, async (call) => {
      const one = await call("remember", { settle: { holds: c, over: b, how: "changed", why: "a second kayak" } });
      assert.ok((one["settle"] as { faded: unknown }).faded !== null);
      const two = await call("remember", { settle: { holds: c, over: a, how: "changed", why: "a second kayak" } });
      assert.ok((two["settle"] as { faded: unknown }).faded !== null);
    });
    const items = kept((await v.go("/demo/state")).body);
    const B = items.find((k) => k.id === b)!;
    assert.deepEqual([B.state, B.stateBy], ["corrected", a], "never down to faded");
    const A = items.find((k) => k.id === a)!;
    assert.deepEqual([A.state, A.stateBy], ["faded", c], "the same state gains the stateBy it lacked");
    // And a turn's reconcile the same.
    r.model.push(reply("Two kayaks!"));
    const turn = await v.say("Kayaks.");
    assert.deepEqual(kept(turn.body).find((k) => k.id === b)!.state, "corrected");
  });
});

describe("TRY5 3: one way, through the doors", () => {
  test("an update (the demo holds replaced; the store alone reads it as faded): still replaced, by the update, on /demo/state", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const [a] = await three(r, v, ["They are planning a trip to Lisbon in May with their sister.", "They are learning Portuguese on the bus.", "They have a sister called Marta."]);
    r.model.push(() => ({ tool: { name: "remember", input: { about: "owner", text: "They are planning a trip to Lisbon in June with their sister, not May.", updates: a } } }), reply("June, then."));
    const two = await v.say("Actually June.");
    assert.equal(two.status, 200, JSON.stringify(two.body));
    const b = kept(two.body).at(-1)!.id;
    const A = kept(two.body).find((k) => k.id === a)!;
    assert.deepEqual([A.state, A.stateBy], ["replaced", b]);
    const after = kept((await v.go("/demo/state?debug=1")).body).find((k) => k.id === a)!;
    assert.ok((after.debug!["fade"] as number) < 1 && after.debug!["supersededBy"] === null, "the store alone would say faded");
    assert.deepEqual([after.state, after.stateBy], ["replaced", b], "never down to faded");
  });

  test("an update naming a memory already corrected: the new one is kept, and nothing reads as a failure", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const [truth, wrong] = await three(r, v, ["They have two sisters.", "They have three sisters.", "Their sister Ilse lives in Graz."]);
    r.model.push(settle(truth, wrong, "corrected"), reply("Two, then."));
    assert.equal((await v.say("Two sisters, not three.")).status, 200);
    r.model.push(() => ({ tool: { name: "remember", input: { about: "owner", text: "They have three sisters after all, counting a half-sister.", updates: wrong } } }), reply("Three."));
    const s = await v.say("Three, counting my half-sister.", { debug: true });
    assert.equal(s.status, 200, JSON.stringify(s.body));
    const step = steps(s.body)[0]! as DemoStep & { outcome?: unknown };
    // The engine answers no `settled` here (it keeps the text and leaves the corrected one be): a plain keep, no note.
    assert.equal(step.note, undefined);
    assert.equal(step.ok, true, "kept");
    assert.equal(step.replaced, undefined, "it replaced nothing");
    assert.equal(failures(steps(s.body)), 0);
    assert.equal(kept(s.body).find((k) => k.id === wrong)!.state, "corrected");
  });
});

describe("TRY5 4: a visitor from before TRY3 heals on /demo/state", () => {
  test("a corrected memory with no kept_state row (the table didn't exist): corrected, by its holder, after a restart, with no turn", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const [truth, bob1, bob2] = await three(r, v, ["They made up the story about Bob and the stairs.", "Their coworker Bob pushed them on the stairs at work.", "They suspect Bob pushed them on purpose."]);
    r.model.push(settle(truth, bob1, "corrected"), settle(truth, bob2, "corrected"), reply("Corrected."));
    assert.equal((await v.say("I made Bob up.")).status, 200);
    await r.close();
    // The file as it was before TRY3 (12-16 ~15:27 on the live visitor): no kept_state, step_log or forgotten.
    const db = demoDb();
    try {
      for (const t of ["kept_state", "step_log", "forgotten"]) db.run(`DROP TABLE ${t}`);
    } finally {
      db.close();
    }
    const r2 = await rig();
    v.r = r2;
    const state = await v.go("/demo/state");
    assert.equal(state.status, 200, JSON.stringify(state.body));
    assert.equal(state.body["visitor"], true);
    const items = kept(state.body);
    assert.deepEqual(items.map((k) => [k.id, k.state ?? null, k.stateBy ?? null]), [
      [truth, null, null],
      [bob1, "corrected", truth],
      [bob2, "corrected", truth],
    ]);
    // The model is told so on the next turn: no longer current, not listed as kept.
    r2.model.push(reply("Hi."));
    assert.equal((await v.say("Hello.")).status, 200);
    const sys = r2.model.requests.at(-1)!.system.map((x) => x.text).join("\n");
    assert.ok(!new RegExp(`- [^\\n]*\\(id ${bob1}\\)`).test(sys), "not offered as a current memory");
  });
});
