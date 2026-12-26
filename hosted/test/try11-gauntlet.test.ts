/**
 * TRY gauntlet (2026-12-21, a prod walk of /try/): through the real doors (`/demo/turn`, `/demo/new`, `/demo/state`)
 * with a scripted model and the real engine.
 *
 *   2. Forget: forgetting a memory takes its earlier versions (corrected or replaced by it, down a chain) with it, on
 *      the same 24-hour hold: off the panel at once, nowhere in a reload, erased by the timer, and a corrected one is
 *      never put back in recall by the erase of the one that corrected it.
 *   3. `inView`: the kept memories a turn's prompt carried (the wake's list, the block kept since), by id.
 *
 * Hermetic: a temp root per test, removed after; a stub spawner; every word is invented.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { openDb } from "../../src/core/store/db.js";
import { createApp } from "../src/app.js";
import type { App } from "../src/app.js";
import { solveProof } from "../src/demo.js";
import type { DemoInView } from "../src/demo.js";
import { memoryMailer } from "../src/egress.js";
import { ScriptedModel } from "../src/model.js";
import type { ModelRequest } from "../src/model.js";
import { listen, tempRoot } from "./helpers.js";

const SITE = "https://counterparts.ai";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("try11");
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
  const clock = { at: Date.UTC(2026, 11, 21, 18) };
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

  async say(text: string): Promise<{ status: number; body: Record<string, unknown> }> {
    if (this.cookie !== null) return this.go("/demo/turn", { text });
    const c = await this.go("/demo/challenge");
    const token = c.body["token"] as string;
    return this.go("/demo/turn", { text, proof: { token, nonce: solveProof(token, c.body["bits"] as number) } });
  }
}

type Kept = { id: string; text: string; state?: string };
type Script = (req: ModelRequest) => { text?: string; tool?: { name: string; input: Record<string, unknown> } };
const remember = (input: Record<string, unknown> | (() => Record<string, unknown>)): Script => () => ({ tool: { name: "remember", input: { about: "owner", ...(typeof input === "function" ? input() : input) } } });
const recall = (ids: () => string[]): Script => () => ({ tool: { name: "recall", input: { ids: ids() } } });
const forget = (id: () => string): Script => () => ({ tool: { name: "delete_memory", input: { id: id() } } });
const reply = (text: string): Script => () => ({ text });
const kept = (b: Record<string, unknown>): Kept[] => b["kept"] as Kept[];
const inView = (b: Record<string, unknown>): DemoInView => b["inView"] as DemoInView;

/** The one visitor's own store id. */
const storeOf = (r: Rig): string => {
  const db = openDb(join(r.root, "demo", "demo.sqlite"));
  try {
    return db.get<{ store_id: string }>("SELECT store_id FROM visitors")!.store_id;
  } finally {
    db.close();
  }
};

/** Each id as the visitor's store has it now: live, held, archived, or gone. */
async function storeSays(r: Rig, ids: readonly string[]): Promise<Record<string, string>> {
  return r.app.tenants.withTenant(storeOf(r), {}, (t, server) =>
    t.serial(async () => {
      const store = server.counterpart.store;
      const out: Record<string, string> = {};
      for (const id of ids) {
        const row = store.row(id);
        // Erased: the removal leaves a tombstone on the deny-list, its words blanked (`gone`).
        const erased = row === undefined || (store.deniedIds().includes(id) && store.holdState(id) === null);
        out[id] = erased ? "gone" : store.isHeld(id) ? "held" : row.archived !== 0 || row.superseded_by !== null ? "earlier" : "live";
        if (erased && row !== undefined) assert.ok(!row.body.includes("Thimblecrust"), "its words are blanked");
      }
      return out;
    }),
  );
}

/** No demo table, and nothing the state door answers beside the chat's own lines, holds `words`. */
async function nowhere(r: Rig, v: Visitor, words: string): Promise<void> {
  const { lines: _lines, ...rest } = (await v.go("/demo/state?debug=1")).body;
  assert.ok(!JSON.stringify(rest).includes(words), `the state door doesn't say "${words}"`);
  const db = openDb(join(r.root, "demo", "demo.sqlite"));
  try {
    for (const t of ["kept", "kept_marks", "kept_state", "step_log", "steps", "forgotten"]) assert.ok(!JSON.stringify(db.all(`SELECT * FROM ${t}`)).includes(words), t);
  } finally {
    db.close();
  }
}

describe("TRY gauntlet 2: forgetting a memory takes its earlier versions with it", () => {
  test("remember, correct, update, forget: nothing of it on the panel or in a reload, and the timer erases every version", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const A = "They live in Lisbourne and work at a bakery called Thimblecrust. They have two hens.";
    const B = "They live in Lisbourne and work at a bakery called Thimblecrust. They have one old goose, not two hens.";
    const C = "They live in Lisbourne and work at a bakery called Thimblecrust. They have one old goose, who is nine.";
    const STAYS = "They are learning to play the accordion.";
    r.model.push(remember({ text: A }), remember({ text: STAYS }), reply("Hens and an accordion."));
    const one = await v.say("I live in Lisbourne, bake at Thimblecrust, two hens. And accordion lessons.");
    assert.equal(one.status, 200, JSON.stringify(one.body));
    const a = kept(one.body).find((k) => k.text === A)!.id;

    r.model.push(remember(() => ({ text: B, updates: a, how: "corrected" })), reply("A goose, then."));
    const two = await v.say("I lied about the hens, it's one old goose.");
    const b = kept(two.body).find((k) => k.text === B)!.id;
    assert.equal(kept(two.body).find((k) => k.id === a)?.state, "corrected", "the earlier version shows, struck through");

    r.model.push(remember(() => ({ text: C, updates: b })), reply("Nine!"));
    const three = await v.say("He's nine.");
    const c = kept(three.body).find((k) => k.text === C)!.id;
    assert.ok(kept(three.body).some((k) => k.id === b && k.state !== undefined), "the replaced one shows too");

    r.model.push(recall(() => [c]), forget(() => c), reply("Done, it's gone."));
    const four = await v.say("Forget all of that, please.");
    assert.equal(four.status, 200, JSON.stringify(four.body));
    assert.deepEqual(kept(four.body).map((k) => k.text), [STAYS], "no version of it on the panel");
    assert.equal((four.body["forgotten"] as unknown[]).length, 1, "one thing forgotten, one row");
    assert.deepEqual(await storeSays(r, [a, b, c]), { [a]: "held", [b]: "held", [c]: "held" });
    // Audited as the engine's own holds are: one removal.held a hold, no ids.
    const control = openDb(join(r.root, "control", "accounts.sqlite"));
    try {
      const rows = control.all<{ action: string; detail: string | null }>("SELECT action, detail FROM audit WHERE store_id = ? AND action LIKE 'removal.%'", storeOf(r));
      assert.deepEqual(rows.map((x) => [x.action, x.detail]), [["removal.held", null], ["removal.held", null], ["removal.held", null]]);
    } finally {
      control.close();
    }
    // Never named again as in front of it or come to mind, earlier versions included.
    const named = JSON.stringify([(await v.go("/demo/state")).body["inView"], (await v.go("/demo/state")).body["cameToMind"]]);
    for (const id of [a, b, c]) assert.ok(!named.includes(id), id);

    // A reload says the same, and its words are nowhere.
    const state = await v.go("/demo/state");
    assert.deepEqual(kept(state.body).map((k) => k.text), [STAYS]);
    await nowhere(r, v, "Thimblecrust");

    // The timer erases every version once the hold is up; none comes back into recall.
    r.clock.at += 25 * 60 * 60 * 1000;
    await r.app.finishDueHolds();
    assert.deepEqual(await storeSays(r, [a, b, c]), { [a]: "gone", [b]: "gone", [c]: "gone" });
    r.model.push(reply("Still here."));
    assert.deepEqual(kept((await v.say("Hi again.")).body).map((k) => k.text), [STAYS]);
    await nowhere(r, v, "Thimblecrust");
  });

  test("forgetting part of a memory (a new one for what stays, then a delete of the old): the corrected version goes too", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const A = "They live in Lisbourne, work at the Thimblecrust bakery, and have two hens.";
    const B = "They live in Lisbourne, work at the Thimblecrust bakery, and have one old goose.";
    const C = "They live in Lisbourne and have one old goose.";
    r.model.push(remember({ text: A }), reply("Hens!"));
    const a = kept((await v.say("Lisbourne, Thimblecrust, two hens.")).body)[0]!.id;
    r.model.push(remember(() => ({ text: B, updates: a, how: "corrected" })), reply("A goose."));
    const b = kept((await v.say("Actually one old goose.")).body).find((k) => k.text === B)!.id;

    r.model.push(remember({ text: C }), recall(() => [b]), forget(() => b), reply("Your work is forgotten."));
    const out = await v.say("Forget where I work.");
    assert.equal(out.status, 200, JSON.stringify(out.body));
    assert.deepEqual(kept(out.body).map((k) => k.text), [C]);
    assert.deepEqual(await storeSays(r, [a, b]), { [a]: "held", [b]: "held" });
    await nowhere(r, v, "Thimblecrust");
  });

  test("one memory updated twice from the same id (A to B, then A to C): forgetting C holds A too", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const A = "They keep bees behind the Quillmoor allotment.";
    const B = "They keep two hives of bees behind the Quillmoor allotment.";
    const C = "They keep three hives of bees behind the Quillmoor allotment.";
    r.model.push(remember({ text: A }), reply("Bees!"));
    const a = kept((await v.say("I keep bees at the Quillmoor allotment.")).body)[0]!.id;
    r.model.push(remember(() => ({ text: B, updates: a })), reply("Two hives."));
    const b = kept((await v.say("Two hives.")).body).find((k) => k.text === B)!.id;
    // The model reuses A's id for the next change.
    r.model.push(remember(() => ({ text: C, updates: a })), reply("Three now."));
    const c = kept((await v.say("Three hives now.")).body).find((k) => k.text === C)!.id;
    r.model.push(recall(() => [c]), forget(() => c), reply("Forgotten."));
    const out = await v.say("Forget the hives.");
    assert.equal(out.status, 200, JSON.stringify(out.body));
    const says = await storeSays(r, [a, c]);
    assert.deepEqual(says, { [a]: "held", [c]: "held" }, "A gave way to C too, whichever pair the store lists first");
    assert.ok(!kept(out.body).some((k) => k.id === a || k.id === c));
    void b;
  });

  test("a memory that was never a version of the forgotten one stays", async () => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(remember({ text: "They swim at the lido on Sundays." }), remember({ text: "They sing in a choir on Tuesdays." }), reply("Lido and choir."));
    const one = await v.say("Lido Sundays, choir Tuesdays.");
    const choir = kept(one.body).find((k) => k.text.includes("choir"))!.id;
    const lido = kept(one.body).find((k) => k.text.includes("lido"))!.id;
    r.model.push(recall(() => [choir]), forget(() => choir), reply("Forgotten."));
    const two = await v.say("Forget the choir.");
    assert.deepEqual(kept(two.body).map((k) => k.id), [lido]);
    assert.deepEqual(await storeSays(r, [lido]), { [lido]: "live" });
  });
});

describe("TRY gauntlet 3: inView names the kept memories the turn's prompt carried", () => {
  test("kept here, then carried in after a new conversation; on the turn, the opener and the state door", async () => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(remember({ text: "They drive a green 2011 hatchback." }), reply("A hatchback."));
    const one = await v.say("I drive a green 2011 hatchback.");
    const car = kept(one.body)[0]!.id;
    assert.deepEqual(inView(one.body).keptHere, [], "kept this turn, after the prompt was sent: not in front of it");

    r.model.push(reply("A green hatchback."));
    const two = await v.say("What do I drive?");
    assert.deepEqual(inView(two.body).keptHere, [car], "the block of what this conversation kept carried it");
    assert.ok(r.model.requests.at(-1)!.system.some((s) => s.text.includes(`(id ${car})`)), "and it really was in the prompt");
    const reload = await v.go("/demo/state");
    assert.deepEqual(inView(reload.body), inView(two.body), "a reload names the same");
    assert.equal(reload.body["turn"], two.body["turn"], "and says which turn it is");
    assert.equal(reload.body["turn"], 2);

    r.model.push(reply("Hello again."));
    const fresh = await v.go("/demo/new", {});
    assert.equal(fresh.status, 200, JSON.stringify(fresh.body));
    assert.deepEqual(inView(fresh.body), { carriedIn: [car], keptHere: [], ambient: [] }, "the opener's wake carried it in");
    assert.equal((await v.go("/demo/state")).body["turn"], 0, "a new conversation's state is its opener's");

    r.model.push(reply("Still the hatchback."));
    const three = await v.say("Remind me what I drive.");
    assert.deepEqual(inView(three.body).carriedIn, [car]);
    for (const k of ["carriedIn", "keptHere", "ambient"] as const) assert.ok(Array.isArray(inView(three.body)[k]), k);

    // Forgotten: never named again.
    r.model.push(recall(() => [car]), forget(() => car), reply("Forgotten."));
    await v.say("Forget my car.");
    const state = await v.go("/demo/state");
    for (const k of ["carriedIn", "keptHere", "ambient"] as const) assert.ok(!inView(state.body)[k].includes(car), k);
  });
});
