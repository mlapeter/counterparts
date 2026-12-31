/**
 * THE PROMISE, NOT THE WORDING (2026-12-31): nothing ChatGPT is answered names another conversation's session.
 *
 * `chatgpt-results.ts` rewrites lines the engine composes, so a line reworded upstream can slip past it (the lines of a
 * plan with no date did, at the merge of 2026-12-31). This test doesn't know the lines. It fills one store from several
 * conversations of two AIs, then asks as ChatGPT through every door recall has and the tools around it, over the real
 * `/mcp`, and fails if any answer holds another session's id, the start of one, or anything shaped like one.
 *
 * What is in the store: memories from five other conversations, a chain of updates across them (changed, then
 * corrected), the same words saved twice, a plan with no date, a dated one, a repeating reminder, an open question,
 * chapters, handoffs from three conversations, one memory deleted and held, the sample's dream and reflection.
 *
 * Not swept: `dream` and `reflect`, whose bundles are the night's own work and go as they are
 * (`chatgpt-results.ts`, NOT TOUCHED).
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { seedSample } from "../src/sample.js";
import { world } from "./chatgpt-listing-scenario.js";
import type { Caller, Json, WireResult, World } from "./chatgpt-listing-scenario.js";
import { tempRoot } from "./helpers.js";

let tmp: { root: string; remove: () => void };
let w: World;
beforeEach(async () => {
  tmp = tempRoot("chatgpt-sweep");
  w = await world(tmp.root);
});
afterEach(async () => {
  await w.r.close();
  tmp.remove();
});

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
/** A session said in words: "session 1a2b3c4d", with or without the rest of its id. */
const NAMED = /\bsessions? [0-9a-f]{8}\b/i;

const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

test("as ChatGPT, through every recall and the tools around it: no answer names another conversation's session", async () => {
  const gpt = await w.as("chatgpt");
  const claude = await w.as("claude-ai");
  await gpt.call("status");
  await w.inside(seedSample);

  const others = new Set<string>();
  const begin = async (c: Caller): Promise<string> => {
    const s = String((await c.call("wake")).structuredContent["session"]);
    others.add(s);
    return s;
  };
  const kept = async (c: Caller, session: string, args: Json): Promise<string> => {
    const r = (await c.call("remember", { session, about: "owner", saidBy: "owner", ...args })).structuredContent;
    assert.equal(r["stored"], true, JSON.stringify(r));
    return String(r["id"]);
  };

  // ── day 1: one conversation on claude.ai, one on ChatGPT ─────────────────────
  await w.nextDay();
  const today = await w.inside((s) => s.counterpart.store.today());
  const c1 = await begin(claude);
  const gate = await kept(claude, c1, { title: "Gate colour", text: "Sam said the gate gets painted green in the spring." });
  const fence = await kept(claude, c1, { title: "Fence colour", text: "Sam decided the fence gets painted blue. Please don't tell Ana until it is done.", status: "done" });
  const recital = await kept(claude, c1, { title: "Lee's recital", text: "Lee's piano recital is at the hall; Sam is bringing flowers.", status: "planned", eventDate: addDays(today, 6), remind: "plain" });
  const dinner = await kept(claude, c1, { title: "Dinner with Omar", text: "Dinner next Thursday with Omar at the new place.", status: "planned" });
  const bins = await kept(claude, c1, { title: "Bins out", text: "The bins go out for collection.", eventDate: addDays(today, 3), recurring: "weekly", remind: "plain" });
  const shop = await kept(claude, c1, { title: "Which paint shop", text: "Sam still has to choose a paint shop for the fence.", unresolved: true, settlesWhen: "Sam names the shop" });
  await claude.call("chapter", { session: c1, title: "Paint day", text: "We talked about the fence and the gate, and it was easy." });
  await claude.call("session_end", { session: c1, handoff: "Next: ask Sam about the paint shop.", memories: [{ title: "Saturday runs", text: "Sam runs on Saturdays with Lee.", about: "owner", saidBy: "owner" }] });

  const g1 = await begin(gpt);
  const gateAgain = await kept(gpt, g1, { title: "Gate colour", text: "sam said the gate gets painted green in the spring" });
  assert.equal(await w.inside((s) => s.counterpart.store.linkSame(gateAgain, gate, "night")), true);
  const fence2 = await kept(gpt, g1, { title: "Fence colour", text: "Sam changed his mind: the fence gets painted grey, not blue. Please don't tell Ana until it is done.", status: "done", updates: fence, how: "changed" });
  const secret = await kept(gpt, g1, { title: "The spare key", text: "The spare key is under the third flowerpot by the fence." });
  await gpt.call("chapter", { session: g1, title: "Grey after all", text: "Sam changed the fence colour to grey, and we planned the week." });
  await gpt.call("session_end", { session: g1, handoff: "Next: the fence is grey now; check the paint order." });

  // ── day 2: a correction on claude.ai, a delete on ChatGPT ───────────────────
  await w.nextDay();
  const c2 = await begin(claude);
  const fence3 = await kept(claude, c2, { title: "Fence colour", text: "The fence gets painted dark grey; plain grey was a mishearing. Please don't tell Ana until it is done.", status: "done", updates: fence2, how: "corrected" });
  await kept(claude, c2, { title: "Paint order", text: "Sam ordered four tins of the fence paint from the shop on Mill Lane." });
  await claude.call("session_end", { session: c2, handoff: "Next: the tins of fence paint arrive Friday." });
  const g2 = await begin(gpt);
  await gpt.call("recall", { session: g2, ids: [secret] });
  assert.equal((await gpt.call("delete_memory", { session: g2, id: secret })).structuredContent["reason"], "held");
  await kept(gpt, g2, { title: "Brushes", text: "Sam wants two wide brushes for the fence paint." });

  // ── day 3: ChatGPT asks, in a new conversation ──────────────────────────────
  await w.nextDay();
  const all: { step: string; result: WireResult }[] = [];
  const ask = async (step: string, name: string, args: Json = {}): Promise<Json> => {
    const result = await gpt.call(name, args);
    all.push({ step, result });
    return result.structuredContent;
  };
  const mine = String((await ask("wake", "wake"))["session"]);
  const recall = (step: string, args: Json): Promise<Json> => ask(`recall ${step}`, "recall", { session: mine, ...args });

  const questions = [
    "what colour is the fence",
    "what colour is the gate",
    "what did we do yesterday",
    "what was said two days ago",
    "where did we leave off last session",
    "What are my plans next week?",
    "What do I have to do by next Friday?",
    "what is due this week",
    "which paint shop",
    "fence paint",
    "we talked about the fence and the gate, and it was easy",
    "Sam changed the fence colour to grey, and we planned the week",
    "zeppelin",
  ];
  for (const question of questions) {
    await recall(`facts: ${question}`, { question, mode: "facts" });
    await recall(`no mode: ${question}`, { question });
  }
  await recall("facts, page 2", { question: "Sam", mode: "facts", page: 2 });
  for (const question of ["how has the fence gone with Ana", "what has Sam been to me", "us"]) await recall(`meaning: ${question}`, { question, mode: "meaning" });
  await recall("transcripts", { question: "fence", mode: "transcripts" });

  const handoffs = ((await recall('"handoffs"', { handle: "handoffs" }))["handoffs"] as Json[]).map((h) => String(h["id"]));
  assert.ok(handoffs.length >= 3, "three conversations left a handoff");
  const dream = await recall('"last dream"', { handle: "last dream" });
  const ids = [gate, gateAgain, fence, fence2, fence3, recital, dinner, bins, shop, secret, ...handoffs];
  for (const id of ids) await recall(`id ${id}`, { ids: [id] });
  await recall("ids together", { ids: ids.slice(0, 10) });
  const nightIds = [...new Set(JSON.stringify(dream).match(/\b(?:drm|rfl|epi)_[0-9a-f]+/g) ?? [])];
  assert.ok(nightIds.length > 0, "the sample's night is there to open");
  for (const id of nightIds) await recall(`id ${id}`, { ids: [id] });
  for (const handle of ["Fence colour", "Gate colour", "Paint day", "Grey after all", "last night", "handoffs here", "still open", "coming up", "elsewhere", "last exchange", "deleted", "set down", "manual", "transcripts", "nothing by this name"]) {
    await recall(`"${handle}"`, { handle });
  }
  await recall('"still open", page 2', { handle: "still open", page: 2 });

  // The tools around it, in this conversation.
  await ask("remember", "remember", { session: mine, title: "Tea", text: "Sam drinks tea in the afternoon.", about: "owner", saidBy: "owner" });
  await ask("remember, an update of another conversation's", "remember", { session: mine, title: "Paint order", text: "Sam ordered five tins of the fence paint, not four, from the shop on Mill Lane.", about: "owner", saidBy: "owner", updates: fence3 });
  await ask("remember, the same words as another conversation's", "remember", { session: mine, title: "Gate colour", text: "Sam said the gate gets painted green in the spring.", about: "owner", saidBy: "owner" });
  await ask("chapter", "chapter", { session: mine, title: "Asking around", text: "I asked my memory about the fence in every way I know.", drewOn: [fence3, gate] });
  await ask("status", "status", { session: mine });
  await ask("scope", "scope", { session: mine, action: "show" });
  await ask("self_page", "self_page", { session: mine });
  await ask("meet", "meet", { session: mine });
  await ask("delete_memory", "delete_memory", { session: mine, id: gateAgain });
  await ask("delete_memory, undone", "delete_memory", { session: mine, id: gateAgain, undo: true });
  await ask("delete_memory, another conversation's delete undone", "delete_memory", { session: mine, id: secret, undo: true });
  await ask("session_end", "session_end", {
    session: mine,
    handoff: "Next: five tins, dark grey.",
    retireHandoff: handoffs.slice(0, 1),
    drewOn: [fence3],
    rated: [{ id: gate, score: 2 }],
    memories: [{ title: "Sunday", text: "Sam paints the fence on Sunday if it is dry.", about: "owner", saidBy: "owner" }],
  });
  await ask("wake, again", "wake");

  // Another conversation opens meanwhile, and ChatGPT calls with no session: filed under the most recent one, theirs.
  const c3 = await begin(claude);
  await kept(claude, c3, { title: "Ladder", text: "Sam borrowed a ladder from next door for the fence." });
  for (const [name, args] of [
    ["recall", { handle: "still open" }],
    ["recall", { question: "what colour is the fence" }],
    ["recall", { handle: "handoffs" }],
    ["remember", { title: "Gloves", text: "Sam needs gloves for the fence paint.", about: "owner" }],
    ["chapter", { text: "A last word about the fence." }],
    ["session_end", { handoff: "Next: gloves.", memories: [] }],
    ["status", {}],
    ["scope", { action: "show" }],
  ] as [string, Json][]) {
    await ask(`${name} with no session: ${JSON.stringify(args)}`, name, args);
  }

  // ── the promise ─────────────────────────────────────────────────────────────
  assert.ok(!others.has(mine));
  assert.equal(others.size, 5);
  // Every conversation the store itself knows of, the sample's included.
  const known = await w.inside((s) => s.counterpart.store.memoryTextsSince(0).map((m) => m.origin_session ?? ""));
  for (const s of known) if (s.length >= 8 && s !== mine) others.add(s);
  const found: string[] = [];
  for (const { step, result } of all) {
    const whole = JSON.stringify(result);
    // The one id a result may say is this conversation's own, which `wake` gave it (a second wake gives a new one).
    const own = step.startsWith("wake") ? String(result.structuredContent["session"]) : mine;
    const words = whole.split(own).join("");
    for (const s of others) if (words.includes(s.slice(0, 8))) found.push(`${step}: the id of another conversation (${s.slice(0, 8)}…)`);
    for (const id of words.match(UUID) ?? []) found.push(`${step}: an id shaped like a session's (${id})`);
    const named = NAMED.exec(words);
    if (named !== null) found.push(`${step}: "${named[0]}"`);
  }
  assert.deepEqual([...new Set(found)], []);

  // Not vacuous: the answers did speak of other conversations, in words.
  const said = all.map((x) => JSON.stringify(x.result)).join("\n");
  assert.match(said, /learned [^"\\]* · another conversation · CURRENT/);
  assert.match(said, /planned, with no date given/);
  assert.match(said, /also heard via another conversation/);
  assert.match(said, /\(that conversation first\)/);
  assert.match(said, / {2}a conversation · no chapter written/);
  assert.match(said, /earlier — now mem_[0-9a-f]+/);
  assert.match(said, / {3}my journal · written [^"\\]* · another conversation/);
  assert.ok(all.length > 70, `${String(all.length)} answers read`);
});
