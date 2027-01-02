/**
 * GAUNTLET-R4 (2026-12-20, the sign-up gauntlet's next round). Through the real doors (createApp on a socket, a real
 * OAuth connect with ChatGPT's own CIMD document, real `/mcp` calls; a temp root per test; invented words only):
 *   - item A: recall names no `claude-ai:` place. Every AI on an account files under that one scope, so "learned …
 *     in claude-ai:" said nothing, and ChatGPT read it as "Claude wrote this". Facts mode and recall by id, for a
 *     memory and a handoff, as ChatGPT gets them; the rows keep their scope.
 *   - item B: a whole night on the remote door with no `session` argument: day's end, the dream, the reflection. Every
 *     call files under the chat whose wake claimed the night, though a newer chat is open; nothing the night's tools
 *     answer spells a session id; a nameless `begin` beside the dream under way is refused.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { randomBytes } from "node:crypto";

import { openDb } from "../../src/core/store/db.js";
import { addDays } from "../../src/core/time.js";
import { createHostedServer } from "../src/server.js";
import type { Caller } from "../src/server.js";
import { Tenants } from "../src/tenants.js";
import { listen, rpc, storeId, tempRoot } from "./helpers.js";
import { bearer, connect, rig } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const CHATGPT = JSON.parse(readFileSync(new URL("./fixtures/chatgpt-client.json", import.meta.url), "utf8")) as Record<string, unknown> & { client_id: string; redirect_uris: string[] };
const CHATGPT_CLIENT_INFO = { name: "openai-mcp", version: "1.0.0" };
const EMAIL = "robin@example.com";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("gauntlet-r4");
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

async function open(): Promise<Rig> {
  const r = await rig(tmp.root);
  closers.push(() => r.close());
  r.cimd.set(CHATGPT.client_id, CHATGPT);
  return r;
}

/** ChatGPT connected and initialized: the headers its later calls carry. */
async function chatgpt(r: Rig): Promise<Record<string, string>> {
  const c = await connect(r, { clientId: CHATGPT.client_id, redirectUri: CHATGPT.redirect_uris[0]!, email: EMAIL });
  let headers = bearer(c.access);
  const init = await rpc(`${r.origin}/mcp`, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: CHATGPT_CLIENT_INFO }, headers);
  assert.equal(init.status, 200);
  const sid = init.headers.get("mcp-session-id");
  if (sid !== null) headers = { ...headers, "mcp-session-id": sid };
  return headers;
}

async function call(r: Rig, headers: Record<string, string>, name: string, args: Record<string, unknown>): Promise<{ isError: boolean; text: string; structured: Record<string, unknown> }> {
  const out = await rpc(`${r.origin}/mcp`, "tools/call", { name, arguments: args }, headers);
  assert.equal(out.status, 200);
  const result = out.body["result"] as { isError?: boolean; content: { text: string }[]; structuredContent: Record<string, unknown> };
  assert.ok(result !== undefined, JSON.stringify(out.body));
  return { isError: result.isError === true, text: result.content.map((c) => c.text).join("\n"), structured: result.structuredContent };
}

/** The one store under the temp root (each test signs up one account). */
function storeFile(root: string): string {
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name === "counterparts.sqlite") found.push(p);
    }
  };
  walk(root);
  assert.equal(found.length, 1, "one store");
  return found[0]!;
}

describe("GAUNTLET-R4 item A: recall names no claude-ai: place", () => {
  test("facts mode and by id, a memory and a handoff, as ChatGPT gets them: no claude-ai anywhere; the rows keep their scope", async () => {
    const r = await open();
    const headers = await chatgpt(r);
    const woke = await call(r, headers, "wake", {});
    const session = String(woke.structured["session"]);
    const saved = await call(r, headers, "remember", { session, text: "Robin keeps the spare hive key under the blue flowerpot." });
    assert.equal(saved.isError, false, saved.text);
    const ended = await call(r, headers, "session_end", { session, entries: [{ text: "Robin is building a second hive stand." }], handoff: "finish the hive stand plan" });
    assert.equal(ended.isError, false, ended.text);
    const db = openDb(storeFile(tmp.root));
    let ids: string[];
    try {
      const rows = db.all<{ id: string; type: string; s: string | null; meta: string }>("SELECT id, type, origin_scope AS s, meta FROM memories WHERE body LIKE '%hive%' AND archived = 0");
      ids = rows.map((x) => x.id);
      // The memories keep their place key; the handoff carries its own on its meta.
      const memories = rows.filter((x) => x.type === "memory");
      assert.ok(memories.length >= 1, JSON.stringify(rows));
      for (const row of memories) assert.equal(row.s, "claude-ai:", "the place key is unchanged");
      const handoff = rows.find((x) => x.type === "schema");
      assert.ok(handoff !== undefined, JSON.stringify(rows));
      assert.ok(handoff.meta.includes("claude-ai:"), "the handoff's place key is unchanged");
    } finally {
      db.close();
    }
    const facts = await call(r, headers, "recall", { question: "Where is the hive key and what about the hive stand?", mode: "facts" });
    assert.equal(facts.isError, false, facts.text);
    assert.ok(facts.text.includes("hive"), facts.text);
    assert.match(facts.text, /learned /, "the learned line is still there");
    assert.doesNotMatch(facts.text, /claude-ai/);
    assert.doesNotMatch(JSON.stringify(facts.structured), /claude-ai/);
    // And before the fix it was there: the learned line named the scope.
    assert.doesNotMatch(facts.text, /learned [^\n]* in /);
    const byId = await call(r, headers, "recall", { ids });
    assert.equal(byId.isError, false, byId.text);
    assert.ok(byId.text.includes("hive"), byId.text);
    // Each memory's `from` (who, where, when) names no place, and the handoff is titled "Handoff" (its row's title,
    // "Handoff — claude-ai:", is unchanged).
    const read = byId.structured["memories"] as { id: string; from?: string; title: string | null }[];
    assert.equal(read.length, ids.length);
    for (const m of read) assert.ok(typeof m.from === "string" && m.from.length > 0, m.id);
    assert.ok(read.some((m) => m.title === "Handoff"), JSON.stringify(read));
    assert.doesNotMatch(byId.text, /claude-ai/);
    assert.doesNotMatch(JSON.stringify(byId.structured), /claude-ai/);
    // The handoffs handle.
    const handoffs = await call(r, headers, "recall", { handle: "handoffs" });
    assert.equal(handoffs.isError, false, handoffs.text);
    assert.ok(handoffs.text.includes("hive stand"), handoffs.text);
    assert.doesNotMatch(handoffs.text, /claude-ai/);
    assert.doesNotMatch(JSON.stringify(handoffs.structured), /claude-ai/);
  });
});

interface NightRig {
  url: string;
  tenants: Tenants;
  caller: Caller;
  headers: Record<string, string>;
  /** The stores' clock: yesterday while `owed` writes, then today. */
  clock: { at: number };
}

/** The hosted server over a real socket, its tenants in reach (first-chat-night's rig), a stub spawner. */
async function nightRig(): Promise<NightRig> {
  // Noon UTC, whatever the time is: a minute added just before midnight is the next day, and another night.
  const clock = { at: Math.floor(Date.now() / 86_400_000) * 86_400_000 + 12 * 3600_000 };
  const tenants = new Tenants({ root: join(tmp.root, "tenants"), embedder: null, spawner: () => ({ pid: 4242 }), storeClock: () => clock.at });
  closers.push(() => tenants.closeAll());
  const caller: Caller = { personId: "person-a", storeId: storeId(), timeZone: "UTC" };
  const token = randomBytes(24).toString("base64url");
  const server = createHostedServer({ tenants, publicOrigin: "https://app.counterparts.ai", authenticate: async (t) => (t === token ? caller : null) });
  const { base, close } = await listen(server);
  closers.push(close);
  return { url: `${base}/mcp`, tenants, caller, headers: { authorization: `Bearer ${token}` }, clock };
}

async function nightCall(r: NightRig, name: string, args: Record<string, unknown>): Promise<{ isError: boolean; text: string; out: Record<string, unknown> }> {
  const a = await rpc(r.url, "tools/call", { name, arguments: args }, r.headers);
  assert.equal(a.status, 200);
  const result = a.body["result"] as { isError?: boolean; content: { text: string }[]; structuredContent: Record<string, unknown> };
  assert.ok(result !== undefined, JSON.stringify(a.body));
  return { isError: result.isError === true, text: result.content.map((c) => c.text).join("\n"), out: result.structuredContent };
}

/** A night owed today: ten lived days, the first meeting done, memories yesterday nobody has dreamed. */
async function owed(r: NightRig, setting: "auto" | "ask" = "auto"): Promise<void> {
  const now = r.clock.at;
  r.clock.at = now - 26 * 3600_000;
  await r.tenants.withTenant(r.caller.storeId, {}, async (_t, server) => {
    const c = server.counterpart;
    const today = c.store.today();
    c.store.setMeta("onboarding.meet", "done");
    for (let d = 10; d >= 1; d -= 1) c.store.advanceClock(addDays(today, -d));
    for (const body of ["The cold frame lid sticks in the morning damp.", "Wren talks plans through out loud first.", "The rain barrel overflows toward the shed.", "Wren wants the bean trellis taller this year."]) {
      const day = c.store.livedDay();
      c.store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.5, emotional: 0, predictive: 0.5 }, physics: { birthDay: day, lastUsedDay: day } });
    }
    assert.equal(c.dreams.setSetting(setting, { by: "owner" }).ok, true);
  });
  r.clock.at = now;
}

describe("GAUNTLET-R4 item B: the night needs no session id on the remote door", () => {
  test("a whole night with no session argument files under the chat that claimed it, with a newer chat open; no id in its words", async () => {
    const r = await nightRig();
    await owed(r);
    const a = await nightCall(r, "wake", {});
    const night = String(a.out["session"]);
    assert.ok(a.text.includes("Last night's sorting is due"), a.text);
    // The night line names no id: the night's calls need none.
    const line = a.text.slice(a.text.indexOf("Counterparts: Last night's sorting is due"));
    assert.ok(!line.includes(night), line);
    // A second chat opens: it is now the most recent session, the one a nameless call used to file under.
    const b = await nightCall(r, "wake", {});
    const newer = String(b.out["session"]);
    assert.notEqual(newer, night);
    const said: string[] = [];
    const run = async (name: string, args: Record<string, unknown>): Promise<{ isError: boolean; text: string; out: Record<string, unknown> }> => {
      const out = await nightCall(r, name, args);
      // The words: every string but the `session` field, which reports which session the call went with.
      const { session: reported, ...rest } = out.out;
      if (reported !== undefined) assert.equal(reported, night, `${name} ${String(args["phase"])} went with the night's chat`);
      said.push(JSON.stringify(rest));
      assert.equal(out.out["bindNote"], undefined, `${name} ${String(args["phase"])}: no most-recent bind`);
      return out;
    };
    const launched = await run("dream", { phase: "launch" });
    assert.equal(launched.isError, false, launched.text);
    const writer = await run("dream", { phase: "writer" });
    assert.equal(writer.isError, false, writer.text);
    assert.equal(writer.out["writer"], true, writer.text);
    const about = String(writer.out["about"]);
    // Day's end writes the page with no session named: the night's write, labelled the writer's.
    const page = await run("self_page", { body: "## Lately\nThe garden is waking up.\n", reason: "day's end", ifVersion: writer.out["ifVersion"], summary: "I sorted the garden notes with Wren." });
    assert.equal(page.isError, false, page.text);
    const runs = await r.tenants.withTenant(r.caller.storeId, {}, async (_t, server) => server.counterpart.pageWriterRuns({ about }));
    assert.ok(runs.some((x) => x.outcome === "revised" && x.session === night), JSON.stringify(runs));
    const begun = await run("dream", { phase: "begin" });
    assert.equal(begun.isError, false, begun.text);
    const dream = String(begun.out["dream"]);
    // A nameless begin beside the dream under way is refused: it cannot take the night's dream over.
    const again = await run("dream", { phase: "begin" });
    assert.equal(again.isError, true);
    assert.equal(again.out["reason"], "dreaming-now");
    const proposed = await run("dream", { phase: "propose", dream, changes: [] });
    assert.equal(proposed.isError, false, proposed.text);
    const journal = await run("dream", { phase: "journal", dream, title: "The cold frame", text: "I dreamed the lid would not close, and the rain came in." });
    assert.equal(journal.isError, false, journal.text);
    assert.match(String(journal.out["next"]), /call the reflect tool with phase "begin", dream: /);
    const reflecting = await run("reflect", { phase: "begin", dream });
    assert.equal(reflecting.isError, false, reflecting.text);
    const reflection = String(reflecting.out["reflection"]);
    const finished = await run("reflect", { phase: "finish", reflection, entry: "A quiet night: the garden is on my mind, and that is fine." });
    assert.equal(finished.isError, false, finished.text);
    // Every row the night made is the claiming chat's, not the newer one's.
    const rows = await r.tenants.withTenant(r.caller.storeId, {}, async (_t, server) => {
      const st = server.counterpart.store;
      return { dream: st.dream(dream)?.session, reflection: st.reflection(reflection)?.session, day: st.dreamAsk(st.today())?.session };
    });
    assert.deepEqual(rows, { dream: night, reflection: night, day: night });
    // Nothing the night's tools answered spells a session id: neither chat's.
    const all = said.join("\n");
    assert.ok(!all.includes(night), "the night's chat's id is not said");
    assert.ok(!all.includes(newer), "the newer chat's id is not said");
    assert.doesNotMatch(all, /session: [0-9a-f]{8}-/);
  });

  test("a call that names its session still binds to it, and its words name no id either; a named second begin is not refused", async () => {
    const r = await nightRig();
    await owed(r);
    const night = String((await nightCall(r, "wake", {})).out["session"]);
    await nightCall(r, "wake", {});
    const launched = await nightCall(r, "dream", { phase: "launch", session: night });
    assert.equal(launched.isError, false, launched.text);
    assert.ok(!String(launched.out["prompt"] ?? JSON.parse(launched.text)["prompt"]).includes(night), "the launch's words name no id");
    const begun = await nightCall(r, "dream", { phase: "begin", session: night });
    assert.equal(begun.isError, false, begun.text);
    // Named, a second begin resumes as it always did (the guard is the nameless call's).
    const again = await nightCall(r, "dream", { phase: "begin", session: night });
    assert.notEqual(again.out["reason"], "dreaming-now");
  });
  test("a declined day holds no night: another chat's named launch keeps its id in its words, and its nameless begin files under it (review of #1062)", async () => {
    const r = await nightRig();
    await owed(r, "ask");
    const a = String((await nightCall(r, "wake", {})).out["session"]);
    // Chat A says not today, naming nothing: the day's row is declined, under A.
    const declined = await nightCall(r, "dream", { phase: "decline" });
    assert.equal(declined.isError, false, declined.text);
    const row = await r.tenants.withTenant(r.caller.storeId, {}, async (_t, server) => server.counterpart.store.dreamAsk(server.counterpart.store.today()));
    assert.deepEqual({ state: row?.state, session: row?.session }, { state: "declined", session: a });
    // Chat B, a minute later, asks for a dream by name: `launched` leaves the declined row as it is, so B's words keep B's id.
    r.clock.at += 60_000;
    const b = String((await nightCall(r, "wake", {})).out["session"]);
    const launched = await nightCall(r, "dream", { phase: "launch", session: b });
    assert.equal(launched.isError, false, launched.text);
    const prompt = String(launched.out["prompt"] ?? (JSON.parse(launched.text) as Record<string, unknown>)["prompt"]);
    assert.ok(prompt.includes(`session: ${b}`), "the launch prompt names B's session: a nameless call would not come back to B");
    // B's nameless begin: the declined day names no night, so it falls back to the most recent chat, B — never A.
    const begun = await nightCall(r, "dream", { phase: "begin" });
    assert.notEqual(begun.out["boundTo"], a);
    if (!begun.isError) {
      const dreamRow = await r.tenants.withTenant(r.caller.storeId, {}, async (_t, server) => server.counterpart.store.dream(String(begun.out["dream"]))?.session);
      assert.equal(dreamRow, b);
    }
    assert.equal(begun.out["boundTo"], b);
  });

  test("in day's end's window, another chat's nameless page edit with no summary stays the session's and doesn't settle the night", async () => {
    const r = await nightRig();
    await owed(r);
    const night = String((await nightCall(r, "wake", {})).out["session"]);
    await nightCall(r, "wake", {});
    assert.equal((await nightCall(r, "dream", { phase: "launch" })).isError, false);
    const writer = await nightCall(r, "dream", { phase: "writer" });
    assert.equal(writer.out["writer"], true, writer.text);
    const about = String(writer.out["about"]);
    // The owner, in the newer chat, asks for a page edit: no summary, no session.
    const edit = await nightCall(r, "self_page", { body: "## Lately\nWren asked me to keep the seed list short.\n", reason: "the owner asked", ifVersion: writer.out["ifVersion"] });
    assert.equal(edit.isError, false, edit.text);
    const after = await r.tenants.withTenant(r.caller.storeId, {}, async (_t, server) => ({
      by: server.counterpart.self.page()?.by,
      runs: server.counterpart.pageWriterRuns({ about }).map((x) => x.outcome),
      open: server.counterpart.nightClaimFor(night) !== null,
    }));
    assert.equal(after.by, "session");
    assert.ok(!after.runs.includes("revised"), JSON.stringify(after.runs));
    assert.equal(after.open, true, "the night's claim is still open for day's end");
    // Day's end itself, with its summary, naming nothing: the night's.
    const version = await r.tenants.withTenant(r.caller.storeId, {}, async (_t, server) => server.counterpart.self.page()?.version);
    const page = await nightCall(r, "self_page", { body: "## Lately\nThe garden is waking up.\n", reason: "day's end", ifVersion: version, summary: "I sorted the garden notes with Wren." });
    assert.equal(page.isError, false, page.text);
    const runs = await r.tenants.withTenant(r.caller.storeId, {}, async (_t, server) => server.counterpart.pageWriterRuns({ about }));
    assert.ok(runs.some((x) => x.outcome === "revised" && x.session === night), JSON.stringify(runs));
  });
});
