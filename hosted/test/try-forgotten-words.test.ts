/**
 * WHAT A FORGET CLEARS AT /try/, in the log of a message that also made the memory: its earlier versions' steps are in
 * fixed words too, in the answer, at a reload and after the erase; and so is what was looked for.
 *
 * Through the real doors (`/demo/*`) with a scripted model and the real engine. Hermetic: a temp root per test, removed
 * after; a stub spawner; every word is invented.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { openDb } from "../../src/core/store/db.js";
import { createApp } from "../src/app.js";
import type { App } from "../src/app.js";
import { solveProof } from "../src/demo.js";
import { memoryMailer } from "../src/egress.js";
import { ScriptedModel } from "../src/model.js";
import type { ModelRequest } from "../src/model.js";
import { listen, tempRoot } from "./helpers.js";

const HOUR = 3_600_000;
let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("forgotwords");
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await Promise.resolve(c()).catch(() => undefined);
  tmp.remove();
});

type Body = Record<string, unknown>;
type Kept = { id: string; text: string; state?: string; stateBy?: string };
type Tool = { name: string; input: Body };
const kept = (b: Body): Kept[] => b["kept"] as Kept[];
const states = (b: Body): [string, string | undefined][] => kept(b).map((k) => [k.text, k.state]);

/** One visitor of a real app, its model answering each message with these tool calls, then a line. */
async function visitor() {
  const clock = { at: Date.UTC(2026, 11, 21, 18) };
  const model = new ScriptedModel();
  const root = join(tmp.root, "data");
  const app: App = createApp({
    dataRoot: root,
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
  let cookie: string | null = null;
  const go = async (path: string, body?: Body): Promise<Body> => {
    const res = await fetch(`${base}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { origin: "https://counterparts.ai", ...(cookie === null ? {} : { cookie }), ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(20_000),
    });
    const set = /^(cp_demo=[^;]+)/.exec(res.headers.get("set-cookie") ?? "");
    if (set !== null) cookie = set[1]!;
    const text = await res.text();
    assert.equal(res.status, 200, text);
    return JSON.parse(text) as Body;
  };
  const say = async (text: string, ...tools: Tool[]): Promise<Body> => {
    clock.at += 60_000;
    for (const tool of tools) model.push(() => ({ tool }));
    model.push(() => ({ text: "All right." }));
    if (cookie !== null) return go("/demo/turn", { text });
    const c = await go("/demo/challenge");
    return go("/demo/turn", { text, proof: { token: c["token"], nonce: solveProof(c["token"] as string, c["bits"] as number) } });
  };
  const rows = (table: string): Body[] => {
    const db = openDb(join(root, "demo", "demo.sqlite"));
    try {
      return db.all<Body>(`SELECT * FROM ${table}`);
    } finally {
      db.close();
    }
  };
  const storeId = (): string => rows("visitors")[0]!["store_id"] as string;
  /** Each id in the store now: live, earlier (corrected or replaced), held for the erase, or erased. */
  const inStore = (ids: readonly string[]): Promise<string[]> =>
    app.tenants.withTenant(storeId(), {}, (t, server) =>
      t.serial(async () => {
        const store = server.counterpart.store;
        return ids.map((id) => {
          const row = store.row(id);
          if (row === undefined || (store.deniedIds().includes(id) && store.holdState(id) === null)) return "erased";
          return store.isHeld(id) ? "held" : row.archived !== 0 || row.superseded_by !== null ? "earlier" : "live";
        });
      }),
    );
  /** Nowhere in the demo's own tables, nor in what the state door says beside the chat's lines. */
  const nowhere = async (words: string): Promise<void> => {
    const { lines: _lines, ...rest } = await go("/demo/state?debug=1");
    assert.ok(!JSON.stringify(rest).includes(words), "the state door");
    for (const t of ["kept", "kept_marks", "kept_state", "step_log", "steps", "forgotten"]) assert.ok(!JSON.stringify(rows(t)).includes(words), t);
  };
  return { app, clock, model, go, say, storeId, nowhere };
}
const remember = (input: Body): Tool => ({ name: "remember", input: { about: "owner", ...input } });
const recall = (id: string): Tool => ({ name: "recall", input: { ids: [id] } });
const forget = (id: string): Tool => ({ name: "delete_memory", input: { id } });

const A = "They have two hens called Brindlewick and Tansy.";
const B = "They have one old goose called Brindlewick, not two hens.";
const C = "They have one old goose called Brindlewick, who is nine.";

describe("a forget leaves no words in the log", () => {
  test("changed twice and forgotten, all in one message", async () => {
    const v = await visitor();
    const a = kept(await v.say("Two hens.", remember({ text: A }))).find((k) => k.text === A)!.id;
    // As a model does it: each new id is read off the engine's last answer.
    const seen = [a];
    const next = (req: ModelRequest): string => {
      const id = [...JSON.stringify(req.messages.at(-1)).matchAll(/mem_[0-9a-f]{12}/g)].map((m) => m[0]).find((x) => !seen.includes(x))!;
      seen.push(id);
      return id;
    };
    v.model.push(
      () => ({ tool: remember({ text: B, updates: a, how: "corrected" }) }),
      (req) => ({ tool: remember({ text: C, updates: next(req) }) }),
      (req) => ({ tool: recall(next(req)) }),
      () => ({ tool: forget(seen[2]!) }),
    );
    const said = await v.say("One goose, not hens. He's nine. No, forget all that.");
    assert.deepEqual(kept(said), [], "all three are off the panel");
    assert.ok(!JSON.stringify(said["steps"]).includes("Brindlewick"), "nor in this message's own answer");
    await v.nowhere("Brindlewick");
    v.clock.at += 25 * HOUR;
    await v.app.finishDueHolds();
    await v.nowhere("Brindlewick");
  });

  test("looked for by its words, then forgotten: the question goes too, this message's and an earlier one's", async () => {
    const v = await visitor();
    const a = kept(await v.say("Two hens.", remember({ text: A }))).find((k) => k.text === A)!.id;
    const ask = (question: string): Tool => ({ name: "recall", input: { question, mode: "facts" } });
    const before = await v.say("Who are my hens?", ask('hens called "Brindlewick": and Tansy'));
    assert.ok(JSON.stringify(before["steps"]).includes("Brindlewick"), "said while it is kept");
    const said = await v.say("Forget the hens.", ask("two hens called Brindlewick"), forget(a));
    assert.deepEqual((said["steps"] as Body[]).map((x) => x["summary"]), ["looked through its memories: 1 found", "forgot a memory"]);
    await v.nowhere("Brindlewick");
  });

  test("what was only changed keeps its words", async () => {
    const v = await visitor();
    const a = kept(await v.say("Two hens.", remember({ text: A }))).find((k) => k.text === A)!.id;
    await v.say("One old goose.", remember({ text: B, updates: a, how: "corrected" }));
    const steps = JSON.stringify((await v.go("/demo/state"))["allSteps"]);
    assert.ok(steps.includes(A) && steps.includes(B), steps);
  });
});
