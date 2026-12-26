/**
 * WHAT CHATGPT IS TOLD, AND THAT NOBODY ELSE'S ANSWER MOVED (2026-12-26, for its plugin directory), through the real
 * `/mcp` after a real OAuth connect: its two hints, its results without other conversations' ids or machinery, every
 * protective word still there, and every other AI's results exactly what the engine answered.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { UNNAMED_CALL_NOTE, answerForChatGpt, forChatGpt, wakeForChatGpt } from "../../src/adapters/mcp/chatgpt-results.js";
import { CHATGPT_ANNOTATIONS } from "../../src/adapters/mcp/tools.js";
import { WAKE_WHOLE_SENTENCE, pageEndLine, pageTooLargeLine, pageTopLine } from "../../src/core/self/briefing.js";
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

interface Listed {
  name: string;
  annotations: Json;
}
const listOf = async (c: Caller): Promise<Listed[]> => (await c.rpc("tools/list", {}))["tools"] as Listed[];
/** Initialize as `name`, keeping the MCP session header for later calls. */
async function initialized(c: Caller, name: string): Promise<Record<string, string>> {
  const a = await rpc(`${w.r.origin}/mcp`, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name, version: "1.0.0" } }, bearer(c.connected.access));
  const id = a.headers.get("mcp-session-id");
  return { ...bearer(c.connected.access), ...(id === null ? {} : { "mcp-session-id": id }) };
}

test("the list: ChatGPT's differs from claude.ai's in the two hints alone, and no other AI's differs", async () => {
  const claude = await w.as("claude-ai");
  const before = await listOf(claude);
  const gpt = await w.as("chatgpt");
  await initialized(gpt, "openai-mcp");
  const theirs = await listOf(gpt);
  assert.equal(theirs.length, 12);
  const hint = (l: Listed[], n: string): unknown => l.find((t) => t.name === n)?.annotations["destructiveHint"];
  for (const n of ["remember", "session_end"]) {
    assert.equal(hint(theirs, n), true, n);
    assert.equal(hint(before, n), false, n);
  }
  assert.equal(theirs.find((t) => t.name === "recall")?.annotations["readOnlyHint"], true);
  assert.deepEqual(theirs, before.map((t) => ({ ...t, annotations: { ...t.annotations, ...(CHATGPT_ANNOTATIONS as Record<string, object>)[t.name] } })));
  // claude.ai's again, after ChatGPT was the last to initialize; and an AI that registered itself, as Gemini does.
  assert.equal(JSON.stringify(await listOf(claude)), JSON.stringify(before));
  const other = await w.as("registered");
  const headers = await initialized(other, "Gemini");
  const list = (await rpc(`${w.r.origin}/mcp`, "tools/list", {}, headers)).body["result"] as Json;
  assert.equal(JSON.stringify(list["tools"]), JSON.stringify(before));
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
    if (wake) assert.doesNotMatch(words, /<!--|\bbytes\b|[Hh]andoff|Open here now|saved to a file/, step);
  }

  const wake = String(by.get("day 3: wake")!.structuredContent["wake"]);
  for (const kept of [/^Counterparts session [0-9a-f-]{36}: pass it as `session`/, /Coming up:\n.*Ana visits/, /Still open:\n- Which paint shop, 2/, /Who I am:\n## Core\nI'm Sam's counterpart/, /\(End of my page\.\)/, /Where things stand:\nSince yesterday:/, /Please don't tell Ana until it is done\./, /ask once, in one plain sentence/, /If what the person wrote is urgent/]) assert.match(wake, kept);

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
  assert.doesNotMatch(String((await gpt.call("wake")).structuredContent["wake"]), /Handoff, session/);
  assert.match(String((await exact(claude).call("wake")).structuredContent["wake"]), /Handoff, session [\s\S]*Open here now: session/);
  const other = exact(await w.as("registered"));
  const s = String((await other.call("wake")).structuredContent["session"]);
  await other.call("recall", { session: s, question: "what colour is the fence", mode: "facts" });
  await other.call("status", { session: s });
});

test("the wake's rarer lines", () => {
  assert.equal(
    wakeForChatGpt("No briefing has been composed yet — this store has not lived a boundary.\n\nYesterday here:\n- a\nSince: 3 items; recall \"handoffs\"\n(+1 more; recall \"handoffs\")\n\n<!-- counterparts:wake/end day=1 -->"),
    'This memory is new: there is no summary of earlier conversations yet.\n\nYesterday:\n- a\nSince: 3 items; recall with question "yesterday", mode facts\n(+1 more; recall with question "yesterday", mode facts)',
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
    ].join("\n"),
  );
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
