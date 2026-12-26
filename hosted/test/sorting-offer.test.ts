/**
 * The missing sentence, offered once (2026-12-23): people who pasted claude.ai's setup text before it asked for the
 * night's sorting are told the one sentence to add, in the wake after a night that was handed to a chat and didn't
 * run. Driven through the hosted server's real /mcp socket. Hermetic: a temp root per test; every word is invented.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { SORTING_OFFER, SORTING_OFFERED_KEY, SORTING_SENTENCE } from "../../src/adapters/mcp/server-words.js";
import { TUNABLES as ADAPTER_TUNABLES } from "../../src/adapters/config.js";
import { addDays } from "../../src/core/time.js";
import { SETUP_INSTRUCTIONS } from "../src/pages.js";
import { createHostedServer } from "../src/server.js";
import type { Caller } from "../src/server.js";
import { Tenants } from "../src/tenants.js";
import { listen, rpc, storeId, tempRoot } from "./helpers.js";

const DAY = 86_400_000;
const CLAUDE = { host: "claude-ai", client: "Anthropic/ClaudeAI" } as const;

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];

beforeEach(() => {
  tmp = tempRoot("sorting-offer");
});

afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await Promise.resolve(c()).catch(() => undefined);
  tmp.remove();
});

interface Rig {
  tenants: Tenants;
  store: string;
  /** Move the store's clock on. */
  pass(ms: number): void;
  call(name: string, args?: Record<string, unknown>, as?: { host: string; client: string }): Promise<{ text: string; out: Record<string, unknown> }>;
}

/** A hosted door on a store with a night owed today: the first meeting done, ten lived days, four undreamed memories. */
async function rig(setting: "auto" | "ask" | "off" = "auto"): Promise<Rig> {
  // Well away from midnight UTC, so hops within a day stay on it.
  let offset = Date.now() % DAY > DAY * 0.75 ? -DAY / 3 : 0;
  const tenants = new Tenants({ root: join(tmp.root, "tenants"), embedder: null, spawner: () => ({ pid: 4242 }), storeClock: () => Date.now() + offset });
  closers.push(() => tenants.closeAll());
  const store = storeId();
  const callers = new Map<string, Caller>();
  const server = createHostedServer({ tenants, publicOrigin: "https://app.counterparts.ai", authenticate: async (t) => callers.get(t) ?? null });
  const { base, close } = await listen(server);
  closers.push(close);
  const url = `${base}/mcp`;
  const connected = new Map<string, Record<string, string>>();
  const connect = async (as: { host: string; client: string }): Promise<Record<string, string>> => {
    const key = `${as.host} ${as.client}`;
    const had = connected.get(key);
    if (had !== undefined) return had;
    const token = randomBytes(24).toString("base64url");
    callers.set(token, { personId: "person-a", storeId: store, timeZone: "UTC", host: as.host });
    const auth = { authorization: `Bearer ${token}` };
    const init = await rpc(url, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: as.client, version: "1.0.0" } }, auth);
    const headers = { ...auth, "mcp-session-id": init.headers.get("mcp-session-id") ?? "" };
    connected.set(key, headers);
    return headers;
  };
  await tenants.withTenant(store, {}, async (_t, s) => {
    const c = s.counterpart;
    const today = c.store.today();
    c.store.setMeta("onboarding.meet", "done");
    for (let d = 10; d >= 1; d -= 1) c.store.advanceClock(addDays(today, -d));
    for (const body of ["The cold frame lid sticks in the morning damp.", "Wren talks plans through out loud first.", "The rain barrel overflows toward the shed.", "Wren wants the bean trellis taller this year."]) {
      const day = c.store.livedDay();
      c.store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.5, emotional: 0, predictive: 0.5 }, physics: { birthDay: day, lastUsedDay: day } });
    }
    assert.equal(c.dreams.setSetting(setting, { by: "owner" }).ok, true);
  });
  return {
    tenants,
    store,
    pass: (ms) => void (offset += ms),
    call: async (name, args = {}, as = CLAUDE) => {
      const a = await rpc(url, "tools/call", { name, arguments: args }, await connect(as));
      assert.equal(a.status, 200);
      const r = a.body["result"] as { isError?: boolean; content: { text: string }[]; structuredContent: Record<string, unknown> };
      assert.notEqual(r.isError, true, r.content[0]?.text ?? "");
      return { text: r.content[0]?.text ?? "", out: r.structuredContent };
    },
  };
}

const offered = (w: { text: string }): boolean => w.text.includes(SORTING_OFFER);
const sorting = (w: { text: string }): boolean => w.text.includes("Last night's sorting is due");
const mark = (r: Rig): Promise<string | undefined> => r.tenants.withTenant(r.store, {}, async (_t, s) => s.counterpart.store.getMeta(SORTING_OFFERED_KEY));

describe("the missing sentence, offered once after a missed night", () => {
  test("the words: the sentence is the setup text's own", () => {
    assert.ok(SETUP_INSTRUCTIONS.includes(SORTING_SENTENCE));
    assert.equal(
      SORTING_OFFER,
      "Last night's sorting didn't run. If you'd like it to happen by itself, add this sentence to your Counterparts instructions in Claude's settings: When wake says last night's memories are due for sorting and I've set that to run by itself, do it before you answer me, unless I need help right away.",
    );
  });

  test("handed to a chat and not run: the next day's first chat has the offer, after the sorting, help first; never again", async () => {
    const r = await rig();
    const first = await r.call("wake");
    assert.ok(sorting(first) && !offered(first), "no night missed yet");
    r.pass(DAY);
    const next = await r.call("wake");
    assert.ok(sorting(next) && offered(next), next.text.slice(-900));
    assert.ok(next.text.indexOf("Last night's sorting is due") < next.text.indexOf(SORTING_OFFER), "the sorting still comes first");
    const line = next.text.slice(next.text.indexOf("an earlier chat was handed"));
    assert.ok(line.includes("is urgent, or they're hurting, or the sorting ran in this chat, or their instructions already have the sentence below, leave the rest of this out"));
    assert.ok(Buffer.byteLength(next.text, "utf8") <= ADAPTER_TUNABLES.TOOL_RESULT_CHARS);
    assert.notEqual(await mark(r), undefined);
    // Missed again and again: once is all.
    for (let i = 0; i < 2; i += 1) {
      r.pass(DAY);
      const later = await r.call("wake");
      assert.ok(sorting(later) && !offered(later));
    }
  });

  test("missed by the day's first chat: a later chat the same day has it", async () => {
    const r = await rig();
    await r.call("wake");
    const soon = await r.call("wake");
    assert.ok(!sorting(soon) && !offered(soon), "the first chat may still be running it");
    r.pass(31 * 60_000);
    assert.ok(offered(await r.call("wake")));
  });

  test("two chats opening at once after a missed night: one has it", async () => {
    const r = await rig();
    await r.call("wake");
    r.pass(DAY);
    const both = await Promise.all([r.call("wake"), r.call("wake")]);
    assert.equal(both.filter(offered).length, 1);
  });

  test("no room left in the wake: it goes out as it was, and the offer isn't used up", async () => {
    const r = await rig();
    await r.tenants.withTenant(r.store, {}, async (_t, s) => {
      const add = (body: string): string => (s as unknown as { withSortingOffer(b: string, i: object): string }).withSortingOffer(body, { sessionId: "s", at: "2026-01-02" });
      const full = "x".repeat(ADAPTER_TUNABLES.TOOL_RESULT_CHARS - 100);
      assert.equal(add(full), full);
      assert.equal(s.counterpart.store.getMeta(SORTING_OFFERED_KEY), undefined);
      assert.ok(add("short").includes(SORTING_OFFER));
    });
  });

  test("last night ran: no offer", async () => {
    const r = await rig();
    const s = String((await r.call("wake")).out["session"]);
    await r.call("dream", { phase: "launch", session: s });
    await r.call("dream", { phase: "writer", session: s });
    const dream = String((await r.call("dream", { phase: "begin", session: s })).out["dream"]);
    await r.call("dream", { phase: "journal", session: s, dream, title: "The cold frame", text: "I dreamed the lid would not close." });
    r.pass(DAY);
    // Something new to sort, so the night is owed again and only the miss is absent.
    await r.tenants.withTenant(r.store, {}, async (_t, srv) => {
      const c = srv.counterpart.store;
      const day = c.livedDay();
      for (const body of ["Wren moved the seedlings indoors.", "The gate latch needs oil.", "Wren likes the blue watering can.", "The compost bin is full.", "Wren planted garlic late."])
        c.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.5, emotional: 0, predictive: 0.5 }, physics: { birthDay: day, lastUsedDay: day } });
    });
    const next = await r.call("wake");
    assert.ok(sorting(next), "a night is owed");
    assert.equal(offered(next), false);
    assert.equal(await mark(r), undefined);
  });

  test("nobody chatted yesterday: no offer", async () => {
    const r = await rig();
    await r.call("wake");
    r.pass(2 * DAY);
    const next = await r.call("wake");
    assert.ok(sorting(next) && !offered(next));
  });

  for (const setting of ["ask", "off"] as const) {
    test(`sorting set to ${setting}: no offer`, async () => {
      const r = await rig(setting);
      await r.call("wake");
      r.pass(DAY);
      assert.equal(offered(await r.call("wake")), false);
      assert.equal(await mark(r), undefined);
    });
  }

  for (const as of [{ host: "chatgpt", client: "openai-mcp" }, { host: "claude-ai", client: "claude-code" }]) {
    test(`a chat from ${as.client}: no offer, and it isn't used up`, async () => {
      const r = await rig();
      await r.call("wake", {}, as);
      r.pass(DAY);
      const next = await r.call("wake", {}, as);
      assert.ok(sorting(next) && !offered(next));
      assert.equal(await mark(r), undefined);
    });
  }
});
