/**
 * WK-feel (2026-12-17): the claude.ai shape's `wake` asks for feelings in one line (`server-words.ts#CHAT_FEELINGS_LINE`),
 * for the people who pasted setup instructions before 12-16, whose models were never told to record any. The wake is
 * served fresh every conversation, so the line reaches them without a new paste.
 *
 *   - through hosted's real door (`createApp`, real OAuth, real `/mcp`): claude.ai's connector and ChatGPT's (its own
 *     client id document; `openai-mcp` stands in for its `clientInfo.name`, which the server doesn't read) both get the line, under the session line;
 *   - a night's own wake (`wake {night: true}`, what the demo and the night routine call) does not, and the demo's
 *     model, through `/demo/turn`, never sees it;
 *   - every other wake is byte-identical to master's on a fixed fixture: Claude Code's and Codex's session start,
 *     Desktop's `wake`, claude.ai's night wake (sha256, first 16 hex; clocks and zone pinned, ids and the session
 *     registry's real-time span normalised);
 *   - `tools/list` is unchanged on every host (TRY7/TRY8's pins).
 *
 * Hermetic: a temp data root per test, removed after; an in-memory mailer; a stub spawner; no network.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { CLAUDE_AI_HOST, DESKTOP_HOST } from "../../src/adapters/hosts.js";
import { openAdapter } from "../../src/adapters/claude-code/index.js";
import { openCodexAdapter } from "../../src/adapters/codex/index.js";
import { openServer, toolDefinitions } from "../../src/adapters/mcp/index.js";
import type { McpServer } from "../../src/adapters/mcp/index.js";
import { fitClaudeAiWake } from "../../src/adapters/mcp/chat-wake.js";
import { parseFeelingStrings } from "../../src/adapters/mcp/server-args.js";
import { CHAT_FEELINGS_LINE } from "../../src/adapters/mcp/server-words.js";
import { createApp } from "../src/app.js";
import { DEMO_OFFER_SAVE_TOOL, DEMO_TOOLS, solveProof } from "../src/demo.js";
import { memoryMailer } from "../src/egress.js";
import { ScriptedModel } from "../src/model.js";
import { engineTools } from "../src/turn.js";
import { freePort, rpc, tempRoot } from "./helpers.js";
import { bearer, connect, rig } from "./oauth-rig.js";

const CHATGPT = JSON.parse(readFileSync(new URL("./fixtures/chatgpt-client.json", import.meta.url), "utf8")) as { client_id: string; redirect_uris: string[] };

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];

beforeEach(() => {
  tmp = tempRoot("wk-feel");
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

const sha = (v: unknown): string => createHash("sha256").update(typeof v === "string" ? v : JSON.stringify(v)).digest("hex").slice(0, 16);
/** A fixed local noon: every clock line reads the same. */
const NOON = Date.UTC(2026, 8, 26, 12, 0, 0);
const noon = (): number => NOON;
const TODAY = "2026-09-26";
/** The store's zone, named: the clock line and every date read the same on any machine. */
const ZONE = "UTC";
/** Session ids and memory ids differ run to run; the words around them don't. */
const normal = (t: string): string => t.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<uuid>").replace(/\bmem_[A-Za-z0-9_-]+/g, "mem_<id>").replace(/\bst_[0-9a-f]+/g, "st_<id>").replace(/\bsession [0-9a-f]{8}\b/g, "session <id>").replace(/[A-Z][a-z]{2} \d{1,2} \d\d:\d\d–\d\d:\d\d/g, "<span>")

function server(dir: string, host: string): McpServer {
  const s = openServer({ dir, host, env: {}, lifecycle: { spawner: () => ({ pid: 4242 }) }, manifestVersion: () => null, now: noon, storeNow: noon, timeZone: ZONE });
  closers.push(() => s.counterpart.close());
  return s;
}

const text = (r: unknown): string => String((r as { content: { text: string }[] }).content[0]?.text ?? "");

/** A store with a page, a thread, a reminder due today and an ordinary memory, published, seeded through Desktop's tools. */
async function seed(dir: string): Promise<void> {
  let t = NOON;
  // A second a write: one order to every list, whatever the machine's speed.
  const s = openServer({ dir, host: DESKTOP_HOST, env: {}, lifecycle: { spawner: () => ({ pid: 4242 }) }, manifestVersion: () => null, now: noon, storeNow: () => (t += 1_000), timeZone: ZONE });
  try {
    const session = String(((await s.call("wake", {})) as { structuredContent: Record<string, unknown> }).structuredContent["session"]);
    await s.call("remember", { session, kind: "person", title: "Quiet mornings", text: "Wren likes quiet mornings before any planning." });
    await s.call("remember", { session, kind: "fact", title: "Seed order", text: "The seed order goes in today.", eventDate: TODAY, remind: "plain" });
    await s.call("remember", { session, kind: "fact", title: "Trellis height?", text: "Asked Wren how tall the bean trellis should be.", unresolved: true });
    await s.call("self_page", { session, body: "## Core\nI keep the garden's notes with Wren.\n\n## Lately\nStill open: a quiet week, nothing pressing." });
    s.counterpart.rebrief({ budgetBytes: 9000, at: TODAY });
  } finally {
    s.counterpart.close();
  }
}

/** Every wake but the claude.ai shape's daytime one, on the fixed fixture, normalised. */
async function otherWakes(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const desk = join(tmp.root, "desktop");
  await seed(desk);
  out["desktop"] = normal(text(await server(desk, DESKTOP_HOST).call("wake", {})));
  const night = join(tmp.root, "night");
  await seed(night);
  out["claude-ai night"] = normal(text(await server(night, CLAUDE_AI_HOST).call("wake", { night: true })));
  const code = join(tmp.root, "code");
  await seed(code);
  const a = openAdapter({ dataDir: code, injectionBudgetBytes: 9000, timeZone: ZONE }, { command: "/bin/true", args: ["runner"], spawner: () => ({ pid: 4242 }), now: noon, embedder: null });
  closers.push(() => a.counterpart.close());
  out["claude-code"] = normal(String(a.sessionStart({ sessionId: "s1", scope: "proj", turns: [], at: TODAY }).injection));
  const cx = join(tmp.root, "codex");
  await seed(cx);
  const c = openCodexAdapter({ dataDir: cx, injectionBudgetBytes: 9000, timeZone: ZONE }, { spawner: () => ({ pid: 4242 }), now: noon, embedder: null });
  closers.push(() => c.counterpart.close());
  out["codex"] = normal(c.sessionStart({ sessionId: "s1", scope: "proj", at: TODAY }).injection);
  return out;
}

describe("WK-feel: claude.ai's and ChatGPT's wake ask for feelings", () => {
  test("the line: short, theirs and yours, a level, only when one shows; each example files as whose it says", () => {
    const bytes = Buffer.byteLength(CHAT_FEELINGS_LINE, "utf8");
    assert.ok(bytes >= 100 && bytes <= 200, `${String(bytes)} bytes`);
    assert.match(CHAT_FEELINGS_LINE, /remember/);
    assert.match(CHAT_FEELINGS_LINE, /with a level/);
    assert.match(CHAT_FEELINGS_LINE, /^When a feeling shows/, "never every memory");
    // The examples, copied as written, parse as the person's and the counterpart's own (an unprefixed one is self's).
    const examples = [...CHAT_FEELINGS_LINE.matchAll(/"([^"]+)" for (theirs|yours)/g)].map((m) => [m[1]!, m[2]!] as const);
    assert.equal(examples.length, 2);
    for (const [ex, who] of examples) {
      const [f] = parseFeelingStrings(ex);
      assert.equal(f?.["whose"], who === "theirs" ? "owner" : "self", ex);
      assert.ok(typeof f?.["level"] === "string", `${ex}: a level`);
    }
  });

  test("the hooks door's wake (hookWake) carries no line, fitted or not; a fit keeps a line it is handed", () => {
    for (const fitBytes of [undefined, 9_000]) {
      const s = server(join(tmp.root, `hook-${String(fitBytes)}`), CLAUDE_AI_HOST);
      const w = s.hookWake(fitBytes === undefined ? {} : { fitBytes });
      assert.match(text(w.result), /^Counterparts session /);
      assert.ok(!text(w.result).includes(CHAT_FEELINGS_LINE), `fitBytes ${String(fitBytes)}`);
    }
    // `fitClaudeAiWake` never trims the line (no door hands it one today): a tight fit still has it, under the session line.
    const parts = { session: "s-1", feelings: CHAT_FEELINGS_LINE, share: [], lead: "Now: x", wake: `Head\n${"page line\n".repeat(400)}`, sameYou: null, notices: [], night: null, meet: null };
    const fit = fitClaudeAiWake(parts, 1_000);
    assert.equal(fit.text.split("\n")[2], CHAT_FEELINGS_LINE);
    assert.ok(fit.dropped.size > 0 || fit.cut);
  });

  test("through hosted /mcp: claude.ai's connector and ChatGPT's both get the line, under the session line, once", async () => {
    const r = await rig(tmp.root, {
      cimdFetch: async (input) =>
        String(input) === CHATGPT.client_id
          ? new Response(JSON.stringify(CHATGPT), { status: 200, headers: { "content-type": "application/json", "cache-control": "public, max-age=300" } })
          : new Response("{}", { status: 404 }),
    });
    closers.push(() => r.close());
    const doors = [
      { who: "claude-ai", c: await connect(r, { email: "wren@example.test" }) },
      { who: "openai-mcp", c: await connect(r, { email: "sam@example.test", clientId: CHATGPT.client_id, redirectUri: CHATGPT.redirect_uris[0]! }) },
    ];
    for (const { who, c } of doors) {
      const init = await rpc(`${r.origin}/mcp`, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: who, version: "1.0.0" } }, bearer(c.access));
      assert.equal(init.status, 200);
      const res = await rpc(`${r.origin}/mcp`, "tools/call", { name: "wake", arguments: {} }, bearer(c.access));
      assert.equal(res.status, 200, who);
      const wake = String((res.body["result"] as { content: { text: string }[] }).content[0]!.text);
      const lines = wake.split("\n");
      assert.match(lines[0]!, /^Counterparts session [0-9a-f-]{36}: pass it as `session`/, who);
      assert.equal(lines[1], "", who);
      assert.equal(lines[2], CHAT_FEELINGS_LINE, `${who}: the line under the session line`);
      assert.equal(wake.split(CHAT_FEELINGS_LINE).length, 2, `${who}: once`);
    }
  });

  test("every other wake is master's, byte for byte; tools/list unchanged on every host", async () => {
    const got = await otherWakes();
    for (const [host, w] of Object.entries(got)) assert.ok(!w.includes(CHAT_FEELINGS_LINE), `${host}: no line`);
    const shas = Object.fromEntries(Object.entries(got).map(([k, v]) => [k, sha(v)]));
    assert.deepEqual(shas, MASTER_WAKES);
    assert.equal(sha(toolDefinitions("claude-ai")), "8a56ef0fefd5ecab"); // REVERSALS (12-22, after #1076): remember's one line that what changed since is its own memory; how takes resolved; `updates` says what to settle over, before the write (was 5bc1e9b85f475a5f)
    assert.equal(sha(toolDefinitions("claude-code")), "0c07b1999b576de4"); // REVERSALS (12-22, after #1076): remember summary, session_end, how takes resolved; `updates` says what to settle over, before the write, proposed glossed (was 08fcd6ebedadb8f5)
    assert.equal(sha(toolDefinitions("claude-desktop")), "120de3eb8989720d"); // REVERSALS (12-22, after #1076): as Claude Code (was 830f734b60e92f8e)
    assert.equal(sha(toolDefinitions("codex")), "0c07b1999b576de4"); // REVERSALS (12-22, after #1076): remember summary, session_end, how takes resolved; `updates` says what to settle over, before the write, proposed glossed (was 08fcd6ebedadb8f5)
    assert.equal(sha([DEMO_OFFER_SAVE_TOOL, ...engineTools(DEMO_TOOLS)]), "25f550eb10ff3258"); // REVERSALS (12-22, after #1076): the same remember words (was a7615868c9a9045d)
  });

  test("the demo's model, through /demo/turn, never sees the line (its wake is a night's own)", async () => {
    const port = await freePort();
    const origin = `http://127.0.0.1:${String(port)}`;
    const model = new ScriptedModel();
    const app = createApp({
      dataRoot: join(tmp.root, "data"),
      publicOrigin: origin,
      mailer: memoryMailer(),
      embedder: null,
      spawner: () => ({ pid: 4242 }),
      alerts: { to: "ops@example.test", volume: () => ({ total: 1e12, used: 1 }) },
      demo: { model, minSolveMs: 0, safetyModel: null },
    });
    closers.push(() => app.close());
    await app.start();
    await new Promise<void>((res) => app.server.listen(port, "127.0.0.1", () => res()));
    closers.push(() => new Promise<void>((res) => (app.server.close(() => res()), app.server.closeAllConnections?.())));
    const site = "https://counterparts.ai";
    const c = (await (await fetch(new URL("/demo/challenge", origin), { headers: { origin: site } })).json()) as { token: string; bits: number };
    model.push(() => ({ text: "Hi." }));
    const res = await fetch(new URL("/demo/turn", origin), {
      method: "POST",
      headers: { origin: site, "content-type": "application/json" },
      body: JSON.stringify({ text: "Hi.", proof: { token: c.token, nonce: solveProof(c.token, c.bits) } }),
    });
    assert.equal(res.status, 200, await res.clone().text());
    assert.ok(model.requests.length > 0);
    const seen = JSON.stringify(model.requests);
    assert.match(seen, /What you remember coming in/, "the demo's wake reached the model");
    assert.ok(!seen.includes(CHAT_FEELINGS_LINE));
  });
});

/** Master 833662bf's wakes on this fixture (normalised), sha256 first 16 hex. */
const MASTER_WAKES: Record<string, string> = {
  desktop: "b951f0e00861ab2c",
  "claude-ai night": "bd121d1111d86d7f",
  "claude-code": "1527a990415f671d",
  codex: "0ec779b62b837009",
};
