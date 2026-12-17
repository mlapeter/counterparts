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
import { FROM_ONBOARDING, answerIds, beginNewInstall, meetName, meetingInstructions } from "../src/core/onboarding.js";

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

  test("a week told as two memories and summed up in one answer: kept once, recorded against the closer one", async () => {
    const d = await webDoor();
    const session = String((await d.call("wake", {})).structured["session"]);
    const a = await d.call("remember", { text: "They got promoted to senior engineer at work this week; they're thrilled.", about: "owner", session });
    const b = await d.call("remember", { text: "During the celebration for their promotion there was a fire drill and everyone stood outside holding cake.", about: "owner", session });
    const before = memories(d);
    const r = await d.call("meet", { step: "week", answer: "Their highlight of the week was getting promoted to senior engineer; the weird part was a fire drill during the celebration.", session });
    expect(r.structured["stored"]).toBe(0);
    expect([a.structured["id"], b.structured["id"]]).toContain(r.structured["already"]);
    expect(memories(d)).toBe(before);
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

  test("the window is the store's clock: the same words kept 31 minutes ago are a new answer, 29 minutes ago the same one", async () => {
    let clock = Date.parse("2026-12-17T15:00:00Z");
    const d = codeDoor(() => clock);
    const words = "They adopted a rescue cat called Miso this week.";
    await d.call("remember", { text: words, about: "owner" });
    clock += 29 * 60 * 1000;
    expect((await d.call("meet", { step: "week", answer: words })).structured["stored"]).toBe(0);
    clock += 2 * 60 * 1000;
    const late = await d.call("meet", { step: "week", answer: words });
    expect(late.structured["stored"]).toBe(1);
    expect(late.structured["already"]).toBeUndefined();
  });

  test("a memory about something other than them (their work notes, marked) is never the answer", async () => {
    const d = codeDoor();
    await d.call("remember", { text: "They adopted a rescue cat called Miso this week.", about: "work" });
    expect((await d.call("meet", { step: "week", answer: "They adopted a rescue cat called Miso this week." })).structured["stored"]).toBe(1);
  });

  test("a name is never taken for a memory kept just before it", async () => {
    const d = codeDoor();
    await d.call("remember", { text: "They like to be called Sam by everyone at work.", about: "owner" });
    const r = await d.call("meet", { step: "name", answer: "Sam" });
    expect(r.structured["stored"]).toBe(1);
  });

  test("the script says one memory per answer, on every host", () => {
    const base = { name: null, uninstall: "x", home: "y", dreaming: "off" as const, folders: false, plugin: false, state: "not_started" as const };
    for (const web of [false, true]) expect(meetingInstructions({ ...base, web })).toContain("One memory per answer: if you already kept a week, work, origin or saturday answer with remember, still call meet with it (meet records the step and doesn't keep a second copy); don't keep an answer again with remember after meet has, and send name and style to meet only.");
  });
});
