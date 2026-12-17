/**
 * TRY8 (2026-12-17, ROADMAP's prod walk of the demo): two of the first
 * meeting's faults, fixed in core for every host, proved through the doors.
 *
 *   - THE NAME AS THE NAME: a model sent "Their name is Sam." as the name and
 *     the template kept "They like to be called Their name is Sam..". The
 *     answer is cut back to the name (`onboarding.ts#meetName`).
 *   - ONE ANSWER, ONE MEMORY: a model kept the week with `remember` (feelings
 *     and all) and sent it to `meet` too, which kept a second, plainer copy.
 *     An answer a memory kept moments ago already says keeps nothing new and
 *     records that memory as the answer (`onboarding.ts#sameAnswerKept`).
 *
 * Through claude.ai's HTTP door (`tools/call` over the wire) and Claude Code's
 * JSON-RPC door (`McpServer#handle`). Hermetic: a fresh temp store per test,
 * removed after; a stub spawner; every answer is invented.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CLAUDE_AI_HOST } from "../src/adapters/hosts.js";
import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";
import type { SpawnPlan } from "../src/adapters/spawn.js";
import { serveHttp } from "../src/adapters/remote/http.js";
import { Counterpart } from "../src/core/counterpart.js";
import { FROM_ONBOARDING, ONBOARDING_ANSWERS_KEY, answerIds, beginNewInstall, meetName, meetingInstructions } from "../src/core/onboarding.js";
import { headOf } from "../src/core/recall/standing.js";
import { holdForRemoval } from "../src/core/removal-hold.js";
import { plantTold } from "../src/core/told.js";

let root: string;
let dir: string;
const closers: (() => unknown)[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-try8-meet-")));
  dir = join(root, "store");
  const c = Counterpart.open({ dir });
  beginNewInstall(c.store, { dreaming: false });
  c.close();
});

afterEach(async () => {
  for (const c of closers.splice(0).reverse()) {
    try {
      await c();
    } catch {
      /* already closed */
    }
  }
  rmSync(root, { recursive: true, force: true });
});

let nextId = 1;
interface Door {
  call: (name: string, args: Record<string, unknown>) => Promise<{ text: string; structured: Record<string, unknown>; isError: boolean }>;
  server: McpServer;
}

/** claude.ai's door: the HTTP transport, `tools/call` over the wire. */
async function webDoor(): Promise<Door> {
  const s = openServer({ dir, host: CLAUDE_AI_HOST, env: {}, lifecycle: { spawner: (_plan: SpawnPlan) => ({ pid: 4242 }) }, manifestVersion: () => null });
  closers.push(() => s.counterpart.close());
  const http = await serveHttp({ server: s });
  closers.push(() => http.close());
  return {
    server: s,
    call: async (name, args) => {
      const res = await fetch(http.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method: "tools/call", params: { name, arguments: args } }),
      });
      expect(res.status).toBe(200);
      const r = ((await res.json()) as { result: { content: { text: string }[]; structuredContent: Record<string, unknown>; isError?: boolean } }).result;
      return { text: r.content[0]?.text ?? "", structured: r.structuredContent, isError: r.isError === true };
    },
  };
}

/** Claude Code's door: the same JSON-RPC the stdio transport hands the server. `storeNow`: the store's clock, when a test moves it. */
function codeDoor(storeNow?: () => number): Door {
  const s = openServer({ dir, session: "sess-try8", env: { CLAUDE_CONFIG_DIR: join(root, "claude-config-none") }, lifecycle: { spawner: (_plan: SpawnPlan) => ({ pid: 4242 }) }, manifestVersion: () => null, ...(storeNow === undefined ? {} : { storeNow }) });
  closers.push(() => s.counterpart.close());
  return {
    server: s,
    call: async (name, args) => {
      const res = (await s.handle({ jsonrpc: "2.0", id: nextId++, method: "tools/call", params: { name, arguments: args } })) as unknown as { result: { content: { text: string }[]; structuredContent: Record<string, unknown>; isError?: boolean } };
      const r = res.result;
      return { text: r.content[0]?.text ?? "", structured: r.structuredContent, isError: r.isError === true };
    },
  };
}

const bodyOf = (d: Door, id: unknown): string => d.server.counterpart.store.row(String(id))?.body ?? "";
const memories = (d: Door): number => d.server.counterpart.store.list({ type: "memory", notSource: "told" }).length;

describe("the name as the name", () => {
  test("a sentence, quotes, echoes and punctuation come off; a real name of several words stays whole", () => {
    const cases: [string, string][] = [
      ["Their name is Sam.", "Sam"],
      ["Their name is Sam..", "Sam"],
      ["They like to be called Their name is Sam.", "Sam"],
      ["my name is Noor", "Noor"],
      ["Call me Ishmael!", "Ishmael"],
      ["please just call me Bea", "Bea"],
      ["I'm Mary Ann.", "Mary Ann"],
      ["I’m Sam", "Sam"],
      ["It's Jo", "Jo"],
      ['"Sam"', "Sam"],
      ["“Théo”.", "Théo"],
      ["They go by Alex", "Alex"],
      ["Hi, I'm Priya!", "Priya"],
      ["Mary Ann", "Mary Ann"],
      ["Dr. Okafor", "Dr. Okafor"],
      ["J.R.", "J.R"],
      ["Isabel", "Isabel"],
      ["Sam, but friends say Sammy", "Sam, but friends say Sammy"],
      // A greeting comes off only when a name is left (review of #1036).
      ["Hey Jude", "Jude"],
      ["Call me Will", "Will"],
      ["I'm May", "May"],
      ["My name is Will.", "Will"],
      ["It's May.", "May"],
      ["Hey there", "Hey there"],
      ["Hi you!", "Hi you"],
      ["It's me.", "It's me"],
    ];
    for (const [sent, kept] of cases) expect([sent, meetName(sent)]).toEqual([sent, kept]);
  });

  test("claude.ai: a sentence sent as the name is kept as the name, once, with one period", async () => {
    const d = await webDoor();
    const session = String((await d.call("wake", {})).structured["session"]);
    const r = await d.call("meet", { step: "name", answer: "Their name is Sam.", session });
    expect(r.isError).toBe(false);
    expect(bodyOf(d, r.structured["id"])).toBe(`They like to be called Sam. ${FROM_ONBOARDING}`);
  });

  test("Claude Code: the same, through the JSON-RPC door; a plain name as before", async () => {
    const d = codeDoor();
    const r = await d.call("meet", { step: "name", answer: "call me Sam.." });
    expect(bodyOf(d, r.structured["id"])).toBe(`They like to be called Sam. ${FROM_ONBOARDING}`);
    const plain = await d.call("meet", { step: "name", answer: "Ada" });
    expect(bodyOf(d, plain.structured["id"])).toBe(`They like to be called Ada. ${FROM_ONBOARDING}`);
  });
});

describe("one answer, one memory", () => {
  test("claude.ai: remember (with feelings) then meet {week}: nothing new stored, the remembered one is the week's answer", async () => {
    const d = await webDoor();
    const session = String((await d.call("wake", {})).structured["session"]);
    await d.call("meet", { session });
    const kept = await d.call("remember", { text: "They adopted a rescue cat called Miso this week and they're over the moon about it.", about: "owner", feelings: ["owner: delighted (strong)"], session });
    const keptId = String(kept.structured["id"]);
    expect(kept.structured["stored"]).toBe(true);
    const before = memories(d);

    const r = await d.call("meet", { step: "week", answer: "Sam adopted a rescue cat called Miso this week.", session });
    expect(r.isError).toBe(false);
    expect(r.text).toStartWith("Nothing new stored:");
    expect(r.text).toContain(keptId);
    // It quotes what it matched, and says what to do if that is a different thing.
    expect(r.text).toContain("rescue cat called Miso");
    expect(r.text).toContain("If their answer is a different thing, keep it with remember.");
    expect(r.structured).toMatchObject({ recorded: "week", stored: 0, already: keptId });
    expect(r.structured["id"]).toBeUndefined();
    expect(memories(d)).toBe(before);
    expect(answerIds(d.server.counterpart.store).week).toBe(keptId);
    // The kept one keeps its feelings; no plainer copy beside it.
    expect(d.server.counterpart.store.list({ type: "memory", notSource: "told" }).map((id) => bodyOf(d, id)).filter((b) => /Miso/.test(b))).toHaveLength(1);
  });

  test("a paraphrase under the bar is kept twice: a copy is the safe side, a lost answer is not", async () => {
    const d = codeDoor();
    await d.call("remember", { text: "They finally finished tiling their bathroom this week, after putting it off for a month; they are relieved and proud.", about: "owner" });
    const r = await d.call("meet", { step: "week", answer: "Sam finally finished the bathroom tile they had put off for a month." });
    expect(r.structured["stored"]).toBe(1);
  });

  test("different things said the script's way (\"They're ..., and they're ...\") never swallow an answer (review of #1036)", async () => {
    const d = codeDoor();
    // Two unrelated memories kept just before, as the review's run had them.
    await d.call("remember", { text: "They're a cat person, and they're looking after two cats called Miso and Tofu.", about: "owner" });
    await d.call("remember", { text: "They're worried about their mother, and they're waiting on her surgery next week.", about: "owner" });
    const answers: [string, string][] = [
      ["work", "They're a teacher at a middle school, and they're tired by Friday."],
      ["week", "They're going to Japan in the spring, and they're excited about it."],
      ["origin", "They're into their brother's band lately, and they're at every gig."],
      ["saturday", "They're working night shifts as a nurse, and they're happiest sleeping in on Saturday."],
    ];
    for (const [step, answer] of answers) {
      const r = await d.call("meet", { step, answer });
      expect([step, r.structured["stored"], r.structured["already"]]).toEqual([step, 1, undefined]);
    }
    const bodies = d.server.counterpart.store.list({ type: "memory", notSource: "told" }).map((id) => bodyOf(d, id));
    for (const word of ["teacher", "Japan", "brother", "nurse"]) expect([word, bodies.some((b) => b.includes(word) && b.includes(FROM_ONBOARDING))]).toEqual([word, true]);
  });

  test("one memory is never the answer to two steps", async () => {
    const d = codeDoor();
    const words = "They adopted a rescue cat called Miso this week.";
    const kept = String((await d.call("remember", { text: words, about: "owner" })).structured["id"]);
    expect((await d.call("meet", { step: "week", answer: words })).structured["already"]).toBe(kept);
    const work = await d.call("meet", { step: "work", answer: words });
    expect(work.structured["stored"]).toBe(1);
    const ids = answerIds(d.server.counterpart.store);
    expect(ids.week).toBe(kept);
    expect(ids.work).not.toBe(kept);
  });

  test("the filters, each alone: a meeting answer, a memory held for removal, a starter note, a replaced memory", async () => {
    const d = codeDoor();
    const store = d.server.counterpart.store;
    const forget = (): void => store.setMeta(ONBOARDING_ANSWERS_KEY, "{}");
    // A meeting answer (marked "from onboarding"), with no step recording it any more: only the mark keeps it out.
    const answered = "They spent the week building a treehouse with their niece.";
    expect((await d.call("meet", { step: "week", answer: answered })).structured["stored"]).toBe(1);
    forget();
    // (Not the very same words: those would be refused as a repeat by remember's own door, a different guard.)
    const again = await d.call("meet", { step: "work", answer: `Sam ${answered.charAt(0).toLowerCase()}${answered.slice(1)}` });
    expect([again.structured["stored"], again.structured["already"]]).toEqual([1, undefined]);
    // Held for removal.
    forget();
    const heldWords = "They're learning the cello and practise every evening after dinner.";
    const held = String((await d.call("remember", { text: heldWords, about: "owner" })).structured["id"]);
    expect(holdForRemoval(store, held).ok).toBe(true);
    expect((await d.call("meet", { step: "origin", answer: heldWords })).structured["stored"]).toBe(1);
    // A starter note.
    forget();
    const told = plantTold(store, "local")[0]!;
    expect((await d.call("meet", { step: "saturday", answer: store.row(told)!.body })).structured["stored"]).toBe(1);
    // A replaced memory: its old words are no longer what is kept; the replacement's are.
    forget();
    const oldWords = "They're saving up for a trip to Lisbon in the autumn with their partner.";
    const old = String((await d.call("remember", { text: oldWords, about: "owner" })).structured["id"]);
    const newWords = "They booked the Lisbon trip for October with their partner, flights and all.";
    const replaced = String((await d.call("remember", { text: newWords, about: "owner", updates: old })).structured["id"]);
    expect(headOf(store, old)).toBe(replaced);
    expect((await d.call("meet", { step: "love", answer: oldWords })).structured["stored"]).toBe(1);
    forget();
    expect((await d.call("meet", { step: "week", answer: newWords })).structured["already"]).toBe(replaced);
  });

  test("Claude Code: an unrelated memory kept in the same turn doesn't swallow the answer", async () => {
    const d = codeDoor();
    await d.call("remember", { text: "They have a rescue greyhound called Rex.", about: "owner" });
    const before = memories(d);
    const r = await d.call("meet", { step: "week", answer: "This week they ran their first 10k and finished in under an hour." });
    expect(r.structured["stored"]).toBe(1);
    expect(r.structured["already"]).toBeUndefined();
    expect(bodyOf(d, r.structured["id"])).toBe(`This week they ran their first 10k and finished in under an hour. ${FROM_ONBOARDING}`);
    expect(memories(d)).toBe(before + 1);
    expect(answerIds(d.server.counterpart.store).week).toBe(String(r.structured["id"]));
  });

  test("a related but different thing kept just before (morning runs) doesn't swallow the Saturday answer", async () => {
    const d = codeDoor();
    await d.call("remember", { text: "They run every morning before work, usually 5k along the river.", about: "owner" });
    const r = await d.call("meet", { step: "saturday", answer: "A good Saturday for Sam is a long run along the river and then pancakes." });
    expect(r.structured["stored"]).toBe(1);
    expect(r.structured["already"]).toBeUndefined();
  });

  test("the window is the store's clock: the same words kept 29 minutes ago are the answer, 31 minutes ago a new one", async () => {
    let clock = Date.parse("2026-12-17T15:00:00Z");
    const d = codeDoor(() => clock);
    const recent = "They adopted a rescue cat called Miso this week.";
    const kept = String((await d.call("remember", { text: recent, about: "owner" })).structured["id"]);
    clock += 29 * 60 * 1000;
    expect((await d.call("meet", { step: "week", answer: recent })).structured["already"]).toBe(kept);
    // A fresh memory, never any step's answer: only its age keeps it out.
    const older = "They are building a tide-chart app for sailors in their spare time.";
    await d.call("remember", { text: older, about: "owner" });
    clock += 31 * 60 * 1000;
    const late = await d.call("meet", { step: "work", answer: older });
    expect([late.structured["stored"], late.structured["already"]]).toEqual([1, undefined]);
  });

  test("a memory about something other than them (their work notes, marked) is never the answer", async () => {
    const d = codeDoor();
    await d.call("remember", { text: "They adopted a rescue cat called Miso this week.", about: "work" });
    expect((await d.call("meet", { step: "week", answer: "They adopted a rescue cat called Miso this week." })).structured["stored"]).toBe(1);
  });

  test("a name is never taken for a memory kept just before it, even in the same words", async () => {
    const d = codeDoor();
    const words = "Sam is what everyone at the climbing gym calls them.";
    const kept = String((await d.call("remember", { text: words, about: "owner" })).structured["id"]);
    const r = await d.call("meet", { step: "name", answer: words });
    expect(r.structured["stored"]).toBe(1);
    expect(r.structured["already"]).toBeUndefined();
    expect(answerIds(d.server.counterpart.store).name).not.toBe(kept);
  });

  test("the script says one memory per answer, on every host", () => {
    const base = { name: null, uninstall: "x", home: "y", dreaming: "off" as const, folders: false, plugin: false, state: "not_started" as const };
    for (const web of [false, true]) expect(meetingInstructions({ ...base, web })).toContain("One memory per answer: if you already kept a week, work, origin or saturday answer with remember, still call meet with it (meet records the step and doesn't keep a second copy); don't keep an answer again with remember after meet has, and send name and style to meet only.");
  });
});
