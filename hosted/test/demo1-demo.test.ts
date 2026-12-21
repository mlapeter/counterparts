/**
 * DEMO D1 (2026-12-15): the /try/ demo's hosted core, through its real doors (HTTP
 * `/demo/*`) with a scripted model. No network, no key: `ScriptedModel` answers every
 * call, and a test that wants the demo off gives it no model at all.
 *
 *   - Off without a key: the doors say so, nobody is made.
 *   - A visit: a solved puzzle, a first message that keeps a memory, the cookie and CORS,
 *     a second message riding the cookie, a new conversation that opens from the wake with
 *     an empty context, the memory moment counted.
 *   - Demo visitors are in no count: spots, counts, funnel, signups, mail, onboarding.
 *   - Chat text lives in demo/demo.sqlite, never in the control database; erased at once
 *     by "Erase this now" and 14 days after the last message by the sweep (tombstone too).
 *   - The bot guard: no proof, a reused proof, a proof too young, a foreign origin, the honeypot.
 *   - Spend: Sonnet below 80% of the day's cap, Haiku from there, resting at the cap
 *     with one email a day; the switch off; the per-visitor cap.
 *   - Backups on: a demo store gets no key and no place in the sidecar's configuration.
 *   - A day-2 return: the wake carries no night ask.
 *
 * Hermetic: a temp root per test, removed after; a stub spawner; every word is invented.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { openDb } from "../../src/core/store/db.js";
import { createApp } from "../src/app.js";
import type { App, AppOptions } from "../src/app.js";
import { DEMO_CAPS, DEMO_FALLBACK_MODEL, DEMO_FIRST_LINE, DEMO_FIRST_OPENED, DEMO_FRAME, DEMO_OPENED, DEMO_OPENED_AFTER_FIRST, addressBucket, DEMO_PRIMARY_MODEL, DEMO_WORDS, solveProof } from "../src/demo.js";
import type { DemoOptions } from "../src/demo.js";
import { memoryMailer, memoryObjectStore } from "../src/egress.js";
import { funnelCommand } from "../src/funnel.js";
import { EnvKeyWrapper } from "../src/keys.js";
import { AnthropicModel, ScriptedModel, estimateInputTokens, worstCaseMicros } from "../src/model.js";
import { MeteredModel, OverCap } from "../src/spend.js";
import type { ModelRequest } from "../src/model.js";
import { storeBytes } from "../src/limits.js";
import { mailCommand } from "../src/mail.js";
import { signupsCommand } from "../src/signups.js";
import { tenantDir } from "../src/tenants.js";
import { RECOVERY, listen, tempRoot } from "./helpers.js";

const SITE = "https://counterparts.ai";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("demo1");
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

interface Rig {
  app: App;
  base: string;
  model: ScriptedModel;
  clock: { at: number };
  storeClock: { at: number };
  mail: ReturnType<typeof memoryMailer>;
  spawns: { n: number };
}

async function rig(o: { demo?: Partial<DemoOptions>; model?: ScriptedModel | null; app?: Partial<AppOptions> } = {}): Promise<Rig> {
  const clock = { at: Date.UTC(2026, 11, 15, 12) };
  const storeClock = { at: Date.UTC(2026, 11, 15, 12) };
  const model = o.model ?? new ScriptedModel();
  const mail = memoryMailer();
  const spawns = { n: 0 };
  const app = createApp({
    dataRoot: join(tmp.root, "data"),
    publicOrigin: "http://127.0.0.1:1",
    mailer: mail,
    embedder: null,
    spawner: () => {
      spawns.n += 1;
      return { pid: 4242 };
    },
    now: () => clock.at,
    storeClock: () => storeClock.at,
    alerts: { to: "ops@example.test", volume: () => ({ total: 1e12, used: 1 }) },
    demo: { model: o.model === null ? null : model, minSolveMs: 0, safetyModel: null, ...o.demo },
    ...o.app,
  });
  closers.push(() => app.close());
  await app.start();
  const { base, close } = await listen(app.server);
  closers.push(close);
  return { app, base, model, clock, storeClock, mail, spawns };
}

/** A browser on the site: keeps the demo cookie, sends the site's Origin. */
class Visitor {
  cookie: string | null = null;
  private readonly r: Rig;
  private readonly origin: string;
  constructor(r: Rig, origin: string = SITE) {
    this.r = r;
    this.origin = origin;
  }

  async go(path: string, init: { method?: string; body?: Record<string, unknown>; origin?: string | null } = {}): Promise<{ status: number; body: Record<string, unknown>; headers: Headers }> {
    const headers: Record<string, string> = {};
    const origin = init.origin === undefined ? this.origin : init.origin;
    if (origin !== null) headers["origin"] = origin;
    if (this.cookie !== null) headers["cookie"] = this.cookie;
    if (init.body !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(`${this.r.base}${path}`, { method: init.method ?? "GET", headers, ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }), signal: AbortSignal.timeout(20_000) });
    const set = res.headers.get("set-cookie");
    if (set !== null) {
      const m = /^(cp_demo)=([^;]*)/.exec(set);
      if (m !== null) this.cookie = m[2] === "" ? null : `${m[1]!}=${m[2]!}`;
    }
    const text = await res.text();
    return { status: res.status, body: text.length === 0 ? {} : (JSON.parse(text) as Record<string, unknown>), headers: res.headers };
  }

  async proof(): Promise<{ token: string; nonce: string }> {
    const c = await this.go("/demo/challenge");
    const token = c.body["token"] as string;
    return { token, nonce: solveProof(token, c.body["bits"] as number) };
  }

  async say(text: string, withProof = this.cookie === null): Promise<{ status: number; body: Record<string, unknown>; headers: Headers }> {
    return this.go("/demo/turn", { method: "POST", body: { text, ...(withProof ? { proof: await this.proof() } : {}) } });
  }
}

/** The model keeps one memory, then answers. */
const keepThen = (memory: string, reply: string) => [
  () => ({ tool: { name: "remember", input: { text: memory, about: "owner" } } }),
  () => ({ text: reply }),
];

const systemText = (req: ModelRequest): string => req.system.map((s) => s.text).join("\n");

describe("the demo's doors (DEMO D1)", () => {
  test("off without a key: the doors say so, and nobody is made", async () => {
    const r = await rig({ model: null });
    const v = new Visitor(r);
    const state = await v.go("/demo/state");
    assert.equal(state.status, 200);
    assert.equal(state.body["state"], "off");
    const turn = await v.say("hello");
    assert.equal(turn.status, 503);
    assert.equal(turn.body["state"], "off");
    assert.equal(r.app.accounts.peopleOfKind("demo").length, 0);
  });

  test("a visit: proof, a kept memory, the cookie and CORS, a new conversation from memory, in no count, chat text apart", async () => {
    const r = await rig();
    const control = join(tmp.root, "data", "control");
    const funnelNow = (): string => {
      const f = funnelCommand({ accounts: join(control, "accounts.sqlite"), oauth: join(control, "oauth.sqlite") }, { includeOurs: true, now: r.clock.at });
      assert.ok("text" in f, JSON.stringify(f));
      return f.text;
    };
    const signupsNow = (): string => {
      const t = signupsCommand(join(control, "accounts.sqlite"), r.clock.at);
      assert.ok("text" in t, JSON.stringify(t));
      return t.text;
    };
    const funnelBefore = funnelNow();
    const signupsBefore = signupsNow();
    r.model.push(...keepThen("They are visiting their sister Odile in Lyon on Saturday.", "Lyon on Saturday, lovely. When did you last see Odile?"));
    const v = new Visitor(r);

    const first = await v.say("This week I'm off to see my sister Odile in Lyon on Saturday.");
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(first.body["reply"], "Lyon on Saturday, lovely. When did you last see Odile?");
    const kept = first.body["kept"] as { id: string; text: string }[];
    assert.equal(kept.length, 1);
    assert.match(kept[0]!.text, /Odile/);
    // The cookie: HttpOnly, SameSite=Lax, 14 days; the answer readable by the site, with credentials.
    assert.ok(v.cookie !== null);
    assert.equal(first.headers.get("access-control-allow-origin"), SITE);
    assert.equal(first.headers.get("access-control-allow-credentials"), "true");
    // The first call: Sonnet, low effort, the three chat tools, the frame and the wake cached.
    const req0 = r.model.requests[0]!;
    assert.equal(req0.model, DEMO_PRIMARY_MODEL);
    assert.equal(req0.effort, "low");
    // The three chat tools and the first meeting's (TRY7), and the demo's own save-button signal (TRY2, `offer_save`).
    assert.deepEqual(req0.tools.map((t) => t.name).sort(), ["delete_memory", "meet", "recall", "remember"], "no offer_save on their first message");
    assert.ok(req0.system.every((s) => s.cache));

    // A second message rides the cookie: no proof.
    r.model.push(() => ({ text: "Since spring, then. That's a while." }));
    const second = await v.say("Since spring.", false);
    assert.equal(second.status, 200, JSON.stringify(second.body));
    assert.equal((r.model.requests.at(-1)!.messages as unknown[]).length, 3, "the conversation so far, then this message");

    // A new conversation: an empty context, the opener from what it carried in.
    r.model.push((req) => ({ text: /Odile/.test(systemText(req)) ? "Back again. Did Saturday in Lyon happen?" : "Hello." }));
    const fresh = await v.go("/demo/new", { method: "POST", body: {} });
    assert.equal(fresh.status, 200, JSON.stringify(fresh.body));
    assert.equal(fresh.body["opener"], "Back again. Did Saturday in Lyon happen?");
    assert.equal(fresh.body["conversation"], 2);
    const openerReq = r.model.requests.at(-1)!;
    assert.equal(openerReq.messages.length, 1, "nothing of the first conversation is in the context");
    assert.deepEqual(openerReq.tools.map((t) => t.name), ["recall"]);

    r.model.push(() => ({ text: "Glad it went well." }));
    const third = await v.say("It did! We went to the market.", false);
    assert.equal(third.status, 200);
    const thirdReq = r.model.requests.at(-1)!;
    assert.equal(thirdReq.messages.length, 3, "the opener's line, the opener, this message");
    assert.doesNotMatch(JSON.stringify(thirdReq.messages), /Since spring/);

    // The state door shows this conversation and what it kept.
    const state = await v.go("/demo/state");
    assert.equal(state.body["visitor"], true);
    assert.equal((state.body["lines"] as unknown[]).length, 3);
    assert.equal((state.body["kept"] as unknown[]).length, 1);

    // Counts, plan §7: one visitor, three messages, one new conversation, one memory moment.
    const day = "2026-12-15";
    const dc = r.app.accounts.dayCounts;
    assert.equal(dc.get("demo", day, "visitors"), 1);
    assert.equal(dc.get("demo", day, "messages"), 3);
    assert.equal(dc.get("demo", day, "new-conversations"), 1);
    assert.equal(dc.get("demo", day, "moments"), 1);
    assert.ok(dc.get("demo", day, "spent-micros") > 0);
    assert.ok(r.app.accounts.spend.row("demo", day).spent > 0);
    assert.equal(r.app.accounts.spend.row("demo", day).reserved, 0, "every reservation settled");

    // IN NO COUNT: the spots, the counts, the funnel, the sign-ups, the onboarding mail.
    const accounts = r.app.accounts;
    assert.equal(accounts.peopleOfKind("demo").length, 1);
    assert.equal(accounts.spots().people, 0);
    assert.equal(accounts.counts().accounts, 0);
    assert.equal(accounts.counts().used, 0);
    assert.deepEqual(accounts.nudgesDue(), []);
    // The funnel (even with --include-ours) and the sign-ups read exactly as before the visitor came.
    assert.equal(funnelNow(), funnelBefore);
    assert.equal(signupsNow(), signupsBefore);
    // And not backed up: out of liveStoreIds.
    const storeId = accounts.person(accounts.peopleOfKind("demo")[0]!.personId)!.storeId!;
    assert.ok(!accounts.liveStoreIds().includes(storeId));

    // CHAT TEXT APART (D6): in demo/demo.sqlite, never in the control database.
    const demoDb = openDb(join(tmp.root, "data", "demo", "demo.sqlite"));
    const lines = demoDb.all<{ text: string }>("SELECT text FROM lines");
    demoDb.close();
    assert.ok(lines.some((l) => l.text.includes("my sister Odile")));
    for (const f of ["accounts.sqlite", "accounts.sqlite-wal"]) {
      const p = join(control, f);
      if (existsSync(p)) assert.ok(!readFileSync(p).includes(Buffer.from("my sister Odile")), `${f} holds no chat text`);
    }

    // ERASE THIS NOW: the store, the chat text, the person (no tombstone), the cookie.
    const erased = await v.go("/demo/erase", { method: "POST", body: {} });
    assert.equal(erased.status, 200);
    assert.equal(erased.body["erased"], true);
    assert.equal(v.cookie, null);
    assert.equal(existsSync(tenantDir(join(tmp.root, "data", "tenants"), storeId)), false);
    assert.equal(accounts.peopleOfKind("demo").length, 0);
    const after = openDb(join(tmp.root, "data", "demo", "demo.sqlite"));
    assert.equal(after.get<{ n: number }>("SELECT count(*) AS n FROM lines")?.n, 0);
    assert.equal(after.get<{ n: number }>("SELECT count(*) AS n FROM visitors")?.n, 0);
    after.close();
  });

  test("the sweep: a visitor 14 days after their last message is erased, and one still inside is not", async () => {
    const r = await rig();
    const a = new Visitor(r);
    r.model.push(() => ({ text: "Hi." }));
    assert.equal((await a.say("hello")).status, 200);
    r.clock.at += 10 * 24 * 60 * 60 * 1000;
    const b = new Visitor(r);
    r.model.push(() => ({ text: "Hi." }));
    assert.equal((await b.say("hello")).status, 200);
    r.clock.at += 4 * 24 * 60 * 60 * 1000 + 1;
    assert.equal(await r.app.demo!.sweep(), 1);
    assert.equal(r.app.accounts.peopleOfKind("demo").length, 1);
    assert.equal((await a.go("/demo/state")).body["visitor"], false);
    assert.equal((await b.go("/demo/state")).body["visitor"], true);
  });

  test("the bot guard: no proof, a reused one, one too young, a foreign origin, the honeypot", async () => {
    const r = await rig({ demo: { minSolveMs: 1000 } });
    const v = new Visitor(r);
    const none = await v.go("/demo/turn", { method: "POST", body: { text: "hi" } });
    assert.equal(none.status, 403);
    assert.equal(none.body["reply"], DEMO_WORDS.proof);
    // Too young: solved at once, used before a second has passed.
    const young = await v.proof();
    assert.equal((await v.go("/demo/turn", { method: "POST", body: { text: "hi", proof: young } })).status, 403);
    // A wrong answer.
    const c = await v.go("/demo/challenge");
    r.clock.at += 2000;
    assert.equal((await v.go("/demo/turn", { method: "POST", body: { text: "hi", proof: { token: c.body["token"], nonce: "not-it" } } })).status, 403);
    // A foreign origin, and none at all, are refused before anything else.
    const proof = await v.proof();
    r.clock.at += 2000;
    assert.equal((await v.go("/demo/turn", { method: "POST", body: { text: "hi", proof }, origin: "https://evil.example" })).status, 403);
    assert.equal((await v.go("/demo/turn", { method: "POST", body: { text: "hi", proof }, origin: null })).status, 403);
    // The honeypot.
    assert.equal((await v.go("/demo/turn", { method: "POST", body: { text: "hi", proof, website: "http://spam.example" } })).status, 400);
    assert.equal(r.app.accounts.peopleOfKind("demo").length, 0);
    // The right one works, once.
    r.model.push(() => ({ text: "Hello!" }));
    assert.equal((await v.go("/demo/turn", { method: "POST", body: { text: "hi", proof } })).status, 200);
    const other = new Visitor(r);
    assert.equal((await other.go("/demo/turn", { method: "POST", body: { text: "hi", proof } })).status, 403, "a proof is used once");
    // The preflight: the site's origin gets credentials; another gets nothing.
    const pre = await fetch(`${r.base}/demo/turn`, { method: "OPTIONS", headers: { origin: SITE, "access-control-request-method": "POST" } });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get("access-control-allow-origin"), SITE);
    assert.equal(pre.headers.get("access-control-allow-credentials"), "true");
    const evil = await fetch(`${r.base}/demo/turn`, { method: "OPTIONS", headers: { origin: "https://evil.example", "access-control-request-method": "POST" } });
    assert.equal(evil.headers.get("access-control-allow-origin"), null);
  });

  test("spend: Sonnet below 80% of the day's cap, Haiku from there, resting at the cap with one email a day; the switch off", async () => {
    const r = await rig();
    const accounts = r.app.accounts;
    accounts.setDemoSwitch({ capCents: 100 }); // $1: 1,000,000 micro-dollars
    const day = "2026-12-15";
    const spendTo = (micros: number): void => {
      const now = accounts.spend.committed("demo", day);
      accounts.spend.settle("demo", day, 0, micros - now, true);
    };
    const v = new Visitor(r);
    r.model.push(() => ({ text: "One." }));
    assert.equal((await v.say("one")).status, 200);
    assert.equal(r.model.requests.at(-1)!.model, DEMO_PRIMARY_MODEL);
    spendTo(800_000);
    r.model.push(() => ({ text: "Two." }));
    assert.equal((await v.say("two", false)).status, 200);
    assert.equal(r.model.requests.at(-1)!.model, DEMO_FALLBACK_MODEL);
    // A call whose worst case passes the cap is never sent: the turn rests.
    spendTo(999_000);
    const before = r.model.requests.length;
    const resting = await v.say("three", false);
    assert.equal(resting.status, 503);
    assert.equal(resting.body["state"], "resting");
    assert.equal(r.model.requests.length, before, "nothing was sent");
    spendTo(1_000_000);
    assert.equal((await v.go("/demo/state")).body["state"], "resting");
    assert.equal((await v.say("four", false)).status, 503);
    await new Promise((res) => setTimeout(res, 20));
    const capMails = r.mail.sent.filter((m) => /demo reached/.test(m.subject));
    assert.equal(capMails.length, 1, "one email a day");
    assert.equal(capMails[0]!.to, "ops@example.test");
    // The next UTC day starts fresh.
    r.clock.at += 24 * 60 * 60 * 1000;
    r.model.push(() => ({ text: "New day." }));
    assert.equal((await v.say("five", false)).status, 200);
    // The switch: off at the next request.
    accounts.setDemoSwitch({ on: false });
    const off = await v.say("six", false);
    assert.equal(off.status, 503);
    assert.equal(off.body["state"], "off");
  });

  test("caps: a visitor's messages a day, a message's length", async () => {
    const r = await rig({ demo: { caps: { messagesPerDay: 2 } } });
    const v = new Visitor(r);
    r.model.push(() => ({ text: "a" }), () => ({ text: "b" }));
    assert.equal((await v.say("one")).status, 200);
    assert.equal((await v.say("two", false)).status, 200);
    const third = await v.say("three", false);
    assert.equal(third.status, 429);
    assert.equal(third.body["reply"], DEMO_WORDS.limitVisitor);
    const long = await v.say("x".repeat(601), false);
    assert.equal(long.status, 400);
    r.clock.at += 24 * 60 * 60 * 1000;
    r.model.push(() => ({ text: "c" }));
    assert.equal((await v.say("next day", false)).status, 200);
  });

  test("the crisis check: RISK returns the help lines with the reply; it is metered; one turn at a time", async () => {
    // A model that answers the check (one word, 16 tokens, no tools) apart from the turn, slowly enough to overlap.
    const asked: ModelRequest[] = [];
    const model = {
      name: "check-aware",
      async create(req: ModelRequest) {
        asked.push(req);
        await new Promise((res) => setTimeout(res, 60));
        const check = req.maxTokens === 16 && req.tools.length === 0;
        return {
          content: [{ type: "text", text: check ? "RISK" : "I'm here. Are you safe right now?", citations: null }] as never,
          stopReason: "end_turn",
          usage: { input: 50, output: 2, cacheRead: 0, cacheWrite: 0, calls: 1 },
        };
      },
    };
    const r = await rig({ model: model as unknown as ScriptedModel, demo: { safetyModel: "claude-haiku-5-5" } });
    const v = new Visitor(r);
    const a = await v.say("I don't want to be here anymore.");
    assert.equal(a.status, 200, JSON.stringify(a.body));
    assert.ok(a.body["help"] !== null && typeof a.body["help"] === "object");
    assert.match(JSON.stringify(a.body["help"]), /988/);
    const check = asked.find((q) => q.maxTokens === 16)!;
    assert.equal(check.model, "claude-haiku-5-5");
    assert.equal(check.thinking, "disabled");
    assert.equal(r.app.accounts.dayCounts.get("demo", "2026-12-15", "safety-risk"), 1);
    assert.equal(r.app.accounts.spend.row("demo", "2026-12-15").calls, 2, "the check is in the ledger too");
    // One turn at a time for one visitor: a second while the first is out is refused as busy.
    const [c, d] = await Promise.all([v.say("one", false), v.say("two", false)]);
    assert.deepEqual([c.status, d.status].sort(), [200, 429]);
  });

  test("a refusal gets a fixed line; a tool call past six is told no and the model answers", async () => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(() => ({ stopReason: "refusal" }));
    const refused = await v.say("something it won't do");
    assert.equal(refused.status, 200);
    assert.equal(refused.body["reply"], DEMO_WORDS.refusal);
    const recall = () => ({ tool: { name: "recall", input: { question: "anything", mode: "facts" } } });
    // Seven: six answered (TRY3), the seventh told no.
    r.model.push(recall, recall, recall, recall, recall, recall, recall, () => ({ text: "Done looking." }));
    const looked = await v.say("look it all up", false);
    assert.equal(looked.status, 200);
    assert.equal(looked.body["reply"], "Done looking.");
    const lastResults = JSON.stringify(r.model.requests.at(-1)!.messages.at(-1));
    assert.match(lastResults, /No more tool calls this turn/);
  });

  test("a day-2 return: the new conversation's wake carries no night ask", async () => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(...keepThen("They are learning to make bread.", "Bread! What kind?"));
    assert.equal((await v.say("I'm learning to bake bread.")).status, 200);
    const day = 24 * 60 * 60 * 1000;
    r.clock.at += day;
    r.storeClock.at += day;
    r.model.push(() => ({ text: "How's the bread going?" }));
    const fresh = await v.go("/demo/new", { method: "POST", body: {} });
    assert.equal(fresh.status, 200, JSON.stringify(fresh.body));
    const sys = systemText(r.model.requests.at(-1)!);
    assert.match(sys, /bread/);
    assert.doesNotMatch(sys, /\bdream\b|tonight's night|run the night/i);
    r.model.push(() => ({ text: "Nice." }));
    assert.equal((await v.say("Sourdough!", false)).status, 200);
    assert.equal(r.app.accounts.dayCounts.get("demo", "2026-12-16", "returns"), 1);
  });

  test("backups on: a demo store gets no key and no place in the sidecar's configuration", async () => {
    const objects = memoryObjectStore();
    const r = await rig({
      app: {
        backup: {
          wrapper: new EnvKeyWrapper(new Map([["v1", randomBytes(32)]]), "v1"),
          sealer: RECOVERY.sealer,
          objects,
          bucket: "bkt",
          endpoint: "https://acct.r2.cloudflarestorage.com",
          sidecar: { reload: () => undefined, stop: async () => undefined },
        },
      },
    });
    const v = new Visitor(r);
    r.model.push(...keepThen("They keep bees.", "Bees! How many hives?"));
    assert.equal((await v.say("I keep bees.")).status, 200);
    const accounts = r.app.accounts;
    const storeId = accounts.person(accounts.peopleOfKind("demo")[0]!.personId)!.storeId!;
    await new Promise((res) => setTimeout(res, 50));
    assert.equal(r.app.keys!.wrapped(storeId), null, "no key");
    assert.equal(r.app.backups!.inConfig(storeId), false);
    // A new demo store is well inside its limit.
    assert.ok(storeBytes(tenantDir(join(tmp.root, "data", "tenants"), storeId)) < DEMO_CAPS.quotaBytes / 2);
    assert.ok(![...objects.objects.keys()].some((k) => k.includes(storeId)), "nothing of it in the bucket");
    // And its erase touches no bucket.
    const erased = await v.go("/demo/erase", { method: "POST", body: {} });
    assert.equal(erased.body["erased"], true);
    assert.ok(![...objects.objects.keys()].some((k) => k.includes(storeId)), "no tombstone object either");
  });
});

describe("the demo over time and at its edges (DEMO D1)", () => {
  test("a conversation past the engine's session life: a remember 5 hours later and a day later still lands; the cookie slides", async () => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(...keepThen("They are repainting the kitchen yellow.", "Yellow! Bold."));
    const first = await v.say("I'm repainting the kitchen yellow.");
    assert.equal(first.status, 200);
    assert.match(first.headers.get("set-cookie") ?? "", /Max-Age=1209600/);
    for (const later of [5 * 60 * 60 * 1000, 24 * 60 * 60 * 1000]) {
      r.clock.at += later;
      r.storeClock.at += later;
      const before = (await v.go("/demo/state")).body["kept"] as unknown[];
      r.model.push(...keepThen(`They finished a coat, ${String(later)}.`, "Nice."));
      const turn = await v.say("Finished a coat.", false);
      assert.equal(turn.status, 200, JSON.stringify(turn.body));
      assert.equal((turn.body["kept"] as unknown[]).length, before.length + 1, "the remember landed in a live session");
      // The cookie's 14 days start again at each message.
      assert.match(turn.headers.get("set-cookie") ?? "", /cp_demo=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=1209600/);
    }
    // Workers: how many a visit starts (the plan's Railway-load risk); printed for the report, bounded here.
    process.stdout.write(`[demo1] worker spawns over one visitor's 3 turns: ${String(r.spawns.n)}\n`);
    assert.ok(r.spawns.n <= 3);
  });

  test("the store's size limit: a remember past it is refused, and the model is told so", async () => {
    const small = await rig({ demo: { caps: { quotaBytes: 1 } } });
    const v = new Visitor(small);
    small.model.push(...keepThen("They grow tomatoes.", "Tomatoes!"));
    const full = await v.say("I grow tomatoes.");
    assert.equal(full.status, 200);
    assert.equal((full.body["kept"] as unknown[]).length, 0, "nothing kept past the limit");
    assert.match(JSON.stringify(small.model.requests.at(-1)!.messages.at(-1)), /This demo memory is full/);
  });

  test("twelve remembers in a day stay under the demo store's limit", async () => {
    const r = await rig();
    const v = new Visitor(r);
    for (let i = 0; i < 12; i++) {
      r.model.push(...keepThen(`Fact number ${String(i)} about their week: ${"a long detail ".repeat(20)}`, "Noted."));
      assert.equal((await v.say(`Here is thing ${String(i)}.`, i === 0)).status, 200);
    }
    const storeId = r.app.accounts.person(r.app.accounts.peopleOfKind("demo")[0]!.personId)!.storeId!;
    const bytes = storeBytes(tenantDir(join(tmp.root, "data", "tenants"), storeId));
    process.stdout.write(`[demo1] a demo store after 12 remembers: ${String(bytes)} bytes\n`);
    assert.ok(bytes < DEMO_CAPS.quotaBytes / 2);
  });

  test("per address: three new visitors a day; in all: the day's new-visitor cap", async () => {
    const r = await rig({ demo: { caps: { newVisitorsPerDay: 4, newVisitorsPerIp: 3 } } });
    for (let i = 0; i < 3; i++) {
      r.model.push(() => ({ text: "Hi." }));
      assert.equal((await new Visitor(r).say("hello")).status, 200);
    }
    const fourth = await new Visitor(r).say("hello");
    assert.equal(fourth.status, 429);
    assert.equal(fourth.body["reply"], DEMO_WORDS.limitAddress);
  });

  test("in all: the day's new-visitor cap, which an erase doesn't free", async () => {
    const r = await rig({ demo: { caps: { newVisitorsPerDay: 1, newVisitorsPerIp: 10 } } });
    const a = new Visitor(r);
    r.model.push(() => ({ text: "Hi." }));
    assert.equal((await a.say("hello")).status, 200);
    assert.equal((await a.go("/demo/erase", { method: "POST", body: {} })).body["erased"], true);
    const b = await new Visitor(r).say("hello");
    assert.equal(b.status, 429);
    assert.equal(b.body["reply"], DEMO_WORDS.full);
  });

  test("no spots alert, and the mail command reads the same, however many visitors come", async () => {
    const r = await rig();
    const accounts = r.app.accounts;
    accounts.setSpots(1);
    const control = join(tmp.root, "data", "control");
    const mailNow = (): string => {
      const m = mailCommand({ accounts: join(control, "accounts.sqlite"), oauth: join(control, "oauth.sqlite") }, { includeOurs: true, now: r.clock.at });
      assert.ok("text" in m, JSON.stringify(m));
      return m.text;
    };
    const mailBefore = mailNow();
    for (let i = 0; i < 2; i++) {
      r.model.push(() => ({ text: "Hi." }));
      assert.equal((await new Visitor(r).say("hello")).status, 200);
    }
    await r.app.checkAlerts();
    assert.equal(r.mail.sent.filter((m) => /spot/i.test(m.subject)).length, 0, "no spots alert");
    assert.equal(accounts.spots().people, 0);
    assert.equal(mailNow(), mailBefore);
  });
});

/**
 * A model whose calls wait while the test holds it (`hold()` returns the release, and a promise that a call is waiting),
 * then answer by `then`; no network.
 */
function gatedModel(then: (req: ModelRequest, n: number) => Promise<{ text?: string; tool?: { name: string; input: Record<string, unknown> } }>): {
  model: ScriptedModel;
  hold: () => { waiting: Promise<void>; release: () => void };
  calls: ModelRequest[];
} {
  let gate: Promise<void> = Promise.resolve();
  let onWait: () => void = () => undefined;
  const calls: ModelRequest[] = [];
  const model = {
    name: "gated",
    async create(req: ModelRequest) {
      calls.push(req);
      const n = calls.length;
      onWait();
      await gate;
      const out = await then(req, n);
      const content: unknown[] = [];
      if (out.text !== undefined) content.push({ type: "text", text: out.text, citations: null });
      if (out.tool !== undefined) content.push({ type: "tool_use", id: `toolu_g_${String(n)}`, name: out.tool.name, input: out.tool.input });
      return { content: content as never, stopReason: out.tool !== undefined ? "tool_use" : "end_turn", usage: { input: 100, output: 20, cacheRead: 0, cacheWrite: 0, calls: 1 } };
    },
  };
  const hold = (): { waiting: Promise<void>; release: () => void } => {
    let release: () => void = () => undefined;
    gate = new Promise<void>((res) => {
      release = res;
    });
    const waiting = new Promise<void>((res) => {
      onWait = res;
    });
    return { waiting, release };
  };
  return { model: model as unknown as ScriptedModel, hold, calls };
}

const backupOpts = (objects: ReturnType<typeof memoryObjectStore>): Partial<AppOptions> => ({
  backup: {
    wrapper: new EnvKeyWrapper(new Map([["v1", randomBytes(32)]]), "v1"),
    sealer: RECOVERY.sealer,
    objects,
    bucket: "bkt",
    endpoint: "https://acct.r2.cloudflarestorage.com",
    sidecar: { reload: () => undefined, stop: async () => undefined },
  },
});

describe("the #1002 review's fix round (DEMO D1)", () => {
  test("erase mid-turn: refused while it answers (the sweep waits too), the turn ends cleanly, then the erase leaves nothing and makes nothing", async () => {
    const objects = memoryObjectStore();
    const g = gatedModel(async (req) => (typeof req.messages.at(-1)?.content === "string" && /cello/.test(req.messages.at(-1)!.content as string) ? { tool: { name: "remember", input: { text: "They play the cello in a community orchestra on Thursday evenings.", about: "owner" } } } : { text: "Lovely." }));
    const r = await rig({ model: g.model, app: backupOpts(objects) });
    const v = new Visitor(r);
    assert.equal((await v.say("Hello there.")).status, 200);
    const personId = r.app.accounts.peopleOfKind("demo")[0]!.personId;
    const storeId = r.app.accounts.person(personId)!.storeId!;
    // A second turn, held mid-way.
    const held = g.hold();
    const turn = v.say("I play the cello.", false);
    await held.waiting;
    const refused = await v.go("/demo/erase", { method: "POST", body: {} });
    assert.equal(refused.status, 409);
    assert.equal(refused.body["reply"], DEMO_WORDS.busy);
    assert.ok(v.cookie !== null, "the cookie stays when the erase is refused");
    // The sweep, 15 days on, leaves a visitor that is still answering.
    r.clock.at += 15 * 24 * 60 * 60 * 1000;
    assert.equal(await r.app.demo!.sweep(), 0);
    r.clock.at -= 15 * 24 * 60 * 60 * 1000;
    held.release();
    const done = await turn;
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body["reply"], "Lovely.");
    assert.equal((done.body["kept"] as unknown[]).length, 1);
    // Now the erase: nothing left behind, nothing made.
    const erased = await v.go("/demo/erase", { method: "POST", body: {} });
    assert.equal(erased.body["erased"], true);
    assert.equal(existsSync(tenantDir(join(tmp.root, "data", "tenants"), storeId)), false);
    assert.equal(r.app.accounts.peopleOfKind("demo").length, 0);
    assert.equal(r.app.keys!.wrapped(storeId), null);
    assert.ok(![...objects.objects.keys()].some((k) => k.includes(storeId)));
    const db = openDb(join(tmp.root, "data", "demo", "demo.sqlite"));
    for (const t of ["visitors", "lines", "kept"]) assert.equal(db.get<{ n: number }>(`SELECT count(*) AS n FROM ${t}`)?.n, 0, t);
    db.close();
  });

  test("a store erased behind a turn's back: the turn ends 'gone', and no call makes the store again", async () => {
    const objects = memoryObjectStore();
    let erase: (() => Promise<void>) | null = null;
    const g = gatedModel(async (_req, n) => {
      if (n === 1) {
        await erase!();
        return { tool: { name: "remember", input: { text: "They collect stamps from small island nations, mostly from the 1950s.", about: "owner" } } };
      }
      return { text: "Stamps!" };
    });
    const r = await rig({ model: g.model, app: backupOpts(objects) });
    const v = new Visitor(r);
    let storeId = "";
    erase = async (): Promise<void> => {
      const personId = r.app.accounts.peopleOfKind("demo")[0]!.personId;
      storeId = r.app.accounts.person(personId)!.storeId!;
      await r.app.deleteAccount(personId);
      r.app.accounts.forgetDemo(personId);
    };
    const turn = await v.say("I collect stamps.");
    assert.equal(turn.status, 410, JSON.stringify(turn.body));
    assert.equal(turn.body["reply"], DEMO_WORDS.gone);
    assert.equal(existsSync(tenantDir(join(tmp.root, "data", "tenants"), storeId)), false, "the store was not made again");
    assert.equal(r.app.keys!.wrapped(storeId), null);
    assert.equal(r.app.accounts.peopleOfKind("demo").length, 0);
    await r.app.demo!.sweep();
    const db = openDb(join(tmp.root, "data", "demo", "demo.sqlite"));
    for (const t of ["visitors", "lines", "kept"]) assert.equal(db.get<{ n: number }>(`SELECT count(*) AS n FROM ${t}`)?.n, 0, t);
    db.close();
  });

  test("fourteen days is real: a visitor who comes back every 13 days keeps no line older than 14 days", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const day = 24 * 60 * 60 * 1000;
    for (const [i, word] of ["first", "second", "third"].entries()) {
      if (i > 0) {
        r.clock.at += 13 * day;
        r.storeClock.at += 13 * day;
      }
      r.model.push(() => ({ text: "Hi." }));
      assert.equal((await v.say(`the ${word} visit`, i === 0)).status, 200);
      await r.app.demo!.sweep();
    }
    const db = openDb(join(tmp.root, "data", "demo", "demo.sqlite"));
    const texts = db.all<{ text: string }>("SELECT text FROM lines WHERE role = 'user'").map((l) => l.text);
    db.close();
    assert.deepEqual(texts.sort(), ["the second visit", "the third visit"]);
    assert.equal(r.app.accounts.peopleOfKind("demo").length, 1, "the visitor and their store stay");
  });

  test("the cap is honest: concurrent reservations never pass it, and a call that throws after billing counts in full", async () => {
    const r = await rig();
    const accounts = r.app.accounts;
    const day = "2026-12-15";
    let calls = 0;
    const slow = { name: "slow", async create() {
      calls += 1;
      await new Promise((res) => setTimeout(res, 30));
      return { content: [{ type: "text", text: "ok", citations: null }] as never, stopReason: "end_turn", usage: { input: 10, output: 1, cacheRead: 0, cacheWrite: 0, calls: 1 } };
    } };
    const req: ModelRequest = { model: "claude-haiku-5-5", effort: "low", system: [{ text: "x", cache: false }], tools: [], messages: [{ role: "user", content: "y" }], maxTokens: 1000 };
    const held = worstCaseMicros("claude-haiku-5-5", estimateInputTokens(req), 1000);
    const metered = new MeteredModel({ inner: slow, ledger: accounts.spend, pot: "t", period: () => day, capMicros: () => held * 2 + 1 });
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => metered.create(req)));
    assert.equal(results.filter((x) => x.status === "fulfilled").length, 2);
    assert.ok(results.filter((x) => x.status === "rejected").every((x) => (x as PromiseRejectedResult).reason instanceof OverCap));
    assert.equal(calls, 2, "a refused reservation sends nothing");
    assert.ok(accounts.spend.committed("t", day) <= held * 2 + 1);
    // A call that throws (a timeout, a dropped connection) is spent at its whole reservation.
    const failing = new MeteredModel({ inner: { name: "boom", create: () => Promise.reject(new Error("socket hang up")) }, ledger: accounts.spend, pot: "u", period: () => day, capMicros: () => 1e9 });
    await assert.rejects(failing.create(req));
    assert.deepEqual({ ...accounts.spend.row("u", day) }, { spent: held, reserved: 0, calls: 1 });
  });

  test("at the cap no new visitor or store is made; the off switch stops a turn between its rounds", async () => {
    const r = await rig();
    const accounts = r.app.accounts;
    accounts.setDemoSwitch({ capCents: 100 });
    accounts.spend.settle("demo", "2026-12-15", 0, 999_990, true);
    const resting = await new Visitor(r).say("hello");
    assert.equal(resting.status, 503);
    assert.equal(accounts.peopleOfKind("demo").length, 0, "no store at the cap");
    // A new day; the switch turned off by the first round's tool call.
    r.clock.at += 24 * 60 * 60 * 1000;
    r.model.push(() => {
      accounts.setDemoSwitch({ on: false });
      return { tool: { name: "recall", input: { question: "anything", mode: "facts" } } };
    });
    const before = r.model.requests.length;
    const off = await new Visitor(r).say("hello");
    assert.equal(off.status, 503);
    assert.equal(off.body["state"], "off");
    assert.equal(r.model.requests.length, before + 1, "no second round was sent");
  });

  test("new visitors wait while the volume is nearly full", async () => {
    const r = await rig({ demo: { freeBytes: () => 500 * 1024 * 1024 } });
    const full = await new Visitor(r).say("hello");
    assert.equal(full.status, 429);
    assert.equal(full.body["reply"], DEMO_WORDS.full);
    assert.equal(r.app.accounts.peopleOfKind("demo").length, 0);
  });

  test("the proof: a token of three parts, and the same body with its MAC spelled again, are refused", async () => {
    const r = await rig();
    const v = new Visitor(r);
    const { token, nonce } = await v.proof();
    assert.equal((await v.go("/demo/turn", { method: "POST", body: { text: "hi", proof: { token: `${token}.x`, nonce } } })).status, 403);
    r.model.push(() => ({ text: "Hi." }));
    assert.equal((await v.go("/demo/turn", { method: "POST", body: { text: "hi", proof: { token, nonce } } })).status, 200);
    const [body, mac] = token.split(".");
    const again = new Visitor(r);
    assert.equal((await again.go("/demo/turn", { method: "POST", body: { text: "hi", proof: { token: `${body!}.${mac!}=`, nonce } } })).status, 403);
  });

  test("per-address caps count an IPv6 address by its /64", () => {
    assert.equal(addressBucket("2001:db8:1:2:aaaa:bbbb:cccc:dddd"), addressBucket("2001:0db8:0001:0002::1"));
    assert.notEqual(addressBucket("2001:db8:1:2::1"), addressBucket("2001:db8:1:3::1"));
    assert.equal(addressBucket("::ffff:203.0.113.9"), "203.0.113.9");
    assert.equal(addressBucket("203.0.113.9"), "203.0.113.9");
  });

  test("the demo's model never asks for the server-side fallback: a refusal gets the demo's own line", async () => {
    const used: string[] = [];
    const answer = { content: [{ type: "text", text: "hi" }], stop_reason: "end_turn", model: "claude-sonnet-5-5", usage: { input_tokens: 1, output_tokens: 1 } };
    const client = { messages: { create: async () => (used.push("messages"), answer) }, beta: { messages: { create: async () => (used.push("beta"), answer) } } };
    const req: ModelRequest = { model: "claude-sonnet-5-5", effort: "low", system: [{ text: "x", cache: false }], tools: [], messages: [{ role: "user", content: "y" }], maxTokens: 100 };
    await new AnthropicModel({ apiKey: "unused", client: client as never, serverFallback: false }).create(req);
    await new AnthropicModel({ apiKey: "unused", client: client as never }).create(req);
    assert.deepEqual(used, ["messages", "beta"]);
  });

  test("a demo cookie opens nothing else: /mcp, /account and OAuth's authorize refuse it", async () => {
    const r = await rig();
    const v = new Visitor(r);
    r.model.push(() => ({ text: "Hi." }));
    assert.equal((await v.say("hello")).status, 200);
    const headers = { cookie: v.cookie! };
    const mcp = await fetch(`${r.base}/mcp`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
    assert.equal(mcp.status, 401);
    const account = await fetch(`${r.base}/account`, { headers, redirect: "manual" });
    assert.notEqual(account.status, 200);
    assert.match(account.headers.get("location") ?? "", /login/);
    const authorize = await fetch(`${r.base}/oauth/authorize?client_id=nobody&response_type=code&redirect_uri=https%3A%2F%2Fexample.test%2Fcb&code_challenge=abc&code_challenge_method=S256`, { headers, redirect: "manual" });
    assert.notEqual(authorize.status, 200);
    assert.doesNotMatch(await authorize.text(), /Allow/);
  });
});

describe("the fixed first line (TRY-FIRST)", () => {
  test("firstLine for a visitor with no cookie; the first conversation's prompt and state carry it; a new conversation's don't", async () => {
    const r = await rig({ demo: { firstLineSince: 0 } });
    const v = new Visitor(r);

    // No cookie, no visitor row: the page still gets the line, with no model call.
    const before = await v.go("/demo/state");
    assert.equal(before.status, 200);
    assert.equal(before.body["visitor"], false);
    assert.equal(before.body["firstLine"], DEMO_FIRST_LINE);
    assert.equal(r.model.requests.length, 0, "the first line costs no model call");

    // The first message answers it: the prompt says it opened with the line; the history is only their message.
    r.model.push(() => ({ text: "A new bike, nice. Where's the first ride?" }));
    const first = await v.say("I bought a blue bike on Tuesday.");
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const req1 = r.model.requests[0]!;
    assert.ok(systemText(req1).includes(DEMO_FIRST_OPENED), "the first turn's prompt carries the first line");
    assert.ok(systemText(req1).includes(DEMO_FIRST_LINE));
    assert.ok(req1.system.every((s) => s.cache));
    assert.equal(req1.messages.length, 1, "nothing invented in the history: their message is the first turn");

    // Reload: the conversation reads as it opened, the line first as the counterpart's; never written to the lines.
    const state1 = await v.go("/demo/state");
    assert.equal(state1.body["firstLine"], DEMO_FIRST_LINE);
    assert.equal(state1.body["conversation"], 1);
    assert.deepEqual((state1.body["lines"] as { role: string; text: string }[]).map((l) => [l.role, l.text]), [
      ["assistant", DEMO_FIRST_LINE],
      ["user", "I bought a blue bike on Tuesday."],
      ["assistant", "A new bike, nice. Where's the first ride?"],
    ]);
    const db = openDb(join(tmp.root, "data", "demo", "demo.sqlite"));
    assert.equal(db.get<{ n: number }>("SELECT count(*) AS n FROM lines WHERE text = ?", DEMO_FIRST_LINE)?.n, 0, "the first line is never stored");
    db.close();

    // A second message in the first conversation: still told, and its history is the real lines only.
    r.model.push(() => ({ text: "The river path sounds good." }));
    await v.say("Along the river.", false);
    const req2 = r.model.requests.at(-1)!;
    assert.ok(systemText(req2).includes(DEMO_FIRST_OPENED));
    assert.equal(req2.messages.length, 3);

    // A new conversation: the model's own opener, and no first line in its prompt or its state.
    r.model.push(() => ({ text: "Back again. Did the river ride happen?" }));
    const fresh = await v.go("/demo/new", { method: "POST", body: {} });
    assert.equal(fresh.status, 200, JSON.stringify(fresh.body));
    assert.ok(!systemText(r.model.requests.at(-1)!).includes(DEMO_FIRST_LINE), "the opener's prompt doesn't carry it");
    r.model.push(() => ({ text: "Lovely." }));
    await v.say("It did.", false);
    assert.ok(!systemText(r.model.requests.at(-1)!).includes(DEMO_FIRST_LINE), "a later conversation's turn doesn't carry it");
    const state2 = await v.go("/demo/state");
    assert.equal(state2.body["conversation"], 2);
    assert.equal(state2.body["firstLine"], DEMO_FIRST_LINE, "the field is there for everyone");
    const lines2 = state2.body["lines"] as { role: string; text: string }[];
    assert.equal(lines2[0]!.text, "Back again. Did the river ride happen?");
    assert.ok(!lines2.some((l) => l.text === DEMO_FIRST_LINE));
  });

  test("a visitor whose first conversation began before the first line (DEMO_FIRST_LINE_SINCE): no line in its state or prompt", async () => {
    const r = await rig({ demo: { firstLineSince: Date.UTC(2026, 11, 15, 13) } });
    const v = new Visitor(r);
    r.model.push(() => ({ text: "Hello there." }));
    assert.equal((await v.say("Hi, I was here already.")).status, 200);
    assert.ok(!systemText(r.model.requests.at(-1)!).includes(DEMO_FIRST_LINE));
    r.clock.at = Date.UTC(2026, 11, 15, 14);
    r.model.push(() => ({ text: "Still here." }));
    await v.say("Still talking.", false);
    assert.ok(!systemText(r.model.requests.at(-1)!).includes(DEMO_FIRST_LINE), "the visitor's start decides, not the turn's time");
    const state = await v.go("/demo/state");
    assert.equal(state.body["firstLine"], DEMO_FIRST_LINE);
    assert.equal((state.body["lines"] as { text: string }[])[0]!.text, "Hi, I was here already.");
  });

  test("the gate both ways: the crisis check's line before, and a later conversation's opener ask", async () => {
    for (const since of [0, Number.POSITIVE_INFINITY]) {
      const gated = since === 0;
      const asked: ModelRequest[] = [];
      const model = {
        name: "check-aware",
        async create(req: ModelRequest) {
          asked.push(req);
          const check = req.maxTokens === 16 && req.tools.length === 0;
          return { content: [{ type: "text", text: check ? "NO" : "Hello.", citations: null }] as never, stopReason: "end_turn", usage: { input: 50, output: 2, cacheRead: 0, cacheWrite: 0, calls: 1 } };
        },
      };
      const r = await rig({ model: model as unknown as ScriptedModel, demo: { safetyModel: "claude-haiku-5-5", firstLineSince: since } });
      const v = new Visitor(r);
      assert.equal((await v.say("Tuesday I fixed the sink.")).status, 200);
      const check = JSON.stringify(asked.find((q) => q.maxTokens === 16)!.messages);
      assert.equal(check.includes(DEMO_FIRST_LINE), gated, `the check reads the first line as the line before only when gated (${String(since)})`);
      const turn = asked.find((q) => q.maxTokens !== 16)!;
      assert.equal(systemText(turn).includes(DEMO_FIRST_OPENED), gated);
      const state = await v.go("/demo/state");
      assert.equal((state.body["lines"] as { text: string }[])[0]!.text === DEMO_FIRST_LINE, gated);
      asked.length = 0;
      assert.equal((await v.go("/demo/new", { method: "POST", body: {} })).status, 200);
      const opener = asked.find((q) => q.maxTokens !== 16)!;
      assert.equal(opener.messages[0]!.content, gated ? DEMO_OPENED_AFTER_FIRST : DEMO_OPENED);
      assert.ok(!systemText(opener).includes(DEMO_FIRST_LINE));
    }
  });

  test("the frame tells who is speaking when several people share a chat, and greets only a new conversation", () => {
    assert.match(DEMO_FRAME, /Tell who is speaking from what they say\. Once there is more than one person, name the person in each memory you keep/);
    assert.match(DEMO_FRAME, /When you open a new conversation, greet them from it/);
    assert.ok(!DEMO_FRAME.includes(DEMO_FIRST_LINE), "the frame stays the same bytes for every conversation");
  });
});

/**
 * ONE LIVE SMOKE, OFF unless `DEMO_LIVE_SMOKE=1` and `DEMO_ANTHROPIC_API_KEY` are both set in the shell that runs it
 * (never in CI): a real visit on the real model, a kept memory, a new conversation that greets from it. It spends a
 * few cents from the demo's workspace. Prints nothing of the key; asserts shape, not words.
 */
const live = process.env["DEMO_LIVE_SMOKE"] === "1" && (process.env["DEMO_ANTHROPIC_API_KEY"] ?? "") !== "";
if (live) describe("the demo on the live model (DEMO_LIVE_SMOKE=1)", () => {
  test("a visit, then a new conversation from memory", async () => {
    const model = new AnthropicModel({ apiKey: process.env["DEMO_ANTHROPIC_API_KEY"] ?? "" });
    const r = await rig({ model: model as unknown as ScriptedModel, demo: { safetyModel: "claude-haiku-5-5" } });
    const v = new Visitor(r);
    const first = await v.say("Hi! This Saturday I'm finally visiting my sister Odile in Lyon; I haven't seen her since spring.");
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.ok(String(first.body["reply"]).length > 0);
    assert.ok((first.body["kept"] as unknown[]).length >= 1, "it kept something");
    const fresh = await v.go("/demo/new", { method: "POST", body: {} });
    assert.equal(fresh.status, 200, JSON.stringify(fresh.body));
    process.stdout.write(`[live smoke] opener: ${String(fresh.body["opener"])}\n[live smoke] spent: $${(r.app.accounts.spend.row("demo", "2026-12-15").spent / 1e6).toFixed(4)}\n`);
  });
});
