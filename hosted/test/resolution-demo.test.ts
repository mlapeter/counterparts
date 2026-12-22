/**
 * A FIX ON THE /try/ PANEL (2026-12-22, #1074): `how: "resolved"` leaves the incident current beside its fix, so the
 * panel, the step and the next turn's prompt never call the incident replaced or no longer current. Each door the model
 * has: `updates` with `how`, a settle alone, a settle beside text. Through `/demo/turn` with a scripted model and the
 * real engine.
 *
 * Hermetic: a temp root per test, removed after; a stub spawner; every word is invented.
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
  tmp = tempRoot("feelcarry");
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
const reply = (text: string): Script => () => ({ text });
const kept = (b: Record<string, unknown>): Kept[] => b["kept"] as Kept[];

const INCIDENT = "The cellar steps iced over and the delivery lad slipped on them carrying the coal sack.";
const FIX = "The cellar steps were salted and railed, and the delivery lad has carried the coal sack down them since.";
type Step = { summary: string; ok: boolean; settled?: string; replaced?: string; note?: string };
const steps = (b: Record<string, unknown>): Step[] => b["steps"] as Step[];
/** The engine's own last answer in the model's next request: the write landed, so nothing below passes for want of one. */
const lastAnswer = (r: Rig): string => JSON.stringify(r.model.requests.at(-1)!.messages.at(-1)).replace(/\\+"/g, '"');

/** The incident kept in one conversation, a new one begun (its wake may carry it), and the fix written there by `how`. */
async function fixed(r: Rig, v: Visitor, script: (incident: string) => Script[]): Promise<{ incident: string; body: Record<string, unknown> }> {
  r.model.push(remember({ text: INCIDENT }), reply("Ouch."));
  const incident = kept((await v.say("The lad slipped on our cellar steps.")).body)[0]!.id;
  r.model.push(reply("Hello again."));
  assert.equal((await v.go("/demo/new", {})).status, 200);
  r.model.push(...script(incident), reply("Good."));
  const res = await v.say("We salted the steps and put up a rail.");
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.match(lastAnswer(r), new RegExp(`${incident} keeps its strength and stays current`));
  return { incident, body: res.body };
}

const WAYS: Record<string, (r: Rig) => (incident: string) => Script[]> = {
  "updates, how resolved": () => (incident) => [remember({ text: FIX, updates: incident, how: "resolved" })],
  "a settle alone": () => (incident) => [
    remember({ text: FIX }),
    (req) => ({ tool: { name: "remember", input: { settle: { holds: newId(req), over: incident, how: "resolved" } } } }),
  ],
};
const newId = (req: ModelRequest): string => /"id": *"(mem_[0-9a-z]+)"/.exec(JSON.stringify(req.messages.at(-1)).replace(/\\+"/g, '"'))![1]!;

describe("the /try/ panel: a fix does not replace its incident", () => {
  for (const [way, script] of Object.entries(WAYS)) {
    test(`the step (${way})`, async () => {
      const r = await rig();
      const { incident, body } = await fixed(r, new Visitor(r), script(r));
      for (const s of steps(body)) {
        assert.equal(s.ok, true, JSON.stringify(s));
        assert.equal(s.settled, undefined, JSON.stringify(s));
        assert.notEqual(s.replaced, incident);
        assert.doesNotMatch(s.summary, /^(updated|faded|corrected):/);
      }
      // The words shown: the fix as kept, and for a settle alone what it did to the incident, whose words follow the colon.
      assert.deepEqual(steps(body).map((s) => s.summary), way === "a settle alone" ? [FIX, `since resolved: ${INCIDENT}`] : [FIX]);
    });

    test(`the panel's state, now and on a reload (${way})`, async () => {
      const r = await rig();
      const v = new Visitor(r);
      const { incident, body } = await fixed(r, v, script(r));
      for (const b of [body, (await v.go("/demo/state")).body]) {
        const old = kept(b).find((k) => k.id === incident)!;
        assert.ok(old !== undefined, JSON.stringify(b["kept"]));
        assert.equal(old.state, undefined, JSON.stringify(old));
        // And the fix is not shown as a change of it.
        const fix = kept(b).find((k) => k.text === FIX)! as Kept & { changed?: unknown };
        assert.ok(fix.changed === undefined || fix.changed === null, JSON.stringify(fix));
      }
    });

    test(`the next turn's prompt (${way})`, async () => {
      const r = await rig();
      const v = new Visitor(r);
      const { incident } = await fixed(r, v, script(r));
      r.model.push(reply("Mind how you go."));
      assert.equal((await v.say("Off to the cellar.")).status, 200);
      const system = r.model.requests.at(-1)!.system.map((x) => x.text).join("\n");
      assert.ok(system.includes(incident), "the incident is in front of the model, by id");
      assert.ok(!system.includes("no longer current"), system.slice(-400));
    });
  }
});
