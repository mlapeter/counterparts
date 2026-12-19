/**
 * RES1d (2026-12-17): the private chat's panel, through its real doors with a scripted model (Mike's first chat with
 * Reel, via ROADMAP: the list ran on, "Subconscious" showed a tidy-up note with a raw memory id, the close-up was bare,
 * and "Memory at work" stayed at 0 while Reel recalled).
 *
 *   - `state` and `turn` list memories in `/demo/state`'s kept shape: marks (importance, feelings with levels, weight,
 *     said by, kind, strength today, what it changed), a state for one no longer current, and the forgetting curve on
 *     the newest it lived only. `state` calls no model.
 *   - A note beside a settle that names a memory by id is `housekeeping`, and no memory id reaches any words: each is
 *     named by that memory's words (title, else its start), an unknown one dropped. A step's words stay its memory's.
 *   - The engine's own per-turn recall ("came to mind") is a recall step, in the turn's steps and in `allSteps`.
 *
 * Hermetic: a temp root per test, removed after; every word is invented.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { createApp } from "../src/app.js";
import { memoryMailer } from "../src/egress.js";
import { AnthropicModel, ScriptedModel } from "../src/model.js";
import type { Model } from "../src/model.js";
import { residentCommand } from "../src/residents.js";
import { claimHold } from "../../src/core/removal-hold.js";
import { nameOfRow, withoutIds } from "../src/resident-chat.js";
import { listen, tempRoot } from "./helpers.js";

const SITE = "https://counterparts.ai";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("res1d");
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

interface Memory {
  id: string;
  text: string;
  title: string | null;
  kind?: string;
  state?: string;
  stateBy?: string;
  housekeeping?: true;
  salience?: number;
  feelings?: string[];
  weight?: number;
  saidBy?: string;
  strengthToday?: number;
  changed?: { was: string };
  curve?: unknown;
}
type Step = { tool: string; ok: boolean; summary: string; settled?: string; replaced?: string; turn?: number };

async function rig(real: Model | null = null) {
  const clock = { at: Date.UTC(2026, 11, 17, 18) };
  const model = new ScriptedModel();
  const app = createApp({
    dataRoot: join(tmp.root, "data"),
    publicOrigin: "http://127.0.0.1:1",
    mailer: memoryMailer(),
    embedder: null,
    spawner: () => ({ pid: 4242 }),
    now: () => clock.at,
    storeClock: () => clock.at,
    residents: { model: real ?? model },
  });
  closers.push(() => app.close());
  await app.start();
  const { base, close } = await listen(app.server);
  closers.push(close);
  app.residents!.add("reel", { model: "claude-opus-5-5" });
  const out = residentCommand(app.accounts, ["reel", "chat-link", "mike"], clock.at);
  const k = /#k=([A-Za-z0-9_-]{43})$/.exec(out.text)?.[1];
  assert.ok(k !== undefined, out.text);
  const post = async (door: "state" | "turn" | "close", body: Record<string, unknown> = {}): Promise<Record<string, unknown>> => {
    const res = await fetch(`${base}/resident/reel/${door}`, { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: JSON.stringify({ ...body, k }), signal: AbortSignal.timeout(20_000) });
    assert.equal(res.status, 200, `${door} ${res.status}`);
    return (await res.json()) as Record<string, unknown>;
  };
  return { app, model, post, clock };
}

/** The answer's words with its id fields taken out: what a person could read. */
function words(body: Record<string, unknown>): string {
  return JSON.stringify(body, (key, v: unknown) => (key === "id" || key === "stateBy" || key === "replaced" ? undefined : v));
}

describe("the private chat's panel (RES1d)", () => {
  test("memories carry /demo/state's marks; the curve rides the newest it lived only; state calls no model", async () => {
    const r = await rig();
    r.model.push(
      () => ({ tool: { name: "remember", input: { text: "Mike is nervous about Friday's screening at the Marquee.", about: "owner", saidBy: "owner", feelings: [{ word: "nervous", level: "strong" }] } } }),
      () => ({ text: "Friday, then." }),
    );
    const t1 = await r.post("turn", { text: "I'm nervous about Friday's screening." });
    const m = (t1["memories"] as Memory[])[0]!;
    assert.equal(m.text, "Mike is nervous about Friday's screening at the Marquee.");
    assert.equal(typeof m.salience, "number");
    assert.ok(m.feelings?.some((f) => /^nervous \(strong\)$/.test(f)), JSON.stringify(m.feelings));
    assert.equal(typeof m.weight, "number");
    assert.equal(m.saidBy, "you", "the demo's words for who said it (owner)");
    assert.equal(typeof m.kind, "string");
    assert.equal(typeof m.strengthToday, "number");
    assert.ok(m.curve !== undefined, "the newest it lived carries the curve");
    assert.equal(m.housekeeping, undefined);
    assert.equal(m.state, undefined);

    r.model.push(() => ({ tool: { name: "remember", input: { text: "The Marquee's projector got its new bulb.", about: "world" } } }), () => ({ text: "Good." }));
    await r.post("turn", { text: "The projector has its new bulb." });
    const asked = r.model.requests.length;
    const s = await r.post("state");
    assert.equal(r.model.requests.length, asked, "state reaches no model");
    const ms = s["memories"] as Memory[];
    assert.equal(ms.filter((x) => x.curve !== undefined).length, 1, "one curve");
    assert.ok(ms[0]!.curve !== undefined, "on the newest (hosted lists newest first)");
  });

  test("a note beside a settle names no id: it is housekeeping, the corrected one says so, and every id is named by that memory's words", async () => {
    const r = await rig();
    r.model.push(() => ({ tool: { name: "remember", input: { text: "Mike gave a provisional yes to the Friday screening.", about: "owner" } } }), () => ({ text: "Noted." }));
    await r.post("turn", { text: "Provisional yes for Friday." });
    r.clock.at += 60_000;
    r.model.push(() => ({ tool: { name: "remember", input: { text: "Mike said yes to Friday's screening, provisionally, a second time.", about: "owner" } } }), () => ({ text: "Noted again." }));
    const t2 = await r.post("turn", { text: "Yes for Friday, again." });
    const [second, first] = (t2["memories"] as Memory[]).map((x) => x.id);
    assert.ok(first !== undefined && second !== undefined);
    r.clock.at += 60_000;
    // The tidy-up: text beside a settle (stored as its own memory), naming the memory it keeps by id, and a reply
    // that names one too, and an id the store never had.
    r.model.push(
      () => ({ tool: { name: "remember", input: { text: `Duplicate of ${first}, the provisional yes; this one's date is dropped.`, settle: { holds: first, over: second, how: "corrected", why: "a duplicate" } } } }),
      () => ({ text: `Tidied: ${second} folded into ${first}. Also mem_0000deadbeef is gone.` }),
    );
    const t3 = await r.post("turn", { text: "Tidy up the Friday notes." });
    assert.doesNotMatch(words(t3), /mem_/, "no memory id in the turn's words");
    const s = await r.post("state");
    assert.doesNotMatch(words(s), /mem_/, "no memory id in the state's words");
    const ms = s["memories"] as Memory[];
    const note = ms.find((x) => x.text.startsWith("Duplicate of"));
    assert.ok(note !== undefined, JSON.stringify(ms));
    assert.equal(note.text, "Duplicate of “Mike gave a provisional yes to the Friday screening.”, the provisional yes; this one's date is dropped.");
    assert.equal(note.housekeeping, true);
    assert.equal(note.curve, undefined, "never the curve's");
    // The duplicate it corrected is archived: out of the list (the list is what isn't archived), never "live".
    const corrected = ms.find((x) => x.id === second);
    assert.ok(corrected === undefined || corrected.state === "corrected", JSON.stringify(corrected));
    // The newest it lived: the first, the curve on it.
    const lived = ms.find((x) => x.state === undefined && x.housekeeping === undefined);
    assert.equal(lived?.id, first);
    assert.ok(lived?.curve !== undefined);
    // The reply: ids named, an unknown one dropped and the spacing mended.
    assert.equal(t3["reply"], "Tidied: “Mike said yes to Friday's screening, provisionally, a secon…” folded into “Mike gave a provisional yes to the Friday screening.”. Also is gone.");
    const lines = s["lines"] as { role: string; text: string }[];
    assert.equal(lines.at(-1)?.text, t3["reply"]);
    // The step's words are the memory's, so the page matches them.
    const steps = t3["steps"] as Step[];
    assert.ok(steps.some((x) => x.tool === "remember" && x.summary === note.text), JSON.stringify(steps));
    assert.ok((s["allSteps"] as Step[]).some((x) => x.summary === note.text && x.turn === 3));
  });

  test("a memory it forgot is never named: its id in a reply is dropped, not turned into its words", async () => {
    const r = await rig();
    r.model.push(() => ({ tool: { name: "remember", input: { text: "Odile's locker code is 4417.", about: "other" } } }), () => ({ text: "Kept." }));
    const t1 = await r.post("turn", { text: "Odile's locker code is 4417." });
    const id = (t1["memories"] as Memory[])[0]!.id;
    r.clock.at += 60_000;
    r.model.push(() => ({ tool: { name: "recall", input: { ids: [id] } } }), () => ({ tool: { name: "delete_memory", input: { id } } }), () => ({ text: `Forgot ${id} as asked.` }));
    const t2 = await r.post("turn", { text: "Please forget the locker code." });
    assert.ok((t2["steps"] as Step[]).some((x) => x.tool === "delete_memory" && x.ok), JSON.stringify(t2["steps"]));
    assert.equal(t2["reply"], "Forgot as asked.", "the id dropped, never named by the forgotten memory's words");
    assert.deepEqual((await r.post("state"))["memories"], [], "not listed");
  });

  test("a forgotten memory whose hold an erase has claimed: never named, never listed, never what another changed from", async () => {
    const r = await rig();
    r.model.push(() => ({ tool: { name: "remember", input: { text: "The screening is on Friday at seven.", about: "world" } } }), () => ({ text: "Seven." }));
    const older = ((await r.post("turn", { text: "Friday at seven." }))["memories"] as Memory[])[0]!.id;
    r.clock.at += 60_000;
    r.model.push(() => ({ tool: { name: "remember", input: { text: "The screening moved to Friday at eight.", about: "world" } } }), () => ({ text: "Eight." }));
    const newer = ((await r.post("turn", { text: "Now eight." }))["memories"] as Memory[]).find((m) => m.text.includes("eight"))!.id;
    r.clock.at += 60_000;
    r.model.push(() => ({ tool: { name: "remember", input: { settle: { holds: newer, over: older, how: "changed", why: "the time moved" } } } }), () => ({ text: "Settled." }));
    const t3 = await r.post("turn", { text: "Eight, not seven." });
    assert.deepEqual((t3["memories"] as Memory[]).find((m) => m.id === newer)?.changed, { was: "The screening is on Friday at seven." }, "before the forget");
    r.clock.at += 60_000;
    r.model.push(() => ({ tool: { name: "recall", input: { ids: [older] } } }), () => ({ tool: { name: "delete_memory", input: { id: older } } }), () => ({ text: "Forgot it." }));
    await r.post("turn", { text: "Forget the seven o'clock one." });
    // The erase claims the hold (an erase under way, or one that failed): `isHeld` is false from here.
    const claimed = await r.app.residents!.read("reel", (server) => {
      const store = server.counterpart.store;
      claimHold(store, older, r.clock.at, { console: true });
      return !store.isHeld(older) && store.deniedIds().includes(older);
    });
    assert.ok(claimed, "the hold is claimed, and the memory denied");
    r.clock.at += 60_000;
    r.model.push(() => ({ text: `About ${older}: gone.` }));
    const t5 = await r.post("turn", { text: "Is it gone?" });
    assert.equal(t5["reply"], "About: gone.");
    const s = await r.post("state");
    // (This open conversation's own lines and log still hold its words, as they did before RES1d: not the panel's.)
    assert.doesNotMatch(JSON.stringify(s["memories"]), /seven/, "its words are in no memory, name or changed");
    assert.equal((s["memories"] as Memory[]).find((m) => m.id === newer)?.changed, undefined);
    assert.ok(!(s["memories"] as Memory[]).some((m) => m.id === older));
  });

  test("a reply that named a memory forgets its name once the memory is forgotten (named at answer time, kept as said)", async () => {
    const r = await rig();
    r.model.push(() => ({ tool: { name: "remember", input: { text: "Odile's locker is number forty.", about: "other" } } }), () => ({ text: "Kept." }));
    const id = ((await r.post("turn", { text: "Odile's locker is forty." }))["memories"] as Memory[])[0]!.id;
    r.clock.at += 60_000;
    r.model.push(() => ({ text: `I have ${id} on that.` }));
    const t2 = await r.post("turn", { text: "What's her locker?" });
    assert.equal(t2["reply"], "I have “Odile's locker is number forty.” on that.");
    r.clock.at += 60_000;
    r.model.push(() => ({ tool: { name: "recall", input: { ids: [id] } } }), () => ({ tool: { name: "delete_memory", input: { id } } }), () => ({ text: "Forgot it." }));
    await r.post("turn", { text: "Forget the locker." });
    const lines = (await r.post("state"))["lines"] as { role: string; text: string }[];
    assert.equal(lines[3]?.text, "I have on that.", JSON.stringify(lines));
  });

  test("a turn whose later model call fails still shows the calls that landed (the live server makes each call once)", async () => {
    const r = await rig();
    r.model.push(
      () => ({ tool: { name: "remember", input: { text: "Mike decided the screening goes ahead.", about: "owner" } } }),
      () => {
        throw new Error("overloaded");
      },
    );
    let failed = false;
    try {
      await r.post("turn", { text: "Go ahead with the screening." });
    } catch {
      failed = true;
    }
    assert.ok(failed, "the turn answered 500");
    const s = await r.post("state");
    assert.equal(s["open"], true, "kept open: its memory work landed");
    assert.deepEqual(
      (s["allSteps"] as Step[]).map((x) => [x.tool, x.ok, x.summary, x.turn]),
      [["remember", true, "Mike decided the screening goes ahead.", 1]],
    );
    assert.deepEqual(s["lines"], [], "the message itself failed: no lines");
    // The message sent again: the next turn.
    r.model.push(() => ({ text: "It's kept." }));
    const t = await r.post("turn", { text: "Go ahead with the screening." });
    assert.equal(t["turn"], 2);
    assert.equal(((await r.post("state"))["allSteps"] as Step[]).length, 1);
  });

  test("a memory that changed an older one says what it was", async () => {
    const r = await rig();
    r.model.push(() => ({ tool: { name: "remember", input: { text: "The screening is on Friday at seven.", about: "world" } } }), () => ({ text: "Seven." }));
    const t1 = await r.post("turn", { text: "Friday at seven." });
    const older = (t1["memories"] as Memory[])[0]!.id;
    r.model.push(() => ({ tool: { name: "remember", input: { text: "The screening moved to Friday at eight.", about: "world" } } }), () => ({ text: "Eight now." }));
    r.clock.at += 60_000;
    const t2 = await r.post("turn", { text: "It moved to eight." });
    const newer = (t2["memories"] as Memory[]).find((x) => x.text === "The screening moved to Friday at eight.")!;
    r.model.push(() => ({ tool: { name: "remember", input: { settle: { holds: newer.id, over: older, how: "changed", why: "the time moved" } } } }), () => ({ text: "Settled." }));
    r.clock.at += 60_000;
    const t3 = await r.post("turn", { text: "So it's eight, not seven." });
    const ms = t3["memories"] as Memory[];
    assert.deepEqual(ms.find((x) => x.id === newer.id)?.changed, { was: "The screening is on Friday at seven." });
    assert.equal(ms.find((x) => x.id === newer.id)?.state, undefined);
    assert.equal(ms.find((x) => x.id === older)?.state, "faded");
  });

  test("what came to mind with a message is a recall step: counted as Retrieval, live and from allSteps", async () => {
    const r = await rig();
    r.model.push(() => ({ tool: { name: "remember", input: { text: "Étienne's sister Odile plays the cello in the Marquee orchestra.", about: "other" } } }), () => ({ text: "Lovely." }));
    const t1 = await r.post("turn", { text: "Odile plays the cello." });
    const odile = (t1["memories"] as Memory[]).find((m) => /Odile/.test(m.text))!.id;
    assert.deepEqual(t1["cameToMind"], [], "TRY10: what it kept this conversation is never handed back to it");
    // Another conversation (what a conversation kept is never handed back to it): closed, and a day later.
    r.model.push(() => ({ tool: { name: "session_end", input: { memories: [] } } }), () => ({ tool: { name: "chapter", input: { text: "Odile and the cello." } } }), () => ({ text: "Closed." }));
    await r.post("close");
    r.clock.at += 24 * 60 * 60 * 1000;
    r.model.push(() => ({ text: "She does." }));
    const t2 = await r.post("turn", { text: "Does Odile still play the cello in the Marquee orchestra?" });
    const steps = t2["steps"] as Step[];
    assert.equal(steps[0]?.summary, "came to mind: 1 memory", JSON.stringify(steps));
    // TRY10: the same memory by id, for the page's Subconscious.
    assert.deepEqual(t2["cameToMind"], [odile]);
    assert.deepEqual((await r.post("state"))["cameToMind"], [odile], "the state door: the last turn's");
    assert.equal(steps[0]?.tool, "recall");
    assert.equal(steps[0]?.ok, true);
    const s = await r.post("state");
    assert.ok((s["allSteps"] as Step[]).some((x) => x.tool === "recall" && x.ok && x.turn === 1 && x.summary.startsWith("came to mind")));
  });
});

/**
 * The real path's shape, through the real `AnthropicModel` with a stand-in SDK client (no network): what the Messages
 * API answers for Opus 5.5, built as `main.ts#residentsEnv` builds the live one. Round 1: thinking, words, a recall (`stop_reason:
 * tool_use`); round 2: thinking and two remembers in one message; round 3: words only (`end_turn`). Each round's
 * request carries the rounds before it.
 */
function apiShapedModel(): { model: AnthropicModel; requests: { beta: boolean; messages: unknown[] }[] } {
  const requests: { beta: boolean; messages: unknown[] }[] = [];
  let n = 0;
  const usage = { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  const msg = (content: unknown[], stop: string) => ({ id: `msg_${String(++n)}`, type: "message", role: "assistant", model: "claude-opus-5-5", content, stop_reason: stop, stop_sequence: null, usage });
  const answer = (beta: boolean) => async (body: { messages: { role: string; content: unknown }[] }) => {
    requests.push({ beta, messages: body.messages });
    const last = body.messages.at(-1)!;
    const results = Array.isArray(last.content) ? (last.content as { type: string }[]).filter((b) => b.type === "tool_result").length : 0;
    const before = JSON.stringify(body.messages.at(-2) ?? "");
    if (results === 0) {
      return msg([{ type: "thinking", thinking: "Mike is asking about Friday; look first.", signature: "sig1" }, { type: "text", text: "Let me look." }, { type: "tool_use", id: `toolu_${String(n)}a`, name: "recall", input: { question: "Friday screening decision", mode: "facts" } }], "tool_use");
    }
    if (before.includes('"name":"recall"')) {
      return msg(
        [
          { type: "thinking", thinking: "Two decisions to keep.", signature: "sig2" },
          { type: "tool_use", id: `toolu_${String(n)}b`, name: "remember", input: { text: "Mike decided the Friday screening goes ahead at eight.", about: "owner" } },
          { type: "tool_use", id: `toolu_${String(n)}c`, name: "remember", input: { text: "Mike decided Étienne runs the projector on Friday.", about: "owner" } },
        ],
        "tool_use",
      );
    }
    return msg([{ type: "text", text: "I searched, and saved both decisions." }], "end_turn");
  };
  const client = { messages: { create: answer(false) }, beta: { messages: { create: answer(true) } } };
  // As `main.ts#residentsEnv` builds it for the live server: no server-side fallback.
  return { model: new AnthropicModel({ apiKey: "sk-test-not-a-key", client: client as never, maxRetries: 0, serverFallback: false }), requests };
}

describe("the real model's path (RES1d, ROADMAP's live chat: no step rows at all)", () => {
  test("a multi-round turn through AnthropicModel (thinking, recall, two remembers, then words) gives every step, live and in allSteps", async () => {
    const api = apiShapedModel();
    const r = await rig(api.model);
    const t = await r.post("turn", { text: "What did we decide about Friday? Please keep both decisions." });
    assert.equal(api.requests.length, 3, "three rounds");
    assert.ok(api.requests.every((x) => !x.beta), "the stable Messages API, as live (residentsEnv: serverFallback false)");
    assert.equal(t["reply"], "I searched, and saved both decisions.");
    const steps = (t["steps"] as Step[]).filter((x) => !x.summary.startsWith("came to mind"));
    assert.deepEqual(
      steps.map((x) => [x.tool, x.ok]),
      [
        ["recall", true],
        ["remember", true],
        ["remember", true],
      ],
      JSON.stringify(t["steps"]),
    );
    const s = await r.post("state");
    assert.equal((s["allSteps"] as Step[]).filter((x) => x.turn === 1 && !x.summary.startsWith("came to mind")).length, 3);
    assert.ok((s["memories"] as Memory[]).some((m) => m.text === "Mike decided Étienne runs the projector on Friday."));
  });
});

describe("withoutIds (RES1d)", () => {
  test("words with no id come back exactly; a known id is named, an unknown one dropped and the spacing mended", () => {
    const names = new Map([["mem_aaaa1111", "the provisional yes"]]);
    for (const t of ["", "  plain words, kept as they are  ", "mem without an underscore id"]) assert.equal(withoutIds(t, names), t);
    assert.equal(withoutIds("Duplicate of mem_aaaa1111, dropped.", names), "Duplicate of “the provisional yes”, dropped.");
    assert.equal(withoutIds("Merged (mem_bbbb2222) into MEM_AAAA1111.", names), "Merged into “the provisional yes”.");
    assert.equal(withoutIds("mem_cccc3333, a note.", names), "a note.");
    assert.equal(nameOfRow({ title: null, body: "  A long body that goes on and on well past the sixty characters a name may have.  " }), "A long body that goes on and on well past the sixty charact…");
    assert.equal(nameOfRow({ title: " Friday ", body: "x" }), "Friday");
    assert.equal(nameOfRow({ title: null, body: "mem_aaaa1111" }), null);
    assert.equal(nameOfRow({ title: "See mem_aaaa1111 again", body: "x" }), "See again");
    // A fragment a truncation left (`changed.was` is cut at 300 characters) is dropped too.
    assert.equal(withoutIds("It was tied to mem_c3…", names), "It was tied to …");
    assert.equal(withoutIds("mem_ alone", names), "alone");
  });
});
