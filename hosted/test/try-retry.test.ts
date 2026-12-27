/**
 * A /try/ model call that loses its connection is made once more (2026-12-27), through the real door (`/demo/turn`) and
 * the real SDK client over a stubbed `fetch`, so the errors are the SDK's own:
 *
 *   - The visitor gets the normal reply, once. Two reservations: the lost try settled whole, the second at its cost.
 *   - Once only, and only for a connection lost before any answer: not a timeout, an HTTP error, or a body cut off.
 *   - The failed call alone, never the turn: a memory saved in an earlier round is saved once.
 *   - The cap, the switch or an erase between the two tries stops the second, and the visitor is told as before.
 *   - The crisis check: retried inside its own clock; when both tries fail, saving is held as before.
 *
 * Hermetic: a temp root per test, removed after; no network; every word is invented.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

import Anthropic from "@anthropic-ai/sdk";

import { DEMO_CALL_TIMEOUT_MS, DEMO_WORDS, solveProof } from "../src/demo.js";
import type { DemoOptions } from "../src/demo.js";
import { eventLine } from "../src/main.js";
import { AnthropicModel, costMicros } from "../src/model.js";
import type { SpendRow } from "../src/spend.js";
import { tempRoot } from "./helpers.js";
import { Browser, rig } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const SITE = "https://counterparts.ai";
const NOW = Date.UTC(2026, 11, 27, 18);
const DAY = "2026-12-27";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("tryretry");
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c();
  tmp.remove();
});

/** What the API does with one request. */
type Step = (init: RequestInit) => Response | Promise<Response>;

const USAGE = { input_tokens: 100, output_tokens: 20 };
const message = (content: unknown[], stop: string): Step => (init) =>
  Response.json({ id: "msg_test", type: "message", role: "assistant", model: (JSON.parse(init.body as string) as { model: string }).model, content, stop_reason: stop, usage: USAGE });
const says = (text: string): Step => message([{ type: "text", text }], "end_turn");
const keeps = (text: string): Step => message([{ type: "tool_use", id: "toolu_test", name: "remember", input: { text, about: "owner" } }], "tool_use");
/** `fetch`'s own failure for a dropped connection: the SDK makes it an `APIConnectionError`. */
const lost: Step = () => {
  throw new TypeError("fetch failed", { cause: Object.assign(new Error("other side closed"), { code: "UND_ERR_SOCKET" }) });
};
/** No answer until the caller's own clock gives up: the SDK's `APIConnectionTimeoutError`. */
const hangs: Step = (init) => new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
const status = (code: number): Step => () => Response.json({ type: "error", error: { type: "api_error", message: "no" } }, { status: code });
/** The answer began, then the connection dropped. */
const cutOff: Step = () => {
  let n = 0;
  return new Response(new ReadableStream({ pull: (c) => (n++ === 0 ? c.enqueue(new TextEncoder().encode('{"id":')) : c.error(new TypeError("terminated"))) }), { headers: { "content-type": "application/json" } });
};

interface Api {
  r: Rig;
  b: Browser;
  /** The next answers, for the reply's calls and for the crisis check's. */
  reply: Step[];
  check: Step[];
  /** Every request sent, with the seconds its clock had (the SDK's own header) and its conversation. */
  sent: { kind: "reply" | "check"; clock: number; messages: string }[];
  lines: string[];
  row: () => SpendRow;
}

async function started(demo: Partial<DemoOptions> = {}, clientTimeoutMs = DEMO_CALL_TIMEOUT_MS): Promise<Api> {
  const reply: Step[] = [];
  const check: Step[] = [];
  const sent: Api["sent"] = [];
  const lines: string[] = [];
  const fetchStub = async (_url: unknown, init: RequestInit = {}): Promise<Response> => {
    const asked = JSON.parse(init.body as string) as { max_tokens: number; messages: unknown[] };
    const kind = asked.max_tokens === 16 ? "check" : "reply";
    sent.push({ kind, clock: Number(new Headers(init.headers).get("x-stainless-timeout") ?? "0"), messages: JSON.stringify(asked.messages) });
    const step = (kind === "check" ? check : reply).shift();
    return (step ?? says(kind === "check" ? "NO" : "Noted."))(init);
  };
  const client = new Anthropic({ apiKey: "sk-test-not-a-key", fetch: fetchStub as never, maxRetries: 0, timeout: clientTimeoutMs });
  const model = new AnthropicModel({ apiKey: "sk-test-not-a-key", client, serverFallback: false });
  const r = await rig(tmp.root, { now: () => NOW, storeClock: () => NOW, onEvent: (name, store, detail) => lines.push(eventLine(name, store, detail)), demo: { model, minSolveMs: 0, safetyModel: null, ...demo } });
  closers.push(r.close);
  const api: Api = { r, b: new Browser(r.origin), reply, check, sent, lines, row: () => r.app.accounts.spend.row("demo", DAY) };
  // A visitor already here, so the turn under test holds no new visitor's reservation.
  assert.equal((await say(api, "Hello there.")).status, 200);
  sent.length = 0;
  return api;
}

async function demo(b: Browser, path: string, body?: Record<string, unknown>): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await b.go(path, body === undefined ? { headers: { origin: SITE } } : { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function say(api: Api, text: string): Promise<{ status: number; body: Record<string, unknown> }> {
  if ([...api.b.jar.keys()].some((k) => k.startsWith("cp_demo|"))) return demo(api.b, "/demo/turn", { text });
  const c = await demo(api.b, "/demo/challenge");
  const token = c.body["token"] as string;
  return demo(api.b, "/demo/turn", { text, proof: { token, nonce: solveProof(token, c.body["bits"] as number) } });
}

const count = (api: Api, name: string): number => api.r.app.accounts.dayCounts.get("demo", DAY, name);
const retryLines = (api: Api): string[] => api.lines.filter((l) => l.includes("demo.retry"));
const failedAsBefore = (t: { status: number; body: Record<string, unknown> }): void => {
  assert.equal(t.status, 500);
  assert.equal(t.body["reply"], DEMO_WORDS.failed);
};

describe("/try/: a reply whose connection was lost", () => {
  test("is asked for once more: the normal reply, once; the lost try booked whole, the second at its cost", async () => {
    const api = await started();
    const before = api.row();
    let first = 0;
    let model = "";
    api.reply.push(
      (init) => {
        first = api.row().reserved;
        return lost(init);
      },
      (init) => {
        // The lost try is settled whole already, and the second has a reservation of its own.
        assert.equal(api.row().spent - before.spent, first);
        assert.equal(api.row().reserved, first);
        model = (JSON.parse(init.body as string) as { model: string }).model;
        return says("Walnut bread sounds lovely.")(init);
      },
    );
    const t = await say(api, "I baked walnut bread.");
    assert.equal(t.status, 200, JSON.stringify(t.body));
    assert.equal(t.body["reply"], "Walnut bread sounds lovely.");
    assert.equal(api.sent.length, 2);
    // The second try has only what was left of the 60 seconds.
    assert.ok(api.sent[0]!.clock === 60 && api.sent[1]!.clock < 60, JSON.stringify(api.sent));
    assert.ok(first > 0);
    const cost = costMicros(model, { input: USAGE.input_tokens, output: USAGE.output_tokens, cacheRead: 0, cacheWrite: 0, calls: 1 });
    assert.deepEqual({ ...api.row() }, { spent: before.spent + first + cost, reserved: 0, calls: before.calls + 2 });
    const chat = JSON.stringify((await demo(api.b, "/demo/state")).body);
    assert.equal(chat.split("I baked walnut bread.").length, 2, "their message is in the chat once");
    assert.equal(chat.split("Walnut bread sounds lovely.").length, 2, "and the reply once");
    assert.deepEqual(retryLines(api), ["[hosted] demo.retry call=reply worked=yes: a /try/ model call lost its connection before any answer and was made once more\n"]);
    assert.equal(count(api, "call-retries"), 1);
    assert.equal(count(api, "turn-errors"), 0);
  });

  test("lost twice: the message as before, and no third try", async () => {
    const api = await started();
    api.reply.push(lost, lost);
    failedAsBefore(await say(api, "I baked walnut bread."));
    assert.equal(api.sent.length, 2);
    assert.equal(api.row().reserved, 0);
    assert.match(retryLines(api).join(), /call=reply worked=no:/);
    assert.equal(count(api, "turn-errors"), 1);
  });

  for (const [what, step] of [
    ["a timeout", hangs],
    ["an HTTP 500", status(500)],
    ["a 429", status(429)],
    ["an answer cut off half-way", cutOff],
  ] as const) {
    test(`${what} is not retried`, async () => {
      const api = await started({}, what === "a timeout" ? 200 : undefined);
      api.reply.push(step);
      failedAsBefore(await say(api, "I baked walnut bread."));
      assert.equal(api.sent.length, 1);
      assert.deepEqual(retryLines(api), []);
      assert.equal(count(api, "turn-timeouts"), what === "a timeout" ? 1 : 0);
    });
  }

  test("lost in the second round, after a save: that call alone again, and the memory is kept once", async () => {
    const api = await started();
    api.reply.push(keeps("They bake walnut bread on Sundays."), lost, says("I'll remember that."));
    const t = await say(api, "I bake walnut bread on Sundays.");
    assert.equal(t.status, 200, JSON.stringify(t.body));
    assert.equal(t.body["reply"], "I'll remember that.");
    assert.equal(api.sent.length, 3);
    // The same call again, the save's answer in it: not the turn from its start.
    assert.equal(api.sent[2]!.messages, api.sent[1]!.messages);
    assert.match(api.sent[2]!.messages, /tool_result/);
    const kept = t.body["kept"] as { text?: string }[];
    assert.equal(kept.filter((k) => JSON.stringify(k).includes("walnut bread")).length, 1, JSON.stringify(kept));
  });

  // Each happens while the first try is out, so it is seen only between the two.
  for (const [what, meanwhile] of [
    ["the cap has no room for another", (api: Api) => {
      const { spend } = api.r.app.accounts;
      const cap = api.r.app.accounts.demoSwitch().capCents * 10_000;
      // Room left: one micro-dollar less than this call's own reservation.
      assert.ok(spend.reserve("demo", DAY, cap - spend.committed("demo", DAY) - (api.row().reserved - 1), cap));
    }],
    ["the demo was switched off", (api: Api) => void api.r.app.accounts.setDemoSwitch({ on: false })],
    ["the chat was erased", (api: Api) => {
      const { accounts } = api.r.app;
      for (const p of accounts.peopleOfKind("demo")) accounts.markDeleting(p.personId);
    }],
  ] as const) {
    test(`${what}: no second call, and the message as before`, async () => {
      const api = await started();
      const calls = api.row().calls;
      api.reply.push((init) => {
        meanwhile(api);
        return lost(init);
      });
      failedAsBefore(await say(api, "I baked walnut bread."));
      assert.equal(api.sent.length, 1);
      assert.equal(api.row().calls, calls + 1);
      assert.deepEqual(retryLines(api), []);
      assert.equal(count(api, "cap-hits"), 0);
    });
  }
});

describe("/try/: a crisis check whose connection was lost", () => {
  const ON = { safetyModel: "claude-haiku-5-5" } as const;
  const checks = (api: Api): number => api.sent.filter((s) => s.kind === "check").length;

  test("is made once more inside its 3 seconds, and a working second one holds nothing", async () => {
    const api = await started(ON);
    api.check.push(lost, says("NO"));
    const t = await say(api, "I baked walnut bread.");
    assert.equal(t.status, 200);
    assert.equal(checks(api), 2);
    assert.ok(api.sent.filter((s) => s.kind === "check")[1]!.clock < 3);
    assert.ok(!t.body["quiet"], JSON.stringify(t.body["quiet"]));
    assert.equal(count(api, "safety-failed"), 0);
    assert.match(retryLines(api).join(), /call=check worked=yes:/);
  });

  test("the reply and the check lost in the same instant: each asked once more, and the visitor sees nothing", async () => {
    const api = await started(ON);
    api.check.push(lost);
    api.reply.push(lost, says("Lovely."));
    const t = await say(api, "I baked walnut bread.");
    assert.equal(t.body["reply"], "Lovely.");
    assert.ok(!t.body["quiet"]);
    assert.equal(api.sent.length, 4);
    assert.equal(count(api, "call-retries"), 2);
  });

  test("lost twice: the turn is answered and saving held, as before", async () => {
    const api = await started(ON);
    api.check.push(lost, lost);
    const t = await say(api, "I baked walnut bread.");
    assert.equal(t.status, 200);
    assert.equal(checks(api), 2);
    assert.ok(t.body["quiet"], "saving is held");
    assert.equal(count(api, "safety-failed"), 1);
    assert.equal(api.lines.filter((l) => l.includes("demo.crisis.failed reason=error")).length, 1);
  });

  test("a second try that hangs ends at the check's own clock; with too little of it left, none is made", async () => {
    const api = await started({ ...ON, safetyTimeoutMs: 1500 });
    api.check.push(lost, hangs);
    const from = performance.now();
    const t = await say(api, "I baked walnut bread.");
    assert.ok(performance.now() - from < 5000, "ended by the clock, not left hanging");
    assert.equal(checks(api), 2);
    assert.ok(t.body["quiet"]);
    await api.r.close();
    closers.pop();
    tmp.remove();
    tmp = tempRoot("tryretry2");

    const short = await started({ ...ON, safetyTimeoutMs: 500 });
    short.check.push(lost);
    assert.ok((await say(short, "I baked walnut bread.")).body["quiet"]);
    assert.equal(checks(short), 1);
  });
});
