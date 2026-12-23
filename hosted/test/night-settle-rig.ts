/**
 * One new person's store behind the hosted server's real /mcp socket, for the standing-question tests
 * (`night-settle.test.ts`, `night-settle-answers.test.ts`): a temp root per test, the clock moved by the day, never
 * waited on. The worker is a stub; its one part these need, the lived day moved to the calendar's, is done here, as
 * `night-ask-default.test.ts` does it. Invented words.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { afterEach, beforeEach } from "node:test";

import { claudeAiNightLine, claudeAiSettleLine } from "../../src/adapters/mcp/server-words.js";
import type { McpServer } from "../../src/adapters/mcp/server.js";
import { createHostedServer } from "../src/server.js";
import { Tenants } from "../src/tenants.js";
import { listen, rpc, storeId, tempRoot } from "./helpers.js";

export const DAY = 86_400_000;
let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("night-settle");
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c();
  tmp.remove();
});

export interface Answer {
  isError: boolean;
  text: string;
  out: Record<string, unknown>;
}
/** What a wake said of the night. */
export type Said = "settle" | "daily" | "runs" | "gemini" | "nothing";
export interface Rig {
  call: (name: string, args?: Record<string, unknown>, headers?: Record<string, string>) => Promise<Answer>;
  /** Connects a client by name; its headers, for `call`. */
  connect: (name: string) => Promise<Record<string, string>>;
  read: <T>(f: (s: McpServer) => T) => Promise<T>;
  /**
   * On day `n` (day 0 is the sign-up) three memories were kept the evening before, a night is due (asserted, so a
   * quiet wake is never quiet for want of one), and a chat opens: what its wake said of the night.
   */
  chatOn: (n: number, headers?: Record<string, string>) => Promise<{ said: Said; session: string; text: string }>;
  to: (n: number) => Promise<void>;
  due: () => Promise<boolean>;
  keepThree: () => Promise<void>;
  setting: () => Promise<string | undefined>;
  dreams: () => Promise<number>;
}

/** The wake's night words, exactly one of them. */
export function saidOf(text: string): Said {
  const line = (setting: "auto" | "ask"): string => claudeAiNightLine({ setting, reflects: null, who: "the person" });
  const found: Said[] = [];
  if (text.includes(claudeAiSettleLine({ who: "the person" }))) found.push("settle");
  if (text.includes(line("ask"))) found.push("daily");
  if (text.includes(line("auto"))) found.push("runs");
  if (text.includes("Last night's memory sorting will run the next time")) found.push("gemini");
  assert.ok(found.length <= 1, found.join());
  // Nothing found is nothing said: no other wording of the night slipped past the four above.
  if (found.length === 0) assert.doesNotMatch(text, /call the dream tool|with the dream tool|dreaming asks first|haven't decided yet|sorting is due/);
  return found[0] ?? "nothing";
}

export async function rig(): Promise<Rig> {
  const start = Date.UTC(2026, 2, 2, 12);
  const clock = { at: start };
  const tenants = new Tenants({ root: join(tmp.root, "tenants"), embedder: null, spawner: () => ({ pid: 4242 }), storeClock: () => clock.at });
  closers.push(() => tenants.closeAll());
  const id = storeId();
  const token = randomBytes(24).toString("base64url");
  const door = await listen(createHostedServer({ tenants, publicOrigin: "https://app.counterparts.ai", authenticate: async (t) => (t === token ? { personId: "person-a", storeId: id, timeZone: "UTC" } : null) }));
  closers.push(door.close);
  const auth = { authorization: `Bearer ${token}` };
  const call: Rig["call"] = async (name, args = {}, headers = {}) => {
    const a = await rpc(`${door.base}/mcp`, "tools/call", { name, arguments: args }, { ...auth, ...headers });
    const result = a.body["result"] as { isError?: boolean; content: { text: string }[]; structuredContent: Record<string, unknown> };
    assert.ok(result !== undefined, JSON.stringify(a.body));
    return { isError: result.isError === true, text: result.content.map((c) => c.text).join("\n"), out: result.structuredContent };
  };
  const connect: Rig["connect"] = async (name) => {
    const res = await fetch(`${door.base}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...auth },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name, version: "1" } } }),
    });
    await res.text();
    const session = res.headers.get("mcp-session-id");
    assert.ok(session !== null);
    return { "mcp-session-id": session };
  };
  const read: Rig["read"] = (f) => tenants.withTenant(id, {}, async (_t, server) => f(server));
  const worker = (): Promise<unknown> => read((s) => s.counterpart.store.advanceClock(s.counterpart.store.today()));
  const to = async (n: number): Promise<void> => {
    clock.at = start + n * DAY;
    await worker();
  };
  let kept = 0;
  const things = ["the seed trays on the porch", "the bean trellis by the south fence", "the rain barrel behind the shed", "the cold frame lid", "the plum tree's low branch", "the gate latch"];
  const keepThree = async (): Promise<void> => {
    for (let i = 0; i < 3; i += 1, kept += 1) {
      const saved = await call("remember", { text: `Wren wrote down job number ${String(kept)}: look at ${things[kept % things.length]!} before week ${String(kept + 2)} is out.` });
      assert.equal(saved.out["stored"], true, saved.text);
    }
  };
  const due = (): Promise<boolean> => read((s) => s.counterpart.dreams.status().due);
  const chatOn: Rig["chatOn"] = async (n, headers = {}) => {
    clock.at = start + (n - 1) * DAY + 6 * 3_600_000;
    await worker();
    await keepThree();
    await to(n);
    assert.equal(await due(), true, `day ${String(n)} owes a night`);
    const woke = await call("wake", {}, headers);
    return { said: saidOf(woke.text), session: String(woke.out["session"]), text: woke.text };
  };
  await call("wake");
  await worker();
  return {
    call,
    connect,
    read,
    chatOn,
    to,
    due,
    keepThree,
    setting: () => read((s) => s.counterpart.store.getMeta("dream.setting")),
    dreams: () => read((s) => s.counterpart.store.dreams({ limit: 100 }).length),
  };
}

/** The night, run as the chat runs it once the setting or their word allows. */
export async function runNight(r: Rig, session: string): Promise<void> {
  for (const phase of ["launch", "writer"]) {
    const a = await r.call("dream", { phase, session });
    assert.equal(a.isError, false, a.text);
  }
  const begun = await r.call("dream", { phase: "begin", session });
  assert.equal(begun.isError, false, begun.text);
  const done = await r.call("dream", { phase: "journal", session, dream: String(begun.out["dream"]), title: "The seed trays", text: "I dreamed the porch was a greenhouse." });
  assert.equal(done.isError, false, done.text);
}
