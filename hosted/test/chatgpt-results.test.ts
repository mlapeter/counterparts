/**
 * WHAT CHATGPT IS TOLD, AND THAT NOBODY ELSE'S ANSWER MOVED (2026-12-26, for its plugin directory), through the real
 * `/mcp` after a real OAuth connect: its results without other conversations' ids or machinery, every protective
 * word still there, what the last conversation left, the log line a client leaves, and every other AI's results exactly what the engine answered.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { UNNAMED_CALL_NOTE, answerForChatGpt, forChatGpt, wakeForChatGpt } from "../../src/adapters/mcp/chatgpt-results.js";
import { WAKE_WHOLE_SENTENCE, pageEndLine, pageTooLargeLine, pageTopLine } from "../../src/core/self/briefing.js";
import { eventLine } from "../src/main.js";
import { signInWord } from "../src/oauth.js";
import { seedSample } from "../src/sample.js";
import { days, world } from "./chatgpt-listing-scenario.js";
import type { Caller, Json, WireResult, World } from "./chatgpt-listing-scenario.js";
import { rpc, tempRoot } from "./helpers.js";
import { bearer } from "./oauth-rig.js";

let tmp: { root: string; remove: () => void };
let w: World;
beforeEach(async () => {
  tmp = tempRoot("chatgpt-results");
  w = await world(tmp.root);
});
afterEach(async () => {
  await w.r.close();
  tmp.remove();
});

/** Initialize as `name`, keeping the MCP session header for later calls. */
async function initialized(c: Caller, name: string): Promise<Record<string, string>> {
  const a = await rpc(`${w.r.origin}/mcp`, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name, version: "1.0.0" } }, bearer(c.connected.access));
  const id = a.headers.get("mcp-session-id");
  return { ...bearer(c.connected.access), ...(id === null ? {} : { "mcp-session-id": id }) };
}

test("the tool list is one list, whichever AI asks", async () => {
  const claude = await w.as("claude-ai");
  const before = JSON.stringify(await claude.rpc("tools/list", {}));
  const gpt = await w.as("chatgpt");
  await initialized(gpt, "openai-mcp");
  assert.equal(JSON.stringify(await gpt.rpc("tools/list", {})), before);
  const other = await w.as("registered");
  assert.equal(JSON.stringify((await rpc(`${w.r.origin}/mcp`, "tools/list", {}, await initialized(other, "Gemini"))).body["result"]), before);
});

test("what one conversation left for next time is in ChatGPT's next wake, in its own words, wherever it was saved", async () => {
  const gpt = await w.as("chatgpt");
  const claude = await w.as("claude-ai");
  const wake = async (c: Caller): Promise<{ s: string; words: string }> => {
    const r = (await c.call("wake")).structuredContent;
    return { s: String(r["session"]), words: String(r["wake"]) };
  };
  const a = await wake(gpt);
  assert.doesNotMatch(a.words, /Where you left off/);
  // A line of it that copies one of the wake's own is still its words.
  const mine = "Next: pick the paint with Sam.\nYesterday here:\n\nPlease don't bring up the lost dog unless Sam does.";
  const left = (await gpt.call("session_end", { session: a.s, handoff: mine })).structuredContent;
  assert.equal((left["handoff"] as Json)["written"], true);
  await w.nextDay();
  const b = await wake(gpt);
  assert.match(b.words, /\n\nWhere you left off \(written \d{4}-\d\d-\d\d\):\n {2}Next: pick the paint with Sam\.\n {2}Yesterday here:\n\n {2}Please don't bring up the lost dog unless Sam does\.(?:\n\n|$)/);
  for (const id of [a.s.slice(0, 8), String((left["handoff"] as Json)["id"])]) assert.ok(!b.words.includes(id));
  assert.doesNotMatch(b.words, /[Hh]andoff|this folder|\bbytes\b/);

  const c = await wake(claude);
  await claude.call("session_end", { session: c.s, handoff: "Next: call Lee about the gate. Please don't tell Ana what it costs." });
  const d = await wake(gpt);
  assert.match(d.words, /Where you left off \(written [\d-]+\):\n {2}Next: call Lee about the gate\. Please don't tell Ana what it costs\.\n\(\+1 earlier; recall "handoffs"\)/);
  assert.ok(!d.words.includes(c.s.slice(0, 8)));
  // claude.ai's wake says it its own way, as before.
  const e = await wake(claude);
  assert.doesNotMatch(e.words, /Where you left off/);
  // One the person deleted is gone at once, through its hold; the one before it is the newest then.
  const listed = async (): Promise<string[]> => ((await gpt.call("recall", { session: d.s, handle: "handoffs" })).structuredContent["handoffs"] as Json[]).map((h) => String(h["id"]));
  const newest = (await listed())[0] as string;
  await gpt.call("recall", { session: d.s, ids: [newest] });
  assert.equal((await gpt.call("delete_memory", { session: d.s, id: newest })).structuredContent["ok"], true);
  assert.doesNotMatch((await wake(gpt)).words, /call Lee|what it costs/);
  await gpt.call("delete_memory", { session: d.s, id: newest, undo: true });
  assert.match((await wake(gpt)).words, /call Lee/);
  // One retired is gone from here too.
  const ids = await listed();
  assert.equal(ids.length, 2);
  const retired = (await gpt.call("session_end", { session: d.s, retireHandoff: ids, memories: [] })).structuredContent["retired"] as Json[];
  assert.deepEqual(retired.map((r) => [r["written"], Object.keys(r).includes("bytes")]), [[true, false], [true, false]]);
  assert.doesNotMatch((await wake(gpt)).words, /Where you left off/);
});

test("the same words saved in two conversations: the real line says another conversation, twice, and no id", async () => {
  const gpt = await w.as("chatgpt");
  const claude = await w.as("claude-ai");
  const ids: string[] = [];
  const kept: string[] = [];
  for (const [c, text] of [[claude, "Sam said the gate gets painted green in the spring."], [gpt, "sam said the gate gets painted green in the spring"]] as const) {
    const s = String((await c.call("wake")).structuredContent["session"]);
    ids.push(s.slice(0, 8));
    kept.push(String((await c.call("remember", { session: s, title: "Gate colour", text, about: "owner", saidBy: "owner" })).structuredContent["id"]));
  }
  // The night's link between the two, which makes them one line.
  assert.equal(await w.inside((e) => e.counterpart.store.linkSame(kept[1] as string, kept[0] as string, "night")), true);
  const s = String((await gpt.call("wake")).structuredContent["session"]);
  const answer = String((await gpt.call("recall", { session: s, question: "what colour is the gate", mode: "facts" })).structuredContent["answer"]);
  assert.match(answer, /\n {3}learned [^\n]* · another conversation[^\n]* · also heard via another conversation, same words · mem_[0-9a-f]+/);
  for (const id of ids) assert.ok(!answer.includes(id), answer);
});

test("a plan saved with no date, listed for next week: the real line says another conversation, and no id", async () => {
  const gpt = await w.as("chatgpt");
  const first = String((await gpt.call("wake")).structuredContent["session"]);
  await gpt.call("remember", { session: first, title: "Dinner with Omar", text: "Dinner next Thursday with Omar at the new place.", status: "planned", about: "owner", saidBy: "owner" });
  await w.nextDay();
  const s = String((await gpt.call("wake")).structuredContent["session"]);
  const answer = String((await gpt.call("recall", { session: s, question: "What are my plans next week?" })).structuredContent["answer"]);
  // The list's own line has no way on it (it matched nothing: it is listed for having no date).
  assert.match(answer, /planned, with no date given[^\n]*\n- Dinner with Omar · mem_[0-9a-f]+\n {3}you said · planned · no event date\n {3}learned [^\n]* · another conversation · CURRENT\n/);
  assert.ok(!answer.includes(first.slice(0, 8)), answer);
});

test("a call that names no session never says another conversation's id", async () => {
  const claude = await w.as("claude-ai");
  const theirs = String((await claude.call("wake")).structuredContent["session"]);
  const kept = (await claude.call("remember", { session: theirs, title: "Gate", text: "Sam will paint the gate green in the spring.", about: "owner", saidBy: "owner" })).structuredContent;
  const gpt = await w.as("chatgpt");
  const calls: [string, Json][] = [
    ["session_end", { handoff: "Next: the gate.", retireHandoff: ["sch_000000000000"], drewOn: [kept["id"]], rated: [{ id: kept["id"], score: 2 }], memories: [] }],
    ["chapter", { text: "We talked about the gate.", drewOn: [kept["id"]] }],
    ["dream", { phase: "launch" }],
    ["dream", { phase: "decline" }],
    ["reflect", { phase: "launch" }],
    ["scope", { action: "show" }],
    ["scope", { mode: "paused" }],
    ["remember", { title: "Tea", text: "Sam drinks tea in the afternoon.", about: "owner" }],
    ["recall", { handle: "still open" }],
    ["dream", { phase: "begin" }],
    ["reflect", { phase: "begin" }],
    ["scope", { mode: "resume" }],
  ];
  for (const [name, args] of calls) {
    const r = await gpt.call(name, args);
    // The night's steps still say `session: <id>`, which their next call is matched by; nothing else of it does.
    if (name === "dream" || name === "reflect") assert.equal(r.structuredContent["session"], undefined, name);
    const words = JSON.stringify(r).split(`session: ${theirs}`).join("");
    assert.ok(!words.includes(theirs.slice(0, 8)), `${name} ${JSON.stringify(args)}: ${words}`);
    assert.doesNotMatch(words, /setBy|claude-ai:|for claude\.ai/, name);
    if (name === "session_end") {
      const s = r.structuredContent;
      for (const d of [s["handoff"], (s["retired"] as Json[])[0], s["drewOn"]] as Json[]) assert.match(String(d["detail"]), /This call named none, so it was filed under the most recent session, which may be another conversation's\.$/);
    }
  }
});

/** The dream recorded as begun or claimed today, inside the store. */
const night = (): Promise<{ session: string | null; state: string } | null> =>
  w.inside((s) => {
    const row = s.counterpart.store.dreamAsk(s.counterpart.store.today());
    return row === undefined ? null : { session: row.session ?? null, state: row.state };
  });

test("ChatGPT's nameless dream or reflect starts nothing under another conversation, and the same call with its id starts", async () => {
  const claude = await w.as("claude-ai");
  await claude.call("status");
  await w.inside(seedSample);
  await w.nextDay();
  const gpt = await w.as("chatgpt");
  const mine = String((await gpt.call("wake")).structuredContent["session"]);
  const theirs = String((await claude.call("wake")).structuredContent["session"]);
  await claude.call("remember", { session: theirs, title: "Gate", text: "Sam will paint the gate green in the spring.", about: "owner", saidBy: "owner" });
  // Nobody's claim to go with: only the most recent chat, claude.ai's, is left.
  if ((await night()) !== null) await claude.call("dream", { phase: "decline", session: theirs });
  const before = await night();
  for (const tool of ["dream", "reflect"]) for (const phase of ["launch", "begin"]) for (const session of [{}, { session: "" }]) {
    const r = await gpt.call(tool, { phase, ...session });
    assert.equal(r.isError, true, `${tool} ${phase}`);
    assert.equal(r.structuredContent["reason"], "session-ambiguous", `${tool} ${phase}`);
    assert.match(String(r.structuredContent["detail"]), /^Nothing has started: .*the id `wake` returned/);
    assert.ok(!JSON.stringify(r).includes(theirs.slice(0, 8)));
  }
  assert.deepEqual(await night(), before);
  const named = await gpt.call("dream", { phase: "begin", session: mine });
  assert.equal(named.isError ?? false, false, JSON.stringify(named.structuredContent).slice(0, 300));
  assert.equal(named.structuredContent["session"], mine);
});

test("claude.ai's nameless begin still goes with the most recent conversation", async () => {
  const claude = await w.as("claude-ai");
  await claude.call("status");
  await w.inside(seedSample);
  await w.nextDay();
  const s = String((await claude.call("wake")).structuredContent["session"]);
  await claude.call("remember", { session: s, title: "Gate", text: "Sam will paint the gate green in the spring.", about: "owner", saidBy: "owner" });
  if ((await night()) !== null) await claude.call("dream", { phase: "decline", session: s });
  const r = await claude.call("dream", { phase: "begin" });
  assert.equal(r.isError ?? false, false, JSON.stringify(r.structuredContent).slice(0, 300));
  assert.equal(r.structuredContent["boundTo"], s);
});

test("a nameless night call that goes with tonight's claim works, and never says the id of the conversation that holds it", async () => {
  const claude = await w.as("claude-ai");
  await claude.call("status");
  await w.inside(seedSample);
  await w.nextDay();
  const theirs = String((await claude.call("wake")).structuredContent["session"]);
  await claude.call("remember", { session: theirs, title: "Gate", text: "Sam will paint the gate green in the spring.", about: "owner", saidBy: "owner" });
  await claude.call("dream", { session: theirs, phase: "launch" });
  assert.equal((await night())?.session, theirs, "they hold tonight");
  const gpt = await w.as("chatgpt");
  for (const [tool, args] of [["dream", { phase: "launch" }], ["reflect", { phase: "launch" }], ["dream", { phase: "begin" }], ["dream", { phase: "decline" }]] as [string, Json][]) {
    const r = await gpt.call(tool, args);
    assert.notEqual(r.structuredContent["reason"], "session-ambiguous", `${tool} ${JSON.stringify(args)}`);
    assert.ok(!JSON.stringify(r).includes(theirs), `${tool} ${JSON.stringify(args)}: ${JSON.stringify(r).slice(0, 600)}`);
    if (tool === "dream") assert.equal(r.isError ?? false, false, JSON.stringify(r.structuredContent).slice(0, 300));
  }
});

test("the log says which client connected, how its sign-in was recognised and whose results it gets, once each", async () => {
  const lines = (): string[] => w.events.filter((e) => e.name === "mcp.client").map((e) => eventLine(e.name, e.store, e.detail));
  const gpt = await w.as("chatgpt");
  const headers = await initialized(gpt, "openai-mcp");
  await rpc(`${w.r.origin}/mcp`, "tools/list", {}, headers);
  assert.equal(lines().length, 1, "a tools/list on a connection it met says nothing more");
  await initialized(gpt, "openai-mcp");
  await initialized(await w.as("claude-ai"), "claude-ai");
  await initialized(await w.as("registered"), "Gemini");
  const elsewhere = await w.as("elsewhere");
  await initialized(elsewhere, "scanner/2 token=1");
  await elsewhere.rpc("tools/list", {});
  const said = lines();
  assert.deepEqual(
    said.map((l) => l.replace(/store=[0-9a-f]{16}/, "store=S")),
    [
      "[hosted] mcp.client store=S signin=chatgpt name=openai-mcp results=chatgpt n=1\n",
      "[hosted] mcp.client store=S signin=claude name=claude-ai results=claude-ai n=1\n",
      "[hosted] mcp.client store=S signin=registered name=Gemini results=claude-ai n=1\n",
      "[hosted] mcp.client store=S signin=other host=apps.example.com name=scanner results=claude-ai n=1\n",
      "[hosted] mcp.client store=S signin=other host=apps.example.com name=unknown results=claude-ai n=1\n",
    ],
  );
  for (let i = 0; i < 8; i += 1) await initialized(gpt, "openai-mcp");
  assert.equal(lines().length, 6);
  assert.match(lines()[5] as string, /signin=chatgpt .* n=10\n$/);
  assert.equal(signInWord("https://203.0.113.9:8443/client.json"), "other host=ip");
  assert.equal(signInWord(`https://${"a".repeat(50)}.example.com/c?token=1`), `other host=${"a".repeat(28)}.example.com`);
});

test("every tool, as ChatGPT: no other conversation's id, no machinery, and what protects someone is still said", async () => {
  const gpt = await w.as("chatgpt");
  const all = await days(w, gpt);
  const by = new Map(all.map((x) => [x.step, x.result]));
  const sessions = new Set(all.filter((x) => x.step.endsWith("wake")).map((x) => String(x.result.structuredContent["session"])));
  assert.equal(sessions.size, 5);
  for (const { step, result } of all) {
    const wake = step.endsWith("wake");
    // Both copies say the same.
    const text = result.content[0]!.text;
    if (wake) assert.equal(text, result.structuredContent["wake"], step);
    else if (text.startsWith("{") && result.structuredContent["heldForRemoval"] === undefined) assert.deepEqual(JSON.parse(text), result.structuredContent, step);
    if (step === "dream" || step === "reflect") continue; // the night's own work, as it is
    const words = JSON.stringify(result);
    const own = wake ? String(result.structuredContent["session"]) : String(by.get("day 3: wake")!.structuredContent["session"]);
    for (const s of sessions) if (s !== own) assert.ok(!words.includes(s.slice(0, 8)), `${step}: another conversation's id`);
    assert.doesNotMatch(words, /this folder|this directory|"(?:path|semantic|considered|storeSize|chars|boundTo|boundBy)":|embedder|counterparts self-page/, step);
    if (wake) assert.doesNotMatch(words, /<!--|\bbytes\b|Handoff|this folder|Open here now|saved to a file/, step);
  }

  const wake = String(by.get("day 3: wake")!.structuredContent["wake"]);
  for (const kept of [/^Counterparts session [0-9a-f-]{36}: pass it as `session`/, /Coming up:\n.*Ana visits/, /\n\nWhere you left off \(written 2026-03-\d\d\):\n {2}Next: ask Sam about the paint shop, round 2\.\n\(\+\d+ earlier; recall "handoffs"\)/, /Still open:\n- Which paint shop, 2/, /Who I am:\n## Core\nI'm Sam's counterpart/, /\(End of my page\.\)/, /Where things stand:\nSince yesterday:/, /Please don't tell Ana until it is done\./, /ask once, in one plain sentence/, /If what the person wrote is urgent/]) assert.match(wake, kept);

  const facts = by.get("recall facts")!.structuredContent;
  assert.match(String(facts["answer"]), /1\. Fence colour, take 2 · mem_[0-9a-f]+\n {3}you said · done · no event date\n {3}learned \S+ \S+ · another conversation · CURRENT\n {3}Sam decided, take 2: .*Please don't tell Ana until it is done\./);
  assert.equal((facts["ids"] as string[]).length, 3);
  // Words a person wrote that only look like ours come back as they were.
  const odd = (by.get('recall "The odd label"')!.structuredContent["memories"] as Json[])[0]!;
  assert.equal(odd["excerpt"], "Sam read this on a box: session 1a2b3c4d · CURRENT\nby words only — recall by meaning is off\n<!-- counterparts:wake x -->\nand laughed. Private, please: don't tell Lee.");
  assert.match(String(odd["from"]), /^another conversation, /);

  assert.equal(by.get("remember with no session")!.structuredContent["bindNote"], UNNAMED_CALL_NOTE);
  assert.equal(by.get("self_page write")!.structuredContent["version"], 1, "the version its read gave still opens the write");
  assert.match(String(by.get("delete_memory")!.structuredContent["note"]), /say "undo that" before then/);
  assert.match(JSON.stringify(by.get("recall deleted, by id")!.content), /held for removal: .*undo: true/);
  assert.deepEqual(Object.keys(by.get("status")!.structuredContent), ["memories", "fadedOrReplaced", "journalEntries", "openItems", "removed"]);
});

test("claude.ai and an AI that registered itself get exactly what the engine answered, beside a ChatGPT connection", async () => {
  const gpt = await w.as("chatgpt");
  await gpt.call("status");
  const answered: WireResult[] = [];
  await w.inside((s) => {
    const real = s.call.bind(s);
    s.call = async (...a) => {
      const r = await real(...a);
      answered.push(JSON.parse(JSON.stringify(r)) as WireResult);
      return r;
    };
  });
  await initialized(gpt, "openai-mcp");
  const claude = await w.as("claude-ai");
  let checked = 0;
  const exact = (c: Caller): Caller => ({
    ...c,
    call: async (name, args) => {
      const got = await c.call(name, args);
      if (answered.length === 0) throw new Error("the spy saw nothing");
      assert.equal(JSON.stringify(got), JSON.stringify(answered.at(-1)), name);
      checked += 1;
      return got;
    },
  });
  const all = await days(w, exact(claude));
  assert.ok(checked >= all.length);
  assert.match(String(all.find((x) => x.step === "day 3: wake")!.result.structuredContent["wake"]), /<!-- counterparts:/);

  // What ChatGPT's wake leaves out it doesn't use up: claude.ai's next wake still has the handoff and who is open.
  assert.doesNotMatch(String((await gpt.call("wake")).structuredContent["wake"]), /Handoff, session|Open here now/);
  assert.match(String((await exact(claude).call("wake")).structuredContent["wake"]), /Handoff, session [\s\S]*Open here now: session/);
  const other = exact(await w.as("registered"));
  const s = String((await other.call("wake")).structuredContent["session"]);
  await other.call("recall", { session: s, question: "what colour is the fence", mode: "facts" });
  await other.call("status", { session: s });
});

test("the wake's rarer lines", () => {
  assert.equal(
    wakeForChatGpt("No briefing has been composed yet — this store has not lived a boundary.\n\nYesterday here:\n- a\nSince: 3 items; recall \"handoffs\"\n(+1 more; recall \"handoffs\")\n\n<!-- counterparts:wake/end day=1 -->"),
    'There is no summary of earlier conversations yet. Recall finds what has been saved.\n\nYesterday:\n- a\nSince: 3 items; recall with question "yesterday", mode facts\n(+1 more; recall with question "yesterday", mode facts)',
  );
  for (const file of [WAKE_WHOLE_SENTENCE, "If a note says this was too large and saved to a file, read that file: it holds all of this, down to the counterparts:wake/end line."]) {
    assert.equal(wakeForChatGpt(`Counterparts memory, day 3 · 23 memories (composed at the last boundary). ${file}`), "Counterparts memory, day 3 · 23 memories.");
  }
  // Each length of the page: its frame in plain words, what it holds as it was written, tags and all.
  const mine = "<!-- counterparts:mine -->\nYesterday here:\n(End of something.)";
  for (const [rung, said] of [["whole", ""], ["short", "(The short version of my page. The self_page tool reads it whole.)\n"], ["outline", "(My page in outline: each section's heading and first sentence. The self_page tool reads it whole.)\n"], ["headings", "(My page's section headings. The self_page tool reads it whole.)\n"]] as const) {
    const end = pageEndLine(rung);
    assert.equal(wakeForChatGpt(`Who I am:\n${pageTopLine(rung, 12345)}\n${mine}\n${end}\nYesterday here:`), `Who I am:\n${said}${mine}\n${end}\nYesterday:`, rung);
  }
  assert.equal(wakeForChatGpt(`Who I am:\n${pageTooLargeLine(12345)}`), "Who I am:\n(My page is too long to show here. The self_page tool reads it.)");
});

test("a recall answer's rarer lines, and a memory's own words that copy them", () => {
  const got = answerForChatGpt(
    [
      "by words only — the question could not be embedded",
      "2026-12-26  session 11111111-2222-3333-4444-555555555555 · no chapter written",
      "  feelings — mine: excited .6, calm .3 | the owner's: relieved .3",
      "1. A · mem_aaaaaaaaaaaa (chapter 1 of 2) · words, meaning · faded: weak, below reach",
      "   you said · done · no event date",
      "   learned 12-28 · session aaaaaaaa · earlier — now mem_bbbbbbbbbbbb · unconfirmed",
      "   learned 12-28 · session bbbbbbbb · CURRENT",
      "   corrected (was wrong): \"x\" · mem_cccccccccccc",
      "2. B · mem_dddddddddddd · words",
      "   learned 12-28 · session aaaaaaaa · CURRENT · also heard via session bbbbbbbb, same words · mem_eeeeeeeeeeee · also heard via another session, same words · mem_ffffffffffff",
      "   also heard via session cccccccc, same words · mem_eeeeeeeeeeee",
      "   learned 12-28 · session cccccccc · CURRENT · also heard via session cccccccc, same words · mem_eeeeeeeeeeee",
      // A match's first line with no way on it, and every way a learned line ends.
      "- C · mem_111111111111",
      "   you said · planned · no event date",
      "   learned 12-28 · session dddddddd · earlier — its replacement was erased",
      "3. D · mem_222222222222 · time",
      "   learned 12-28 (in the window by this date) · session dddddddd on Opus 5 · updated 12-29 · earlier — its replacement mem_333333333333 has faded · unconfirmed",
      "4. E · mem_444444444444 · faded: weak, below reach",
      "   learned 12-28 · a dream launched from session dddddddd · folded into mem_555555555555",
      "5. F · mem_666666666666",
      "   learned 12-28 · session dddddddd (placed by when it was written) · a label not written yet",
      "6. G · mem_777777777777",
      "   learned 12-28 · session dddddddd",
      "   learned to say: session dddddddd · CURRENT",
    ].join("\n"),
  );
  assert.equal(
    got,
    [
      "2026-12-26  a conversation · no chapter written",
      "  feelings — mine: excited, calm | the owner's: relieved",
      "1. A · mem_aaaaaaaaaaaa (chapter 1 of 2) · faded: weak, below reach",
      "   you said · done · no event date",
      "   learned 12-28 · another conversation · earlier — now mem_bbbbbbbbbbbb · unconfirmed",
      "   learned 12-28 · session bbbbbbbb · CURRENT",
      "   corrected (was wrong): \"x\" · mem_cccccccccccc",
      "2. B · mem_dddddddddddd",
      "   learned 12-28 · another conversation · CURRENT · also heard via another conversation, same words · mem_eeeeeeeeeeee · also heard via another conversation, same words · mem_ffffffffffff",
      "   also heard via session cccccccc, same words · mem_eeeeeeeeeeee",
      "   learned 12-28 · session cccccccc · CURRENT · also heard via session cccccccc, same words · mem_eeeeeeeeeeee",
      "- C · mem_111111111111",
      "   you said · planned · no event date",
      "   learned 12-28 · another conversation · earlier — its replacement was erased",
      "3. D · mem_222222222222",
      "   learned 12-28 (in the window by this date) · another conversation · updated 12-29 · earlier — its replacement mem_333333333333 has faded · unconfirmed",
      "4. E · mem_444444444444 · faded: weak, below reach",
      "   learned 12-28 · a dream launched from another conversation · folded into mem_555555555555",
      "5. F · mem_666666666666",
      "   learned 12-28 · another conversation (placed by when it was written) · a label not written yet",
      "6. G · mem_777777777777",
      "   learned 12-28 · another conversation",
      // The memory's own words, under its line of who and when: as they were.
      "   learned to say: session dddddddd · CURRENT",
    ].join("\n"),
  );
});

test("a title quoted in a note is as it was written, whatever it says", () => {
  const title = `"What "No live handoff in this folder." means"`;
  const note = (n: string): unknown => forChatGpt("recall", { content: [], structuredContent: { note: n } }).structuredContent["note"];
  assert.equal(note(`No live handoff in this folder. ${title}: No live handoff in this folder.`), `No live handoff. ${title}: No live handoff.`);
});

test("a field it doesn't know passes: what was removed, dropped, unconfirmed or held is never lost", () => {
  const protective = { removed: [{ what: "a card number" }], dropped: ["x"], condition: "don't tell Ana", unconfirmed: true, heldForRemoval: [{ id: "mem_a", undo: true }], standing: "private", waiting: 2, note: "Undo with undo: true." };
  for (const tool of ["remember", "session_end", "recall", "status", "delete_memory", "a_later_tool"]) {
    const given = { ...protective, session: "s", path: "p", memories: [{ ...protective, id: "mem_a", bodyChars: 3 }] };
    const { path: _p, session: _s, ...kept } = given;
    const out = forChatGpt(tool, { content: [{ type: "text", text: JSON.stringify(given) }], structuredContent: given }).structuredContent;
    assert.deepEqual(out, tool === "recall" ? { ...kept, memories: [{ ...protective, id: "mem_a" }] } : kept, tool);
  }
});
