/**
 * TRY6 (2026-12-17): a remember the ENGINE retold (C1: it faded an older near-copy itself, `retold` in the answer) reads
 * on the /try/ panel like a changed settle: `faded: <older text>`, `settled: "faded"`, `replaced: <older id>` (only when
 * the panel lists it), counted as reconsolidation, the older item shown faded under the new one. Ids and codes in the
 * outcome, never `retold.title` prose.
 *
 * Driven through /demo/turn with the REAL engine: the app's embedder is the static table (the real door's), and the
 * two remembers are the retell tests' own near-copy pair, so C1 fires for real; nothing is seeded.
 *
 * Hermetic: a temp root per test, removed after; a stub spawner; every word is invented.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { openStaticEmbedder } from "../../src/adapters/claude-code/embed-client.js";
import { openDb } from "../../src/core/store/db.js";
import { createApp } from "../src/app.js";
import type { App } from "../src/app.js";
import { demoStepsFull, solveProof } from "../src/demo.js";
import type { DemoStep } from "../src/demo.js";
import { memoryMailer } from "../src/egress.js";
import { ScriptedModel } from "../src/model.js";
import type { ModelRequest } from "../src/model.js";
import { listen, tempRoot } from "./helpers.js";

const SITE = "https://counterparts.ai";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("try6");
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
  close: () => Promise<void>;
}

async function rig(): Promise<Rig> {
  const clock = { at: Date.UTC(2026, 11, 16, 12) };
  const model = new ScriptedModel();
  const app = createApp({
    dataRoot: join(tmp.root, "data"),
    publicOrigin: "http://127.0.0.1:1",
    mailer: memoryMailer(),
    embedder: openStaticEmbedder({ env: {} }),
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
  return { app, base, model, clock, close };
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


const A = "Their sister Ana lives in Lisbon and teaches piano to children at the conservatory.";
const A_AGAIN = "Their sister Ana lives in Lisbon and teaches piano to kids at the conservatory.";

describe("TRY6: a retold remember reads as a faded older memory", () => {
  test("two near-copies through /demo/turn: faded step, reconsolidation 1, older item faded under the new one, ids only in the outcome", async () => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(remember(A), reply("Noted."));
    const one = await v.say("My sister Ana.");
    assert.equal(one.status, 200, JSON.stringify(one.body));
    const first = kept(one.body)[0]!;
    assert.equal(reconsolidations(steps(one.body)), 0);

    r.clock.at += 60_000; // the engine only retells an OLDER memory: a later store clock
    r.model.push(remember(A_AGAIN), reply("Noted again."));
    const two = await v.say("My sister Ana again.");
    assert.equal(two.status, 200, JSON.stringify(two.body));
    const [step] = steps(two.body);
    assert.deepEqual({ ...step, turn: undefined }, { tool: "remember", ok: true, summary: `faded: ${A}`, replaced: first.id, settled: "faded", turn: undefined });
    assert.equal(reconsolidations(steps(two.body)), 1);
    assert.equal(failures(steps(two.body)), 0);
    const items = kept(two.body);
    const second = items.find((k) => k.id !== first.id)!;
    assert.deepEqual([items.find((k) => k.id === first.id)!.state, items.find((k) => k.id === first.id)!.stateBy], ["faded", second.id]);
    assert.equal(second.state, undefined);
    // It holds after a reload.
    const again = kept((await v.go("/demo/state")).body);
    assert.deepEqual([again.find((k) => k.id === first.id)!.state, again.find((k) => k.id === first.id)!.stateBy], ["faded", second.id]);
  });

  test("the outcome (ids and codes only) names the older memory; no retold prose reaches a step", async () => {
    const full = demoStepsFull(
      {
        calls: [
          {
            name: "remember",
            ok: true,
            input: { text: "New words." },
            structured: { stored: true, id: "mem_bbbb2222", retold: { pair: "ctr_1", over: "mem_aaaa1111", title: "SECRET TITLE PROSE", cosine: 0.95 }, retoldNote: "SECRET NOTE PROSE" },
          },
        ],
      } as never,
      null,
      (id) => (id === "mem_aaaa1111" ? "Old words." : null),
    );
    assert.equal(full.length, 1);
    assert.deepEqual(full[0]!.step, { tool: "remember", ok: true, summary: "faded: Old words.", replaced: "mem_aaaa1111", settled: "faded" });
    assert.deepEqual(full[0]!.outcome.ids, ["mem_bbbb2222", "mem_aaaa1111"]);
    assert.ok(!JSON.stringify(full).includes("SECRET"));
    // The older one not on the panel: fixed words, no replaced.
    const unlisted = demoStepsFull({ calls: [{ name: "remember", ok: true, input: { text: "New words." }, structured: { stored: true, id: "mem_bbbb2222", retold: { pair: "ctr_1", over: "mem_aaaa1111", title: null, cosine: 0.95 } } }] } as never);
    assert.deepEqual(unlisted[0]!.step, { tool: "remember", ok: true, summary: "faded: a memory", settled: "faded" });
  });
});
