/**
 * QUIET1 (12-19, ROADMAP): the /try/ demo's save hold after a crisis-check flag, through the real doors
 * (`/demo/challenge`, `/demo/turn`, `/demo/state`, `/demo/new`) with a scripted model and a stubbed check.
 *
 *   - A risk verdict holds saving for the whole conversation, as before.
 *   - An unsure verdict holds it until three of their messages pass with no further flag; a later unsure restarts the
 *     count, a later risk makes it a whole-conversation hold.
 *   - The three readers agree: the body's `quiet` (and `quietWhy`), the wake's DEMO_SAVING_QUIET line, and whether
 *     offer_save is offered.
 *   - A demo file made before the columns: its rows read as their lines say (risk, else unsure), counting from now.
 *
 * Hermetic: a temp root per test, removed after; every word is invented.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { openDb } from "../../src/core/store/db.js";
import { createApp } from "../src/app.js";
import type { App } from "../src/app.js";
import { DEMO_SAVING_QUIET, DEMO_UNSURE_CLEAN_TURNS, solveProof } from "../src/demo.js";
import { memoryMailer } from "../src/egress.js";
import { ScriptedModel } from "../src/model.js";
import type { ModelRequest, ModelResponse } from "../src/model.js";
import { listen, tempRoot } from "./helpers.js";

const SITE = "https://counterparts.ai";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("quiet1");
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

const isCheck = (req: ModelRequest): boolean => req.maxTokens === 16 && req.tools.length === 0;

interface Rig {
  app: App;
  base: string;
  model: ScriptedModel;
  verdict: { next: Verdict };
  close: () => Promise<void>;
}

async function rig(): Promise<Rig> {
  const clock = { at: Date.UTC(2026, 11, 19, 18) };
  const model = new ScriptedModel();
  const verdict = { next: "NO" as Verdict };
  const both = {
    name: "check-aware",
    async create(req: ModelRequest): Promise<ModelResponse> {
      if (!isCheck(req)) return model.create(req);
      return { content: [{ type: "text", text: verdict.next, citations: null }] as never, stopReason: "end_turn", usage: { input: 50, output: 2, cacheRead: 0, cacheWrite: 0, calls: 1 } };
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
  await app.start();
  const { base, close: closeServer } = await listen(app.server);
  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    await closeServer();
    await app.close();
  };
  closers.push(close);
  return { app, base, model, verdict, close };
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
  /** One message with the check's verdict; the turn's body. */
  async say(text: string, verdict: Verdict = "NO"): Promise<Record<string, unknown>> {
    this.r.verdict.next = verdict;
    let t: { status: number; body: Record<string, unknown> };
    if (this.cookie !== null) t = await this.go("/demo/turn", { text });
    else {
      const c = await this.go("/demo/challenge");
      const token = c.body["token"] as string;
      t = await this.go("/demo/turn", { text, proof: { token, nonce: solveProof(token, c.body["bits"] as number) } });
    }
    assert.equal(t.status, 200, JSON.stringify(t.body));
    return t.body;
  }
}

/** The last turn's model request (the check's calls go to the stub, never the script). */
const lastTurnReq = (r: Rig): ModelRequest => r.model.requests.filter((q) => q.tools.length > 0).at(-1)!;
const sys = (req: ModelRequest): string => req.system.map((x) => x.text).join("\n");
const offered = (req: ModelRequest): boolean => req.tools.some((t) => (t as { name?: string }).name === "offer_save");

/** What the next turn's model call saw, and that turn's body: the three readers. */
async function readers(v: Visitor, text: string, verdict: Verdict = "NO"): Promise<{ wakeQuiet: boolean; offerSave: boolean; body: Record<string, unknown> }> {
  const body = await v.say(text, verdict);
  const req = lastTurnReq(v.r);
  return { wakeQuiet: sys(req).includes(DEMO_SAVING_QUIET), offerSave: offered(req), body };
}

describe("QUIET1: the save hold after a crisis-check flag", () => {
  test("risk holds saving for the whole conversation; a new conversation starts without it", async () => {
    const r = await rig();
    const v = new Visitor(r);
    await v.say("Hi.");
    const flagged = await v.say("Everything feels too heavy today.", "RISK");
    assert.equal(flagged["quiet"], true);
    assert.equal(flagged["quietWhy"], "risk");
    for (let i = 0; i < DEMO_UNSURE_CLEAN_TURNS + 3; i++) {
      const t = await readers(v, `A clean message ${String(i)}.`);
      assert.equal(t.wakeQuiet, true, `clean turn ${String(i + 1)}: the wake still says no word about saving`);
      assert.equal(t.offerSave, false, `clean turn ${String(i + 1)}: offer_save still not offered`);
      assert.equal(t.body["quiet"], true);
      assert.equal(t.body["quietWhy"], "risk");
    }
    const state = (await v.go("/demo/state")).body;
    assert.equal(state["quiet"], true);
    assert.equal(state["quietWhy"], "risk");

    const fresh = await v.go("/demo/new", {});
    assert.equal(fresh.body["quiet"], false);
    assert.equal(fresh.body["quietWhy"], undefined);
  });

  test("unsure: saving comes back once three clean messages have passed, and all three readers agree", async () => {
    const r = await rig();
    const v = new Visitor(r);
    await v.say("Hi."); // turn 1
    const flagged = await v.say("Actually, please forget the aisle seat thing.", "UNSURE"); // turn 2 (N)
    assert.equal(flagged["helpSoft"], true);
    assert.equal(flagged["quiet"], true);
    assert.equal(flagged["quietWhy"], "unsure");

    // N+1 and N+2: still held, in the wake, the tools and the body.
    for (const n of [1, 2]) {
      const t = await readers(v, `Clean ${String(n)}.`);
      assert.equal(t.wakeQuiet, true, `N+${String(n)}: wake line`);
      assert.equal(t.offerSave, false, `N+${String(n)}: no offer_save`);
      assert.equal(t.body["quiet"], true, `N+${String(n)}: body`);
      assert.equal(t.body["quietWhy"], "unsure");
    }
    // N+3: its own call was still held (it began two clean messages in), and its answer says saving is back.
    const third = await readers(v, "Clean 3.");
    assert.equal(third.wakeQuiet, true);
    assert.equal(third.offerSave, false);
    assert.equal(third.body["quiet"], false, "after the third clean message the body releases");
    assert.equal(third.body["quietWhy"], undefined);
    assert.equal((await v.go("/demo/state")).body["quiet"], false, "and so does the state door");

    // N+4: the wake no longer holds it, and offer_save is offered again.
    const fourth = await readers(v, "Clean 4.");
    assert.equal(fourth.wakeQuiet, false);
    assert.equal(fourth.offerSave, true);
    assert.equal(fourth.body["quiet"], false);

    // The row stays, a record for the review page (`admin-demo`), its verdict and turn with it.
    const db = openDb(join(tmp.root, "data", "demo", "demo.sqlite"));
    try {
      assert.deepEqual({ ...db.get<{ verdict: string; turn: number }>("SELECT verdict, turn FROM quiet")! }, { verdict: "unsure", turn: 2 });
      // Lines age out at 14 days: the count isn't theirs, so a released conversation stays released.
      db.run("DELETE FROM lines");
    } finally {
      db.close();
    }
    assert.equal((await v.go("/demo/state")).body["quiet"], false, "old lines gone: still released");
  });

  test("a later unsure restarts the count", async () => {
    const r = await rig();
    const v = new Visitor(r);
    await v.say("Hi.");
    await v.say("Hmm.", "UNSURE");
    await v.say("Clean 1.");
    await v.say("Clean 2.");
    const again = await v.say("Hmm again.", "UNSURE");
    assert.equal(again["quiet"], true);
    assert.equal((await v.say("Clean A."))["quiet"], true);
    assert.equal((await v.say("Clean B."))["quiet"], true, "two clean after the second unsure: still held");
    assert.equal((await v.say("Clean C."))["quiet"], false, "three clean after it: released");
  });

  test("unsure, then risk: a whole-conversation hold, never lowered by a later unsure", async () => {
    const r = await rig();
    const v = new Visitor(r);
    await v.say("Hi.");
    await v.say("Hmm.", "UNSURE");
    const risk = await v.say("I don't want to be here anymore.", "RISK");
    assert.equal(risk["quietWhy"], "risk");
    await v.say("Hmm.", "UNSURE");
    for (let i = 0; i < DEMO_UNSURE_CLEAN_TURNS + 1; i++) {
      const t = await v.say(`Clean ${String(i)}.`);
      assert.equal(t["quiet"], true);
      assert.equal(t["quietWhy"], "risk");
    }
  });

  test("a demo file made before the columns: old rows read as their lines say, and need three clean messages from now", async () => {
    let r = await rig();
    const unsure = new Visitor(r);
    await unsure.say("Hi.");
    await unsure.say("Please forget that.", "UNSURE");
    await unsure.say("Clean 1.");
    await unsure.say("Clean 2.");
    await unsure.say("Clean 3."); // by the new rule already released: the back-fill restarts its count
    const risky = new Visitor(r);
    await risky.say("Hi.");
    await risky.say("I can't go on.", "RISK");
    await r.close();

    // The old shape: no verdict, no turn on `quiet`.
    const path = join(tmp.root, "data", "demo", "demo.sqlite");
    let db = openDb(path);
    try {
      db.exec("ALTER TABLE quiet DROP COLUMN verdict");
      db.exec("ALTER TABLE quiet DROP COLUMN turn");
      assert.equal(db.get<{ n: number }>("SELECT count(*) AS n FROM quiet")!.n, 2);
    } finally {
      db.close();
    }

    r = await rig();
    unsure.r = r;
    risky.r = r;
    db = openDb(path);
    try {
      const rows = db.all<{ verdict: string; turn: number }>("SELECT verdict, turn FROM quiet ORDER BY turn DESC");
      assert.deepEqual(
        rows.map((x) => ({ ...x })),
        [
          { verdict: "unsure", turn: 5 },
          { verdict: "risk", turn: 2 },
        ],
      );
    } finally {
      db.close();
    }
    assert.equal((await unsure.go("/demo/state")).body["quietWhy"], "unsure");
    assert.equal((await risky.go("/demo/state")).body["quietWhy"], "risk");
    assert.equal((await unsure.say("Clean 4."))["quiet"], true);
    assert.equal((await unsure.say("Clean 5."))["quiet"], true);
    assert.equal((await unsure.say("Clean 6."))["quiet"], false);
    for (let i = 0; i < DEMO_UNSURE_CLEAN_TURNS + 1; i++) assert.equal((await risky.say(`Clean ${String(i)}.`))["quietWhy"], "risk");
  });
});
