/**
 * TRY9 item 6 (12-18): the panel's Subconscious shows what recall brought to mind this turn. The turn answer, the
 * opener's and the state door's (the last turn's) carry `cameToMind`: the ids the turn's recalls delivered, each once;
 * none when the turn recalled nothing (or its recall failed). Hermetic: a temp data root, a scripted model.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { createApp } from "../src/app.js";
import type { App } from "../src/app.js";
import { solveProof } from "../src/demo.js";
import { memoryMailer } from "../src/egress.js";
import { ScriptedModel } from "../src/model.js";
import type { ModelRequest } from "../src/model.js";
import { listen, tempRoot } from "./helpers.js";

const SITE = "https://counterparts.ai";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("try9");
  toldIds = new Set<string>();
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

const remember = (text: string): Script => () => ({ tool: { name: "remember", input: { text, about: "owner" } } });
const recall = (input: Record<string, unknown>): Script => () => ({ tool: { name: "recall", input } });
const reply = (text: string): Script => () => ({ text });
const kept = (b: Record<string, unknown>): Kept[] => b["kept"] as Kept[];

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

/**
 * What came to mind, the starter notes left out (TRY10: the engine's own per-turn recall now runs on every message, and
 * a starter note may come up quietly with any of them, "Hello." included; the TRY9 cases below are about lived memories).
 */
let toldIds = new Set<string>();
const mind = (b: Record<string, unknown>): string[] => {
  if (Array.isArray(b["told"])) for (const t of b["told"] as { id: string }[]) toldIds.add(t.id);
  return (b["cameToMind"] as string[]).filter((id) => !toldIds.has(id));
};

describe("TRY9 6: what recall brought to mind this turn", () => {
  test("a turn's recalls name what they delivered, each once; a turn with none, or a reload after it, says none", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const ids = await fiveKept(r, v);

    // Keeping without recalling brought nothing to mind.
    r.model.push(remember("They are flying to Lisbon in March."), reply("Lisbon, lovely."));
    const kept1 = await v.say("I'm off to Lisbon in March.");
    assert.equal(kept1.status, 200, JSON.stringify(kept1.body));
    assert.deepEqual(mind(kept1.body), []);

    // Two recalls: a question (two canal memories) and an address (one of them again, and the cat): each id once.
    r.model.push(recall({ question: "canal", mode: "facts" }), recall({ ids: [ids[0]!, ids[3]!] }), reply("The canal, and Ottoline."));
    const t = await v.say("What do you remember about my mornings?");
    assert.equal(t.status, 200, JSON.stringify(t.body));
    const came = mind(t.body);
    assert.deepEqual([...came].sort(), [ids[0]!, ids[1]!, ids[3]!].sort());
    assert.equal(new Set(came).size, came.length, "each once");
    // The state door says the same for the last turn (a reload).
    assert.deepEqual(mind((await v.go("/demo/state")).body), came);

    // Nothing found: nothing came to mind, on the answer and the reload.
    r.model.push(recall({ question: "zorbulent fern", mode: "facts" }), reply("Nothing on that."));
    const none = await v.say("Do you remember the fern?");
    assert.deepEqual(mind(none.body), []);
    assert.deepEqual(mind((await v.go("/demo/state")).body), []);

    // A new conversation's opener recalls: its answer names what it brought.
    r.model.push(recall({ ids: [ids[4]!] }), reply("Hello again. Sourdough this Sunday?"));
    const fresh = await v.go("/demo/new", {});
    assert.equal(fresh.status, 200, JSON.stringify(fresh.body));
    assert.deepEqual(mind(fresh.body), [ids[4]!]);
    assert.deepEqual(mind((await v.go("/demo/state")).body), [ids[4]!]);
  });

  test("a new visitor's state, before any turn, says nothing came to mind", async () => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(reply("Hi there."));
    const t = await v.say("Hello.");
    assert.equal(t.status, 200, JSON.stringify(t.body));
    assert.deepEqual(mind(t.body), []);
    // TRY10, on purpose: the door names a starter note that came up quietly by itself, as Claude Code's hook shows one;
    // the page shows the ones its lists have. Here only starter notes can come up.
    const told = new Set((t.body["told"] as { id: string }[]).map((x) => x.id));
    for (const id of t.body["cameToMind"] as string[]) assert.ok(told.has(id), id);
    assert.deepEqual(mind((await v.go("/demo/state")).body), []);
  });
});

/**
 * TRY10 item 4 (12-18): every visitor message gets the engine's own per-turn recall (`Counterpart#recallForTurn`, as
 * Claude Code's prompt hook): what it brings is named in `cameToMind` with the model's recalls, and handed to the
 * model under their message, never written into their line. What this conversation kept is never handed back to it.
 */
describe("TRY10 4: what came to mind by itself", () => {
  const userText = (req: ModelRequest): string => {
    const m = req.messages.at(-1)!;
    return typeof m.content === "string" ? m.content : JSON.stringify(m.content);
  };

  test("a memory from an earlier conversation comes to mind with a message that touches it; the model reads it under the message", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const ids = await fiveKept(r, v);
    const cat = ids[3]!;

    // The same conversation: what it kept is in the chat already, so nothing comes back by itself.
    r.model.push(reply("Ottoline again!"));
    const same = await v.say("Ottoline the cat was asleep in the bread bin again this morning.");
    assert.equal(same.status, 200, JSON.stringify(same.body));
    assert.deepEqual(mind(same.body), []);
    assert.doesNotMatch(userText(r.model.requests.at(-1)!), /What came to mind/);

    // A new conversation: the cat comes to mind with a message about her, and the model reads it.
    r.clock.at += 60 * 60 * 1000;
    r.model.push(reply("Hello again."));
    assert.equal((await v.go("/demo/new", {})).status, 200);
    let seen = "";
    r.model.push((req) => {
      seen = userText(req);
      return { text: "Still in the bread bin?" };
    });
    const said = "Ottoline the cat was asleep in the bread bin again this morning.";
    const t = await v.say(said);
    assert.equal(t.status, 200, JSON.stringify(t.body));
    assert.ok(mind(t.body).includes(cat), JSON.stringify(t.body["cameToMind"]));
    assert.match(seen, /What came to mind as you read this/);
    assert.match(seen, /Ottoline sleeps in the bread bin/);
    // The line keeps their words only; a reload names the same.
    const state = await v.go("/demo/state");
    const lines = state.body["lines"] as { role: string; text: string }[];
    assert.equal(lines.filter((l) => l.role === "user").at(-1)!.text, said);
    assert.deepEqual(mind(state.body), mind(t.body));
  });
});
