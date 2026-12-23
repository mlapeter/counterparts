/**
 * Undoing a forget on /try/, through its real doors with a scripted model and the real engine: the memory comes back with
 * the earlier versions the forget took along, each marked as it was; a second forget takes them all again and the timer
 * erases them. And the log's steps after a forget: each keeps what it did, in fixed words, with none of the memory's.
 *
 * Hermetic: a temp root per test, removed after; a stub spawner; every word is invented.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { openDb } from "../../src/core/store/db.js";
import { createApp } from "../src/app.js";
import type { App } from "../src/app.js";
import { DEMO_FRAME, DEMO_STEP_WORDS, Demo, solveProof } from "../src/demo.js";
import { memoryMailer } from "../src/egress.js";
import { ScriptedModel } from "../src/model.js";
import { StoreLocked } from "../src/tenants.js";
import { listen, tempRoot } from "./helpers.js";

const HOUR = 3_600_000;
let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("try12");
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
  const make = (): App => createApp({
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
  let app = make();
  await app.start();
  let { base, close } = await listen(app.server);
  closers.push(() => app.close());
  closers.push(() => close());
  /** The server stopped and started again on the same files. */
  const restart = async (): Promise<void> => {
    await close();
    await app.close();
    app = make();
    await app.start();
    ({ base, close } = await listen(app.server));
  };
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
  /** As `say`, but the store's next open after the model's last word (the turn's own read of it) fails with `err`. */
  const sayUnread = async (err: Error, text: string, ...tools: Tool[]): Promise<Body> => {
    clock.at += 60_000;
    for (const tool of tools) model.push(() => ({ tool }));
    let failed = 0;
    model.push(() => {
      const tenants = app.tenants;
      const open = tenants.withTenant;
      tenants.withTenant = (() => {
        tenants.withTenant = open;
        failed += 1;
        return Promise.reject(err);
      }) as typeof open;
      return { text: "All right." };
    });
    const said = await go("/demo/turn", { text });
    assert.equal(failed, 1);
    return said;
  };
  /** As `say`, but the turn ends where it would call `step`, as at a crash, and the server starts again. */
  const sayCut = async (step: "noteKept" | "refreshMarks", text: string, ...tools: Tool[]): Promise<void> => {
    clock.at += 60_000;
    for (const tool of tools) model.push(() => ({ tool }));
    model.push(() => ({ text: "All right." }));
    const proto = Demo.prototype as unknown as Record<string, unknown>;
    const was = proto[step];
    proto[step] = () => {
      throw new Error("cut");
    };
    try {
      const res = await fetch(`${base}/demo/turn`, { method: "POST", headers: { origin: "https://counterparts.ai", cookie: cookie!, "content-type": "application/json" }, body: JSON.stringify({ text }) });
      assert.equal(res.status, 500);
      await res.text();
    } finally {
      proto[step] = was;
    }
    await restart();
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
    for (const t of ["visitors", "came", "kept", "kept_marks", "kept_state", "step_log", "steps", "forgotten"]) assert.ok(!JSON.stringify(rows(t)).includes(words), t);
  };
  return { due: () => app.finishDueHolds(), restart, clock, model, go, say, sayUnread, sayCut, rows, inStore, nowhere };
}
const remember = (input: Body): Tool => ({ name: "remember", input: { about: "owner", ...input } });
const recall = (id: string): Tool => ({ name: "recall", input: { ids: [id] } });
const forget = (id: string): Tool => ({ name: "delete_memory", input: { id } });
const undo = (id: string): Tool => ({ name: "delete_memory", input: { id, undo: true } });

const A = "They have two hens called Brindlewick and Tansy.";
const B = "They have one old goose called Brindlewick, not two hens.";
const C = "They have one old goose called Brindlewick, who is nine.";
const STAYS = "They are learning to play the accordion.";

/** A, corrected to B, updated to C; and one memory of its own. */
async function chain(v: Awaited<ReturnType<typeof visitor>>): Promise<[string, string, string]> {
  const id = (b: Body, text: string): string => kept(b).find((k) => k.text === text)!.id;
  const a = id(await v.say("Two hens, and accordion lessons.", remember({ text: A }), remember({ text: STAYS })), A);
  const b = id(await v.say("I made up the hens: one old goose.", remember({ text: B, updates: a, how: "corrected" })), B);
  const c = id(await v.say("He's nine.", remember({ text: C, updates: b })), C);
  return [a, b, c];
}

describe("undoing a forget", () => {
  test("brings back the memory and its earlier versions, marked as they were; a second forget takes them all, and the timer erases them", async () => {
    const v = await visitor();
    const ids = await chain(v);
    const [, , c] = ids;
    const was = (await v.go("/demo/state"))["kept"] as Kept[];
    const stored = await v.inStore(ids);
    assert.deepEqual(was.filter((k) => ids.includes(k.id)).map((k) => k.state), ["corrected", "replaced", undefined]);

    assert.deepEqual(states(await v.say("Forget the goose.", recall(c), forget(c))), [[STAYS, undefined]]);
    assert.deepEqual(await v.inStore(ids), ["held", "held", "held"]);
    await v.nowhere("Brindlewick");

    // Later, near the end of the window: all three come back.
    v.clock.at += 20 * HOUR;
    const back = await v.say("No, bring that back.", { name: "recall", input: { handle: "deleted" } }, undo(c));
    assert.deepEqual(states(back), [[STAYS, undefined], [A, "corrected"], [B, "replaced"], [C, undefined]]);
    const by = (b: Kept[]): (string | undefined)[] => ids.map((id) => b.find((k) => k.id === id)!.stateBy);
    assert.deepEqual(by(kept(back)), by(was), "and by which memory");
    assert.deepEqual(back["forgotten"], []);
    assert.deepEqual(await v.inStore(ids), stored, "in the store as before the forget");
    assert.deepEqual(states(await v.go("/demo/state")), states(back), "a reload says the same");

    // The first forget's time comes: nothing is erased.
    v.clock.at += 10 * HOUR;
    assert.equal(await v.due(), 0);
    assert.deepEqual(await v.inStore(ids), stored);

    // Forgotten again: every version, for its own 24 hours.
    const again = await v.say("Forget it after all.", recall(c), forget(c));
    assert.deepEqual(states(again), [[STAYS, undefined]]);
    assert.equal((again["forgotten"] as unknown[]).length, 1);
    assert.deepEqual(await v.inStore(ids), ["held", "held", "held"]);
    await v.nowhere("Brindlewick");
    v.clock.at += 23 * HOUR;
    assert.equal(await v.due(), 0);
    v.clock.at += 2 * HOUR;
    assert.equal(await v.due(), 3);
    assert.deepEqual(await v.inStore(ids), ["erased", "erased", "erased"]);
    assert.deepEqual(states(await v.say("Hi again.")), [[STAYS, undefined]]);
    await v.nowhere("Brindlewick");
  });

  test("each version undone by its own id, then forgotten: all of them go", async () => {
    const v = await visitor();
    const ids = await chain(v);
    const [a, b, c] = ids;
    await v.say("Forget the goose.", recall(c), forget(c));
    const back = await v.say("Bring it all back.", { name: "recall", input: { handle: "deleted" } }, undo(a), undo(b), undo(c));
    assert.deepEqual(states(back), [[STAYS, undefined], [A, "corrected"], [B, "replaced"], [C, undefined]]);
    await v.say("Forget it.", recall(c), forget(c));
    assert.deepEqual(await v.inStore(ids), ["held", "held", "held"]);
    await v.nowhere("Brindlewick");
  });

  test("undone and forgotten again in one message: all held; forgotten and undone in one: all there", async () => {
    const v = await visitor();
    const ids = await chain(v);
    const [, , c] = ids;
    const stored = await v.inStore(ids);
    await v.say("Forget the goose.", recall(c), forget(c));
    assert.deepEqual(states(await v.say("Back. No, forget it.", undo(c), forget(c))), [[STAYS, undefined]]);
    assert.deepEqual(await v.inStore(ids), ["held", "held", "held"]);
    await v.say("Back, please.", undo(c));
    const both = await v.say("Forget it. No, keep it.", forget(c), undo(c));
    assert.equal(kept(both).length, 4);
    assert.deepEqual(await v.inStore(ids), stored);
  });

  test("an earlier version another forgotten memory had replaced too stays forgotten until that one is back", async () => {
    const v = await visitor();
    const id = (b: Body, text: string): string => kept(b).find((k) => k.text === text)!.id;
    const [X, Y, Z] = ["They keep bees behind the Quillmoor allotment.", "They keep two hives of bees behind the Quillmoor allotment.", "They keep three hives of bees behind the Quillmoor allotment."] as const;
    const x = id(await v.say("Bees at Quillmoor.", remember({ text: X })), X);
    const y = id(await v.say("Two hives.", remember({ text: Y, updates: x })), Y);
    const z = id(await v.say("Three now.", remember({ text: Z, updates: x })), Z);
    await v.say("Forget the two.", recall(y), forget(y));
    await v.say("And the three.", recall(z), forget(z));
    assert.deepEqual(await v.inStore([x, y, z]), ["held", "held", "held"]);
    const one = await v.say("Bring back the three.", undo(z));
    assert.deepEqual(kept(one).map((k) => k.id), [z]);
    assert.equal((await v.inStore([x]))[0], "held");
    const two = await v.say("And the two.", undo(y));
    assert.deepEqual(kept(two).map((k) => k.id).sort(), [x, y, z].sort());
    assert.notEqual(kept(two).find((k) => k.id === x)!.state, undefined, "still an earlier version");
  });

  test("an earlier version forgotten by itself too stays forgotten when the other is brought back, and has its own undo", async () => {
    const v = await visitor();
    const ids = await chain(v);
    const [a, b, c] = ids;
    await v.say("Forget the goose.", recall(a), recall(c), forget(c));
    const both = await v.say("And the hens, by itself.", forget(a));
    assert.equal((both["forgotten"] as unknown[]).length, 2);
    const back = await v.say("Bring the goose back.", undo(c));
    assert.deepEqual(states(back), [[STAYS, undefined], [B, "replaced"], [C, undefined]]);
    assert.equal((back["forgotten"] as unknown[]).length, 1);
    assert.deepEqual(await v.inStore(ids), ["held", "live", "live"]);
    await v.nowhere("Tansy");
    const hens = await v.say("The hens too.", undo(a));
    assert.deepEqual(kept(hens).filter((k) => ids.includes(k.id)).map((k) => [k.id, k.state]), [[b, "replaced"], [c, undefined], [a, "corrected"]]);
    assert.deepEqual(hens["forgotten"], []);
  });

  for (const same of [false, true]) {
    test(`the same when that version wasn't shown in this chat, asked for in ${same ? "the same" : "a later"} message`, async () => {
      const v = await visitor();
      const ids = await chain(v);
      const [a, , c] = ids;
      v.model.push(() => ({ text: "Hello again." }));
      await v.go("/demo/new", {});
      if (same) await v.say("Forget the goose, and the hens by itself.", recall(c), forget(c), forget(a));
      else {
        await v.say("Forget the goose.", recall(c), forget(c));
        const said = await v.say("The hens too, for good.", forget(a));
        assert.equal((said["steps"] as { ok: boolean }[])[0]!.ok, false, "the engine turned it back");
      }
      const back = await v.say("Bring the goose back.", { name: "recall", input: { handle: "deleted" } }, undo(c));
      assert.deepEqual(states(back), [[STAYS, undefined], [B, "replaced"], [C, undefined]]);
      assert.deepEqual(await v.inStore(ids), ["held", "live", "live"]);
      await v.nowhere("Tansy");
    });
  }

  test("the instructions say so", () => {
    assert.ok(DEMO_FRAME.includes("Deleting a memory takes its earlier versions with it, and undoing that delete (within 24 hours) brings them back with it, still marked replaced or corrected."));
  });
});

describe("the store can't be read once, right after", () => {
  for (const [how, err] of [["a plain error", () => new Error("disk I/O error")], ["StoreLocked", () => new StoreLocked()]] as const) {
    test(`a forget (${how}): the next message takes the earlier versions, after a restart too`, async () => {
      const v = await visitor();
      const ids = await chain(v);
      const [, , c] = ids;
      await v.sayUnread(err(), "Forget the goose.", recall(c), forget(c));
      assert.deepEqual((await v.inStore(ids))[2], "held");
      await v.restart();
      assert.deepEqual(states(await v.say("Hi.")), [[STAYS, undefined]]);
      assert.deepEqual(await v.inStore(ids), ["held", "held", "held"]);
      await v.nowhere("Brindlewick");
      v.clock.at += 25 * HOUR;
      assert.equal(await v.due(), 3);
      assert.deepEqual(await v.inStore(ids), ["erased", "erased", "erased"]);
    });
  }

  test("a forget, and they come back after its erase: the earlier versions go then", async () => {
    const v = await visitor();
    const ids = await chain(v);
    const [, , c] = ids;
    await v.sayUnread(new Error("disk I/O error"), "Forget the goose.", recall(c), forget(c));
    v.clock.at += 25 * HOUR;
    assert.equal(await v.due(), 1);
    assert.deepEqual(states(await v.say("Hi again.")), [[STAYS, undefined]]);
    assert.deepEqual(await v.inStore(ids), ["held", "held", "erased"]);
    await v.nowhere("Brindlewick");
  });

  test("an undo: the next message has them all back; all undone and forgotten in one: all taken", async () => {
    const v = await visitor();
    const ids = await chain(v);
    const [a, b, c] = ids;
    const stored = await v.inStore(ids);
    await v.say("Forget the goose.", recall(c), forget(c));
    await v.sayUnread(new StoreLocked(), "Bring that back.", undo(c));
    assert.deepEqual(states(await v.say("Is it back?")), [[STAYS, undefined], [A, "corrected"], [B, "replaced"], [C, undefined]]);
    assert.deepEqual(await v.inStore(ids), stored);
    await v.say("Forget it.", recall(c), forget(c));
    await v.sayUnread(new StoreLocked(), "All back. No, forget it all.", undo(a), undo(b), undo(c), forget(c));
    assert.deepEqual(states(await v.say("Hi.")), [[STAYS, undefined]]);
    assert.deepEqual(await v.inStore(ids), ["held", "held", "held"]);
    await v.nowhere("Brindlewick");
  });

  for (const step of ["noteKept", "refreshMarks"] as const) {
    for (const hours of [0, 25]) {
      test(`a turn cut short at ${step}, then a message ${String(hours)} hours later: it finishes the forget`, async () => {
        const v = await visitor();
        const ids = await chain(v);
        const [, , c] = ids;
        await v.sayCut(step, "Forget the goose.", recall(c), forget(c));
        v.clock.at += hours * HOUR;
        assert.equal(await v.due(), hours === 0 ? 0 : 1);
        assert.deepEqual(states(await v.say("Hi.")), [[STAYS, undefined]]);
        assert.deepEqual(await v.inStore(ids), ["held", "held", hours === 0 ? "held" : "erased"]);
        await v.nowhere("Brindlewick");
      });
    }
  }

  test("a version brought back by itself later is not taken again", async () => {
    const v = await visitor();
    const ids = await chain(v);
    const [a, , c] = ids;
    await v.sayUnread(new Error("disk I/O error"), "Forget the goose.", recall(a), recall(c), forget(c));
    await v.say("Hi.");
    assert.deepEqual(kept(await v.say("Only the hens back.", undo(a))).map((k) => k.id).includes(a), true);
    assert.equal(kept(await v.say("Hi again.")).some((k) => k.id === a), true);
    assert.notEqual((await v.inStore([a]))[0], "held");
  });
});

describe("the log's steps after a forget", () => {
  test("a feeling noted, a changed mark and an undo keep what they did, and no word of the memory stays", async () => {
    const v = await visitor();
    const TEXT = "They sing in the Marrowfield choir on Tuesdays.";
    const id = kept(await v.say("Choir on Tuesdays.", remember({ text: TEXT })))[0]!.id;
    await v.say("It makes me happy.", recall(id), remember({ text: undefined, about: undefined, feelingsNow: [`${id}: owner: happy (strong) — it cheers them up`] }));
    await v.say("It's about all of us.", recall(id), remember({ text: undefined, about: undefined, remark: { id, about: "world", why: "It is the choir's." } }));
    await v.say("Forget it.", recall(id), forget(id));
    await v.say("Bring it back.", undo(id));
    const steps = async (): Promise<[string, string][]> => ((await v.go("/demo/state"))["allSteps"] as { tool: string; summary: string }[]).filter((s) => s.tool !== "recall").map((s) => [s.tool, s.summary]);
    assert.deepEqual((await steps()).at(-1), ["delete_memory", `brought back: ${TEXT}`]);
    await v.say("Forget it for good.", recall(id), forget(id));
    assert.deepEqual(await steps(), [
      ["remember", DEMO_STEP_WORDS.forgottenSince],
      ["remember", `noted how it feels now: ${DEMO_STEP_WORDS.forgottenSince}`],
      ["remember", `changed who a memory is about: ${DEMO_STEP_WORDS.forgottenSince}`],
      ["delete_memory", DEMO_STEP_WORDS.forgotOne],
      ["delete_memory", "brought back: a memory"],
      ["delete_memory", DEMO_STEP_WORDS.forgotOne],
    ]);
    await v.nowhere("Marrowfield");
  });

  test("changed twice, then forgotten, in one message: no version's words stay, in the answer or after", async () => {
    const v = await visitor();
    const a = kept(await v.say("Two hens.", remember({ text: A })))[0]!.id;
    const known = [a];
    // The id a tool's answer just named, that no earlier one had.
    const fresh = (req: unknown): string => {
      const id = (JSON.stringify(req).match(/\bmem_[0-9a-z]+/g) ?? []).find((x) => !known.includes(x))!;
      known.push(id);
      return id;
    };
    v.model.push(() => ({ tool: remember({ text: B, updates: a }) }));
    v.model.push((req) => ({ tool: remember({ text: C, updates: fresh(req.messages.at(-1)) }) }));
    v.model.push((req) => ({ tool: recall(fresh(req.messages.at(-1))) }));
    v.model.push(() => ({ tool: forget(known[2]!) }));
    const said = await v.say("A goose. He's nine. No, forget it.");
    assert.deepEqual(await v.inStore(known), ["held", "held", "held"]);
    assert.deepEqual((said["steps"] as { summary: string }[]).map((s) => s.summary.replace(/\d+ found/, "n found")), [DEMO_STEP_WORDS.forgottenSince, DEMO_STEP_WORDS.forgottenSince, "looked through its memories: n found", DEMO_STEP_WORDS.forgotOne]);
    await v.nowhere("Brindlewick");
    v.clock.at += 25 * HOUR;
    assert.equal(await v.due(), 3);
    await v.nowhere("Brindlewick");
  });

  test("brought back one by one and all forgotten, in one message: no version's words stay", async () => {
    const v = await visitor();
    const ids = await chain(v);
    const [a, b, c] = ids;
    await v.say("Forget the goose.", recall(c), forget(c));
    const said = await v.say("Bring it all back. No, forget it all.", { name: "recall", input: { handle: "deleted" } }, undo(a), undo(b), undo(c), forget(c));
    assert.deepEqual((said["steps"] as { summary: string }[]).slice(1).map((s) => s.summary), [...Array<string>(3).fill("brought back: a memory"), DEMO_STEP_WORDS.forgotOne]);
    assert.deepEqual(states(said), [[STAYS, undefined]], "none of them back on the panel");
    assert.equal((said["forgotten"] as unknown[]).length, 1);
    assert.deepEqual(await v.inStore(ids), ["held", "held", "held"]);
    await v.nowhere("Brindlewick");
    v.clock.at += 25 * HOUR;
    assert.equal(await v.due(), 3);
    assert.deepEqual(await v.inStore(ids), ["erased", "erased", "erased"]);
    assert.deepEqual(states(await v.say("Hi again.")), [[STAYS, undefined]]);
    await v.nowhere("Brindlewick");
  });

  test("what was looked for goes too, in this message and an earlier one, with its count kept", async () => {
    const v = await visitor();
    const ids = await chain(v);
    const [, , c] = ids;
    const ask = (question: string): Tool => ({ name: "recall", input: { question, mode: "facts" } });
    await v.say("What do you know of him?", ask("old goose called Brindlewick"), ask("zorbulent fern"));
    const said = await v.say("Forget him.", ask("goose Brindlewick nine"), forget(c));
    assert.match((said["steps"] as { summary: string }[])[0]!.summary, /^looked through its memories: [1-9]\d* found$/);
    await v.nowhere("Brindlewick");
    await v.nowhere("zorbulent");
  });
});
